import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { COLLECTION_SIZE } from '../src/contracts.js';
import { getTitanHouse } from '../src/house-roster.js';
import { STORIES_PER_VOLUME } from '../src/titan-stories.js';
import { SCENES } from './titan-story-scenes.mjs';

const housePlaces = {
  apollo: ['Laurel Gate', 'Dawn Court', 'Sunlit Rookery'],
  atlas: ['Pillar Walk', 'High Survey', 'Founders’ Yard'],
  bearsden: ['Pine Hold', 'Furriers’ Court', 'Bear Gate'],
  bourbon: ['Bourbon Gate', 'Copper Cellars', 'Gilded Quay'],
  brownstone: ['Stonecourt', 'Masons’ Walk', 'Ochre Yard'],
  clay: ['Kiln Court', 'Wetbank Road', 'Potters’ Yard'],
  'da-vinci': ['Drafting Hall', 'Brass Workshop', 'Garden of Measures'],
  gaia: ['Green Stair', 'Seedkeepers’ Hall', 'Ash Grove'],
  'golden-pegi': ['Sparrow Court', 'Saffron Roofs', 'Glazed Aviary'],
  kraken: ['Salt Gate', 'Ink Quay', 'Deepwater Steps'],
  oceanus: ['Tidal Court', 'Coral Arcade', 'Long Basin'],
  odin: ['Raven Walk', 'Rune Court', 'Northern Hearth'],
  pepe: ['Reed Market', 'Green Arcade', 'Pond Gate'],
  primates: ['Canopy Court', 'Vine Walk', 'Hanging Market'],
  prometheus: ['Ember Hall', 'Chain Yard', 'Firekeepers’ Steps'],
  shadowfall: ['Dusk Arcade', 'Last Lantern', 'Grey Stair'],
  'silver-lily': ['Lily Court', 'Moon Garden', 'Silver Conservatory'],
  sterling: ['Mint Yard', 'White Vault', 'Weighhouse'],
  undead: ['Bone Gate', 'Candle Court', 'Quiet Ossuary'],
  wisdom: ['Echo Library', 'Scribes’ Walk', 'Counting Room'],
  unaffiliated: ['Wayfarers’ Gate', 'Ash Causeway', 'Free Market', 'Common Stair'],
};

const marks = {
  Special: {
    Magic: 'the stray sparks around their hands',
    Smoke: 'the ribbon of smoke at their shoulder',
    'Sakura Flowers': 'the drifting sakura petals around them',
    'Spirit Dragon': 'the outline of their spirit dragon',
  },
  Eyes: {
    Blindfold: 'their tightly knotted blindfold',
    'Laser Eyes': 'the eerie light in their eyes',
    'Circle Frames': 'their round spectacles',
    'Circle Shades': 'their round shades',
    'Pixel Glasses': 'their angular pixel lenses',
    'Eye Patch': 'their eyepatch',
    'Acid Glasses': 'their acid-bright glasses',
    Shades: 'their dark shades',
    VR: 'their luminous visor',
    'Smile Ray': 'the bright arc crossing their eyes',
  },
  Hand: {
    Balance: 'the little scales at their side',
    Eagle: 'their sharp-eyed eagle',
    Skull: 'the skull they carried',
    Snake: 'the serpent in their care',
    'Time Stop': 'their peculiar habit of coming to a halt a heartbeat early',
    Diamond: 'the diamond catching the light in their hand',
    Whiskey: 'their whiskey glass',
    Kon: 'their little Kon companion',
    'Energy Ball': 'the bead of energy turning above their palm',
    Wand: 'their wand',
    Cane: 'their cane',
  },
  Back: {
    Wings: 'their folded wings',
    'Dark Wings': 'their dark wings',
    'Steel Wings': 'their steel wings',
    'Curved Blade': 'the curved blade at their back',
    Katana: 'the long sheath of their katana',
    'Necromancy Staff': 'their old necromancy staff',
    'Wizard Staff': 'their wizard’s staff',
    'Skull Hammer': 'their skull-headed hammer',
    'Skull Wand': 'the carved skull on their wand',
    'Royal Sword': 'the royal sword they carried',
    'Spartan Sword': 'their Spartan sword',
    'Reaper Scythe': 'their unmistakable scythe',
  },
  Skin: {
    Galaxy: 'the pinpoint stars in their skin',
    Crystalline: 'the facets of their crystalline skin',
    Stitched: 'the seams in their stitched skin',
    Headless: 'the empty space above their collar',
    'Tattooed Human': 'the visible edges of their tattoos',
    'Dark Elf': 'their dark elven features',
    'Moon Elf': 'their moon-pale elven features',
    'Wood Elf': 'their wood-elven features',
    'Aquatic Elf': 'their unmistakably aquatic features',
    'Translucid Skeleton': 'the bones visible beneath their translucent skin',
    'Green Zombie': 'their unmistakably green complexion',
    'Purple Zombie': 'their purple complexion',
    'Smoke Head': 'the smoke where their face should be',
    'Cyber Skeleton': 'the metalwork of their cyber skeleton',
    'Cat Head': 'their sharp feline ears',
  },
  Face: {
    'Fox Mask': 'their fox mask',
    'Fox Mask Cracked': 'the crack across their fox mask',
    'Skull Gas Mask': 'their skull-faced respirator',
    'Ronin Mask': 'their ronin mask',
    'Immortal Mask': 'their pale Immortal mask',
    'Anonymous Red': 'their red Anonymous mask',
    Anonymous: 'their Anonymous mask',
    Scarred: 'the scars across their face',
    'Stare Orange': 'their vivid orange stare',
    'Stare Blue': 'their vivid blue stare',
    Winking: 'their familiar wink',
    'Side-eye': 'their famously skeptical glance',
    'At Peace': 'their unhurried expression',
  },
  Head: {
    'Burning Crown': 'the flame at the points of their crown',
    'Skull Crown': 'their crown of bone',
    'Skull Candle': 'the candle at their brow',
    'Odin Helmet': 'their Odin helmet',
    'Spartan Helmet': 'their Spartan helmet',
    'Bear Pelt': 'their bear pelt',
    'Wizard Hat': 'their wizard hat',
    'Legacy Wizard Hat': 'their old wizard hat',
    Cornrows: 'their close-set cornrows',
    Snow: 'the snow-white sweep of their hair',
    Elvish: 'their distinctive elvish features',
    'Rat Cut': 'their uneven rat cut',
    Pink: 'their pink hair',
    Fedora: 'their familiar fedora',
    'Top Hat': 'their top hat',
    'Flat Cap': 'their flat cap',
    'Titan Beret Blue': 'their blue Titan beret',
    'Titan Beret Green': 'their green Titan beret',
    'Man Bun Brown': 'their tightly knotted brown hair',
    'Mullet Black': 'their black mullet',
    'Mullet Brown': 'their brown mullet',
    Beanie: 'their knitted beanie',
  },
};

const classTones = {
  Military: ['Battle', 'Adventure', 'Voyage'],
  Mystic: ['Magic', 'Mystery', 'Eerie'],
  Royal: ['Intrigue', 'Battle', 'Humor'],
  Titan: ['Intrigue', 'Magic', 'Battle'],
  Townsfolk: ['Craft', 'Humor', 'Quiet', 'Mystery'],
  Peasant: ['Quiet', 'Craft', 'Humor', 'Adventure'],
};

const portraitLines = {
  Battle: [
    'A runner picked out @name by @mark and stayed close.',
    'In the rush of bodies, @mark gave away @name’s position before anyone could shout a name.',
    'The youngest guard spotted @mark and exhaled. @name had arrived.',
    'There was a moment when the only sign of @name in the confusion was @mark.',
  ],
  Humor: [
    'A clerk trying to record @name’s arrival got as far as a sketch of @mark and ran out of margin.',
    'Years later, an actor playing @name was judged entirely on whether they got @mark right.',
    'A bystander recognized @name by @mark and settled in to see what would happen.',
    'One witness was adamant about @mark and for that reason gave @name an unearned reputation for punctuality.',
  ],
  Strange: [
    'Someone recognized @name by @mark and found it strangely reassuring to know that one thing was as it ought to be.',
    'The first witness would remember @mark, even after forgetting how @name got there.',
    'The sight of @mark told one frightened onlooker that @name was still within reach.',
    'In one account, all the usual details blurred out except @mark. @name would never say whether that was significant.',
  ],
  Journey: [
    'At a count of the party, someone spotted @mark and called @name present before reaching that name on the list.',
    'One traveler knew to look for @mark when they needed to catch @name’s attention.',
    'The person nearest @name remembered @mark long after the details of the journey began to run together.',
    'There would be a sketch of @mark beside @name’s name in a fellow traveler’s journal. Everything on the next page had to be crossed out.',
  ],
  Local: [
    'A neighbor saw @mark, recognized @name, and came over to lend a hand.',
    'Someone making a sketch of @name managed to get @mark right before having to put away the paper.',
    'A child spotted @mark and briefly forgot the errand that had brought them there. @name knew better than to hurry them along.',
    'People would remember this as the day of @mark, though @name always told it differently.',
  ],
};

function prng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function shuffled(values, random) {
  const copy = [...values];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

const pick = (values, random) => values[Math.floor(random() * values.length)];

function template(text, context) {
  return text.replace(/@(name|place|house|mark)\b/g, (_, token) => context[token]);
}

function storyName(displayName) {
  let name = displayName?.trim();
  if (/^0x(?:[\da-f]{2})+$/i.test(name)) {
    const decoded = Buffer.from(name.slice(2), 'hex').toString('utf8');
    if (/^\p{L}[^\p{C}\uFFFD]*$/u.test(decoded)) name = decoded;
  }
  if (!name || /^(?:0x[\da-f]+|\d+|houseoftitans\d+|Titan #\d+)$/i.test(name)) return 'Wayfarer';
  return name.normalize().replace(/\s+/g, ' ');
}

function identifyCharacter(asset, random) {
  const traits = Object.fromEntries(asset.traits.map(({ category, value }) => [category, value]));
  const house = getTitanHouse(asset.number);
  const places = housePlaces[house?.slug ?? 'unaffiliated'];
  assert.ok(places, 'Missing creative locations for a recorded house');
  const place = 'the ' + pick(places, random);
  const name = storyName(asset.displayName);
  const specificMarks = Object.entries(marks).flatMap(([category, values]) => {
    const detail = values[traits[category]];
    return detail ? [detail] : [];
  });
  const outfit = traits.Outfit && !/^none$/i.test(traits.Outfit)
    ? `the ${traits.Outfit.toLowerCase()} outfit they wore` : null;
  const otherMarks = [outfit].filter(Boolean);
  const strength = specificMarks.length && random() < .7 ? specificMarks : [...specificMarks, ...otherMarks];
  const mark = strength.length ? pick(strength, random) : 'their familiar silhouette';
  return { name, place, house: house ? 'the ' + house.name : 'the Fortress', mark, traits };
}

function deckFor(scene, index) {
  const arcs = scene.openings.flatMap((opening, first) => scene.turns.flatMap((turn, middle) =>
    scene.endings.map((ending, last) => ({ opening, turn, ending, first, middle, last }))));
  return { scene, arcs: shuffled(arcs, prng(78421 + index * 103)), capacity: arcs.length };
}

const decks = SCENES.map(deckFor);
const assignedArcs = new Set();
const titles = new Set();

function selectDeck(character, random) {
  const preferred = new Set(classTones[character.traits.Class] ?? []);
  if (character.traits.Special && !/^none$/i.test(character.traits.Special)) preferred.add('Magic');
  if (/(?:zombie|skeleton|headless|demon)/i.test(character.traits.Skin ?? '')) preferred.add('Eerie');
  if (/(?:admiral|aquatic)/i.test([character.traits.Skin, character.traits.Outfit].join(' '))) preferred.add('Voyage');
  let best;
  let bestScore = -Infinity;
  for (const [index, deck] of decks.entries()) {
    if (!deck.arcs.length) continue;
    const score = random() + (preferred.has(deck.scene.tone) ? .41 : 0) + .58 * deck.arcs.length / deck.capacity;
    if (score > bestScore) {
      best = index;
      bestScore = score;
    }
  }
  assert.notEqual(best, undefined, 'Ran out of distinct narrative arcs');
  return best;
}

function storyFor(asset) {
  const random = prng(112358 + Math.imul(asset.number, 2654435761));
  const character = identifyCharacter(asset, random);
  const deckIndex = selectDeck(character, random);
  const deck = decks[deckIndex];
  const { opening, turn, ending, first, middle, last } = deck.arcs.pop();
  const arc = [deckIndex, first, middle, last].join('/');
  assert.ok(!assignedArcs.has(arc), 'Repeated narrative arc');
  assignedArcs.add(arc);

  const [openingTitle, openingText] = opening;
  const [turnTitle, turnText] = turn;
  const [endingTitle, endingText] = ending;
  const title = [
    `${openingTitle} at ${character.place}`,
    `${openingTitle} and ${turnTitle}`,
    `${openingTitle} and ${endingTitle} at ${character.place}`,
    `${openingTitle} at ${character.place} with ${turnTitle}`,
    `${openingTitle} and ${turnTitle}, then ${endingTitle}`,
  ].find(candidate => !titles.has(candidate));
  assert.ok(title, 'Could not find a distinct title for ' + asset.number);
  titles.add(title);

  const family = ({
    Battle: 'Battle', Humor: 'Humor', Mystery: 'Strange', Magic: 'Strange',
    Eerie: 'Strange', Adventure: 'Journey', Voyage: 'Journey',
  })[deck.scene.tone] ?? 'Local';
  const portrait = pick(portraitLines[family], random);
  const openingParagraph = template(openingText + ' ' + portrait, character);
  const endParagraph = template(turnText + ' ' + endingText, character);
  assert.ok(!/@(?:name|place|house|mark)\b/.test(openingParagraph + endParagraph));
  return [title, openingParagraph, endParagraph];
}

const workspace = resolve(import.meta.dirname, '..');
const snapshotDirectory = resolve(workspace, '.data/publication-story8/r2');
const readJson = async path => JSON.parse(await readFile(path, 'utf8'));
let input = process.argv[2];
if (!input) {
  const pointer = await readJson(join(snapshotDirectory, 'latest.json'));
  const manifest = await readJson(join(snapshotDirectory, pointer.manifestKey));
  const canonical = manifest.artifacts.find(artifact => artifact.kind === 'canonical');
  assert.ok(canonical, 'The active snapshot has no canonical data');
  input = join(snapshotDirectory, canonical.key);
}
const snapshot = await readJson(resolve(input));
const assets = [...snapshot.assets].sort((a, b) => a.number - b.number);
assert.equal(assets.length, COLLECTION_SIZE);
assets.forEach((asset, index) => assert.equal(asset.number, index + 1, 'Expected every Titan number once'));

const stories = Array(COLLECTION_SIZE).fill(null);
const draftOrder = shuffled(assets.slice(2), prng(29864));
for (const asset of draftOrder) stories[asset.number - 1] = storyFor(asset);

const storyDirectory = resolve(workspace, 'src/stories');
await mkdir(storyDirectory, { recursive: true });
for (let start = 0; start < stories.length; start += STORIES_PER_VOLUME) {
  const volume = Math.floor(start / STORIES_PER_VOLUME) + 1;
  const entries = stories.slice(start, start + STORIES_PER_VOLUME).map(entry => '  ' + JSON.stringify(entry));
  const source = '// Created from scripts/generate-titan-stories.mjs.\nexport default [\n' + entries.join(',\n') + ',\n];\n';
  await writeFile(join(storyDirectory, `volume-${volume}.js`), source);
}

const totals = {};
for (const { scene, capacity, arcs } of decks) totals[scene.tone] = (totals[scene.tone] ?? 0) + capacity - arcs.length;
console.log(JSON.stringify({ snapshot: snapshot.snapshotId, addedStories: assignedArcs.size, tones: totals }));
