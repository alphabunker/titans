import { COLLECTION_SIZE } from './contracts.js';
import { rarityBandFor } from './analytics.js';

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
const minimumClassSales = 3;
const minimumTraitListings = 2;
const dealGrades = ['F', 'D−', 'D', 'D+', 'C−', 'C', 'C+', 'B−', 'B', 'B+', 'A−', 'A', 'A+'];
const mintMultiples = [10, 5, 3, 2, 1.5, 1.2, 1];
const classRarityPoints = { legendary: 3, epic: 2, rare: 2, uncommon: 1, common: 0 };
const traitRarityPoints = { legendary: 2, epic: 1, rare: .5, uncommon: 0, common: 0 };
const excludedTraitCategories = new Set(['class', 'house', 'background', 'type', 'trait count']);
let latestFeed;
let pendingFeed;
let cachedRanks;
let cachedSummary;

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

export function gradeMarketDeal({ price, total = COLLECTION_SIZE, classCount, traits = [], benchmark }) {
  const belowMint = price < MARKET_MINT_PRICE;
  const pricePoints = belowMint ? (price <= MARKET_MINT_PRICE * .75 ? 9 : 8)
    : mintMultiples.filter(multiple => price <= MARKET_MINT_PRICE * multiple).length;
  const band = count => count && total ? rarityBandFor(100 * count / total) : 'common';
  const classPoints = classRarityPoints[band(classCount)];
  const traitPoints = Math.min(2, Math.floor(traits.reduce((sum, trait) => sum + traitRarityPoints[band(trait.count)], 0)));
  const marketPoints = !Number.isFinite(benchmark) ? 0 : price <= benchmark * .75 ? 1 : price >= benchmark * 1.25 ? -1 : 0;
  const score = Math.max(belowMint ? 8 : 0, Math.min(dealGrades.length - 1, pricePoints + classPoints + traitPoints + marketPoints));
  return dealGrades[score];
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

function bestTraitComparison(price, traits, listings, sales) {
  if (listings.length < minimumTraitListings) return null;
  const candidates = [];
  for (const trait of traits) {
    const hasTrait = peer => peer.item.traits[trait.category] === trait.value;
    const matchingListings = listings.filter(hasTrait);
    if (matchingListings.length < minimumTraitListings) continue;
    const nextAsk = Math.min(...matchingListings.map(peer => peer.price));
    const matchingSales = sales.filter(hasTrait);
    const saleMedian = matchingSales.length >= minimumClassSales ? median(matchingSales.map(peer => peer.price)) : Infinity;
    const benchmark = Math.min(nextAsk, saleMedian);
    const usesSales = saleMedian < nextAsk;
    candidates.push({
      trait, benchmark, discount: (benchmark - price) / benchmark, usesSales,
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

export function getCollectionTraitRanks(itemsById, traitCounts) {
  if (itemsById.size !== COLLECTION_SIZE) return null;
  if (cachedRanks?.itemsById !== itemsById || cachedRanks.traitCounts !== traitCounts) {
    cachedRanks = { itemsById, traitCounts, ranks: rankTraitUniqueness(itemsById, traitCounts) };
  }
  return cachedRanks.ranks;
}

export function getMarketSummary(feed, itemsById, traitCounts) {
  if (cachedSummary?.feed !== feed || cachedSummary.itemsById !== itemsById || cachedSummary.traitCounts !== traitCounts) {
    cachedSummary = { feed, itemsById, traitCounts, market: summarizeMarket(feed, itemsById, traitCounts) };
  }
  return cachedSummary.market;
}

export function summarizeMarket(feed, itemsById, traitCounts) {
  const entries = [];
  const floorsByClass = new Map();
  const listingsByClass = new Map();
  const salesByClass = new Map();
  const uniqueness = getCollectionTraitRanks(itemsById, traitCounts);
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
    const listings = listingsByClass.get(entry.className)?.filter(peer => peer.id !== entry.id) ?? [];
    const sales = [...(salesByClass.get(entry.className)?.values() ?? [])].filter(peer => peer.id !== entry.id);
    entry.traitComparison = bestTraitComparison(entry.price, traits, listings, sales);
    const classMedian = sales.length >= minimumClassSales ? median(sales.map(peer => peer.price)) : Infinity;
    entry.grade = gradeMarketDeal({
      price: entry.price, total: itemsById.size, classCount: traitCounts.Class?.[entry.className], traits,
      benchmark: Math.min(classMedian, entry.traitComparison?.benchmark ?? Infinity),
    });
    entry.highlights = traits.sort((a, b) => a.count - b.count || a.category.localeCompare(b.category)).slice(0, 4);
  }
  return { entries, floor: Number.isFinite(floor) ? floor : null, floorsByClass, collectionSize: itemsById.size };
}

export function filterMarket(entries, className, order) {
  const comparable = {
    best: (a, b) => (b.traitComparison?.discount ?? -Infinity) - (a.traitComparison?.discount ?? -Infinity),
    grade: (a, b) => dealGrades.indexOf(b.grade) - dealGrades.indexOf(a.grade) || a.price - b.price,
    highest: (a, b) => b.price - a.price,
    lowest: (a, b) => a.price - b.price,
    newest: (a, b) => (Date.parse(b.listedAt) || 0) - (Date.parse(a.listedAt) || 0),
    rarest: (a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity),
  }[order];
  return entries.filter(row => !className || row.className === className)
    .sort((a, b) => comparable(a, b) || a.item.number - b.item.number || a.id.localeCompare(b.id));
}
