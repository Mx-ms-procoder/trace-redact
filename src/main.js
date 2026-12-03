import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import './style.css';
import { exportTrace, MAX_ARCHIVE, readTrace } from './trace.js';
import { imageDimensions } from './image.js';

const $ = id => document.getElementById(id);
const canvas = $('canvas');
const context = canvas.getContext('2d');
const MAX_EXPORTED_IMAGES = 128 * 1024 * 1024;
let trace = null;
let selected = -1;
let picture = null;
let dragging = null;
let showOriginal = false;
let selectionId = 0;
let loadId = 0;
let sourceName = 'trace.zip';

function message(text, error = false) {
  const status = $('status');
  status.hidden = !text;
  status.textContent = text;
  status.classList.toggle('error', error);
}

function frameImage(frame) {
  const { bytes, type } = frame;
  imageDimensions(bytes, type);
  return createImageBitmap(new Blob([bytes], { type }));
}

function totals() {
  const kept = trace.frames.filter(frame => frame.keep).length;
  $('keep-count').textContent = kept;
  $('omit-count').textContent = trace.frames.length - kept;
}

function timeLabel(frame) {
  return `${(Math.max(0, frame.time - trace.frames[0].time) / 1000).toFixed(2)} s`;
}

function listFrames() {
  const list = $('frames');
  const { scrollTop, scrollLeft } = list;
  const focused = list.contains(document.activeElement);
  const buttons = trace.frames.map((frame, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'frame';
    button.setAttribute('aria-current', index === selected ? 'true' : 'false');
    const name = document.createElement('span');
    name.textContent = `Frame ${String(index + 1).padStart(2, '0')}`;
    const detail = document.createElement('small');
    detail.textContent = `${timeLabel(frame)} · ${frame.keep ? 'Kept' : 'Unreviewed'}`;
    button.append(name, detail);
    button.addEventListener('click', () => selectFrame(index));
    return button;
  });
  list.replaceChildren(...buttons);
  list.scrollTop = scrollTop;
  list.scrollLeft = scrollLeft;
  const selectedButton = buttons[selected];
  if (!selectedButton) return;
  const viewport = list.getBoundingClientRect();
  const item = selectedButton.getBoundingClientRect();
  if (item.right > viewport.right) list.scrollLeft += item.right - viewport.right;
  if (item.left < viewport.left) list.scrollLeft += item.left - viewport.left;
  if (item.bottom > viewport.bottom) list.scrollTop += item.bottom - viewport.bottom;
  if (item.top < viewport.top) list.scrollTop += item.top - viewport.top;
  if (focused) selectedButton.focus({ preventScroll: true });
}

function paint(ctx, image, masks, draft) {
  ctx.drawImage(image, 0, 0);
  ctx.fillStyle = '#0c1112';
  for (const mask of masks) ctx.fillRect(mask.x, mask.y, mask.width, mask.height);
  if (draft) {
    ctx.fillRect(draft.x, draft.y, draft.width, draft.height);
    ctx.strokeStyle = '#66b6c4';
    ctx.lineWidth = 2;
    ctx.strokeRect(draft.x, draft.y, draft.width, draft.height);
  }
}

function draw(draft) {
  if (picture) paint(context, picture, showOriginal ? [] : trace.frames[selected].masks, draft);
}

function editLabels() {
  const frame = trace.frames[selected];
  $('undo').disabled = !frame?.masks.length;
  $('compare').disabled = !frame?.masks.length;
  $('compare').textContent = showOriginal ? 'Show masks' : 'Show original';
  $('compare').setAttribute('aria-pressed', String(showOriginal));
  $('approve').textContent = frame?.keep ? 'Remove from export' : 'Keep this frame';
  $('approve').setAttribute('aria-pressed', String(Boolean(frame?.keep)));
  totals();
}

async function selectFrame(index) {
  const id = ++selectionId;
  selected = index;
  dragging = null;
  showOriginal = false;
  picture?.close();
  picture = null;
  listFrames();
  const frame = trace.frames[index];
  $('frame-title').textContent = frame ? `Frame ${index + 1}` : 'Screenshot';
  $('frame-time').textContent = frame ? timeLabel(frame) : '';
  $('frame-action').textContent = frame?.label || '';
  $('frame-action').title = frame?.label ? 'Closest recorded action or test step' : '';
  $('canvas').hidden = true;
  $('stage-empty').hidden = false;
  $('stage-empty').textContent = frame ? 'Reading screenshot…' : 'This trace has no supported screenshots.';
  $('frame-controls').hidden = true;
  editLabels();
  if (!frame) return;
  try {
    const image = await frameImage(frame);
    if (id !== selectionId) { image.close(); return; }
    if (image.width * image.height > 16_000_000) {
      image.close();
      throw new Error('Image exceeds the prototype’s preview size.');
    }
    picture = image;
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.hidden = false;
    $('stage-empty').hidden = true;
    $('frame-controls').hidden = false;
    draw();
  } catch {
    if (id === selectionId) $('stage-empty').textContent = 'This screenshot could not be opened and will be omitted.';
  }
}

async function openTrace(file) {
  const id = ++loadId;
  if (file.size > MAX_ARCHIVE) { message('Choose a ZIP up to 48 MB.', true); return; }
  message('Reading trace…');
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (id !== loadId) return;
    const next = readTrace(bytes);
    trace = next;
    sourceName = file.name;
    trace.frames.forEach(frame => { frame.masks = []; frame.keep = false; });
    $('secrets').value = '';
    $('allow-text').checked = false;
    $('diagnostic-fields').hidden = true;
    $('trace-name').textContent = sourceName;
    $('frame-count').textContent = `${trace.frames.length} frames`;
    $('action-count').textContent = trace.actions;
    $('empty').hidden = true;
    $('workspace').hidden = false;
    await selectFrame(trace.frames.length - 1);
    if (id === loadId) message('');
  } catch (error) {
    if (id === loadId) message(`Could not open this trace. ${error.message}`, true);
  }
}

function point(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: Math.max(0, Math.min(canvas.width, (event.clientX - rect.x) * canvas.width / rect.width)),
    y: Math.max(0, Math.min(canvas.height, (event.clientY - rect.y) * canvas.height / rect.height)),
  };
}

function rectangle(a, b) {
  const x = Math.floor(Math.min(a.x, b.x));
  const y = Math.floor(Math.min(a.y, b.y));
  return { x, y, width: Math.ceil(Math.max(a.x, b.x)) - x, height: Math.ceil(Math.max(a.y, b.y)) - y };
}

canvas.addEventListener('pointerdown', event => {
  if (!picture || event.button !== 0 || dragging) return;
  showOriginal = false;
  draw();
  editLabels();
  dragging = { ...point(event), id: event.pointerId };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', event => {
  if (dragging?.id === event.pointerId) draw(rectangle(dragging, point(event)));
});
canvas.addEventListener('pointerup', event => {
  if (dragging?.id !== event.pointerId) return;
  const mask = rectangle(dragging, point(event));
  dragging = null;
  const frame = trace.frames[selected];
  if (mask.width > 2 && mask.height > 2) {
    frame.masks.push(mask);
    frame.keep = false;
    editLabels();
    listFrames();
  }
  draw();
});
canvas.addEventListener('pointercancel', () => { dragging = null; draw(); });

$('undo').addEventListener('click', () => {
  const frame = trace.frames[selected];
  frame.masks.pop();
  frame.keep = false;
  showOriginal = false;
  draw();
  editLabels();
  listFrames();
});
$('approve').addEventListener('click', () => {
  const frame = trace.frames[selected];
  frame.keep = !frame.keep;
  showOriginal = false;
  draw();
  editLabels();
  listFrames();
});
$('compare').addEventListener('click', () => {
  showOriginal = !showOriginal;
  draw();
  editLabels();
});
$('allow-text').addEventListener('change', event => {
  $('diagnostic-fields').hidden = !event.target.checked;
});

async function flatten(frame) {
  const image = await frameImage(frame);
  try {
    const surface = document.createElement('canvas');
    surface.width = image.width;
    surface.height = image.height;
    paint(surface.getContext('2d'), image, frame.masks);
    const blob = await new Promise(resolve => surface.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('A screenshot could not be encoded.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally { image.close(); }
}

$('export').addEventListener('click', async () => {
  const current = trace;
  const keep = current.frames.filter(frame => frame.keep).map(frame => ({ ...frame, masks: [...frame.masks] }));
  const values = $('secrets').value.split(/\r?\n/);
  const allowText = $('allow-text').checked;
  $('export').disabled = true;
  message('Preparing your reviewed copy…');
  try {
    const reviewed = new Map();
    let imageBytes = 0;
    for (const frame of keep) {
      const flattened = await flatten(frame);
      imageBytes += flattened.length;
      if (imageBytes > MAX_EXPORTED_IMAGES) {
        throw new Error('Reviewed screenshots exceed 128 MB. Remove some frames and retry.');
      }
      reviewed.set(frame.path, flattened);
    }
    const data = exportTrace(current, reviewed, { values, allowText });
    const url = URL.createObjectURL(new Blob([data], { type: 'application/zip' }));
    const download = document.createElement('a');
    download.href = url;
    download.download = 'reviewed-trace.zip';
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    message(`Reviewed copy downloaded. ${keep.length} of ${current.frames.length} frames kept. The ZIP includes an export report.`);
  } catch (error) {
    message(`Export failed. ${error.message}`, true);
  } finally { $('export').disabled = false; }
});

for (const id of ['pick', 'open']) $(id).addEventListener('click', () => $('file').click());
$('file').addEventListener('change', event => {
  if (event.target.files[0]) openTrace(event.target.files[0]);
  event.target.value = '';
});
$('demo').addEventListener('click', async () => {
  $('demo').disabled = true;
  try {
    const bundled = $('offline-sample');
    let data;
    if (bundled) {
      data = Uint8Array.from(atob(bundled.content.textContent.trim()), character => character.charCodeAt(0));
    } else {
      const response = await fetch(import.meta.env.BASE_URL + 'demo-trace.zip');
      if (!response.ok) throw new Error('Sample file is unavailable.');
      data = await response.blob();
    }
    await openTrace(new File([data], 'sample-trace.zip', { type: 'application/zip' }));
  } catch (error) {
    message(error.message, true);
  } finally { $('demo').disabled = false; }
});
for (const event of ['dragenter', 'dragover']) document.addEventListener(event, e => {
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  $('empty').classList.add('dragging');
});
document.addEventListener('dragleave', e => {
  if (!e.relatedTarget) $('empty').classList.remove('dragging');
});
document.addEventListener('drop', e => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  $('empty').classList.remove('dragging');
  openTrace(e.dataTransfer.files[0]);
});
