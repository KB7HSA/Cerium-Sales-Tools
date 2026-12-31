/** Turns uploaded spreadsheets and SharePoint list exports into rows the LCA API accepts. */
import { dateOf, numberOf } from '../activity-report';
import { DatasetName, LcaDatasets, RecordName } from '../lca.models';

type Kind = 'text' | 'num' | 'date';
export interface Field {
  name: string;
  kind: Kind;
}
export type Row = Record<string, unknown>;

const fields = (text: string, num = '', date = ''): Field[] => {
  const of = (list: string, kind: Kind) => list.split(' ').filter(Boolean).map((name) => ({ name, kind }));
  return [...of(text, 'text'), ...of(num, 'num'), ...of(date, 'date')];
};

export type ReportDataset = Extract<DatasetName, 'deals' | 'activities' | 'installbase' | 'consumption'>;

export interface DatasetSpec {
  label: string;
  required: (keyof LcaDatasets[ReportDataset] | string)[];
  fields: Field[];
}

export const REPORT_DATASETS: Record<ReportDataset, DatasetSpec> = {
  deals: {
    label: 'Lifecycle incentive deals',
    required: ['wsId', 'customer', 'track'],
    fields: fields(
      'wsId dealName customer track useCase portfolio program incentiveLevel bookingQuarter eligibility optIn highestStage purchase onboard implement use engage adopt optimize renew dealNotes iqOnboard iqIntegrate iqAdopt iqAdoptComplete',
      'dealId bookingAmount maxIncentive daysInStage maxEstimated',
      'bookingDate incentiveExpiry',
    ),
  },
  activities: {
    label: 'Claim activities',
    required: ['activityId', 'customer'],
    fields: fields('activityId customer activityType track useCase stage dealEligibility', 'dealId requested approved claimApproved paid daysInStage', 'paymentDate expiry start'),
  },
  installbase: {
    label: 'Install base',
    required: ['customer', 'contractStatus', 'lines', 'qty'],
    fields: fields('customer product description productFamily productGroup itemType contractStatus serviceLevel majorMinor warrantyStatus state', 'lines qty', 'ldos ldosale coverageEnd'),
  },
  consumption: {
    label: 'Software subscriptions',
    required: ['customer', 'subscription', 'product'],
    fields: fields('customer subscription product description offerType majorMinor status health billing', 'monthlyCost qty', 'nextTrueForward endDate'),
  },
};

const key = (header: unknown) => String(header ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** Undoes the apostrophe the CSV download adds to stop spreadsheet formulas. */
function cellValue(raw: unknown, kind: Kind, column: string): unknown {
  if (raw === null || raw === undefined) return null;
  const value = typeof raw === 'string' ? raw.trim().replace(/^'(?=[=+\-@])/, '') : raw;
  if (value === '') return null;
  if (kind === 'num') {
    const n = numberOf(value);
    if (n === null && value !== '-') throw new Error(`"${String(value).slice(0, 40)}" in column "${column}" is not a number.`);
    return n;
  }
  if (kind === 'date') return dateOf(value) ?? String(value);
  return String(value);
}

export function parseDataset(grid: unknown[][], spec: DatasetSpec): { rows: Row[]; ignored: string[]; blank: string[] } {
  const headers = (grid[0] ?? []).map((h) => String(h ?? '').trim());
  const columns = spec.fields.map((f) => ({ ...f, index: headers.findIndex((h) => key(h) === key(f.name)) }));
  const missing = spec.required.filter((r) => columns.find((c) => c.name === r)!.index < 0);
  if (missing.length) throw new Error(`The first row must contain these column names: ${missing.join(', ')}.`);
  const rows = grid.slice(1).map((line) =>
    Object.fromEntries(columns.map((c) => [c.name, c.index < 0 ? null : cellValue(line[c.index], c.kind, c.name)])),
  );
  if (!rows.length) throw new Error('The file has no data rows.');
  return {
    rows,
    ignored: headers.filter((h) => h && !spec.fields.some((f) => key(f.name) === key(h))),
    blank: columns.filter((c) => c.index < 0).map((c) => c.name),
  };
}

// ---------- SharePoint list exports ----------
interface ListColumn {
  field: string;
  headers: string[];
  kind: Kind;
}

const col = (field: string, headers: string, kind: Kind = 'text'): ListColumn => ({ field, headers: headers.split('|'), kind });

export const SHAREPOINT_LISTS: Record<RecordName, { label: string; columns: ListColumn[] }> = {
  programs: {
    label: 'Programs',
    columns: [col('title', 'Title'), col('manufacturer', 'Manufacturer'), col('programType', 'ProgramType'), col('status', 'ProgramStatus'), col('notes', 'Notes')],
  },
  stages: {
    label: 'Stages',
    columns: [col('title', 'Title'), col('programId', 'Program'), col('track', 'Track'), col('stageOrder', 'StageOrder', 'num'), col('phase', 'RollupPhase')],
  },
  opportunities: {
    label: 'Opportunities',
    columns: [
      col('title', 'Title'), col('programId', 'Program'), col('stageId', 'Stage'), col('track', 'Track'), col('customer', 'Customer'),
      col('externalId', 'ExternalId'), col('owner', 'Owner'), col('expected', 'ExpectedAmount', 'num'), col('claimed', 'ClaimedAmount', 'num'),
      col('paid', 'PaidAmount', 'num'), col('expiry', 'IncentiveExpiry', 'date'), col('nextStep', 'NextStep'),
      col('nextStepDate', 'NextStepDate', 'date'), col('notes', 'Notes'),
    ],
  },
  playbooks: {
    label: 'Playbooks',
    columns: [
      col('title', 'Title'), col('manufacturer', 'Manufacturer'), col('track', 'Track'), col('documentName', 'DocumentName'),
      col('documentDate', 'DocumentDate', 'date'), col('status', 'PlaybookStatus'), col('stageList', 'StageList'), col('notes', 'Notes'),
    ],
  },
  steps: {
    label: 'PlaybookSteps',
    columns: [
      col('title', 'Title'), col('playbookId', 'Playbook'), col('track', 'Track'), col('stage', 'PlaybookStage'),
      col('stageOrder', 'StageOrder', 'num'), col('stepOrder', 'StepOrder', 'num'), col('type', 'StepType'), col('details', 'Details'),
      col('owner', 'StepOwner'), col('required', 'IsRequired'), col('page', 'SourcePage', 'num'),
    ],
  },
  progress: {
    label: 'StepProgress',
    columns: [
      col('title', 'Title'), col('dealWsId', 'DealWsId'), col('customer', 'Customer'), col('track', 'Track'), col('stepId', 'StepId', 'num'),
      col('playbookId', 'PlaybookId', 'num'), col('stage', 'BoardStage'), col('status', 'StepStatus'), col('assignedTo', 'AssignedTo'),
      col('dueDate', 'DueDate', 'date'), col('completedOn', 'CompletedOn', 'date'), col('notes', 'Notes'),
    ],
  },
};

export function parseList(grid: unknown[][], list: RecordName): Row[] {
  const { label, columns } = SHAREPOINT_LISTS[list];
  // Some SharePoint exports put a schema line above the header row.
  const start = grid.slice(0, 5).findIndex((r) => r.some((c) => key(c) === 'title'));
  if (start < 0) throw new Error(`${label}: no "Title" column was found.`);
  const headers = grid[start].map(key);
  const idIndex = headers.indexOf('id');
  if (idIndex < 0) throw new Error(`${label}: add the ID column to the list view, then export again.`);
  const indexes = columns.map((c) => headers.findIndex((h) => c.headers.some((name) => key(name) === h)));
  const absent = columns.filter((_, i) => indexes[i] < 0).map((c) => c.headers[0]);
  if (absent.length) throw new Error(`${label}: missing column(s) ${absent.join(', ')}. Add them to the list view and export again.`);
  return grid.slice(start + 1).map((line) => ({
    id: numberOf(line[idIndex]),
    // Lookup titles are resolved to IDs afterwards, so keep them as text here.
    ...Object.fromEntries(columns.map((c, i) => [c.field, cellValue(line[indexes[i]], c.kind, c.headers[0])])),
  }));
}

/** SharePoint exports lookup columns as the target's title; replaces those with the target's ID. */
export function resolveLookups(lists: Record<RecordName, Row[]>): Record<RecordName, Row[]> {
  const norm = (v: unknown) => String(v ?? '').trim().toLowerCase();
  const find = (target: Row[], value: unknown, what: string, prefer?: (r: Row) => boolean): number | null => {
    if (value === null || value === undefined) return null;
    const matches = target.filter((r) => norm(r['title']) === norm(value));
    const match = (prefer && matches.find(prefer)) ?? (matches.length === 1 ? matches[0] : undefined);
    if (match) return match['id'] as number;
    const byId = target.find((r) => String(r['id']) === String(value).trim());
    if (byId) return byId['id'] as number;
    throw new Error(`${what} "${String(value).slice(0, 80)}" ${matches.length ? 'matches more than one row' : 'was not found'}.`);
  };
  const stages = lists.stages.map((s) => ({ ...s, programId: find(lists.programs, s['programId'], 'Stages: program') }));
  const opportunities = lists.opportunities.map((o) => {
    const programId = find(lists.programs, o['programId'], 'Opportunities: program');
    const inProgram = (s: Row) => s['programId'] === programId;
    const sameTrack = (s: Row) => inProgram(s) && norm(s['track']) === norm(o['track']);
    const named = stages.filter((s) => norm((s as Row)['title']) === norm(o['stageId'])) as Row[];
    const preferred = named.find(sameTrack) ?? named.find((s) => inProgram(s) && !norm(s['track'])) ?? named.find(inProgram);
    return { ...o, programId, stageId: find(stages, o['stageId'], 'Opportunities: stage', (s) => s === preferred) };
  });
  const steps = lists.steps.map((s) => ({ ...s, playbookId: find(lists.playbooks, s['playbookId'], 'PlaybookSteps: playbook') }));
  return { ...lists, stages, opportunities, steps };
}
