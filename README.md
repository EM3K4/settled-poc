# Settled — Phase 1: Stellar proof of concept

Settled is an invoice and payment verification platform built on Stellar. This repository is
the **Phase 1 technical proof of concept**: a small TypeScript CLI that proves an invoice can be
cryptographically bound to a real Stellar payment and independently checked afterwards.

What it proves, on Stellar **Testnet**:

1. A canonical invoice is fingerprinted with SHA-256.
2. The fingerprint is attached to a classic USDC payment as a `MEMO_HASH`.
3. The confirmed transaction is retrieved independently from Horizon.
4. The memo is compared with the recomputed invoice fingerprint.
5. The payment's sender, recipient, amount and asset are checked against the invoice.
6. Altering the invoice in any way makes verification fail.

There is no database and no smart contract. It uses only classic `ChangeTrust` and `Payment`
operations. A small [demo page](#demo-page) runs the same verification code in a browser.

> **Testnet only.** All accounts and USDC here are Stellar Testnet assets with no value. The
> network passphrase is hard-coded to `Networks.TESTNET`, and the submit path refuses any
> transaction built for another network.

## Quick check

This verifies a real, recorded Testnet payment. It needs no keys, no funding and no `.env`, and it
only reads from the network.

```bash
git clone https://github.com/EM3K4/settled-poc.git
cd settled-poc
npm ci
npm run verify -- 9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382
npm run demo:tamper -- 9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382
```

`verify` ends with 14 `PASS` checks. `demo:tamper` accepts the original invoice and rejects six
altered copies of it. The same transaction on a public explorer:
https://stellar.expert/explorer/testnet/tx/9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382

## Contents

- [Quick check](#quick-check)
- [Demo page](#demo-page)
- [Requirements](#requirements)
- [Installation](#installation)
- [Configuration](#configuration)
- [Testnet setup and account roles](#testnet-setup-and-account-roles)
- [CLI commands](#cli-commands)
- [End-to-end walkthrough](#end-to-end-walkthrough)
- [Testing](#testing)
- [Recorded results](#recorded-results)
- [Known limitations](#known-limitations)
- [Project structure](#project-structure)
- [Security](#security)
- Technical design (schema, canonicalization, MemoHash, verification, architecture):
  **[docs/TECHNICAL.md](docs/TECHNICAL.md)**

## Demo page

`web/` holds a homepage and the Settled app, which has three views: **Create** an invoice,
**Verify** a Testnet payment against it, and see the recorded transactions under **Evidence**.
It works on phones and desktops. It imports `src/invoice.ts`, `src/amount.ts` and
`src/verify.ts` unchanged. It holds no keys and can't send a payment.

```bash
npm ci
cd web
npm ci
npm start      # http://localhost:4173
```

Its limits and its own tests are described in [web/README.md](web/README.md).

## Requirements

- Node.js `^22.12.0` or `>=24` (required by `@stellar/stellar-sdk` 17 and Vitest 5; developed on 24.15)
- npm 10+
- Internet access to `horizon-testnet.stellar.org`, `friendbot.stellar.org` and, for funding, `faucet.circle.com`

| Package | Version | Role |
|---|---|---|
| `@stellar/stellar-sdk` | 17.5.0 | Keypairs, transaction building and signing, XDR decoding, Horizon client |
| `dotenv` | 18.0.10 | Loads `.env` |
| `typescript` (dev) | 7.1.2 | Type checking (`tsc --noEmit`) |
| `tsx` (dev) | 4.23.16 | Runs the TypeScript CLI directly; there is no build step |
| `vitest` (dev) | 5.1.2 | Unit and live tests |
| `@types/node` (dev) | 26.6.12 | Node type definitions |

Versions are pinned exactly in `package.json`, and `package-lock.json` is committed.
`overrides` pins `axios`, which the Stellar SDK depends on, to 1.22.0 because earlier versions have
published security advisories.

## Installation

```bash
git clone https://github.com/EM3K4/settled-poc.git
cd settled-poc
npm ci
npm run typecheck
npm test
```

`npm test` needs no network and no `.env`.

## Configuration

All configuration lives in `.env`, which is **created by `npm run setup`**, so you don't need to
copy anything. `.env.example` documents the variables with placeholder values only.

| Variable | Written by | Purpose |
|---|---|---|
| `ALICE_PUBLIC`, `ALICE_SECRET` | `npm run setup` | Customer account: signs and sends the payment |
| `BOB_PUBLIC`, `BOB_SECRET` | `npm run setup` | Issuer account: receives the payment |
| `HORIZON_URL` | you (optional) | Defaults to `https://horizon-testnet.stellar.org` |

Fixed in `src/config.ts`:

| Setting | Value |
|---|---|
| Network passphrase | `Networks.TESTNET` (`Test SDF Network ; September 2015`) |
| Horizon | `https://horizon-testnet.stellar.org` |
| Asset | `USDC`, issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5` (Circle Testnet USDC) |
| Explorer links | `https://stellar.expert/explorer/testnet/tx/<hash>` |

## Testnet setup and account roles

| Account | Invoice role | Payment role | Invoice fields |
|---|---|---|---|
| **Bob** | Issuer (freelancer who bills) | Recipient (destination) | `issuerName`, `issuerAddress` |
| **Alice** | Customer (party billed) | Sender (source account and signer) | `customerName`, `customerAddress` |

To set up the accounts:

1. Run `npm run setup`. It generates both keypairs once, writes them to `.env` and funds both
   accounts with Testnet XLM through Friendbot. Re-running it reuses the existing keys.
2. Run `npm run trustlines`. It adds a classic `ChangeTrust` USDC trustline to both accounts
   where one is missing.
3. Fund Alice with USDC **manually**, because Friendbot only gives XLM:
   1. Run `npm run balances` and copy Alice's `G...` address.
   2. Open https://faucet.circle.com/ and choose **USDC** on **Stellar Testnet**.
   3. Paste Alice's address and request funds.
   4. Run `npm run balances` until Alice shows USDC.

   `npm run pay` refuses to submit until Alice's balance covers the invoice.

## CLI commands

All commands run `tsx src/cli.ts <command>`. Pass arguments after `--`, for example
`npm run verify -- <hash>`.

| Command | What it does | Network writes? |
|---|---|---|
| `npm run setup` | Generate Alice and Bob (once), write `.env`, fund both via Friendbot | Creates accounts (first run only) |
| `npm run trustlines` | Add USDC trustlines where missing | Yes, one tx per missing trustline |
| `npm run balances` | Print XLM and USDC balances | No |
| `npm run invoice [-- file] [--force] [--amount X] [--id ID]` | Write a v2 invoice (Bob invoices Alice, default 1.00 USDC) | No |
| `npm run fingerprint [-- file]` | Print the canonical JSON and its SHA-256 fingerprint | No |
| `npm run pay [-- file]` | Pay the invoice: Alice to Bob, `MEMO_HASH` = fingerprint. **Pays every time it runs** | **Yes, moves USDC** |
| `npm run verify -- [file] <hash> [--json]` | Independent verification. Exit 0 = PASS, 1 = FAIL | No |
| `npm run demo:tamper -- <hash> [file]` | Verify the original and 6 altered invoices against one real tx | No |
| `npm run demo:failed` | Submit a deliberately **underfunded** payment so a failed tx lands on-ledger, then verify it | Yes, fee only |
| `npm run typecheck` | `tsc --noEmit` | No |
| `npm test` | Offline unit tests | No |
| `npm run test:live` | Live Testnet tests (opt-in, see [Testing](#testing)) | No |

The default invoice file is `fixtures/invoice.json`.

### Expected outputs

Account addresses, hashes and fingerprints below are shortened as `G…`, `…`.

`npm run setup`
```
Generated new keypairs and saved them to .env (secrets not shown).
Funding Alice (customer, payer) G… via Friendbot...
  funded.
Funding Bob (issuer, payee) G… via Friendbot...
  funded.
```
On later runs it prints `Reusing existing keypairs from .env.` and `… already exists on Testnet.`

`npm run trustlines`
```
Alice (customer, payer) USDC trustline confirmed in ledger 6365884: https://stellar.expert/explorer/testnet/tx/…
Bob (issuer, payee) USDC trustline confirmed in ledger 6365885: https://stellar.expert/explorer/testnet/tx/…
```
Accounts that already have a trustline print `… already trusts USDC.`

`npm run balances`
```
Alice (customer, payer) G…  XLM 9999.9999600  USDC 18.0000000
Bob (issuer, payee)     G…  XLM 9999.9999900  USDC 2.0000000
```

`npm run fingerprint`
```
Canonical: {"schemaVersion":2,"invoiceId":"SETTLED-INV-0001",...,"issuedAt":"2026-12-21T11:38:12.000Z"}
Fingerprint (SHA-256): 07c0d1b92a468c4c5e5bac0d3f4dcd520feff9cbfb4bf2b10c3f9c49cee709e5
```

`npm run pay`
```
Invoice SETTLED-INV-0001  fingerprint 07c0d1b9…09e5
Submitting 1.0000000 USDC from Alice to Bob...
Confirmed in ledger 6366242
Transaction hash: 9fac55c2…3382
Explorer: https://stellar.expert/explorer/testnet/tx/9fac55c2…3382
```
If Alice is short of USDC it exits 1 with
`Error: Alice holds insufficient USDC for 1.0000000. Fund G… at https://faucet.circle.com/ …`

`npm run verify -- fixtures/invoice.json <hash>`
```
Verification PASS  tx 9fac55c2…3382
Invoice fingerprint: 07c0d1b9…09e5
Source: https://horizon-testnet.stellar.org
  PASS  invoiceValid  (actual 07c0d1b9…)
  PASS  txHashFormat  (...)
  PASS  transactionExists
  PASS  envelopeHashMatches  (expected …; actual …)
  PASS  transactionSucceeded  (expected successful; actual successful=true, result=txSuccess)
  PASS  memoTypeHash  (expected MEMO_HASH; actual hash)
  PASS  memoLength32  (expected 32; actual 32)
  PASS  memoMatchesFingerprint  (expected 07c0d1b9…; actual 07c0d1b9…)
  PASS  paymentOperationSucceeded  (…, result paymentSuccess)
  PASS  recipientMatches  (expected issuerAddress G…; actual G…)
  PASS  senderMatches  (expected customerAddress G…; actual G…)
  PASS  amountMatches  (expected 1.0000000; actual 1.0000000)
  PASS  assetCodeMatches  (expected USDC; actual USDC)
  PASS  assetIssuerMatches  (expected GBBD47IF…; actual GBBD47IF…)
```
`--json` prints the same result as a structured object:
`{ status, txHash, invoiceFingerprint, source, checks: [{ name, passed, expected?, actual?, detail? }] }`.

`npm run demo:tamper -- <hash>`
```
PASS  original invoice               fingerprint 07c0d1b9…
FAIL  amount 1.00 -> 1.01            fingerprint 29e5db1c…  failed: memoMatchesFingerprint, amountMatches
FAIL  payee (issuer) -> other account fingerprint …         failed: memoMatchesFingerprint, recipientMatches
FAIL  payer (customer) -> other acct fingerprint …          failed: memoMatchesFingerprint, senderMatches
FAIL  roles swapped                  fingerprint 79ecfea3…  failed: memoMatchesFingerprint, recipientMatches, senderMatches
FAIL  invoiceId changed              fingerprint 93a4e89e…  failed: memoMatchesFingerprint
FAIL  issuerName changed             fingerprint b6e798bf…  failed: memoMatchesFingerprint
Tamper demo: original verifies, every altered invoice is rejected.
```
The payee and payer variants use a freshly generated random account, so their fingerprints
differ from run to run.

`npm run demo:failed` writes `fixtures/invoice-unpayable.json` and expects the network to reject
the payment with `tx_failed [op_underfunded]`. It then prints a verification `FAIL` in which only
`transactionSucceeded` and `paymentOperationSucceeded` fail.

## End-to-end walkthrough

```bash
npm ci
npm run setup
npm run trustlines
# fund Alice at https://faucet.circle.com/ (Stellar Testnet), then:
npm run balances
npm run invoice -- my-invoice.json --id MY-INV-0001
npm run fingerprint -- my-invoice.json
npm run pay -- my-invoice.json          # run ONCE: every run is a new payment
npm run verify -- my-invoice.json <hash>
npm run demo:tamper -- <hash> my-invoice.json
```

Use your own invoice file, as above. The committed `fixtures/invoice.json` names the accounts that
made the recorded payment, so `npm run pay` refuses it with your keys.

The live tests check `fixtures/invoice.json`, so give them the recorded payment's hash:

```bash
SETTLED_TX_HASH=9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382 npm run test:live
```

PowerShell: `$env:SETTLED_TX_HASH="9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382"; npm run test:live`

## Testing

Tests are split into two suites so offline logic tests are never mistaken for network evidence.

| Suite | Command | Network | What it proves |
|---|---|---|---|
| Unit | `npm test` | none | Canonicalization, fingerprinting, amount arithmetic, and every verifier accept and reject path |
| Live | `npm run test:live` | Horizon Testnet (read-only) | A real, confirmed payment verifies; altered invoices and unknown hashes fail |

**How the unit tests work.** Each verifier case builds and signs a real Stellar transaction
envelope locally, pairs it with an XDR `TransactionResult` and passes both to `verifyPayment`
through an injected transaction source. This tests the verifier against genuine XDR, but it is not
evidence that any payment happened. That is what the live suite is for.

**Live tests are opt-in.** Each group is skipped, and reported as skipped rather than passed,
unless its environment variable is set:

| Variable | Enables |
|---|---|
| `SETTLED_TX_HASH` | 6 tests against a real successful payment of `fixtures/invoice.json` |
| `SETTLED_FAILED_TX_HASH` | 1 test against a real on-ledger failed payment of `fixtures/invoice-unpayable.json` (created by `npm run demo:failed`) |

Nothing in either suite mocks the network response for a "successful" payment.

## Recorded results

Recorded on 2026-12-21 with Node 24.15.0 on Windows 10.

| Suite | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm test` (unit) | **40 passed**, 0 failed, 0 skipped (`invoice.test.ts` 18, `verify.test.ts` 22) |
| `npm run test:live` with `SETTLED_TX_HASH=9fac55c2…3382` | **6 passed, 1 skipped** |
| Skipped live test | "never verifies a transaction that failed on-ledger". It needs `SETTLED_FAILED_TX_HASH` and a schema-v2 `fixtures/invoice-unpayable.json`. The only failed transaction on record was made under schema v1 (see below). Under v1 this same test **passed** against it, but it hasn't been re-run under v2. |

### Testnet transactions on record

| What | Tx hash | Ledger | Outcome |
|---|---|---|---|
| Alice USDC trustline | `d6657c4c808f888b9097853226869baccfa064828bcebf0c8d6611f92ba9c6a0` | 6365884 | success |
| Bob USDC trustline | `43c727294162ff4ac734168c00a1458d39787144bfa5c234bafdcd6a807bebd9` | 6365885 | success |
| Deliberately underfunded payment (schema v1 invoice, `fixtures/legacy-v1/`) | `f10b380ab3ec601c942ead7eda424cec33598a94f5178c6ec044e87ba4e74789` | 6365897 | **failed** (`op_underfunded`); verification FAIL on the success checks only |
| SETTLED-INV-0001, payment 1 (payment of record) | `9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382` | 6366242 | success; verification **PASS** (14/14) |
| SETTLED-INV-0001, payment 2 (**duplicate**) | `224b347ed7c8a15060dd0708c9501ddef54ea2ba19670e99ed6b5575c17b23c5` | 6366243 | success; verification **PASS** (14/14) |

Payment 2 happened because `npm run pay` was run twice, once from a terminal and once from an
agent session, about one ledger apart. Each run sent exactly one transaction. Both carry the
memo `07c0d1b9…09e5`, and the balances confirm two payments: Alice 20 → 18 USDC, Bob 0 → 2 USDC.
See [Known limitations](#known-limitations).

Explorer: https://stellar.expert/explorer/testnet/tx/9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382

## Known limitations

- **No invoice-level reconciliation or duplicate detection.** `verify` answers whether one
  transaction is a valid payment of one invoice. It doesn't answer whether an invoice was
  paid exactly once. Two payments with the same fingerprint both verify as PASS, and that
  happened on Testnet (see above). Reconciliation would need to scan the issuer's incoming
  payments for every transaction carrying the fingerprint and report under-, exact or
  over-payment. This is the main open item for the next phase.
- **`npm run pay` is not idempotent.** It has no "already paid" guard, so each run sends a new
  payment. A guard would reuse the same reconciliation lookup.
- **One payment per transaction.** A transaction with several payment operations is rejected as
  ambiguous, even if one of them is correct. Partial payments and instalments aren't supported.
- **Classic payments only.** Path payments, claimable balances, Soroban / SAC transfers and muxed
  (`M…`) destinations are not recognised as invoice payments, so they verify as FAIL.
- **No retries on network errors.** An intermittent Horizon error (`Error: fetch failed`) was seen
  during development. Commands fail cleanly and can be re-run, except `npm run pay`: after a
  network error, check the account history before re-running it.
- **Trust in Horizon.** Verification reads from a single Horizon instance (configurable via
  `HORIZON_URL`). It cross-checks the envelope hash and the result XDR, but doesn't cross-check
  several independent Horizon or RPC providers.
- **Testnet only.** Mainnet would need a configurable network, a different USDC issuer and real
  key management. The code refuses non-Testnet submissions on purpose.
- **Key storage.** Secrets live in a plaintext `.env`. The file is written with mode `0600`, but
  Windows ignores that mode. This is acceptable for Testnet only.
- **Schema v1 is retired.** v1 invoices (with `recipient*` fields and the opposite meaning of
  `issuer*`) are rejected. Copies are kept in `fixtures/legacy-v1/` because the failed transaction
  above was made from one.

## Project structure

```
settled-poc/
├── src/
│   ├── config.ts        network, Horizon, USDC asset, .env loading, explorer URLs
│   ├── amount.ts        decimal string <-> stroops (bigint), no floating point
│   ├── invoice.ts       schema v2 validation, canonical JSON, SHA-256 fingerprint
│   ├── submit.ts        submit, then confirm from the ledger
│   ├── accounts.ts      keypair generation, Friendbot, USDC trustlines, balances
│   ├── payment.ts       USDC payment with Memo.hash(fingerprint)
│   ├── verify.ts        independent verification -> structured PASS/FAIL checks
│   └── cli.ts           command dispatcher
├── tests/
│   ├── helpers.ts               fixed-seed test keypairs and the sample invoice
│   ├── invoice.test.ts          unit: canonicalization, fingerprint, validation, amounts
│   ├── verify.test.ts           unit: verifier accept and reject paths (local XDR, no network)
│   └── integration/live.test.ts live Testnet tests (opt-in)
├── fixtures/
│   ├── invoice.json             SETTLED-INV-0001 (schema v2), the invoice paid on Testnet
│   └── legacy-v1/               retired schema-v1 invoices kept for the record
├── web/                         homepage and browser app, with their own package.json and tests
├── docs/TECHNICAL.md            schema, canonicalization, MemoHash, verification, architecture
├── .env.example                 variable names with placeholders only
├── LICENSE                      MIT
├── .gitignore
├── package.json / package-lock.json
└── tsconfig.json
```

## Security

- `.env` holds both secret keys. It is git-ignored (`.env` and `.env.*`, except `.env.example`)
  and must never be committed or shared.
- No command prints a secret key. `setup` reports `secrets not shown`, and `requireEnv` never
  echoes values.
- `.env.example` contains placeholders only.
- The public addresses and transaction hashes in this README and in `fixtures/` are public
  Testnet data and are safe to publish.
- If a secret is ever exposed, treat the Testnet accounts as compromised: delete `.env` and run
  `npm run setup` to create new ones.

## License

[MIT](LICENSE) © 2026 Nnaemeka Aaron
