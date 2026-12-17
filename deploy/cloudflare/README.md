# Cloudflare edge deployment

The `api` Worker forwards the two configured public hosts to a dedicated
HTTPS origin. The application, PostgreSQL and Redis run on the origin network.
Incoming requests bypass the old Durable Object. Keep its export and bindings
in the Worker to preserve version compatibility.

## Publish

Use Workers Builds at the repository root with the deploy command
`node deploy/cloudflare/deploy.mjs`. The existing encrypted
`SUB2API_RUNTIME_SECRETS` build variable supplies key material for a
domain-separated origin credential. Provision the matching value on the origin
over a private channel. The origin must verify the credential and public host,
remove the internal headers, and set the public host and client address before
forwarding traffic. Rotate both sides together. The live application has its
own independent session signing key.

The deployment checks origin health and initialization before invoking
Wrangler. It stages only the derived credential in a temporary secret file,
preserves the container metadata and skips container rollout. Manage Worker
routes and custom domains separately in Cloudflare. Keep the routes out of
this configuration. Deploy application updates on the origin independently.

## Verification

Run `node --test deploy/cloudflare/*.test.mjs` and
`npx --yes wrangler@4.163.0 deploy --config wrangler.containers.jsonc --containers-rollout=none --dry-run`
before publishing. Verify the login page, public settings, health, setup
state and a signed-in admin read on the public site. Direct unauthenticated
origin requests should return 404.

For rollback, prefer a previously verified proxy version for the same
origin. Before reverting to any legacy application deployment, verify that its
database and cache are available and reconcile changes since cutover.
