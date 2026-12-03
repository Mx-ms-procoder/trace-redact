import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'record.spec.js',
  workers: 1,
  reporter: 'line',
  use: {
    channel: process.env.TRACE_BROWSER || (process.platform === 'win32' ? 'msedge' : undefined),
    viewport: { width: 900, height: 565 },
    trace: 'on',
  },
});
