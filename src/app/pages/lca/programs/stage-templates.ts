import { RecordInput } from '../lca.models';

export interface StageTemplate { title: string; phase: string }
export const DEFAULT_STAGES: StageTemplate[] = [
  { title: 'Identified', phase: 'Identify' }, { title: 'Customer engaged', phase: 'Qualify' },
  { title: 'Opted in', phase: 'Qualify' }, { title: 'In delivery', phase: 'Execute' },
  { title: 'Telemetry verified', phase: 'Execute' }, { title: 'Claim submitted', phase: 'Claim' },
  { title: 'Paid', phase: 'Paid' }, { title: 'Closed – not pursued', phase: 'Closed' },
];
export const CISCO_IQ_STAGES: StageTemplate[] = [
  { title: 'Identified', phase: 'Identify' }, { title: 'Opted in', phase: 'Qualify' },
  { title: 'Onboard', phase: 'Execute' }, { title: 'Integrate', phase: 'Execute' },
  { title: 'Adopt', phase: 'Execute' }, { title: 'Adopt complete', phase: 'Execute' },
  { title: 'Claim submitted', phase: 'Claim' }, { title: 'Paid', phase: 'Paid' },
  { title: 'Closed – not pursued', phase: 'Closed' },
];
export const CISCO_LCI: RecordInput<'programs'> = {
  title: 'Cisco Lifecycle Incentives', manufacturer: 'Cisco', programType: 'Lifecycle Incentive',
  status: 'Active', notes: 'Cisco LCI / Adopt Rebate. Tracks roll up to this program.',
};
