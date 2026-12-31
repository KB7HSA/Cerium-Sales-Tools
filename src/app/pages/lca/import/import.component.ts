import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { readGrid } from '../activity-report';
import { LcaDataService, lcaErrorMessage } from '../lca-data.service';
import { downloadCsv, num } from '../lca-format';
import { ImportLogEntry, RecordName } from '../lca.models';
import { LCA_UI } from '../ui/lca-ui';
import { REPORT_DATASETS, ReportDataset, Row, SHAREPOINT_LISTS, parseDataset, parseList, resolveLookups } from './import-parsers';

interface Pending {
  fileName: string;
  rows: Row[];
  notes: string[];
}

interface ListFile {
  fileName: string;
  rows: Row[];
}

@Component({
  selector: 'app-lca-import',
  standalone: true,
  imports: [DatePipe, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './import.component.html',
})
export class LcaImportComponent implements OnInit {
  private readonly data = inject(LcaDataService);

  protected readonly ui = LCA_UI;
  protected readonly num = num;
  protected readonly datasets = Object.entries(REPORT_DATASETS).map(([name, spec]) => ({ name: name as ReportDataset, spec }));
  protected readonly lists = Object.entries(SHAREPOINT_LISTS).map(([name, spec]) => ({ name: name as RecordName, label: spec.label }));

  private readonly log = signal<ImportLogEntry[]>([]);
  protected readonly lastImport = computed(() => new Map(this.log().map((e) => [e.dataset as string, e])));
  protected readonly pending = signal<Partial<Record<ReportDataset, Pending>>>({});
  protected readonly listFiles = signal<Partial<Record<RecordName, ListFile>>>({});
  protected readonly allListsChosen = computed(() => this.lists.every((l) => this.listFiles()[l.name]));
  protected readonly confirmReplace = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');

  ngOnInit(): void {
    this.loadLog();
  }

  private loadLog(): void {
    this.data.importLog().subscribe({
      next: (log) => this.log.set(log),
      error: (e) => this.error.set(lcaErrorMessage(e)),
    });
  }

  private takeFile(event: Event): File | undefined {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    this.error.set('');
    this.message.set('');
    return file;
  }

  protected async chooseDataset(name: ReportDataset, event: Event): Promise<void> {
    const file = this.takeFile(event);
    if (!file) return;
    this.pending.update((p) => ({ ...p, [name]: undefined }));
    try {
      const { rows, ignored, blank } = parseDataset(await readGrid(file), REPORT_DATASETS[name]);
      const notes = [
        ...(blank.length ? [`Not in the file, will be empty: ${blank.join(', ')}.`] : []),
        ...(ignored.length ? [`Columns not used: ${ignored.join(', ')}.`] : []),
      ];
      this.pending.update((p) => ({ ...p, [name]: { fileName: file.name, rows, notes } }));
    } catch (e) {
      this.error.set(`${file.name}: ${lcaErrorMessage(e)}`);
    }
  }

  protected cancelDataset(name: ReportDataset): void {
    this.pending.update((p) => ({ ...p, [name]: undefined }));
  }

  protected async saveDataset(name: ReportDataset): Promise<void> {
    const pending = this.pending()[name];
    if (!pending) return;
    await this.run(async () => {
      const { count } = await firstValueFrom(this.data.replaceDataset(name, pending.rows, pending.fileName));
      this.cancelDataset(name);
      this.message.set(`${REPORT_DATASETS[name].label}: ${num.format(count)} rows imported.`);
    });
  }

  protected async exportDataset(name: ReportDataset): Promise<void> {
    await this.run(async () => {
      const rows = (await firstValueFrom(this.data.dataset(name))) as unknown as Row[];
      const columns = REPORT_DATASETS[name].fields.map((f) => f.name);
      downloadCsv(`lca-${name}.csv`, [columns, ...rows.map((r) => columns.map((c) => r[c] as string | number | null))]);
    });
  }

  protected async chooseList(name: RecordName, event: Event): Promise<void> {
    const file = this.takeFile(event);
    if (!file) return;
    this.confirmReplace.set(false);
    this.listFiles.update((f) => ({ ...f, [name]: undefined }));
    try {
      const rows = parseList(await readGrid(file), name);
      this.listFiles.update((f) => ({ ...f, [name]: { fileName: file.name, rows } }));
    } catch (e) {
      this.error.set(`${file.name}: ${lcaErrorMessage(e)}`);
    }
  }

  protected async importLists(): Promise<void> {
    if (!this.allListsChosen() || !this.confirmReplace()) return;
    await this.run(async () => {
      const files = this.listFiles();
      const lists = Object.fromEntries(this.lists.map((l) => [l.name, files[l.name]!.rows])) as Record<RecordName, Row[]>;
      const counts = await firstValueFrom(this.data.importLists(resolveLookups(lists)));
      this.listFiles.set({});
      this.confirmReplace.set(false);
      this.message.set(`Imported ${this.lists.map((l) => `${counts[l.name]} ${l.label}`).join(', ')}.`);
    });
  }

  private async run(work: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    try {
      await work();
      this.loadLog();
    } catch (e) {
      this.error.set(lcaErrorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
