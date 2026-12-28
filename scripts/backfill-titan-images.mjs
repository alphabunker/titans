import { fork } from 'node:child_process';
import { mkdir, open, readFile, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { resolveIpfsImageUrl, titanImageKey } from '../src/media.js';

const { values } = parseArgs({ options: {
  bucket: { type: 'string', default: 'titans-images-preview' },
  input: { type: 'string' },
  offset: { type: 'string', default: '0' },
  directory: { type: 'string', default: '.data/titan-images' },
} });
const offset = Number(values.offset);
if (!values.input || !Number.isSafeInteger(offset) || offset < 0) {
  throw new Error('Usage: node scripts/backfill-titan-images.mjs --input SNAPSHOT.json [--offset COUNT] [--directory PATH] [--bucket NAME]');
}

const snapshot = JSON.parse(await readFile(values.input, 'utf8'));
const imageByCid = new Map(snapshot.assets.map(asset => {
  const image = resolveIpfsImageUrl(asset);
  return [image.cid, image];
}));
const images = [...imageByCid.values()];
if (!images.length || offset > images.length) throw new Error('Invalid snapshot or starting offset');
const directory = resolve(values.directory);
await mkdir(directory, { recursive: true });
const lockPath = join(directory, '.backfill.lock');
const lock = await open(lockPath, 'wx');
const repo = resolve(import.meta.dirname, '..');
const batchSize = 50;
const pauseMs = 3 * 60_000;

function log(message) {
  console.log(`[${new Date().toISOString()}] ${message}`);
}

function run(name, args) {
  return new Promise((resolveExit, reject) => {
    const child = fork(join(import.meta.dirname, name), args, {
      cwd: repo,
      stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    });
    let throttle = null;
    child.on('message', message => { throttle = message; });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (signal) reject(new Error(`${name} interrupted by ${signal}`));
      else resolveExit({ code, throttle });
    });
  });
}

async function upload() {
  const result = await run('upload-titan-images.mjs', ['--directory', directory, '--bucket', values.bucket]);
  if (result.code !== 0) throw new Error('Upload failed. Resume after checking Wrangler access and the log.');
}

function prepare(start, count) {
  return run('prepare-titan-images.mjs', [
    '--input', resolve(values.input), '--output', directory, '--concurrency', '1',
    '--offset', String(start), '--limit', String(count),
  ]);
}

function cooldown(retryAfter, minutes) {
  const requested = /^\d+$/.test(retryAfter ?? '')
    ? Number(retryAfter) * 1000
    : Date.parse(retryAfter) - Date.now();
  return Math.max(minutes * 60_000, Number.isFinite(requested) ? requested : 0);
}

async function processRange(start, count, retrying = false) {
  const end = start + count;
  let cursor = start;
  let blockedIndex = -1;
  let failures = 0;
  while (cursor < end) {
    log(`Processing artworks ${cursor + 1}–${end} of ${images.length}`);
    const { code, throttle } = await prepare(cursor, end - cursor);
    if (![0, 2, 75].includes(code)) throw new Error('Encoder failed before completing the batch.');
    await upload();
    if (code !== 75) {
      if (code === 2) log('Batch uploaded with source gaps.');
      return;
    }
    if (!Number.isInteger(throttle?.index) || throttle.index < cursor || throttle.index >= end) {
      throw new Error('Unable to identify the rate-limited artwork.');
    }
    failures = blockedIndex === throttle.index ? failures + 1 : 1;
    blockedIndex = throttle.index;
    cursor = blockedIndex;
    const wait = cooldown(throttle.retryAfter, failures === 1 ? 5 : 15);
    log(`Gateway returned 429 for artwork ${blockedIndex + 1}. Waiting ${Math.ceil(wait / 60_000)} minutes.`);
    await delay(wait);
    if (failures < 3) continue;
    if (retrying) {
      log(`Artwork ${blockedIndex + 1} still unavailable after retries.`);
      cursor++;
      continue;
    }
    const probeIndex = (await missingIndexes()).find(index => index > blockedIndex);
    if (probeIndex === undefined) return;
    log(`Deferring artwork ${blockedIndex + 1}. Checking the next uncached artwork (${probeIndex + 1}).`);
    const probe = await prepare(probeIndex, 1);
    if (probe.code !== 0) throw new Error('Could not confirm the gateway recovered on the next artwork. Resume after the gateway recovers.');
    await upload();
    cursor = probeIndex + 1;
    failures = 0;
  }
}

async function missingIndexes() {
  const missing = [];
  for (const [index, image] of images.entries()) {
    for (const width of [320, 640, 1200]) {
      const file = await stat(join(directory, titanImageKey(image, width))).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (!file?.isFile() || !file.size) {
        missing.push(index);
        break;
      }
    }
  }
  return missing;
}

try {
  await lock.writeFile(String(process.pid));
  for (let start = offset; start < images.length; start += batchSize) {
    await processRange(start, Math.min(batchSize, images.length - start));
    if (start + batchSize < images.length) {
      log('Batch uploaded. Waiting three minutes.');
      await delay(pauseMs);
    }
  }
  // Retry by range to keep the same request pacing and preserve collection order.
  const retryRanges = new Set((await missingIndexes()).map(index => Math.floor(index / batchSize) * batchSize));
  for (const start of retryRanges) {
    log('Waiting three minutes before retrying a range with missing images.');
    await delay(pauseMs);
    await processRange(start, Math.min(batchSize, images.length - start), true);
  }
  const missing = await missingIndexes();
  log(`Backfill finished. ${images.length - missing.length} of ${images.length} artworks complete.`);
  if (missing.length) {
    log(`Unavailable CIDs: ${missing.map(index => images[index].cid).join(', ')}`);
    process.exitCode = 2;
  }
} catch (error) {
  log(`Backfill stopped: ${error.message}`);
  process.exitCode = 1;
} finally {
  await lock.close();
  await rm(lockPath);
}
