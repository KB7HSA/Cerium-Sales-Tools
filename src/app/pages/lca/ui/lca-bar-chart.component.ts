import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { NgApexchartsModule } from 'ng-apexcharts';
import type { ApexAxisChartSeries } from 'ng-apexcharts';
import { num } from '../lca-format';
import { LCA_UI } from './lca-ui';

export interface ChartSeries {
  name: string;
  color: string;
  data: number[];
}

export interface DataTableSpec {
  columns: string[];
  rows: (string | number)[][];
}

/** A titled bar chart with an equivalent data table behind a toggle. */
@Component({
  selector: 'app-lca-bar-chart',
  standalone: true,
  imports: [NgApexchartsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block min-w-0' },
  template: `
    <section [class]="ui.card + ' h-full p-4'">
      <h2 [class]="ui.heading">{{ title() }}</h2>
      <p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{{ summary() }}</p>
      @if (categories().length) {
        <div role="img" [attr.aria-label]="title() + '. ' + summary()">
          <apx-chart
            [series]="apexSeries()"
            [chart]="chart()"
            [colors]="colors()"
            [plotOptions]="plotOptions()"
            [xaxis]="xaxis()"
            [yaxis]="yaxis()"
            [dataLabels]="{ enabled: false }"
            [legend]="{ show: series().length > 1, position: 'bottom' }"
            [grid]="{ borderColor: 'rgba(152,162,179,0.2)' }"
            [tooltip]="tooltip()"
          ></apx-chart>
        </div>
        <button type="button" class="text-xs font-medium text-brand-500 hover:underline" [attr.aria-expanded]="open()" (click)="open.set(!open())">
          {{ open() ? 'Hide data table' : 'Show data table' }}
        </button>
        @if (open()) {
          <div class="mt-2 max-h-64 overflow-auto">
            <table [class]="ui.table">
              <thead><tr>@for (c of table().columns; track $index) {<th scope="col" [class]="ui.th">{{ c }}</th>}</tr></thead>
              <tbody>
                @for (row of table().rows; track $index) {
                  <tr>@for (cell of row; track $index) {<td [class]="ui.td">{{ cell }}</td>}</tr>
                }
              </tbody>
            </table>
          </div>
        }
      } @else {
        <p class="py-12 text-center text-sm text-gray-500 dark:text-gray-400">No data to chart.</p>
      }
    </section>
  `,
})
export class LcaBarChartComponent {
  readonly title = input.required<string>();
  readonly summary = input('');
  readonly categories = input.required<string[]>();
  readonly series = input.required<ChartSeries[]>();
  readonly horizontal = input(false);
  readonly stacked = input(false);
  /** Give each category of a single series its own color. */
  readonly pointColors = input<string[] | null>(null);
  readonly height = input(280);
  readonly valueFormat = input<(value: number) => string>((v) => num.format(v));
  /** Defaults to the categories and series values. */
  readonly tableSpec = input<DataTableSpec | null>(null);

  protected readonly ui = LCA_UI;
  protected readonly open = signal(false);

  protected readonly apexSeries = computed<ApexAxisChartSeries>(() => this.series().map((s) => ({ name: s.name, data: s.data })));
  protected readonly colors = computed(() => this.pointColors() ?? this.series().map((s) => s.color));
  protected readonly chart = computed(() => ({
    type: 'bar' as const,
    height: this.height(),
    stacked: this.stacked(),
    toolbar: { show: false },
    animations: { enabled: false },
    fontFamily: 'Outfit, sans-serif',
    foreColor: '#98a2b3',
    background: 'transparent',
  }));
  protected readonly plotOptions = computed(() => ({
    bar: { horizontal: this.horizontal(), distributed: !!this.pointColors(), borderRadius: 3, columnWidth: '60%' },
  }));
  // For horizontal bars Apex formats the value axis through xaxis labels and the category axis through yaxis.
  protected readonly xaxis = computed(() => ({
    categories: this.categories(),
    labels: this.horizontal() ? { formatter: (v: string) => this.valueFormat()(Number(v)) } : {},
  }));
  protected readonly yaxis = computed(() => ({
    labels: this.horizontal() ? { maxWidth: 200 } : { formatter: (v: number) => this.valueFormat()(v) },
  }));
  protected readonly tooltip = computed(() => ({ y: { formatter: (v: number) => this.valueFormat()(v) } }));
  protected readonly table = computed<DataTableSpec>(
    () =>
      this.tableSpec() ?? {
        columns: ['', ...this.series().map((s) => s.name)],
        rows: this.categories().map((c, i) => [c, ...this.series().map((s) => this.valueFormat()(s.data[i] ?? 0))]),
      },
  );
}
