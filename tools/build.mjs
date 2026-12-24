// Build: copy src/ to dist/ and stamp it with the commit it was built from.
// There is nothing to compile; the browser loads the same modules Node does.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, buildId } from './common.mjs';

const src = path.join(ROOT, 'src');
const dist = path.join(ROOT, 'dist');
const build = buildId();

fs.rmSync(dist, { recursive: true, force: true });
fs.cpSync(src, dist, { recursive: true });
fs.writeFileSync(
  path.join(dist, 'build.js'),
  `// Written by tools/build.mjs.\nexport const BUILD = ${JSON.stringify(build)};\n`,
);

if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error('build failed: dist/index.html is missing');
  process.exit(1);
}
console.log(`built dist/ (build ${build})`);
