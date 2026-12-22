import {
  FeeBumpTransaction,
  MemoHash,
  NotFoundError,
  TransactionBuilder,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { HORIZON_URL, NETWORK_PASSPHRASE, horizon } from "./config.js";
import { fingerprint, parseInvoice, type Invoice } from "./invoice.js";
import { toStroops } from "./amount.js";


/** The raw fields we take from Horizon. Everything else is derived from the XDR. */
export interface RawTransaction {
  hash: string;
  successful: boolean;
  envelope_xdr: string;
  result_xdr: string;
}

/** Looks up a transaction by hash; returns null when the network has no such transaction. */
export type TransactionSource = (hash: string) => Promise<RawTransaction | null>;

export const horizonSource: TransactionSource = async (hash) => {
  try {
    const r = await horizon().transactions().transaction(hash).call();
    return { hash: r.hash, successful: r.successful, envelope_xdr: r.envelope_xdr, result_xdr: r.result_xdr };
  } catch (err) {
    if (err instanceof NotFoundError) return null;
    throw err;
  }
};

export interface Check {
  name: string;
  passed: boolean;
  expected?: string;
  actual?: string;
  detail?: string;
}

export interface VerificationResult {
  status: "PASS" | "FAIL";
  txHash: string;
  invoiceFingerprint: string | null;
  source: string;
  checks: Check[];
}

const HASH_RE = /^[0-9a-f]{64}$/;

/**
 * Independently verify that `txHash` is a successful Stellar Testnet USDC
 * payment of exactly this invoice. Nothing is cached or trusted locally: the
 * invoice fingerprint is recomputed and the transaction envelope and result
 * are decoded from the XDR returned by the network.
 */
export async function verifyPayment(
  invoiceInput: unknown,
  txHashInput: string,
  source: TransactionSource = horizonSource,
): Promise<VerificationResult> {
  const checks: Check[] = [];
  const add = (c: Check) => (checks.push(c), c.passed);
  const txHash = String(txHashInput).trim().toLowerCase();
  const done = (fp: string | null): VerificationResult => ({
    status: checks.length > 0 && checks.every((c) => c.passed) ? "PASS" : "FAIL",
    txHash,
    invoiceFingerprint: fp,
    source: source === horizonSource ? HORIZON_URL : "custom",
    checks,
  });

  // 1. Invoice is valid and fingerprinted afresh.
  let invoice: Invoice;
  let fp: string;
  try {
    invoice = parseInvoice(invoiceInput);
    fp = fingerprint(invoice);
    add({ name: "invoiceValid", passed: true, actual: fp });
  } catch (err) {
    add({ name: "invoiceValid", passed: false, detail: (err as Error).message });
    return done(null);
  }

  // 2. Hash is well formed.
  if (!add({ name: "txHashFormat", passed: HASH_RE.test(txHash), actual: txHash, detail: "64 hex characters" })) {
    return done(fp);
  }

  // 3. Transaction exists on the network.
  const raw = await source(txHash);
  if (!add({ name: "transactionExists", passed: raw !== null, detail: raw ? undefined : "not found on network" }) || !raw) {
    return done(fp);
  }

  // 4. The envelope we were given really is the transaction with this hash (on Testnet).
  let tx: Transaction;
  try {
    const parsed = TransactionBuilder.fromXDR(raw.envelope_xdr, NETWORK_PASSPHRASE);
    const envelopeHash = Buffer.from(parsed.hash()).toString("hex");
    add({ name: "envelopeHashMatches", passed: envelopeHash === txHash && raw.hash === txHash, expected: txHash, actual: envelopeHash });
    tx = parsed instanceof FeeBumpTransaction ? parsed.innerTransaction : parsed;
  } catch (err) {
    add({ name: "envelopeDecodes", passed: false, detail: (err as Error).message });
    return done(fp);
  }

  // 5. The transaction succeeded, by Horizon's flag AND by the decoded result code.
  let opResults: xdr.OperationResult[] = [];
  let resultType = "undecodable";
  let resultSuccess = false;
  try {
    const result = xdr.TransactionResult.fromXDR(raw.result_xdr, "base64").result;
    resultType = result.type;
    if (result.type === "txSuccess" || result.type === "txFailed") opResults = result.results;
    resultSuccess = result.type === "txSuccess";
    if (result.type === "txFeeBumpInnerSuccess" || result.type === "txFeeBumpInnerFailed") {
      const inner = result.innerResultPair.result.result;
      resultType = `${result.type}/${inner.type}`;
      if (inner.type === "txSuccess" || inner.type === "txFailed") opResults = inner.results;
      resultSuccess = result.type === "txFeeBumpInnerSuccess" && inner.type === "txSuccess";
    }
  } catch {
    /* resultType stays "undecodable" */
  }
  const succeeded = raw.successful === true && resultSuccess && opResults.length === tx.operations.length;
  add({ name: "transactionSucceeded", passed: succeeded, expected: "successful", actual: `successful=${raw.successful}, result=${resultType}` });

  // 6-8. Memo is a 32-byte MEMO_HASH equal to the recomputed fingerprint.
  const memo = tx.memo;
  const isHash = memo.type === MemoHash;
  add({ name: "memoTypeHash", passed: isHash, expected: "MEMO_HASH", actual: String(memo.type) });
  const memoBytes = isHash && memo.value instanceof Uint8Array ? memo.value : null;
  add({ name: "memoLength32", passed: memoBytes?.length === 32, expected: "32", actual: String(memoBytes?.length ?? 0) });
  const memoHex = memoBytes ? Buffer.from(memoBytes).toString("hex") : "";
  add({ name: "memoMatchesFingerprint", passed: memoHex === fp, expected: fp, actual: memoHex || "(none)" });

  // 9. Exactly one payment operation, and it succeeded.
  const payments = tx.operations
    .map((op, index) => ({ op, index }))
    .filter((p) => p.op.type === "payment");
  const only = payments.length === 1 ? payments[0]! : null;
  const opResult = only ? opResults[only.index] : undefined;
  const opOk = opResult?.type === "opInner" && opResult.tr.type === "payment" && opResult.tr.paymentResult.type === "paymentSuccess";
  add({
    name: "paymentOperationSucceeded",
    passed: succeeded && only !== null && opOk,
    expected: "exactly one successful payment operation",
    actual: `${payments.length} payment op(s)${only ? `, result ${opResult ? describeOpResult(opResult) : "missing"}` : ""}`,
  });
  if (!only || only.op.type !== "payment") return done(fp);
  const pay = only.op;

  // 10-14. The operation pays what the invoice says.
  // Payee is the invoice issuer (Bob); payer is the invoice customer (Alice).
  add({ name: "recipientMatches", passed: pay.destination === invoice.issuerAddress, expected: `issuerAddress ${invoice.issuerAddress}`, actual: pay.destination });
  const sender = pay.source ?? tx.source;
  add({ name: "senderMatches", passed: sender === invoice.customerAddress, expected: `customerAddress ${invoice.customerAddress}`, actual: sender });

  let amountOk = false;
  try {
    amountOk = toStroops(pay.amount) === toStroops(invoice.amount);
  } catch {
    amountOk = false;
  }
  add({ name: "amountMatches", passed: amountOk, expected: invoice.amount, actual: pay.amount });

  const native = pay.asset.isNative();
  add({ name: "assetCodeMatches", passed: !native && pay.asset.getCode() === invoice.assetCode, expected: invoice.assetCode, actual: native ? "XLM (native)" : pay.asset.getCode() });
  add({ name: "assetIssuerMatches", passed: !native && pay.asset.getIssuer() === invoice.assetIssuer, expected: invoice.assetIssuer, actual: native ? "(native)" : pay.asset.getIssuer() });

  return done(fp);
}

function describeOpResult(r: xdr.OperationResult): string {
  if (r.type !== "opInner") return r.type;
  if (r.tr.type === "payment") return r.tr.paymentResult.type;
  return r.tr.type;
}

export function formatResult(r: VerificationResult): string {
  const lines = [`Verification ${r.status}  tx ${r.txHash}`, `Invoice fingerprint: ${r.invoiceFingerprint ?? "(invalid invoice)"}`, `Source: ${r.source}`];
  for (const c of r.checks) {
    const tail = [c.expected !== undefined && `expected ${c.expected}`, c.actual !== undefined && `actual ${c.actual}`, c.detail]
      .filter(Boolean)
      .join("; ");
    lines.push(`  ${c.passed ? "PASS" : "FAIL"}  ${c.name}${tail ? `  (${tail})` : ""}`);
  }
  return lines.join("\n");
}
