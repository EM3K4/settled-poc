# Command line guide

Everything the command line tool can do: settings, setting up your own Testnet accounts, every
command and what it prints. To check the recorded payment you need none of this: see
[Run it yourself](../README.md#run-it-yourself) in the README.

- [Configuration](#configuration)
- [Testnet setup and account roles](#testnet-setup-and-account-roles)
- [CLI commands](#cli-commands)
- [End-to-end walkthrough](#end-to-end-walkthrough)
- [Notes and limits](#notes-and-limits)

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
| `npm run test:live` | Live Testnet tests (opt-in, see [Testing](../README.md#testing)) | No |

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

## Notes and limits

- **`npm run pay` sends a new payment every time it runs.** That is how SETTLED-INV-0001 was paid twice:
  the command was run in two places, about one ledger apart. Both transactions carry the memo
  `07c0d1b9…09e5`, and the balances confirm two payments: Alice 20 → 18 USDC, Bob 0 → 2 USDC.
- **Network errors aren't retried.** Horizon sometimes answers `Error: fetch failed`. Commands can be run
  again, except `npm run pay`: check the account's history first.
- **Keys are kept in a plaintext `.env`.** The file is written with mode `0600`, which Windows ignores.
  This is acceptable for Testnet only. If a key is ever exposed, delete `.env` and run `npm run setup`
  to create new accounts.
- **Old invoices are rejected.** Schema v1 used `issuer*` with the opposite meaning. The two v1 invoices
  are kept in `fixtures/legacy-v1/` because the failed transaction on record was made from one.
- **Versions are pinned** in `package.json` and `package-lock.json`. `overrides` pins `axios`, which the
  Stellar SDK depends on, to 1.22.0 because earlier versions have published security advisories.
