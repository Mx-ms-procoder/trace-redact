import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { strToU8, zipSync } from 'fflate';

const dist = new URL('../dist/', import.meta.url);
const distPath = fileURLToPath(dist);
const release = new URL('../release/', import.meta.url);
const { version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a stable version in package.json.');

const staticNames = (await readdir(distPath, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile())
  .map(entry => relative(distPath, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .sort();
const names = new Set(staticNames);
for (const name of ['index.html', 'trace-redact.html', 'demo-trace.zip', 'LICENSES.txt']) {
  if (!names.has(name)) throw new Error(`The build is missing ${name}. Run npm run build first.`);
}

await mkdir(release, { recursive: true });
const files = Object.fromEntries(await Promise.all(staticNames.map(async name => [name, await readFile(join(distPath, name))])));
const zip = zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) });
const artifacts = {
  'trace-redact.html': files['trace-redact.html'],
  [`trace-redact-v${version}.zip`]: zip,
};
const checksums = Object.entries(artifacts).map(([name, data]) =>
  `${createHash('sha256').update(data).digest('hex')}  ${name}`).join('\n') + '\n';
await Promise.all([
  ...Object.entries(artifacts).map(([name, data]) => writeFile(new URL(name, release), data)),
  writeFile(new URL('SHA256SUMS.txt', release), strToU8(checksums)),
]);
console.log(`Packaged release v${version} with SHA256 checksums`);
