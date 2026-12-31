import { strict as assert } from 'assert';
import { verifySecretAccess } from '../src/scripts/key-vault-test';

async function run(): Promise<void> {
  let requestedName = '';
  const result = await verifySecretAccess({
    async getSecret(name: string) {
      requestedName = name;
      return { value: 'test-value' };
    },
  }, 'connection-test');
  assert.equal(requestedName, 'connection-test');
  assert.equal(result, undefined);

  await assert.rejects(
    verifySecretAccess({ async getSecret() { return {}; } }, 'connection-test'),
    /has no value/
  );
  await assert.rejects(
    verifySecretAccess({ async getSecret() { throw new Error('access denied'); } }, 'connection-test'),
    /access denied/
  );
  let called = false;
  await assert.rejects(
    verifySecretAccess({
      async getSecret() {
        called = true;
        return { value: 'test-value' };
      },
    }, '../invalid'),
    /secret name/
  );
  assert.equal(called, false);
  console.log('Key Vault test checks passed.');
}

run().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
