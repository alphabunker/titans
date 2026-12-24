import { rarityBandFor } from './analytics.js';
import { COLLECTION_SIZE } from './contracts.js';
import { collection } from './data.js';
import { fetchMarketFeed, formatAda, rankTraitUniqueness } from './market.js';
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

function factsRow(label, value, note, noteClass) {
  const row = node('div', undefined, 'titan-fact');
  const detail = node('dd', undefined);
  detail.append(node('span', value));
  if (note) detail.append(node('small', note, noteClass));
  row.append(node('dt', label), detail);
  return row;
}

function renderTraits(panel, item, traitCounts, total) {
  const list = node('dl', undefined, 'titan-facts');
  const { Class, House, ...traits } = item.traits;
  for (const [category, value] of Object.entries({ Class, House, ...traits })) {
    if (!value) continue;
    const count = traitCounts[category]?.[value];
    const share = count && total ? count / total : null;
    list.append(factsRow(category, value, share === null ? null : percent.format(share),
      share === null ? null : `is-${rarityBandFor(share * 100)}`));
  }
  panel.append(list);
}

function portrait(item, makeImage, mediaConfig) {
  const visual = node('div', undefined, 'titan-detail-visual');
  visual.append(makeImage(item));
  const source = node('p', `${item.metadataStandard} · ${item.source.provider} · ${date.format(new Date(item.source.retrievedAt))}`, 'titan-detail-note');
  const media = node('div', undefined, 'titan-detail-art-meta');
  media.append(source);

  let identity;
  try {
    identity = resolveIpfsImageUrl(item, mediaConfig);
  } catch {
    visual.append(media);
    return visual;
  }
  const original = externalLink('Original on IPFS', identity.url);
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
  media.append(download, original, state);
  visual.append(media);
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

export function mountTitanDetail({ getCollection, makeImage, makeSaveButton, mediaConfig }) {
  const dialog = document.querySelector('#detail');
  const content = dialog.querySelector('#detail-content');
  const close = dialog.querySelector('#close-detail');
  let rankedCollection;
  let ranks;
  close.onclick = () => dialog.close();
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };

  return function showDetail(item) {
    const { itemsById, traitCounts } = getCollection();
    const identity = node('div', undefined, 'titan-detail-identity');
    const title = node('h2', item.number ? `#${item.number} ${item.name}` : item.name);
    title.id = 'detail-title';
    if (item.traits.Class) identity.append(node('p', item.traits.Class, 'titan-detail-class'));
    identity.append(title);

    const info = node('div', undefined, 'titan-detail-info');
    const summary = node('div', undefined, 'titan-detail-summary');
    const listing = node('div', undefined, 'titan-listing-state');
    listing.setAttribute('aria-live', 'polite');
    const price = node('strong', 'Checking listings…');
    const listingNote = node('p', '', 'titan-detail-note');
    listing.append(price, listingNote);
    const actions = node('div', undefined, 'titan-detail-actions');
    const assetName = item.id.slice(collection.policyId.length);
    actions.append(externalLink('Titan on Wayup', `${collection.sourceUrl}/asset/${encodeURIComponent(assetName)}`, 'titan-detail-action'), makeSaveButton(item));
    summary.append(listing, actions);

    const tablist = node('div', undefined, 'titan-detail-tabs');
    tablist.setAttribute('role', 'tablist');
    tablist.setAttribute('aria-label', 'Titan details');
    const tabs = ['Traits', 'Uniqueness', 'History'].map((label, index) => {
      const tab = node('button', label);
      const panel = node('section', undefined, 'titan-detail-panel');
      tab.id = `titan-detail-tab-${index}`;
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      panel.id = `titan-detail-panel-${index}`;
      panel.tabIndex = 0;
      panel.setAttribute('role', 'tabpanel');
      panel.setAttribute('aria-labelledby', tab.id);
      tab.setAttribute('aria-controls', panel.id);
      tab.onclick = () => selectTab(index);
      return { tab, panel };
    });
    const [traits, uniqueness, history] = tabs.map(({ panel }) => panel);
    renderTraits(traits, item, traitCounts, itemsById.size);
    history.append(node('p', 'Checking sales…', 'titan-detail-note'));

    function selectTab(index) {
      tabs.forEach(({ tab, panel }, position) => {
        tab.tabIndex = position === index ? 0 : -1;
        tab.setAttribute('aria-selected', String(position === index));
        panel.hidden = position !== index;
      });
      if (index !== 1 || uniqueness.childNodes.length) return;
      if (rankedCollection !== itemsById) {
        ranks = itemsById.size === COLLECTION_SIZE ? rankTraitUniqueness(itemsById, traitCounts) : null;
        rankedCollection = itemsById;
      }
      const score = ranks?.get(item.id);
      if (!score) {
        uniqueness.append(node('p', 'Uniqueness unavailable.', 'titan-detail-note'));
        return;
      }
      const facts = node('dl', undefined, 'titan-facts');
      facts.append(factsRow('Uniqueness', percent.format(score.shareWithLowerScore)),
        factsRow('Collection trait rank', `#${score.rank.toLocaleString()} of ${COLLECTION_SIZE.toLocaleString()}`));
      uniqueness.append(facts, node('p', 'Uniqueness compares the average rarity of the Titan’s artwork traits with the collection.', 'titan-detail-note'));
    }

    tablist.onkeydown = event => {
      const index = tabs.findIndex(({ tab }) => tab === event.target);
      if (index < 0) return;
      const next = { ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined) return;
      event.preventDefault();
      selectTab(next);
      tabs[next].tab.focus();
    };
    tablist.append(...tabs.map(({ tab }) => tab));
    selectTab(0);
    info.append(summary, tablist, traits, uniqueness, history);
    content.replaceChildren(identity, portrait(item, makeImage, mediaConfig), info);
    dialog.scrollTop = 0;
    dialog.showModal();
    close.focus({ preventScroll: true });

    fetchMarketFeed().then(feed => {
      const active = feed.listings.find(entry => entry.id === item.id);
      price.textContent = active ? formatAda(active.price) : 'No active listing';
      const checked = checkedAt.format(new Date(feed.checkedAt));
      listingNote.textContent = active ? `Listed · Checked ${checked}` : `Checked ${checked} · Realtap`;
      if (active?.rank) listingNote.append(node('span', ` · Realtap rarity rank #${active.rank.toLocaleString()}`));
      renderHistory(history, feed.sales, item.id);
    }).catch(() => {
      price.textContent = 'Listing data unavailable';
      renderHistory(history, null, item.id);
    });
  };
}
