import { rarityBandFor } from './analytics.js';
import { COLLECTION_SIZE } from './contracts.js';
import { collection } from './data.js';
import { fetchMarketFeed, formatAda, getCollectionTraitRanks, getMarketSummary } from './market.js';
import { createMarketCardFields } from './market-view.js';
import { fetchValidatedImage, resolveIpfsImageUrl, titanImageKey } from './media.js';

const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const checkedAt = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function externalLink(text, url, className) {
  const link = node('a', text, className);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function factsRow(label, value, share) {
  const row = node('div', undefined, 'titan-fact');
  const detail = node('dd', undefined);
  detail.append(node('span', value));
  if (share != null) {
    const band = rarityBandFor(share * 100);
    const frequency = node('span', undefined, 'titan-trait-frequency');
    frequency.append(node('small', percent.format(share), `is-${band}`),
      node('span', band, `rarity-pill is-${band}`));
    detail.append(frequency);
  }
  row.append(node('dt', label), detail);
  return row;
}

function renderTraits(panel, item, traitCounts, total) {
  const list = node('dl', undefined, 'titan-facts');
  const { Class, House, ...traits } = item.traits;
  for (const [category, value] of Object.entries({ Class, House, ...traits })) {
    if (!value) continue;
    const count = traitCounts[category]?.[value];
    list.append(factsRow(category, value, count && total ? count / total : null));
  }
  panel.append(list);
}

function portrait(item, makeImage, mediaConfig, tablist) {
  const visual = node('div', undefined, 'titan-detail-visual');
  const media = node('div', undefined, 'titan-detail-art-meta');
  media.append(tablist);
  visual.append(makeImage(item), media);
  let identity;
  try {
    identity = resolveIpfsImageUrl(item, mediaConfig);
  } catch {
    return visual;
  }
  const download = node('button', 'Download artwork', 'titan-detail-action');
  download.type = 'button';
  const state = node('span', '', 'titan-detail-note');
  state.setAttribute('role', 'status');
  download.onclick = async () => {
    download.disabled = true;
    state.textContent = 'Preparing artwork…';
    try {
      const cacheKey = mediaConfig.useImageCache && titanImageKey(identity, 1200);
      const image = cacheKey
        ? await fetchValidatedImage(`/media/${cacheKey}`).catch(() => fetchValidatedImage(identity.url))
        : await fetchValidatedImage(identity.url);
      const ext = image.contentType === 'image/jpeg' ? 'jpg' : image.contentType.split('/')[1];
      const url = URL.createObjectURL(image.blob);
      const file = node('a');
      file.href = url;
      file.download = `house-of-titans-${item.number ?? identity.cid}.${ext}`;
      visual.append(file);
      file.click();
      file.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      state.textContent = '';
    } catch {
      state.textContent = 'Artwork download unavailable.';
    } finally {
      download.disabled = false;
    }
  };
  media.prepend(download);
  media.append(state);
  return visual;
}

function renderHistory(panel, sales, itemId) {
  if (!sales) {
    panel.replaceChildren(node('p', 'Sales data unavailable.', 'titan-detail-note'));
    return;
  }
  const matches = sales.filter(sale => sale.id === itemId && Number.isFinite(Date.parse(sale.time)))
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time));
  if (!matches.length) {
    panel.replaceChildren(node('p', 'No indexed sales in the past 90 days.', 'titan-detail-note'));
    return;
  }
  const list = node('dl', undefined, 'titan-facts');
  for (const sale of matches) list.append(factsRow(date.format(new Date(sale.time)), formatAda(sale.price)));
  panel.replaceChildren(node('p', 'Indexed sales in the past 90 days', 'titan-detail-note'), list);
}

function disclosure(label, body) {
  const details = node('details', undefined, 'titan-detail-disclosure');
  details.append(node('summary', label), body);
  return details;
}

function animateFromCard(dialog, card) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const from = card.getBoundingClientRect();
  const to = dialog.getBoundingClientRect();
  const x = from.left + from.width / 2 - to.left - to.width / 2;
  const y = from.top + from.height / 2 - to.top - to.height / 2;
  const scale = Math.min(from.width / to.width, from.height / to.height, 1);
  return dialog.animate([
    { transform: `translate(${x}px, ${y}px) perspective(1400px) rotateY(-360deg) scale(${scale})`, opacity: .78 },
    { transform: 'translate(0px, 0px) perspective(1400px) rotateY(0deg) scale(1)', opacity: 1 },
  ], { duration: 640, easing: 'cubic-bezier(.2, .6, .3, 1)' });
}

export function mountTitanDetail({ getCollection, makeImage, mediaConfig }) {
  const dialog = document.querySelector('#detail');
  const content = dialog.querySelector('#detail-content');
  const close = dialog.querySelector('#close-detail');
  let opening;
  close.onclick = () => dialog.close();
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };

  return function showDetail(item, { fromCard, listing } = {}) {
    opening?.cancel();
    const { itemsById, traitCounts } = getCollection();
    const identity = node('div', undefined, 'titan-detail-identity');
    const heading = node('div');
    const title = node('h2', item.number ? `#${item.number} ${item.name}` : item.name);
    title.id = 'detail-title';
    if (item.traits.Class) heading.append(node('p', item.traits.Class, 'titan-detail-class'));
    heading.append(title);
    const assetName = item.id.slice(collection.policyId.length);
    const wayup = externalLink('Titan on Wayup', `${collection.sourceUrl}/asset/${encodeURIComponent(assetName)}`, 'titan-detail-action');
    identity.append(heading, wayup);

    const info = node('div', undefined, 'titan-detail-info');
    const tablist = node('div', undefined, 'titan-detail-tabs');
    tablist.setAttribute('role', 'tablist');
    tablist.setAttribute('aria-label', 'Titan card view');
    const tabs = ['Market', 'Traits'].map((label, index) => {
      const tab = node('button', label, 'titan-detail-action');
      const panel = node('section', undefined, 'titan-detail-panel');
      tab.id = `titan-detail-tab-${index}`;
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      panel.id = `titan-detail-panel-${index}`;
      panel.tabIndex = 0;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      tab.setAttribute('aria-controls', panel.id);
      tab.onclick = () => selectTab(index, true);
      return { tab, panel };
    });
    const [marketPanel, traits] = tabs.map(({ panel }) => panel);
    const marketCard = node('div', undefined, 'titan-detail-market-card');
    const marketStatus = node('p', '', 'titan-detail-note');
    marketStatus.setAttribute('role', 'status');
    const history = node('div');
    history.append(node('p', 'Checking sales…', 'titan-detail-note'));
    marketPanel.append(marketStatus, marketCard, disclosure('Sale history', history));

    const listingStatus = node('div', undefined, 'titan-listing-state');
    listingStatus.setAttribute('aria-live', 'polite');
    const price = node('strong', listing ? formatAda(listing.entry.price) : 'Checking listings…');
    const listingNote = node('p', '', 'titan-detail-note');
    listingStatus.append(price, listingNote);
    traits.append(listingStatus);
    renderTraits(traits, item, traitCounts, itemsById.size);
    const uniqueness = node('div');
    const uniquenessDetails = disclosure('Uniqueness', uniqueness);
    uniquenessDetails.ontoggle = () => {
      if (!uniquenessDetails.open || uniqueness.childNodes.length) return;
      const score = getCollectionTraitRanks(itemsById, traitCounts)?.get(item.id);
      if (!score) {
        uniqueness.append(node('p', 'Uniqueness unavailable.', 'titan-detail-note'));
        return;
      }
      const facts = node('dl', undefined, 'titan-facts');
      facts.append(factsRow('Uniqueness', percent.format(score.shareWithLowerScore)),
        factsRow('Collection trait rank', `#${score.rank.toLocaleString()} of ${COLLECTION_SIZE.toLocaleString()}`));
      uniqueness.append(facts, node('p', 'Uniqueness compares the average rarity of the Titan’s artwork traits with the collection.', 'titan-detail-note'));
    };
    traits.append(uniquenessDetails);

    let feed;
    let activeListing = listing?.entry;
    let marketMessage = 'Checking listings…';
    let renderedEntry;
    let activeIndex = -1;
    let flip;

    function renderMarketCard() {
      const market = activeListing && (feed ? getMarketSummary(feed, itemsById, traitCounts) : listing?.market);
      const entry = market?.entries.find(row => row.id === item.id);
      marketStatus.hidden = Boolean(entry);
      marketStatus.textContent = entry ? '' : marketMessage;
      if (renderedEntry === entry) return;
      renderedEntry = entry;
      if (entry) {
        const { price, benchmarks, stats, highlights } = createMarketCardFields(entry, market);
        marketCard.replaceChildren(price, benchmarks, stats, highlights);
      } else {
        marketCard.replaceChildren();
      }
    }

    function selectTab(index, animate = false) {
      if (index === activeIndex) return;
      const direction = index > activeIndex ? 1 : -1;
      activeIndex = index;
      tabs.forEach(({ tab, panel }, position) => {
        tab.tabIndex = position === index ? 0 : -1;
        tab.setAttribute('aria-selected', String(position === index));
        panel.hidden = position !== index;
      });
      if (index === 0) renderMarketCard();
      flip?.cancel();
      if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        flip = info.animate([
          { transform: `perspective(1100px) rotateY(${direction * 52}deg)`, opacity: .65 },
          { transform: 'perspective(1100px) rotateY(0deg)', opacity: 1 },
        ], { duration: 310, easing: 'ease-out' });
      }
    }

    tablist.onkeydown = event => {
      const index = tabs.findIndex(({ tab }) => tab === event.target);
      if (index < 0) return;
      const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      selectTab(next, true);
      tabs[next].tab.focus();
    };
    tablist.append(...tabs.map(({ tab }) => tab));
    info.append(marketPanel, traits);
    selectTab(listing ? 0 : 1);
    content.replaceChildren(identity, portrait(item, makeImage, mediaConfig, tablist), info);
    dialog.scrollTop = 0;
    dialog.showModal();
    close.focus({ preventScroll: true });
    opening = fromCard ? animateFromCard(dialog, fromCard) : null;

    fetchMarketFeed().then(data => {
      if (!dialog.open || !content.contains(info)) return;
      feed = data;
      activeListing = feed.listings.find(entry => entry.id === item.id);
      marketMessage = 'No active listing';
      price.textContent = activeListing ? formatAda(activeListing.price) : marketMessage;
      const checked = checkedAt.format(new Date(feed.checkedAt));
      listingNote.textContent = activeListing ? `Listed · Checked ${checked}` : `Checked ${checked} · Realtap`;
      if (activeListing?.rank) listingNote.append(node('span', ` · Realtap rarity rank #${activeListing.rank.toLocaleString()}`));
      renderHistory(history, feed.sales, item.id);
      if (activeIndex === 0) renderMarketCard();
    }).catch(() => {
      if (!dialog.open || !content.contains(info)) return;
      marketMessage = 'Listing data unavailable';
      if (!activeListing) price.textContent = marketMessage;
      renderHistory(history, null, item.id);
      if (activeIndex === 0) renderMarketCard();
    });
  };
}
