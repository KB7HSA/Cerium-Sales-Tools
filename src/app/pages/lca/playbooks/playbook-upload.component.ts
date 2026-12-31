import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { FormsModule } from '@angular/forms';
import { LcaDataService, lcaErrorMessage } from '../lca-data.service';
import { Playbook, PlaybookStep } from '../lca.models';
import { fmtDate, num } from '../lca-format';
import { LCA_UI } from '../ui/lca-ui';
import { LcaSelectValue } from '../ui/lca-select-value.directive';
import { defaultStagesFor, DraftStep, parsePlaybookFile, parsePlaybookText } from './playbook-parser';
import { STEP_TYPES } from './step-types';
import { Tone } from '../lca-format';

@Component({
  selector: 'app-lca-playbook-upload',
  standalone: true,
  imports: [LcaSelectValue, RouterLink, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mx-auto w-full max-w-[1500px] space-y-4 px-6 py-5">
      @if (targetId() && loading()) { <p role="status" class="py-8 text-sm text-gray-500 dark:text-gray-400">Loading playbook…</p> }
      @else if (error() && targetId() && !book()) { <div [class]="ui.error" role="alert">{{ error() }} <button class="ml-2 underline" (click)="load()">Retry</button></div> }
      @else {
        <header><a [routerLink]="book() ? ['/lca/playbooks', book()?.id] : ['/lca/playbooks']" class="text-xs text-brand-500 hover:underline">← {{ book()?.title || 'Playbooks' }}</a><h1 class="mt-1 text-xl font-semibold text-gray-800 dark:text-white/90">{{ appending() && book() ? 'Add steps to ' + book()?.title : book() ? 'Upload a new version' : 'Upload a playbook' }}</h1><p [class]="ui.muted">{{ appending() ? 'Add steps from another document or pasted text. The playbook’s current steps stay as they are.' : 'Choose the track, then a PDF or pasted text. Steps are read for review before saving. Files are read in your browser and are not stored by the app. Document text leaves the app only if you choose Parse with AI, which sends it to your organization’s Azure OpenAI service.' }}</p></header>
        @if (announce()) { <p role="status" class="text-sm text-green-700 dark:text-green-300">{{ announce() }}</p> }
        <section [class]="ui.card + ' space-y-4 p-4'">
          <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            <label class="grid gap-1"><span [class]="ui.label">Track or use case</span><input [class]="ui.input" list="track-options" [ngModel]="meta().track" (ngModelChange)="patchMeta({track:$event})" [readOnly]="appending()" placeholder="e.g. Cisco IQ" /><datalist id="track-options">@for (t of trackOptions(); track t) { <option [value]="t"></option> }</datalist><span class="text-xs text-gray-500 dark:text-gray-400">Pick a use case when a track has more than one playbook.</span></label>
            <label class="grid gap-1"><span [class]="ui.label">Manufacturer</span><input [class]="ui.input" [ngModel]="meta().manufacturer" (ngModelChange)="patchMeta({manufacturer:$event})" /></label>
            <label class="grid gap-1"><span [class]="ui.label">Playbook name</span><input [class]="ui.input" [ngModel]="meta().title" (ngModelChange)="patchMeta({title:$event})" /></label>
            <label class="grid gap-1"><span [class]="ui.label">Document date</span><input [class]="ui.input" type="date" [ngModel]="meta().documentDate" (ngModelChange)="patchMeta({documentDate:$event})" /></label>
            <label class="grid gap-1 md:col-span-2 xl:col-span-4"><span [class]="ui.label">Stages, in order (comma separated)</span><input [class]="ui.input" [ngModel]="stageText()" (ngModelChange)="stageText.set($event)" /><span class="text-xs text-gray-500 dark:text-gray-400">Stage names should match the activity types in the Deal Activity report (for Cisco IQ: Onboard, Integrate, Adopt).</span></label>
          </div>
                    <div class="flex flex-wrap items-center gap-3"><input class="sr-only" type="file" accept="application/pdf,.pdf,.txt,.md" (change)="chooseFile($event)"/><button type="button" [class]="ui.primary" [disabled]="parsing() || !meta().track.trim()" (click)="fileInputClick($event)">{{ parsing() ? 'Reading the document&hellip;' : fileName() ? 'Choose a different document' : 'Choose document' }}</button>@if (fileName()) { <span class="text-sm text-gray-600 dark:text-gray-300">{{ fileName() }} &middot; {{ num.format(drafts()?.length ?? 0) }} items found</span> }<input class="sr-only" type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" (change)="addImages($event)"/><button type="button" [class]="ui.button" [disabled]="!meta().track.trim() || shots().length >= 20" (click)="imageInputClick($event)">{{ shots().length ? 'Add more screenshots' : 'Add screenshots' }}</button>@if (shots().length) { <span class="text-sm text-gray-600 dark:text-gray-300">{{ shots().length }} screenshots</span> }</div>
          @if (docPages()) {
            <div class="flex flex-wrap items-center gap-2"><button type="button" [class]="ui.button" [disabled]="!aiConfigured() || aiBusy() || parsing() || saving()" (click)="parseWithAi()">{{ aiBusy() ? 'AI is reading the document…' : 'Parse with AI' }}</button><span role="status" class="text-xs text-gray-500 dark:text-gray-400">{{ aiBusy() ? 'This can take a minute or two.' : aiConfigured() ? 'Replaces the items read from this document, including your edits to them.' : 'AI parsing is not set up. Add the Azure OpenAI settings to backend/.env to enable it.' }}</span></div>
            @if (aiError()) { <p role="alert" [class]="ui.error">AI parsing failed: {{ aiError() }} The items below are unchanged.</p> }
          }
          @if (shotError()) { <p role="alert" class="text-sm text-red-700 dark:text-red-400">{{ shotError() }}</p> }
          @if (parseError()) { <p role="alert" [class]="ui.error">Document not read: {{ parseError() }}</p> }
          <label class="grid gap-1"><span [class]="ui.label">Text from slides or screenshots</span><textarea rows="5" maxlength="100000" [class]="ui.input" [ngModel]="pasted()" (ngModelChange)="pasted.set($event)" placeholder="Onboard&#10;Key activities&#10;Verify your account: Confirm you can log in"></textarea><span class="text-xs text-gray-500 dark:text-gray-400">Paste copied slide text. Stage headings, key activities, exit criteria and accelerators are recognised.</span></label>
          <div class="flex flex-wrap items-center gap-2">@if (shots().length) { <label class="text-xs text-gray-500 dark:text-gray-400">Text from <select class="rounded border border-gray-300 bg-white px-2 py-1 dark:border-gray-700 dark:bg-gray-800" [ngModel]="shotSource()" (ngModelChange)="shotSource.set($event)" aria-label="Screenshot this text came from">@for (shot of shots(); track shot.id; let i = $index) { <option [value]="i + 1">screenshot {{ i + 1 }}</option> }</select></label> }<button type="button" [class]="ui.button" [disabled]="!pasted().trim() || !meta().track.trim()" (click)="readPasted()">Read pasted text</button>@if (pasteNote()) { <span class="text-xs text-gray-500 dark:text-gray-400">{{ pasteNote() }}</span> }</div>
        </section>
        @if (drafts() !== null) {
          <div class="grid gap-4 xl:grid-cols-[minmax(0,1fr)_480px]">
            <div class="space-y-4">
              @if (unassigned()) { <p role="alert" class="text-sm text-red-700 dark:text-red-400">{{ unassigned() }} items are assigned to a stage that is no longer in the stage list. Move them to a listed stage or remove them.</p> }
              @for (group of grouped(); track group.stage) {
                <section [class]="ui.card + ' p-4'" role="region" [attr.aria-label]="group.stage + ' steps'"><div class="flex items-center justify-between gap-2"><h2 [class]="ui.heading">{{ group.stage }} <span class="text-xs font-normal text-gray-500 dark:text-gray-400">{{ group.steps.length }} items · {{ requiredCount(group.steps) }} required</span></h2><button type="button" [class]="ui.button" (click)="add(group.stage)">Add step</button></div>@if (!group.steps.length) { <p class="py-2 text-sm text-gray-500 dark:text-gray-400">Nothing found for this stage. Add steps by hand.</p> }
                  <ul class="divide-y divide-gray-100 dark:divide-gray-800">@for (s of group.steps; track s.key) { <li class="grid gap-2 py-2"><div class="flex flex-wrap items-center gap-2"><input class="min-w-[220px] flex-1" [class]="ui.input" aria-label="Step text" [attr.aria-invalid]="!s.title.trim()" [value]="s.title" (input)="patch(s.key,{title:$any($event.target).value})"/><select [class]="ui.input + ' w-40'" [attr.aria-label]="'Type for ' + (s.title || 'new step')" [value]="s.type" (change)="patch(s.key,{type:$any($event.target).value})">@for (type of types; track type) { <option [value]="type">{{ type }}</option> }</select><select [class]="ui.input + ' w-36'" [attr.aria-label]="'Stage for ' + (s.title || 'new step')" [value]="s.stage" (change)="patch(s.key,{stage:$any($event.target).value})">@for (stage of stages(); track stage) { <option [value]="stage">{{ stage }}</option> }</select><input [class]="ui.input + ' w-32'" placeholder="Who acts" [attr.aria-label]="'Who acts for ' + (s.title || 'new step')" [value]="s.owner" (input)="patch(s.key,{owner:$any($event.target).value})"/><label class="flex items-center gap-1 text-xs text-gray-600 dark:text-gray-400"><input type="checkbox" [checked]="s.required" (change)="patch(s.key,{required:$any($event.target).checked})"/>Required</label>@if (s.page) { <span class="text-xs text-gray-500 dark:text-gray-400">p. {{ s.page }}</span> }@if (s.page && shots().length >= s.page) { <button type="button" [class]="ui.button + ' px-2 py-1 text-xs'" (click)="shotIndex.set(s.page! - 1)">Shot {{ s.page }}</button> }<button type="button" [class]="ui.button + ' px-2 py-1 text-xs'" (click)="toggleDetails(s.key)">{{ openDetails().has(s.key) ? 'Hide details' : s.details ? 'Details' : 'Add details' }}</button><button type="button" class="rounded p-1 text-red-600 hover:bg-red-50 dark:text-red-400" [attr.aria-label]="'Remove ' + (s.title || 'new step')" (click)="remove(s.key)">Remove</button></div>@if (openDetails().has(s.key)) { <textarea rows="4" [class]="ui.input" [attr.aria-label]="'Details for ' + (s.title || 'new step')" [value]="s.details" (input)="patch(s.key,{details:$any($event.target).value})"></textarea> }</li> }</ul>
                </section>
              }
              <section [class]="ui.card + ' space-y-3 p-4'">@if (saving()) { <p role="status" class="text-sm">Saving playbook and {{ num.format(drafts()?.length ?? 0) }} steps…</p> }@if (error()) { <p role="alert" [class]="ui.error">{{ error() }}</p> }<button type="button" [class]="ui.primary" [disabled]="!valid() || saving()" (click)="save()">{{ appending() ? 'Add ' + drafts()?.length + ' steps to the playbook' : (book() ? 'Save new version' : 'Save playbook') + ' (' + (drafts()?.length ?? 0) + ' items)' }}</button>@if (!valid()) { <p class="text-xs text-gray-500 dark:text-gray-400">{{ validationMessage() }}</p> }@if (book() && !appending()) { <p class="text-xs text-gray-500 dark:text-gray-400">Saving replaces this playbook's current steps once the new steps have saved.</p> }</section>
            </div>
            @if (pdfUrl()) { <section [class]="ui.card + ' h-fit p-3 xl:sticky xl:top-4'"><h2 [class]="ui.heading">Source document</h2><iframe class="mt-2 h-[75vh] w-full rounded border border-gray-200 dark:border-gray-700" [src]="pdfUrl()" [title]="fileName() || 'Source PDF'"></iframe></section> } @else if (shots().length) { @let shot = shots()[shotIndex()]; <section [class]="ui.card + ' h-fit space-y-3 p-3 xl:sticky xl:top-4'" role="region" aria-label="Screenshots"><div class="flex items-center justify-between gap-2"><h2 [class]="ui.heading">Screenshot {{ shotIndex() + 1 }} of {{ shots().length }}</h2><span class="truncate text-xs text-gray-500 dark:text-gray-400">{{ shot.name }}</span></div><img [src]="shot.url" [alt]="'Screenshot ' + (shotIndex() + 1)" class="max-h-[70vh] w-full rounded border object-contain"/><ul class="flex flex-wrap gap-2" aria-label="All screenshots">@for (item of shots(); track item.id; let i = $index) { <li class="relative"><button type="button" class="overflow-hidden rounded border" [attr.aria-label]="'Show screenshot ' + (i + 1)" (click)="shotIndex.set(i)"><img [src]="item.url" alt="" class="h-14 w-24 object-cover"/></button><button type="button" class="absolute -right-2 -top-2 rounded-full bg-white px-1 text-xs text-red-600 shadow" [attr.aria-label]="'Remove screenshot ' + (i + 1)" (click)="removeShot(item.id)">&times;</button></li> }</ul></section> }
          </div>
        }
      }
    </main>
  `,
})
export class LcaPlaybookUploadComponent {
  private readonly data = inject(LcaDataService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly ui = LCA_UI;
  protected readonly num = num;
  protected readonly types = STEP_TYPES;
  protected readonly loading = signal(false);
  protected readonly parsing = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal('');
  protected readonly parseError = signal('');
  protected readonly announce = signal('');
  protected readonly pasteNote = signal('');
  protected readonly fileName = signal('');
  protected readonly pasted = signal('');
  protected readonly drafts = signal<DraftStep[] | null>(null);
  protected readonly stageText = signal('');
  protected readonly openDetails = signal(new Set<string>());
  protected readonly book = signal<Playbook | null>(null);
  protected readonly steps = signal<PlaybookStep[]>([]);
  protected readonly trackOptions = signal<string[]>([]);
  protected readonly shots = signal<{id:number;name:string;url:string}[]>([]);
  protected readonly shotIndex = signal(0);
  protected readonly shotSource = signal('1');
  protected readonly shotError = signal('');
  protected readonly meta = signal({title:'',manufacturer:'Cisco',track:'',documentName:'',documentDate:'',status:'Active',notes:''});
  protected readonly pdfUrl = signal<SafeResourceUrl | null>(null);
  protected readonly targetId = signal<number | null>(null);
  protected readonly appending = signal(false);
  protected readonly aiConfigured = signal(false);
  protected readonly aiBusy = signal(false);
  protected readonly aiError = signal('');
  protected readonly docPages = signal<string[] | null>(null);
  private draftsBeforeDocument: DraftStep[] = [];
  private blobUrl: string | null = null;
  private stagesFromDoc = false;
  private sequence = 0;
  protected readonly stages = () => this.stageText().split(',').map(s=>s.trim()).filter(Boolean);
  protected readonly grouped = () => { const m=new Map<string,DraftStep[]>(); for(const s of this.stages())m.set(s,[]); for(const s of this.drafts() ?? []) {if(!m.has(s.stage))m.set(s.stage,[]);m.get(s.stage)!.push(s);} return [...m].map(([stage,steps])=>({stage,steps})); };
  protected readonly unassigned = () => (this.drafts() ?? []).filter(s=>!this.stages().includes(s.stage)).length;
  protected readonly valid = () => !!this.drafts() && !!this.meta().title.trim() && !!this.meta().track.trim() && this.stages().length > 0 && !(this.drafts() ?? []).some(s=>!s.title.trim()) && !this.unassigned() && (!this.appending() || !!this.drafts()?.length);
  protected readonly validationMessage = () => !this.meta().title.trim() ? 'Add a playbook name.' : !this.meta().track.trim() ? 'Add a track.' : (this.drafts() ?? []).some(s=>!s.title.trim()) ? 'Every step needs text.' : this.unassigned() ? 'Move every item to a listed stage.' : 'Add at least one stage.';
  constructor() {
    const params=this.route.snapshot.queryParamMap; const replace=Number(params.get('replace'))||null; const add=Number(params.get('add'))||null; const id=replace ?? add; this.targetId.set(id); this.appending.set(!!add && !replace);
    const track=params.get('track') ?? '';
    if(track) {this.meta.update(m=>({...m,track}));this.stageText.set(defaultStagesFor(track).join(', '));}
    this.load();
    this.data.playbookAiStatus().subscribe({ next: s => this.aiConfigured.set(s.configured), error: () => this.aiConfigured.set(false) });
    this.destroyRef.onDestroy(()=>{if(this.blobUrl)URL.revokeObjectURL(this.blobUrl);for(const shot of this.shots())URL.revokeObjectURL(shot.url);});
  }
  protected load() {
    this.loading.set(true); this.error.set(''); let pending=2;
    const done=()=>{if(--pending===0)this.loading.set(false);};
    this.data.list('playbooks').subscribe({next: rows=>{this.trackOptions.set([...new Set(rows.map(p=>p.track ?? '').filter(Boolean))].sort()); const found=rows.find(p=>p.id===this.targetId()); this.book.set(found ?? null); if(found){this.meta.set({title:found.title,manufacturer:found.manufacturer ?? '',track:found.track ?? '',documentName:found.documentName ?? '',documentDate:found.documentDate ?? '',status:found.status ?? 'Active',notes:found.notes ?? ''});this.stageText.set((found.stageList ?? '').split(/\r?\n/).join(', '));} done();},error:e=>{this.error.set(lcaErrorMessage(e));done();}});
    this.data.list('steps').subscribe({next:rows=>{this.steps.set(rows);done();},error:e=>{this.error.set(lcaErrorMessage(e));done();}});
  }
  protected patchMeta(p: Partial<{title:string;manufacturer:string;track:string;documentName:string;documentDate:string;status:string;notes:string}>) { this.meta.update(m=>({...m,...p})); if(p.track && !this.drafts() && !this.stagesFromDoc) this.stageText.set(defaultStagesFor(p.track).join(', ')); }
  protected chooseFile(event: Event) { const file=(event.target as HTMLInputElement).files?.[0]; if(file) void this.readFile(file); (event.target as HTMLInputElement).value=''; }
  protected addImages(event: Event) {
    const input=event.target as HTMLInputElement;const files=[...(input.files ?? [])];input.value='';if(!files.length)return;
    const allowed=['image/png','image/jpeg','image/webp','image/gif'];const bad=files.filter(f=>!allowed.includes(f.type));const big=files.filter(f=>allowed.includes(f.type)&&f.size>10*1024*1024);const ok=files.filter(f=>allowed.includes(f.type)&&f.size<=10*1024*1024).slice(0,Math.max(0,20-this.shots().length));
    const problems=[bad.length?bad.length+' invalid image file(s)':'',big.length?big.length+' image(s) over 10 MB':'',files.length-bad.length-big.length>ok.length?'only 20 screenshots can be added':''].filter(Boolean);this.shotError.set(problems.length?'Skipped: '+problems.join('; ')+'.':'');
    const added=ok.map(f=>({id:++this.sequence,name:f.name,url:URL.createObjectURL(f)}));if(added.length){this.shots.update(list=>[...list,...added]);this.shotIndex.set(this.shots().length-1);this.shotSource.set(String(this.shots().length));this.drafts.update(cur=>cur ?? []);this.patchMeta({documentName:this.meta().documentName || (this.fileName()?'':'Screenshots')});}
  }
  protected imageInputClick(event: Event) { const inputs=(event.currentTarget as HTMLElement).parentElement?.querySelectorAll('input[type=file]');(inputs?.[1] as HTMLInputElement|undefined)?.click(); }
  protected removeShot(id:number) {const shot=this.shots().find(s=>s.id===id);if(shot)URL.revokeObjectURL(shot.url);this.shots.update(list=>list.filter(s=>s.id!==id));this.shotIndex.set(0);}

  protected fileInputClick(event: Event) { const input=(event.currentTarget as HTMLElement).parentElement?.querySelector('input[type=file]') as HTMLInputElement|null; input?.click(); }
  private async readFile(file: File) { this.parsing.set(true);this.parseError.set(''); try { const parsed=await parsePlaybookFile(file,this.stages().length?this.stages():defaultStagesFor(this.meta().track)); this.fileName.set(file.name); this.docPages.set(parsed.pages); this.aiError.set(''); this.draftsBeforeDocument=this.drafts() ?? []; this.drafts.update(cur=>this.appending() && cur ? mergeDrafts(cur,parsed.steps) : parsed.steps); this.stagesFromDoc=parsed.stagesFromDocument;if(parsed.stagesFromDocument)this.stageText.set((this.appending()?mergeStageNames(this.stages(),parsed.stages):parsed.stages).join(', '));this.patchMeta({documentName:this.appending()?this.meta().documentName:file.name,title:this.meta().title || file.name.replace(/\.[^.]+$/,'')});if(file.name.toLowerCase().endsWith('.pdf')){if(this.blobUrl)URL.revokeObjectURL(this.blobUrl);this.blobUrl=URL.createObjectURL(file);this.pdfUrl.set(this.sanitizer.bypassSecurityTrustResourceUrl(this.blobUrl));}else{if(this.blobUrl)URL.revokeObjectURL(this.blobUrl);this.blobUrl=null;this.pdfUrl.set(null);}this.announce.set(`Found ${parsed.steps.length} items across ${parsed.stages.length} stages. Review them below.`);}catch(e){this.parseError.set(e instanceof Error?e.message:'The document could not be read.');}finally{this.parsing.set(false);} }
  protected async parseWithAi() {
    const pages = this.docPages();
    if (!pages || this.aiBusy()) return;
    this.aiBusy.set(true);
    this.aiError.set('');
    try {
      const result = await firstValue(this.data.parsePlaybookWithAi({ track: this.meta().track, stages: this.stages(), pages }));
      if (pages !== this.docPages()) return;
      const steps = result.steps.map((step) => ({ ...step, key: `ai${++this.sequence}` }));
      this.drafts.set(this.appending() ? mergeDrafts(this.draftsBeforeDocument, steps) : steps);
      this.stageText.set((this.appending() ? mergeStageNames(this.stages(), result.stages) : result.stages).join(', '));
      this.stagesFromDoc = true;
      this.announce.set(`AI found ${steps.length} items across ${result.stages.length} stages. Review them below.`);
    } catch (e) {
      this.aiError.set(lcaErrorMessage(e));
    } finally {
      this.aiBusy.set(false);
    }
  }
  protected readPasted() { const parsed=parsePlaybookText(this.pasted().trim(),this.stages().length?this.stages():defaultStagesFor(this.meta().track),this.shots().length ? (Number(this.shotSource()) || 1) : 1);if(!parsed.steps.length){this.pasteNote.set('No steps were recognised in that text. Add them by hand below, or check the text includes the stage names.');return;}const before=this.drafts()?.length ?? 0;this.drafts.update(cur=>mergeDrafts(cur ?? [],parsed.steps));if(parsed.stagesFromDocument)this.stageText.set(mergeStageNames(this.stages(),parsed.stages).join(', '));this.pasteNote.set(`Added ${(this.drafts()?.length ?? 0)-before} items from the pasted text.`);this.pasted.set(''); }
  protected patch(key:string,p:Partial<DraftStep>) {this.drafts.update(list=>list?.map(s=>s.key===key?{...s,...p}:s) ?? null);}
  protected remove(key:string) {this.drafts.update(list=>list?.filter(s=>s.key!==key) ?? null);}
  protected add(stage:string) {this.drafts.update(list=>[...(list ?? []),{key:`new${++this.sequence}`,stage,type:'Step',title:'',details:'',owner:'',required:true,page:null}]);}
  protected toggleDetails(key:string) {this.openDetails.update(v=>{const n=new Set(v);if(n.has(key))n.delete(key);else n.add(key);return n;});}
  protected requiredCount(items:DraftStep[]) {return items.filter(s=>s.required).length;}
  protected async save() {
    if (!this.valid()) return;
    this.saving.set(true);
    this.error.set('');
    try {
      const meta = this.meta();
      const stages = this.stages();
      const body = { ...meta, title: meta.title.trim(), track: meta.track.trim(), stageList: stages.join('\n') };
      const wasExisting = !!this.book();
      let book = this.book();
      if (book) book = await firstValue(this.data.update('playbooks', book.id, body));
      else book = await firstValue(this.data.create('playbooks', body));
      const counters = new Map<string, number>();
      if (this.appending()) {
        for (const step of this.steps().filter((row) => row.playbookId === book!.id)) counters.set(step.stage ?? '', Math.max(counters.get(step.stage ?? '') ?? 0, step.stepOrder ?? 0));
      }
      const creates = (this.drafts() ?? []).map((step) => {
        const stepOrder = (counters.get(step.stage) ?? 0) + 1;
        counters.set(step.stage, stepOrder);
        return { playbookId: book!.id, title: step.title.trim(), track: meta.track, stage: step.stage, stageOrder: stages.indexOf(step.stage) + 1, stepOrder, type: step.type, details: step.details, owner: step.owner, required: step.required, page: step.page };
      });
      const remove = wasExisting && !this.appending() ? this.steps().filter((step) => step.playbookId === book!.id).map((step) => step.id) : [];
      await firstValue(this.data.bulk('steps', creates, remove));
      await this.router.navigate(['/lca/playbooks', book!.id]);
    } catch (e) {
      this.error.set(lcaErrorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }
}
function mergeDrafts(current:DraftStep[],incoming:DraftStep[]) { const key=(d:DraftStep)=>`${d.stage}|${d.type}|${d.title.replace(/[^A-Za-z0-9]/g,'').toUpperCase()}`;const seen=new Set(current.map(key));return [...current,...incoming.filter(d=>!seen.has(key(d))&&seen.add(key(d)))]; }
function mergeStageNames(current:string[],incoming:string[]) {const out=[...current];for(const s of incoming)if(!out.some(v=>v.toLowerCase()===s.toLowerCase()))out.push(s);return out;}
function firstValue<T>(source: import('rxjs').Observable<T>): Promise<T> { return new Promise((resolve,reject)=>source.subscribe({next:resolve,error:reject})); }



