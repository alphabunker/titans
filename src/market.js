import { COLLECTION_POLICY_ID } from './contracts.js';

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

export function summarizeMarket(feed, itemsById, traitCounts) {
  const entries = [];
  const floorsByClass = new Map();
  const salesByClass = new Map();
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
    const highlights = Object.entries(item.traits).flatMap(([category, value]) => {
      if (category === 'Class' || /^none$/i.test(value)) return [];
      const count = traitCounts[category]?.[value];
      return count ? [{ category, value, count }] : [];
    }).sort((a, b) => a.count - b.count || a.category.localeCompare(b.category)).slice(0, 3);

    floor = Math.min(floor, listing.price);
    if (className) floorsByClass.set(className, Math.min(floorsByClass.get(className) ?? Infinity, listing.price));
    entries.push({ ...listing, item, className, highlights });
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
