/** Deals merged from the lifecycle export, the Deal Activity report and tracked opportunities. */
import { custKey } from './lca-format';
import { Deal, Opportunity } from './lca.models';
import type { ActivityRecord } from './activity-report';

/** A deal that can carry playbook steps on the board. */
export interface BoardDeal {
  wsId: string;
  name: string;
  customer: string;
  track: string;
  expiry: string | null;
  owner: string | null;
}

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/**
 * Every deal known for a track or use case (a playbook can target either, e.g. "Meraki" or
 * "Foundational Networking and Security for Meraki"). Deals are matched by WS-ID; the first source
 * with a value wins. An opportunity matches by its own track, or by a WS-ID the exports place in the use case.
 */
export function dealsForTrack(track: string, deals: Deal[], activities: ActivityRecord[], opportunities: Opportunity[]): BoardDeal[] {
  const t = norm(track);
  const byId = new Map<string, BoardDeal>();
  const add = (d: BoardDeal) => {
    const id = d.wsId.trim().toUpperCase();
    if (!id) return;
    const prev = byId.get(id);
    if (!prev) {
      byId.set(id, { ...d, wsId: id });
      return;
    }
    prev.customer ||= d.customer;
    prev.name ||= d.name;
    prev.expiry ??= d.expiry;
    prev.owner ??= d.owner;
  };
  const useCaseIds = new Set<string>();
  for (const d of deals) if (norm(d.useCase) === t) useCaseIds.add(d.wsId.trim().toUpperCase());
  for (const a of activities) if (norm(a.subTrack) === t) useCaseIds.add(a.dealWsId.trim().toUpperCase());
  for (const o of opportunities) {
    if (norm(o.track) !== t && !useCaseIds.has((o.externalId ?? '').trim().toUpperCase())) continue;
    add({ wsId: o.externalId?.trim() || `SP-${o.id}`, name: o.title ?? '', customer: o.customer ?? '', track, expiry: o.expiry?.slice(0, 10) ?? null, owner: o.owner?.trim() || null });
  }
  for (const d of deals) {
    if (norm(d.track) !== t && norm(d.useCase) !== t) continue;
    add({ wsId: d.wsId, name: d.dealName, customer: d.customer, track, expiry: d.incentiveExpiry || null, owner: null });
  }
  for (const a of activities) {
    if (norm(a.track) !== t && norm(a.subTrack) !== t) continue;
    add({ wsId: a.dealWsId, name: a.dealName ?? '', customer: a.customer, track, expiry: a.expiry, owner: null });
  }
  return [...byId.values()].sort((a, b) => a.customer.localeCompare(b.customer) || a.wsId.localeCompare(b.wsId));
}

/** Tracks with deals in any source, with their deal counts. */
export function dealTracks(deals: Deal[], activities: ActivityRecord[], opportunities: Opportunity[]): Map<string, number> {
  const ids = new Map<string, Set<string>>();
  const add = (track: string | null | undefined, id: string) => {
    const t = (track ?? '').trim();
    if (!t || !id) return;
    const set = ids.get(t) ?? new Set<string>();
    set.add(id.trim().toUpperCase());
    ids.set(t, set);
  };
  for (const d of deals) add(d.track, d.wsId);
  for (const a of activities) add(a.track, a.dealWsId);
  for (const o of opportunities) add(o.track, o.externalId?.trim() || `SP-${o.id}`);
  return new Map([...ids].map(([t, s]) => [t, s.size]));
}

export const sameCustomer = (a: string, b: string) => custKey(a) === custKey(b);

/** Use cases (sub-tracks) seen in the exports, for naming a playbook that targets one use case. */
export function knownUseCases(deals: Deal[], activities: ActivityRecord[]): string[] {
  const set = new Set<string>();
  for (const d of deals) if (d.useCase?.trim()) set.add(d.useCase.trim());
  for (const a of activities) if (a.subTrack?.trim()) set.add(a.subTrack.trim());
  return [...set].sort((a, b) => a.localeCompare(b));
}

/**
 * Deals no active playbook covers, by track: a deal is covered when a playbook targets its track or
 * its use case. Returns "Track" or "Track: Use case" labels with deal counts.
 */
export function uncoveredDeals(hasPlaybook: (name: string) => boolean, deals: Deal[], activities: ActivityRecord[], opportunities: Opportunity[]): { label: string; deals: number }[] {
  const seen = new Map<string, { track: string; useCase: string }>();
  const note = (id: string, track: string | null | undefined, useCase: string | null | undefined) => {
    const k = id.trim().toUpperCase();
    if (!k || !(track ?? '').trim()) return;
    const prev = seen.get(k);
    if (!prev) seen.set(k, { track: (track ?? '').trim(), useCase: (useCase ?? '').trim() });
    else if (!prev.useCase && useCase) prev.useCase = useCase.trim();
  };
  for (const d of deals) note(d.wsId, d.track, d.useCase);
  for (const a of activities) note(a.dealWsId, a.track, a.subTrack);
  for (const o of opportunities) note(o.externalId?.trim() || `SP-${o.id}`, o.track, null);
  const counts = new Map<string, number>();
  for (const { track, useCase } of seen.values()) {
    if (hasPlaybook(track) || (useCase && hasPlaybook(useCase))) continue;
    const label = useCase && useCase !== track ? `${track}: ${useCase}` : track;
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([label, count]) => ({ label, deals: count })).sort((a, b) => a.label.localeCompare(b.label));
}
