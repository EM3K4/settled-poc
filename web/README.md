# Settled demo page

A mobile page for the Phase 1 proof of concept: create an invoice, check a Testnet payment
against it, and see the recorded transactions. It imports the repository's own `src/invoice.ts`,
`src/amount.ts` and `src/verify.ts` unchanged. Only their Node imports are swapped, in `src/shims/`.

## Run

From the repository root, with this folder at `web/`:

```bash
npm ci
cd web
npm ci
npm start        # http://localhost:4173
npm test         # browser code against command-line code, offline
```

`dist/index.html` is one self-contained file. Any static host can serve it.
`dist/preview.html` is the same page limited to the recorded copy, for hosts that block outside requests.

## What is live and what is recorded

- **Stellar Testnet, live** reads the transaction from `horizon-testnet.stellar.org`. Only the hash is sent.
- **Recorded copy** uses `data/recorded.json`, Horizon's answers saved by `npm run record`. The page labels it as recorded.
- If Horizon can't be read, the page says "Couldn't check". It never turns that into "not verified" or "unpaid".

## Limits

- One transaction at a time. There is no paid, unpaid or duplicate status.
- Success is taken from one Horizon server. There is no verified-ledger proof.
- The page holds no keys and can't send a payment. Use `npm run pay` for that.
