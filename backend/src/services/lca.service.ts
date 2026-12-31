import sql from 'mssql';
import { executeQuery, getConnectionPool } from '../config/database';

type ColumnType = 'text' | 'num' | 'bit';
type Columns = Record<string, ColumnType>;
export type LcaRow = Record<string, unknown>;

interface TableSpec {
  table: string;
  columns: Columns;
}

const spec = (table: string, text: string, num = '', bit = ''): TableSpec => {
  const columns: Columns = {};
  for (const c of text.split(' ').filter(Boolean)) columns[c] = 'text';
  for (const c of num.split(' ').filter(Boolean)) columns[c] = 'num';
  for (const c of bit.split(' ').filter(Boolean)) columns[c] = 'bit';
  return { table, columns };
};

/** Report snapshots. Each import replaces the whole table. */
export const DATASETS: Record<string, TableSpec & { required: string[] }> = {
  deals: {
    ...spec('LcaDeals',
      'wsId dealName customer track useCase portfolio program incentiveLevel bookingDate bookingQuarter eligibility optIn incentiveExpiry highestStage purchase onboard implement use engage adopt optimize renew dealNotes iqOnboard iqIntegrate iqAdopt iqAdoptComplete',
      'dealId bookingAmount maxIncentive daysInStage maxEstimated'),
    required: ['wsId'],
  },
  activities: {
    ...spec('LcaActivities',
      'activityId customer activityType track useCase stage paymentDate expiry start dealEligibility',
      'dealId requested approved claimApproved paid daysInStage'),
    required: ['activityId'],
  },
  installbase: {
    ...spec('LcaInstallBase',
      'customer product description productFamily productGroup itemType contractStatus serviceLevel majorMinor ldos ldosale coverageEnd warrantyStatus state',
      'lines qty'),
    required: ['contractStatus'],
  },
  consumption: {
    ...spec('LcaConsumption',
      'customer subscription product description offerType majorMinor status health nextTrueForward endDate billing',
      'monthlyCost qty'),
    required: ['customer'],
  },
  activityDeals: { ...spec('LcaActivityDeals', 'wsId dealName'), required: ['wsId'] },
  activityReport: {
    ...spec('LcaActivityReport',
      'activityId activityName dealWsId dealName customer track subTrack activityType programType activityGroup stage dealEligibility dealNotes bookingQuarter fiscalYear paymentStatus stageChangeDate expiry submissionLimit startDate endDate createdAt updatedAt paymentDate ineligibleDate',
      'dealId requested approved claimRequested claimApproved paymentAmount bookingAmount daysInStage popCount'),
    required: ['activityId'],
  },
};

/** NOT NULL columns in the report tables; blanks are stored as '' or 0. */
const NOT_NULL: Record<string, string> = {
  deals: 'wsId dealName customer track useCase portfolio bookingDate bookingQuarter bookingAmount eligibility optIn incentiveExpiry maxIncentive highestStage daysInStage maxEstimated',
  activities: 'activityId customer dealId activityType track useCase stage requested expiry start dealEligibility daysInStage',
  installbase: 'contractStatus majorMinor lines qty',
  consumption: 'customer subscription product majorMinor status health nextTrueForward endDate billing',
  activityDeals: 'wsId dealName',
  activityReport: 'activityId activityName dealWsId dealName customer track subTrack activityType programType stage dealEligibility bookingQuarter fiscalYear dealId requested bookingAmount daysInStage popCount stageChangeDate expiry startDate createdAt updatedAt',
};

/** Editable records. */
export const RECORDS: Record<string, TableSpec> = {
  programs: spec('LcaPrograms', 'title manufacturer programType status notes'),
  stages: spec('LcaStages', 'title track phase', 'programId stageOrder'),
  opportunities: spec('LcaOpportunities', 'title track customer externalId owner expiry nextStep nextStepDate notes',
    'programId stageId expected claimed paid'),
  playbooks: spec('LcaPlaybooks', 'title manufacturer track documentName documentDate status stageList notes'),
  steps: spec('LcaPlaybookSteps', 'title track stage type details owner', 'playbookId stageOrder stepOrder page', 'required'),
  progress: spec('LcaStepProgress', 'title dealWsId customer track stage status assignedTo dueDate completedOn notes', 'stepId playbookId'),
};

export class LcaInputError extends Error {}

function has<T>(map: Record<string, T>, key: string): T {
  if (!Object.prototype.hasOwnProperty.call(map, key)) throw new LcaInputError(`Unknown LCA collection '${key}'`);
  return map[key];
}

function convert(type: ColumnType, value: unknown): string | number | boolean | null {
  if (value === undefined || value === null || value === '') return null;
  if (type === 'bit') return value === true || value === 1 || /^(true|yes|1)$/i.test(String(value));
  if (type === 'num') {
    const n = typeof value === 'number' ? value : Number(String(value).replace(/[$,\s]/g, ''));
    if (!Number.isFinite(n)) throw new LcaInputError(`'${String(value).slice(0, 40)}' is not a number`);
    return n;
  }
  return String(value);
}

const sqlType = (t: ColumnType) => (t === 'num' ? sql.Float : t === 'bit' ? sql.Bit : sql.NVarChar(sql.MAX));

// ---------- report snapshots ----------
export async function getDataset(name: string): Promise<LcaRow[]> {
  const { table, columns } = has(DATASETS, name);
  const list = Object.keys(columns).map((c) => `[${c}]`).join(', ');
  return executeQuery(`SELECT ${list} FROM dbo.${table} ORDER BY rowId`);
}

export async function replaceDataset(name: string, rows: LcaRow[], fileName: string, user: string): Promise<number> {
  const def = has(DATASETS, name);
  // A Deal Activity report can legitimately have no deals without an activity.
  if (!Array.isArray(rows) || (rows.length === 0 && name !== 'activityDeals')) throw new LcaInputError('No rows to import');
  if (rows.length > 100000) throw new LcaInputError('Too many rows');
  const notNull = new Set(NOT_NULL[name].split(' '));

  const data = new sql.Table(`dbo.${def.table}`);
  for (const [c, t] of Object.entries(def.columns)) data.columns.add(c, sqlType(t), { nullable: !notNull.has(c) });
  rows.forEach((row, i) => {
    for (const key of def.required) {
      if (!row || row[key] === undefined || row[key] === null || row[key] === '') {
        throw new LcaInputError(`Row ${i + 1} is missing '${key}'`);
      }
    }
    data.rows.add(...Object.entries(def.columns).map(([c, t]) => convert(t, row[c]) ?? (notNull.has(c) ? (t === 'num' ? 0 : '') : null)));
  });

  const pool = await getConnectionPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    await new sql.Request(tx).query(`DELETE FROM dbo.${def.table}`);
    if (rows.length) await new sql.Request(tx).bulk(data);
    const log = new sql.Request(tx);
    log.input('dataset', name).input('fileName', String(fileName || 'unknown').slice(0, 300)).input('count', rows.length).input('by', user);
    await log.query('INSERT INTO dbo.LcaImportLog (dataset, fileName, [rowCount], importedBy) VALUES (@dataset, @fileName, @count, @by)');
    await tx.commit();
  } catch (error) {
    await tx.rollback();
    throw error;
  }
  return rows.length;
}

export function getImportLog(): Promise<LcaRow[]> {
  return executeQuery(
    `SELECT dataset, fileName, [rowCount], importedAt, importedBy FROM
       (SELECT *, ROW_NUMBER() OVER (PARTITION BY dataset ORDER BY id DESC) AS rn FROM dbo.LcaImportLog) x
     WHERE rn = 1`,
  );
}

// ---------- editable records ----------
export async function listRecords(name: string): Promise<LcaRow[]> {
  const { table, columns } = has(RECORDS, name);
  const list = Object.keys(columns).map((c) => `[${c}]`).join(', ');
  return executeQuery(`SELECT id, ${list}, modified, modifiedBy FROM dbo.${table} ORDER BY id`);
}

/** Only the supplied columns are written, so a partial body is a partial update. */
function bind(request: sql.Request, columns: Columns, row: LcaRow): string[] {
  const names = Object.keys(columns).filter((c) => row[c] !== undefined);
  names.forEach((c, i) => request.input(`p${i}`, sqlType(columns[c]), convert(columns[c], row[c])));
  return names;
}

async function insert(request: sql.Request, def: TableSpec, row: LcaRow, user: string): Promise<LcaRow> {
  const names = bind(request, def.columns, row);
  if (!names.includes('title') || !String(row['title'] ?? '').trim()) throw new LcaInputError('A title is required');
  request.input('by', user);
  const result = await request.query(
    `INSERT INTO dbo.${def.table} (${names.map((c) => `[${c}]`).join(', ')}, modifiedBy)
     OUTPUT INSERTED.* VALUES (${names.map((_, i) => `@p${i}`).join(', ')}, @by)`,
  );
  return result.recordset[0];
}

export async function createRecord(name: string, row: LcaRow, user: string): Promise<LcaRow> {
  const pool = await getConnectionPool();
  return insert(pool.request(), has(RECORDS, name), row ?? {}, user);
}

export async function updateRecord(name: string, id: number, row: LcaRow, user: string): Promise<LcaRow | undefined> {
  const def = has(RECORDS, name);
  const pool = await getConnectionPool();
  const request = pool.request();
  const names = bind(request, def.columns, row ?? {});
  if (names.length === 0) throw new LcaInputError('Nothing to update');
  request.input('id', sql.Int, id).input('by', user);
  const result = await request.query(
    `UPDATE dbo.${def.table} SET ${names.map((c, i) => `[${c}] = @p${i}`).join(', ')}, modified = SYSUTCDATETIME(), modifiedBy = @by
     OUTPUT INSERTED.* WHERE id = @id`,
  );
  return result.recordset[0];
}

export async function deleteRecord(name: string, id: number): Promise<void> {
  const { table } = has(RECORDS, name);
  if (name === 'stages') {
    await executeQuery('UPDATE dbo.LcaOpportunities SET stageId = NULL WHERE stageId = @id', { id });
  }
  await executeQuery(`DELETE FROM dbo.${table} WHERE id = @id`, { id });
}

/** Creates and deletes many records in one transaction (used when saving a playbook's steps). */
export async function bulkRecords(name: string, create: LcaRow[], remove: number[], user: string): Promise<LcaRow[]> {
  const def = has(RECORDS, name);
  if (create.length + remove.length > 2000) throw new LcaInputError('Too many records in one request');
  const pool = await getConnectionPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const id of remove) {
      await new sql.Request(tx).input('id', sql.Int, id).query(`DELETE FROM dbo.${def.table} WHERE id = @id`);
    }
    const created: LcaRow[] = [];
    for (const row of create) created.push(await insert(new sql.Request(tx), def, row, user));
    await tx.commit();
    return created;
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}

// ---------- SharePoint list migration ----------
/** Parents before children. */
const LIST_ORDER = ['programs', 'stages', 'opportunities', 'playbooks', 'steps', 'progress'];

/**
 * Replaces all editable records with the SharePoint exports, keeping SharePoint IDs
 * (checklist progress refers to steps and playbooks by ID).
 */
export async function importLists(lists: Record<string, LcaRow[]>, user: string): Promise<Record<string, number>> {
  for (const name of LIST_ORDER) {
    if (!Array.isArray(lists?.[name])) throw new LcaInputError(`Missing the '${name}' list`);
  }
  const pool = await getConnectionPool();
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    for (const name of [...LIST_ORDER].reverse()) {
      await new sql.Request(tx).query(`DELETE FROM dbo.${RECORDS[name].table}`);
    }
    const counts: Record<string, number> = {};
    for (const name of LIST_ORDER) {
      const { table, columns } = RECORDS[name];
      for (const row of lists[name]) {
        const id = Number(row.id);
        if (!Number.isInteger(id) || id <= 0) throw new LcaInputError(`Every ${name} row needs its SharePoint ID`);
        const request = new sql.Request(tx);
        const names = bind(request, columns, row);
        request.input('id', sql.Int, id).input('by', user);
        await request.query(
          `SET IDENTITY_INSERT dbo.${table} ON;
           INSERT INTO dbo.${table} (id, ${names.map((c) => `[${c}]`).join(', ')}, modifiedBy)
           VALUES (@id, ${names.map((_, i) => `@p${i}`).join(', ')}, @by);
           SET IDENTITY_INSERT dbo.${table} OFF;`,
        );
      }
      counts[name] = lists[name].length;
    }
    await tx.commit();
    return counts;
  } catch (error) {
    await tx.rollback();
    throw error;
  }
}
