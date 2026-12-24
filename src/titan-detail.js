import { rarityBandFor } from './analytics.js';
import { animateCardOpen } from './card-dialog.js';
import { COLLECTION_SIZE } from './contracts.js';
import { collection } from './data.js';
import { getTitanHouse } from './house-roster.js';
import { fetchMarketFeed, formatAda, getCollectionTraitRanks } from './market.js';
import { fetchValidatedImage, resolveIpfsImageUrl, titanImageKey } from './media.js';
import { hasTitanStory, loadTitanStory } from './titan-stories.js';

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

function portrait(item, makeImage, mediaConfig, { house, wayup }) {
  const visual = node('div', undefined, 'titan-detail-visual');
  const media = node('div', undefined, 'titan-detail-art-meta');
  visual.append(makeImage(item));
  if (house) {
    const nameplate = node('p', house.name, 'titan-detail-house-name');
    nameplate.style.setProperty('--house-name-length', String(house.name.length));
    visual.append(nameplate);
  }
  visual.append(media);
  if (wayup) media.append(wayup);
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

function renderAdditionalDetails(info, item, collectionCard, itemsById, traitCounts) {
  if (collectionCard) {
    if (hasTitanStory(item.number)) {
      const body = node('div', undefined, 'titan-detail-story');
      const details = disclosure('Story', body);
      details.ontoggle = async () => {
        if (!details.open || body.childNodes.length) return;
        const status = node('p', 'Opening the story…', 'titan-detail-note');
        status.setAttribute('role', 'status');
        body.append(status);
        try {
          const story = await loadTitanStory(item.number);
          body.replaceChildren(node('h3', story.title), ...story.paragraphs.map(text => node('p', text)));
        } catch {
          status.textContent = 'The story could not load.';
        }
      };
      info.append(details);
    }
    return null;
  }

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
  const history = node('div');
  history.append(node('p', 'Checking sales…', 'titan-detail-note'));
  info.append(uniquenessDetails, disclosure('Sale history', history));
  return history;
}

export function mountTitanDetail({ getCollection, makeImage, mediaConfig }) {
  const dialog = document.querySelector('#detail');
  const content = dialog.querySelector('#detail-content');
  const close = dialog.querySelector('#close-detail');
  let opening;
  close.onclick = () => dialog.close();
  dialog.onclick = event => { if (event.target === dialog) dialog.close(); };

  return function showDetail(item, { fromCard, collectionCard = false } = {}) {
    const from = fromCard?.getBoundingClientRect();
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
    identity.append(heading);
    if (!collectionCard) identity.append(wayup);
    const house = collectionCard ? getTitanHouse(item.number) : null;
    if (house) {
      const crest = node('img', undefined, 'titan-detail-crest');
      crest.src = `/src/assets/houses/${house.slug}.webp`;
      crest.alt = '';
      identity.classList.add('has-crest');
      identity.append(crest);
    }

    const info = node('div', undefined, 'titan-detail-info');
    const listingStatus = node('div', undefined, 'titan-listing-state');
    listingStatus.setAttribute('aria-live', 'polite');
    const price = node('strong', 'Checking listings…');
    const listingNote = node('p', '', 'titan-detail-note');
    listingStatus.append(price, listingNote);
    info.append(listingStatus);
    renderTraits(info, item, traitCounts, itemsById.size);
    const history = renderAdditionalDetails(info, item, collectionCard, itemsById, traitCounts);

    content.replaceChildren(identity, portrait(item, makeImage, mediaConfig, { house, wayup: collectionCard ? wayup : null }), info);
    dialog.scrollTop = 0;
    dialog.showModal();
    close.focus({ preventScroll: true });
    opening = animateCardOpen(dialog, from);

    fetchMarketFeed().then(feed => {
      if (!dialog.open || !content.contains(info)) return;
      const activeListing = feed.listings.find(entry => entry.id === item.id);
      price.textContent = activeListing ? formatAda(activeListing.price) : 'No active listing';
      const checked = checkedAt.format(new Date(feed.checkedAt));
      listingNote.textContent = activeListing ? `Listed · Checked ${checked}` : `Checked ${checked} · Realtap`;
      if (activeListing?.rank) listingNote.append(node('span', ` · Realtap rarity rank #${activeListing.rank.toLocaleString()}`));
      if (history) renderHistory(history, feed.sales, item.id);
    }).catch(() => {
      if (!dialog.open || !content.contains(info)) return;
      price.textContent = 'Listing data unavailable';
      if (history) renderHistory(history, null, item.id);
    });
  };
}
