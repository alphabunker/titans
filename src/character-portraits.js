import { parseIpfsIdentity } from './media.js';

export function selectCharacterPortraits(highlights, itemAtIndex) {
  const candidates = new Map(highlights.map(highlight => [highlight.key, highlight.matchingOwnedIndexes.flatMap(index => {
    const item = itemAtIndex(index);
    try {
      const { cid, path } = parseIpfsIdentity(item?.imageUri, item?.imageCid);
      return [{ item, image: `${cid}/${path}` }];
    } catch {
      return [];
    }
  })]));
  const ownerByImage = new Map();
  const portraits = new Map();

  function assignPortrait(key, visited) {
    for (const { item, image } of candidates.get(key)) {
      if (visited.has(image)) continue;
      visited.add(image);
      const current = ownerByImage.get(image);
      // Free this portrait by moving its current highlight to a different image.
      if (current !== undefined && !assignPortrait(current, visited)) continue;
      ownerByImage.set(image, key);
      portraits.set(key, item);
      return true;
    }
    return false;
  }

  for (const highlight of highlights) assignPortrait(highlight.key, new Set());
  return portraits;
}
