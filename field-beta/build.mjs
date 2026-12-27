import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
const upstream = resolve(process.argv[2] ?? 'upstream');
const target = resolve(process.argv[3] ?? 'preview/engine');
const files = [
  'src/games/core/completion.ts',
  'src/games/core/competitions.ts',
  'src/games/core/individual.ts',
  'src/games/best-ball/index.ts',
  'src/games/stroke-play/index.ts',
  'src/games/modified-stableford/index.ts',
  'src/types/validation.ts',
  'src/games/catalog/gameGuides.ts',
];
for (const path of files) {
  const source = path.endsWith('catalog/gameGuides.ts')
    ? fileURLToPath(new URL('./catalog/gameGuides.ts', import.meta.url))
    : join(upstream, path);
  let js = stripTypeScriptTypes(readFileSync(source, 'utf8'), { mode: 'transform' });
  js = js.replace(/(from\s+['"])(@\/[^'"]+|\.[^'"]+)(['"])/g, (_, prefix, spec, suffix) => {
    const absolute = spec.startsWith('@/')
      ? join(upstream, 'src', spec.slice(2))
      : resolve(upstream, dirname(path), spec);
    let rel = relative(resolve(upstream, dirname(path)), absolute).replaceAll('\\', '/');
    if (!rel.startsWith('.')) rel = './' + rel;
    return prefix + rel + '.js' + suffix;
  });
  const out = join(target, path.replace(/\.ts$/, '.js'));
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, js);
}
