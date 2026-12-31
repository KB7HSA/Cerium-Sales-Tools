import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { LcaDataService, lcaErrorMessage } from '../lca-data.service';
import { Playbook, PlaybookStep } from '../lca.models';
import { playbookForTrack, stagesOf, stepsOf, stageForActivity } from '../lca-shared';
import { Tone } from '../lca-format';
import { LCA_UI } from '../ui/lca-ui';
import { LcaBadgeComponent } from '../ui/lca-kpi.component';
import { STEP_TYPES, TYPE_TONE } from './step-types';
const TYPE_ORDER = ['Prerequisite', 'Step', 'Exit criterion', 'Adoption criterion'];
export function sortByType(list: PlaybookStep[]) { return [...list].sort((a,b)=>Number(!!b.required)-Number(!!a.required) || TYPE_ORDER.indexOf(a.type ?? 'Step')-TYPE_ORDER.indexOf(b.type ?? 'Step') || (a.stepOrder ?? 0)-(b.stepOrder ?? 0)); }

@Component({
  selector: 'app-lca-step-item',
  standalone: true,
  imports: [LcaBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <li class="py-2">
      <div class="flex flex-wrap items-start gap-2">
        <div class="min-w-0 flex-1">
          <p class="text-sm text-gray-700 dark:text-gray-300">{{ step().title }}</p>
          <div class="mt-1 flex flex-wrap items-center gap-1.5">
            <app-lca-badge [tone]="tone()">{{ step().type || 'Step' }}</app-lca-badge>
            @if (step().required) { <app-lca-badge tone="red">Required</app-lca-badge> }
            @else { <span class="text-xs text-gray-500 dark:text-gray-400">Optional how-to</span> }
            @if (step().owner) { <span class="text-xs text-gray-500 dark:text-gray-400">Who acts: {{ step().owner }}</span> }
            @if (step().page !== null) { <span class="text-xs text-gray-500 dark:text-gray-400">Page {{ step().page }}</span> }
            @if (step().details) {
              <button type="button" class="text-xs font-medium text-brand-500 hover:underline" [attr.aria-expanded]="expanded()" (click)="expanded.set(!expanded())">
                {{ expanded() ? 'Hide details' : 'Details' }}
              </button>
            }
          </div>
          @if (expanded() && step().details) {
            <ul class="mt-1.5 list-disc space-y-0.5 pl-5 text-xs text-gray-500 dark:text-gray-400">
              @for (detail of details(); track $index) { <li>{{ detail }}</li> }
            </ul>
          }
        </div>
        <ng-content />
      </div>
    </li>
  `,
})
export class LcaStepItemComponent {
  readonly step = input.required<PlaybookStep>();
  protected readonly expanded = signal(false);
  protected readonly tone = () => (TYPE_TONE[this.step().type ?? 'Step'] ?? 'gray') as Tone;
  protected readonly details = () => (this.step().details ?? '').split(/\r?\n/).filter(Boolean);
}

@Component({
  selector: 'app-lca-step-dialog',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <div class="fixed inset-0 z-99999 flex items-start justify-center overflow-y-auto bg-gray-900/50 p-4" (click)="cancel()" (keydown.escape)="cancel()" tabindex="-1">
        <section role="dialog" aria-modal="true" aria-labelledby="step-dialog-title" class="my-8 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl dark:bg-gray-900" (click)="$event.stopPropagation()">
          <form class="grid gap-3" (submit)="submit($event)">
            <header><h2 id="step-dialog-title" class="text-lg font-semibold text-gray-800 dark:text-white/90">{{ initial().id ? 'Edit step' : 'Add step' }}</h2><p class="mt-1 text-sm text-gray-500 dark:text-gray-400">Saved to the shared playbook steps list.</p></header>
            <label class="grid gap-1"><span [class]="ui.label">Step</span><input class="" [class]="ui.input" [ngModel]="form().title" (ngModelChange)="patch({title: $event})" name="title" maxlength="255" required /></label>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="grid gap-1"><span [class]="ui.label">Stage</span><select [class]="ui.input" [ngModel]="form().stage" (ngModelChange)="patch({stage: $event, stageOrder: stages().indexOf($event) + 1})" name="stage" required><option value="">Choose a stage</option>@for (stage of stages(); track stage) { <option [value]="stage">{{ stage }}</option> }</select></label>
              <label class="grid gap-1"><span [class]="ui.label">Type</span><select [class]="ui.input" [ngModel]="form().type" (ngModelChange)="patch({type: $event})" name="type">@for (type of types; track type) { <option [value]="type">{{ type }}</option> }</select></label>
              <label class="grid gap-1"><span [class]="ui.label">Who acts</span><input [class]="ui.input" [ngModel]="form().owner" (ngModelChange)="patch({owner: $event})" name="owner" /></label>
              <label class="grid gap-1"><span [class]="ui.label">Order in stage</span><input [class]="ui.input" type="number" min="1" [ngModel]="form().stepOrder" (ngModelChange)="patch({stepOrder: +$event || 1})" name="stepOrder" /></label>
            </div>
            <label class="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300"><input type="checkbox" [ngModel]="form().required" (ngModelChange)="patch({required: $event})" name="required" /> Required to complete the stage</label>
            <label class="grid gap-1"><span [class]="ui.label">Details (one point per line)</span><textarea rows="4" [class]="ui.input" [ngModel]="form().details" (ngModelChange)="patch({details: $event})" name="details"></textarea></label>
            @if (error()) { <p role="alert" [class]="ui.error">{{ error() }}</p> }
            <footer class="flex justify-end gap-2"><button type="button" [class]="ui.button" (click)="cancel()">Cancel</button><button type="submit" [class]="ui.primary" [disabled]="saving() || !form().title?.trim() || !form().stage?.trim()">{{ saving() ? 'Saving…' : 'Save step' }}</button></footer>
          </form>
        </section>
      </div>
    }
  `,
})
export class LcaStepDialogComponent {
  readonly open = input(false);
  readonly initial = input.required<Partial<PlaybookStep>>();
  readonly stages = input<string[]>([]);
  readonly saving = input(false);
  readonly saved = output<Partial<PlaybookStep>>();
  readonly closed = output<void>();
  protected readonly ui = LCA_UI;
  protected readonly types = STEP_TYPES;
  protected readonly form = signal<Partial<PlaybookStep>>({});
  protected readonly error = signal('');
  constructor() { effect(() => { if (this.open()) this.form.set({...this.initial()}); }); }
  protected patch(change: Partial<PlaybookStep>) { this.form.update((f) => ({...f, ...change})); }
  protected cancel() { this.closed.emit(); }
  protected submit(event: Event) {
    event.preventDefault();
    if (!this.form().title?.trim() || !this.form().stage?.trim()) return;
    this.error.set(''); this.saved.emit(this.form());
  }
  protected initialize(value: Partial<PlaybookStep>) { this.form.set({...value}); }
}

@Component({
  selector: 'app-lca-activity-steps-sheet',
  standalone: true,
  imports: [RouterLink, LcaStepItemComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (open()) {
      <div class="fixed inset-0 z-99999 bg-gray-900/50" (click)="closed.emit()" (keydown.escape)="closed.emit()" tabindex="-1">
        <aside role="dialog" aria-modal="true" aria-labelledby="activity-steps-title" class="ml-auto h-full w-full max-w-xl overflow-y-auto bg-white p-5 shadow-xl dark:bg-gray-900" (click)="$event.stopPropagation()">
          <div class="flex items-start justify-between gap-3"><div><h2 id="activity-steps-title" class="text-lg font-semibold text-gray-800 dark:text-white/90">{{ stage() ? track() + ': ' + stage() + ' steps' : track() + ' playbook steps' }}</h2><p class="mt-1 text-sm text-gray-500 dark:text-gray-400">{{ customer() }} · {{ activityType() }}{{ stage() && nextStage() ? ' · Complete these to move to ' + nextStage() + '.' : stage() ? ' · Final stage.' : '' }}</p></div><button type="button" class="text-gray-500 hover:text-gray-800 dark:text-gray-400" aria-label="Close" (click)="closed.emit()">×</button></div>
          <div class="mt-5 space-y-4">
            @if (loading()) { <p role="status" class="py-8 text-center text-sm text-gray-500 dark:text-gray-400">Loading playbook steps…</p> }
            @else if (error()) { <p role="alert" [class]="ui.error">{{ error() }} <button type="button" class="mt-2 underline" (click)="load()">Retry</button></p> }
            @else if (!playbook()) { <div class="py-8 text-center"><h3 class="font-semibold text-gray-800 dark:text-white/90">No playbook for {{ track() }} yet</h3><p class="mt-1 text-sm text-gray-500 dark:text-gray-400">Upload the track's playbook and its steps will show here for every activity on this track.</p><a [routerLink]="'/lca/playbooks/new'" [queryParams]="{track: track()}" class="mt-3 inline-block text-sm font-medium text-brand-500">Upload a playbook</a></div> }
            @else if (!stage()) { <p class="text-sm text-gray-700 dark:text-gray-300">The activity type "{{ activityType() }}" does not match a stage in {{ playbook()?.title }} ({{ stages().join(', ') || 'no stages' }}). <a [routerLink]="'/lca/playbooks/' + playbook()?.id" class="text-brand-500 hover:underline">Open {{ playbook()?.title }}</a></p> }
            @else {
              <section aria-labelledby="req-steps"><h3 id="req-steps" class="text-sm font-semibold text-gray-800 dark:text-white/90">Required to complete {{ stage() }} ({{ required().length }})</h3>@if (required().length) { <ul class="divide-y divide-gray-100 dark:divide-gray-800">@for (step of required(); track step.id) { <app-lca-step-item [step]="step" /> }</ul> } @else { <p class="text-sm text-gray-500 dark:text-gray-400">No required steps are recorded for this stage.</p> }</section>
              @if (optional().length) { <section aria-labelledby="opt-steps"><div class="flex items-center justify-between"><h3 id="opt-steps" class="text-sm font-semibold text-gray-800 dark:text-white/90">How-to and preparation ({{ optional().length }})</h3><button type="button" [class]="ui.button" (click)="toggleOptional()">{{ showOptional() ? 'Hide' : 'Show' }}</button></div>@if (showOptional()) { <ul class="divide-y divide-gray-100 dark:divide-gray-800">@for (step of optional(); track step.id) { <app-lca-step-item [step]="step" /> }</ul> }</section> }
              <div class="flex flex-wrap gap-2 border-t border-gray-200 pt-3 dark:border-gray-800"><a [routerLink]="'/lca/board'" [queryParams]="{track: track(), customer: customer(), view: 'steps'}" [class]="ui.primary">Track progress on the board</a><a [routerLink]="'/lca/playbooks/' + playbook()?.id" [fragment]="'stage-' + slug(stage() || '')" [class]="ui.button">Open full playbook</a><span class="self-center text-xs text-gray-500 dark:text-gray-400">From {{ playbook()?.documentName || playbook()?.title }}</span></div>
            }
          </div>
        </aside>
      </div>
    }
  `,
})
export class LcaActivityStepsSheetComponent {
  readonly open = input(false);
  readonly track = input.required<string>();
  readonly useCase = input<string | null>(null);
  readonly activityType = input.required<string>();
  readonly customer = input.required<string>();
  readonly closed = output<void>();
  protected readonly ui = LCA_UI;
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly books = signal<Playbook[]>([]);
  protected readonly allSteps = signal<PlaybookStep[]>([]);
  protected readonly showOptional = signal(false);
  protected readonly playbook = () => (this.useCase() ? playbookForTrack(this.books(), this.useCase()!) : undefined) ?? playbookForTrack(this.books(), this.track());
  protected readonly stages = () => this.playbook() ? stagesOf(this.playbook()!) : [];
  protected readonly stage = () => this.playbook() ? stageForActivity(this.activityType(), this.playbook()!.track ?? this.track(), this.stages()) ?? stageForActivity(this.activityType(), this.track(), this.stages()) : null;
  protected readonly nextStage = () => { const i = this.stages().indexOf(this.stage() ?? ''); return i >= 0 ? this.stages()[i + 1] : undefined; };
  protected readonly list = () => stepsOf(this.allSteps(), this.playbook()?.id);
  protected readonly required = () => sortByType(this.list().filter((s) => s.stage === this.stage() && s.required));
  protected readonly optional = () => sortByType(this.list().filter((s) => s.stage === this.stage() && !s.required));
  protected readonly slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  protected toggleOptional() { this.showOptional.update((value) => !value); }
  constructor(private readonly data: LcaDataService) {}
  ngOnChanges() { if (this.open()) this.load(); }
  protected load() {
    this.loading.set(true); this.error.set('');
    let pending = 2;
    const done = () => { if (--pending === 0) this.loading.set(false); };
    this.data.list('playbooks').subscribe({next: rows => { this.books.set(rows); done(); }, error: e => { this.error.set(lcaErrorMessage(e)); done(); }});
    this.data.list('steps').subscribe({next: rows => { this.allSteps.set(rows); done(); }, error: e => { this.error.set(lcaErrorMessage(e)); done(); }});
  }
}




