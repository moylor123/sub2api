import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { originHost, primaryHost } from './origin.mjs';

const deployUrl = new URL('./deploy.mjs', import.meta.url).href;

function simulate(healthy, needsSetup, exitCode = 0) {
  const allowed = healthy && !needsSetup;
  return spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import childProcess from 'node:child_process';
    import {syncBuiltinESMExports} from 'node:module';
    import {readFileSync,existsSync} from 'node:fs';
    import {createHmac} from 'node:crypto';
    const proof = createHmac('sha256', 'a'.repeat(64)).update('contacts/origin/v1/${originHost}').digest('hex');
    let called = false;
    let secretsPath;
    const paths = [];
    globalThis.fetch = async (url, options) => {
      const u = new URL(url);
      paths.push(u.pathname);
      assert.equal(u.origin, 'https://${originHost}');
      assert.equal(options.headers['X-Contacts-Host'], '${primaryHost}');
      assert.equal(options.headers['X-Contacts-Origin'], proof);
      assert.equal(options.redirect,'manual');
      return {status:${healthy ? 200 : 404}, json:async()=>({status:'ok',data:{needs_setup:${needsSetup}}})};
    };
    childProcess.spawnSync = (command,args,options) => {
      called = true;
      assert.equal(command, 'npx');
      assert.deepEqual(paths,['/health','/setup/status']);
      assert.ok(args.includes('--containers-rollout=none'));
      assert.equal(options.env.SUB2API_RUNTIME_SECRETS, undefined);
      assert.ok(!args.join(' ').includes(proof));
      secretsPath = args[args.indexOf('--secrets-file')+1];
      assert.deepEqual(JSON.parse(readFileSync(secretsPath,'utf8')), {ORIGIN_AUTH:proof});
      return {status:${exitCode}};
    };
    syncBuiltinESMExports();
    try {
      await import(${JSON.stringify(deployUrl)});
      assert.equal(${allowed}, true);
      assert.equal(called, true);
      assert.equal(existsSync(secretsPath), false);
    } catch(error) {
      if (${allowed}) throw error;
      assert.match(error.message, /Deployment cancelled/);
      assert.equal(called, false);
    }
  `], {encoding:'utf8', env:{...process.env,SUB2API_RUNTIME_SECRETS:JSON.stringify({JWT_SECRET:'a'.repeat(64)})}});
}

test('refuse deployment when the origin is unavailable or uninitialized', () => {
  for (const args of [[false,false],[true,true]]) {
    const result = simulate(...args);
    assert.equal(result.status, 0, result.stderr);
  }
});

test('only the origin credential is staged and cleanup works on Wrangler failure', () => {
  for (const code of [0,17]) {
    const result = simulate(true, false, code);
    assert.equal(result.status, code, result.stderr);
  }
});

test('live domains and routes are managed separately from code deployment', () => {
  const config = JSON.parse(readFileSync(new URL('../../wrangler.containers.jsonc', import.meta.url)));
  assert.equal(config.routes, undefined);
  assert.equal(config.route, undefined);
  assert.equal(config.workers_dev, false);
  assert.equal(config.durable_objects.bindings[0].class_name, 'Sub2APIContainer');
});
