import { ChangeDetectionStrategy, Component, ElementRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { ActivityRecord, storedReport } from '../activity-report';
import { dealsForTrack } from '../board-deals';
import { LcaDataService, lcaErrorMessage } from '../lca-data.service';
import { Deal, Opportunity, Playbook, PlaybookStep, StepProgress } from '../lca.models';
import { fmtDate, isoToday, num, TONE } from '../lca-format';
import { LCA_UI } from '../ui/lca-ui';
import { LcaSelectValue } from '../ui/lca-select-value.directive';
import { LcaBadgeComponent, LcaKpiComponent } from '../ui/lca-kpi.component';
import { ACTION_INFO, buildReport, HANDLING_LABEL, itemHeaders, itemRow, PRIORITY_TONE, reportCsv, reportTracks, scopeLabel, summaryText, safeCell, TodoItem, TodoReport, UNASSIGNED } from './todo-report';

const PERIODS = [7, 14, 30, 90];
const ALL = '__all__';
@Component({
  selector: 'app-lca-reports', standalone: true, imports: [LcaSelectValue, RouterLink, LcaKpiComponent, LcaBadgeComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="space-y-6">
      <header class="flex flex-wrap items-end justify-between gap-3">
        <div><h1 [class]="ui.title">Progress report</h1><p class="mt-1 max-w-3xl" [class]="ui.muted">Open playbook to-dos with the next action for each. Run the report any time; filters are saved in the page link.</p></div>
        <div class="flex flex-wrap gap-2">
          <button type="button" [class]="ui.button" [disabled]="loading() || running()" (click)="refresh()">{{ running() ? 'Running…' : 'Run report' }}</button>
          <button type="button" [class]="ui.button" [disabled]="loading()" (click)="copySummary()">Copy summary</button>
          <button type="button" [class]="ui.button" [disabled]="loading() || !report().items.length" (click)="downloadCsv()">Download CSV</button>
          <button type="button" [class]="ui.button" [disabled]="loading()" (click)="downloadExcel()">Download Excel</button>
          <button type="button" [class]="ui.primary" [disabled]="loading() || pdfBusy()" (click)="downloadPdf()">{{ pdfBusy() ? 'Creating PDF…' : 'Download PDF' }}</button>
        </div>
      </header>
      @if (notice()) { <p role="status" class="text-sm text-gray-600 dark:text-gray-300">{{ notice() }}</p> }
      @if (error()) { <div role="alert" [class]="ui.error">{{ error() }} <button type="button" class="ml-2 underline" (click)="refresh()">Retry</button></div> }

      <section [class]="ui.card + ' flex flex-wrap items-end gap-3 p-3'" aria-label="Report filters">
        <label class="grid gap-1"><span [class]="ui.label">Track</span><select [class]="ui.input + ' w-52'" [value]="track() || all" (change)="setFilter('track', valueOf($event) === all ? '' : valueOf($event))"><option [value]="all">All tracks</option>@for (t of tracks(); track t) {<option [value]="t">{{ t }}</option>}</select></label>
        <label class="grid gap-1"><span [class]="ui.label">Customer</span><select [class]="ui.input + ' w-60'" [value]="customer() || all" (change)="setFilter('customer', valueOf($event) === all ? '' : valueOf($event))"><option [value]="all">All customers</option>@for (c of customers(); track c) {<option [value]="c">{{ c }}</option>}</select></label>
        <label class="grid gap-1"><span [class]="ui.label">Assigned to</span><select [class]="ui.input + ' w-48'" [value]="assignee() || all" (change)="setFilter('assignee', valueOf($event) === all ? '' : valueOf($event))"><option [value]="all">Anyone</option><option [value]="unassigned">Unassigned</option>@for (a of assignees(); track a) {<option [value]="a">{{ a }}</option>}</select></label>
        <label class="grid gap-1"><span [class]="ui.label">Completed in</span><select [class]="ui.input + ' w-36'" [value]="periodDays()" (change)="setFilter('period', valueOf($event) === '7' ? '' : valueOf($event))">@for (p of periods; track p) {<option [value]="p">Last {{ p }} days</option>}</select></label>
        <label class="grid gap-1"><span [class]="ui.label">Steps</span><select [class]="ui.input + ' w-40'" [value]="scope()" (change)="setFilter('scope', valueOf($event) === 'all' ? 'all' : '')"><option value="current">Current stage</option><option value="all">All open</option></select></label>
        <label class="flex items-center gap-2 pb-2 text-sm text-gray-700 dark:text-gray-300"><input type="checkbox" class="h-4 w-4 accent-brand-500" [checked]="requiredOnly()" (change)="setFilter('optional', $any($event.target).checked ? '' : '1')">Required steps only</label>
      </section>

      @if (loading()) { <div class="space-y-3" aria-label="Loading report"><div class="h-24 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800"></div><div class="h-64 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800"></div></div> }
      @else if (!tracks().length) { <section [class]="ui.card + ' p-8 text-center'"><h2 [class]="ui.heading">No playbooks yet</h2><p class="mt-1" [class]="ui.muted">Upload a playbook for a track to get to-dos to report on.</p><a class="mt-4 inline-block" [class]="ui.link" routerLink="/lca/playbooks/new">Upload a playbook</a></section> }
      @else {
        <div #reportTarget class="space-y-6 bg-white p-2 text-gray-800 dark:bg-gray-950 dark:text-gray-200">
          <div class="flex flex-wrap items-baseline justify-between gap-2 border-b border-gray-200 pb-3 dark:border-gray-800"><div><h2 class="text-lg font-semibold">Incentive progress report</h2><p [class]="ui.muted">{{ scopeLabel(report().options) }}</p></div><p [class]="ui.muted">Generated {{ generatedAt() }}</p><p class="w-full text-xs text-gray-500 dark:text-gray-400">{{ handlingLabel }}</p></div>
          <section class="grid grid-cols-2 gap-3 md:grid-cols-4" aria-label="Report summary">
            <app-lca-kpi label="Open to-dos" [value]="format(report().totals.open)" [detail]="format(report().totals.inProgress) + ' in progress'" />
            <app-lca-kpi label="Blocked" [value]="format(report().totals.blocked)" />
            <app-lca-kpi label="Overdue" [value]="format(report().totals.overdue)" [detail]="format(report().totals.dueSoon) + ' more due in 7 days'" />
            <app-lca-kpi label="Unassigned" [value]="format(report().totals.unassigned)" />
            <app-lca-kpi [label]="'Completed, last ' + periodDays() + ' days'" [value]="format(report().totals.completedInPeriod)" />
            <app-lca-kpi label="Deals tracked" [value]="format(report().totals.deals)" [detail]="report().tracks.length + ' track' + (report().tracks.length === 1 ? '' : 's')" />
            <app-lca-kpi label="Deals complete" [value]="format(report().totals.dealsComplete)" detail="Every required step done" />
            <app-lca-kpi label="Avg. required progress" [value]="averageProgress() + '%'" />
          </section>
          @if (report().tracksWithoutPlaybook.length) { <details class="text-sm text-gray-500 dark:text-gray-400"><summary class="cursor-pointer">Not in this report: {{ format(report().tracksWithoutPlaybook.length) }} tracks or use cases with deals but no playbook yet</summary><p class="mt-1">{{ report().tracksWithoutPlaybook.join(' · ') }}</p></details> }
          <section class="grid gap-4 xl:grid-cols-2" aria-label="Report charts">
            <article [class]="ui.card + ' p-4'"><h2 [class]="ui.heading">Open to-dos by next action</h2><p class="mt-1 text-xs text-gray-500 dark:text-gray-400">{{ mostCommonAction() }}</p>@if (report().byAction.length) {<div class="mt-4 space-y-3">@for (a of report().byAction; track a.action) {<div class="grid grid-cols-[minmax(7rem,auto)_1fr_auto] items-center gap-2 text-xs"><span>{{ a.action }}</span><div class="h-2 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"><div class="h-full rounded-full" [style.width.%]="actionPercent(a.count)" [style.background]="toneMark(actionInfo[a.action].tone)"></div></div><span class="tabular-nums">{{ a.count }}</span></div>}</div>} @else {<p class="py-10 text-center text-sm" [class]="ui.muted">No open to-dos in scope.</p>}<details class="mt-3 text-xs"><summary class="cursor-pointer text-brand-500">Show data table</summary><table [class]="ui.table"><thead><tr><th [class]="ui.th">Next action</th><th [class]="ui.th">Open to-dos</th></tr></thead><tbody>@for (a of report().byAction; track a.action) {<tr><td [class]="ui.td">{{ a.action }}</td><td [class]="ui.td">{{ a.count }}</td></tr>}</tbody></table></details></article>
            <article [class]="ui.card + ' p-4'"><h2 [class]="ui.heading">Deals by current stage</h2><p class="mt-1 text-xs text-gray-500 dark:text-gray-400">{{ stageSummary() }}</p>@if (report().byStage.length) {<div class="mt-4 flex h-36 items-end gap-2 border-b border-gray-200 dark:border-gray-800">@for (s of report().byStage; track s.stage) {<div class="flex min-w-0 flex-1 flex-col items-center gap-1" [title]="s.stage + ': ' + s.deals"><span class="text-xs tabular-nums">{{ s.deals }}</span><div class="w-full max-w-12 rounded-t bg-blue-500" [style.height.%]="stageHeight(s.deals)" [class.bg-green-500]="s.stage === 'Complete'"></div><span class="w-full truncate text-center text-[10px]">{{ s.stage }}</span></div>}</div>} @else {<p class="py-10 text-center text-sm" [class]="ui.muted">No deals in scope.</p>}<details class="mt-3 text-xs"><summary class="cursor-pointer text-brand-500">Show data table</summary><table [class]="ui.table"><thead><tr><th [class]="ui.th">Current stage</th><th [class]="ui.th">Deals</th></tr></thead><tbody>@for (s of report().byStage; track s.stage) {<tr><td [class]="ui.td">{{ s.stage }}</td><td [class]="ui.td">{{ s.deals }}</td></tr>}</tbody></table></details></article>
          </section>
          <section aria-labelledby="next-actions" class="space-y-3"><div><h2 id="next-actions" class="text-base font-semibold">Next actions</h2><p [class]="ui.muted">Grouped by what needs to happen, most urgent first. Downloads include every row.</p></div>
            @if (groups().length) {<div class="grid gap-4 lg:grid-cols-2">@for (group of groups(); track group.action) {<article [class]="ui.card + ' p-4'"><div class="flex items-start justify-between gap-2"><div><h3 class="flex items-center gap-2 text-sm font-semibold"><span class="h-2.5 w-2.5 rounded-full" [style.background]="toneMark(actionInfo[group.action].tone)"></span>{{ group.action }}</h3><p class="text-xs text-gray-500 dark:text-gray-400">{{ actionInfo[group.action].hint }}</p></div><span class="text-sm font-semibold tabular-nums">{{ format(group.items.length) }}</span></div><ul class="divide-y divide-gray-100 dark:divide-gray-800">@for (item of shownItems(group); track item.key) {<li class="space-y-1 py-2 text-sm"><div class="flex flex-wrap items-center gap-2"><app-lca-badge [tone]="priorityTone[item.priority]">{{ item.priority === 'Overdue' ? 'Overdue ' + item.daysOverdue + 'd' : item.priority }}</app-lca-badge><a [routerLink]="boardLink(item)" class="font-medium hover:underline">{{ item.customer || item.dealWsId }}</a><span class="text-xs text-gray-500 dark:text-gray-400">{{ item.track }} · {{ item.stage }} · {{ item.dealWsId }}</span></div><p>{{ item.nextAction }}</p><p class="text-xs text-gray-500 dark:text-gray-400">{{ item.assignedTo || 'Unassigned' }}{{ item.dueDate ? ' · due ' + formatDate(item.dueDate) : '' }}{{ item.status !== 'To do' ? ' · ' + item.status : '' }}</p></li>}</ul>@if (group.items.length > 8) {<button type="button" class="text-xs text-brand-500 hover:underline" (click)="toggleGroup(group.action)">{{ expandedGroups().has(group.action) ? 'Show fewer' : 'Show all ' + format(group.items.length) }}</button>}</article>}</div> }
            @else {<p [class]="ui.muted">Nothing open. Every step in scope is done. Widen the filters or switch to All open.</p>}
          </section>
          <section [class]="ui.card + ' overflow-x-auto p-0'"><table [class]="ui.table"><caption class="px-4 pt-4 text-left text-base font-semibold">Deal status ({{ format(report().deals.length) }})</caption><thead><tr>@for (head of dealHeaders; track head) {<th [class]="ui.th">{{ head }}</th>}</tr></thead><tbody>@for (d of shownDeals(); track d.track + '#' + d.wsId) {<tr><td [class]="ui.td"><a [routerLink]="boardLink({track:d.track,customer:d.customer,dealWsId:d.wsId})" class="font-medium hover:underline">{{ d.customer || 'Unknown customer' }}</a><span class="block text-xs text-gray-500">{{ d.wsId }}{{ d.owner ? ' · ' + d.owner : '' }}</span></td><td [class]="ui.td">{{ d.track }}</td><td [class]="ui.td">@if (d.currentStage === 'Complete') {<app-lca-badge tone="green">Complete</app-lca-badge>} @else { {{ d.currentStage }} }</td><td [class]="ui.td"><div class="flex min-w-28 items-center gap-2"><div class="h-1.5 flex-1 rounded bg-gray-100 dark:bg-gray-800"><div class="h-full rounded bg-brand-500" [style.width.%]="d.requiredTotal ? d.requiredDone / d.requiredTotal * 100 : 0"></div></div><span class="text-xs tabular-nums">{{ d.requiredDone }}/{{ d.requiredTotal }}</span></div></td><td [class]="ui.td">{{ d.open }}</td><td [class]="ui.td">{{ d.blocked || '' }}</td><td [class]="ui.td">{{ d.overdue || '' }}</td><td [class]="ui.td">{{ d.nextAction }}</td></tr>} @empty {<tr><td [attr.colspan]="8" class="p-4 text-center" [class]="ui.muted">No deals in scope.</td></tr>}</tbody></table>@if (report().deals.length > 50) {<button type="button" class="m-3 text-sm text-brand-500" (click)="showAllDeals.set(!showAllDeals())">{{ showAllDeals() ? 'Show fewer deals' : 'Show all ' + format(report().deals.length) + ' deals' }}</button>}</section>
          <section [class]="ui.card + ' overflow-x-auto p-0'"><table [class]="ui.table"><caption class="px-4 pt-4 text-left text-base font-semibold">Completed in the last {{ periodDays() }} days ({{ format(report().completed.length) }})</caption><thead><tr>@for (head of completedHeaders; track head) {<th [class]="ui.th">{{ head }}</th>}</tr></thead><tbody>@for (c of shownCompleted(); track c.dealWsId + '#' + c.step + '#' + c.completedOn) {<tr><td [class]="ui.td">{{ formatDate(c.completedOn) }}</td><td [class]="ui.td">{{ c.customer }}</td><td [class]="ui.td">{{ c.track }}</td><td [class]="ui.td">{{ c.stage }}</td><td [class]="ui.td">{{ c.step }}</td><td [class]="ui.td">{{ c.assignedTo }}</td></tr>} @empty {<tr><td colspan="6" class="p-4 text-center" [class]="ui.muted">No steps were marked done in this period.</td></tr>}</tbody></table>@if (report().completed.length > 25) {<button type="button" class="m-3 text-sm text-brand-500" (click)="showAllCompleted.set(!showAllCompleted())">{{ showAllCompleted() ? 'Show fewer' : 'Show all ' + format(report().completed.length) }}</button>}</section>
        </div>
      }
    </main>
  `,
})
export class LcaReportsComponent implements OnInit {
  private readonly data = inject(LcaDataService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  protected readonly ui = LCA_UI;
  protected readonly all = ALL;
  protected readonly unassigned = UNASSIGNED;
  protected readonly periods = PERIODS;
  protected readonly handlingLabel = HANDLING_LABEL;
  protected readonly actionInfo = ACTION_INFO;
  protected readonly priorityTone = PRIORITY_TONE;
  protected readonly dealHeaders = ['Customer', 'Track', 'Current stage', 'Required done', 'Open', 'Blocked', 'Overdue', 'Next action'];
  protected readonly completedHeaders = ['Completed', 'Customer', 'Track', 'Stage', 'Step', 'Assigned to'];
  private readonly playbooks = signal<Playbook[]>([]);
  private readonly steps = signal<PlaybookStep[]>([]);
  private readonly progress = signal<StepProgress[]>([]);
  private readonly deals = signal<Deal[]>([]);
  private readonly activities = signal<ActivityRecord[]>([]);
  private readonly opportunities = signal<Opportunity[]>([]);
  protected readonly loading = signal(true);
  protected readonly running = signal(false);
  protected readonly pdfBusy = signal(false);
  protected readonly error = signal('');
  protected readonly notice = signal('');
  protected readonly track = signal('');
  protected readonly customer = signal('');
  protected readonly assignee = signal('');
  protected readonly scope = signal<'current' | 'all'>('current');
  protected readonly requiredOnly = signal(true);
  protected readonly periodDays = signal(7);
  protected readonly showAllDeals = signal(false);
  protected readonly showAllCompleted = signal(false);
  protected readonly expandedGroups = signal(new Set<string>());
  private readonly generated = signal(new Date());
  private readonly target = viewChild<ElementRef<HTMLElement>>('reportTarget');
  protected readonly generatedAt = computed(() => this.generated().toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }));
  protected readonly tracks = computed(() => reportTracks({ playbooks: this.playbooks(), deals: this.deals(), activities: this.activities(), opportunities: this.opportunities() }).withPlaybook);
  protected readonly customers = computed(() => {
    const names = new Map<string, string>();
    for (const t of this.track() ? [this.track()] : this.tracks()) for (const d of this.dealsFor(t)) if (d.customer) names.set(d.customer.toUpperCase(), d.customer);
    return [...names.values()].sort((a, b) => a.localeCompare(b));
  });
  protected readonly assignees = computed(() => [...new Set(this.progress().map((r) => (r.assignedTo ?? '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b)));
  protected readonly report = computed<TodoReport>(() => buildReport({ playbooks: this.playbooks(), steps: this.steps(), progress: this.progress(), deals: this.deals(), activities: this.activities(), opportunities: this.opportunities() }, { track: this.track(), customer: this.customer(), assignee: this.assignee(), scope: this.scope(), requiredOnly: this.requiredOnly(), periodDays: this.periodDays(), today: isoToday() }));
  protected readonly groups = computed(() => this.report().byAction.map((a) => ({ action: a.action, items: this.report().items.filter((i) => i.action === a.action) })));
  protected readonly averageProgress = computed(() => { const r = this.report(); return r.totals.deals ? Math.round(r.deals.reduce((sum, d) => sum + (d.requiredTotal ? d.requiredDone / d.requiredTotal : 0), 0) / r.totals.deals * 100) : 0; });
  protected readonly mostCommonAction = computed(() => { const a = [...this.report().byAction].sort((x, y) => y.count - x.count)[0]; return a ? `${a.action} is the most common next action.` : 'No open to-dos in scope.'; });
  protected readonly stageSummary = computed(() => { const s = this.report().byStage[0]; return s ? `${s.stage} holds the most deals (${s.deals}).` : 'No deals in scope.'; });
  private get reportDate() { return isoToday(); }

  ngOnInit(): void {
    this.route.queryParamMap.subscribe((q) => {
      this.track.set(q.get('track') ?? ''); this.customer.set(q.get('customer') ?? ''); this.assignee.set(q.get('assignee') ?? '');
      this.scope.set(q.get('scope') === 'all' ? 'all' : 'current'); this.requiredOnly.set(q.get('optional') !== '1');
      const days = Number(q.get('period')); this.periodDays.set(PERIODS.includes(days) ? days : 7);
    });
    this.load(false);
  }
  private load(refreshing: boolean) {
    this.error.set(''); if (refreshing) this.running.set(true); else this.loading.set(true);
    const data$ = forkJoin({ deals: this.data.dataset('deals'), activityRows: this.data.dataset('activityReport'), activityDeals: this.data.dataset('activityDeals'), playbooks: this.data.list('playbooks'), steps: this.data.list('steps'), progress: this.data.list('progress'), opportunities: this.data.list('opportunities') });
    data$.subscribe({ next: (v) => { this.deals.set(v.deals); this.activities.set(storedReport(v.activityRows, v.activityDeals, 'Saved Deal Activity report').activities); this.playbooks.set(v.playbooks); this.steps.set(v.steps); this.progress.set(v.progress); this.opportunities.set(v.opportunities); this.generated.set(new Date()); this.loading.set(false); this.running.set(false); }, error: (e: unknown) => { this.error.set(lcaErrorMessage(e)); this.loading.set(false); this.running.set(false); } });
  }
  protected refresh() { this.load(true); }
  protected valueOf(event: Event) { return (event.target as HTMLSelectElement).value; }
  protected setFilter(key: string, value: string) {
    const next: Record<string, string | null> = { [key]: value || null };
    if (key === 'track') next['customer'] = null;
    if (key === 'track') this.customer.set('');
    if (key === 'track') this.track.set(value);
    if (key === 'customer') this.customer.set(value);
    if (key === 'assignee') this.assignee.set(value);
    if (key === 'scope') this.scope.set(value === 'all' ? 'all' : 'current');
    if (key === 'optional') this.requiredOnly.set(value !== '1');
    if (key === 'period') this.periodDays.set(value ? Number(value) : 7);
    const queryParams: Record<string, string | null> = { ...next };
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }
  protected format(value: number) { return num.format(value); }
  protected scopeLabel(options: TodoReport["options"]) { return scopeLabel(options); }
  protected formatDate(value: string) { return fmtDate(value); }
  protected toneMark(tone: keyof typeof TONE) { return TONE[tone].mark; }
  protected actionPercent(value: number) { return this.report().totals.open ? value / this.report().totals.open * 100 : 0; }
  protected stageHeight(value: number) { return this.report().byStage.length ? Math.max(8, value / Math.max(...this.report().byStage.map((s) => s.deals)) * 100) : 0; }
  protected shownItems(group: { action: string; items: TodoItem[] }) { return this.expandedGroups().has(group.action) ? group.items : group.items.slice(0, 8); }
  protected toggleGroup(action: string) { const next = new Set(this.expandedGroups()); if (next.has(action)) next.delete(action); else next.add(action); this.expandedGroups.set(next); }
  protected shownDeals() { return this.showAllDeals() ? this.report().deals : this.report().deals.slice(0, 50); }
  protected shownCompleted() { return this.showAllCompleted() ? this.report().completed : this.report().completed.slice(0, 25); }
  protected boardLink(item: Pick<TodoItem, 'track' | 'customer' | 'dealWsId'>) { const q = new URLSearchParams({ track: item.track, view: 'steps', deal: item.dealWsId }); if (item.customer) q.set('customer', item.customer); return '/lca/board?' + q.toString(); }
  protected async copySummary() { try { await navigator.clipboard.writeText(summaryText(this.report(), this.generatedAt())); this.notice.set('Summary copied. Paste it into an email or Teams post.'); } catch { this.notice.set('Could not copy to clipboard in this browser. Use Download Excel instead.'); } }
  protected downloadCsv() { this.downloadText(reportCsv(this.report()), `Incentive-progress-report-${this.reportDate}.csv`, 'text/csv;charset=utf-8'); }
  private downloadText(text: string, fileName: string, mime: string) { const url = URL.createObjectURL(new Blob(['\uFEFF', text], { type: mime })); const a = document.createElement('a'); a.href = url; a.download = fileName; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  protected async downloadExcel() {
    try { const XLSX = await import('xlsx'); const r = this.report(); const summary = [['Incentive progress report'], ['Generated', this.generatedAt()], ['Scope', scopeLabel(r.options)], ['Handling', HANDLING_LABEL], ['Tracks', r.tracks.join(', ') || 'None'], [], ['Measure', 'Value'], ['Open to-dos', r.totals.open], ['In progress', r.totals.inProgress], ['Blocked', r.totals.blocked], ['Overdue', r.totals.overdue], ['Due in 7 days', r.totals.dueSoon], ['Unassigned', r.totals.unassigned], [`Completed in last ${r.options.periodDays} days`, r.totals.completedInPeriod], ['Deals tracked', r.totals.deals], ['Deals with every required step done', r.totals.dealsComplete], [], ['Next action type', 'Open to-dos'], ...r.byAction.map((a) => [a.action, a.count]), [], ['Current stage', 'Deals'], ...r.byStage.map((s) => [s.stage, s.deals])];
      const wb = XLSX.utils.book_new(); const add = (name: string, rows: (string | number)[][]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows.map((row) => row.map(safeCell))), name);
      add('Summary', summary); add('Next actions', [itemHeaders, ...r.items.map(itemRow)]); add('Deals', [['Track','Customer','Deal WS-ID','Deal','Owner','Incentive expiry','Current stage','Required done','Required total','Open to-dos','Blocked','Overdue','Next action'], ...r.deals.map((d) => [d.track,d.customer,d.wsId,d.name,d.owner,d.expiry,d.currentStage,d.requiredDone,d.requiredTotal,d.open,d.blocked,d.overdue,d.nextAction])]); add('Completed', [['Completed on','Track','Customer','Deal WS-ID','Stage','Step','Assigned to'], ...r.completed.map((c) => [c.completedOn,c.track,c.customer,c.dealWsId,c.stage,c.step,c.assignedTo])]); XLSX.writeFile(wb, `Incentive-progress-report-${this.reportDate}.xlsx`); }
    catch { this.notice.set('Could not build the Excel file.'); }
  }
  protected async downloadPdf() {
    const target = this.target()?.nativeElement;
    if (!target || this.pdfBusy()) return;
    this.pdfBusy.set(true); this.notice.set('');
    try {
      const [pdfModule, canvasModule] = await Promise.all([import('jspdf'), import('html2canvas-pro')]);
      const canvas = await canvasModule.default(target, { scale: 1.5, backgroundColor: '#ffffff', useCORS: true });
      const pdf = new pdfModule.jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const pageWidth = pdf.internal.pageSize.getWidth(), pageHeight = pdf.internal.pageSize.getHeight(), margin = 8;
      const imageWidth = pageWidth - margin * 2, pxPerMm = canvas.width / imageWidth, sliceHeight = Math.floor((pageHeight - margin * 2) * pxPerMm);
      for (let y = 0; y < canvas.height; y += sliceHeight) {
        const h = Math.min(sliceHeight, canvas.height - y), slice = document.createElement('canvas'); slice.width = canvas.width; slice.height = h;
        const ctx = slice.getContext('2d'); if (!ctx) throw new Error('PDF image could not be rendered.');
        ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
        if (y) pdf.addPage();
        pdf.addImage(slice.toDataURL('image/jpeg', 0.88), 'JPEG', margin, margin, imageWidth, h / pxPerMm, undefined, 'FAST');
      }
      const r = this.report();
      const lines = [
        'Complete report data', `Generated ${this.generatedAt()}`, scopeLabel(r.options), HANDLING_LABEL,
        `Open ${r.totals.open} | In progress ${r.totals.inProgress} | Blocked ${r.totals.blocked} | Overdue ${r.totals.overdue} | Due soon ${r.totals.dueSoon} | Unassigned ${r.totals.unassigned}`,
        `Completed in last ${r.options.periodDays} days: ${r.totals.completedInPeriod} | Deals tracked ${r.totals.deals} | Deals complete ${r.totals.dealsComplete}`,
        '', 'Open to-dos by next action', ...r.byAction.map((a) => `${a.action}: ${a.count}`),
        '', 'Deals by current stage', ...r.byStage.map((s) => `${s.stage}: ${s.deals}`), '', 'Next actions',
        ...r.items.map((i) => `[${i.priority}] ${i.customer || i.dealWsId} · ${i.track} · ${i.stage} · ${i.dealWsId} — ${i.step}; ${i.nextAction}; ${i.assignedTo || 'Unassigned'}${i.dueDate ? `; due ${fmtDate(i.dueDate)}` : ''}`),
        '', 'Deal status', ...r.deals.map((d) => `${d.customer || 'Unknown customer'} · ${d.track} · ${d.wsId} · ${d.currentStage} · required ${d.requiredDone}/${d.requiredTotal} · open ${d.open} · blocked ${d.blocked} · overdue ${d.overdue} · ${d.nextAction}`),
        '', `Completed in the last ${r.options.periodDays} days`, ...r.completed.map((c) => `${fmtDate(c.completedOn)} · ${c.customer} · ${c.track} · ${c.dealWsId} · ${c.stage} · ${c.step} · ${c.assignedTo}`),
      ];
      pdf.addPage(); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8);
      let y = margin;
      for (const line of lines) {
        const wrapped = pdf.splitTextToSize(line || ' ', pageWidth - margin * 2) as string[];
        for (const part of wrapped) {
          if (y > pageHeight - margin) { pdf.addPage(); y = margin; }
          pdf.text(part, margin, y); y += 4;
        }
      }
      pdf.save(`Incentive-progress-report-${this.reportDate}.pdf`);
    } catch { this.notice.set('PDF export failed.'); }
    finally { this.pdfBusy.set(false); }
  }
  private dealsFor(track: string) { return dealsForTrack(track, this.deals(), this.activities(), this.opportunities()); }
}



