import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, map, shareReplay, tap, catchError, throwError } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DatasetName, ImportLogEntry, LcaDatasets, LcaRecords, RecordInput, RecordName } from './lca.models';
import type { DraftStep } from './playbooks/playbook-parser';

interface Envelope<T> {
  success: boolean;
  data: T;
}

export function lcaErrorMessage(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    return error.error?.message || (error.status === 0 ? 'The server could not be reached.' : `Request failed (${error.status}).`);
  }
  return error instanceof Error ? error.message : 'Something went wrong.';
}

@Injectable({ providedIn: 'root' })
export class LcaDataService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/lca`;
  private readonly cache = new Map<DatasetName, Observable<unknown[]>>();

  /** Report snapshot rows; cached until that dataset is re-imported. */
  dataset<K extends DatasetName>(name: K): Observable<LcaDatasets[K][]> {
    let cached = this.cache.get(name);
    if (!cached) {
      cached = this.unwrap(this.http.get<Envelope<unknown[]>>(`${this.base}/data/${name}`)).pipe(
        catchError((error) => {
          this.cache.delete(name);
          return throwError(() => error);
        }),
        shareReplay(1),
      );
      this.cache.set(name, cached);
    }
    return cached as Observable<LcaDatasets[K][]>;
  }

  replaceDataset(name: DatasetName, rows: object[], fileName: string): Observable<{ count: number }> {
    return this.unwrap(this.http.put<Envelope<{ count: number }>>(`${this.base}/data/${name}`, { rows, fileName }))
      .pipe(tap(() => this.cache.delete(name)));
  }

  importLog(): Observable<ImportLogEntry[]> {
    return this.unwrap(this.http.get<Envelope<ImportLogEntry[]>>(`${this.base}/imports`));
  }

  importLists(lists: Record<RecordName, object[]>): Observable<Record<RecordName, number>> {
    return this.unwrap(this.http.post<Envelope<Record<RecordName, number>>>(`${this.base}/import-lists`, { lists }));
  }

  playbookAiStatus(): Observable<{ configured: boolean; model: string }> {
    return this.unwrap(this.http.get<Envelope<{ configured: boolean; model: string }>>(`${this.base}/playbooks/ai-status`));
  }

  /** Sends the document's page text to the organization's Azure OpenAI service. */
  parsePlaybookWithAi(body: { track: string; stages: string[]; pages: string[] }): Observable<{ stages: string[]; steps: Omit<DraftStep, 'key'>[] }> {
    return this.unwrap(this.http.post<Envelope<{ stages: string[]; steps: Omit<DraftStep, 'key'>[] }>>(`${this.base}/playbooks/ai-parse`, body));
  }

  list<K extends RecordName>(name: K): Observable<LcaRecords[K][]> {
    return this.unwrap(this.http.get<Envelope<LcaRecords[K][]>>(`${this.base}/records/${name}`));
  }

  create<K extends RecordName>(name: K, row: RecordInput<K>): Observable<LcaRecords[K]> {
    return this.unwrap(this.http.post<Envelope<LcaRecords[K]>>(`${this.base}/records/${name}`, row));
  }

  /** Partial update: only the supplied fields change; send null to clear one. */
  update<K extends RecordName>(name: K, id: number, row: RecordInput<K>): Observable<LcaRecords[K]> {
    return this.unwrap(this.http.put<Envelope<LcaRecords[K]>>(`${this.base}/records/${name}/${id}`, row));
  }

  remove(name: RecordName, id: number): Observable<void> {
    return this.unwrap(this.http.delete<Envelope<void>>(`${this.base}/records/${name}/${id}`));
  }

  /** Creates and deletes many records in one transaction. */
  bulk<K extends RecordName>(name: K, create: RecordInput<K>[], remove: number[] = []): Observable<LcaRecords[K][]> {
    return this.unwrap(this.http.post<Envelope<LcaRecords[K][]>>(`${this.base}/records/${name}/bulk`, { create, remove }));
  }

  private unwrap<T>(source: Observable<Envelope<T>>): Observable<T> {
    return source.pipe(map((response) => response.data));
  }
}
