import { expect, test } from '@playwright/test';

const email = 'reviewer@example.test';

test('Review a delivery lookup', async ({ page }) => {
  test.fail();
  await page.setContent(`<!doctype html><meta charset="utf-8"><title>Parcel demo</title>
    <style>body{margin:0;color:#173033;background:#f0f7f5;font:17px system-ui}main{max-width:520px;margin:70px auto;background:#fff;border:1px solid #d7e2df;border-radius:8px;padding:35px}h1{font-size:34px;margin:0 0 24px}label{display:block;font-weight:600;margin-bottom:8px}input{width:93%;padding:12px;border:1px solid #aeb8b7;border-radius:5px;font:inherit}button{margin-top:20px;background:#1d463c;color:white;border:0;border-radius:6px;padding:12px 20px;font:inherit}#message{color:#a02f2f;margin-top:22px}</style>
    <main><h1>Find a delivery</h1><label for="email">Customer email</label>
    <input id="email" placeholder="name@example.test"><button id="submit">Search deliveries</button>
    <div id="message" role="status"></div>
    <script>document.getElementById('submit').onclick=()=>{console.log('Lookup failed for '+document.getElementById('email').value);document.getElementById('message').textContent='Delivery service unavailable.'}</script></main>`);
  await test.step('Enter customer email', async () => {
    await page.getByLabel('Customer email').fill(email);
  });
  await test.step('Search deliveries', async () => {
    await page.getByRole('button', { name: 'Search deliveries' }).click();
  });
  await test.step('Check delivery status', async () => {
    await expect(page.getByRole('status'), `Lookup failed for ${email}`).toHaveText('Delivery found.', { timeout: 800 });
  });
});
