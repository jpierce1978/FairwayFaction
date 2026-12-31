/**
 * Packs `npx expo export -p web` into one HTML file that needs no other request, so a page that is
 * already open keeps working without a signal.
 * Usage: node scripts/bundle-web-beta.mjs <export folder> <output.html>
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder, output] = process.argv.slice(2);
if (!folder || !output) throw new Error('Usage: bundle-web-beta.mjs <export folder> <output.html>');
const find = (dir, pattern) =>
  readdirSync(join(folder, dir), { recursive: true })
    .map((name) => join(dir, name))
    .find((name) => pattern.test(name));
const read = (path) => readFileSync(join(folder, path));

const css = read(find('_expo', /\.css$/)).toString();
const js = read(find('_expo', /entry-[^/]*\.js$/)).toString();
const files = readdirSync(join(folder, 'assets'), { recursive: true })
  .map((name) => join('assets', name))
  .filter((name) => /Ionicons\.[^/]*ttf$|\.png$/.test(name));
if (!files.some((name) => name.endsWith('.ttf'))) throw new Error('The icon font is missing.');
const type = (name) => (name.endsWith('.ttf') ? 'font/ttf' : 'image/png');
const app = files
  .reduce(
    (code, name) =>
      code.replaceAll(`/${name}`, `data:${type(name)};base64,${read(name).toString('base64')}`),
    js,
  )
  .replaceAll('</script', '<\\/script');

const page = read('index.html')
  .toString()
  .replace(/<link [^>]*>/g, '')
  .replace(/<script src=[^>]*><\/script>/, '')
  .replace('</head>', () => `<style>${css}</style></head>`)
  // The router reads the address. A hosted page's own path is not a screen of this app.
  .replace(
    '</body>',
    () =>
      `<script>try{history.replaceState(null,'','/')}catch{}</script><script>${app}</script></body>`,
  );
writeFileSync(output, page);
