import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { LcaDataService, lcaErrorMessage } from '../lca-data.service';
import { ROLLUP_PHASE_ORDER, Stage } from '../lca.models';
import { stagesFor } from '../lca-shared';
import { LCA_UI } from '../ui/lca-ui';
import { CISCO_IQ_STAGES, DEFAULT_STAGES } from './stage-templates';

@Component({
  selector: 'app-lca-stage-editor', standalone: true, imports: [FormsModule], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section [class]="ui.card + ' self-start space-y-3 p-4'" aria-labelledby="stage-editor-heading">
      <div><h2 id="stage-editor-heading" [class]="ui.heading">{{ track() && hasOwn() ? track() + ' stages' : 'Program-wide stages' }}</h2>@if (track() && !hasOwn()) {<p [class]="ui.muted">{{ track() }} uses the program-wide stages.</p>}</div>
      @if (error()) {<p role="alert" [class]="ui.error">{{ error() }}</p>}
      @if (!editorStages().length || (isIq() && !hasOwn())) {<div class="space-y-2 rounded-lg border border-dashed border-gray-300 p-3 dark:border-gray-700">@if (!editorStages().length) {<p [class]="ui.muted">No stages yet.</p><button type="button" [class]="ui.button" [disabled]="busy()" (click)="template(false)">Use starter stages</button>} @if (isIq() && !hasOwn()) {<button type="button" [class]="ui.button" [disabled]="busy()" (click)="template(true)">Add Cisco IQ stages for this track</button>}</div>}
      <ol class="space-y-1">@for (s of editorStages(); track s.id; let i = $index) {
        <li class="rounded-lg border border-gray-200 px-2 py-2 dark:border-gray-700">
          @if (editingId() === s.id) {<div class="grid gap-2"><label [for]="'stage-edit-' + s.id" [class]="ui.label">Stage name</label><input [id]="'stage-edit-' + s.id" [class]="ui.input" [(ngModel)]="editTitle"><label [for]="'stage-phase-' + s.id" [class]="ui.label">Rolls up to</label><select [id]="'stage-phase-' + s.id" [class]="ui.input" [(ngModel)]="editPhase"><option value="">Not set</option>@for (p of phases(); track p) {<option [value]="p">{{ p }}</option>}</select><div class="flex gap-2"><button [class]="ui.primary" [disabled]="busy() || !editTitle.trim()" (click)="saveEdit(s)">Save</button><button [class]="ui.button" [disabled]="busy()" (click)="editingId.set(null)">Cancel</button></div></div>}
          @else {<div class="flex items-center gap-1"><span [class]="ui.muted">{{ i + 1 }}.</span><div class="min-w-0 flex-1"><p class="truncate text-sm font-medium text-gray-800 dark:text-white/90">{{ s.title }}</p><p class="text-xs text-gray-500 dark:text-gray-400">{{ s.phase ? 'Rolls up to ' + s.phase : 'No rollup phase' }}</p></div><button [class]="ui.button" [attr.aria-label]="'Move ' + s.title + ' up'" [disabled]="busy() || i === 0" (click)="swap(i, i - 1)">↑</button><button [class]="ui.button" [attr.aria-label]="'Move ' + s.title + ' down'" [disabled]="busy() || i === editorStages().length - 1" (click)="swap(i, i + 1)">↓</button><button [class]="ui.button" [attr.aria-label]="'Edit ' + s.title" [disabled]="busy()" (click)="edit(s)">Edit</button><button [class]="ui.danger" [attr.aria-label]="'Delete ' + s.title" [disabled]="busy()" (click)="remove(s)">×</button></div>}
        </li>
      }</ol>
      <form class="grid gap-2 border-t border-gray-200 pt-3 dark:border-gray-700" (ngSubmit)="add()"><label for="new-stage" [class]="ui.label">Add a stage</label><input id="new-stage" name="title" [class]="ui.input" [(ngModel)]="newTitle" placeholder="Stage name" aria-describedby="new-stage-hint"><label for="new-stage-phase" [class]="ui.label">Rolls up to</label><select id="new-stage-phase" name="phase" [class]="ui.input" [(ngModel)]="newPhase"><option value="">Not set</option>@for (p of phases(); track p) {<option [value]="p">{{ p }}</option>}</select>
        @if (track() && !hasOwn()) {<label class="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400"><input type="checkbox" name="forTrack" [(ngModel)]="forTrack"> Start a separate stage list for {{ track() }}</label>}
        <p id="new-stage-hint" [class]="ui.muted">{{ newTitle.trim() ? 'Adds to ' + (targetTrack() ? targetTrack() + ' stages' : 'program-wide stages') + '.' : 'Enter a stage name to add it.' }}</p><button type="submit" [class]="ui.primary" [disabled]="busy() || !newTitle.trim()">Add stage</button>
      </form>
    </section>`,
})
export class LcaStageEditorComponent {
  readonly programId = input.required<number>(); readonly track = input(''); readonly stages = input<Stage[]>([]); readonly usedStageIds = input<number[]>([]);
  readonly changed = output<string>();
  protected readonly ui = LCA_UI; private readonly data = inject(LcaDataService);
  protected readonly busy = signal(false); protected readonly error = signal(''); protected readonly editingId = signal<number | null>(null);
  protected newTitle = ''; protected newPhase = ''; protected forTrack = false; protected editTitle = ''; protected editPhase = '';
  protected readonly hasOwn = computed(() => !!this.track() && this.stages().some(s => s.programId === this.programId() && (s.track ?? '').trim().toLowerCase() === this.track().trim().toLowerCase()));
  protected readonly editorStages = computed(() => stagesFor(this.stages(), this.programId(), this.hasOwn() ? this.track() : ''));
  protected readonly phases = computed(() => [...new Set([...ROLLUP_PHASE_ORDER, ...this.stages().map(s => s.phase).filter((v): v is string => !!v)])]);
  protected readonly isIq = computed(() => /cisco iq/i.test(this.track()));
  protected targetTrack(): string { return this.track() && (this.hasOwn() || this.forTrack) ? this.track() : ''; }
  private async run(work: () => Promise<string>): Promise<void> { if (this.busy()) return; this.busy.set(true); this.error.set(''); try { this.changed.emit(await work()); } catch (e) { this.error.set(lcaErrorMessage(e)); this.changed.emit(''); } finally { this.busy.set(false); } }
  protected add(): void { const title = this.newTitle.trim(); if (!title) return; void this.run(async () => { const stages = this.editorStages(); await firstValueFrom(this.data.create('stages', { title, programId: this.programId(), track: this.targetTrack() || null, stageOrder: (stages.at(-1)?.stageOrder ?? 0) + 10, phase: this.newPhase || null })); this.newTitle = ''; this.newPhase = ''; return `Added stage ${title}.`; }); }
  protected template(iq: boolean): void { void this.run(async () => { const tpl = iq ? CISCO_IQ_STAGES : DEFAULT_STAGES; await firstValueFrom(this.data.bulk('stages', tpl.map((s, i) => ({ title: s.title, phase: s.phase, programId: this.programId(), track: (iq ? this.track() : this.targetTrack()) || null, stageOrder: (i + 1) * 10 })))); return `Added ${tpl.length} starter stages.`; }); }
  protected swap(i: number, j: number): void { void this.run(async () => { const rows = this.editorStages(), a = rows[i], b = rows[j]; if (!a || !b) return ''; const ao = a.stageOrder ?? i * 10, bo = b.stageOrder ?? j * 10; await firstValueFrom(this.data.update('stages', a.id, { stageOrder: ao === bo ? bo + (j > i ? 1 : -1) : bo })); await firstValueFrom(this.data.update('stages', b.id, { stageOrder: ao })); return `Moved ${a.title} ${j > i ? 'down' : 'up'}.`; }); }
  protected edit(s: Stage): void { this.editingId.set(s.id); this.editTitle = s.title; this.editPhase = s.phase ?? ''; }
  protected saveEdit(s: Stage): void { const title = this.editTitle.trim(); if (!title) return; void this.run(async () => { await firstValueFrom(this.data.update('stages', s.id, { title, phase: this.editPhase || null })); this.editingId.set(null); return `Saved stage ${title}.`; }); }
  protected remove(s: Stage): void { const extra = this.usedStageIds().includes(s.id) ? '\nOpportunities in this stage will show under “No stage” until you move them.' : ''; if (!window.confirm(`Delete stage "${s.title}"?${extra}`)) return; void this.run(async () => { await firstValueFrom(this.data.remove('stages', s.id)); return `Deleted stage ${s.title}.`; }); }
}
