import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface ConnectionProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  database: string;
  user: string;
  encrypt: boolean;
  trustServerCertificate: boolean;
  poolMin: number;
  poolMax: number;
  hasPassword: boolean;
  readOnly: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionProfileInput {
  name: string;
  host: string;
  port: number;
  database: string;
  user: string;
  /** Leave empty on update to keep the stored password. */
  password?: string;
  encrypt: boolean;
  trustServerCertificate: boolean;
  poolMin: number;
  poolMax: number;
}

export interface LiveConnection {
  server: string;
  database: string;
  port: number;
  encrypt: boolean;
  status: 'connected' | 'disconnected';
  latencyMs: number | null;
  error: string | null;
}

export interface ConnectionSettings {
  activeProfileId: string;
  live: LiveConnection;
  profiles: ConnectionProfile[];
}

export interface ConnectionTestResult {
  success: boolean;
  latencyMs: number | null;
  serverVersion: string | null;
  error: string | null;
}

export interface MicrosoftBackendConfig {
  tenantId: string;
  clientId: string;
  authority: string;
  issuer: string;
  jwksUri: string;
  corsOrigin: string;
  source: string;
}

export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message: string;
  statusCode: number;
}

@Injectable({ providedIn: 'root' })
export class ConnectionSettingsService {
  private apiUrl = environment.apiUrl || 'http://localhost:3000/api';

  constructor(private http: HttpClient) {}

  getSettings(): Observable<ApiResponse<ConnectionSettings>> {
    return this.http.get<ApiResponse<ConnectionSettings>>(`${this.apiUrl}/settings/connections`);
  }

  createProfile(input: ConnectionProfileInput): Observable<ApiResponse<ConnectionProfile>> {
    return this.http.post<ApiResponse<ConnectionProfile>>(`${this.apiUrl}/settings/connections`, input);
  }

  updateProfile(id: string, input: ConnectionProfileInput): Observable<ApiResponse<ConnectionProfile>> {
    return this.http.put<ApiResponse<ConnectionProfile>>(`${this.apiUrl}/settings/connections/${id}`, input);
  }

  deleteProfile(id: string): Observable<ApiResponse<{ id: string }>> {
    return this.http.delete<ApiResponse<{ id: string }>>(`${this.apiUrl}/settings/connections/${id}`);
  }

  /** Test an unsaved form; pass `id` so the backend can reuse the saved password. */
  testInput(input: ConnectionProfileInput & { id?: string }): Observable<ApiResponse<ConnectionTestResult>> {
    return this.http.post<ApiResponse<ConnectionTestResult>>(`${this.apiUrl}/settings/connections/test`, input);
  }

  testProfile(id: string): Observable<ApiResponse<ConnectionTestResult>> {
    return this.http.post<ApiResponse<ConnectionTestResult>>(`${this.apiUrl}/settings/connections/${id}/test`, {});
  }

  activateProfile(id: string): Observable<ApiResponse<{ profile: ConnectionProfile; test: ConnectionTestResult }>> {
    return this.http.post<ApiResponse<{ profile: ConnectionProfile; test: ConnectionTestResult }>>(
      `${this.apiUrl}/settings/connections/${id}/activate`,
      {}
    );
  }

  getMicrosoftConfig(): Observable<ApiResponse<MicrosoftBackendConfig>> {
    return this.http.get<ApiResponse<MicrosoftBackendConfig>>(`${this.apiUrl}/settings/microsoft`);
  }
}
