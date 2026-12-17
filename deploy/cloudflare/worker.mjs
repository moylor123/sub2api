import { DurableObject } from 'cloudflare:workers';
import { proxyRequest } from './origin.mjs';

// Keep the existing namespace and container metadata available for rollback.
// No requests or alarms should start the previous application.

export class Sub2APIContainer extends DurableObject {
  async fetch(request) {
    return proxyRequest(request, this.env);
  }
}

export default {
  fetch(request, env) {
    return proxyRequest(request, env);
  },
};
