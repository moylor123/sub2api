import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { originHost, primaryHost } from './origin.mjs';

// Dedicated origin credential, independent of the new application's signing key.
// Only the derived value is supplied to Wrangler. No legacy database access is needed.
function originSecret() {
  const source = process.env.SUB2API_RUNTIME_SECRETS;
  if (!source) throw new Error('Missing encrypted SUB2API_RUNTIME_SECRETS build variable');
  let key;
  try { key = JSON.parse(source).JWT_SECRET; }
  catch { throw new Error('Invalid build secret format'); }
  if (typeof key !== 'string' || !/^[a-f0-9]{64}$/i.test(key)) throw new Error('Invalid build key');
  return createHmac('sha256', key).update('contacts/origin/v1/' + originHost).digest('hex');
}

const proof = originSecret();
if (process.argv.includes('--check-only')) {
  console.log('Build secret validated.');
} else {
  const headers = {
    'X-Contacts-Origin': proof, 'X-Contacts-Host': primaryHost, 'X-Contacts-Client': '127.0.0.1',
  };
  const endpoint = 'https://' + originHost;
  const check = await fetch(endpoint + '/health', {
    headers, redirect: 'manual', signal: AbortSignal.timeout(20000),
  });
  if (check.status !== 200 || (await check.json().catch(() => null))?.status !== 'ok') {
    throw new Error('Origin preflight failed (HTTP ' + check.status + '). Deployment cancelled.');
  }
  const setup = await fetch(endpoint + '/setup/status', {
    headers, redirect: 'manual', signal: AbortSignal.timeout(20000),
  });
  if (setup.status !== 200 || (await setup.json().catch(() => null))?.data?.needs_setup !== false) {
    throw new Error('Origin setup check failed. Deployment cancelled.');
  }
  console.log('Origin preflight passed.');
  const directory = mkdtempSync(join(tmpdir(), 'sub2api-deploy-'));
  const path = join(directory, 'origin.json');
  try {
    writeFileSync(path, JSON.stringify({ ORIGIN_AUTH: proof }), { mode: 0o600 });
    const childEnv = { ...process.env };
    delete childEnv.SUB2API_RUNTIME_SECRETS;
    const result = spawnSync('npx', [
      '--yes', 'wrangler@4.163.0', 'deploy', '--config', 'wrangler.containers.jsonc',
      '--secrets-file', path, '--containers-rollout=none',
    ], { stdio: 'inherit', env: childEnv, shell: false });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
