// Append module imports to the upstream frontend registry, idempotently.
// usage: node register_modules.mjs <registry.ts> <dir:ident> [<dir:ident> ...]
import { readFileSync, writeFileSync } from 'node:fs';

const [file, ...pairs] = process.argv.slice(2);
let src = readFileSync(file, 'utf8');
const marker = 'export const MODULE_REGISTRY: ModuleManifest[] = [';
if (!src.includes(marker)) throw new Error('registry marker not found - upstream layout changed');
for (const pair of pairs) {
  const [dir, ident] = pair.split(':');
  const imp = `import { manifest as ${ident} } from './${dir}/manifest';`;
  if (src.includes(imp)) continue;
  src = src.replace(marker, `${imp}\n\n${marker}\n  ${ident},`);
  console.log(`registered ${dir} as ${ident}`);
}
writeFileSync(file, src);
