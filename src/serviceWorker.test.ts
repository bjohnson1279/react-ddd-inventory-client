import { beforeEach, describe, expect, it, vi } from 'vitest';
import source from '../public/sw.js?raw';

const ORIGIN = 'http://localhost:3005';
const keyOf = (request: any) => new URL(typeof request === 'string' ? request : request.url, ORIGIN).href;

const respond = (body: string, type = 'text/html') =>
  new Response(body, { status: 200, headers: { 'content-type': type } });

describe('service worker', () => {
  let stores: Map<string, Map<string, Response>>;
  let handlers: Record<string, (event: any) => void>;
  let network: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    stores = new Map();
    handlers = {};
    network = vi.fn();

    const open = async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        put: async (request: any, response: Response) => void store.set(keyOf(request), response),
        addAll: async (requests: any[]) => {
          for (const request of requests) store.set(keyOf(request), await network(request));
        },
      };
    };
    const caches = {
      open,
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      match: async (request: any) => {
        for (const store of stores.values()) {
          const hit = store.get(keyOf(request));
          if (hit) return hit.clone();
        }
        return undefined;
      },
    };
    const self = {
      addEventListener: (type: string, handler: any) => { handlers[type] = handler; },
      skipWaiting: vi.fn(),
      clients: { claim: vi.fn() },
      location: { origin: ORIGIN },
    };
    class FakeRequest {
      url: string;
      constructor(url: string, public init: any) { this.url = keyOf(url); }
    }
    new Function('self', 'caches', 'fetch', 'Request', source)(self, caches, network, FakeRequest);
  });

  const lifecycle = async (type: string) => {
    const pending: Promise<unknown>[] = [];
    handlers[type]({ waitUntil: (promise: Promise<unknown>) => pending.push(promise) });
    await Promise.all(pending);
  };

  const request = async (path: string, options: any = {}) => {
    const pending: Promise<unknown>[] = [];
    let answer: Promise<Response> | undefined;
    handlers.fetch({
      request: { url: keyOf(path), method: 'GET', mode: 'cors', ...options },
      waitUntil: (promise: Promise<unknown>) => pending.push(promise),
      respondWith: (promise: Promise<Response>) => { answer = promise; },
    });
    const response = await answer;
    await Promise.all(pending);
    return response;
  };
  const visit = (path: string) => request(path, { mode: 'navigate' });

  it('shows a newly deployed page even when an older one is cached', async () => {
    network.mockResolvedValueOnce(respond('old page'));
    await visit('/');
    network.mockResolvedValueOnce(respond('new page'));
    expect(await (await visit('/'))!.text()).toBe('new page');
  });

  it('falls back to the latest cached page when offline, on any route', async () => {
    network.mockResolvedValueOnce(respond('latest page'));
    await visit('/');
    network.mockRejectedValueOnce(new TypeError('offline'));
    expect(await (await visit('/products'))!.text()).toBe('latest page');
  });

  it('serves hashed assets from the cache', async () => {
    network.mockResolvedValueOnce(respond('code', 'text/javascript'));
    await request('/assets/index-abc.js');
    expect(await (await request('/assets/index-abc.js'))!.text()).toBe('code');
    expect(network).toHaveBeenCalledTimes(1);
  });

  it('does not cache a page returned in place of a missing asset', async () => {
    network.mockImplementation(async () => respond('index page'));
    await request('/assets/index-gone.js');
    await request('/assets/index-gone.js');
    expect(network).toHaveBeenCalledTimes(2);
  });

  it('removes caches left by earlier versions', async () => {
    stores.set('inventory-pwa-cache-v1', new Map([[keyOf('/'), respond('old page')]]));
    network.mockImplementation(async () => respond('new page'));
    await lifecycle('install');
    await lifecycle('activate');
    expect([...stores.keys()]).toEqual(['inventory-pwa-cache-v2']);
  });

  it.each([
    ['API calls', '/api/products', {}],
    ['GraphQL', '/graphql', {}],
    ['other origins', 'http://localhost:5000/health', {}],
    ['writes', '/', { method: 'POST' }],
  ])('leaves %s alone', async (_name, path, options) => {
    expect(await request(path, options)).toBeUndefined();
    expect(network).not.toHaveBeenCalled();
  });
});
