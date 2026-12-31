/** Program, playbook and checklist rules shared by several LCA pages. */
import { BOARD_STATUSES, BoardStatus, Playbook, PlaybookStep, Program, Stage, StepProgress } from './lca.models';

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

export const CISCO_PROGRAM_TITLE = 'Cisco Lifecycle Incentives';

export function findCiscoProgram(programs: Program[]): Program | undefined {
  return programs.find((p) => norm(p.title) === norm(CISCO_PROGRAM_TITLE));
}

/** Stages for a program + track: that track's own stages when it has any, else the program-wide ones. */
export function stagesFor(stages: Stage[], programId: number | null | undefined, track: string | null | undefined): Stage[] {
  const t = norm(track);
  const own = stages.filter((s) => s.programId === programId);
  const trackSpecific = t ? own.filter((s) => norm(s.track) === t) : [];
  const list = trackSpecific.length ? trackSpecific : own.filter((s) => !norm(s.track));
  return [...list].sort((a, b) => (a.stageOrder ?? 0) - (b.stageOrder ?? 0) || a.id - b.id);
}

/** The active playbook for a track: the most recent document date wins when several are active. */
export function playbookForTrack(playbooks: Playbook[], track: string): Playbook | undefined {
  const t = norm(track);
  return playbooks
    .filter((p) => norm(p.track) === t && (p.status ?? 'Active') !== 'Archived')
    .sort((a, b) => (b.documentDate ?? '').localeCompare(a.documentDate ?? '') || b.id - a.id)[0];
}

/** Steps for one playbook, in stage then step order. */
export function stepsOf(steps: PlaybookStep[], playbookId: number | undefined): PlaybookStep[] {
  return steps
    .filter((s) => s.playbookId === playbookId)
    .sort((a, b) => (a.stageOrder ?? 0) - (b.stageOrder ?? 0) || (a.stepOrder ?? 0) - (b.stepOrder ?? 0) || a.id - b.id);
}

/** Stage names of a playbook (stored one per line). */
export function stagesOf(playbook: Playbook): string[] {
  return (playbook.stageList ?? '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
}

/** Maps a Cisco activity type to a playbook stage, e.g. "Cisco IQ Integrate" on track "Cisco IQ" -> "Integrate". */
export function stageForActivity(activityType: string, track: string, stages: string[]): string | null {
  const a = norm(activityType);
  const t = norm(track);
  const stripped = t && a.startsWith(t) ? a.slice(t.length).trim() : a;
  return stages.find((s) => s.toLowerCase() === stripped) ?? stages.find((s) => a.endsWith(s.toLowerCase())) ?? null;
}

export function asStatus(value: string | null | undefined): BoardStatus {
  return (BOARD_STATUSES as readonly string[]).includes(value ?? '') ? (value as BoardStatus) : 'To do';
}

/** Identifies one playbook step on one deal. */
export const progressKey = (dealWsId: string, stepId: number) => `${dealWsId.trim().toUpperCase()}#${stepId}`;

/** Latest progress row per deal + step (a duplicate created by two people resolves to the newest edit). */
export function indexProgress(rows: StepProgress[]): Map<string, StepProgress> {
  const map = new Map<string, StepProgress>();
  for (const r of rows) {
    if (!r.dealWsId || typeof r.stepId !== 'number') continue;
    const key = progressKey(r.dealWsId, r.stepId);
    const prev = map.get(key);
    const newer = !prev || (r.modified ?? '') > (prev.modified ?? '') || ((r.modified ?? '') === (prev.modified ?? '') && r.id > prev.id);
    if (newer) map.set(key, r);
  }
  return map;
}
