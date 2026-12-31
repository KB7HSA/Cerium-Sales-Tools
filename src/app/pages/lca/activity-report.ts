import { ActivityDeal, ActivityReportRow } from './lca.models';

/** One activity line from a Cisco Deal Activity report export. */
export interface ActivityRecord {
  activityId: string;
  activityName: string | null;
  dealWsId: string;
  dealName: string | null;
  customer: string;
  track: string;
  subTrack: string | null;
  activityType: string;
  programType: string | null;
  activityGroup: string | null;
  stage: string;
  dealEligibility: string | null;
  dealNotes: string | null;
  bookingQuarter: string | null;
  fiscalYear: string | null;
  paymentStatus: string | null;
  dealId: number | null;
  requested: number | null;
  approved: number | null;
  claimRequested: number | null;
  claimApproved: number | null;
  paymentAmount: number | null;
  bookingAmount: number | null;
  daysInStage: number | null;
  popCount: number | null;
  stageChangeDate: string | null;
  expiry: string | null;
  submissionLimit: string | null;
  startDate: string | null;
  endDate: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  paymentDate: string | null;
  ineligibleDate: string | null;
}

export interface ActivityReport {
  fileName: string;
  /** Latest activity update or stage change in the report (YYYY-MM-DD). */
  asOf: string | null;
  activities: ActivityRecord[];
  /** Deals listed in the report that have no activity filed yet. */
  dealsWithoutActivity: ActivityDeal[];
  dealCount: number;
  warnings: string[];
}

export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
const MAX_ROWS = 50000;
const ACCEPTED = ['.xlsx', '.xls', '.csv'];
export const ACCEPT_ATTR = ACCEPTED.join(',');

/** Report column header -> record field. */
const TEXT_COLS = {
  activityId: 'Activity WS-ID',
  activityName: 'Activity Name',
  dealWsId: 'Deal WS-ID',
  dealName: 'Deal Name',
  customer: 'Deal CR Party Name',
  track: 'Primary Track',
  subTrack: 'Primary Sub-Track',
  activityType: 'Activity Type',
  programType: 'Program Type',
  activityGroup: 'Activity Group',
  stage: 'Stage',
  dealEligibility: 'Deal Incentive Eligibility Status',
  dealNotes: 'Deal Notes',
  bookingQuarter: 'Booking Quarter',
  fiscalYear: 'Primary Fiscal Year.',
  paymentStatus: 'Payment Status',
} as const;
const NUM_COLS = {
  dealId: 'Deal ID',
  requested: 'Activity Requested Amount',
  approved: 'Activity Approved Amount',
  claimRequested: 'Claim Requested Amount',
  claimApproved: 'Claim Approved Amount',
  paymentAmount: 'Payment Amount',
  bookingAmount: 'Booking Amount - Net to Cisco',
  daysInStage: 'Days in Current Stage',
  popCount: 'POP Attachment Count',
} as const;
const DATE_COLS = {
  stageChangeDate: 'Stage Change Date',
  expiry: 'Activity Expiration Date',
  submissionLimit: 'Activity Submission Limit Date',
  startDate: 'Activity Start Date',
  endDate: 'Activity End Date',
  createdAt: 'Activity Created At',
  updatedAt: 'Activity Updated At',
  paymentDate: 'Payment Date',
  ineligibleDate: 'Deal Ineligible Date',
} as const;
/** Fallback headers seen in other exports of the same report. */
const ALIASES: Record<string, string[]> = {
  'Deal CR Party Name': ['Deal CR Pary Name', 'Customer Name', 'End Customer'],
  'Activity Type': ['Primary Activity Type'],
  'Deal Incentive Eligibility Status': ['Deal Eligibility Status'],
  'Activity Expiration Date': ['Distributor Activity End Date', 'Deal Incentive Expiry Date'],
  'Primary Fiscal Year.': ['Primary Fiscal Year'],
};
const REQUIRED = ['Deal WS-ID', 'Activity WS-ID', 'Stage'];

const pad = (n: number) => String(n).padStart(2, '0');

function text(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s === '' || s === '-' ? null : s;
}

export function numberOf(v: unknown): number | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Excel serial day -> YYYY-MM-DD (UTC arithmetic, so no time zone shift). */
function serialToIso(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1) return null;
  return new Date((Math.floor(serial) - 25569) * 86400000).toISOString().slice(0, 10);
}

export function dateOf(v: unknown): string | null {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return serialToIso(v);
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
  const s = String(v).trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s);
  if (us) {
    const y = us[3].length === 2 ? 2000 + Number(us[3]) : Number(us[3]);
    return `${y}-${pad(Number(us[1]))}-${pad(Number(us[2]))}`;
  }
  const t = Date.parse(s);
  if (Number.isNaN(t)) return null;
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export class ReportParseError extends Error {}

function maxDate(rows: ActivityRecord[]): string | null {
  let m: string | null = null;
  for (const r of rows) for (const d of [r.updatedAt, r.stageChangeDate]) if (d && (!m || d > m)) m = d;
  return m;
}

/** Reads the first sheet of a workbook or CSV into a grid of raw cells. */
export async function readGrid(file: File): Promise<unknown[][]> {
  if (!ACCEPTED.some((ext) => file.name.toLowerCase().endsWith(ext))) {
    throw new ReportParseError('Choose an Excel workbook (.xlsx or .xls) or a CSV file.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ReportParseError(`That file is ${(file.size / 1048576).toFixed(1)} MB. The limit is ${MAX_UPLOAD_BYTES / 1048576} MB.`);
  }
  const XLSX = await import('xlsx');
  try {
    const isCsv = file.name.toLowerCase().endsWith('.csv');
    // CSV text is kept as written so IDs and dates are not reinterpreted.
    const workbook = isCsv
      ? XLSX.read(await file.text(), { type: 'string', raw: true, dense: true })
      : XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false, dense: true });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw new ReportParseError('The workbook has no sheets.');
    return XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: true, defval: null, blankrows: false });
  } catch (e) {
    if (e instanceof ReportParseError) throw e;
    throw new ReportParseError('The file could not be read. Re-export it and try again.');
  }
}

/** Parses a Deal Activity report in the browser; the caller decides whether to save it. */
export async function parseActivityReport(file: File): Promise<ActivityReport> {
  const grid = await readGrid(file);
  const headerIdx = grid.slice(0, 20).findIndex((r) => r.some((c) => text(c) === 'Deal WS-ID'));
  if (headerIdx < 0) throw new ReportParseError('This does not look like a Deal Activity report: no "Deal WS-ID" column was found.');
  const headers = grid[headerIdx].map((h) => text(h) ?? '');
  const missing = REQUIRED.filter((h) => !headers.includes(h));
  if (missing.length) throw new ReportParseError(`The report is missing required columns: ${missing.join(', ')}.`);

  const warnings: string[] = [];
  const absent: string[] = [];
  const colIndex = (name: string) => {
    for (const n of [name, ...(ALIASES[name] ?? [])]) {
      const i = headers.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };
  const indexes = (cols: Record<string, string>) =>
    Object.entries(cols).map(([field, header]) => {
      const i = colIndex(header);
      if (i < 0) absent.push(header);
      return [field, i] as const;
    });
  const textCols = indexes(TEXT_COLS);
  const numCols = indexes(NUM_COLS);
  const dateCols = indexes(DATE_COLS);
  if (absent.length) warnings.push(`Columns not found (left blank): ${absent.join(', ')}.`);

  let body = grid.slice(headerIdx + 1);
  if (body.length > MAX_ROWS) {
    warnings.push(`Only the first ${MAX_ROWS.toLocaleString()} of ${body.length.toLocaleString()} rows were read.`);
    body = body.slice(0, MAX_ROWS);
  }

  const wsCol = colIndex('Deal WS-ID');
  const nameCol = colIndex('Deal Name');
  const activityCol = colIndex('Activity WS-ID');
  const activities: ActivityRecord[] = [];
  const dealNames = new Map<string, string>();
  const dealsWithActivity = new Set<string>();
  const seen = new Set<string>();
  let skipped = 0;
  for (const row of body) {
    const at = (i: number) => (i >= 0 ? row[i] : null);
    const ws = text(at(wsCol));
    if (!ws) {
      skipped++;
      continue;
    }
    if (!dealNames.has(ws)) dealNames.set(ws, text(at(nameCol)) ?? ws);
    const id = text(at(activityCol));
    if (!id) continue;
    dealsWithActivity.add(ws);
    if (seen.has(id)) continue;
    seen.add(id);
    const values: Record<string, unknown> = {};
    for (const [field, i] of textCols) values[field] = text(at(i));
    for (const [field, i] of numCols) values[field] = numberOf(at(i));
    for (const [field, i] of dateCols) values[field] = dateOf(at(i));
    const rec = values as unknown as ActivityRecord;
    rec.customer = rec.customer || (rec.dealName ? rec.dealName.split('|')[0].replace(/\s\d{6,}\s*$/, '').trim() : 'Unknown customer');
    rec.track = rec.track || 'Unassigned track';
    rec.activityType = rec.activityType || 'Unspecified';
    rec.stage = rec.stage || 'No stage';
    activities.push(rec);
  }
  if (skipped) warnings.push(`${skipped.toLocaleString()} rows without a Deal WS-ID were skipped.`);
  if (activities.length === 0) warnings.push('No activity lines were found; only deal rows were read.');

  return {
    fileName: file.name,
    asOf: maxDate(activities),
    activities,
    dealsWithoutActivity: [...dealNames].filter(([ws]) => !dealsWithActivity.has(ws)).map(([wsId, dealName]) => ({ wsId, dealName })),
    dealCount: dealNames.size,
    warnings,
  };
}

/** The report as last saved to the database. */
export function storedReport(rows: ActivityReportRow[], dealsWithoutActivity: ActivityDeal[], fileName: string): ActivityReport {
  const activities: ActivityRecord[] = rows.map((r) => ({ ...r }));
  return {
    fileName,
    asOf: maxDate(activities),
    activities,
    dealsWithoutActivity,
    dealCount: new Set(activities.map((a) => a.dealWsId)).size + dealsWithoutActivity.length,
    warnings: [],
  };
}
