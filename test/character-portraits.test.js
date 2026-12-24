import assert from 'node:assert/strict';
import test from 'node:test';
import { selectCharacterPortraits } from '../src/character-portraits.js';

const cid = letter => `b${letter.repeat(30)}`;
const items = [
  { number: 1, imageCid: cid('a') },
  { number: 2, imageUri: `ipfs://${cid('a')}` },
  { number: 3, imageCid: cid('b') },
  { number: 4, imageCid: cid('c') },
];
const pick = highlights => selectCharacterPortraits(highlights, index => items[index]);

test('character highlights can reassign portraits so each uses distinct artwork', () => {
  const portraits = pick([
    { key: 'eyes', matchingOwnedIndexes: [0, 2] },
    { key: 'outfit', matchingOwnedIndexes: [1] },
    { key: 'face', matchingOwnedIndexes: [2, 3] },
  ]);
  assert.equal(portraits.get('eyes'), items[2]);
  assert.equal(portraits.get('outfit'), items[1]);
  assert.equal(portraits.get('face'), items[3]);
});

test('when portraits are scarce, earlier highlights keep the artwork they can use', () => {
  const portraits = pick([
    { key: 'eyes', matchingOwnedIndexes: [9, 0] },
    { key: 'outfit', matchingOwnedIndexes: [1] },
  ]);
  assert.deepEqual([...portraits], [['eyes', items[0]]]);
});
