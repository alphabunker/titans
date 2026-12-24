import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const output = resolve(root, 'dist');
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await Promise.all([
  cp(resolve(root, 'index.html'), resolve(output, 'index.html')),
  cp(resolve(root, '_headers'), resolve(output, '_headers')),
  cp(resolve(root, 'src'), resolve(output, 'src'), { recursive: true }),
]);
if (process.env.TITANS_IMAGE_CACHE === 'enabled') {
  const html = resolve(output, 'index.html');
  const source = await readFile(html, 'utf8');
  await writeFile(html, source.replace('</head>', '  <meta name="titans-image-cache" content="enabled">\n</head>'));
}
process.stdout.write(`Built static site in ${output}\n`);
