import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import sql from 'mssql';
import {
  SqlConnectionInput,
  buildSqlConfig,
  readEnvConnectionInput,
  setActiveSqlConfig,
  getActiveSqlConfig,
  getConnectionPool,
} from '../config/database';

/**
 * Named SQL Server connection profiles managed from Admin → Connection Settings.
 *
 * Profiles are persisted to a JSON file (not the database, so they remain
 * available when the active database is unreachable). Passwords are encrypted
 * at rest with AES-256-GCM. The key comes from CONNECTION_SETTINGS_KEY or, if
 * unset, from an auto-generated key file next to the store.
 *
 * The special `env` profile mirrors the DB_* environment variables and is
 * always present and read-only.
 */

export const ENV_PROFILE_ID = 'env';

export interface ConnectionProfile extends SqlConnectionInput {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

/** Profile as returned to clients — never includes the password. */
export interface PublicConnectionProfile extends Omit<ConnectionProfile, 'password'> {
  hasPassword: boolean;
  readOnly: boolean;
  isActive: boolean;
}

export interface ConnectionProfileInput {
  name: string;
  host: string;
  port: number;
  database: string;
  user: string;
  /** Omit or leave empty on update to keep the stored password. */
  password?: string;
  encrypt: boolean;
  trustServerCertificate: boolean;
  poolMin: number;
  poolMax: number;
}

export interface ConnectionTestResult {
  success: boolean;
  latencyMs: number | null;
  serverVersion: string | null;
  error: string | null;
}

interface StoreFile {
  version: 1;
  activeProfileId: string;
  profiles: Array<Omit<ConnectionProfile, 'password'> & { passwordEnc: string }>;
}

const DATA_DIR = process.env.CONNECTION_SETTINGS_DIR
  || path.resolve(__dirname, '..', '..', 'data');
const STORE_FILE = path.join(DATA_DIR, 'connections.json');
const KEY_FILE = path.join(DATA_DIR, '.connections.key');

// ---------- encryption helpers ----------

let cachedKey: Buffer | null = null;

function getKey(): Buffer {
  if (cachedKey) return cachedKey;

  const fromEnv = process.env.CONNECTION_SETTINGS_KEY;
  if (fromEnv) {
    cachedKey = crypto.scryptSync(fromEnv, 'cerium-connection-settings', 32);
    return cachedKey;
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(KEY_FILE)) {
    cachedKey = Buffer.from(fs.readFileSync(KEY_FILE, 'utf8').trim(), 'hex');
  } else {
    cachedKey = crypto.randomBytes(32);
    fs.writeFileSync(KEY_FILE, cachedKey.toString('hex'), { mode: 0o600 });
  }
  return cachedKey;
}

function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString('base64'), tag.toString('base64'), enc.toString('base64')].join('.');
}

function decrypt(payload: string): string {
  if (!payload) return '';
  const [ivB64, tagB64, dataB64] = payload.split('.');
  const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}

// ---------- store I/O ----------

function emptyStore(): StoreFile {
  return { version: 1, activeProfileId: ENV_PROFILE_ID, profiles: [] };
}

function readStore(): StoreFile {
  try {
    if (!fs.existsSync(STORE_FILE)) return emptyStore();
    const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as StoreFile;
    if (!parsed || parsed.version !== 1 || !Array.isArray(parsed.profiles)) return emptyStore();
    return parsed;
  } catch (err) {
    console.error('❌ Failed to read connection settings store, using defaults:', err);
    return emptyStore();
  }
}

function writeStore(store: StoreFile): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${STORE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, STORE_FILE);
}

function envProfile(): ConnectionProfile {
  const now = new Date(0).toISOString();
  return { id: ENV_PROFILE_ID, name: 'Environment (.env)', ...readEnvConnectionInput(), createdAt: now, updatedAt: now };
}

function toProfile(stored: StoreFile['profiles'][number]): ConnectionProfile {
  const { passwordEnc, ...rest } = stored;
  return { ...rest, password: decrypt(passwordEnc) };
}

function toPublic(profile: ConnectionProfile, activeId: string): PublicConnectionProfile {
  const { password, ...rest } = profile;
  return {
    ...rest,
    hasPassword: password.length > 0,
    readOnly: profile.id === ENV_PROFILE_ID,
    isActive: profile.id === activeId,
  };
}

function normalizeInput(input: ConnectionProfileInput, existingPassword = ''): SqlConnectionInput & { name: string } {
  const poolMin = Math.max(0, Math.floor(input.poolMin));
  const poolMax = Math.max(poolMin, Math.floor(input.poolMax));
  return {
    name: input.name.trim(),
    host: input.host.trim(),
    port: Math.floor(input.port),
    database: input.database.trim(),
    user: input.user.trim(),
    password: input.password && input.password.length > 0 ? input.password : existingPassword,
    encrypt: input.encrypt,
    trustServerCertificate: input.trustServerCertificate,
    poolMin,
    poolMax,
  };
}

// ---------- service ----------

export class ConnectionSettingsService {
  static getActiveProfileId(): string {
    return readStore().activeProfileId || ENV_PROFILE_ID;
  }

  static listProfiles(): PublicConnectionProfile[] {
    const store = readStore();
    const saved = store.profiles.map(toProfile);
    return [envProfile(), ...saved].map(p => toPublic(p, store.activeProfileId));
  }

  static getProfile(id: string): ConnectionProfile | null {
    if (id === ENV_PROFILE_ID) return envProfile();
    const stored = readStore().profiles.find(p => p.id === id);
    return stored ? toProfile(stored) : null;
  }

  static createProfile(input: ConnectionProfileInput): PublicConnectionProfile {
    const store = readStore();
    const now = new Date().toISOString();
    const normalized = normalizeInput(input);
    const { password, ...rest } = normalized;
    const profile: StoreFile['profiles'][number] = {
      id: crypto.randomUUID(),
      ...rest,
      passwordEnc: encrypt(password),
      createdAt: now,
      updatedAt: now,
    };
    store.profiles.push(profile);
    writeStore(store);
    return toPublic(toProfile(profile), store.activeProfileId);
  }

  static async updateProfile(id: string, input: ConnectionProfileInput): Promise<PublicConnectionProfile | null> {
    if (id === ENV_PROFILE_ID) {
      throw new Error('The environment profile is read-only. Edit backend/.env instead.');
    }
    const store = readStore();
    const idx = store.profiles.findIndex(p => p.id === id);
    if (idx === -1) return null;

    const existing = toProfile(store.profiles[idx]);
    const normalized = normalizeInput(input, existing.password);
    const { password, ...rest } = normalized;
    store.profiles[idx] = {
      ...store.profiles[idx],
      ...rest,
      passwordEnc: encrypt(password),
      updatedAt: new Date().toISOString(),
    };
    writeStore(store);

    // Keep the live pool in sync if the active profile was edited.
    if (store.activeProfileId === id) {
      await setActiveSqlConfig(buildSqlConfig(normalized));
    }
    return toPublic(toProfile(store.profiles[idx]), store.activeProfileId);
  }

  static deleteProfile(id: string): boolean {
    if (id === ENV_PROFILE_ID) {
      throw new Error('The environment profile cannot be deleted.');
    }
    const store = readStore();
    if (store.activeProfileId === id) {
      throw new Error('Cannot delete the active connection. Activate another profile first.');
    }
    const before = store.profiles.length;
    store.profiles = store.profiles.filter(p => p.id !== id);
    if (store.profiles.length === before) return false;
    writeStore(store);
    return true;
  }

  /**
   * Open a short-lived connection with the given parameters and report latency.
   */
  static async testConnection(input: SqlConnectionInput): Promise<ConnectionTestResult> {
    const config = buildSqlConfig(input);
    config.options = { ...config.options, connectionTimeout: 15000, requestTimeout: 15000 };
    config.pool = { min: 0, max: 1, idleTimeoutMillis: 1000 };

    const testPool = new sql.ConnectionPool(config);
    const start = Date.now();
    try {
      await testPool.connect();
      const result = await testPool.request().query<{ v: string }>('SELECT @@VERSION AS v');
      const version = result.recordset[0]?.v ?? null;
      return {
        success: true,
        latencyMs: Date.now() - start,
        serverVersion: version ? version.split('\n')[0].trim() : null,
        error: null,
      };
    } catch (err: any) {
      return { success: false, latencyMs: null, serverVersion: null, error: err?.message || String(err) };
    } finally {
      try { await testPool.close(); } catch { /* ignore */ }
    }
  }

  /**
   * Resolve test parameters: an unsaved form payload, optionally reusing the
   * stored password of an existing profile when none was typed.
   */
  static resolveTestInput(input: ConnectionProfileInput & { id?: string }): SqlConnectionInput {
    const existing = input.id ? ConnectionSettingsService.getProfile(input.id) : null;
    return normalizeInput(input, existing?.password ?? '');
  }

  /**
   * Switch the live connection pool to the given profile. The connection is
   * verified first so a bad profile never replaces a working one.
   */
  static async activateProfile(id: string): Promise<{ profile: PublicConnectionProfile; test: ConnectionTestResult }> {
    const profile = ConnectionSettingsService.getProfile(id);
    if (!profile) {
      throw new Error('Connection profile not found');
    }

    const test = await ConnectionSettingsService.testConnection(profile);
    if (!test.success) {
      throw new Error(`Connection test failed: ${test.error}`);
    }

    await setActiveSqlConfig(buildSqlConfig(profile));
    await getConnectionPool();

    const store = readStore();
    store.activeProfileId = id;
    writeStore(store);
    console.log(`✅ Active database connection switched to profile "${profile.name}" (${profile.host}/${profile.database})`);

    return { profile: toPublic(profile, id), test };
  }

  /**
   * Called once at server startup: if an admin previously activated a saved
   * profile, use it instead of the environment variables.
   */
  static applyPersistedActiveProfile(): void {
    const activeId = ConnectionSettingsService.getActiveProfileId();
    if (activeId === ENV_PROFILE_ID) return;

    const profile = ConnectionSettingsService.getProfile(activeId);
    if (!profile) {
      console.warn(`⚠️  Persisted active connection profile "${activeId}" not found — falling back to .env`);
      const store = readStore();
      store.activeProfileId = ENV_PROFILE_ID;
      writeStore(store);
      return;
    }

    void setActiveSqlConfig(buildSqlConfig(profile));
    console.log(`ℹ️  Using saved database connection profile "${profile.name}" (${profile.host}/${profile.database})`);
  }

  /** Summary of what the backend is connected to right now. */
  static getLiveConnectionSummary(): { server: string; database: string; port: number; encrypt: boolean } {
    const cfg = getActiveSqlConfig();
    return {
      server: cfg.server,
      database: cfg.database ?? '',
      port: cfg.port ?? 1433,
      encrypt: cfg.options?.encrypt !== false,
    };
  }
}
