import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { LcaDataService, lcaErrorMessage } from '../lca-data.service';
import { Playbook, PlaybookStep } from '../lca.models';
import { stepsOf, stagesOf } from '../lca-shared';
import { fmtDate, num, trackSlug } from '../lca-format';
import { LCA_UI } from '../ui/lca-ui';
import { LcaStepDialogComponent, LcaStepItemComponent, sortByType } from './playbook-steps';
import { TYPE_TONE } from './step-types';
import { Tone } from '../lca-format';

@Component({
  selector: 'app-lca-playbook-detail',
  standalone: true,
  imports: [RouterLink, FormsModule, LcaStepDialogComponent, LcaStepItemComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mx-auto w-full max-w-[1500px] space-y-4 px-6 py-5">
      @if (loading()) { <p role="status" class="py-8 text-sm text-gray-500 dark:text-gray-400">Loading playbook…</p> }
      @else if (error() && !book()) { <div [class]="ui.error" role="alert">{{ error() }} <button type="button" class="ml-2 underline" (click)="load()">Retry</button></div> }
      @else if (!book()) { <section [class]="ui.card + ' p-8 text-center'"><h1 [class]="ui.heading">Playbook not found</h1><p [class]="ui.muted">It may have been deleted.</p><a routerLink="/lca/playbooks" [class]="ui.link">All playbooks</a></section> }
      @else {
        <a routerLink="/lca/playbooks" class="text-xs text-brand-500 hover:underline">← Playbooks</a>
        <header class="flex flex-wrap items-start justify-between gap-3"><div><h1 [class]="ui.title">{{ book()?.title }}</h1><p [class]="ui.muted">{{ bookDetails() }}</p><p class="mt-1 text-xs text-gray-500 dark:text-gray-400">Stages: {{ stages().join(' → ') }} · {{ num.format(steps().length) }} steps, {{ num.format(requiredCount()) }} required</p></div><div class="flex flex-wrap gap-2"><a [routerLink]="'/lca/playbooks/new'" [queryParams]="{add: book()?.id}" [class]="ui.button">Add steps</a><a [routerLink]="'/lca/playbooks/new'" [queryParams]="{replace: book()?.id}" [class]="ui.primary">Upload new version</a><button type="button" [class]="ui.button" (click)="startEdit()">Edit details</button><button type="button" [class]="ui.danger" [disabled]="busy()" (click)="deleteBook()">Delete</button></div></header>
        @if (error()) { <p role="alert" [class]="ui.error">{{ error() }}</p> }
        @if (announce()) { <p role="status" class="text-sm text-green-700 dark:text-green-300">{{ announce() }}</p> }
        @if (stepsLoading()) { <p role="status" class="py-8 text-sm text-gray-500 dark:text-gray-400">Loading steps…</p> }
        @else {
          <div class="grid gap-4 lg:grid-cols-2">
            @for (stage of sections(); track stage; let i = $index) { @let items = stepsIn(stage);
              <section [id]="'stage-' + slug(stage)" [class]="ui.card + ' scroll-mt-4 p-4'" role="region" [attr.aria-labelledby]="'stage-h-' + slug(stage)">
                <div class="flex items-center justify-between gap-2"><h2 [id]="'stage-h-' + slug(stage)" [class]="ui.heading">{{ stageList().includes(stage) ? (i + 1) + '. ' : '' }}{{ stage }}@if (!stageList().includes(stage)) { <span class="text-xs font-normal text-red-600 dark:text-red-400">(not in the stage list)</span> } <span class="text-xs font-normal text-gray-500 dark:text-gray-400">{{ items.filter(isRequired).length }} required · {{ items.length }} total</span></h2>@if (stageList().includes(stage)) { <button type="button" [class]="ui.button" (click)="openStep(blankStep(stage))">Add step</button> }</div>
                @if (!items.length) { <p class="mt-2 text-sm text-gray-500 dark:text-gray-400">No steps for this stage yet.</p> }
                <ul class="divide-y divide-gray-100 dark:divide-gray-800">@for (step of items; track step.id) { <app-lca-step-item [step]="step"><div class="flex gap-1"><button type="button" class="rounded p-1 text-xs text-brand-500 hover:bg-gray-100 dark:hover:bg-gray-800" [attr.aria-label]="'Edit ' + step.title" (click)="openStep(step)">Edit</button><button type="button" class="rounded p-1 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20" [attr.aria-label]="'Remove ' + step.title" [disabled]="busy()" (click)="deleteStep(step)">Remove</button></div></app-lca-step-item> }</ul>
              </section>
            }
          </div>
        }
      }
      @if (editing()) {
        <div class="fixed inset-0 z-99999 flex items-start justify-center overflow-y-auto bg-gray-900/50 p-4" (click)="editing.set(false)" (keydown.escape)="editing.set(false)" tabindex="-1"><section role="dialog" aria-modal="true" aria-labelledby="edit-book-title" [class]="ui.modal" (click)="$event.stopPropagation()"><form class="grid gap-3" (submit)="saveBook($event)"><header><h2 id="edit-book-title" class="text-lg font-semibold text-gray-800 dark:text-white/90">Playbook details</h2><p [class]="ui.muted">Renaming a stage here does not move existing steps; edit those steps too.</p></header><label class="grid gap-1"><span [class]="ui.label">Name</span><input [class]="ui.input" [ngModel]="bookForm().title" (ngModelChange)="patchBook({title:$event})" name="title" required /></label><div class="grid gap-3 sm:grid-cols-2"><label class="grid gap-1"><span [class]="ui.label">Manufacturer</span><input [class]="ui.input" [ngModel]="bookForm().manufacturer" (ngModelChange)="patchBook({manufacturer:$event})" name="manufacturer" /></label><label class="grid gap-1"><span [class]="ui.label">Track</span><input [class]="ui.input" [ngModel]="bookForm().track" (ngModelChange)="patchBook({track:$event})" name="track" required /></label><label class="grid gap-1"><span [class]="ui.label">Document date</span><input [class]="ui.input" type="date" [ngModel]="bookForm().documentDate" (ngModelChange)="patchBook({documentDate:$event})" name="documentDate" /></label><label class="grid gap-1"><span [class]="ui.label">Status</span><select [class]="ui.input" [ngModel]="bookForm().status" (ngModelChange)="patchBook({status:$event})" name="status"><option>Active</option><option>Archived</option></select></label></div><label class="grid gap-1"><span [class]="ui.label">Stages, in order (comma separated)</span><input [class]="ui.input" [ngModel]="stageText()" (ngModelChange)="stageText.set($event)" name="stages" /></label><div class="flex justify-end gap-2"><button type="button" [class]="ui.button" (click)="editing.set(false)">Cancel</button><button type="submit" [class]="ui.primary" [disabled]="busy() || !validBookEdit()">Save</button></div></form></section></div>
      }
      <app-lca-step-dialog [open]="stepOpen()" [initial]="stepInitial()" [stages]="stageList()" [saving]="busy()" (closed)="stepOpen.set(false)" (saved)="saveStep($event)" />
    </main>
  `,
})
export class LcaPlaybookDetailComponent {
  private readonly data = inject(LcaDataService);
  private readonly router = inject(Router);
  private readonly id = Number(inject(ActivatedRoute).snapshot.paramMap.get('id'));
  protected readonly ui = LCA_UI;
  protected readonly num = num;
  protected readonly fmtDate = fmtDate;
  protected readonly slug = trackSlug;
  protected readonly loading = signal(true);
  protected readonly stepsLoading = signal(true);
  protected readonly error = signal('');
  protected readonly book = signal<Playbook | null>(null);
  protected readonly steps = signal<PlaybookStep[]>([]);
  protected readonly busy = signal(false);
  protected readonly announce = signal('');
  protected readonly editing = signal(false);
  protected readonly bookForm = signal<Partial<Playbook>>({});
  protected readonly stageText = signal('');
  protected readonly stepOpen = signal(false);
  protected readonly stepInitial = signal<Partial<PlaybookStep>>({});
  protected readonly stages = computed(() => this.book() ? stagesOf(this.book()!) : []);
  protected readonly stageList = computed(() => this.stageTextForRead());
  protected readonly sections = computed(() => [...this.stages(), ...[...new Set(this.steps().map((s) => s.stage ?? '').filter((s) => s && !this.stages().includes(s)))]]);
  protected readonly requiredCount = computed(() => this.steps().filter((s) => s.required).length);
  protected readonly bookDetails = () => { const b=this.book(); return b ? [b.manufacturer,b.track,b.documentName,b.documentDate ? fmtDate(b.documentDate) : null,b.status].filter((v):v is string=>!!v).join(' · ') : ''; };
  constructor() { this.load(); }
  protected stageTextForRead() { return this.book() ? stagesOf(this.book()!) : []; }
  protected stepsIn(stage: string) { return sortByType(this.steps().filter((s) => s.stage === stage)); }
  protected isRequired(step: PlaybookStep) { return step.required; }
  protected load() {
    this.loading.set(true); this.stepsLoading.set(true); this.error.set(''); let bookPending = true, stepsPending = true;
    this.data.list('playbooks').subscribe({next: rows => {this.book.set(rows.find((r) => r.id === this.id) ?? null); bookPending=false; this.loading.set(false);}, error: e => {this.error.set(lcaErrorMessage(e)); bookPending=false; this.loading.set(false);}});
    this.data.list('steps').subscribe({next: rows => {this.steps.set(stepsOf(rows, this.id)); stepsPending=false; this.stepsLoading.set(false);}, error: e => {this.error.set(lcaErrorMessage(e)); stepsPending=false; this.stepsLoading.set(false);}});
  }
  protected startEdit() { const p=this.book(); if(!p) return; this.bookForm.set({...p}); this.stageText.set(stagesOf(p).join(', ')); this.editing.set(true); }
  protected patchBook(p: Partial<Playbook>) { this.bookForm.update(v=>({...v,...p})); }
  protected validBookEdit() { const p=this.bookForm();return !!p.title?.trim() && !!p.track?.trim() && this.stageText().split(',').some(stage=>stage.trim()); }
  protected async saveBook(event: Event) { event.preventDefault(); const p=this.book(); if(!p) return; const form=this.bookForm(); const stages=this.stageText().split(',').map(s=>s.trim()).filter(Boolean); this.busy.set(true); this.error.set(''); const payload={title:form.title,manufacturer:form.manufacturer,track:form.track,documentName:form.documentName,documentDate:form.documentDate,status:form.status,notes:form.notes,stageList:stages.join('\n')}; this.data.update('playbooks', p.id, payload).subscribe({next: row=>{this.book.set(row);this.editing.set(false);this.busy.set(false);this.announce.set('Playbook details saved.');},error:e=>{this.error.set(lcaErrorMessage(e));this.busy.set(false);}}); }
  protected blankStep(stage: string): Partial<PlaybookStep> { return {playbookId:this.id,title:'',track:this.book()?.track ?? '',stage,stageOrder:this.stages().indexOf(stage)+1,stepOrder:this.stepsIn(stage).length+1,type:'Step',details:'',owner:'',required:true,page:null}; }
  protected openStep(s: Partial<PlaybookStep>) { this.stepInitial.set({...s}); this.stepOpen.set(true); }
  protected saveStep(s: Partial<PlaybookStep>) { const current=this.stepInitial(); this.busy.set(true); const payload={playbookId:s.playbookId, title:s.title, track:s.track, stage:s.stage, stageOrder:s.stageOrder, stepOrder:s.stepOrder, type:s.type, details:s.details, owner:s.owner, required:s.required, page:s.page}; const req=current.id ? this.data.update('steps',current.id,payload) : this.data.create('steps',payload); req.subscribe({next:()=>{this.stepOpen.set(false);this.busy.set(false);this.announce.set('Step saved.');this.load();},error:e=>{this.error.set(lcaErrorMessage(e));this.busy.set(false);}}); }
  protected deleteStep(s: PlaybookStep) { if(!confirm(`Remove this step?\n\n${s.title}`)) return; this.busy.set(true); this.data.remove('steps',s.id).subscribe({next:()=>{this.busy.set(false);this.announce.set('Step removed.');this.load();},error:e=>{this.error.set(lcaErrorMessage(e));this.busy.set(false);}}); }
  protected deleteBook() { const b=this.book(); if(!b || !confirm(`Delete "${b.title}"? This removes the playbook and its ${this.steps().length} steps.`)) return; this.busy.set(true); this.data.bulk('steps',[],this.steps().map(s=>s.id)).subscribe({next:()=>this.data.remove('playbooks',b.id).subscribe({next:()=>this.router.navigateByUrl('/lca/playbooks'),error:e=>{this.error.set(lcaErrorMessage(e));this.busy.set(false);}}),error:e=>{this.error.set(lcaErrorMessage(e));this.busy.set(false);}}); }
}


