import { COLLECTION_SIZE } from './contracts.js';

export const STORIES_PER_VOLUME = 250;

const openingStories = {
  1: {
    title: 'The Last Bell at Bourbon Gate',
    paragraphs: [
      'Edward North was on the midnight watch when the bell at the House of Bourbon cracked. He kept the hour by drawing the flat of his curved blade along the iron gate. The sound carried down the lane, where the bakers heard it through their shutters and began lighting their ovens.',
      'When the bell was repaired, the bakers asked Edward to ring the gate once more. He turned up the collar of his officer’s uniform and obliged. They left a loaf on his post the next morning. It became a habit on both sides.',
    ],
  },
  2: {
    title: 'The Star in His Hands',
    paragraphs: [
      'Gotthard kept his blindfold tied even in the dark of Bourbon’s observatory. His crystalline skin held the light of every star he had looked upon, and he could summon it with a turn of his wrist. When rain ruined the House’s oldest star chart, he offered to draw it again from memory.',
      'He asked an apprentice to lay a clean sheet beneath his hands and mark the lights as they appeared. She counted one more than the old chart had shown. Gotthard handed her a telescope and asked her to check. By dawn, the new star had her name.',
    ],
  },
};

export function hasTitanStory(number) {
  return Number.isInteger(number) && number >= 1 && number <= COLLECTION_SIZE;
}

export async function loadTitanStory(number) {
  if (!hasTitanStory(number)) return null;
  if (openingStories[number]) return openingStories[number];
  const index = number - 1;
  const volume = Math.floor(index / STORIES_PER_VOLUME) + 1;
  const { default: entries } = await import(`./stories/volume-${volume}.js`);
  const [title, ...paragraphs] = entries[index % STORIES_PER_VOLUME];
  return { title, paragraphs };
}
