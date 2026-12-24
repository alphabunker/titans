import { CIP68_USER_LABEL_PREFIX, COLLECTION_POLICY_ID, COLLECTION_SIZE } from '../../src/contracts.js';

const base = `https://realtap.app/api/v1/nft/collections/${COLLECTION_POLICY_ID}/`;
const assetPrefix = COLLECTION_POLICY_ID + CIP68_USER_LABEL_PREFIX;
const cacheControl = 'public, max-age=60, s-maxage=300';
const validAsset = id => typeof id === 'string' && id.startsWith(assetPrefix)
  && id.length <= COLLECTION_POLICY_ID.length + 64
  && /^(?:[0-9a-f]{2})+$/.test(id);
const validPrice = price => Number.isFinite(price) && price > 0 && price <= Number.MAX_SAFE_INTEGER / 1e6;

async function readMarketPage(path, params, fetchImpl) {
  const url = new URL(path, base);
  url.search = new URLSearchParams(params);
  const response = await fetchImpl(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(9_000),
  });
  if (!response.ok) throw new Error(`Market feed returned HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data.items)) throw new Error('Invalid market feed');
  return data;
}

async function loadListings(fetchImpl) {
  const listings = new Map();
  const cursors = new Set();
  let cursor = null;
  for (let page = 0; page < 10; page += 1) {
    const data = await readMarketPage('listings', {
      limit: '200',
      fields: 'asset.unit,price,bundleSize,marketplace,listedTime,listedExact,rarityRank',
      ...(cursor === null ? {} : { cursor: String(cursor) }),
    }, fetchImpl);
    for (const row of data.items) {
      const id = row?.asset?.unit;
      if (!validAsset(id) || !validPrice(row.price) || row.bundleSize !== 1
        || typeof row.marketplace !== 'string' || !/^[a-z0-9_-]{1,32}$/i.test(row.marketplace)) continue;
      if (listings.has(id) && listings.get(id).price <= row.price) continue;
      listings.set(id, {
        id,
        price: row.price,
        market: row.marketplace,
        listedAt: row.listedExact === true && typeof row.listedTime === 'string'
          && Number.isFinite(Date.parse(row.listedTime)) ? row.listedTime : null,
        rank: Number.isInteger(row.rarityRank) && row.rarityRank >= 1 && row.rarityRank <= COLLECTION_SIZE
          ? row.rarityRank : null,
      });
    }
    cursor = data.nextCursor ?? null;
    if (cursor === null) return [...listings.values()];
    if ((typeof cursor !== 'number' && typeof cursor !== 'string') || cursors.has(cursor)) break;
    cursors.add(cursor);
  }
  throw new Error('Unable to finish listing pagination');
}

async function loadSales(fetchImpl, fetchedAt) {
  const data = await readMarketPage('trades', { limit: '200', fields: 'asset.unit,price,time,txHash' }, fetchImpl);
  const cutoff = fetchedAt - 90 * 86_400_000;
  const transactionCounts = new Map();
  for (const row of data.items) {
    if (typeof row?.txHash !== 'string') continue;
    transactionCounts.set(row.txHash, (transactionCounts.get(row.txHash) ?? 0) + 1);
  }
  return data.items.flatMap(row => {
    const id = row?.asset?.unit;
    const time = typeof row?.time === 'string' ? Date.parse(row.time) : NaN;
    if (!validAsset(id) || !validPrice(row.price) || !Number.isFinite(time) || time < cutoff || time > fetchedAt) return [];
    if (transactionCounts.get(row.txHash) !== 1) return [];
    return [{ id, price: row.price, time: row.time }];
  });
}

export async function handleMarketRequest({ request, cache = null, fetchImpl = fetch, waitUntil }) {
  const key = new Request(new URL('/api/market?v=2', request.url));
  try {
    const cached = await cache?.match(key).catch(() => null);
    if (cached) return cached;
    const now = Date.now();
    const [listings, sales] = await Promise.all([
      loadListings(fetchImpl),
      loadSales(fetchImpl, now).catch(() => null),
    ]);
    const response = Response.json({ checkedAt: new Date(now).toISOString(), listings, sales }, {
      headers: { 'cache-control': cacheControl, 'x-content-type-options': 'nosniff' },
    });
    if (cache) waitUntil?.(cache.put(key, response.clone()).catch(() => {}));
    return response;
  } catch {
    return Response.json({ error: 'Market listings are temporarily unavailable.' }, {
      status: 503, headers: { 'cache-control': 'no-store' },
    });
  }
}

export function onRequestGet({ request, waitUntil }) {
  return handleMarketRequest({ request, cache: caches.default, waitUntil });
}
