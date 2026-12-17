export const originHost = 'sg-contacts.codex666.net';
export const primaryHost = 'api.contacts.group';
const publicHosts = new Set([primaryHost, 'api.codex666.net']);

function unavailable() {
  return Response.json({ error: { type: 'service_unavailable', message: 'Service temporarily unavailable' } },
    { status: 502, headers: { 'cache-control': 'no-store' } });
}

export async function proxyRequest(request, env, send = fetch) {
  const url = new URL(request.url);
  const publicHost = url.hostname;
  if (!publicHosts.has(publicHost)) return new Response(null, { status: 404 });
  if (!/^[a-f0-9]{64}$/.test(env.ORIGIN_AUTH ?? '')) return unavailable();

  // Keep the path and query intact, including paths starting with two slashes.
  url.protocol = 'https:';
  url.hostname = originHost;
  url.port = '';
  url.username = url.password = '';
  const headers = new Headers(request.headers);
  for (const name of [...headers.keys()]) {
    if (/^(host|forwarded|x-real-ip|true-client-ip|proxy-authorization|cf-connecting-ip|cf-connecting-ipv6|cf-pseudo-ipv4)$|^x-(forwarded|contacts)-/i.test(name)) {
      headers.delete(name);
    }
  }
  headers.set('X-Contacts-Host', publicHost);
  headers.set('X-Contacts-Client', request.headers.get('cf-connecting-ip') ?? '');
  headers.set('X-Contacts-Origin', env.ORIGIN_AUTH);
  try {
    // Never retry a billed request or follow a redirect with credentials.
    const response = await send(url.href, {
      method: request.method, headers, body: request.body,
      cache: 'no-store', redirect: 'manual', signal: request.signal,
    });
    if (response.status === 101) return response;
    const result = new Response(response.body, response);
    result.headers.delete('x-contacts-origin');
    result.headers.delete('x-contacts-client');
    result.headers.delete('x-contacts-host');
    result.headers.set('X-Contacts-Site', 'sg');
    return result;
  } catch {
    return unavailable();
  }
}
