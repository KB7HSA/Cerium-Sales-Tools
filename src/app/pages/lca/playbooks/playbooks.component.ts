import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { LcaDataService, lcaErrorMessage } from '../lca-data.service';
import { Playbook, PlaybookStep } from '../lca.models';
import { playbookForTrack, stagesOf } from '../lca-shared';
import { fmtDate, num } from '../lca-format';
import { LCA_UI } from '../ui/lca-ui';
import { LcaBadgeComponent } from '../ui/lca-kpi.component';

@Component({
  selector: 'app-lca-playbooks',
  standalone: true,
  imports: [RouterLink, LcaBadgeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mx-auto w-full max-w-[1500px] space-y-4 px-6 py-5">
      <header class="flex flex-wrap items-end justify-between gap-3"><div><h1 [class]="ui.title">Playbooks</h1><p [class]="ui.muted">The documents that define how an opportunity moves from stage to stage, broken into steps per track.</p></div><a routerLink="/lca/playbooks/new" [class]="ui.primary">Upload playbook</a></header>
      @if (loading()) { <section [class]="ui.card + ' p-6 text-sm text-gray-500 dark:text-gray-400'" role="status">Loading playbooks…</section> }
      @else if (error()) { <section [class]="ui.error" role="alert"><p>{{ error() }}</p><button type="button" class="mt-3 underline" (click)="load()">Retry</button></section> }
      @else if (!sorted().length) { <section [class]="ui.card + ' p-8 text-center'"><h2 [class]="ui.heading">No playbooks yet</h2><p class="mt-1 text-sm text-gray-500 dark:text-gray-400">Upload a track's playbook (for example, the Cisco IQ Rapid Adoption Playbook). Its steps will be linked from every activity on that track.</p><a class="mt-3 inline-block text-sm font-medium text-brand-500 hover:underline" routerLink="/lca/playbooks/new">Upload playbook</a></section> }
      @else {
        <section [class]="ui.card + ' overflow-auto p-4'"><table [class]="ui.table"><caption class="sr-only">Playbooks</caption><thead><tr><th scope="col" [class]="ui.th">Playbook</th><th scope="col" [class]="ui.th">Manufacturer</th><th scope="col" [class]="ui.th">Track</th><th scope="col" [class]="ui.th">Stages</th><th scope="col" [class]="ui.th">Steps</th><th scope="col" [class]="ui.th">Document</th><th scope="col" [class]="ui.th">Status</th></tr></thead><tbody>
          @for (book of sorted(); track book.id) { @let count = countFor(book.id); @let active = playbookForTrack(books(), book.track || '')?.id === book.id;
            <tr><th scope="row" [class]="ui.td + ' font-medium'"><a [routerLink]="'/lca/playbooks/' + book.id" [class]="ui.link">{{ book.title }}</a></th><td [class]="ui.td">{{ book.manufacturer }}</td><td [class]="ui.td">{{ book.track }}</td><td [class]="ui.td + ' text-xs'">{{ stagesOf(book).join(' → ') }}</td><td [class]="ui.td">{{ num.format(count.total) }} ({{ num.format(count.required) }} required)</td><td [class]="ui.td + ' text-xs'">{{ book.documentName }}@if (book.documentDate) { <span class="block text-gray-500 dark:text-gray-400">{{ fmtDate(book.documentDate) }}</span> }</td><td [class]="ui.td"><app-lca-badge [tone]="book.status === 'Archived' ? 'gray' : active ? 'green' : 'blue'">{{ book.status === 'Archived' ? 'Archived' : active ? 'In use' : 'Active' }}</app-lca-badge></td></tr>
          }
        </tbody></table><p class="mt-3 text-xs text-gray-500 dark:text-gray-400">When a track has more than one active playbook, activities use the one with the latest document date (“In use”).</p></section>
      }
    </main>
  `,
})
export class LcaPlaybooksComponent {
  private readonly data = inject(LcaDataService);
  protected readonly ui = LCA_UI;
  protected readonly num = num;
  protected readonly fmtDate = fmtDate;
  protected readonly stagesOf = stagesOf;
  protected readonly playbookForTrack = playbookForTrack;
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly books = signal<Playbook[]>([]);
  protected readonly steps = signal<PlaybookStep[]>([]);
  protected readonly sorted = computed(() => [...this.books()].sort((a,b) => (a.manufacturer ?? '').localeCompare(b.manufacturer ?? '') || (a.track ?? '').localeCompare(b.track ?? '')));
  protected countFor(id: number) { const list = this.steps().filter((s) => s.playbookId === id); return {total: list.length, required: list.filter((s) => s.required).length}; }
  constructor() { this.load(); }
  protected load() {
    this.loading.set(true); this.error.set(''); let pending = 2;
    const done = () => { if (--pending === 0) this.loading.set(false); };
    this.data.list('playbooks').subscribe({next: rows => {this.books.set(rows); done();}, error: e => {this.error.set(lcaErrorMessage(e)); done();}});
    this.data.list('steps').subscribe({next: rows => {this.steps.set(rows); done();}, error: e => {this.error.set(lcaErrorMessage(e)); done();}});
  }
}
