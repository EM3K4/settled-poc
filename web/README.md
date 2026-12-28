# Settled homepage and app

A public homepage and a small app for the Phase 1 proof of concept: create an invoice, check a
Testnet payment against it, and see the recorded transactions. It imports the repository's own `src/invoice.ts`,
`src/amount.ts` and `src/verify.ts` unchanged. Only their Node imports are swapped, in `src/shims/`.

## Run

From the repository root, with this folder at `web/`:

```bash
npm ci
cd web
npm ci
npm start        # http://localhost:4173
npm test         # browser code against command-line code, and the result wording, offline
```

`dist/index.html` is one self-contained file. Any static host can serve it.
`dist/preview.html` is the same page limited to the recorded copy, for hosts that block outside requests.

## Routes

| Address | Opens |
|---|---|
| `/` | Homepage |
| `/#create` | Create an invoice (`#invoice` also works) |
| `/#verify` | Verify a payment |
| `/#evidence` | Transaction evidence |

## Files

| File | Holds |
|---|---|
| `src/index.html`, `src/style.css` | Markup and design tokens (colours, type, spacing, motion) |
| `src/logo.svg` | The logo. The build places it in both headers, the footer and the favicon |
| `src/app.ts` | Start-up and routing |
| `src/create-view.ts`, `src/verify-view.ts`, `src/evidence-view.ts` | One file per view |
| `src/outcome.ts` | Turns the verifier's result into a title, a sentence and check groups. It makes no payment decisions |
| `src/ui.ts`, `src/demo.ts` | Shared helpers, and the sample invoice and recorded transactions |

The verifier returns only `PASS` or `FAIL` with its checks. The page words a `FAIL` as "Transaction
failed", "Payment does not match" or "Verification inconclusive" from the checks that failed, and
always shows the original result beside them. The purple bars draw a fingerprint, one bar per byte.

## Browser tests

`npm run test:browser` drives the built page in Chromium. It needs Playwright, which isn't a
dependency of this project: install it separately (`npm install -g playwright`, then
`playwright install chromium`, with `NODE_PATH` set to `npm root -g`). Horizon is simulated from
`data/recorded.json`. Set `SETTLED_LIVE=1` to also check the sample payment on Stellar Testnet, or
`SETTLED_URL=https://...` to test a deployed copy instead of the local build.

## What is live and what is recorded

- **Stellar Testnet, live** reads the transaction from `horizon-testnet.stellar.org`. Only the hash is sent.
- **Recorded copy** uses `data/recorded.json`, Horizon's answers saved by `npm run record`. The page labels it as recorded.
- If Horizon can't be read, the page says "Verification inconclusive". It never turns that into a mismatch or "unpaid".

## Limits

- One transaction at a time. There is no paid, unpaid or duplicate status.
- Success is taken from one Horizon server. There is no verified-ledger proof.
- The page holds no keys and can't send a payment. Use `npm run pay` for that.
