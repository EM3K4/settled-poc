# Settled

**Invoices that prove themselves.**

Settled ties an invoice to the exact payment that settles it, so anyone can check that the payment
is real and which invoice it was for. It runs on [Stellar](https://stellar.org), a public payment
network.

**[Open the live app](https://settled-stellar.vercel.app)** · no sign-in, no wallet, nothing to install

[![Settled's homepage: an invoice and a Stellar payment that carry the same fingerprint](docs/images/homepage.png)](https://settled-stellar.vercel.app)

> **Proof of concept on Stellar Testnet**, Stellar's public practice network. The transactions are
> real and public, but the money is test money with no value.

**Check it in one minute**

1. Open [Verify](https://settled-stellar.vercel.app/#verify). It checks a recorded payment, read live from Stellar: **Payment verified**, 14 of 14 checks.
2. Press **Amount changed to 1.01**. The payment is the same but the invoice isn't: **Payment does not match**.
3. Open the [same payment on a public explorer](https://stellar.expert/explorer/testnet/tx/9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382), a site that isn't ours.

## Contents

- [The problem](#the-problem)
- [How Settled works](#how-settled-works)
- [Walkthrough: Create, Verify, Evidence](#walkthrough-create-verify-evidence)
- [Evidence on Stellar Testnet](#evidence-on-stellar-testnet)
- [What it can't tell you](#what-it-cant-tell-you)
- [Status and roadmap](#status-and-roadmap)
- [Run it yourself](#run-it-yourself)
- [Testing](#testing)
- [Technology and architecture](#technology-and-architecture)
- [Security](#security)

More detail: [command line guide](docs/CLI.md) · [technical design](docs/TECHNICAL.md) · [website notes](web/README.md)

## The problem

A freelancer sends an invoice. The customer replies with a screenshot: "Paid."

The screenshot shows that some money moved. It doesn't show that the payment went through, that it was
for this invoice, or that the invoice still says what it said when it was paid. So people match
payments to invoices by hand, and disputes come down to one person's word against another's.

Payments in stablecoins (digital money that tracks a currency, such as USDC for the US dollar) have
the same gap. The payment is public, but usually nothing in it points to one exact invoice.

## How Settled works

1. **Create an invoice.** Who is paid, who pays, how much, and in which currency.
2. **Take its fingerprint.** Settled turns the whole invoice into a short code. The same invoice always gives the same code.
3. **Pay with the fingerprint attached.** The payment carries the code in its memo, a small note field that every Stellar payment can have.
4. **Check it.** Anyone with the invoice and the payment's ID can recompute the fingerprint and compare it with the payment on the public record.

Nobody has to trust the sender's screenshot, or Settled's word: every check shows what was expected
and what was found.

### The fingerprint

The fingerprint is a **SHA-256 hash**: a standard calculation that turns any text into 64 characters.
Change one letter of the text and the result is completely different. You can't work backwards from it
to the invoice, and finding a second invoice with the same one isn't practical.

This is the sample invoice, and the same invoice with one cent added:

| Invoice amount | Fingerprint |
|---|---|
| 1.00 USDC | `07c0d1b92a468c4c5e5bac0d3f4dcd520feff9cbfb4bf2b10c3f9c49cee709e5` |
| 1.01 USDC | `29e5db1c0db919da5b9dfd77f4de0de2cf4f6b561f846cd9d1c13d385f741fa4` |

A Stellar memo has room for exactly one such hash. The payer signs the memo together with the
payment, so nobody can change it afterwards. That is the link: **this payment names this exact version
of this invoice.** The invoice's text is never put on the network, only its fingerprint.

### Words used here

| Word | Meaning |
|---|---|
| Stellar | A public network for sending money. Its record of payments is open to everyone |
| Testnet | Stellar's practice network, with worthless test money |
| USDC | A digital US dollar issued by Circle. Here, Circle's Testnet version |
| Transaction hash | A payment's unique ID, 64 characters long |
| Ledger | One page of Stellar's public record. A new one closes every few seconds |
| Horizon | The public service that Settled asks for a transaction's data |

## Walkthrough: Create, Verify, Evidence

### Create

[Open Create](https://settled-stellar.vercel.app/#create). The form is already filled in with two test
accounts. Press **Create invoice** to get the finished invoice and its fingerprint, drawn as bars. What
you type stays in your browser.

![Create: the invoice form, and the finished invoice with its fingerprint](docs/images/create.png)

Then press **Verify a payment for it** and paste the hash of the recorded payment,
`9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382`. Settled refuses it, because that
payment was for a different invoice.

The website can't send money. Paying a new invoice is done with the
[command line tool](docs/CLI.md#end-to-end-walkthrough).

### Verify

[Open Verify](https://settled-stellar.vercel.app/#verify). Settled reads the transaction from Stellar
and runs 14 checks: the transaction exists and succeeded, the fingerprints are identical, and the payer,
payee, amount and currency match the invoice.

![Verify: Payment verified, with identical fingerprints on the invoice and the payment](docs/images/verify.png)

The examples show what happens when something is wrong:

| Example | What Settled says |
|---|---|
| Real payment | **Payment verified** |
| Amount changed to 1.01 | **Payment does not match**, and names the amount |
| Payer and payee swapped | **Payment does not match**, and names both |
| Failed transaction | **Transaction failed**: no money moved |
| Unknown hash | **Verification inconclusive**: this doesn't prove the invoice is unpaid |

![Verify: Payment does not match, after the invoice amount was changed to 1.01](docs/images/changed-invoice.png)

### Evidence

[Open Evidence](https://settled-stellar.vercel.app/#evidence) for the recorded transactions, each with
its raw data and a link to a public explorer. It includes our own mistake: the sample invoice was paid
twice. Both payments pass on their own, which shows exactly
[what this version can't tell you](#what-it-cant-tell-you).

![Evidence: the same invoice was paid twice, and each payment passes on its own](docs/images/evidence.png)

## Evidence on Stellar Testnet

All five were made on 21 December 2026. The links open stellar.expert, an independent explorer.

| What | Transaction | Ledger | Result |
|---|---|---|---|
| Payment of invoice SETTLED-INV-0001 | [`9fac55c2…3382`](https://stellar.expert/explorer/testnet/tx/9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382) | 6366242 | Succeeded. **Passes 14 of 14 checks** |
| Second payment of the same invoice, sent by accident | [`224b347e…23c5`](https://stellar.expert/explorer/testnet/tx/224b347ed7c8a15060dd0708c9501ddef54ea2ba19670e99ed6b5575c17b23c5) | 6366243 | Succeeded. **Also passes**, see the limits below |
| Payment of 1,000,000 USDC the account didn't have, made to fail, for a separate test invoice | [`f10b380a…4789`](https://stellar.expert/explorer/testnet/tx/f10b380ab3ec601c942ead7eda424cec33598a94f5178c6ec044e87ba4e74789) | 6365897 | Failed on Stellar. **Settled rejects it** |
| Setup: the payer's account accepts USDC | [`d6657c4c…c6a0`](https://stellar.expert/explorer/testnet/tx/d6657c4c808f888b9097853226869baccfa064828bcebf0c8d6611f92ba9c6a0) | 6365884 | Succeeded. Not a payment |
| Setup: the payee's account accepts USDC | [`43c72729…ebd9`](https://stellar.expert/explorer/testnet/tx/43c727294162ff4ac734168c00a1458d39787144bfa5c234bafdcd6a807bebd9) | 6365885 | Succeeded. Not a payment |

Settled uses Stellar's built-in payments and memos. It has no smart contract, so there is no contract ID.

Stellar wipes its Testnet a few times a year. If that happens, the links and live checks stop working.
Choose **Recorded copy** in Verify to use the saved answers instead.

## What it can't tell you

- **Whether an invoice was paid only once, or not at all.** Settled checks one transaction at a time. It doesn't look through an account's history, so it can't detect a duplicate, add up part payments or say that an invoice is unpaid.
- **Whether Horizon told the truth.** It asks one Horizon server. It recomputes the transaction's ID from the data returned and checks two separate signs of success, but it doesn't prove independently that the network accepted the transaction.
- **Whether the currency is the genuine one.** It checks that the payment used the asset issuer named in the invoice. The website points out an issuer that isn't Circle's; the command line tool doesn't.
- **Whether the people are who they say.** It checks account addresses, not identities.
- **Anything about other kinds of payment.** Only plain USDC payments on Testnet, one per transaction. Currency conversions, claimable balances and smart contract transfers are not recognised.

The command line tool also has no "already paid" guard: `npm run pay` sends a new payment every time it
runs. It keeps its Testnet keys in a plain `.env` file, which would not be acceptable for real money.

## Status and roadmap

**Working today**, and everything shown above:

- Invoice creation and fingerprinting, on the website and the command line.
- Paying an invoice with its fingerprint attached, on Testnet, from the command line.
- Checking one transaction against one invoice, on both, with the same code.
- Recorded evidence of a successful, a repeated and a failed payment.

**Proposed, not built:**

1. **Complete invoice history.** Look at all payments for an invoice and report duplicates, part payments and overpayments ([design sketch](docs/TECHNICAL.md#10-reconciliation-not-implemented)).
2. **A guard against paying twice**, using the same lookup.
3. **Refusing any USDC that isn't Circle's**, in the checks themselves.
4. **Less trust in one server**, by checking a payment against Stellar's own published records.
5. **Real money.** This needs proper key management and comes only after the steps above.

There are no integrations with wallets, accounting software or payment providers.

## Run it yourself

You need [Node.js](https://nodejs.org) 22.12 or later in the 22 series, or 24 or later, and Git.

### Check the recorded payment

This needs no keys, account or settings, and only reads from the network.

```bash
git clone https://github.com/EM3K4/settled-poc.git
cd settled-poc
npm ci
npm run verify -- 9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382
npm run demo:tamper -- 9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382
```

`verify` prints `Verification PASS` and 14 passing checks. `demo:tamper` accepts the original invoice
and rejects six altered copies of it.

### Run the website

From the `settled-poc` folder, after the steps above:

```bash
cd web
npm ci
npm start
```

Then open http://localhost:4173.

### Make your own payment

This creates two Testnet accounts and sends a real Testnet payment between them. You also need free test
USDC from Circle's faucet, which is a manual step. Follow the [command line guide](docs/CLI.md#testnet-setup-and-account-roles).

## Testing

From the `settled-poc` folder, after `npm ci` there and in `web/`:

```bash
npm run typecheck     # type checking
npm test              # invoice, fingerprint and verification rules, offline
npm test --prefix web # the website's code gives the same answers as the command line's, offline
```

To run the read-only tests against the recorded payment on Stellar Testnet:

```bash
SETTLED_TX_HASH=9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382 npm run test:live
```

In PowerShell: `$env:SETTLED_TX_HASH="9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382"; npm run test:live`

Results on 28 December 2026, from a fresh clone, with Node 22.24.0 on Linux:

| Tests | Result |
|---|---|
| Type checking | Clean |
| Command line unit tests | 40 passed |
| Live Testnet tests | 6 passed, 1 skipped |
| Website tests | 70 passed |
| Website in a real browser (Chromium), see [web/README.md](web/README.md#browser-tests) | 72 passed, one of them against live Testnet |
| `npm audit`, both packages | 0 known vulnerabilities |

The type checking, unit and website tests also pass on Node 24.24.0. The skipped test needs a new failed
payment made with the current invoice format. Safari, Firefox and physical phones haven't been tested.

The unit tests build and sign real Stellar transactions on your machine, without sending them. They
test the rules, but they aren't evidence that a payment happened. That is what the live tests are for.

## Technology and architecture

| Part | Built with |
|---|---|
| Command line tool | TypeScript 7.1.2, run with `tsx`, on Node.js |
| Stellar access | `@stellar/stellar-sdk` 17.5.0 and Stellar's public Testnet Horizon server |
| Website | TypeScript and plain HTML and CSS, bundled by `esbuild` into one page. No framework |
| Hosting | Vercel, as static files. There is no server or database of ours |
| Tests | Vitest, Node's test runner and Playwright |

The command line tool and the website run the same invoice and verification code. The website adds
only the wording.

```mermaid
flowchart TB
    I["Invoice"] -->|"fixed format, then SHA-256"| F["Fingerprint"]
    F -->|"npm run pay: placed in the payment's memo"| S[("Stellar Testnet")]
    S -->|"transaction, read through Horizon"| V["Verifier: 14 checks"]
    I -->|"fingerprint recomputed"| V
    V --> R["PASS or FAIL, with every check shown"]
```

```
src/         invoice, fingerprint, payment and verification code, and the command line tool
tests/       unit tests, and live Testnet tests
fixtures/    the sample invoice that was paid on Testnet
web/         the homepage and app, with their own tests
docs/        command line guide, technical design and screenshots
```

The 14 checks, the invoice format and the reasons behind each choice are in the
[technical design](docs/TECHNICAL.md).

## Security

- The website holds no keys and can't send a payment. The only thing it sends is a transaction hash, to Horizon.
- The command line tool keeps its Testnet keys in `.env`, which Git ignores. No command prints a secret key.
- It refuses to submit to any network other than Testnet.
- The addresses and transaction hashes in this repository are public Testnet data.

This code has not had an independent security audit.

## License

[MIT](LICENSE) © 2026 Nnaemeka Aaron
