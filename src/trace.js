import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

export const MAX_ARCHIVE = 48 * 1024 * 1024;
const MAX_EXPANDED = 160 * 1024 * 1024;
const TRACE_FILE = /^(?:trace|test|\d+-trace)\.trace$/;
const FRAME_PATH = /^(?:resources|screenshots|screencast)\/[\w@.-]+\.(?:png|jpe?g)$/i;
const EMAIL = /[\w.+%-]+@[\w.-]+\.[a-z]{2,}/gi;
const KNOWN_EVENTS = new Set(['context-options', 'before', 'after', 'error', 'input', 'log', 'console', 'event', 'screencast-frame', 'screenshot']);
const METADATA = new Set(['apiName', 'title', 'method', 'class', 'message', 'messageType', 'text', 'browserName', 'playwrightVersion', 'platform', 'sdkLanguage', 'origin']);
const IDENTIFIERS = new Set(['callId', 'parentId', 'pageId', 'type', 'phase']);
const NUMBERS = new Set(['version', 'startTime', 'endTime', 'time', 'timestamp', 'width', 'height', 'monotonicTime', 'wallTime', 'frameSwapWallTime', 'testTimeout']);
const STRUCTURAL_WORDS = new Set([
  'library', 'testRunner', 'chromium', 'firefox', 'webkit', 'javascript', 'python', 'java', 'csharp',
  'win32', 'linux', 'darwin', 'Frame', 'Page', 'Browser', 'BrowserContext', 'APIRequestContext',
  'hook', 'fixture', 'pw:api', 'test.step', 'expect', 'setContent', 'goto', 'reload', 'newPage',
  'click', 'dblclick', 'tap', 'fill', 'press', 'check', 'uncheck', 'selectOption', 'hover',
  'screenshot', 'waitForTimeout', 'waitForSelector', 'close', 'pageError', 'page', 'scroll',
]);
const DIAGNOSTIC_EVENTS = new Set(['error', 'log', 'console']);
const MAX_EVENTS = 100_000;

function framePath(event) {
  const name = event.file || (event.sha1 && `resources/${event.sha1}`);
  return typeof name === 'string' && FRAME_PATH.test(name) ? name : null;
}

function readArchive(bytes) {
  if (bytes.length > MAX_ARCHIVE) throw new Error('This prototype accepts ZIPs up to 48 MB.');
  let total = 0;
  let count = 0;
  let skipped = 0;
  const names = new Set();
  const files = unzipSync(bytes, {
    filter({ name, originalSize }) {
      if (++count > 3000) throw new Error('This archive has too many entries.');
      if (names.has(name)) throw new Error('This ZIP contains duplicate file names.');
      names.add(name);
      if (!TRACE_FILE.test(name) && !FRAME_PATH.test(name)) {
        skipped++;
        return false;
      }
      total += originalSize;
      if (total > MAX_EXPANDED || originalSize > MAX_ARCHIVE) throw new Error('This ZIP expands beyond the prototype’s limits.');
      return true;
    },
  });
  return { files, skipped };
}

function parseEvents(data, remaining) {
  const lines = strFromU8(data).split(/\r?\n/).filter(line => line.trim());
  if (lines.length > remaining) throw new Error('This trace exceeds the 100,000-event limit.');
  return lines.map(line => {
    const event = JSON.parse(line);
    if (event === null || typeof event !== 'object' || Array.isArray(event) || typeof event.type !== 'string') {
      throw new Error('This trace contains an invalid event.');
    }
    return event;
  });
}

function closestAction(actions, time) {
  let low = 0;
  let high = actions.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (actions[mid].startTime <= time) low = mid + 1;
    else high = mid;
  }
  return actions[low - 1];
}

export function readTrace(bytes) {
  const { files, skipped } = readArchive(bytes);
  let remaining = MAX_EVENTS;
  const streams = Object.entries(files).filter(([name]) => TRACE_FILE.test(name)).map(([name, data]) => {
    const events = parseEvents(data, remaining);
    remaining -= events.length;
    return { name, events };
  });
  const contexts = streams.flatMap(stream => stream.events.filter(event => event?.type === 'context-options'));
  if (!contexts.length) throw new Error('No Playwright trace metadata found in this ZIP.');
  if (contexts.some(context => context.version !== 10)) throw new Error('This prototype supports Playwright trace format 10.');

  const actions = streams.flatMap(stream => stream.events.filter(event => event?.type === 'before'));
  const steps = new Map(actions.filter(action => action.method === 'test.step').map(action => [action.callId, action.title]));
  const actionById = new Map(actions.map(action => [action.callId, action]));
  const stepForCall = new Map(actions.filter(action => action.parentId && steps.has(action.parentId))
    .map(action => [action.callId, steps.get(action.parentId)]));
  const frames = new Map();
  const imageTypes = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
  let removed = skipped;
  for (const { events } of streams) {
    const browserActions = events.filter(event => event?.type === 'before' && Number.isFinite(event.startTime))
      .sort((a, b) => a.startTime - b.startTime);
    for (const event of events) {
      if (!event || !KNOWN_EVENTS.has(event.type)) {
        removed++;
        continue;
      }
      if (!['screencast-frame', 'screenshot'].includes(event.type)) continue;
      const path = framePath(event);
      if (!path || !files[path] || frames.has(path)) continue;
      const time = event.timestamp ?? event.time ?? 0;
      const type = imageTypes[path.split('.').at(-1).toLowerCase()];
      const action = actionById.get(event.callId) ?? closestAction(browserActions, time);
      const label = action && (stepForCall.get(action.callId) || action.title || action.method);
      frames.set(path, { path, bytes: files[path], time, type, label: typeof label === 'string' ? label : '' });
    }
  }
  return {
    streams,
    frames: [...frames.values()].sort((a, b) => a.time - b.time),
    version: contexts[0].playwrightVersion || 'Trace format 10',
    actions: new Set(actions.map(action => action.callId || action)).size,
    removed,
  };
}

export function makeRedactor(values) {
  const provided = values.map(value => value.trim()).filter(Boolean);
  if (provided.length > 100 || provided.some(value => value.length > 256)) {
    throw new Error('Enter up to 100 text values, with at most 256 characters per line.');
  }
  const exact = [...new Set(provided)]
    .flatMap(value => {
      try { return [value, encodeURIComponent(value)]; } catch { return [value]; }
    })
    .sort((a, b) => b.length - a.length);
  const literalPattern = exact.length
    ? new RegExp(exact.map(value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'g')
    : null;
  return value => (literalPattern ? value.replace(literalPattern, '[redacted]') : value).replace(EMAIL, '[redacted]');
}

function projectEvent(event, redact, allowText, identifier) {
  const result = {};
  for (const [key, value] of Object.entries(event)) {
    if (NUMBERS.has(key) && typeof value === 'number' && Number.isFinite(value)) result[key] = value;
    if (IDENTIFIERS.has(key) && typeof value === 'string') {
      result[key] = ['callId', 'parentId', 'pageId'].includes(key) ? identifier(key, value) : value;
    }
    if (METADATA.has(key) && typeof value === 'string') {
      if (allowText) result[key] = redact(value);
      else if (STRUCTURAL_WORDS.has(value) || (key === 'playwrightVersion' && /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value))) result[key] = value;
    }
  }
  if (event.type === 'before') {
    result.params = {};
    result.method ||= 'step';
    if (!allowText && result.method === 'step') result.title = 'Recorded step';
  }
  if (event.type === 'context-options') result.options = {};
  if (event.type === 'console') result.location = { url: '', lineNumber: 0, columnNumber: 0 };
  if (event.type === 'event') {
    result.params = {};
    if (event.method === 'page' && typeof event.params?.pageId === 'string') {
      result.params.pageId = identifier('pageId', event.params.pageId);
    }
    if (event.method === 'pageError' && typeof event.params?.error?.message === 'string') {
      result.params.error = { name: 'Error', message: allowText ? redact(event.params.error.message) : 'Recorded page error' };
    }
  }
  if (event.type === 'after' && typeof event.error?.message === 'string') {
    result.error = { name: 'Error', message: allowText ? redact(event.error.message) : 'Recorded action failed' };
  }
  return result;
}

export function exportTrace(trace, reviewedImages, { values = [], allowText = false } = {}) {
  const redact = makeRedactor(allowText ? values : []);
  const files = Object.create(null);
  const paths = new Map();
  const ids = { page: new Map(), call: new Map() };
  const identifier = (key, value) => {
    const type = key === 'pageId' ? 'page' : 'call';
    const map = ids[type];
    if (!map.has(value)) map.set(value, `${type}@${map.size + 1}`);
    return map.get(value);
  };
  for (const [path, bytes] of reviewedImages) {
    const newPath = `screenshots/reviewed-${paths.size + 1}.png`;
    paths.set(path, newPath);
    files[newPath] = bytes;
  }
  for (const { name, events } of trace.streams) {
    const projected = [];
    for (const event of events) {
      if (!event || !KNOWN_EVENTS.has(event.type)) continue;
      if (event.type === 'event' && !['page', 'pageError'].includes(event.method)) continue;
      if (!allowText && DIAGNOSTIC_EVENTS.has(event.type)) continue;
      const entry = projectEvent(event, redact, allowText, identifier);
      if (['screencast-frame', 'screenshot'].includes(event.type)) {
        entry.file = paths.get(framePath(event));
        if (!entry.file) continue;
      }
      projected.push(JSON.stringify(entry));
    }
    files[name] = strToU8(projected.join('\n') + '\n');
  }
  files['trace-redact-report.json'] = strToU8(JSON.stringify({
    reviewedImages: paths.size,
    omittedImages: trace.frames.length - paths.size,
    omittedOtherEntriesAndEvents: trace.removed,
    includes: allowText ? 'Action timeline, diagnostic text, approved raster images' : 'Action timeline with standard labels and approved raster images',
    excluded: 'DOM snapshots, request and response data, input parameters, source files and other attachments',
    text: allowText
      ? 'Common email patterns and exact values supplied by the reviewer were masked in retained text. Other sensitive content may remain.'
      : 'Custom titles, console and log text, and original error messages were omitted.',
  }, null, 2));
  return zipSync(files, { level: 1 });
}
