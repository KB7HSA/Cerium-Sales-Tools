import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { MsalService } from '@azure/msal-angular';
import { environment } from '../../../environments/environment';
import { loginRequest } from '../../shared/config/msal.config';
import {
  ConnectionSettingsService,
  ConnectionProfile,
  ConnectionProfileInput,
  ConnectionSettings,
  ConnectionTestResult,
  MicrosoftBackendConfig,
} from '../../shared/services/connection-settings.service';

type Banner = { type: 'success' | 'error' | 'info'; text: string } | null;

interface ProfileForm extends ConnectionProfileInput {
  id: string | null;
}

@Component({
  selector: 'app-connection-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule],
  templateUrl: './connection-settings.component.html',
})
export class ConnectionSettingsComponent implements OnInit {
  settings: ConnectionSettings | null = null;
  isLoading = false;
  banner: Banner = null;

  // Per-profile async state
  testingId: string | null = null;
  activatingId: string | null = null;
  deletingId: string | null = null;
  testResults: Record<string, ConnectionTestResult> = {};

  // Editor
  form: ProfileForm | null = null;
  isSaving = false;
  isTestingForm = false;
  formTestResult: ConnectionTestResult | null = null;
  formError = '';
  showPassword = false;

  // Microsoft 365
  microsoft: MicrosoftBackendConfig | null = null;
  microsoftError = '';
  readonly frontendAzure = environment.azureAd;
  readonly loginScopes = loginRequest.scopes;
  readonly apiUrl = environment.apiUrl;

  constructor(
    private connectionService: ConnectionSettingsService,
    private msalService: MsalService
  ) {}

  ngOnInit(): void {
    this.load();
    this.loadMicrosoft();
  }

  // ---------- loading ----------

  load(): void {
    this.isLoading = true;
    this.connectionService.getSettings().subscribe({
      next: (res) => {
        this.settings = res.data;
        this.isLoading = false;
      },
      error: (err) => {
        this.setBanner('error', this.extractError(err, 'Failed to load connection settings'));
        this.isLoading = false;
      },
    });
  }

  loadMicrosoft(): void {
    this.microsoftError = '';
    this.connectionService.getMicrosoftConfig().subscribe({
      next: (res) => (this.microsoft = res.data),
      error: (err) => (this.microsoftError = this.extractError(err, 'Failed to load Microsoft 365 configuration')),
    });
  }

  get profiles(): ConnectionProfile[] {
    return this.settings?.profiles ?? [];
  }

  get activeProfile(): ConnectionProfile | undefined {
    return this.profiles.find(p => p.isActive);
  }

  get signedInAccount(): string {
    const account = this.msalService.instance.getActiveAccount() ?? this.msalService.instance.getAllAccounts()[0];
    return account?.username ?? '';
  }

  /** Flags mismatches between frontend environment and backend .env. */
  get azureConfigMismatch(): boolean {
    if (!this.microsoft) return false;
    return this.microsoft.tenantId !== this.frontendAzure.tenantId || this.microsoft.clientId !== this.frontendAzure.clientId;
  }

  // ---------- profile actions ----------

  testProfile(profile: ConnectionProfile): void {
    this.testingId = profile.id;
    delete this.testResults[profile.id];
    this.connectionService.testProfile(profile.id).subscribe({
      next: (res) => {
        this.testResults[profile.id] = res.data;
        this.testingId = null;
      },
      error: (err) => {
        // A failed test returns 502 with the result in the body
        this.testResults[profile.id] = err.error?.data ?? { success: false, latencyMs: null, serverVersion: null, error: this.extractError(err, 'Test failed') };
        this.testingId = null;
      },
    });
  }

  activateProfile(profile: ConnectionProfile): void {
    if (profile.isActive) return;
    const confirmed = confirm(
      `Switch the live database connection to "${profile.name}" (${profile.host}/${profile.database})?\n\n` +
      'All API requests will use this connection immediately. The connection is verified before switching.'
    );
    if (!confirmed) return;

    this.activatingId = profile.id;
    this.connectionService.activateProfile(profile.id).subscribe({
      next: (res) => {
        this.activatingId = null;
        this.setBanner('success', res.message);
        this.load();
      },
      error: (err) => {
        this.activatingId = null;
        this.setBanner('error', this.extractError(err, 'Failed to activate connection'));
      },
    });
  }

  deleteProfile(profile: ConnectionProfile): void {
    if (profile.readOnly || profile.isActive) return;
    if (!confirm(`Delete connection profile "${profile.name}"? This cannot be undone.`)) return;

    this.deletingId = profile.id;
    this.connectionService.deleteProfile(profile.id).subscribe({
      next: () => {
        this.deletingId = null;
        this.setBanner('success', `Deleted "${profile.name}"`);
        if (this.form?.id === profile.id) this.cancelEdit();
        this.load();
      },
      error: (err) => {
        this.deletingId = null;
        this.setBanner('error', this.extractError(err, 'Failed to delete connection'));
      },
    });
  }

  // ---------- editor ----------

  newProfile(): void {
    this.form = {
      id: null,
      name: '',
      host: '',
      port: 1433,
      database: '',
      user: '',
      password: '',
      encrypt: true,
      trustServerCertificate: false,
      poolMin: 2,
      poolMax: 10,
    };
    this.resetFormState();
  }

  editProfile(profile: ConnectionProfile): void {
    if (profile.readOnly) return;
    this.form = {
      id: profile.id,
      name: profile.name,
      host: profile.host,
      port: profile.port,
      database: profile.database,
      user: profile.user,
      password: '',
      encrypt: profile.encrypt,
      trustServerCertificate: profile.trustServerCertificate,
      poolMin: profile.poolMin,
      poolMax: profile.poolMax,
    };
    this.resetFormState();
  }

  /** Pre-fill the editor from the .env profile so it can be saved as a named copy. */
  cloneProfile(profile: ConnectionProfile): void {
    this.editProfile({ ...profile, readOnly: false });
    if (this.form) {
      this.form.id = null;
      this.form.name = profile.readOnly ? 'Copy of environment connection' : `Copy of ${profile.name}`;
    }
  }

  cancelEdit(): void {
    this.form = null;
    this.resetFormState();
  }

  get editingProfile(): ConnectionProfile | undefined {
    return this.form?.id ? this.profiles.find(p => p.id === this.form!.id) : undefined;
  }

  get formIsValid(): boolean {
    const f = this.form;
    if (!f) return false;
    const passwordOk = !!f.password || !!this.editingProfile?.hasPassword;
    return !!f.name.trim() && !!f.host.trim() && !!f.database.trim() && !!f.user.trim()
      && f.port >= 1 && f.port <= 65535 && f.poolMin >= 0 && f.poolMax >= Math.max(1, f.poolMin)
      && passwordOk;
  }

  testForm(): void {
    if (!this.form || !this.formIsValid) return;
    this.isTestingForm = true;
    this.formTestResult = null;
    this.connectionService.testInput({ ...this.toInput(this.form), id: this.form.id ?? undefined }).subscribe({
      next: (res) => {
        this.formTestResult = res.data;
        this.isTestingForm = false;
      },
      error: (err) => {
        this.formTestResult = err.error?.data ?? { success: false, latencyMs: null, serverVersion: null, error: this.extractError(err, 'Test failed') };
        this.isTestingForm = false;
      },
    });
  }

  saveForm(): void {
    if (!this.form || !this.formIsValid) return;
    this.isSaving = true;
    this.formError = '';

    const input = this.toInput(this.form);
    const request$ = this.form.id
      ? this.connectionService.updateProfile(this.form.id, input)
      : this.connectionService.createProfile(input);

    request$.subscribe({
      next: (res) => {
        this.isSaving = false;
        this.setBanner('success', res.message);
        this.cancelEdit();
        this.load();
      },
      error: (err) => {
        this.isSaving = false;
        this.formError = this.extractError(err, 'Failed to save connection profile');
      },
    });
  }

  private toInput(form: ProfileForm): ConnectionProfileInput {
    const { id, ...rest } = form;
    return {
      ...rest,
      port: Number(rest.port),
      poolMin: Number(rest.poolMin),
      poolMax: Number(rest.poolMax),
      password: rest.password || undefined,
    };
  }

  private resetFormState(): void {
    this.formTestResult = null;
    this.formError = '';
    this.showPassword = false;
  }

  // ---------- helpers ----------

  dismissBanner(): void {
    this.banner = null;
  }

  private setBanner(type: NonNullable<Banner>['type'], text: string): void {
    this.banner = { type, text };
  }

  private extractError(err: any, fallback: string): string {
    const body = err?.error;
    if (body?.errors?.length) {
      return body.errors.map((e: { field: string; message: string }) => `${e.field}: ${e.message}`).join('; ');
    }
    return body?.error || body?.message || err?.message || fallback;
  }
}
