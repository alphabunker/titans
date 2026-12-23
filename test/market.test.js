import assert from 'node:assert/strict';
import test from 'node:test';
import { handleMarketRequest } from '../functions/api/market.js';
import { COLLECTION_POLICY_ID } from '../src/contracts.js';
import { filterMarket, rankTraitUniqueness, summarizeMarket } from '../src/market.js';

const id = n => `${COLLECTION_POLICY_ID}000de140${String(n).padStart(2, '0')}`;
const row = (n, price, extra = {}) => ({
  asset: { unit: id(n) }, price, bundleSize: 1, marketplace: 'wayup', seller: 'removed', ...extra,
});

test('market feed follows pagination and returns only individual collection listings', async () => {
  const fetchImpl = async url => {
    if (url.pathname.endsWith('/trades')) return Response.json({ items: [] });
    return Response.json(url.searchParams.has('cursor')
      ? { items: [row(1, 80), row(3, 200, { bundleSize: 2 }), row(4, 190, { asset: { unit: 'wrong' } })] }
      : { items: [row(1, 90), row(2, 110, { rarityRank: 99 })], nextCursor: 50 });
  };
  const request = new Request('https://example.com/api/market');
  const response = await handleMarketRequest({ request, fetchImpl });
  assert.equal(response.status, 200);
  const { listings } = await response.json();
  assert.deepEqual(listings.map(x => [x.id, x.price, x.rank]), [[id(1), 80, null], [id(2), 110, 99]]);
  assert.ok(listings.every(x => !('seller' in x)));
});

test('market keeps asks, rarity, floors and observed sales distinct', () => {
  const items = new Map([
    [id(1), { id: id(1), number: 1, traits: { Class: 'Royal', Face: 'Skull' } }],
    [id(2), { id: id(2), number: 2, traits: { Class: 'Mystic' } }],
  ]);
  const feed = {
    listings: [{ id: id(1), price: 180, rank: 10 }, { id: id(2), price: 270, rank: 200 }],
    sales: [100, 160, 500].map(price => ({ id: id(1), price })),
  };
  const market = summarizeMarket(feed, items, { Face: { Skull: 14 } });
  assert.equal(market.floor, 180);
  assert.equal(market.floorsByClass.get('Mystic'), 270);
  assert.deepEqual(market.classSales.get('Royal'), { median: 160, count: 3 });
  assert.equal(market.entries[0].highlights[0].count, 14);
  assert.equal(filterMarket(market.entries, '', 'highest')[0].id, id(2));
  assert.equal(filterMarket(market.entries, '', 'rarest')[0].id, id(1));
  assert.deepEqual(filterMarket(market.entries, 'Mystic', 'rarest').map(entry => entry.id), [id(2)]);
});

test('market uniqueness compares all scored Titans and gives equal scores the same rank', () => {
  const items = new Map([
    [id(1), { traits: { Class: 'Royal', Head: 'Hood', Face: 'Skull' } }],
    [id(2), { traits: { Head: 'Helmet', Face: 'None' } }],
    [id(3), { traits: { Head: 'Hood', Face: 'Mask' } }],
    [id(4), { traits: { Head: 'Hood', Face: 'Mask' } }],
  ]);
  const counts = {
    Class: { Royal: 1 }, Head: { Hood: 3, Helmet: 1 }, Face: { Skull: 1, Mask: 2, None: 1 },
  };
  const uniqueness = rankTraitUniqueness(items, counts);
  assert.deepEqual(uniqueness.get(id(2)), { rank: 1, shareWithLowerScore: .75 });
  assert.deepEqual(uniqueness.get(id(1)), { rank: 2, shareWithLowerScore: .5 });
  assert.deepEqual(uniqueness.get(id(3)), { rank: 3, shareWithLowerScore: 0 });
  assert.deepEqual(uniqueness.get(id(4)), uniqueness.get(id(3)));
});
