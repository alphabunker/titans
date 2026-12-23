import { COLLECTION_SIZE } from './contracts.js';
import { filterMarket, formatAda, listingUrl, MARKET_MINT_PRICE, summarizeMarket, TITAN_EARNED_BY_CLASS } from './market.js';

const pageSize = 10;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const percentFormat = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
const $ = selector => document.querySelector(selector);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function comparison(entry, market) {
  const deal = entry.deal;
  const rows = [
    ['Asking price', entry.price],
    [deal.usesSales ? 'Trait sale median' : 'Next trait ask', deal.benchmark],
    ['Class floor', market.floorsByClass.get(entry.className)],
    ['Collection floor', market.floor],
  ].filter(([, amount]) => Number.isFinite(amount));
  const largest = Math.max(...rows.map(([, amount]) => amount));
  const list = el('dl', 'market-comparison');
  for (const [index, [label, amount]] of rows.entries()) {
    const row = el('div', 'market-comparison-row');
    const price = el('dd');
    const scale = el('meter', 'market-meter');
    scale.max = largest;
    scale.value = amount;
    scale.setAttribute('aria-hidden', 'true');
    if (index === 0) scale.classList.add('market-meter-ask');
    price.append(scale, el('span', null, formatAda(amount)));
    row.append(el('dt', null, label), price);
    list.append(row);
  }
  return list;
}

function statTile(label, value, caption, className) {
  const tile = el('div', className);
  const detail = el('dd', null, value);
  if (caption) detail.append(el('small', null, caption));
  tile.append(el('dt', null, label), detail);
  return tile;
}

function listingStats(entry) {
  const stats = el('dl', 'market-card-stats');
  const mintDifference = MARKET_MINT_PRICE - entry.price;
  stats.append(
    statTile('Rarity rank', entry.rank ? `#${entry.rank.toLocaleString()}` : '—',
      entry.rank ? `Top ${percentFormat.format(entry.rank / COLLECTION_SIZE)}` : 'Unavailable'),
    statTile('Uniqueness', entry.uniqueness ? percentFormat.format(entry.uniqueness.shareWithLowerScore) : '—',
      entry.uniqueness ? `#${entry.uniqueness.rank.toLocaleString()} trait rank` : 'Unavailable'),
    statTile(mintDifference < 0 ? 'ADA above mint' : 'ADA below mint', formatAda(Math.abs(mintDifference)),
      `${formatAda(MARKET_MINT_PRICE)} mint`),
    statTile('$TITAN earned', TITAN_EARNED_BY_CLASS[entry.className] ?? '—', 'Class amount'),
    statTile('Deal grade', entry.deal.grade, null, 'market-grade'),
  );
  return stats;
}

function pricePanel(entry) {
  const panel = el('div', 'market-card-ask');
  const ask = el('dl');
  ask.append(el('dt', null, 'Listed for'), el('dd', null, formatAda(entry.price)));
  const { trait, benchmark, discount, usesSales, comparableCount } = entry.deal;
  const value = el('div', 'market-deal');
  const percent = el('strong', null, `−${percentFormat.format(discount)}`);
  const label = usesSales ? `Below ${trait.value} sale median` : `Below next ${trait.value} listing`;
  const detail = el('div', 'market-deal-detail');
  detail.append(el('span', null, label), el('small', null,
    `${formatAda(benchmark)} · ${comparableCount} ${usesSales ? 'sales' : 'other listings'}`));
  value.append(percent, detail);
  panel.append(ask, value);
  return panel;
}

function listingCard(entry, market, makeImage, showDetail) {
  const card = el('article', 'market-card');
  const artwork = el('button', 'market-art');
  artwork.type = 'button';
  artwork.setAttribute('aria-label', `View details for ${entry.item.name}`);
  artwork.append(makeImage(entry.item));
  artwork.onclick = () => showDetail(entry.item);
  const content = el('div', 'market-card-content');
  const identity = el('div', 'market-identity');
  identity.append(el('p', 'market-origin', entry.className));
  const label = entry.item.number ? `#${entry.item.number} ${entry.item.name}` : entry.item.name;
  identity.append(el('h3', null, label));
  content.append(identity, pricePanel(entry), comparison(entry, market));
  const actions = el('div', 'market-card-actions');
  const link = el('a', 'market-listing-link', 'View on Wayup');
  link.href = listingUrl(entry.id);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  actions.append(link);
  content.append(actions);
  card.append(artwork, content, listingStats(entry));

  if (entry.highlights.length) {
    const traits = el('ul', 'market-traits');
    for (const trait of entry.highlights) {
      const tag = el('li', trait === entry.deal.trait ? 'market-deal-trait' : null);
      tag.append(
        el('strong', null, trait.value),
        el('small', null, `${trait.category} · ${trait.count.toLocaleString()} in collection`),
      );
      traits.append(tag);
    }
    card.append(traits);
  }
  return card;
}

export function mountMarket({ getCollection, makeImage, showDetail }) {
  const section = $('#fortress-market');
  const controls = section.querySelector('.market-controls');
  const sort = $('#market-order');
  const filter = $('#market-class');
  const status = $('#market-status');
  const cards = $('#market-cards');
  const more = $('#market-more');
  let market;
  let checkedAt;
  let visible = pageSize;
  let lastLoaded = 0;
  let loading = false;

  function render() {
    const classEntries = market.entries.filter(entry => !filter.value || entry.className === filter.value);
    const rows = filterMarket(classEntries.filter(entry => entry.deal), '', sort.value);
    const displayed = rows.slice(0, visible);
    const count = rows.length === 1 ? '1 value pick' : `${rows.length.toLocaleString()} value picks`;
    const message = rows.length ? `${count} from ${classEntries.length.toLocaleString()} active listings · Checked ${dateFormat.format(checkedAt)}`
      : `No listings meet the value criteria${filter.value ? ' in this class' : ' right now'}.`;
    status.textContent = message;
    const fragment = document.createDocumentFragment();
    for (const entry of displayed) {
      fragment.append(listingCard(entry, market, makeImage, showDetail));
    }
    cards.replaceChildren(fragment);
    more.hidden = displayed.length >= rows.length;
  }

  async function load() {
    if (loading || Date.now() - lastLoaded < 300_000) return;
    loading = true;
    controls.hidden = true;
    more.hidden = true;
    cards.replaceChildren();
    status.textContent = 'Checking active listings…';
    try {
      const response = await fetch('/api/market', { signal: AbortSignal.timeout(40_000) });
      if (!response.ok) throw new Error('Market feed unavailable');
      const data = await response.json();
      checkedAt = new Date(data.checkedAt);
      const { itemsById, traitCounts } = getCollection();
      if (!itemsById.size || !Number.isFinite(+checkedAt)) throw new Error('Collection data unavailable');
      market = summarizeMarket(data, itemsById, traitCounts);
      const selectedClass = filter.value;
      filter.replaceChildren(new Option('All classes', ''));
      for (const className of [...market.floorsByClass.keys()].sort()) filter.add(new Option(className, className));
      if (market.floorsByClass.has(selectedClass)) filter.value = selectedClass;
      lastLoaded = +checkedAt;
      controls.hidden = false;
      $('#market-source').hidden = false;
      render();
    } catch {
      const retry = el('button', 'secondary-action', 'Retry');
      retry.type = 'button';
      retry.onclick = load;
      status.replaceChildren('Market listings are temporarily unavailable. ', retry);
    } finally {
      loading = false;
    }
  }

  const resetAndRender = () => {
    visible = pageSize;
    render();
  };
  filter.onchange = resetAndRender;
  sort.onchange = resetAndRender;
  more.onclick = () => {
    const firstNew = visible;
    visible += pageSize;
    render();
    cards.children[firstNew]?.querySelector('button')?.focus();
  };
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) load();
  }, { rootMargin: '400px 0px' });
  observer.observe(section);
}
