import { COLLECTION_SIZE } from './contracts.js';

const adaFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 6 });
export const formatAda = number => `${adaFormat.format(number)} ADA`;
export const MARKET_MINT_PRICE = 250;
export const TITAN_EARNED_BY_CLASS = Object.freeze({
  Peasant: 6,
  Townsfolk: 10,
  Military: 16,
  Mystic: 24,
  Royal: 40,
  Titan: 80,
});
const minimumDiscount = .10;
const minimumClassSales = 3;
const minimumTraitListings = 2;
const excludedTraitCategories = new Set(['class', 'house', 'background', 'type', 'trait count']);
let latestFeed;
let pendingFeed;

export async function fetchMarketFeed() {
  if (latestFeed && Date.now() - Date.parse(latestFeed.checkedAt) < 300_000) return latestFeed;
  pendingFeed ??= fetch('/api/market', { signal: AbortSignal.timeout(40_000) })
    .then(async response => {
      if (!response.ok) throw new Error('Market feed unavailable');
      latestFeed = await response.json();
      return latestFeed;
    })
    .finally(() => { pendingFeed = null; });
  return pendingFeed;
}

export function gradeMarketDeal(price, benchmark) {
  if (price <= benchmark * .60) return 'A';
  if (price <= benchmark * .75) return 'B';
  if (price <= benchmark * (1 - minimumDiscount)) return 'C';
  return null;
}

function median(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function countedTraits(item, traitCounts) {
  return Object.entries(item.traits).flatMap(([category, value]) => {
    if (excludedTraitCategories.has(category.toLowerCase()) || /^none$/i.test(value)) return [];
    const count = traitCounts[category]?.[value];
    return count ? [{ category, value, count }] : [];
  });
}

function bestTraitDeal(entry, traits, classListings, classTrades) {
  const listings = classListings.filter(peer => peer.id !== entry.id);
  const sales = classTrades.filter(peer => peer.id !== entry.id);
  if (listings.length < 3 || sales.length < minimumClassSales) return null;

  const classMedian = median(sales.map(peer => peer.price));
  const classAsks = listings.map(peer => peer.price).sort((a, b) => a - b);
  const lowerQuartile = classAsks[Math.floor((classAsks.length - 1) / 4)];
  if (entry.price > Math.min(classMedian, lowerQuartile)) return null;

  const candidates = [];
  for (const trait of traits) {
    const hasTrait = peer => peer.item.traits[trait.category] === trait.value;
    const matchingListings = listings.filter(hasTrait);
    if (matchingListings.length < minimumTraitListings) continue;
    const nextAsk = Math.min(...matchingListings.map(peer => peer.price));
    const matchingSales = sales.filter(hasTrait);
    const saleMedian = matchingSales.length >= minimumClassSales ? median(matchingSales.map(peer => peer.price)) : Infinity;
    const benchmark = Math.min(nextAsk, saleMedian);
    const grade = gradeMarketDeal(entry.price, benchmark);
    if (!grade) continue;
    const usesSales = saleMedian < nextAsk;
    candidates.push({
      trait, benchmark, grade, discount: (benchmark - entry.price) / benchmark, usesSales,
      comparableCount: usesSales ? matchingSales.length : matchingListings.length,
    });
  }
  return candidates.sort((a, b) => b.discount - a.discount || b.comparableCount - a.comparableCount
    || a.trait.count - b.trait.count || a.trait.category.localeCompare(b.trait.category))[0] ?? null;
}

export function rankTraitUniqueness(itemsById, traitCounts) {
  const scored = [];
  for (const [id, item] of itemsById) {
    const counts = countedTraits(item, traitCounts).map(trait => trait.count).sort((a, b) => a - b);
    if (!counts.length) continue;
    const score = counts.reduce((sum, count) => sum + Math.log2(itemsById.size / count), 0) / counts.length;
    scored.push({ id, score: Math.round(score * 1e9) / 1e9 });
  }
  scored.sort((a, b) => b.score - a.score);

  const ranked = new Map();
  for (let start = 0; start < scored.length;) {
    let end = start + 1;
    while (end < scored.length && scored[end].score === scored[start].score) end += 1;
    const rank = start + 1;
    const shareWithLowerScore = (scored.length - end) / scored.length;
    for (let index = start; index < end; index += 1) {
      ranked.set(scored[index].id, { rank, shareWithLowerScore });
    }
    start = end;
  }
  return ranked;
}

export function summarizeMarket(feed, itemsById, traitCounts) {
  const entries = [];
  const floorsByClass = new Map();
  const listingsByClass = new Map();
  const salesByClass = new Map();
  const uniqueness = itemsById.size === COLLECTION_SIZE ? rankTraitUniqueness(itemsById, traitCounts) : null;
  for (const sale of feed.sales ?? []) {
    const item = itemsById.get(sale.id);
    const className = item?.traits.Class;
    if (!className) continue;
    if (!salesByClass.has(className)) salesByClass.set(className, new Map());
    const sales = salesByClass.get(className);
    if (!sales.has(sale.id)) sales.set(sale.id, { ...sale, item });
  }
  let floor = Infinity;
  for (const listing of feed.listings) {
    const item = itemsById.get(listing.id);
    if (!item) continue;
    const className = item.traits.Class;
    const entry = { ...listing, item, className, uniqueness: uniqueness?.get(listing.id) ?? null };
    floor = Math.min(floor, listing.price);
    if (className) {
      floorsByClass.set(className, Math.min(floorsByClass.get(className) ?? Infinity, listing.price));
      if (!listingsByClass.has(className)) listingsByClass.set(className, []);
      listingsByClass.get(className).push(entry);
    }
    entries.push(entry);
  }
  for (const entry of entries) {
    const traits = countedTraits(entry.item, traitCounts);
    const sales = [...(salesByClass.get(entry.className)?.values() ?? [])];
    entry.deal = bestTraitDeal(entry, traits, listingsByClass.get(entry.className) ?? [], sales);
    const highlights = traits.sort((a, b) => a.count - b.count || a.category.localeCompare(b.category));
    entry.highlights = entry.deal
      ? [entry.deal.trait, ...highlights.filter(trait => trait !== entry.deal.trait)].slice(0, 4)
      : highlights.slice(0, 4);
  }
  return { entries, floor: Number.isFinite(floor) ? floor : null, floorsByClass };
}

export function filterMarket(entries, className, order) {
  const comparable = {
    best: (a, b) => (b.deal?.discount ?? 0) - (a.deal?.discount ?? 0),
    highest: (a, b) => b.price - a.price,
    lowest: (a, b) => a.price - b.price,
    newest: (a, b) => (Date.parse(b.listedAt) || 0) - (Date.parse(a.listedAt) || 0),
    rarest: (a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity),
  }[order];
  return entries.filter(row => !className || row.className === className)
    .sort((a, b) => comparable(a, b) || a.item.number - b.item.number || a.id.localeCompare(b.id));
}
