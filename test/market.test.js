import assert from 'node:assert/strict';
import test from 'node:test';
import { handleMarketRequest } from '../functions/api/market.js';
import { COLLECTION_POLICY_ID } from '../src/contracts.js';
import { filterMarket, gradeMarketDeal, rankTraitUniqueness, summarizeMarket } from '../src/market.js';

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
  assert.equal(market.entries[0].deal, null);
  assert.equal(market.entries[0].highlights[0].count, 14);
  assert.equal(filterMarket(market.entries, '', 'highest')[0].id, id(2));
  assert.equal(filterMarket(market.entries, '', 'rarest')[0].id, id(1));
  assert.deepEqual(filterMarket(market.entries, 'Mystic', 'rarest').map(entry => entry.id), [id(2)]);
});

test('market picks the best supported trait and caps the discount using matching sales', () => {
  const items = new Map(Array.from({ length: 10 }, (_, index) => {
    const number = index + 1;
    const traits = { Class: 'Military' };
    if ([1, 2, 3, 7, 8, 9].includes(number)) traits.Head = 'Captain';
    if ([1, 4, 5].includes(number)) traits.Outfit = 'Tunic';
    if ([1, 6].includes(number)) traits.Hand = 'One-Off';
    if ([1, 2, 3].includes(number)) {
      Object.assign(traits, { Background: 'Crimson', House: 'High House', Type: 'Male', 'Trait Count': '7' });
    }
    return [id(number), { id: id(number), number, traits }];
  }));
  const listings = [100, 180, 190, 120, 140, 500].map((price, index) => ({ id: id(index + 1), price }));
  const sales = [130, 150, 300, 140].map((price, index) => ({ id: id(index + 7), price }));
  const counts = {
    Head: { Captain: 20 }, Outfit: { Tunic: 25 }, Hand: { 'One-Off': 2 },
    Background: { Crimson: 3 }, House: { 'High House': 3 }, Type: { Male: 3 }, 'Trait Count': { 7: 3 },
  };
  const entries = summarizeMarket({ listings, sales }, items, counts).entries;
  assert.deepEqual(entries[0].deal, {
    trait: { category: 'Head', value: 'Captain', count: 20 },
    benchmark: 150, grade: 'B', discount: 1 / 3, usesSales: true, comparableCount: 3,
  });
  assert.equal(entries[0].highlights[0].value, 'Captain');
  assert.deepEqual(entries[0].highlights.map(trait => trait.category), ['Head', 'Hand', 'Outfit']);
  assert.equal(entries[1].deal, null);

  const lowerSales = [{ id: id(7), price: 89 }, { id: id(8), price: 90 }, { id: id(9), price: 94 }];
  assert.equal(summarizeMarket({ listings, sales: lowerSales }, items, counts).entries[0].deal, null);
  assert.equal(summarizeMarket({ listings, sales: [sales[0], sales[0], sales[1]] }, items, counts).entries[0].deal, null);
});

test('deal grades include their exact discount thresholds', () => {
  assert.deepEqual([60, 60.01, 75, 75.01, 90, 90.01].map(price => gradeMarketDeal(price, 100)),
    ['A', 'B', 'B', 'C', 'C', null]);
});

test('market sales used for benchmarks skip transactions with multiple collection trades', async () => {
  const time = new Date().toISOString();
  const trade = (n, txHash) => ({ asset: { unit: id(n) }, price: 70, txHash, time });
  const fetchImpl = async url => Response.json({ items: url.pathname.endsWith('/trades')
    ? [trade(1, 'one'), trade(2, 'bundle'), trade(3, 'bundle'), trade(4, undefined)] : [] });
  const response = await handleMarketRequest({ request: new Request('https://example.com/api/market'), fetchImpl });
  assert.deepEqual((await response.json()).sales, [{ id: id(1), price: 70, time }]);
});

test('market uniqueness compares all scored Titans and gives equal scores the same rank', () => {
  const items = new Map([
    [id(1), { traits: {
      Class: 'Royal', Head: 'Hood', Face: 'Skull', Background: 'Crimson', House: 'High House', Type: 'Male', 'Trait Count': '7',
    } }],
    [id(2), { traits: { Head: 'Helmet', Face: 'None' } }],
    [id(3), { traits: { Head: 'Hood', Face: 'Mask' } }],
    [id(4), { traits: { Head: 'Hood', Face: 'Mask' } }],
  ]);
  const counts = {
    Class: { Royal: 1 }, Head: { Hood: 3, Helmet: 1 }, Face: { Skull: 1, Mask: 2, None: 1 },
    Background: { Crimson: 1 }, House: { 'High House': 1 }, Type: { Male: 1 }, 'Trait Count': { 7: 1 },
  };
  const uniqueness = rankTraitUniqueness(items, counts);
  assert.deepEqual(uniqueness.get(id(2)), { rank: 1, shareWithLowerScore: .75 });
  assert.deepEqual(uniqueness.get(id(1)), { rank: 2, shareWithLowerScore: .5 });
  assert.deepEqual(uniqueness.get(id(3)), { rank: 3, shareWithLowerScore: 0 });
  assert.deepEqual(uniqueness.get(id(4)), uniqueness.get(id(3)));
});
