import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, forkJoin } from 'rxjs';
import { LcaDataService, lcaErrorMessage } from '../lca-data.service';
import { num, usd } from '../lca-format';
import { Opportunity, Program, ROLLUP_PHASE_ORDER, Stage } from '../lca.models';
import { LcaBarChartComponent } from '../ui/lca-bar-chart.component';
import { LcaBadgeComponent, LcaKpiComponent } from '../ui/lca-kpi.component';
import { LCA_UI } from '../ui/lca-ui';
import { LcaProgramDialogComponent } from './incentive-forms';
import { CISCO_LCI } from './stage-templates';

const PHASES = [...ROLLUP_PHASE_ORDER, 'No stage'];
const COLORS = ['#6366f1', '#2563eb', '#0891b2', '#d97706', '#16a34a', '#6b7280', '#a1a1aa'];
@Component({
  selector: 'app-lca-programs', standalone: true, imports: [RouterLink, LcaBarChartComponent, LcaBadgeComponent, LcaKpiComponent, LcaProgramDialogComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mx-auto w-full max-w-[1500px] space-y-4 px-6 py-5">
      <div class="flex flex-wrap items-center justify-between gap-3"><h1 [class]="ui.title">Incentive programs</h1><div class="flex flex-wrap gap-2">
        @if (!loading() && !error() && !hasCisco()) {<button [class]="ui.button" [disabled]="quickSaving()" (click)="addCisco()">{{ quickSaving() ? 'Adding…' : 'Add Cisco Lifecycle Incentives' }}</button>}
        <button [class]="ui.primary" (click)="dialog.set(true)">New program</button>
      </div></div>
      <p class="sr-only" aria-live="polite">{{ announcement() }}</p>
      @if (actionError()) {<p role="alert" [class]="ui.error">{{ actionError() }}</p>}
      @if (loading()) {<p [class]="ui.muted" role="status">Loading programs…</p>}
      @else if (error()) {<div [class]="ui.error" role="alert">{{ error() }} <button [class]="ui.button" (click)="load()">Retry</button></div>}
      @else if (!programs().length) {<section [class]="ui.card + ' p-6 text-center'"><h2 [class]="ui.heading">No incentive programs yet</h2><p [class]="ui.muted + ' my-3'">Add a manufacturer program to start tracking opportunities through your own stages.</p><button [class]="ui.primary" (click)="dialog.set(true)">New program</button></section>}
      @else {
        <div class="grid grid-cols-2 gap-3 lg:grid-cols-4"><app-lca-kpi label="Tracked opportunities" [value]="num.format(totals().count)" [detail]="'across ' + programs().length + ' programs'"/><app-lca-kpi label="Expected incentives" [value]="usd.format(totals().expected)"/><app-lca-kpi label="Claimed" [value]="usd.format(totals().claimed)"/><app-lca-kpi label="Paid" [value]="usd.format(totals().paid)"/></div>
        <app-lca-bar-chart title="Opportunities by rollup phase" [summary]="num.format(totals().count) + ' opportunities; each program’s stages roll up to six common phases.'" [categories]="categories()" [series]="series()" [horizontal]="true" [stacked]="true" [height]="chartHeight()" />
        <section [class]="ui.card + ' space-y-3 p-4'"><h2 [class]="ui.heading">Programs by manufacturer</h2><div class="overflow-x-auto"><table [class]="ui.table"><caption class="sr-only">Incentive programs with opportunity totals</caption><thead><tr>@for (h of headings; track h) {<th scope="col" [class]="ui.th">{{ h }}</th>}</tr></thead><tbody>
          @for (s of summary(); track s.program.id) {<tr><th scope="row" [class]="ui.td"><a [routerLink]="['/lca/programs', s.program.id]" [class]="ui.link">{{ s.program.title }} ›</a></th><td [class]="ui.td">{{ s.program.manufacturer }}</td><td [class]="ui.td">{{ s.program.programType }}</td><td [class]="ui.td">@if (s.program.status) {<app-lca-badge [tone]="s.program.status === 'Active' ? 'green' : 'gray'">{{ s.program.status }}</app-lca-badge>}</td><td [class]="ui.td">{{ num.format(s.count) }}</td><td [class]="ui.td">{{ usd.format(s.expected) }}</td><td [class]="ui.td">{{ usd.format(s.claimed) }}</td><td [class]="ui.td">{{ usd.format(s.paid) }}</td></tr>}
        </tbody></table></div></section>
      }
      @if (dialog()) {<app-lca-program-dialog [programs]="programs()" (closed)="dialog.set(false)" (saved)="programSaved($event)" />}
    </div>`,
})
export class LcaProgramsComponent {
  private readonly data = inject(LcaDataService);
  protected readonly ui = LCA_UI; protected readonly usd = usd; protected readonly num = num;
  protected readonly headings = ['Program', 'Manufacturer', 'Type', 'Status', 'Opportunities', 'Expected', 'Claimed', 'Paid'];
  protected readonly programs = signal<Program[]>([]); protected readonly stages = signal<Stage[]>([]); protected readonly opportunities = signal<Opportunity[]>([]);
  protected readonly loading = signal(true); protected readonly error = signal(''); protected readonly actionError = signal(''); protected readonly quickSaving = signal(false); protected readonly dialog = signal(false); protected readonly announcement = signal('');
  protected readonly hasCisco = computed(() => this.programs().some(p => p.title.trim().toLowerCase() === String(CISCO_LCI.title).toLowerCase()));
  protected readonly summary = computed(() => {
    const stagePhase = new Map(this.stages().map(s => [s.id, s.phase || 'No stage']));
    return this.programs().map(program => {
      const mine = this.opportunities().filter(o => o.programId === program.id);
      const phases = Object.fromEntries(PHASES.map(p => [p, 0]));
      for (const o of mine) { const phase = o.stageId == null ? 'No stage' : stagePhase.get(o.stageId) ?? 'No stage'; phases[phase] = (phases[phase] ?? 0) + 1; }
      return { program, count: mine.length, expected: mine.reduce((n, o) => n + (o.expected ?? 0), 0), claimed: mine.reduce((n, o) => n + (o.claimed ?? 0), 0), paid: mine.reduce((n, o) => n + (o.paid ?? 0), 0), phases };
    }).sort((a, b) => (a.program.manufacturer ?? '').localeCompare(b.program.manufacturer ?? '') || a.program.title.localeCompare(b.program.title));
  });
  protected readonly totals = computed(() => this.summary().reduce((t, s) => ({ count: t.count + s.count, expected: t.expected + s.expected, claimed: t.claimed + s.claimed, paid: t.paid + s.paid }), { count: 0, expected: 0, claimed: 0, paid: 0 }));
  protected readonly categories = computed(() => this.summary().map(s => s.program.title));
  protected readonly series = computed(() => PHASES.map((name, i) => ({ name, color: COLORS[i], data: this.summary().map(s => s.phases[name] ?? 0) })));
  protected readonly chartHeight = computed(() => Math.max(160, this.summary().length * 44 + 70));
  constructor() { void this.load(); }
  protected async load(): Promise<void> { this.loading.set(true); this.error.set(''); try { const r = await firstValueFrom(forkJoin({ programs: this.data.list('programs'), stages: this.data.list('stages'), opportunities: this.data.list('opportunities') })); this.programs.set(r.programs); this.stages.set(r.stages); this.opportunities.set(r.opportunities); } catch (e) { this.error.set(lcaErrorMessage(e)); } finally { this.loading.set(false); } }
  protected programSaved(p: Program): void { this.programs.update(rows => [...rows, p]); this.dialog.set(false); this.announcement.set(`Saved program ${p.title}. ${this.programs().length} programs.`); }
  protected async addCisco(): Promise<void> { if (this.quickSaving()) return; this.quickSaving.set(true); this.actionError.set(''); try { this.programSaved(await firstValueFrom(this.data.create('programs', CISCO_LCI))); } catch (e) { this.actionError.set(lcaErrorMessage(e)); } finally { this.quickSaving.set(false); } }
}
