/**
 * Unit tests for the verification logic. These never touch the network:
 * each case builds and signs a real Stellar transaction envelope locally and
 * feeds it, with an XDR TransactionResult, through an injected source.
 * They prove what the verifier accepts and rejects; they are not evidence of
 * a live payment (see tests/integration for that).
 */
import { describe, expect, it } from "vitest";
import { Account, Asset, BASE_FEE, Keypair, Memo, Operation, TransactionBuilder, xdr } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE, USDC } from "../src/config.js";
import { fingerprint } from "../src/invoice.js";
import { verifyPayment, type RawTransaction, type TransactionSource } from "../src/verify.js";
import { alice, aliceKp, bobKp, bob, mallory, malloryKp, sampleInvoice } from "./helpers.js";

type Outcome = "success" | "underfunded";

interface TxSpec {
  /** Source account and signer. Defaults to Alice, the invoice customer. */
  payer?: Keypair;
  memo?: Memo;
  destination?: string;
  amount?: string;
  asset?: Asset;
  outcome?: Outcome;
  networkPassphrase?: string;
  extraOps?: number;
}

function resultXdr(outcome: Outcome, opCount: number): string {
  const op = (o: Outcome) =>
    xdr.OperationResult.opInner(
      xdr.OperationResultTr.payment(o === "success" ? xdr.PaymentResult.paymentSuccess() : xdr.PaymentResult.paymentUnderfunded()),
    );
  const ops = Array.from({ length: opCount }, () => op(outcome));
  const result = outcome === "success" ? xdr.TransactionResultResult.txSuccess(ops) : xdr.TransactionResultResult.txFailed(ops);
  return new xdr.TransactionResult({ feeCharged: 100n, result, ext: xdr.TransactionResultExt.v0() }).toXDR("base64");
}

function buildTx(spec: TxSpec = {}): RawTransaction {
  const payer = spec.payer ?? aliceKp;
  const builder = new TransactionBuilder(new Account(payer.publicKey(), "100"), {
    fee: BASE_FEE,
    networkPassphrase: spec.networkPassphrase ?? NETWORK_PASSPHRASE,
  });
  const payment = Operation.payment({
    destination: spec.destination ?? bob,
    asset: spec.asset ?? USDC,
    amount: spec.amount ?? "1.00",
  });
  for (let i = 0; i <= (spec.extraOps ?? 0); i++) builder.addOperation(payment);
  const tx = builder.addMemo(spec.memo ?? Memo.hash(fingerprint(sampleInvoice))).setTimeout(0).build();
  tx.sign(payer);
  const outcome = spec.outcome ?? "success";
  return {
    hash: Buffer.from(tx.hash()).toString("hex"),
    successful: outcome === "success",
    envelope_xdr: tx.toEnvelope().toXDR("base64"),
    result_xdr: resultXdr(outcome, 1 + (spec.extraOps ?? 0)),
  };
}

const sourceOf = (...txs: RawTransaction[]): TransactionSource => async (hash) => txs.find((t) => t.hash === hash) ?? null;

async function run(spec: TxSpec = {}, invoice: unknown = sampleInvoice) {
  const tx = buildTx(spec);
  return verifyPayment(invoice, tx.hash, sourceOf(tx));
}

const failed = (r: Awaited<ReturnType<typeof run>>) => r.checks.filter((c) => !c.passed).map((c) => c.name);

describe("verifyPayment", () => {
  it("passes a matching successful payment", async () => {
    const r = await run();
    expect(failed(r)).toEqual([]);
    expect(r.status).toBe("PASS");
  });

  it("rejects malformed transaction hashes", async () => {
    const r = await verifyPayment(sampleInvoice, "not-a-hash", sourceOf());
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["txHashFormat"]);
  });

  it("rejects a well-formed hash that does not exist", async () => {
    const r = await verifyPayment(sampleInvoice, "00".repeat(32), sourceOf(buildTx()));
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["transactionExists"]);
  });

  it("rejects a source that returns a different transaction than the hash requested", async () => {
    const real = buildTx();
    const other = buildTx({ amount: "2.00" });
    const lying: TransactionSource = async () => ({ ...other, hash: real.hash });
    const r = await verifyPayment(sampleInvoice, real.hash, lying);
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toContain("envelopeHashMatches");
  });

  it("rejects a transaction signed for another network", async () => {
    const r = await run({ networkPassphrase: "Public Global Stellar Network ; September 2015" });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toContain("envelopeHashMatches");
  });

  it("rejects an incorrect MemoHash", async () => {
    const r = await run({ memo: Memo.hash("ab".repeat(32)) });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["memoMatchesFingerprint"]);
  });

  it("rejects a non-hash memo carrying the fingerprint as text", async () => {
    const r = await run({ memo: Memo.text(fingerprint(sampleInvoice).slice(0, 28)) });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(expect.arrayContaining(["memoTypeHash", "memoLength32", "memoMatchesFingerprint"]));
  });

  it("rejects a missing memo", async () => {
    const r = await run({ memo: Memo.none() });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toContain("memoTypeHash");
  });

  it("rejects an altered invoice against the original payment", async () => {
    const r = await run({}, { ...sampleInvoice, amount: "1.01" });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["memoMatchesFingerprint", "amountMatches"]);
  });

  it("checks the payee against the invoice issuer and the payer against the invoice customer", async () => {
    const r = await run();
    expect(r.checks.find((c) => c.name === "recipientMatches")).toMatchObject({ passed: true, actual: bob });
    expect(r.checks.find((c) => c.name === "senderMatches")).toMatchObject({ passed: true, actual: alice });
  });

  it("rejects an incorrect recipient (payment not to the invoice issuer)", async () => {
    const r = await run({ destination: mallory });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["recipientMatches"]);
  });

  it("rejects an incorrect sender (payment not from the invoice customer)", async () => {
    const r = await run({ payer: malloryKp });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["senderMatches"]);
  });

  it("rejects a payment in the reverse direction (issuer paying customer)", async () => {
    const r = await run({ payer: bobKp, destination: alice });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["recipientMatches", "senderMatches"]);
  });

  it("rejects an invoice whose issuer and customer roles are swapped", async () => {
    const swapped = {
      ...sampleInvoice,
      issuerName: sampleInvoice.customerName,
      issuerAddress: sampleInvoice.customerAddress,
      customerName: sampleInvoice.issuerName,
      customerAddress: sampleInvoice.issuerAddress,
    };
    const r = await run({}, swapped);
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["memoMatchesFingerprint", "recipientMatches", "senderMatches"]);
  });

  it("rejects an incorrect amount, including off by one stroop", async () => {
    expect(failed(await run({ amount: "2.00" }))).toEqual(["amountMatches"]);
    expect(failed(await run({ amount: "1.0000001" }))).toEqual(["amountMatches"]);
    expect(failed(await run({ amount: "0.9999999" }))).toEqual(["amountMatches"]);
  });

  it("rejects an incorrect asset code", async () => {
    const r = await run({ asset: new Asset("USDT", USDC.getIssuer()) });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["assetCodeMatches"]);
  });

  it("rejects a look-alike USDC from another issuer", async () => {
    const r = await run({ asset: new Asset("USDC", Keypair.random().publicKey()) });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["assetIssuerMatches"]);
  });

  it("rejects a native XLM payment", async () => {
    const r = await run({ asset: Asset.native() });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(expect.arrayContaining(["assetCodeMatches", "assetIssuerMatches"]));
  });

  it("never verifies a failed transaction, even when every field matches", async () => {
    const r = await run({ outcome: "underfunded" });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["transactionSucceeded", "paymentOperationSucceeded"]);
  });

  it("never verifies when Horizon's success flag and the result XDR disagree", async () => {
    const tx = buildTx({ outcome: "underfunded" });
    const r = await verifyPayment(sampleInvoice, tx.hash, sourceOf({ ...tx, successful: true }));
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toContain("transactionSucceeded");
  });

  it("rejects ambiguous transactions with more than one payment", async () => {
    const r = await run({ extraOps: 1 });
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["paymentOperationSucceeded"]);
  });

  it("rejects an invalid invoice before looking anything up", async () => {
    let looked = false;
    const r = await verifyPayment({ ...sampleInvoice, amount: 1 }, "00".repeat(32), async () => ((looked = true), null));
    expect(r.status).toBe("FAIL");
    expect(failed(r)).toEqual(["invoiceValid"]);
    expect(looked).toBe(false);
  });
});
