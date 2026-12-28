# Settled website

The homepage and app at **[settled-stellar.vercel.app](https://settled-stellar.vercel.app)**. For what
Settled is and how it works, start with the [main README](../README.md).

The app creates an invoice, checks a Stellar Testnet payment against it, and shows the recorded
transactions. It runs the repository's own `src/invoice.ts`, `src/amount.ts` and `src/verify.ts`
unchanged. Only their Node.js imports are swapped, in `src/shims/`.

## Run

You need Node.js 22.12 or later in the 22 series, or 24 or later. From the repository root:

```bash
npm ci
cd web
npm ci
npm start
```

Then open http://localhost:4173. The first `npm ci` is needed because the tests use the root packages.

| Command, in `web/` | What it does |
|---|---|
| `npm start` | Builds the page and serves it at http://localhost:4173. Set `PORT` to use another port |
| `npm run build` | Builds `dist/index.html`, one self-contained file that any static host can serve |
| `npm test` | Compares this code's answers with the command line's, and checks the result wording. Offline |
| `npm run test:browser` | Drives the built page in Chromium, see [Browser tests](#browser-tests) |
| `npm run record` | Reads the recorded transactions from Horizon again and rewrites `data/recorded.json` |

The build also writes `dist/preview.html`, the same page limited to the recorded copy, for hosts that
block outside requests.

## Pages

| Address | Shows |
|---|---|
| `/` | Homepage |
| `/#create` | **Create**: fill in an invoice and get its fingerprint. Copy or save it as JSON |
| `/#verify` | **Verify**: check one transaction against the sample invoice, the one you created, or pasted JSON |
| `/#evidence` | **Evidence**: two payments of the same invoice, one failed payment and two setup transactions |

## Results

The verifier returns only `PASS` or `FAIL`, with its checks. The page turns that into words, and always
shows the original result and every check beside them:

| The page says | When |
|---|---|
| Payment verified | All 14 checks passed |
| Payment does not match | The transaction succeeded, but it isn't a valid payment of this invoice |
| Transaction failed | Stellar recorded the transaction, but it didn't succeed |
| Verification inconclusive | Horizon couldn't be read, has no such transaction, or its answers don't agree |
| Check the invoice, Check the transaction hash | The input isn't valid |

"Inconclusive" never means unpaid. The purple bars draw a fingerprint, one bar per byte.

## Live and recorded data

- **Stellar Testnet, live** reads the transaction from `horizon-testnet.stellar.org`. Only the transaction hash is sent.
- **Recorded copy** uses `data/recorded.json`, Horizon's answers saved by `npm run record`. The page labels it as recorded.

A draft and the last invoice you created are kept in your browser's own storage. They aren't sent anywhere.

## Browser tests

These need Playwright, which isn't a dependency of this project:

```bash
npm install -g playwright
playwright install chromium
NODE_PATH=$(npm root -g) npm run test:browser
```

In PowerShell, the last line is `$env:NODE_PATH = npm root -g; npm run test:browser`.

All 71 tests simulate Horizon from `data/recorded.json`. Set `SETTLED_LIVE=1` to add one that checks the
sample payment on Stellar Testnet itself, or `SETTLED_URL=https://...` to test a deployed copy instead of the local build.

## Deployment

Vercel builds the site from [`vercel.json`](../vercel.json) in the repository root. Every push to `main`
goes live. The site is static and needs no environment variables.

## Files

| File | Holds |
|---|---|
| `src/index.html`, `src/style.css` | Markup, and the colours, type, spacing and motion |
| `src/logo.svg` | The logo. The build places it in both headers, the footer and the favicon |
| `src/app.ts` | Start-up and routing |
| `src/create-view.ts`, `src/verify-view.ts`, `src/evidence-view.ts` | One file per view |
| `src/outcome.ts` | Turns the verifier's result into the words above. It makes no payment decisions |
| `src/ui.ts`, `src/demo.ts` | Shared helpers, and the sample invoice and recorded transactions |
| `src/core.ts`, `src/shims/` | The repository's own code, and the browser versions of its Node.js imports |
| `build.mjs`, `serve.mjs`, `record.mjs` | The build, the local server and the recorder |
| `test/` | Tests against the command line's code, of the wording, and in a browser |

## Limits

- One transaction at a time. There is no paid, unpaid or duplicate status.
- Success is taken from one Horizon server. There is no verified-ledger proof.
- The page holds no keys and can't send a payment. Use `npm run pay` for that, see the [command line guide](../docs/CLI.md).
