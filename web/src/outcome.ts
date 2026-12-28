// Turns the verifier's result into words and groups. It decides nothing about a payment:
// every pass, fail, expected and found value comes from ../../src/verify.ts.
import type { Check, VerificationResult } from "./core.js";

export type Kind = "verified" | "failed" | "mismatch" | "inconclusive" | "input";
export interface Outcome { kind: Kind; title: string; text: string }

export const TOTAL_CHECKS = 14;

export const LABELS: Record<string, string> = {
  invoiceValid: "The invoice is complete and valid",
  txHashFormat: "The transaction hash is well formed",
  transactionExists: "Horizon has this transaction",
  envelopeHashMatches: "The transaction's content matches its hash",
  envelopeDecodes: "The transaction's content can be decoded",
  transactionSucceeded: "The transaction succeeded",
  paymentOperationSucceeded: "It holds exactly one successful payment",
  memoTypeHash: "It carries a hash memo",
  memoLength32: "The memo is 32 bytes long",
  memoMatchesFingerprint: "The memo is this invoice's fingerprint",
  recipientMatches: "The money went to the payee",
  senderMatches: "The money came from the payer",
  amountMatches: "The amount is exact",
  assetCodeMatches: "The asset code matches the invoice",
  assetIssuerMatches: "The asset issuer matches the invoice",
};

const GROUPS: [title: string, names: string[]][] = [
  ["Invoice integrity", ["invoiceValid"]],
  ["Transaction identity", ["txHashFormat", "transactionExists", "envelopeHashMatches", "envelopeDecodes"]],
  ["Execution on Stellar", ["transactionSucceeded", "paymentOperationSucceeded"]],
  ["Invoice identification", ["memoTypeHash", "memoLength32", "memoMatchesFingerprint"]],
  ["Payer and payee", ["recipientMatches", "senderMatches"]],
  ["Payment details", ["amountMatches", "assetCodeMatches", "assetIssuerMatches"]],
];

export interface Group { title: string; checks: Check[]; failed: Check[] }

/** Groups the checks that ran. A check this page doesn't know still appears, under "Other checks". */
export function groupChecks(checks: Check[]): Group[] {
  const known = new Set(GROUPS.flatMap(([, names]) => names));
  const make = (title: string, own: Check[]): Group => ({ title, checks: own, failed: own.filter((c) => !c.passed) });
  return [
    ...GROUPS.map(([title, names]) => make(title, checks.filter((c) => names.includes(c.name)))),
    make("Other checks", checks.filter((c) => !known.has(c.name))),
  ].filter((g) => g.checks.length > 0);
}

/** Titles of the groups the verifier never reached because it stopped early. */
export const groupsNotRun = (checks: Check[]) =>
  GROUPS.filter(([, names]) => !checks.some((c) => names.includes(c.name))).map(([title]) => title);

const failedNames = (r: VerificationResult) => new Set(r.checks.filter((c) => !c.passed).map((c) => c.name));

/** Horizon says "not successful" and the decoded result code is a failure too. */
const executionFailed = (r: VerificationResult) => {
  const m = /^successful=false, result=(.+)$/.exec(r.checks.find((c) => c.name === "transactionSucceeded")?.actual ?? "");
  return !!m && m[1] !== "undecodable" && !/(^|\/)(txSuccess|txFeeBumpInnerSuccess)$/.test(m[1]!);
};

export function outcomeOf(r: VerificationResult): Outcome {
  // Both must agree: a result with any failed check can never read as verified.
  if (r.status === "PASS" && r.checks.length > 0 && r.checks.every((c) => c.passed)) {
    return { kind: "verified", title: "Payment verified", text: `This transaction is a valid payment of this invoice. All ${r.checks.length} checks passed.` };
  }
  const failed = failedNames(r);
  const detail = (name: string) => r.checks.find((c) => c.name === name)?.detail;
  if (failed.has("invoiceValid")) {
    return { kind: "input", title: "Check the invoice", text: detail("invoiceValid") ?? "The invoice isn't valid." };
  }
  if (failed.has("txHashFormat")) {
    return { kind: "input", title: "Check the transaction hash", text: "A transaction hash has 64 characters, 0 to 9 and a to f." };
  }
  if (failed.has("transactionExists")) {
    return { kind: "inconclusive", title: "Verification inconclusive", text: "This Horizon server has no transaction with that hash. That doesn't prove the invoice is unpaid." };
  }
  if (failed.has("envelopeHashMatches") || failed.has("envelopeDecodes")) {
    return { kind: "inconclusive", title: "Verification inconclusive", text: "The data returned doesn't match the transaction that was asked for, so it can't be relied on." };
  }
  if (failed.has("transactionSucceeded")) {
    return executionFailed(r)
      ? { kind: "failed", title: "Transaction failed", text: "Stellar recorded this transaction, but it did not execute successfully. No payment was made by it." }
      : { kind: "inconclusive", title: "Verification inconclusive", text: "The signals that show whether this transaction succeeded don't agree." };
  }
  return { kind: "mismatch", title: "Payment does not match", text: "The transaction succeeded on Stellar, but it isn't a valid payment of this invoice." };
}

const DIFFERENCES: Record<string, string> = {
  transactionSucceeded: "Execution",
  paymentOperationSucceeded: "Payment operation",
  memoTypeHash: "Memo type",
  memoLength32: "Memo length",
  memoMatchesFingerprint: "Invoice fingerprint",
  recipientMatches: "Payee",
  senderMatches: "Payer",
  amountMatches: "Amount",
  assetCodeMatches: "Asset",
  assetIssuerMatches: "Asset issuer",
};

/** A short name for a failed check, for places where the full sentence would read as if it passed. */
export const shortName = (name: string) => DIFFERENCES[name] ?? LABELS[name] ?? name;

/** The failed comparisons, as short "invoice says, transaction says" rows. */
export function differences(r: VerificationResult): { label: string; expected: string; actual: string }[] {
  return r.checks
    .filter((c) => !c.passed && DIFFERENCES[c.name] && c.expected !== undefined && c.actual !== undefined)
    .map((c) => ({ label: DIFFERENCES[c.name]!, expected: c.expected!.replace(/^(issuer|customer)Address /, ""), actual: c.actual! }));
}
