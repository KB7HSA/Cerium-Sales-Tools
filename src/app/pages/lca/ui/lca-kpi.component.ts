import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TONE, Tone } from '../lca-format';
import { LCA_UI } from './lca-ui';

@Component({
  selector: 'app-lca-kpi',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div [class]="ui.card + ' h-full px-4 py-3'">
      <p class="text-xs font-medium text-gray-500 dark:text-gray-400">{{ label() }}</p>
      <p class="mt-1 text-2xl font-semibold tabular-nums text-gray-800 dark:text-white/90">{{ value() }}</p>
      @if (detail()) {<p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">{{ detail() }}</p>}
    </div>
  `,
})
export class LcaKpiComponent {
  readonly label = input.required<string>();
  readonly value = input.required<string>();
  readonly detail = input('');
  protected readonly ui = LCA_UI;
}

@Component({
  selector: 'app-lca-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span [class]="'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ' + badge()">
      <span aria-hidden="true" class="h-1.5 w-1.5 rounded-full" [style.background]="mark()"></span>
      <ng-content />
    </span>
  `,
})
export class LcaBadgeComponent {
  readonly tone = input<Tone>('gray');
  protected readonly badge = computed(() => TONE[this.tone()].badge);
  protected readonly mark = computed(() => TONE[this.tone()].mark);
}
