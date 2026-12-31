import fs from 'fs';
import os from 'os';
import path from 'path';

/**
 * Unit tests for the Connection Settings service (profile store, masking, guards).
 * Run with: cd backend && npx ts-node tests/connection-settings.service.test.ts
 *
 * Uses an isolated temp data dir so the real backend/data store is untouched.
 */

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cerium-conn-test-'));
process.env.CONNECTION_SETTINGS_DIR = tmpDir;
process.env.CONNECTION_SETTINGS_KEY = 'unit-test-key';
process.env.DB_HOST = 'env-host.example';
process.env.DB_NAME = 'EnvDb';
process.env.DB_USER = 'envuser';
process.env.DB_PASSWORD = 'envpass';

// Import after env is prepared so the module picks up the temp dir.
import { ConnectionSettingsService, ENV_PROFILE_ID } from '../src/services/connection-settings.service';

const GREEN = '\x1b[32m';
const RED = '\x1b[31m';
const RESET = '\x1b[0m';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`${GREEN}✓${RESET} ${name}`);
    passed++;
  } catch (error: any) {
    console.log(`${RED}✗${RESET} ${name}`);
    console.log(`  ${RED}Error: ${error.message}${RESET}`);
    failed++;
  }
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (actual !== expected) {
    throw new Error(message || `Expected ${JSON.stringify(expected)} but got ${JSON.stringify(actual)}`);
  }
}

function assertTrue(value: unknown, message: string): void {
  if (!value) throw new Error(message);
}

async function assertThrows(fn: () => unknown | Promise<unknown>, contains: string): Promise<void> {
  try {
    await fn();
  } catch (err: any) {
    if (!String(err.message).includes(contains)) {
      throw new Error(`Expected error containing "${contains}" but got "${err.message}"`);
    }
    return;
  }
  throw new Error(`Expected an error containing "${contains}" but none was thrown`);
}

const baseInput = {
  name: 'Local Dev',
  host: '127.0.0.1',
  port: 1,
  database: 'CeriumSalesTools',
  user: 'sa',
  password: 'S3cret!',
  encrypt: false,
  trustServerCertificate: true,
  poolMin: 1,
  poolMax: 5,
};

async function run(): Promise<void> {
  console.log('\nConnection Settings Service Tests\n');

  await test('env profile is always listed first, read-only and active by default', () => {
    const profiles = ConnectionSettingsService.listProfiles();
    assertEqual(profiles[0].id, ENV_PROFILE_ID);
    assertEqual(profiles[0].readOnly, true);
    assertEqual(profiles[0].isActive, true);
    assertEqual(profiles[0].host, 'env-host.example');
    assertEqual(profiles[0].hasPassword, true);
    assertTrue(!('password' in profiles[0]), 'public profile must not expose password');
  });

  let createdId = '';
  await test('createProfile persists and masks the password', () => {
    const created = ConnectionSettingsService.createProfile(baseInput);
    createdId = created.id;
    assertEqual(created.name, 'Local Dev');
    assertEqual(created.hasPassword, true);
    assertEqual(created.isActive, false);
    assertTrue(!('password' in created), 'public profile must not expose password');

    const raw = fs.readFileSync(path.join(tmpDir, 'connections.json'), 'utf8');
    assertTrue(!raw.includes('S3cret!'), 'password must be encrypted at rest');
    assertTrue(raw.includes('"passwordEnc"'), 'store should contain encrypted password field');
  });

  await test('getProfile decrypts the stored password', () => {
    const profile = ConnectionSettingsService.getProfile(createdId);
    assertEqual(profile?.password, 'S3cret!');
  });

  await test('updateProfile with blank password keeps the existing one', async () => {
    const updated = await ConnectionSettingsService.updateProfile(createdId, { ...baseInput, name: 'Renamed', password: '' });
    assertEqual(updated?.name, 'Renamed');
    assertEqual(ConnectionSettingsService.getProfile(createdId)?.password, 'S3cret!');
  });

  await test('updateProfile clamps poolMax to at least poolMin', async () => {
    const updated = await ConnectionSettingsService.updateProfile(createdId, { ...baseInput, poolMin: 8, poolMax: 2 });
    assertEqual(updated?.poolMin, 8);
    assertEqual(updated?.poolMax, 8);
  });

  await test('env profile cannot be updated or deleted', async () => {
    await assertThrows(() => ConnectionSettingsService.updateProfile(ENV_PROFILE_ID, baseInput), 'read-only');
    await assertThrows(() => ConnectionSettingsService.deleteProfile(ENV_PROFILE_ID), 'cannot be deleted');
  });

  await test('testConnection reports failure for an unreachable server without throwing', async () => {
    const result = await ConnectionSettingsService.testConnection({ ...baseInput });
    assertEqual(result.success, false);
    assertTrue(!!result.error, 'error message expected');
    assertEqual(result.latencyMs, null);
  });

  await test('activateProfile refuses a profile that fails its connection test', async () => {
    await assertThrows(() => ConnectionSettingsService.activateProfile(createdId), 'Connection test failed');
    assertEqual(ConnectionSettingsService.getActiveProfileId(), ENV_PROFILE_ID, 'active profile must be unchanged');
  });

  await test('activateProfile rejects unknown ids', async () => {
    await assertThrows(() => ConnectionSettingsService.activateProfile('does-not-exist'), 'not found');
  });

  await test('resolveTestInput reuses the saved password when none is supplied', () => {
    const input = ConnectionSettingsService.resolveTestInput({ ...baseInput, id: createdId, password: '' });
    assertEqual(input.password, 'S3cret!');
  });

  await test('deleteProfile removes a non-active profile', () => {
    assertEqual(ConnectionSettingsService.deleteProfile(createdId), true);
    assertEqual(ConnectionSettingsService.deleteProfile(createdId), false, 'second delete should report not found');
    assertEqual(ConnectionSettingsService.listProfiles().length, 1);
  });

  await test('applyPersistedActiveProfile falls back to env when the saved profile is gone', () => {
    const storePath = path.join(tmpDir, 'connections.json');
    const store = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    store.activeProfileId = 'ghost';
    fs.writeFileSync(storePath, JSON.stringify(store));

    ConnectionSettingsService.applyPersistedActiveProfile();
    assertEqual(ConnectionSettingsService.getActiveProfileId(), ENV_PROFILE_ID);
  });

  fs.rmSync(tmpDir, { recursive: true, force: true });

  console.log(`\n${passed} passed, ${failed} failed\n`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
