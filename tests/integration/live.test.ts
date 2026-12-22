/**
 * LIVE Stellar Testnet integration tests. Nothing here is mocked: every check
 * reads from Horizon Testnet. They run only when SETTLED_TX_HASH names a real
 * payment made with `npm run pay` for fixtures/invoice.json, e.g.
 *
 *   $env:SETTLED_TX_HASH="<hash>"; npm run test:live
 *
 * Without it the suite is reported as skipped, never as passed.
 */
import { describe, expect, it } from "vitest";
import { Keypair } from "@stellar/stellar-sdk";
import { DEFAULT_INVOICE_PATH } from "../../src/config.js";
import { readInvoiceFile, type Invoice } from "../../src/invoice.js";
import { verifyPayment } from "../../src/verify.js";

const txHash = process.env.SETTLED_TX_HASH;
const failedTxHash = process.env.SETTLED_FAILED_TX_HASH;

describe.skipIf(!txHash)("live Testnet verification", () => {
  const invoice = readInvoiceFile(DEFAULT_INVOICE_PATH) as Invoice;

  it("verifies the real payment against its invoice", async () => {
    const r = await verifyPayment(invoice, txHash!);
    expect(r.checks.filter((c) => !c.passed)).toEqual([]);
    expect(r.status).toBe("PASS");
  }, 30_000);

  it("rejects the real payment for an altered amount", async () => {
    const r = await verifyPayment({ ...invoice, amount: "1.01" }, txHash!);
    expect(r.status).toBe("FAIL");
    expect(r.checks.find((c) => c.name === "memoMatchesFingerprint")?.passed).toBe(false);
  }, 30_000);

  it("rejects the real payment for an altered payee (issuer)", async () => {
    const r = await verifyPayment({ ...invoice, issuerAddress: Keypair.random().publicKey() }, txHash!);
    expect(r.status).toBe("FAIL");
    expect(r.checks.find((c) => c.name === "recipientMatches")?.passed).toBe(false);
  }, 30_000);

  it("rejects the real payment for an altered payer (customer)", async () => {
    const r = await verifyPayment({ ...invoice, customerAddress: Keypair.random().publicKey() }, txHash!);
    expect(r.status).toBe("FAIL");
    expect(r.checks.find((c) => c.name === "senderMatches")?.passed).toBe(false);
  }, 30_000);

  it("rejects the real payment for an altered invoice reference", async () => {
    const r = await verifyPayment({ ...invoice, invoiceId: `${invoice.invoiceId}-X` }, txHash!);
    expect(r.status).toBe("FAIL");
  }, 30_000);

  it("rejects a hash that is not on the network", async () => {
    const r = await verifyPayment(invoice, "0".repeat(64));
    expect(r.status).toBe("FAIL");
    expect(r.checks.find((c) => c.name === "transactionExists")?.passed).toBe(false);
  }, 30_000);
});

describe.skipIf(!failedTxHash)("live Testnet failed transaction", () => {
  it("never verifies a transaction that failed on-ledger", async () => {
    const invoice = readInvoiceFile(DEFAULT_INVOICE_PATH.replace("invoice.json", "invoice-unpayable.json"));
    const r = await verifyPayment(invoice, failedTxHash!);
    expect(r.status).toBe("FAIL");
    expect(r.checks.find((c) => c.name === "transactionSucceeded")?.passed).toBe(false);
    expect(r.checks.find((c) => c.name === "memoMatchesFingerprint")?.passed).toBe(true);
  }, 30_000);
});
