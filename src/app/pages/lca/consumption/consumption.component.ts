import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LcaDataService, lcaErrorMessage } from '../lca-data.service';
import { Subscription } from '../lca.models';
import { custKey, fmtDate, isoToday, num, TONE, uniqueSorted } from '../lca-format';
import { LCA_UI } from '../ui/lca-ui';
import { LcaSelectValue } from '../ui/lca-select-value.directive';
import { LcaKpiComponent, LcaBadgeComponent } from '../ui/lca-kpi.component';
import { LcaBarChartComponent } from '../ui/lca-bar-chart.component';

@Component({
  selector: 'app-lca-consumption', standalone: true, imports: [LcaSelectValue, RouterLink, LcaKpiComponent, LcaBadgeComponent, LcaBarChartComponent], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
  <div class="space-y-4 p-4">
    <h1 [class]="ui.title">Subscription consumption</h1>
    @if (loading()) { <p [class]="ui.muted">Loading subscription consumption…</p> }
    @else if (error()) { <p role="alert" [class]="ui.error">{{ error() }}</p> }
    @else if (!rows().length) { <p [class]="ui.muted">No subscription consumption data available.</p> }
    @else {
      <div class="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <app-lca-kpi label="Over-consumed lines" [value]="num.format(over().length)" [detail]="'of ' + num.format(rows().length) + ' lines with consumption health'" />
        <app-lca-kpi label="Subscriptions over consumed" [value]="num.format(overSubs().size)" />
        <app-lca-kpi label="Customers affected" [value]="num.format(overCustomers().size)" />
        <app-lca-kpi label="Next over-consumed true forward" [value]="nextTf() ? fmtDate(nextTf()) : 'None upcoming'" />
      </div>
      <div class="grid gap-4 xl:grid-cols-2">
        <app-lca-bar-chart title="Over-consumed subscriptions" [summary]="bySub().length + ' subscriptions have at least one over-consumed line.'" [categories]="subCategories()" [series]="subSeries()" [stacked]="true" [horizontal]="true" />
        <app-lca-bar-chart title="Upcoming true forwards by quarter" [summary]="'Subscription lines by next true-forward quarter, from ' + fmtDate(today) + '.'" [categories]="quarterCategories()" [series]="quarterSeries()" [stacked]="true" />
      </div>
      <section [class]="ui.card + ' space-y-3 p-4'" aria-labelledby="consumption-lines-heading">
        <h2 id="consumption-lines-heading" [class]="ui.heading">Subscription lines</h2><p [class]="ui.muted" aria-live="polite">{{ num.format(filtered().length) }} lines</p>
        <div class="flex flex-wrap gap-3">
          <label [class]="ui.label">Customer, subscription or product<input [class]="ui.input" [value]="query()" (input)="query.set($any($event.target).value); page.set(0)" /></label>
          <label [class]="ui.label">Consumption health<select [class]="ui.input" [value]="health()" (change)="health.set($any($event.target).value); page.set(0)"><option value="Over Consumed">Over consumed</option><option value="Within Entitlements">Within entitlements</option><option value="all">All</option></select></label>
          <label [class]="ui.label">Line status<select [class]="ui.input" [value]="status()" (change)="status.set($any($event.target).value); page.set(0)"><option value="all">All statuses</option>@for (s of statuses(); track s) {<option [value]="s">{{ statusLabel(s) }}</option>}</select></label>
        </div>
        <div class="overflow-auto"><table [class]="ui.table"><caption class="sr-only">Subscription lines with consumption health</caption><thead><tr>@for (h of headers; track h) {<th scope="col" [class]="ui.th">{{ h }}</th>}</tr></thead><tbody>
          @for (r of shown(); track $index) {<tr><th scope="row" [class]="ui.td"><a [routerLink]="['/lca/customer']" [queryParams]="{c: custKey(r.customer)}" [class]="ui.link">{{ r.customer }}</a></th><td [class]="ui.td">{{ r.subscription }}</td><td [class]="ui.td">{{ r.product }}</td><td [class]="ui.td">{{ r.description }}</td><td [class]="ui.td">{{ r.offerType }}</td><td [class]="ui.td"><app-lca-badge [tone]="r.health === 'Over Consumed' ? 'red' : 'green'">{{ r.health === 'Over Consumed' ? 'Over consumed' : 'Within entitlements' }}</app-lca-badge></td><td [class]="ui.td">{{ statusLabel(r.status) }}</td><td [class]="ui.td">{{ fmtDate(r.nextTrueForward) }}</td><td [class]="ui.td">{{ fmtDate(r.endDate) }}</td></tr>}
          @empty {<tr><td colspan="9" [class]="ui.td">No subscription lines match these filters.</td></tr>}
        </tbody></table></div>
        @if (filtered().length > pageSize) {<div class="flex items-center gap-3"><button [class]="ui.button" [disabled]="page() === 0" (click)="page.set(page()-1)">Previous</button><span [class]="ui.muted">Page {{ page()+1 }} of {{ pages() }}</span><button [class]="ui.button" [disabled]="page()+1 >= pages()" (click)="page.set(page()+1)">Next</button></div>}
      </section>
    }
  </div>`
})
export class LcaConsumptionComponent {
  private readonly data = inject(LcaDataService);
  readonly ui = LCA_UI; readonly num = num; readonly fmtDate = fmtDate; readonly custKey = custKey; readonly today = isoToday();
  readonly headers = ['Customer','Subscription','Product','Description','Offer type','Consumption health','Line status','Next true forward','End date'];
  readonly rows = signal<Subscription[]>([]); readonly loading = signal(true); readonly error = signal('');
  readonly health = signal('Over Consumed'); readonly status = signal('all'); readonly query = signal(''); readonly page = signal(0); readonly pageSize = 50;
  readonly over = computed(() => this.rows().filter(r => r.health === 'Over Consumed'));
  readonly overSubs = computed(() => new Set(this.over().map(r => r.subscription)));
  readonly overCustomers = computed(() => new Set(this.over().map(r => r.customer)));
  readonly nextTf = computed(() => this.over().map(r => r.nextTrueForward).filter(d => d >= this.today).sort()[0]);
  readonly statuses = computed(() => uniqueSorted(this.rows().map(r => r.status)));
  readonly filtered = computed(() => { const q = this.query().trim().toLowerCase(); return this.rows().filter(r => (this.health() === 'all' || r.health === this.health()) && (this.status() === 'all' || r.status === this.status()) && (!q || [r.customer,r.subscription,r.product,r.description ?? ''].some(v => v.toLowerCase().includes(q)))).sort((a,b) => a.customer.localeCompare(b.customer) || a.subscription.localeCompare(b.subscription) || a.product.localeCompare(b.product)); });
  readonly shown = computed(() => this.filtered().slice(this.page()*this.pageSize,(this.page()+1)*this.pageSize)); readonly pages = computed(() => Math.ceil(this.filtered().length / this.pageSize));
  readonly bySub = computed(() => { const m = new Map<string,{label:string; over:number; within:number}>(); for (const r of this.rows()) { if (!this.overSubs().has(r.subscription)) continue; const e = m.get(r.subscription) ?? {label: `${r.customer} · ${r.subscription}`,over:0,within:0}; if (r.health === 'Over Consumed') e.over++; else e.within++; m.set(r.subscription,e); } return [...m.values()].sort((a,b) => b.over-a.over); });
  readonly byQuarter = computed(() => { const m = new Map<string,{label:string; over:number; within:number}>(); for (const r of this.rows()) { if (r.nextTrueForward < this.today) continue; const [y,month] = r.nextTrueForward.split('-').map(Number); const q = `${y} Q${Math.floor((month-1)/3)+1}`; const e = m.get(q) ?? {label:q,over:0,within:0}; if (r.health === 'Over Consumed') e.over++; else e.within++; m.set(q,e); } return [...m.values()].sort((a,b) => a.label.localeCompare(b.label)); });
  readonly subCategories = computed(() => this.bySub().map(r => r.label)); readonly quarterCategories = computed(() => this.byQuarter().map(r => r.label));
  private series(rows: {over:number;within:number}[]) { return [{name:'Over consumed',color:TONE.red.mark,data:rows.map(r => r.over)},{name:'Within entitlements',color:TONE.green.mark,data:rows.map(r => r.within)}]; }
  readonly subSeries = computed(() => this.series(this.bySub())); readonly quarterSeries = computed(() => this.series(this.byQuarter()));
  statusLabel(s: string) { return s === 'No status' ? s : s.charAt(0) + s.slice(1).toLowerCase(); }
  constructor() { this.data.dataset('consumption').subscribe({next: rows => {this.rows.set(rows); this.loading.set(false);}, error: e => {this.error.set(lcaErrorMessage(e)); this.loading.set(false);}}); }
}
