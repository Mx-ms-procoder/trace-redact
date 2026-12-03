# Contributing

Use Node.js 22.12 or newer. Run `npm ci`, `npm test`, `npm run build`, and `npm run smoke` before submitting an archive-processing change. The smoke test uses Edge on Windows and Playwright Chromium on other platforms. Set `TRACE_BROWSER` to select an installed browser channel.

When reporting a format issue, include the Playwright version and whether the recording came from Playwright Test or the tracing API. Use a trace recorded with dummy data. Keep original screenshots, local test artifacts and diagnostic traces out of commits.
