import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, OnInit, ViewChild, computed, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { LcaDataService, lcaErrorMessage } from '../lca-data.service';
import { Opportunity, Program, PROGRAM_STATUSES, PROGRAM_TYPES, RecordInput, Stage } from '../lca.models';
import { stagesFor } from '../lca-shared';
import { LCA_UI } from '../ui/lca-ui';

@Component({
  selector: 'app-lca-program-dialog', standalone: true, imports: [FormsModule], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog [class]="ui.modal + ' backdrop:bg-gray-900/50'" aria-labelledby="program-dialog-title" (cancel)="cancel($event)">
      <form class="grid gap-4" (ngSubmit)="save()">
        <div><h2 id="program-dialog-title" [class]="ui.title">{{ initial() ? 'Edit program' : 'New incentive program' }}</h2><p [class]="ui.muted">Programs group the opportunities and stages for one manufacturer offer.</p></div>
        <div><label for="program-name" [class]="ui.label">Program name</label><input id="program-name" name="title" [class]="ui.input" [(ngModel)]="form.title" required autofocus></div>
        <div><label for="program-manufacturer" [class]="ui.label">Manufacturer</label><input id="program-manufacturer" name="manufacturer" [class]="ui.input" [(ngModel)]="form.manufacturer" required></div>
        <div class="grid gap-3 sm:grid-cols-2">
          <div><label for="program-type" [class]="ui.label">Program type</label><select id="program-type" name="programType" [class]="ui.input" [(ngModel)]="form.programType"><option value="">Not set</option>@for (v of types(); track v) {<option [value]="v">{{ v }}</option>}</select></div>
          <div><label for="program-status" [class]="ui.label">Status</label><select id="program-status" name="status" [class]="ui.input" [(ngModel)]="form.status"><option value="">Not set</option>@for (v of statuses(); track v) {<option [value]="v">{{ v }}</option>}</select></div>
        </div>
        <div><label for="program-notes" [class]="ui.label">Notes</label><textarea id="program-notes" name="notes" [class]="ui.input" [(ngModel)]="form.notes" rows="3"></textarea></div>
        @if (!valid()) {<p [class]="ui.muted">Program name and manufacturer are required.</p>}
        @if (error()) {<p role="alert" [class]="ui.error">{{ error() }}</p>}
        <div class="flex justify-end gap-2"><button type="button" [class]="ui.button" [disabled]="saving()" (click)="closed.emit()">Cancel</button><button type="submit" [class]="ui.primary" [disabled]="!valid() || saving()">{{ saving() ? 'Saving…' : 'Save program' }}</button></div>
      </form>
    </dialog>`,
})
export class LcaProgramDialogComponent implements OnInit, AfterViewInit {
  readonly initial = input<Program | null>(null);
  readonly programs = input<Program[]>([]);
  readonly closed = output<void>(); readonly saved = output<Program>();
  @ViewChild('dialog') dialog!: ElementRef<HTMLDialogElement>;
  protected readonly ui = LCA_UI; private readonly data = inject(LcaDataService);
  protected readonly saving = signal(false); protected readonly error = signal('');
  protected readonly types = computed(() => choices(PROGRAM_TYPES, this.programs().map(p => p.programType)));
  protected readonly statuses = computed(() => choices(PROGRAM_STATUSES, this.programs().map(p => p.status)));
  protected form = { title: '', manufacturer: '', programType: '', status: 'Active', notes: '' };
  ngOnInit(): void { const p = this.initial(); if (p) this.form = { title: p.title, manufacturer: p.manufacturer ?? '', programType: p.programType ?? '', status: p.status ?? '', notes: p.notes ?? '' }; }
  ngAfterViewInit(): void { this.dialog.nativeElement.showModal(); }
  protected valid(): boolean { return !!this.form.title.trim() && !!this.form.manufacturer.trim(); }
  protected cancel(event: Event): void { event.preventDefault(); if (!this.saving()) this.closed.emit(); }
  protected async save(): Promise<void> {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true); this.error.set('');
    const row: RecordInput<'programs'> = { title: this.form.title.trim(), manufacturer: this.form.manufacturer.trim(), programType: this.form.programType || null, status: this.form.status || null, notes: this.form.notes.trim() || null };
    try { const initial = this.initial(); const result = await firstValueFrom(initial ? this.data.update('programs', initial.id, row) : this.data.create('programs', row)); this.saved.emit(result); }
    catch (e) { this.error.set(lcaErrorMessage(e)); } finally { this.saving.set(false); }
  }
}

function choices(base: string[], existing: (string | null)[]): string[] {
  return [...new Set([...base, ...existing.filter((v): v is string => !!v)])];
}

type OppForm = { title: string; programId: number | null; stageId: number | null; track: string; customer: string; externalId: string; owner: string; expected: string; claimed: string; paid: string; expiry: string; nextStep: string; nextStepDate: string; notes: string };
const numberOf = (s: string): number | null => { const v = s.replace(/[$,\s]/g, ''); return v ? Number(v) : null; };

@Component({
  selector: 'app-lca-opportunity-dialog', standalone: true, imports: [FormsModule], changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dialog [class]="ui.modal + ' max-h-[90vh] overflow-y-auto backdrop:bg-gray-900/50'" aria-labelledby="opp-dialog-title" (cancel)="cancel($event)">
      <form class="grid gap-4" (ngSubmit)="save()">
        <div><h2 id="opp-dialog-title" [class]="ui.title">{{ initial() ? 'Edit opportunity' : 'New opportunity' }}</h2><p [class]="ui.muted">Track an opportunity in an incentive program.</p></div>
        <div><label for="opp-title" [class]="ui.label">Opportunity</label><input id="opp-title" name="title" [class]="ui.input" [(ngModel)]="form.title" required autofocus></div>
        <div class="grid gap-3 sm:grid-cols-2">
          <div><label for="opp-program" [class]="ui.label">Program</label><select id="opp-program" name="programId" [class]="ui.input" [(ngModel)]="form.programId" (ngModelChange)="form.stageId = null"><option [ngValue]="null">Choose a program</option>@for (p of programs(); track p.id) {<option [ngValue]="p.id">{{ p.manufacturer ? p.manufacturer + ' · ' : '' }}{{ p.title }}</option>}</select></div>
          <div><label for="opp-track" [class]="ui.label">Track</label><input id="opp-track" name="track" [class]="ui.input" [(ngModel)]="form.track" (ngModelChange)="trackChanged()"></div>
          <div><label for="opp-stage" [class]="ui.label">Current stage</label><select id="opp-stage" name="stageId" [class]="ui.input" [(ngModel)]="form.stageId"><option [ngValue]="null">No stage yet</option>@for (s of stageOptions(); track s.id) {<option [ngValue]="s.id">{{ s.title }}</option>}</select>@if (form.programId && !stageOptions().length) {<p [class]="ui.muted">This program has no stages yet.</p>}</div>
          <div><label for="opp-customer" [class]="ui.label">Customer</label><input id="opp-customer" name="customer" [class]="ui.input" [(ngModel)]="form.customer"></div>
          <div><label for="opp-owner" [class]="ui.label">Owner</label><input id="opp-owner" name="owner" [class]="ui.input" [(ngModel)]="form.owner"></div>
          <div><label for="opp-external" [class]="ui.label">Manufacturer deal ID</label><input id="opp-external" name="externalId" [class]="ui.input" [(ngModel)]="form.externalId"></div>
        </div>
        <div class="grid gap-3 sm:grid-cols-3">
          <div><label for="opp-expected" [class]="ui.label">Expected incentive ($)</label><input id="opp-expected" name="expected" inputmode="decimal" [class]="ui.input" [(ngModel)]="form.expected" [attr.aria-invalid]="bad(form.expected)"></div>
          <div><label for="opp-claimed" [class]="ui.label">Claimed ($)</label><input id="opp-claimed" name="claimed" inputmode="decimal" [class]="ui.input" [(ngModel)]="form.claimed" [attr.aria-invalid]="bad(form.claimed)"></div>
          <div><label for="opp-paid" [class]="ui.label">Paid ($)</label><input id="opp-paid" name="paid" inputmode="decimal" [class]="ui.input" [(ngModel)]="form.paid" [attr.aria-invalid]="bad(form.paid)"></div>
        </div>
        <div class="grid gap-3 sm:grid-cols-2"><div><label for="opp-expiry" [class]="ui.label">Incentive expires</label><input id="opp-expiry" type="date" name="expiry" [class]="ui.input" [(ngModel)]="form.expiry"></div><div><label for="opp-due" [class]="ui.label">Next step due</label><input id="opp-due" type="date" name="nextStepDate" [class]="ui.input" [(ngModel)]="form.nextStepDate"></div></div>
        <div><label for="opp-next" [class]="ui.label">Next step</label><input id="opp-next" name="nextStep" [class]="ui.input" [(ngModel)]="form.nextStep"></div>
        <div><label for="opp-notes" [class]="ui.label">Notes</label><textarea id="opp-notes" name="notes" rows="3" [class]="ui.input" [(ngModel)]="form.notes"></textarea></div>
        @if (!valid()) {<p [class]="ui.muted">{{ bad(form.expected) || bad(form.claimed) || bad(form.paid) ? 'Amounts must be numbers.' : 'An opportunity name and a program are required.' }}</p>}
        @if (error()) {<p role="alert" [class]="ui.error">{{ error() }}</p>}
        <div class="flex justify-end gap-2"><button type="button" [class]="ui.button" [disabled]="saving()" (click)="closed.emit()">Cancel</button><button type="submit" [class]="ui.primary" [disabled]="!valid() || saving()">{{ saving() ? 'Saving…' : 'Save opportunity' }}</button></div>
      </form>
    </dialog>`,
})
export class LcaOpportunityDialogComponent implements OnInit, AfterViewInit {
  readonly initial = input<Opportunity | null>(null); readonly defaultProgramId = input.required<number>(); readonly defaultTrack = input('');
  readonly programs = input<Program[]>([]); readonly stages = input<Stage[]>([]);
  readonly closed = output<void>(); readonly saved = output<Opportunity>();
  @ViewChild('dialog') dialog!: ElementRef<HTMLDialogElement>;
  protected readonly ui = LCA_UI; private readonly data = inject(LcaDataService);
  protected readonly saving = signal(false); protected readonly error = signal('');
  protected form: OppForm = { title: '', programId: null, stageId: null, track: '', customer: '', externalId: '', owner: '', expected: '', claimed: '', paid: '', expiry: '', nextStep: '', nextStepDate: '', notes: '' };
  ngOnInit(): void {
    const o = this.initial();
    if (o) this.form = { title: o.title, programId: o.programId, stageId: o.stageId, track: o.track ?? '', customer: o.customer ?? '', externalId: o.externalId ?? '', owner: o.owner ?? '', expected: o.expected?.toString() ?? '', claimed: o.claimed?.toString() ?? '', paid: o.paid?.toString() ?? '', expiry: o.expiry?.slice(0, 10) ?? '', nextStep: o.nextStep ?? '', nextStepDate: o.nextStepDate?.slice(0, 10) ?? '', notes: o.notes ?? '' };
    else { this.form.programId = this.defaultProgramId(); this.form.track = this.defaultTrack(); this.form.stageId = this.stageOptions()[0]?.id ?? null; }
  }
  ngAfterViewInit(): void { this.dialog.nativeElement.showModal(); }
  protected stageOptions(): Stage[] { return stagesFor(this.stages(), this.form.programId, this.form.track); }
  protected trackChanged(): void { if (!this.stageOptions().some(s => s.id === this.form.stageId)) this.form.stageId = null; }
  protected bad(v: string): boolean { return !!v.trim() && (numberOf(v) === null || !Number.isFinite(numberOf(v))); }
  protected valid(): boolean { return !!this.form.title.trim() && !!this.form.programId && ![this.form.expected, this.form.claimed, this.form.paid].some(v => this.bad(v)); }
  protected cancel(event: Event): void { event.preventDefault(); if (!this.saving()) this.closed.emit(); }
  protected async save(): Promise<void> {
    if (!this.valid() || this.saving()) return;
    this.saving.set(true); this.error.set(''); const f = this.form;
    const row: RecordInput<'opportunities'> = { title: f.title.trim(), programId: f.programId, stageId: f.stageId, track: f.track.trim() || null, customer: f.customer.trim() || null, externalId: f.externalId.trim() || null, owner: f.owner.trim() || null, expected: numberOf(f.expected), claimed: numberOf(f.claimed), paid: numberOf(f.paid), expiry: f.expiry || null, nextStep: f.nextStep.trim() || null, nextStepDate: f.nextStepDate || null, notes: f.notes.trim() || null };
    try { const o = this.initial(); const result = await firstValueFrom(o ? this.data.update('opportunities', o.id, row) : this.data.create('opportunities', row)); this.saved.emit(result); }
    catch (e) { this.error.set(lcaErrorMessage(e)); } finally { this.saving.set(false); }
  }
}
