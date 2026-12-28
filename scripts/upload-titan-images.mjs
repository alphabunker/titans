import { execFile } from 'node:child_process';
import { appendFile, readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs, promisify } from 'node:util';
import { titanImageKey } from '../src/media.js';

const exec = promisify(execFile);
const { values } = parseArgs({ options: {
  directory: { type: 'string', default: '.data/titan-images' },
  bucket: { type: 'string', default: 'titans-images-preview' },
  expected: { type: 'string' },
} });
const expected = values.expected === undefined ? null : Number(values.expected);
if (expected !== null && (!Number.isSafeInteger(expected) || expected < 1)) throw new Error('Invalid --expected count');
const bucket = values.bucket;
if (!['titans-images-preview', 'titans-images-production'].includes(bucket)) {
  throw new Error('Choose the preview or production Titan image bucket');
}
async function wrangler(...args) {
  try {
    const { stdout } = await exec('npx', ['--offline', 'wrangler@4.151.1', ...args, '--json']);
    return JSON.parse(stdout);
  } catch {
    throw new Error('Unable to read Wrangler account or login. Check wrangler whoami.');
  }
}
const { accounts } = await wrangler('whoami');
const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? (accounts.length === 1 ? accounts[0].id : null);
if (!/^[a-f0-9]{32}$/.test(account)) throw new Error('Set CLOUDFLARE_ACCOUNT_ID to the account that owns the image bucket');
const checkpoint = join(values.directory, `.uploaded-${account}-${bucket}`);
const uploaded = new Set((await readFile(checkpoint, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return '';
})).split('\n').filter(Boolean));
let { token } = await wrangler('auth', 'token');
let nextRequestAt = 0;

async function upload(key) {
  const body = await readFile(join(values.directory, key));
  for (let attempt = 0; attempt < 5; attempt++) {
    const start = Math.max(Date.now(), nextRequestAt);
    nextRequestAt = start + 275;
    await delay(Math.max(0, start - Date.now()));
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${account}/r2/buckets/${bucket}/objects/${key}`,
      {
        method: 'PUT', body, signal: AbortSignal.timeout(30_000),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'image/webp' },
      },
    ).catch(() => null);
    const status = response?.status;
    await response?.body?.cancel();
    if (response?.ok) {
      await appendFile(checkpoint, `${key}\n`);
      uploaded.add(key);
      return;
    }
    if (status === 401) {
      ({ token } = await wrangler('auth', 'token'));
    } else if (status && status !== 429 && status < 500) {
      throw new Error(`${key}: upload returned HTTP ${status}`);
    }
    const retryAfter = Number(response?.headers.get('retry-after'));
    await delay(status === 429 ? Math.max(5, retryAfter || 60) * 1000 : 1000 * (attempt + 1));
  }
  throw new Error(`${key}: upload failed after retries`);
}

do {
  const pending = [];
  for (const width of [320, 640, 1200]) {
    for (const file of await readdir(join(values.directory, 'v1', String(width)))) {
      if (!file.endsWith('.webp')) continue;
      const key = titanImageKey({ cid: file.slice(0, -5) }, width);
      if (key && !uploaded.has(key)) pending.push(key);
    }
  }
  for (let index = 0; index < pending.length; index += 12) {
    await Promise.all(pending.slice(index, index + 12).map(upload));
    if (Math.floor(uploaded.size / 100) !== Math.floor((uploaded.size - 12) / 100)) {
      console.log(`${uploaded.size} variants uploaded`);
    }
  }
  if (expected && uploaded.size < expected) await delay(5000);
} while (expected && uploaded.size < expected);
console.log(`${uploaded.size} variants uploaded to ${bucket}`);
