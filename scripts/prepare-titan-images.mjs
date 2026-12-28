import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs, promisify } from 'node:util';
import { fetchValidatedImage, resolveIpfsImageUrl, titanImageKey } from '../src/media.js';

const run = promisify(execFile);
const widths = [320, 640, 1200];
const { values } = parseArgs({ options: {
  input: { type: 'string' },
  output: { type: 'string', default: '.data/titan-images' },
  gateway: { type: 'string' },
  concurrency: { type: 'string', default: '4' },
  offset: { type: 'string', default: '0' },
  limit: { type: 'string' },
} });
const concurrency = Number(values.concurrency);
const offset = Number(values.offset);
const limit = values.limit === undefined ? Infinity : Number(values.limit);
if (!values.input || !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 16
  || !Number.isSafeInteger(offset) || offset < 0
  || (values.limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1))) {
  throw new TypeError('Usage: node scripts/prepare-titan-images.mjs --input SNAPSHOT.json [--output DIRECTORY] [--gateway HOST] [--concurrency 1–16] [--offset COUNT] [--limit COUNT]');
}

const snapshot = JSON.parse(await readFile(values.input, 'utf8'));
const images = new Map();
for (const asset of snapshot.assets) {
  const image = resolveIpfsImageUrl(asset, { gatewayHost: values.gateway });
  if (!titanImageKey(image, 320)) throw new TypeError(`Unsupported image identity for ${asset.assetId}`);
  images.set(image.cid, image);
}
if (!images.size) throw new TypeError('The snapshot contains no images');
const queue = [...images.values()].slice(offset, offset + limit);
const output = resolve(values.output);
await run('ffmpeg', ['-version']);
await run('cwebp', ['-version']);
await Promise.all(widths.map(width => mkdir(join(output, 'v1', String(width)), { recursive: true })));

async function sourceImage(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fetchValidatedImage(url, { timeoutMs: 30_000 });
    } catch (error) {
      if (error.status === 429 || attempt === 3) throw error;
      await delay(attempt * 1500);
    }
  }
}

async function prepare(image) {
  const variants = widths.map(width => ({ width, target: join(output, titanImageKey(image, width)) }));
  const missing = [];
  for (const variant of variants) {
    const existing = await stat(variant.target).catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return null;
    });
    if (!existing?.isFile() || !existing.size) missing.push(variant);
  }
  if (!missing.length) return;

  const scratch = await mkdtemp(join(dirname(missing[0].target), '.encode-'));
  try {
    const { blob } = await sourceImage(image.url);
    const source = join(scratch, 'source');
    await writeFile(source, new Uint8Array(await blob.arrayBuffer()));
    for (const { width, target } of missing) {
      const resized = join(scratch, `${width}.png`);
      const encoded = join(scratch, `${width}.webp`);
      await run('ffmpeg', [
        '-nostdin', '-v', 'error', '-threads', '1', '-i', source,
        '-map', '0:v:0', '-frames:v', '1', '-filter_threads', '1',
        '-vf', `scale=w='min(${width},iw)':h=-1:flags=lanczos`,
        '-threads', '1', '-update', '1', resized,
      ], { timeout: 60_000 });
      await run('cwebp', ['-quiet', '-q', '82', '-m', '5', resized, '-o', encoded], { timeout: 60_000 });
      await rename(encoded, target);
    }
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

let next = 0;
let completed = 0;
let failed = 0;
let gatewayThrottled = false;
await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
  while (!gatewayThrottled && next < queue.length) {
    const index = next++;
    const image = queue[index];
    try {
      await prepare(image);
      completed++;
      if (completed % 100 === 0) console.log(`${completed}/${queue.length} ready`);
    } catch (error) {
      failed++;
      if (error.status === 429) {
        gatewayThrottled = true;
        process.send?.({ index: offset + index, retryAfter: error.retryAfter });
      }
      console.error(`${image.cid}: ${error.stderr?.trim() || error.message}`);
    }
  }
}));
console.log(`${completed}/${queue.length} unique images ready, ${failed} failed`);
if (gatewayThrottled) console.error('Gateway rate limit reached. Resume after the limit resets or use a gateway approved for the bulk download.');
if (failed) process.exitCode = gatewayThrottled ? 75 : 2;
