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
// The runtime comes first and the entry, which starts the app, last. Every screen is in between, so
// the app never asks the network for one.
const order = (name) => (/__expo-metro-runtime/.test(name) ? 0 : /\/entry-/.test(name) ? 2 : 1);
const scripts = readdirSync(join(folder, '_expo'), { recursive: true })
  .map((name) => join('_expo', name))
  .filter((name) => name.endsWith('.js'))
  .sort((a, b) => order(a) - order(b));
const allLoaded =
  "Object.defineProperty(globalThis,'__loadBundleAsync',{get:()=>()=>Promise.resolve(),set(){}});";
const js = [allLoaded, ...scripts.map((name) => read(name).toString())].join('\n;');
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
  .replace(/<script src=[^>]*><\/script>/g, '')
  .replace(
    '</title>',
    '</title><meta name="claude:search" content="A golf scoring app. Set up a round, enter scores and putts for a group, and see live Stroke Play and Bingo Bango Bongo standings, results and statistics.">',
  )
  .replace('</head>', () => `<style>${css}</style></head>`)
  // The router reads the address. A hosted page's own path is not a screen of this app.
  .replace(
    '</body>',
    () =>
      `<script>try{history.replaceState(null,'','/')}catch{}</script><script>${app}</script></body>`,
  );
writeFileSync(output, page);
