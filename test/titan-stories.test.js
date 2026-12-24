import assert from 'node:assert/strict';
import test from 'node:test';
import { COLLECTION_SIZE } from '../src/contracts.js';
import { hasTitanStory, loadTitanStory } from '../src/titan-stories.js';

test('every Titan opens a complete story with a distinct title and text', async () => {
  const numbers = Array.from({ length: COLLECTION_SIZE }, (_, index) => index + 1);
  assert.ok(numbers.every(hasTitanStory));
  const stories = await Promise.all(numbers.map(loadTitanStory));
  assert.equal(stories[0].title, 'The Last Bell at Bourbon Gate');
  assert.equal(stories[1].title, 'The Star in His Hands');
  assert.match(stories[100].paragraphs.join(' '), /Joaquín/);
  assert.equal(new Set(stories.map(story => story.title)).size, COLLECTION_SIZE);
  assert.equal(new Set(stories.map(story => story.paragraphs.join('\n'))).size, COLLECTION_SIZE);
  for (const story of stories) {
    assert.equal(story.paragraphs.length, 2);
    for (const paragraph of story.paragraphs) {
      assert.ok(paragraph.trim().length);
      assert.doesNotMatch(paragraph, /@(?:name|place|house|mark)\b/);
    }
  }
});

test('invalid card numbers have no story', async () => {
  for (const number of [null, undefined, '1', 0, 1.5, COLLECTION_SIZE + 1]) {
    assert.equal(hasTitanStory(number), false);
    assert.equal(await loadTitanStory(number), null);
  }
});
