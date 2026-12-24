import { parseIpfsIdentity } from './media.js';

export function portraitKey(item) {
  try {
    const { cid, path } = parseIpfsIdentity(item?.imageUri, item?.imageCid);
    return `${cid}/${path}`;
  } catch {
    return null;
  }
}

// Walk the entire ranking until enough highlights have distinct owned Titans.
// A shared portrait can move to another card only if its old card also gets a match.
export function selectDistinctHighlights(highlights, identityAtIndex, limit = Infinity) {
  const identities = new Map();
  const ownerByImage = new Map();
  const selected = new Map();

  function assignPortrait(highlight, visited) {
    for (const index of highlight.matchingOwnedIndexes) {
      if (!identities.has(index)) identities.set(index, identityAtIndex(index));
      const image = identities.get(index);
      if (image == null || visited.has(image)) continue;
      visited.add(image);
      const current = ownerByImage.get(image);
      if (current !== undefined && !assignPortrait(current, visited)) continue;
      ownerByImage.set(image, highlight);
      selected.set(highlight.key, { ...highlight, representativeIndex: index });
      return true;
    }
    return false;
  }

  for (const highlight of highlights) {
    if (selected.size >= limit) break;
    assignPortrait(highlight, new Set());
  }
  return [...selected.values()];
}

export function selectCharacterPortraits(highlights, itemAtIndex) {
  const selected = selectDistinctHighlights(highlights, index => portraitKey(itemAtIndex(index)));
  return new Map(selected.map(highlight => [highlight.key, itemAtIndex(highlight.representativeIndex)]));
}
