// The page's wording for each result, checked against real results from the unchanged verifier.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { verifyPayment, type RawTransaction, type VerificationResult } from "../../src/verify.js";
import { differences, groupChecks, groupsNotRun, LABELS, outcomeOf, TOTAL_CHECKS } from "../src/outcome.js";

const json = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
const sample = json("../../fixtures/invoice.json");
const transactions = json("../data/recorded.json").transactions as Record<string, RawTransaction>;
const [trustline, , failed, paid, again] = Object.keys(transactions) as string[];
const run = (invoice: unknown, hash: string, change: Partial<RawTransaction> = {}) =>
  verifyPayment(invoice, hash, async (h) => (transactions[h] ? { ...transactions[h]!, ...change } : null));
const swapped = { ...sample, issuerAddress: sample.customerAddress, customerAddress: sample.issuerAddress };

const cases: [name: string, result: () => Promise<VerificationResult>, kind: string, title: string][] = [
  ["real payment", () => run(sample, paid!), "verified", "Payment verified"],
  ["second payment of the same invoice", () => run(sample, again!), "verified", "Payment verified"],
  ["amount changed", () => run({ ...sample, amount: "1.01" }, paid!), "mismatch", "Payment does not match"],
  ["payer and payee swapped", () => run(swapped, paid!), "mismatch", "Payment does not match"],
  ["invoice number changed", () => run({ ...sample, invoiceId: "X" }, paid!), "mismatch", "Payment does not match"],
  ["account setup transaction", () => run(sample, trustline!), "mismatch", "Payment does not match"],
  ["failed transaction", () => run(sample, failed!), "failed", "Transaction failed"],
  ["unknown hash", () => run(sample, "0".repeat(64)), "inconclusive", "Verification inconclusive"],
  ["content of another transaction", () => run(sample, paid!, { envelope_xdr: transactions[again!]!.envelope_xdr }), "inconclusive", "Verification inconclusive"],
  ["unreadable content", () => run(sample, paid!, { envelope_xdr: "AAAA" }), "inconclusive", "Verification inconclusive"],
  ["flag says failed, result says success", () => run(sample, paid!, { successful: false }), "inconclusive", "Verification inconclusive"],
  ["flag says success, result says failed", () => run(sample, failed!, { successful: true }), "inconclusive", "Verification inconclusive"],
  ["unreadable result", () => run(sample, paid!, { result_xdr: "AAAA", successful: false }), "inconclusive", "Verification inconclusive"],
  ["malformed hash", () => run(sample, "abc"), "input", "Check the transaction hash"],
  ["invalid invoice", () => run({ ...sample, amount: 1 }, paid!), "input", "Check the invoice"],
];

for (const [name, result, kind, title] of cases)
  test(`${name}: ${title}`, async () => {
    const r = await result();
    const o = outcomeOf(r);
    assert.equal(o.kind, kind);
    assert.equal(o.title, title);
    assert.equal(o.kind === "verified", r.status === "PASS", "only an engine PASS may read as verified");

    // Every check that ran is shown once, unchanged, in a group and with a label.
    const shown = groupChecks(r.checks).flatMap((g) => g.checks);
    assert.equal(shown.length, r.checks.length);
    assert.deepEqual(new Set(shown), new Set(r.checks));
    for (const c of r.checks) assert.ok(LABELS[c.name], c.name);
    assert.deepEqual(groupChecks(r.checks).flatMap((g) => g.failed).length, r.checks.filter((c) => !c.passed).length);
  });

test("a full run has 14 checks in six groups, and an early stop names what wasn't reached", async () => {
  const full = await run(sample, paid!);
  assert.equal(full.checks.length, TOTAL_CHECKS);
  assert.deepEqual(groupChecks(full.checks).map((g) => g.checks.length), [1, 3, 2, 3, 2, 3]);
  assert.deepEqual(groupsNotRun(full.checks), []);
  assert.equal(groupsNotRun((await run(sample, "0".repeat(64))).checks).length, 4);
});

test("differences repeat the verifier's own values", async () => {
  assert.deepEqual(differences(await run({ ...sample, amount: "1.01" }, paid!)).filter((d) => d.label === "Amount"),
    [{ label: "Amount", expected: "1.0100000", actual: "1.0000000" }]);
  assert.deepEqual(differences(await run(sample, paid!)), []);
});

test("a check this page doesn't know is still shown", () => {
  const groups = groupChecks([{ name: "somethingNew", passed: false }]);
  assert.equal(groups[0]!.title, "Other checks");
  assert.equal(groups[0]!.failed.length, 1);
});

test("one failed check, whichever it is, can never read as verified", async () => {
  const full = await run(sample, paid!);
  for (const status of ["PASS", "FAIL"] as const)
    for (const name of full.checks.map((c) => c.name)) {
      const o = outcomeOf({ ...full, status, checks: full.checks.map((c) => (c.name === name ? { ...c, passed: false } : c)) });
      assert.notEqual(o.kind, "verified", `${name} failed, status ${status}`);
    }
  assert.notEqual(outcomeOf({ ...full, checks: [] }).kind, "verified");
  assert.notEqual(outcomeOf({ ...full, status: "FAIL" }).kind, "verified");
});

test("no wording claims an invoice is unpaid or fully settled", async () => {
  for (const [, result] of cases) {
    const { title, text } = outcomeOf(await result());
    assert.doesNotMatch(`${title} ${text}`.replace("doesn't prove the invoice is unpaid", ""), /unpaid|fully paid|paid once/i);
  }
});
