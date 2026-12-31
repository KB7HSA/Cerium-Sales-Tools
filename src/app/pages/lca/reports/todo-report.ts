import { asStatus, indexProgress, playbookForTrack, stagesOf, stepsOf, progressKey } from '../lca-shared';
import { dealsForTrack, sameCustomer, uncoveredDeals, BoardDeal } from '../board-deals';
import { ActivityRecord } from '../activity-report';
import { Opportunity, Playbook, PlaybookStep, StepProgress, BoardStatus } from '../lca.models';
import { fmtDate, Tone } from '../lca-format';

export const ACTION_TYPES = ['Clear blocker', 'Schedule meeting', 'Verify telemetry', 'Accelerator sign-up', 'Customer follow-up', 'Setup task', 'Complete step'] as const;
export type ActionType = (typeof ACTION_TYPES)[number];
export const ACTION_INFO: Record<ActionType, { tone: Tone; hint: string }> = {
  'Clear blocker': { tone: 'red', hint: 'Marked Blocked on the board. Resolve or escalate.' },
  'Schedule meeting': { tone: 'blue', hint: 'Needs a working session, walkthrough or review with the customer.' },
  'Verify telemetry': { tone: 'green', hint: 'Exit or adoption criteria proven by usage data. Check the portal, then mark done.' },
  'Accelerator sign-up': { tone: 'amber', hint: 'Register the customer for, or confirm they watched, the Cisco accelerator.' },
  'Customer follow-up': { tone: 'amber', hint: 'Customer-owned step. Confirm they did it.' },
  'Setup task': { tone: 'gray', hint: 'Account, contract, connector or device setup work.' },
  'Complete step': { tone: 'gray', hint: 'Other playbook steps.' },
};
export const PRIORITIES = ['Blocked', 'Overdue', 'Due soon', 'In progress', 'Next up', 'Backlog'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const PRIORITY_TONE: Record<Priority, Tone> = { Blocked: 'red', Overdue: 'red', 'Due soon': 'amber', 'In progress': 'blue', 'Next up': 'gray', Backlog: 'gray' };
export const UNASSIGNED = '__unassigned__';
export const HANDLING_LABEL = 'Cerium Internal. Contains customer and deal data and Cisco partner-only playbook content. Do not distribute outside Cerium.';
export type ReportScope = 'current' | 'all';
export interface ReportOptions { track: string; customer: string; assignee: string; scope: ReportScope; requiredOnly: boolean; periodDays: number; today: string; }
export interface TodoItem {
  key: string; track: string; playbook: string; dealWsId: string; dealName: string; customer: string; dealOwner: string;
  stage: string; inCurrentStage: boolean; step: string; stepType: string; stepOwner: string; required: boolean;
  status: BoardStatus; assignedTo: string; dueDate: string; notes: string; action: ActionType; nextAction: string; priority: Priority; daysOverdue: number;
}
export interface DealSummary {
  track: string; customer: string; wsId: string; name: string; owner: string; expiry: string; currentStage: string;
  requiredDone: number; requiredTotal: number; open: number; blocked: number; overdue: number; nextAction: string;
}
export interface CompletedItem { track: string; customer: string; dealWsId: string; stage: string; step: string; completedOn: string; assignedTo: string; }
export interface TodoReport {
  options: ReportOptions; tracks: string[]; tracksWithoutPlaybook: string[]; items: TodoItem[]; deals: DealSummary[]; completed: CompletedItem[];
  totals: { open: number; inProgress: number; blocked: number; overdue: number; dueSoon: number; unassigned: number; completedInPeriod: number; deals: number; dealsComplete: number };
  byAction: { action: ActionType; count: number }[]; byStage: { stage: string; deals: number }[];
}
export interface ReportSources { playbooks: Playbook[]; steps: PlaybookStep[]; progress: StepProgress[]; deals: import('../lca.models').Deal[]; activities: ActivityRecord[]; opportunities: Opportunity[]; }

const TELEMETRY_OWNER = /telemetry|automatic/i;
const TELEMETRY_TEXT = /telemetry|used regularly|times every \d+ days|page hit|logged in at least|\bclaimed\b|\bactivated\b|mapping to|criteri/i;
const ACCELERATOR_TEXT = /accelerator|sign[- ]?up for|webinar/i;
const MEETING_TEXT = /\bwalk\b|hand over|with the customer|plan the|workshop|meeting|session|consultation|conversation|budget holder|\breview\b|\bplay\b|build the habit|advanced topics|kick-?off|\btrain|demo/i;
const SETUP_TEXT = /create|connect|deploy|install|attach|\badd\b|configure|migrate|choose|confirm|set ?up|claim|link|pair|entitle|license|enable|firmware|devices online|bitrate|password|alert|stack|ssid|vlan|routing|qos|multicast|filtering|packet capture|ai assistant|saml|rbac|time zone|upgrade|locations?\b/i;
export function classifyStep(step: PlaybookStep, status: BoardStatus): ActionType {
  if (status === 'Blocked') return 'Clear blocker';
  const title = step.title ?? '';
  const type = step.type ?? 'Step';
  const owner = step.owner ?? '';
  if (TELEMETRY_OWNER.test(owner) || type === 'Exit criterion' || type === 'Adoption criterion' || TELEMETRY_TEXT.test(title)) return 'Verify telemetry';
  if (ACCELERATOR_TEXT.test(title)) return 'Accelerator sign-up';
  if (MEETING_TEXT.test(title)) return 'Schedule meeting';
  if (/^customer/i.test(owner.trim()) || /by the customer|have them|customer to /i.test(title)) return 'Customer follow-up';
  if (SETUP_TEXT.test(title)) return 'Setup task';
  return 'Complete step';
}
function quote(s: string) { return `"${s.length > 90 ? `${s.slice(0, 87)}…` : s}"`; }
export function nextActionText(action: ActionType, step: string, customer: string, track: string, notes: string) {
  const who = customer || 'the customer';
  switch (action) {
    case 'Clear blocker': return `Resolve the blocker on ${quote(step)}${notes ? ` (${notes.length > 80 ? `${notes.slice(0, 77)}…` : notes})` : ''}; escalate if it doesn't move this week.`;
    case 'Schedule meeting': return `Schedule a working session with ${who} to cover ${quote(step)}.`;
    case 'Verify telemetry': return `Check ${track} telemetry for ${who} to confirm ${quote(step)}, then mark it done.`;
    case 'Accelerator sign-up': return `Get ${who} registered for, or confirm they watched: ${quote(step)}.`;
    case 'Customer follow-up': return `Follow up with ${who} to confirm they completed ${quote(step)}.`;
    case 'Setup task': return `Complete with ${who}: ${quote(step)}.`;
    default: return `Complete ${quote(step)}.`;
  }
}
function addDays(iso: string, days: number) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10); }
function daysBetween(a: string, b: string) { return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000); }
const priorityRank = new Map(PRIORITIES.map((p, i) => [p, i]));
function compareItems(a: TodoItem, b: TodoItem) { return (priorityRank.get(a.priority) ?? 9) - (priorityRank.get(b.priority) ?? 9) || b.daysOverdue - a.daysOverdue || (a.dueDate || '9999').localeCompare(b.dueDate || '9999') || a.customer.localeCompare(b.customer) || a.dealWsId.localeCompare(b.dealWsId); }

export function reportTracks(src: Pick<ReportSources, 'playbooks' | 'deals' | 'activities' | 'opportunities'>) {
  const active = new Set<string>();
  for (const p of src.playbooks) { const t = (p.track ?? '').trim(); if (t && playbookForTrack(src.playbooks, t)) active.add(t); }
  const names = new Set([...active].map((x) => x.toLowerCase()));
  const without = uncoveredDeals((n) => names.has(n.trim().toLowerCase()), src.deals, src.activities, src.opportunities).map((u) => u.label);
  return { withPlaybook: [...active].sort((a, b) => a.localeCompare(b)), without };
}
export function buildReport(src: ReportSources, opts: ReportOptions): TodoReport {
  const tracksResult = reportTracks(src);
  const tracks = opts.track ? tracksResult.withPlaybook.filter((t) => t.toLowerCase() === opts.track.toLowerCase()) : tracksResult.withPlaybook;
  const index = indexProgress(src.progress);
  const soon = addDays(opts.today, 7), periodStart = addDays(opts.today, -opts.periodDays);
  const assigneeOk = (a: string) => !opts.assignee || (opts.assignee === UNASSIGNED ? !a : a === opts.assignee);
  const items: TodoItem[] = [], deals: DealSummary[] = [], stageCounts = new Map<string, number>();
  for (const track of tracks) {
    const playbook = playbookForTrack(src.playbooks, track);
    if (!playbook) continue;
    const all = stepsOf(src.steps, playbook.id).filter((s) => typeof s.id === 'number');
    const stages = stagesOf(playbook);
    for (const step of all) if (step.stage && !stages.includes(step.stage)) stages.push(step.stage);
    const required = all.filter((s) => s.required), inScope = opts.requiredOnly ? required : all;
    let trackDeals: BoardDeal[] = dealsForTrack(track, src.deals, src.activities, src.opportunities);
    if (opts.customer) trackDeals = trackDeals.filter((d) => sameCustomer(d.customer, opts.customer));
    for (const deal of trackDeals) {
      const state = (s: PlaybookStep) => { const row = index.get(progressKey(deal.wsId, s.id)); return { row, status: asStatus(row?.status), assignedTo: row?.assignedTo ?? '', dueDate: row?.dueDate ?? '', completedOn: row?.completedOn ?? '', notes: row?.notes ?? '' }; };
      const reqStates = required.map((s) => ({ s, ...state(s) }));
      const currentStage = stages.find((stage) => reqStates.some((x) => x.s.stage === stage && x.status !== 'Done')) ?? '';
      const dealItems: TodoItem[] = [];
      for (const s of inScope) {
        const st = state(s); if (st.status === 'Done') continue;
        const stage = s.stage ?? '', inCurrent = !!currentStage && stage === currentStage;
        if (opts.scope === 'current' && !inCurrent && st.status !== 'Blocked' && st.status !== 'In progress') continue;
        const assignedTo = st.assignedTo.trim(); if (!assigneeOk(assignedTo)) continue;
        const action = classifyStep(s, st.status), daysOverdue = st.dueDate && st.dueDate < opts.today ? daysBetween(st.dueDate, opts.today) : 0;
        const priority: Priority = st.status === 'Blocked' ? 'Blocked' : daysOverdue ? 'Overdue' : st.dueDate && st.dueDate <= soon ? 'Due soon' : st.status === 'In progress' ? 'In progress' : inCurrent ? 'Next up' : 'Backlog';
        const step = (s.title ?? '').trim(), notes = st.notes.trim();
        dealItems.push({ key: progressKey(deal.wsId, s.id), track, playbook: playbook.title, dealWsId: deal.wsId, dealName: deal.name, customer: deal.customer, dealOwner: deal.owner ?? '', stage, inCurrentStage: inCurrent, step, stepType: s.type ?? 'Step', stepOwner: s.owner ?? '', required: !!s.required, status: st.status, assignedTo, dueDate: st.dueDate, notes, action, nextAction: nextActionText(action, step, deal.customer, track, notes), priority, daysOverdue });
      }
      dealItems.sort(compareItems); items.push(...dealItems);
      if (dealItems.length || !opts.assignee) {
        const reqOpen = reqStates.filter((x) => x.status !== 'Done');
        deals.push({ track, customer: deal.customer, wsId: deal.wsId, name: deal.name, owner: deal.owner ?? '', expiry: deal.expiry ?? '', currentStage: currentStage || 'Complete', requiredDone: reqStates.length - reqOpen.length, requiredTotal: reqStates.length, open: dealItems.length, blocked: dealItems.filter((i) => i.status === 'Blocked').length, overdue: dealItems.filter((i) => i.daysOverdue > 0).length, nextAction: dealItems[0]?.nextAction ?? (currentStage ? '' : 'All required steps done.') });
        const stageName = currentStage || 'Complete'; stageCounts.set(stageName, (stageCounts.get(stageName) ?? 0) + 1);
      }
    }
  }
  items.sort(compareItems);
  deals.sort((a, b) => b.blocked - a.blocked || b.overdue - a.overdue || a.customer.localeCompare(b.customer) || a.wsId.localeCompare(b.wsId));
  const trackSet = new Set(tracks.map((t) => t.toLowerCase())), completed: CompletedItem[] = [];
  for (const row of index.values()) {
    if (asStatus(row.status) !== 'Done') continue;
    const day = row.completedOn ?? '';
    if (!day || day < periodStart || day > opts.today || !trackSet.has((row.track ?? '').trim().toLowerCase())) continue;
    if (opts.customer && !sameCustomer(row.customer ?? '', opts.customer)) continue;
    const assignedTo = (row.assignedTo ?? '').trim(); if (!assigneeOk(assignedTo)) continue;
    completed.push({ track: row.track ?? '', customer: row.customer ?? '', dealWsId: row.dealWsId, stage: row.stage ?? '', step: row.title, completedOn: day, assignedTo });
  }
  completed.sort((a, b) => b.completedOn.localeCompare(a.completedOn) || a.customer.localeCompare(b.customer));
  const byAction = ACTION_TYPES.map((action) => ({ action, count: items.filter((i) => i.action === action).length })).filter((x) => x.count > 0);
  const byStage = [...stageCounts].map(([stage, n]) => ({ stage, deals: n })).sort((a, b) => Number(a.stage === 'Complete') - Number(b.stage === 'Complete') || b.deals - a.deals);
  return { options: opts, tracks, tracksWithoutPlaybook: opts.track ? [] : tracksResult.without, items, deals, completed,
    totals: { open: items.length, inProgress: items.filter((i) => i.status === 'In progress').length, blocked: items.filter((i) => i.status === 'Blocked').length, overdue: items.filter((i) => i.daysOverdue > 0).length, dueSoon: items.filter((i) => i.priority === 'Due soon').length, unassigned: items.filter((i) => !i.assignedTo).length, completedInPeriod: completed.length, deals: deals.length, dealsComplete: deals.filter((d) => d.currentStage === 'Complete').length },
    byAction, byStage };
}
export function scopeLabel(o: ReportOptions) { return [o.track || 'All tracks', o.customer || 'All customers', o.assignee === UNASSIGNED ? 'Unassigned' : o.assignee ? `Assigned to ${o.assignee}` : 'Anyone', o.scope === 'current' ? 'Current stage' : 'All open steps', o.requiredOnly ? 'Required steps' : 'Required and optional steps'].join(' · '); }
export function summaryText(r: TodoReport, generatedAt: string) {
  const t = r.totals, lines = [`Incentive progress report — ${generatedAt}`, `Scope: ${scopeLabel(r.options)}`, HANDLING_LABEL, '', `Open to-dos: ${t.open} (blocked ${t.blocked}, overdue ${t.overdue}, due in 7 days ${t.dueSoon}, unassigned ${t.unassigned})`, `Completed in the last ${r.options.periodDays} days: ${t.completedInPeriod}`, `Deals: ${t.deals} tracked, ${t.dealsComplete} with every required step done`];
  if (r.byStage.length) lines.push(`Deals by current stage: ${r.byStage.map((s) => `${s.stage} ${s.deals}`).join(', ')}`);
  lines.push('', 'Next actions:');
  for (const { action, count } of r.byAction) { lines.push(`${action} (${count})`); for (const i of r.items.filter((x) => x.action === action).slice(0, 5)) { const meta = [i.assignedTo || 'unassigned', i.dueDate ? `due ${fmtDate(i.dueDate)}` : ''].filter(Boolean).join(', '); lines.push(`  - ${i.customer ? `${i.customer} ${i.dealWsId}` : i.dealWsId} (${i.track}, ${i.stage}): ${i.nextAction} [${meta}]`); } if (count > 5) lines.push(`  - …and ${count - 5} more`); }
  if (!r.byAction.length) lines.push('  None. Every in-scope step is done.'); return lines.join('\n');
}
const itemHeaders = ['Priority', 'Next action type', 'Next action', 'Track', 'Customer', 'Deal WS-ID', 'Deal', 'Stage', 'Current stage', 'Step', 'Step type', 'Step owner', 'Required', 'Status', 'Assigned to', 'Due', 'Days overdue', 'Notes'];
const itemRow = (i: TodoItem) => [i.priority, i.action, i.nextAction, i.track, i.customer, i.dealWsId, i.dealName, i.stage, i.inCurrentStage ? 'Yes' : 'No', i.step, i.stepType, i.stepOwner, i.required ? 'Yes' : 'No', i.status, i.assignedTo, i.dueDate, i.daysOverdue || '', i.notes];
export function reportCsv(r: TodoReport) { const esc = (v: string | number) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }; return [itemHeaders, ...r.items.map(itemRow)].map((row) => row.map(esc).join(',')).join('\r\n'); }
export { itemHeaders, itemRow };

export function safeCell(value: string | number): string | number { if (typeof value === 'number') return value; return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value; }
