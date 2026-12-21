import { titanImageKey } from '../../src/media.js';

const notFound = () => new Response(null, {
  status: 404,
  headers: { 'cache-control': 'no-store' },
});

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const match = /^\/media\/v1\/(320|640|1200)\/([a-zA-Z0-9]+)\.webp$/.exec(url.pathname);
  if (!match || !env.TITAN_IMAGES) return notFound();
  const key = titanImageKey({ cid: match[2] }, Number(match[1]));
  if (!key) return notFound();

  url.search = '';
  const cacheKey = new Request(url);
  const cache = caches.default;
  const cached = await cache.match(cacheKey).catch(() => null);
  if (cached) {
    const response = new Response(cached.body, cached);
    response.headers.set('x-titans-image-cache', 'HIT');
    return response;
  }

  const object = await env.TITAN_IMAGES.get(key);
  if (!object) return notFound();
  const response = new Response(object.body, { headers: {
    'content-type': 'image/webp',
    'content-length': String(object.size),
    'cache-control': 'public, max-age=31536000, immutable',
    'x-content-type-options': 'nosniff',
    etag: object.httpEtag,
  } });
  waitUntil(cache.put(cacheKey, response.clone()).catch(() => {}));
  response.headers.set('x-titans-image-cache', 'MISS');
  return response;
}
