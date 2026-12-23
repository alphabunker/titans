import { COLLECTION_POLICY_ID, COLLECTION_SIZE } from './contracts.js';

const adaFormat = new Intl.NumberFormat('en', { maximumFractionDigits: 6 });
export const formatAda = number => `${adaFormat.format(number)} ADA`;

export function listingUrl(id) {
  return `https://www.wayup.io/collection/${COLLECTION_POLICY_ID}/asset/${encodeURIComponent(id.slice(COLLECTION_POLICY_ID.length))}`;
}

function median(numbers) {
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function countedTraits(item, traitCounts) {
  return Object.entries(item.traits).flatMap(([category, value]) => {
    if (category === 'Class' || category === 'House' || /^none$/i.test(value)) return [];
    const count = traitCounts[category]?.[value];
    return count ? [{ category, value, count }] : [];
  });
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
  const salesByClass = new Map();
  const uniqueness = itemsById.size === COLLECTION_SIZE ? rankTraitUniqueness(itemsById, traitCounts) : null;
  for (const sale of feed.sales ?? []) {
    const className = itemsById.get(sale.id)?.traits.Class;
    if (!className) continue;
    if (!salesByClass.has(className)) salesByClass.set(className, []);
    salesByClass.get(className).push(sale.price);
  }
  let floor = Infinity;
  for (const listing of feed.listings) {
    const item = itemsById.get(listing.id);
    if (!item) continue;
    const className = item.traits.Class;
    const highlights = countedTraits(item, traitCounts)
      .sort((a, b) => a.count - b.count || a.category.localeCompare(b.category)).slice(0, 4);

    floor = Math.min(floor, listing.price);
    if (className) floorsByClass.set(className, Math.min(floorsByClass.get(className) ?? Infinity, listing.price));
    entries.push({ ...listing, item, className, highlights, uniqueness: uniqueness?.get(listing.id) ?? null });
  }
  const classSales = new Map([...salesByClass].filter(([, sales]) => sales.length >= 3)
    .map(([className, sales]) => [className, { median: median(sales), count: sales.length }]));
  return { entries, floor: Number.isFinite(floor) ? floor : null, floorsByClass, classSales };
}

export function filterMarket(entries, className, order) {
  const comparable = {
    highest: (a, b) => b.price - a.price,
    lowest: (a, b) => a.price - b.price,
    newest: (a, b) => (Date.parse(b.listedAt) || 0) - (Date.parse(a.listedAt) || 0),
    rarest: (a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity),
  }[order];
  return entries.filter(row => !className || row.className === className)
    .sort((a, b) => comparable(a, b) || a.item.number - b.item.number || a.id.localeCompare(b.id));
}
