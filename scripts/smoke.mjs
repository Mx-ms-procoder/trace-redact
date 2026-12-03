import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { strFromU8, unzipSync } from 'fflate';

const channel = process.env.TRACE_BROWSER || (process.platform === 'win32' ? 'msedge' : undefined);
const browser = await chromium.launch({ channel });

async function checkViewer(path, validate) {
  const server = spawn(process.execPath, ['node_modules/playwright/cli.js', 'show-trace', path, '--host', '127.0.0.1', '--port', '4181'], { windowsHide: true });
  let viewer;
  const errors = [];
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Trace Viewer did not start')), 8000);
      server.stdout.on('data', chunk => {
        if (String(chunk).includes('Listening')) { clearTimeout(timer); resolve(); }
      });
      server.once('error', error => { clearTimeout(timer); reject(error); });
      server.once('exit', code => { clearTimeout(timer); reject(new Error('Trace Viewer exited with ' + code)); });
    });
    viewer = await browser.newPage();
    viewer.on('pageerror', error => errors.push(error.message));
    await viewer.goto('http://127.0.0.1:4181/');
    await validate(viewer);
    assert.deepEqual(errors, []);
  } finally {
    await viewer?.close();
    const exited = server.exitCode === null
      ? new Promise(resolve => server.once('exit', resolve))
      : Promise.resolve();
    server.kill();
    await exited;
  }
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  const remote = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (/^https?:/.test(request.url())) remote.push(request.url());
  });
  await page.goto(new URL('../dist/trace-redact.html', import.meta.url).href);
  await page.screenshot({path: 'empty-preview.png'});
  await page.getByRole('button', { name: 'Try the sample trace' }).click();
  const canvas = page.locator('#canvas');
  await canvas.waitFor();
  const box = await canvas.boundingBox();
  assert.ok(box);
  const oldPixel = await canvas.evaluate(el => [...el.getContext('2d').getImageData(340, 260, 1, 1).data]);
  await page.mouse.move(box.x + box.width * 0.22, box.y + box.height * 0.40);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.67, box.y + box.height * 0.54, {steps: 6});
  await page.mouse.up();
  const maskPixel = [12, 17, 18, 255];
  assert.notDeepEqual(oldPixel, maskPixel);
  assert.deepEqual(await canvas.evaluate(el => [...el.getContext('2d').getImageData(340, 260, 1, 1).data]), maskPixel);
  await page.getByRole('button', {name:'Show original'}).click();
  assert.deepEqual(await canvas.evaluate(el => [...el.getContext('2d').getImageData(340, 260, 1, 1).data]), oldPixel);
  await page.getByRole('button', {name:'Show masks'}).click();
  assert.deepEqual(await canvas.evaluate(el => [...el.getContext('2d').getImageData(340, 260, 1, 1).data]), maskPixel);

  await page.getByRole('button', { name: 'Keep this frame' }).click();
  assert.equal(await page.locator('#keep-count').textContent(), '1');
  await page.screenshot({path:'editor-preview.png'});
  const downloadWait = page.waitForEvent('download');
  await page.getByRole('button', {name:'Download reviewed ZIP'}).click();
  const download = await downloadWait;
  await download.saveAs('reviewed-trace.zip');
  const raw = unzipSync(await readFile('public/demo-trace.zip'));
  const zip = unzipSync(await readFile('reviewed-trace.zip'));
  assert.ok(Object.values(raw).some(data => strFromU8(data).includes('customer@example.test')));
  assert.ok(Object.keys(zip).includes('screenshots/reviewed-1.png'));
  assert.ok(!Object.values(zip).some(data => strFromU8(data).includes('customer@example.test')));
  assert.doesNotMatch(strFromU8(zip['trace.trace']), /Lookup failed|\bconsole\b/);
  const png = zip['screenshots/reviewed-1.png'];
  assert.deepEqual(await page.evaluate(async bytes => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(bytes)], {type:'image/png'}));
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return [...ctx.getImageData(340, 260, 1, 1).data];
  }, [...png]), maskPixel);
  const report = JSON.parse(strFromU8(zip['trace-redact-report.json']));
  assert.equal(report.reviewedImages, 1);
  assert.ok(report.omittedImages > 0);
  await checkViewer('reviewed-trace.zip', async viewer => {
    await viewer.getByRole('treeitem', {name: /Click/}).waitFor({timeout:15000});
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);

  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:'mobile-preview.png',fullPage:true});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));

  await mkdir('.runner-output', { recursive: true });
  const runnerDir = await mkdtemp('.runner-output/smoke-');
  execFileSync(process.execPath, [
    'node_modules/@playwright/test/cli.js', 'test', '--config', 'scripts/runner/playwright.config.js', '--output', runnerDir,
  ], { stdio: 'inherit' });
  const runnerTrace = (await readdir(runnerDir, { recursive: true })).find(name => name.endsWith('trace.zip'));
  assert.ok(runnerTrace);
  const runnerSource = join(runnerDir, runnerTrace);
  const originalRunner = unzipSync(await readFile(runnerSource));
  assert.match(strFromU8(originalRunner['test.trace']), /reviewer@example\.test/);
  await page.locator('#file').setInputFiles(runnerSource);
  await page.getByText('trace.zip', { exact: true }).waitFor();
  await page.getByText('Check delivery status', { exact: true }).waitFor();
  await page.getByRole('checkbox', {name:'Include diagnostic text'}).check();
  const runnerDownload = page.waitForEvent('download');
  await page.getByRole('button', {name:'Download reviewed ZIP'}).click();
  const runnerExport = join(runnerDir, 'runner-reviewed.zip');
  await (await runnerDownload).saveAs(runnerExport);
  const reviewedRunner = unzipSync(await readFile(runnerExport));
  assert.equal(Object.keys(reviewedRunner).filter(name => name.endsWith('.trace')).length, 3);
  assert.match(strFromU8(reviewedRunner['test.trace']), /"type":"error","message":/);
  assert.ok(!Object.values(reviewedRunner).some(data => strFromU8(data).includes('reviewer@example.test')));
  assert.ok(!Object.keys(reviewedRunner).some(name => /^(?:src|attachments|screenshots)\//.test(name)));

  await checkViewer(runnerExport, async viewer => {
    await viewer.getByRole('treeitem', {name: /Check delivery status/}).waitFor({timeout:15000});
    await viewer.getByText('Errors', { exact: true }).first().click();
    await viewer.getByText(/Lookup failed for \[redacted\]/).first().waitFor({timeout:15000});
  });
  assert.deepEqual(errors, []);
  assert.deepEqual(remote, []);
  console.log('PASS: standalone offline app, original/mask comparison, permanent PNG mask, minimal ZIP, diagnostic export and official Trace Viewer');
} finally {
  await browser.close();
}
