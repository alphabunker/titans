import { rarityBandFor } from './analytics.js';
import { animateCardOpen } from './card-dialog.js';
import { COLLECTION_SIZE } from './contracts.js';
import { fetchMarketFeed, filterMarket, formatAda, MARKET_MINT_PRICE, summarizeMarket, TITAN_EARNED_BY_CLASS } from './market.js';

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
  const traitComparison = entry.traitComparison;
  const rows = [
    ['Asking price', entry.price],
    [traitComparison?.usesSales ? 'Trait sale median' : 'Next trait ask', traitComparison?.benchmark],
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
  const mintPosition = mintDifference > 0 ? 'below' : mintDifference < 0 ? 'above' : 'at';
  const mintLabel = mintPosition === 'at' ? 'At mint price' : `ADA ${mintPosition} mint`;
  stats.append(
    statTile('Rarity rank', entry.rank ? `#${entry.rank.toLocaleString()}` : '—',
      entry.rank ? `Top ${percentFormat.format(entry.rank / COLLECTION_SIZE)}` : 'Unavailable'),
    statTile('Uniqueness', entry.uniqueness ? percentFormat.format(entry.uniqueness.shareWithLowerScore) : '—',
      entry.uniqueness ? `#${entry.uniqueness.rank.toLocaleString()} trait rank` : 'Unavailable'),
    statTile(mintLabel, formatAda(Math.abs(mintDifference)), `${formatAda(MARKET_MINT_PRICE)} mint`, `market-mint-${mintPosition}`),
    statTile('$TITAN earned', TITAN_EARNED_BY_CLASS[entry.className] ?? '—', 'Per month'),
    statTile('Deal grade', entry.grade, null, `market-grade market-grade-${entry.grade[0].toLowerCase()}`),
  );
  return stats;
}

function pricePanel(entry) {
  const panel = el('div', 'market-card-ask');
  const ask = el('dl');
  ask.append(el('dt', null, 'Listed for'), el('dd', null, formatAda(entry.price)));
  panel.append(ask);
  if (!entry.traitComparison) return panel;

  const { trait, benchmark, discount, usesSales, comparableCount } = entry.traitComparison;
  const position = discount > 0 ? 'below' : discount < 0 ? 'above' : 'at';
  const symbol = { below: '−', above: '+', at: '' }[position];
  const direction = { below: 'Below', above: 'Above', at: 'Matches' }[position];
  const value = el('div', `market-deal market-deal-${position}`);
  const percent = el('strong', null, `${symbol}${percentFormat.format(Math.abs(discount))}`);
  const label = usesSales ? `${direction} ${trait.value} sale median` : `${direction} next ${trait.value} listing`;
  const detail = el('div', 'market-deal-detail');
  detail.append(el('span', null, label), el('small', null,
    `${formatAda(benchmark)} · ${comparableCount} ${usesSales ? 'sales' : 'other listings'}`));
  value.append(percent, detail);
  panel.append(value);
  return panel;
}

function traitHighlights(entry, market) {
  const highlights = el('ul', 'market-traits');
  highlights.hidden = !entry.highlights.length;
  for (const trait of entry.highlights) {
    const tag = el('li', trait === entry.traitComparison?.trait ? 'market-deal-trait' : null);
    const band = rarityBandFor((trait.count / market.collectionSize) * 100);
    const dot = el('span', `market-trait-dot is-${band}`);
    dot.setAttribute('role', 'img');
    dot.setAttribute('aria-label', `${band} trait`);
    tag.append(dot, el('strong', null, trait.value),
      el('small', null, `${trait.category} · ${trait.count.toLocaleString()} in collection`));
    highlights.append(tag);
  }
  return highlights;
}

function listingCard(entry, market, makeImage, onOpen) {
  const card = el('article', 'market-card');
  const artwork = el(onOpen ? 'button' : 'div', 'market-art');
  artwork.append(makeImage(entry.item, !onOpen));
  if (onOpen) {
    artwork.type = 'button';
    artwork.setAttribute('aria-label', `View details for ${entry.item.name}`);
    artwork.setAttribute('aria-haspopup', 'dialog');
    card.onclick = () => onOpen(card, artwork);
  }
  const content = el('div', 'market-card-content');
  const identity = el('div', 'market-identity');
  identity.append(el('p', 'market-origin', entry.className));
  const label = entry.item.number ? `#${entry.item.number} ${entry.item.name}` : entry.item.name;
  const title = el(onOpen ? 'h3' : 'h2', null, label);
  if (!onOpen) title.id = 'market-card-title';
  identity.append(title);
  content.append(identity, pricePanel(entry), comparison(entry, market));
  card.append(artwork, content, listingStats(entry), traitHighlights(entry, market));
  return card;
}

export function mountMarket({ getCollection, makeImage }) {
  const section = $('#marketplace-page');
  const controls = section.querySelector('.market-controls');
  const sort = $('#market-order');
  const filter = $('#market-class');
  const status = $('#market-status');
  const cards = $('#market-cards');
  const more = $('#market-more');
  const dialog = $('#market-card-dialog');
  const expandedCard = $('#market-card-dialog-content');
  const close = $('#close-market-card');
  let market;
  let checkedAt;
  let visible = pageSize;
  let lastLoaded = 0;
  let loading = false;
  let requestedAsset;
  let opening;

  close.onclick = () => dialog.close();
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    opening?.cancel();
    expandedCard.replaceChildren();
  });

  function showListing(entry, market, card, trigger) {
    const from = card.getBoundingClientRect();
    trigger.focus({ preventScroll: true });
    opening?.cancel();
    expandedCard.replaceChildren(listingCard(entry, market, makeImage));
    dialog.showModal();
    expandedCard.scrollTop = 0;
    close.focus({ preventScroll: true });
    opening = animateCardOpen(dialog, from);
  }

  function render({ start = 0, targetId } = {}) {
    const target = targetId ? market.entries.find(entry => entry.id === targetId) : null;
    if (target && filter.value && filter.value !== target.className) filter.value = '';
    const rows = filterMarket(market.entries, filter.value, sort.value);
    const targetIndex = target ? rows.indexOf(target) : -1;
    if (targetIndex >= 0) visible = Math.max(visible, Math.ceil((targetIndex + 1) / pageSize) * pageSize);
    const displayed = rows.slice(start, visible);
    const count = rows.length === 1 ? '1 active listing' : `${rows.length.toLocaleString()} active listings`;
    const message = rows.length ? `${count} · Checked ${dateFormat.format(checkedAt)}`
      : `No active listings${filter.value ? ' in this class' : ' right now'}.`;
    status.textContent = targetId && !target ? `This Titan is no longer in the listings feed. ${message}` : message;
    const fragment = document.createDocumentFragment();
    for (const entry of displayed) {
      fragment.append(listingCard(entry, market, makeImage, (card, trigger) => showListing(entry, market, card, trigger)));
    }
    if (start) cards.append(fragment);
    else cards.replaceChildren(fragment);
    more.hidden = visible >= rows.length;
    if (targetIndex >= 0) {
      const card = cards.children[targetIndex];
      card.scrollIntoView({ block: 'center' });
      card.querySelector('button').focus({ preventScroll: true });
    }
  }

  async function load() {
    if (loading) return;
    loading = true;
    controls.hidden = true;
    more.hidden = true;
    cards.replaceChildren();
    status.textContent = 'Checking active listings…';
    try {
      const [data, { itemsById, traitCounts }] = await Promise.all([fetchMarketFeed(), getCollection()]);
      checkedAt = new Date(data.checkedAt);
      if (!itemsById.size || !Number.isFinite(+checkedAt)) throw new Error('Collection data unavailable');
      market = summarizeMarket(data, itemsById, traitCounts);
      const selectedClass = filter.value;
      filter.replaceChildren(new Option('All classes', ''));
      for (const className of [...market.floorsByClass.keys()].sort()) filter.add(new Option(className, className));
      if (market.floorsByClass.has(selectedClass)) filter.value = selectedClass;
      lastLoaded = +checkedAt;
      controls.hidden = false;
      render({ targetId: section.hidden ? null : requestedAsset });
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
    render({ start: firstNew });
    cards.children[firstNew]?.querySelector('button')?.focus();
  };
  return function openMarket(targetId) {
    requestedAsset = targetId;
    if (market && !loading && Date.now() - lastLoaded < 300_000) {
      if (requestedAsset) render({ targetId: requestedAsset });
      return;
    }
    load();
  };
}
