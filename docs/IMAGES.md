# Titan image delivery

Canonical metadata keeps the original `ipfs://` URI and derived CID. The
browser resolves that identity through a replaceable HTTPS gateway host; the
gateway URL is delivery configuration and never replaces the canonical URI.

## Browser behavior

- `src/media.js` accepts only an HTTPS host with no credentials, path, query,
  or fragment. Tokens cannot be placed in browser configuration.
- Local and preview builds default to the public `gateway.pinata.cloud` host.
  A public dedicated host can replace it through the
  `titans-ipfs-gateway` meta value without changing collection records.
- Images begin loading only when they approach the viewport. Requests omit
  credentials, time out after 12 seconds, reject responses over 12 MiB, and
  accept only AVIF, GIF, JPEG, PNG, or WebP MIME types.
- The square media frame, explicit 800×800 dimensions, and fallback remain
  stable while loading or after any error. Original URI and CID are retained
  as provenance on each media element.

The client fetches visible media as blobs so it can validate MIME and byte
limits before display. Object URLs are revoked after the browser decodes the
image. When a verified image host is configured at build time, eligible images
use direct WebP URLs first and fall back to this IPFS path on load errors.

## Configuration and secrets

Use a public, origin-restricted dedicated gateway host for launch. Do not put
a Pinata gateway token, JWT, API key, or secret in HTML, JavaScript, query
parameters, generated metadata, or logs. If a future gateway requires a
secret, terminate that request in a same-origin Worker and keep the secret in
a Cloudflare binding.

## Pinning authority

No pinning is performed by this repository or deployment workflow. Before
pinning any collection CID, record confirmation that the project is
authorized to maintain that content, the approving owner, the intended
retention period, and the removal process. Pinning improves availability; it
does not change the on-chain CID or grant content rights.

## R2 image cache

Use a separate R2 bucket for the authorized public WebP derivatives. The
snapshot bucket remains private. The image job deduplicates by CID, uses
immutable `v1/<width>/<cid>.webp` keys, and resumes from existing files.
The original artwork remains available via its on-chain IPFS link.

1. With FFmpeg and `cwebp` installed, prepare images from the active canonical
   snapshot. Use `--limit 3` with a separate output directory for a smoke test.

   ```sh
   node scripts/prepare-titan-images.mjs --input /path/to/active-snapshot.json
   ```

2. Upload finished variants to the preview bucket using the existing Wrangler
   login. The uploader records successful writes locally so interrupted runs
   can resume. With `--expected 19482` it follows the encoder until it has
   uploaded all three sizes for the 6,494 distinct CIDs in the preview snapshot.

   ```sh
   node scripts/upload-titan-images.mjs
   ```

3. The pull-request preview requests WebPs from its own `/media/` route. The
   Pages Function reads the private bucket, caches successful responses on the
   edge, and sets an immutable browser cache header. While the upload is in
   progress, missing WebPs fall back to the original IPFS images.
4. Both Pages builds enable the cache. Each project serves its own bucket.
   Use `--bucket titans-images-production` with the uploader or backfill
   controller to populate the live bucket. The default target is preview.

### Run the backfill in batches

Run the batch controller with an active Wrangler login. The offset counts
unique artworks in snapshot order, starting at zero. Use the latest
`Processing artworks` line to resume a stopped run. For example, if the
range starts at artwork 576, resume with `--offset 575`.

```sh
node scripts/backfill-titan-images.mjs \
  --input .data/titan-image-active-snapshot.json --offset 575
```

The controller processes up to 50 artworks at a time, uploads the WebPs,
and waits three minutes between batches. On HTTP 429 it waits at least
five minutes, then at least fifteen minutes on a repeat, honoring a longer
`Retry-After` from the gateway. If the same artwork keeps getting throttled,
it tests the next uncached artwork before continuing. It retries gaps after the
main pass. Run only one controller for an output directory at a time.

## Validation

Unit tests cover gateway replacement, credential rejection, CID safety,
timeouts, MIME checks, size limits, and HTTP failures. A small real-media check
is available without exposing credentials:

```sh
npm run validate:images -- \
  --input .data/full-bootstrap-story8/collection.candidate.json \
  --sample-size 3
```
