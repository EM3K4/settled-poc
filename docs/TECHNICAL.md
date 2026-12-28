# Settled PoC — technical design

This document covers the invoice schema, canonicalization, fingerprinting, MemoHash usage, the
verification algorithm, the architecture and the main technical decisions. For an
overview, see the [README](../README.md). For setup and commands, see the [command line guide](CLI.md).

## 1. Invoice schema v2

An invoice is a JSON object with **exactly** these ten fields. The order shown is the canonical
serialization order.

| # | Field | Type | Rules |
|---|---|---|---|
| 1 | `schemaVersion` | number | Must be `2` |
| 2 | `invoiceId` | string | Non-empty; NFC-normalized |
| 3 | `issuerName` | string | Non-empty; NFC-normalized. The party that **issues the invoice and is paid** |
| 4 | `issuerAddress` | string | Valid Stellar `G…` public key. **Must be the payment destination** |
| 5 | `customerName` | string | Non-empty; NFC-normalized. The party **billed, who pays** |
| 6 | `customerAddress` | string | Valid `G…` public key, different from `issuerAddress`. **Must be the payment source** |
| 7 | `amount` | string | Decimal string, `>0`, at most 7 fractional digits, within int64 stroops. A JSON number is rejected |
| 8 | `assetCode` | string | 1–12 alphanumeric characters |
| 9 | `assetIssuer` | string | Valid `G…` public key |
| 10 | `issuedAt` | string | ISO-8601 UTC timestamp ending in `Z`, e.g. `2026-12-21T11:38:12Z` |

Validation is strict:

- **Unknown fields are rejected.** Data outside the fingerprint can't travel with the invoice
  and look authoritative.
- **Missing fields are rejected.**

Example, the invoice paid on Testnet (`fixtures/invoice.json`):

```json
{
  "schemaVersion": 2,
  "invoiceId": "SETTLED-INV-0001",
  "issuerName": "Bob Testnet Studio",
  "issuerAddress": "GAGOGZVWU7RWHYAZEVL3MBOR2YWX5CQIZUG2G5CEXCGX2CCRRVJL3AEE",
  "customerName": "Alice Testnet Ltd",
  "customerAddress": "GDJNAIMY7SFMJ4ISRTM3NJNUQF4AY4F7RLCTPBB2HSLXSJCWQC5N3G2J",
  "amount": "1.00",
  "assetCode": "USDC",
  "assetIssuer": "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5",
  "issuedAt": "2026-12-21T11:38:12.000Z"
}
```

### Schema history

**v1 (retired)** used `issuer*` for the payer and `recipient*` for the payee. That contradicted
the business roles, in which the freelancer issues the invoice and receives the money. v2:

- renames `recipient*` to `customer*`;
- redefines `issuer*` as the payee;
- adds the "issuer ≠ customer" rule;
- requires `schemaVersion: 2`.

v1 files are therefore rejected rather than silently re-read with the opposite meaning. They're
kept only in `fixtures/legacy-v1/`.

## 2. Canonicalization

`canonicalize()` in `src/invoice.ts` turns any valid input into one exact string:

1. **Validate** with `parseInvoice()`; any violation throws.
2. **Normalize values:**
   - `amount`: converted to its canonical 7-decimal form via exact integer stroops, e.g.
     `"1"`, `"1.0"` and `"1.00"` all become `"1.0000000"`. This matches how Stellar and Horizon
     represent amounts, and equal amounts yield equal fingerprints.
   - `issuedAt`: `new Date(x).toISOString()`, e.g. `…:12Z` becomes `…:12.000Z`.
   - Text fields: Unicode NFC, so visually identical names encoded differently hash identically.
   - Addresses, asset code and `invoiceId` are otherwise kept byte-for-byte. Case matters.
3. **Serialize** with compact `JSON.stringify` over an object whose keys are inserted in the
   fixed `INVOICE_FIELDS` order. Input key order doesn't matter, and there is no whitespace.
   String escaping follows `JSON.stringify`.

Canonical form of the example above:

```
{"schemaVersion":2,"invoiceId":"SETTLED-INV-0001","issuerName":"Bob Testnet Studio","issuerAddress":"GAGOGZVWU7RWHYAZEVL3MBOR2YWX5CQIZUG2G5CEXCGX2CCRRVJL3AEE","customerName":"Alice Testnet Ltd","customerAddress":"GDJNAIMY7SFMJ4ISRTM3NJNUQF4AY4F7RLCTPBB2HSLXSJCWQC5N3G2J","amount":"1.0000000","assetCode":"USDC","assetIssuer":"GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5","issuedAt":"2026-12-21T11:38:12.000Z"}
```

Changing the field order, the field names or any normalization rule changes every fingerprint,
so it is a **schema change** and requires a new `schemaVersion`.

## 3. SHA-256 fingerprint

```
fingerprint = hex( SHA-256( UTF-8( canonicalize(invoice) ) ) )
```

- The fingerprint is computed with Node's `crypto.createHash("sha256")`.
- The output is 64 lowercase hex characters, i.e. 32 bytes.
- SETTLED-INV-0001's fingerprint is `07c0d1b92a468c4c5e5bac0d3f4dcd520feff9cbfb4bf2b10c3f9c49cee709e5`.

To reproduce it in another language, build the canonical string as in §2 and hash its UTF-8
bytes. No other input goes into the hash.

## 4. Stellar MemoHash usage

Stellar transactions carry one memo. `MEMO_HASH` holds exactly **32 bytes**, which is exactly a
SHA-256 digest. The payment command attaches the fingerprint with `Memo.hash(fingerprintHex)`:

```ts
new TransactionBuilder(aliceAccount, { fee, networkPassphrase: Networks.TESTNET })
  .addOperation(Operation.payment({ destination: invoice.issuerAddress, asset: USDC, amount: invoice.amount }))
  .addMemo(Memo.hash(fingerprint))
  .setTimeout(60)
  .build();
```

Properties this relies on:

- **The memo is covered by the signature.** It's part of the signed envelope, so it can't be
  altered without invalidating the transaction hash and the signature.
- **The memo binds by commitment.** Only the hash is on-chain, not the invoice's text. Anyone holding the
  invoice can recompute the hash. The payment itself is public, as every Stellar payment is: both
  addresses, the amount and the asset. Someone who guesses every field exactly could confirm the guess.
- **`MEMO_TEXT` is not accepted.** It holds at most 28 bytes, which is too small for a digest.
  Verification requires the memo type to be `MEMO_HASH`.

## 5. Payment flow (`src/payment.ts`, `src/submit.ts`)

1. Load Alice's secret from `.env` and Bob's public key.
2. Read and validate the invoice, then compute its fingerprint.
3. Refuse to continue unless `issuerAddress == BOB_PUBLIC` and `customerAddress == Alice`.
4. Pre-flight check: Alice has a USDC trustline and a balance of at least the amount
   (compared as `bigint` stroops).
5. Load Alice's current sequence number, then build a single classic `Payment` with
   `Memo.hash` and a 60-second time bound. The fee is the larger of `BASE_FEE` and Horizon's
   fee stat.
6. Sign with Alice's keypair. Only Alice's key signs.
7. Submit. A `TransactionFailedError` is surfaced with Horizon's result codes. Any other submit
   error, such as a timeout, is **not** treated as failure.
8. **Confirm independently:** poll `GET /transactions/{hash}` for up to 60 seconds until it's in a
   ledger. Success is reported only if that record says `successful: true`. The submit response
   alone is never trusted.

## 6. Independent verification (`src/verify.ts`)

`verifyPayment(invoice, txHash)` holds no state and trusts nothing local:

- It recomputes the fingerprint from the invoice it is given.
- It reads the transaction from Horizon (`GET /transactions/{hash}`).
- It derives everything else by decoding the XDR with the SDK:
  - `TransactionBuilder.fromXDR(envelope_xdr, Networks.TESTNET)` for the envelope;
  - `xdr.TransactionResult.fromXDR(result_xdr, "base64")` for the result.

Checks, in order:

| # | Check | Passes when |
|---|---|---|
| 1 | `invoiceValid` | The invoice passes schema v2 validation (the fingerprint is recomputed) |
| 2 | `txHashFormat` | The hash is 64 hex characters |
| 3 | `transactionExists` | Horizon returns the transaction (404 means FAIL) |
| 4 | `envelopeHashMatches` | The decoded envelope, hashed with the **Testnet** passphrase, equals the requested hash. This proves the envelope is the transaction asked for, on the right network |
| 5 | `transactionSucceeded` | Horizon `successful === true` **and** decoded result `txSuccess` (or fee-bump inner success), with one result per operation. Both signals must agree |
| 6 | `memoTypeHash` | The memo type is `MEMO_HASH` |
| 7 | `memoLength32` | The memo is exactly 32 bytes |
| 8 | `memoMatchesFingerprint` | The memo bytes equal the recomputed fingerprint |
| 9 | `paymentOperationSucceeded` | **Exactly one** `payment` operation, and its own result is `paymentSuccess` |
| 10 | `recipientMatches` | The payment destination equals `issuerAddress` |
| 11 | `senderMatches` | The payment source (operation source, else transaction source) equals `customerAddress` |
| 12 | `amountMatches` | `toStroops(op.amount) === toStroops(invoice.amount)` (`bigint`) |
| 13 | `assetCodeMatches` | The asset is not native and its code equals `assetCode` |
| 14 | `assetIssuerMatches` | The asset is not native and its issuer equals `assetIssuer` |

- The overall `status` is `PASS` only if **every** check passes.
- Checks that can't be evaluated, for example after a lookup failure, are omitted rather than
  passed.
- For fee-bump transactions the inner transaction is inspected.
- The function takes an injectable `TransactionSource`. Production uses Horizon; unit tests pass
  locally built XDR. The verification logic is the same either way.

## 7. Amounts without floating point (`src/amount.ts`)

Stellar amounts are int64 counts of stroops, where 1 unit = 10⁷ stroops.

- `toStroops("1.00")` parses the decimal string with a strict regex into a `bigint`
  (`10000000n`).
- It rejects numbers, signs, exponents, more than 7 decimals and values above int64.
- Every comparison and balance check uses `bigint`. JavaScript `number` is never used for money.

## 8. Architecture

```
        fixtures/invoice.json
                │
          invoice.ts ── parseInvoice → canonicalize → SHA-256 ──► fingerprint
                │                                                    │
   payment.ts ──┴─ build Payment + Memo.hash(fp) ─ sign(Alice) ─► submit.ts ─► Horizon Testnet
                                                                      │  (submit, then poll
                                                                      │   GET /transactions/{hash})
   verify.ts ◄──────────── GET /transactions/{hash} ─────────────────┘
       │  decode envelope + result XDR, recompute fingerprint, 14 checks
       ▼
   VerificationResult { status, checks[] }  ── cli.ts formats / --json
```

| Module | Responsibility | Network |
|---|---|---|
| `config.ts` | Constants, `.env` loading, Horizon client | — |
| `amount.ts` | Exact decimal and stroop conversion | — |
| `invoice.ts` | Schema, canonicalization, fingerprint | — |
| `accounts.ts` | Keypairs, Friendbot, trustlines, balances | read/write |
| `submit.ts` | Submit and confirm from the ledger | read/write |
| `payment.ts` | Build and sign the invoice payment | read/write |
| `verify.ts` | Independent verification | read-only |
| `cli.ts` | Argument parsing, output, exit codes | — |

## 9. Key technical decisions

| Decision | Why |
|---|---|
| Classic `Payment` + `ChangeTrust` only; no Soroban or SAC | The goal is to prove binding with the simplest, most widely supported primitives |
| `MEMO_HASH` for the fingerprint | It's exactly 32 bytes, signed, and commits to the invoice without revealing its contents |
| Strict schema with a fixed field order and normalized values | The same invoice must produce the same hash everywhere; extra fields are a tampering vector |
| Amount normalized to 7 decimals before hashing | `"1.00"` and `"1"` are the same money and should be the same invoice |
| `schemaVersion` bumped on the role correction | A v1 file must never be reinterpreted under v2 meanings |
| Confirm by re-reading the ledger, not the submit response | Submissions can time out or be ambiguous; only the ledger is authoritative |
| Success requires Horizon's flag **and** the decoded result XDR | Defence against a misreporting or misread field |
| Envelope hash recomputed with the Testnet passphrase | Binds the data to the requested hash and to the correct network |
| Exactly one payment operation | Avoids ambiguity about which operation pays the invoice |
| `bigint` stroops for all money | No floating-point rounding |
| Injectable transaction source | The same verifier can be unit-tested with real XDR offline and run live unchanged |
| No local database or cache | Verification must be reproducible by anyone from the invoice and public chain data |
| `tsx` instead of a build step | Keeps the PoC small; `tsc --noEmit` still type-checks everything |
| Live tests opt-in, skipped (not passed) without a hash | Live tests must never be faked or silently pass |

## 10. Reconciliation (not implemented)

The Testnet run produced two valid payments for SETTLED-INV-0001 (ledgers 6366242 and 6366243).
Per-transaction verification correctly passes both. Invoice-level reconciliation would add the
following:

1. List the issuer's incoming payments from Horizon (`/accounts/{issuer}/payments`, joined with
   transactions), from `issuedAt` onwards.
2. Select the payments whose transaction memo is `MEMO_HASH` equal to the fingerprint, and run
   `verifyPayment` on each.
3. Sum the verified amounts and report `unpaid`, `paid`, `overpaid (n payments)` or `underpaid`.
4. Optionally make `npm run pay` refuse to pay an invoice that reconciliation already reports
   as paid.
