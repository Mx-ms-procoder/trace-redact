import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.zip': 'application/zip' };
const prefix = '/trace-redact/';
const assets = new Map((await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile())
  .map(entry => {
    const path = join(entry.parentPath, entry.name);
    const name = relative(dist, path).split(sep).join('/');
    return [prefix + name, path];
  }));
assets.set(prefix, assets.get(prefix + 'index.html'));

const server = createServer(async (request, response) => {
  const path = assets.get(request.url);
  if (!path) {
    response.writeHead(404).end();
    return;
  }
  try {
    const content = await readFile(path);
    response.writeHead(200, {
      'Content-Type': types[extname(path)] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
    }).end(content);
  } catch {
    response.writeHead(500).end();
  }
});
await new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', resolve);
});

const url = `http://127.0.0.1:${server.address().port}${prefix}`;
const channel = process.env.TRACE_BROWSER || (process.platform === 'win32' ? 'msedge' : undefined);
let browser;
try {
  browser = await chromium.launch({ channel });
  const page = await browser.newPage();
  const errors = [];
  const requests = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => requests.push(request.url()));
  page.on('response', response => {
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  assert.equal((await page.goto(url)).status(), 200);
  await page.getByRole('button', { name: 'Try the sample trace' }).click();
  await page.locator('#canvas').waitFor();
  assert.ok(requests.includes(url + 'demo-trace.zip'));
  assert.ok(requests.every(request => request.startsWith(url)));
  assert.deepEqual(errors, []);
  console.log('PASS: deployed-style page loads assets and the demo under /trace-redact/');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
