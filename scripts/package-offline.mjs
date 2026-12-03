import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const dist = new URL('../dist/', import.meta.url);
const fromDist = (path, encoding) => readFile(new URL(path, dist), encoding);
const hash = text => createHash('sha256').update(text).digest('base64');
const normalizeLines = text => text.replace(/\r\n?/g, '\n');
const index = await fromDist('index.html', 'utf8');
const scriptTag = /<script\b[^>]*type="module"[^>]*src="([^"]+)"[^>]*><\/script>/;
const styleTag = /<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/;
const scriptPath = index.match(scriptTag)?.[1];
const stylePath = index.match(styleTag)?.[1];
if (!scriptPath || !stylePath) throw new Error('Expected one script and stylesheet in the static build.');

const script = normalizeLines(await fromDist(scriptPath, 'utf8')).replace(/<\/script/gi, '<\\/script');
const style = normalizeLines(await fromDist(stylePath, 'utf8'));
const demo = (await fromDist('demo-trace.zip')).toString('base64');
const notices = (await Promise.all([
  ['Trace Redact', '../LICENSE'],
  ['fflate', '../node_modules/fflate/LICENSE'],
  ['IBM Plex Sans', '../node_modules/@fontsource/ibm-plex-sans/LICENSE'],
].map(async ([name, path]) => `=== ${name} ===\n${await readFile(new URL(path, import.meta.url), 'utf8')}`))).join('\n\n');

const csp = [
  "default-src 'none'", `script-src 'sha256-${hash(script)}'`,
  `style-src 'sha256-${hash(style)}'`, 'font-src data:', 'img-src blob: data:',
  "connect-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');
const html = index
  .replace(/(<meta http-equiv="Content-Security-Policy" content=")[^"]*"/, (_, start) => start + csp + '"')
  .replace(styleTag, () => `<style>${style}</style>`)
  .replace(scriptTag, () => `<script type="module">${script}</script>`)
  .replace('</body>', () => `<template id="offline-sample">${demo}</template>
    <template id="license-notices">${notices.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</template>
    </body>`);
await Promise.all([
  writeFile(new URL('trace-redact.html', dist), html),
  writeFile(new URL('LICENSES.txt', dist), notices),
]);
console.log('Packaged dist/trace-redact.html (offline app with sample and license notices)');
