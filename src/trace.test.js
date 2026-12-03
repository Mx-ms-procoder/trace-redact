import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import test from 'node:test';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { exportTrace, makeRedactor, readTrace } from './trace.js';
import { imageDimensions } from './image.js';

test('reads the recorded fixture and exports a timeline without source attachments or unreviewed images', async () => {
  const fixture = await readFile(new URL('../public/demo-trace.zip', import.meta.url));
  const trace = readTrace(fixture);
  assert.equal(trace.version, '1.65.2');
  assert.ok(trace.frames.length > 1);
  const raw = unzipSync(fixture);
  assert.match(strFromU8(raw['trace.trace']), /customer@example\.test/);
  const files = unzipSync(exportTrace(trace, new Map(), { allowText: true }));
  assert.deepEqual(Object.keys(files).sort(), ['trace-redact-report.json', 'trace.trace']);
  const contents = strFromU8(files['trace.trace']);
  assert.doesNotMatch(contents, /customer@example\.test|frame-snapshot|Lookup failed for customer/);
  assert.match(contents, /Lookup failed for \[redacted\]/);
  assert.equal(readTrace(exportTrace(trace, new Map())).actions, trace.actions);
});

test('minimal export strips user-defined text and maps identifiers across streams', () => {
  const archive = {
    'test.trace': [
      { type: 'context-options', version: 10, origin: 'testRunner', playwrightVersion: '1.65.2', title: 'Private project' },
      { type: 'before', callId: 'private-id', method: 'private-hook', title: 'Private project' },
      { type: 'error', message: 'Private data' },
    ],
    '0-trace.trace': [
      { type: 'context-options', version: 10, origin: 'library', playwrightVersion: '1.65.2' },
      { type: 'after', callId: 'private-id', error: { message: 'Private detail' } },
      { type: 'console', text: 'Private message' },
    ],
  };
  const archiveBytes = zipSync(Object.fromEntries(Object.entries(archive).map(([name, events]) =>
    [name, strToU8(events.map(event => JSON.stringify(event)).join('\n'))])));
  const files = unzipSync(exportTrace(readTrace(archiveBytes), new Map()));
  const text = strFromU8(files['test.trace']) + strFromU8(files['0-trace.trace']);
  assert.doesNotMatch(text, /private|console/i);
  assert.equal(text.match(/call@1/g).length, 2);
  assert.match(text, /Recorded action failed/);
});

test('masks literal, URL-encoded and email values', () => {
  const redact = makeRedactor(['id+[private]']);
  assert.equal(redact('id+[private] id%2B%5Bprivate%5D abc@example.test'), '[redacted] [redacted] [redacted]');
});

test('rejects invalid archives and unsupported trace versions', () => {
  assert.throws(() => readTrace(new Uint8Array([0, 1, 2])));
  assert.throws(() => readTrace(zipSync({ 'trace.trace': strToU8('{"type":"context-options","version":9}') })), /format 10/);
  assert.throws(() => readTrace(zipSync({ 'trace.trace': strToU8('null') })), /invalid event/);
  assert.throws(() => makeRedactor(['x'.repeat(257)]), /256 characters/);
});

test('rejects non-raster and oversized image headers before decoding', () => {
  const png = Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,20,0,0,0,30]);
  assert.deepEqual(imageDimensions(png, 'image/png'), { width:20, height:30 });
  png[16] = 1;
  assert.throws(() => imageDimensions(png, 'image/png'), /16 megapixels/);
  assert.throws(() => imageDimensions(strToU8('<svg/>'), 'image/png'), /Unsupported/);
});
