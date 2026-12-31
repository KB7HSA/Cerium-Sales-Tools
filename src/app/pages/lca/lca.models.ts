// Report snapshot rows (served by /api/lca/data/:dataset)
export interface Deal {
  wsId: string; dealName: string; customer: string; dealId: number | null; track: string; useCase: string;
  portfolio: string; program: string | null; incentiveLevel: string | null; bookingDate: string; bookingQuarter: string;
  bookingAmount: number; eligibility: string; optIn: string; incentiveExpiry: string; maxIncentive: number;
  highestStage: string; purchase: string | null; onboard: string | null; implement: string | null; use: string | null;
  engage: string | null; adopt: string | null; optimize: string | null; renew: string | null; daysInStage: number;
  dealNotes: string | null; iqOnboard: string | null; iqIntegrate: string | null; iqAdopt: string | null;
  iqAdoptComplete: string | null; maxEstimated: number;
}

export interface Activity {
  activityId: string; customer: string; dealId: number; activityType: string; track: string; useCase: string;
  stage: string; requested: number; approved: number | null; claimApproved: number | null; paid: number | null;
  paymentDate: string | null; expiry: string; start: string; dealEligibility: string; daysInStage: number;
}

export interface InstallBaseLine {
  customer: string | null; product: string | null; description: string | null; productFamily: string | null;
  productGroup: string | null; itemType: string | null; contractStatus: string; serviceLevel: string | null;
  majorMinor: string; ldos: string | null; ldosale: string | null; coverageEnd: string | null;
  warrantyStatus: string | null; state: string | null; lines: number; qty: number;
}

export interface Subscription {
  customer: string; subscription: string; product: string; description: string | null; offerType: string | null;
  majorMinor: string; status: string; health: string; nextTrueForward: string; endDate: string; billing: string;
  monthlyCost: number | null; qty: number | null;
}

export interface ActivityDeal {
  wsId: string; dealName: string;
}

export interface ActivityReportRow {
  activityId: string; activityName: string; dealWsId: string; dealName: string; customer: string; track: string;
  subTrack: string; activityType: string; programType: string; activityGroup: string | null; stage: string;
  dealEligibility: string; dealNotes: string | null; bookingQuarter: string; fiscalYear: string;
  paymentStatus: string | null; dealId: number; requested: number; approved: number | null;
  claimRequested: number | null; claimApproved: number | null; paymentAmount: number | null; bookingAmount: number;
  daysInStage: number; popCount: number; stageChangeDate: string; expiry: string; submissionLimit: string | null;
  startDate: string; endDate: string | null; createdAt: string; updatedAt: string; paymentDate: string | null;
  ineligibleDate: string | null;
}

export interface LcaDatasets {
  deals: Deal;
  activities: Activity;
  installbase: InstallBaseLine;
  consumption: Subscription;
  activityDeals: ActivityDeal;
  activityReport: ActivityReportRow;
}
export type DatasetName = keyof LcaDatasets;

// Editable records (served by /api/lca/records/:name). Dates are 'yyyy-mm-dd' strings.
interface Audit {
  id: number;
  modified?: string;
  modifiedBy?: string | null;
}

export interface Program extends Audit {
  title: string; manufacturer: string | null; programType: string | null; status: string | null; notes: string | null;
}

export interface Stage extends Audit {
  programId: number; title: string; track: string | null; stageOrder: number | null; phase: string | null;
}

export interface Opportunity extends Audit {
  programId: number | null; stageId: number | null; title: string; track: string | null; customer: string | null;
  externalId: string | null; owner: string | null; expected: number | null; claimed: number | null; paid: number | null;
  expiry: string | null; nextStep: string | null; nextStepDate: string | null; notes: string | null;
}

export interface Playbook extends Audit {
  title: string; manufacturer: string | null; track: string | null; documentName: string | null;
  documentDate: string | null; status: string | null; stageList: string | null; notes: string | null;
}

export interface PlaybookStep extends Audit {
  playbookId: number; title: string; track: string | null; stage: string | null; stageOrder: number | null;
  stepOrder: number | null; type: string | null; details: string | null; owner: string | null; required: boolean;
  page: number | null;
}

export interface StepProgress extends Audit {
  title: string; dealWsId: string; customer: string | null; track: string | null; stepId: number;
  playbookId: number | null; stage: string | null; status: string | null; assignedTo: string | null;
  dueDate: string | null; completedOn: string | null; notes: string | null;
}

export interface LcaRecords {
  programs: Program;
  stages: Stage;
  opportunities: Opportunity;
  playbooks: Playbook;
  steps: PlaybookStep;
  progress: StepProgress;
}
export type RecordName = keyof LcaRecords;
export type RecordInput<K extends RecordName> = Partial<Omit<LcaRecords[K], 'id' | 'modified' | 'modifiedBy'>>;

export interface ImportLogEntry {
  dataset: DatasetName; fileName: string; rowCount: number; importedAt: string; importedBy: string | null;
}

export const PROGRAM_TYPES = ['Lifecycle Incentive', 'Rebate', 'Deal Registration', 'SPIFF', 'Marketing Development Funds', 'Other'];
export const PROGRAM_STATUSES = ['Active', 'Planned', 'Ended'];
export const PLAYBOOK_STATUSES = ['Active', 'Archived'];
export const ROLLUP_PHASE_ORDER = ['Identify', 'Qualify', 'Execute', 'Claim', 'Paid', 'Closed'];
export const BOARD_STATUSES = ['To do', 'In progress', 'Blocked', 'Done'] as const;
export type BoardStatus = (typeof BOARD_STATUSES)[number];
