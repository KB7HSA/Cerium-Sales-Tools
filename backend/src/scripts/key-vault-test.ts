import { AzureCliCredential, ManagedIdentityCredential } from '@azure/identity';
import { SecretClient } from '@azure/keyvault-secrets';

const vaultUrl = 'https://sales-kv.vault.azure.net/';

export async function verifySecretAccess(
  client: { getSecret(name: string): Promise<{ value?: string }> },
  secretName: string
): Promise<void> {
  if (!/^[a-zA-Z0-9-]{1,127}$/.test(secretName)) {
    throw new Error('Provide a Key Vault secret name containing 1-127 letters, digits, or hyphens.');
  }

  const secret = await client.getSecret(secretName);
  if (!secret.value) {
    throw new Error('The test secret has no value.');
  }
}

async function main(): Promise<void> {
  const secretName = process.argv[2] || '';
  if (process.argv.length !== 3 || !/^[a-zA-Z0-9-]{1,127}$/.test(secretName)) {
    throw new Error('Usage: npm run keyvault:test -- <test-secret-name>');
  }

  const authMethod = process.env.KEY_VAULT_TEST_AUTH || 'managed-identity';
  if (authMethod !== 'managed-identity' && authMethod !== 'azure-cli') {
    throw new Error('KEY_VAULT_TEST_AUTH must be managed-identity or azure-cli.');
  }

  const credential = authMethod === 'azure-cli'
    ? new AzureCliCredential()
    : new ManagedIdentityCredential({ clientId: process.env.AZURE_CLIENT_ID });
  await verifySecretAccess(new SecretClient(vaultUrl, credential), secretName);
  console.log('Key Vault test passed: the secret was read without displaying its value.');
}

if (require.main === module) {
  main().catch((error: unknown) => {
    console.error('Key Vault test failed:', error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
