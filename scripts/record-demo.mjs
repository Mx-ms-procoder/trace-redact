import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { unzipSync, zipSync } from 'fflate';

const channel = process.env.TRACE_BROWSER || (process.platform === 'win32' ? 'msedge' : undefined);
const browser = await chromium.launch({ channel });
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 565 } });
  await page.context().tracing.start({ screenshots: true, snapshots: true });
  await page.setContent(`<!doctype html><meta charset="utf-8"><title>Parcel demo</title>
  <style>*{box-sizing:border-box}body{margin:0;color:#222a2a;background:#fff;font:17px system-ui}header{border-bottom:1px solid #e6e9e9;padding:22px 40px;font-weight:700}main{max-width:500px;margin:55px auto}h1{font-size:36px;margin:0 0 12px;letter-spacing:-.03em}p{color:#53605f}label{display:block;font-weight:600;margin:30px 0 8px}input{width:100%;padding:13px;border:1px solid #aeb8b7;border-radius:6px;font:inherit}button{margin-top:22px;background:#1d463c;color:white;border:0;border-radius:6px;padding:12px 20px;font:inherit}#message{color:#a02f2f;font-size:15px;margin-top:22px}</style>
  <header>Parcel / Support</header><main><h1>Find a delivery</h1><p>Enter the email address used for the order.</p>
  <label for="email">Customer email</label><input id="email" placeholder="name@example.test" autocomplete="off">
  <button id="submit">Search deliveries</button><div id="message" role="status"></div>
  <script>document.getElementById('submit').onclick=()=>{console.log('Lookup failed for '+document.getElementById('email').value);document.getElementById('message').textContent='Delivery service unavailable. Try again shortly.'}</script></main>`);
  await page.getByLabel('Customer email').fill('customer@example.test');
  await page.getByRole('button', { name: 'Search deliveries' }).click();
  await page.screenshot();
  await page.waitForTimeout(300);
  await mkdir('public', { recursive: true });
  const destination = 'public/demo-trace.zip';
  await page.context().tracing.stop({ path: destination });
  const files = unzipSync(await readFile(destination));
  delete files['trace.stacks'];
  await writeFile(destination, zipSync(files, { level: 1 }));
} finally {
  await browser.close();
}
