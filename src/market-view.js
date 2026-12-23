import { COLLECTION_SIZE } from './contracts.js';
import { filterMarket, formatAda, listingUrl, summarizeMarket } from './market.js';

const pageSize = 9;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });
const $ = selector => document.querySelector(selector);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function comparison(entry, market) {
  const sales = market.classSales.get(entry.className);
  const rows = [
    ['Asking price', entry.price],
    ['Class floor', market.floorsByClass.get(entry.className)],
    ['Collection floor', market.floor],
    [`Class sale median · ${sales?.count} sales`, sales?.median],
  ].filter(([, amount]) => Number.isFinite(amount));
  const largest = Math.max(...rows.map(([, amount]) => amount));
  const list = el('dl', 'market-comparison');
  for (const [index, [label, amount]] of rows.entries()) {
    const row = el('div', 'market-comparison-row');
    const price = el('dd', null, formatAda(amount));
    const scale = el('meter', 'market-meter');
    scale.max = largest;
    scale.value = amount;
    scale.setAttribute('aria-hidden', 'true');
    if (index === 0) scale.classList.add('market-meter-ask');
    price.append(scale);
    row.append(el('dt', null, label), price);
    list.append(row);
  }
  return list;
}

function listingCard(entry, market, featured, makeImage, showDetail) {
  const card = el('article', featured ? 'market-card market-card-featured' : 'market-card');
  const artwork = el('button', 'market-art');
  artwork.type = 'button';
  artwork.setAttribute('aria-label', `View details for ${entry.item.name}`);
  artwork.append(makeImage(entry.item));
  artwork.onclick = () => showDetail(entry.item);

  const content = el('div', 'market-card-content');
  const identity = el('div', 'market-identity');
  const origin = [entry.className, entry.item.traits.House].filter(value => value && !/^none$/i.test(value));
  if (origin.length) identity.append(el('p', 'market-origin', origin.join(' · ')));
  const label = entry.item.number ? `#${entry.item.number} ${entry.item.name}` : entry.item.name;
  identity.append(el('h3', null, label));
  const facts = el('dl', 'market-card-facts');
  const ask = el('div');
  ask.append(el('dt', null, 'Asking price'), el('dd', 'market-ask', formatAda(entry.price)));
  facts.append(ask);
  if (entry.rank !== null) {
    const rank = el('div');
    rank.append(el('dt', null, 'Rarity rank'), el('dd', null, `#${entry.rank.toLocaleString()} of ${COLLECTION_SIZE.toLocaleString()}`));
    facts.append(rank);
  }
  content.append(identity, facts, comparison(entry, market));
  const sales = market.classSales.get(entry.className);
  if (sales && entry.price !== sales.median) {
    const difference = Math.abs(entry.price / sales.median - 1) * 100;
    const direction = entry.price < sales.median ? 'below' : 'above';
    content.append(el('p', 'market-benchmark-note', `${difference.toLocaleString(undefined, { maximumFractionDigits: 1 })}% ${direction} the recorded class sale median`));
  }
  if (entry.highlights.length) {
    const traits = el('ul', 'market-traits');
    for (const trait of entry.highlights) {
      const tag = el('li');
      tag.append(
        el('span', null, `${trait.category} · ${trait.value}`),
        el('small', null, `${trait.count.toLocaleString()} in the collection`),
      );
      traits.append(tag);
    }
    content.append(traits);
  }
  const actions = el('div', 'market-card-actions');
  const link = el('a', 'market-listing-link', 'View on Wayup');
  link.href = listingUrl(entry.id);
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  actions.append(link);
  const source = entry.market === 'wayup' ? 'Wayup listing' : entry.market.startsWith('jpgstore') ? 'Legacy JPG Store listing' : null;
  if (entry.listedAt) {
    const date = el('time', null, `${source ?? 'Listed'} · ${dateFormat.format(new Date(entry.listedAt))}`);
    date.dateTime = entry.listedAt;
    actions.append(date);
  } else if (source) {
    actions.append(el('span', null, source));
  }
  content.append(actions);
  card.append(artwork, content);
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
    const rows = filterMarket(market.entries, filter.value, sort.value);
    const displayed = rows.slice(0, visible);
    const message = rows.length ? `${rows.length.toLocaleString()} active in this feed · Checked ${dateFormat.format(checkedAt)}`
      : 'No active listings match this class.';
    status.textContent = message;
    const fragment = document.createDocumentFragment();
    for (const [index, entry] of displayed.entries()) {
      fragment.append(listingCard(entry, market, index === 0, makeImage, showDetail));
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
