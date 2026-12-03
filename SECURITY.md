# Security

## What stays on the device

Trace Redact reads images and JSON events from a local ZIP. It does not render captured DOM or execute scripts from a recording. The standalone HTML blocks network connections through its Content Security Policy. The web build requests its bundled sample from the same origin when you select **Try the sample trace**. Selected user files are processed in the browser.

## What an export keeps

- The default export keeps standardized action labels, timestamps, structural relationships and manually approved frames. IDs are remapped within the export.
- With **Include diagnostic text**, custom action and test labels, basic console and log text, and original error messages can be included. Typical email addresses and exact values you enter are masked. Other private text may remain.
- Approved images are re-encoded as PNG with the opaque masks painted into the pixels. Review each image individually. The app does not detect sensitive content inside images or transfer masks between frames.
- Original attachment bytes, network requests and responses, DOM snapshots, input arguments and source files are omitted. An export report is included in the ZIP.

Treat every exported archive as potentially sensitive until you review it. Test and report issues with synthetic data. Use the repository’s private vulnerability reporting feature if available, and avoid attaching sensitive traces to public issues.
