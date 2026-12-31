import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom, forkJoin } from 'rxjs';
import { LcaDataService, lcaErrorMessage } from '../lca-data.service';
import { fmtDate, isoToday, num, usd } from '../lca-format';
import { Deal, Opportunity, Program, ROLLUP_PHASE_ORDER, Stage } from '../lca.models';
import { stagesFor } from '../lca-shared';
import { LcaBadgeComponent } from '../ui/lca-kpi.component';
import { LCA_UI } from '../ui/lca-ui';
import { LcaOpportunityDialogComponent, LcaProgramDialogComponent } from './incentive-forms';
import { LcaStageEditorComponent } from './stage-editor.component';

interface Column { key: string; title: string; phase: string | null; items: Opportunity[] }
@Component({
  selector: 'app-lca-program-detail', standalone: true, imports: [RouterLink, FormsModule, LcaBadgeComponent, LcaProgramDialogComponent, LcaOpportunityDialogComponent, LcaStageEditorComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mx-auto w-full max-w-[1500px] space-y-4 px-6 py-5">
      @if (loading()) {<p [class]="ui.muted" role="status">Loading program…</p>}
      @else if (error()) {<div role="alert" [class]="ui.error">{{ error() }} <button [class]="ui.button" (click)="load()">Retry</button></div>}
      @else if (!program()) {<p [class]="ui.muted">That program wasn't found. <a routerLink="/lca/programs" [class]="ui.link">Back to programs</a></p>}
      @else if (program(); as p) {
        <div class="flex flex-wrap items-end justify-between gap-3"><div><nav aria-label="Breadcrumb" [class]="ui.muted"><a routerLink="/lca/programs" [class]="ui.link">Programs</a> / <span aria-current="page">{{ p.title }}</span></nav><h1 [class]="ui.title">{{ p.title }} <span [class]="ui.muted">{{ p.manufacturer }}{{ p.programType ? ' · ' + p.programType : '' }}</span> <button [class]="ui.button" aria-label="Edit program" (click)="editProgram.set(true)">Edit</button></h1></div><div class="flex flex-wrap items-end gap-2"><div><label for="prog-track" [class]="ui.label">Track</label><select id="prog-track" [class]="ui.input" [ngModel]="track()" (ngModelChange)="track.set($event)"><option value="">All tracks (rolled up)</option>@for (t of tracks(); track t) {<option [value]="t">{{ t }}</option>}</select></div><button [class]="ui.primary" (click)="newOpportunity()">New opportunity</button></div></div>
        <p class="sr-only" aria-live="polite">{{ announcement() }}</p>
        @if (actionError()) {<p role="alert" [class]="ui.error">{{ actionError() }}</p>}
        <div class="grid gap-4 xl:grid-cols-[1fr_340px]"><section aria-labelledby="pipeline-heading" class="min-w-0 space-y-2"><div class="flex flex-wrap items-baseline justify-between gap-2"><h2 id="pipeline-heading" [class]="ui.heading">{{ track() ? track() + ' pipeline' : 'Pipeline by rollup phase' }}</h2><p [class]="ui.muted">{{ num.format(visibleOpps().length) }} opportunities · {{ usd.format(expected(visibleOpps())) }} expected</p></div>
          @if (track() && !scopedStages().length) {<p [class]="ui.card + ' p-4 ' + ui.muted">Define stages for this program (right) to build its pipeline.</p>}
          <div class="flex gap-3 overflow-x-auto pb-2" role="list" aria-label="Pipeline columns">@for (col of columns(); track col.key) {<div role="listitem" class="w-64 shrink-0 rounded-lg border border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-800/40"><div class="flex items-baseline justify-between gap-2 border-b border-gray-200 px-3 py-2 dark:border-gray-700"><h3 [class]="ui.heading">{{ col.title }}</h3><span class="text-xs text-gray-500 dark:text-gray-400">{{ col.items.length }} · {{ usd.format(expected(col.items)) }}</span></div>@if (track() && col.phase) {<p class="px-3 pt-1 text-xs text-gray-500 dark:text-gray-400">Rolls up to {{ col.phase }}</p>}<ul class="space-y-2 p-2">@for (o of col.items; track o.id) {<li [class]="ui.card + ' space-y-1 p-3 text-sm'"><div class="flex items-start justify-between gap-1"><p class="font-medium text-gray-800 dark:text-white/90">{{ o.title }}</p><div class="flex gap-1"><button [class]="ui.button" [attr.aria-label]="'Edit ' + o.title" (click)="editOpportunity(o)">Edit</button><button [class]="ui.danger" [attr.aria-label]="'Delete ' + o.title" [disabled]="busy()" (click)="removeOpportunity(o)">×</button></div></div><p [class]="ui.muted">{{ customerTrack(o) }}</p><div class="flex flex-wrap items-center gap-1 text-xs text-gray-600 dark:text-gray-400">@if (o.expected !== null) {<span>{{ usd.format(o.expected) }}</span>} @if (o.owner) {<span>· {{ o.owner }}</span>} @if (!track() && stageName(o.stageId)) {<app-lca-badge tone="blue">{{ stageName(o.stageId) }}</app-lca-badge>}</div>@if (o.nextStep) {<p class="text-xs text-gray-700 dark:text-gray-300">Next: {{ o.nextStep }} @if (o.nextStepDate) { · @if (o.nextStepDate.slice(0, 10) < today) {<app-lca-badge tone="red">Overdue {{ fmtDate(o.nextStepDate) }}</app-lca-badge>} @else { {{ fmtDate(o.nextStepDate) }} }}</p>}
            @if (options(o).length) {<label [for]="'move-' + o.id" class="sr-only">Stage for {{ o.title }}</label><select [id]="'move-' + o.id" [class]="ui.input" [ngModel]="selectedStage(o)" (ngModelChange)="move(o, $event)" [disabled]="busy()"><option [ngValue]="null" disabled>Set stage</option>@for (s of options(o); track s.id) {<option [ngValue]="s.id">{{ s.title }}</option>}</select>}
          </li>} @empty {<li class="py-3 text-center text-xs text-gray-500 dark:text-gray-400">None</li>}</ul></div>}</div>
        </section><app-lca-stage-editor [programId]="programId" [track]="track()" [stages]="stages()" [usedStageIds]="usedStageIds()" (changed)="stagesChanged($event)" /></div>
        @if (editProgram()) {<app-lca-program-dialog [initial]="p" [programs]="programs()" (closed)="editProgram.set(false)" (saved)="programSaved($event)" />}
        @if (opportunityDialog()) {<app-lca-opportunity-dialog [initial]="editingOpportunity()" [defaultProgramId]="programId" [defaultTrack]="track()" [programs]="programs()" [stages]="stages()" (closed)="opportunityDialog.set(false)" (saved)="opportunitySaved($event)" />}
      }
    </div>`,
})
export class LcaProgramDetailComponent {
  private readonly data = inject(LcaDataService); private readonly route = inject(ActivatedRoute);
  protected readonly programId = Number(this.route.snapshot.paramMap.get('id'));
  protected readonly ui = LCA_UI; protected readonly usd = usd; protected readonly num = num; protected readonly fmtDate = fmtDate; protected readonly today = isoToday();
  protected readonly programs = signal<Program[]>([]); protected readonly stages = signal<Stage[]>([]); protected readonly opportunities = signal<Opportunity[]>([]); protected readonly deals = signal<Deal[]>([]);
  protected readonly loading = signal(true); protected readonly error = signal(''); protected readonly actionError = signal(''); protected readonly busy = signal(false); protected readonly track = signal(''); protected readonly editProgram = signal(false); protected readonly opportunityDialog = signal(false); protected readonly editingOpportunity = signal<Opportunity | null>(null); protected readonly announcement = signal('');
  protected readonly program = computed(() => this.programs().find(p => p.id === this.programId));
  protected readonly programOpps = computed(() => this.opportunities().filter(o => o.programId === this.programId));
  protected readonly usedStageIds = computed(() => this.programOpps().map(o => o.stageId).filter((v): v is number => v !== null));
  protected readonly tracks = computed(() => { const p = this.program(); const isCisco = (p?.manufacturer ?? '').toLowerCase() === 'cisco' && /lifecycle/i.test(p?.title ?? ''); return [...new Set([...this.stages().filter(s => s.programId === this.programId).map(s => s.track), ...this.programOpps().map(o => o.track), ...(isCisco ? this.deals().map(d => d.track) : [])].map(s => s?.trim()).filter((s): s is string => !!s))].sort((a, b) => a.localeCompare(b)); });
  protected readonly scopedStages = computed(() => stagesFor(this.stages(), this.programId, this.track()));
  protected readonly visibleOpps = computed(() => this.track() ? this.programOpps().filter(o => (o.track ?? '').trim().toLowerCase() === this.track().trim().toLowerCase()) : this.programOpps());
  protected readonly columns = computed<Column[]>(() => {
    const cols: Column[] = this.track() ? this.scopedStages().map(s => ({ key: String(s.id), title: s.title, phase: s.phase, items: [] })) : ROLLUP_PHASE_ORDER.map(p => ({ key: p, title: p, phase: p, items: [] }));
    const other: Column = { key: '__nostage__', title: this.track() ? 'No stage / other' : 'No stage', phase: null, items: [] };
    const byId = new Map(this.stages().map(s => [s.id, s]));
    for (const o of this.visibleOpps()) { const key = this.track() ? String(o.stageId) : (o.stageId == null ? '' : byId.get(o.stageId)?.phase ?? ''); (cols.find(c => c.key === key) ?? other).items.push(o); }
    return other.items.length ? [...cols, other] : cols;
  });
  constructor() { void this.load(); }
  protected async load(): Promise<void> {
    this.loading.set(true); this.error.set('');
    try { const r = await firstValueFrom(forkJoin({ programs: this.data.list('programs'), stages: this.data.list('stages'), opportunities: this.data.list('opportunities') })); this.programs.set(r.programs); this.stages.set(r.stages); this.opportunities.set(r.opportunities); const p = r.programs.find(x => x.id === this.programId); if ((p?.manufacturer ?? '').toLowerCase() === 'cisco' && /lifecycle/i.test(p?.title ?? '')) this.deals.set(await firstValueFrom(this.data.dataset('deals'))); }
    catch (e) { this.error.set(lcaErrorMessage(e)); } finally { this.loading.set(false); }
  }
  protected expected(rows: Opportunity[]): number { return rows.reduce((n, o) => n + (o.expected ?? 0), 0); }
  protected options(o: Opportunity): Stage[] { return stagesFor(this.stages(), this.programId, o.track); }
  protected selectedStage(o: Opportunity): number | null { return this.options(o).some(s => s.id === o.stageId) ? o.stageId : null; }
  protected stageName(id: number | null): string { return this.stages().find(s => s.id === id)?.title ?? ''; }
  protected customerTrack(o: Opportunity): string { return [o.customer, o.track].filter(Boolean).join(' · '); }
  protected newOpportunity(): void { this.editingOpportunity.set(null); this.opportunityDialog.set(true); }
  protected editOpportunity(o: Opportunity): void { this.editingOpportunity.set(o); this.opportunityDialog.set(true); }
  protected programSaved(p: Program): void { this.programs.update(rows => rows.map(x => x.id === p.id ? p : x)); this.editProgram.set(false); this.announcement.set(`Saved program ${p.title}.`); }
  protected opportunitySaved(o: Opportunity): void { this.opportunities.update(rows => rows.some(x => x.id === o.id) ? rows.map(x => x.id === o.id ? o : x) : [...rows, o]); this.opportunityDialog.set(false); this.announcement.set(`Saved ${o.title}.`); }
  protected async move(o: Opportunity, stageId: number | null): Promise<void> { if (this.busy() || stageId === null) return; this.busy.set(true); this.actionError.set(''); try { const updated = await firstValueFrom(this.data.update('opportunities', o.id, { stageId })); this.opportunities.update(rows => rows.map(x => x.id === o.id ? updated : x)); this.announcement.set(`Moved ${o.title} to ${this.stageName(stageId)}.`); } catch (e) { this.actionError.set(lcaErrorMessage(e)); } finally { this.busy.set(false); } }
  protected async removeOpportunity(o: Opportunity): Promise<void> { if (this.busy() || !window.confirm(`Delete "${o.title}"? This removes it from the shared opportunities list.`)) return; this.busy.set(true); this.actionError.set(''); try { await firstValueFrom(this.data.remove('opportunities', o.id)); this.opportunities.update(rows => rows.filter(x => x.id !== o.id)); this.announcement.set(`Deleted ${o.title}.`); } catch (e) { this.actionError.set(lcaErrorMessage(e)); } finally { this.busy.set(false); } }
  protected async stagesChanged(message: string): Promise<void> { try { const r = await firstValueFrom(forkJoin({ stages: this.data.list('stages'), opportunities: this.data.list('opportunities') })); this.stages.set(r.stages); this.opportunities.set(r.opportunities); if (message) this.announcement.set(message); } catch (e) { this.actionError.set(lcaErrorMessage(e)); } }
}
