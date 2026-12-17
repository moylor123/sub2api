import test from 'node:test';
import assert from 'node:assert/strict';
import { proxyRequest, primaryHost, originHost } from './origin.mjs';

const env = { ORIGIN_AUTH: 'f'.repeat(64) };
test('forwards credentials, body and query once with trusted host and client IP', async () => {
  const req = new Request('https://' + primaryHost + '//example.org/v1/responses?stream=true', {
    method: 'POST', body: 'body', headers: {
      authorization: 'Bearer example', cookie: 'one=two', 'cf-connecting-ip': '192.0.2.40',
      'x-contacts-origin':'wrong','x-contacts-host':'wrong','x-contacts-client':'wrong',
      'x-forwarded-for': 'wrong', 'x-forwarded-host':'wrong', 'x-real-ip':'wrong', forwarded:'wrong',
    },
  });
  let calls = 0;
  let captured;
  const upstream = new Response('data: response', {headers:{'content-type':'text/event-stream','x-contacts-origin':'private'}});
  const result = await proxyRequest(req, env, (url, init) => {
    calls++;
    captured = {url,...init};
    return upstream;
  });
  assert.equal(calls, 1);
  assert.equal(captured.url, 'https://' + originHost + '//example.org/v1/responses?stream=true');
  assert.equal(captured.method, 'POST');
  assert.equal(captured.redirect, 'manual');
  assert.equal(captured.cache, 'no-store');
  assert.equal(await new Response(captured.body).text(), 'body');
  const h = captured.headers;
  assert.equal(h.get('authorization'), 'Bearer example');
  assert.equal(h.get('cookie'), 'one=two');
  assert.equal(h.get('x-contacts-origin'), env.ORIGIN_AUTH);
  assert.equal(h.get('x-contacts-host'), primaryHost);
  assert.equal(h.get('x-contacts-client'), '192.0.2.40');
  for (const key of ['x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'forwarded']) assert.equal(h.get(key), null);
  assert.equal(result.body, upstream.body);
  assert.equal(result.headers.get('x-contacts-origin'), null);
  assert.equal(result.headers.get('content-type'), 'text/event-stream');
  assert.equal(result.headers.get('x-contacts-site'), 'sg');
  assert.equal(await result.text(), 'data: response');
});

test('rejects unknown hosts, missing credentials, and does not retry', async () => {
  let calls = 0;
  const fail = () => { calls++; throw new Error('private failure'); };
  const req = new Request('https://api.codex666.net/health');
  assert.equal((await proxyRequest(new Request('https://example.org/'), env, fail)).status, 404);
  assert.equal((await proxyRequest(req, {}, fail)).status, 502);
  assert.equal(calls, 0);
  const failed = await proxyRequest(req, env, fail);
  assert.equal(calls, 1);
  assert.equal(failed.status, 502);
  assert.doesNotMatch(await failed.text(), /private/);
});

test('passes websocket upgrade responses through', async () => {
  const req = new Request('https://api.codex666.net/ws', {headers:{upgrade:'websocket'}});
  const upgraded = {status:101,webSocket:{}};
  assert.equal(await proxyRequest(req,env,(_,opts)=>opts.headers.get('upgrade')==='websocket'&&upgraded),upgraded);
});
