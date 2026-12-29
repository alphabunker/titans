export function explore(items, { query = '', traits = {}, favoritesOnly = false, favorites = [], sort = 'asc', ranks } = {}) {
  const text = query.trim().toLowerCase();
  const sortByRank = sort === 'rank-highest' || sort === 'rank-lowest';
  const rankDirection = sort === 'rank-lowest' ? -1 : 1;
  const rankPosition = item => {
    const rank = ranks?.get(item.id)?.rank;
    return rank == null ? Number.MAX_SAFE_INTEGER : rankDirection * rank;
  };
  return items.filter(item => (!text || item.name.toLowerCase().includes(text) || String(item.number ?? '') === text)
    && Object.entries(traits).every(([key, value]) => !value || item.traits[key] === value)
    && (!favoritesOnly || favorites.includes(item.id)))
    .sort((a, b) => {
      const left = a.number ?? Number.MAX_SAFE_INTEGER;
      const right = b.number ?? Number.MAX_SAFE_INTEGER;
      if (sortByRank) return rankPosition(a) - rankPosition(b) || left - right;
      return sort === 'desc' ? right - left : left - right;
    });
}
export function traitOptions(items) {
  const traits = {};
  for (const item of items) for (const [key, value] of Object.entries(item.traits)) (traits[key] ??= new Set()).add(value);
  return Object.fromEntries(Object.entries(traits).map(([key, values]) => [key, [...values].sort()]));
}

export function traitOptionCounts(items) {
  const traits = {};
  for (const item of items) {
    for (const [category, value] of Object.entries(item.traits)) {
      const counts = traits[category] ??= {};
      counts[value] = (counts[value] ?? 0) + 1;
    }
  }
  return traits;
}

export function traitFilterOptions(counts) {
  return Object.entries(counts).sort(([left, leftCount], [right, rightCount]) =>
    leftCount - rightCount || left.localeCompare(right));
}

export function collectionSummary(items, collectionSize = 6500) {
  const classes = new Set(items.map(item => item.traits?.Class).filter(Boolean));
  return {
    titans: items.length,
    percentage: `${((items.length / collectionSize) * 100).toFixed(2)}%`,
    classes: classes.size,
  };
}
