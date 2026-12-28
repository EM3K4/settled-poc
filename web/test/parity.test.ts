// The browser bundle must give exactly the result the command line gives.
// Offline: uses the transactions recorded from Horizon in data/recorded.json.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as cli from "../../src/verify.js";
import * as inv from "../../src/invoice.js";

const json = (p: string) => JSON.parse(readFileSync(new URL(p, import.meta.url), "utf8"));
// @ts-ignore built file
const web = await import("../dist/core.mjs");
const sample = json("../../fixtures/invoice.json");
const legacy = json("../../fixtures/legacy-v1/invoice-unpayable.v1.json");
const { transactions } = json("../data/recorded.json");
const source = async (h: string) => transactions[h] ?? null;
const [aTrust, , failed, paid, duplicate] = Object.keys(transactions) as string[];

const invoices: [string, unknown][] = [
  ["sample", sample],
  ["amount changed", { ...sample, amount: "1.01" }],
  ["roles swapped", { ...sample, issuerAddress: sample.customerAddress, customerAddress: sample.issuerAddress }],
  ["reference changed", { ...sample, invoiceId: "SETTLED-INV-0001-X" }],
  ["non-ASCII name", { ...sample, issuerName: "Ade\u0301 Stúdio 工作室" }],
  ["legacy v1", legacy],
  ["amount as number", { ...sample, amount: 1 }],
  ["extra field", { ...sample, note: "x" }],
];
const hashes = { paid, duplicate, failed, trustline: aTrust, unknown: "0".repeat(64), malformed: "abc" };

for (const [name, invoice] of invoices)
  for (const [label, hash] of Object.entries(hashes))
    test(`${name} / ${label}: browser result equals command-line result`, async () => {
      assert.deepEqual(await web.verifyPayment(invoice, hash, source), await cli.verifyPayment(invoice, hash!, source));
    });

test("canonical text and fingerprint are identical", () => {
  for (const [, i] of invoices.slice(0, 5)) {
    assert.equal(web.canonicalize(i), inv.canonicalize(i));
    assert.equal(web.fingerprint(i), inv.fingerprint(i));
  }
});

test("expected outcomes on the recorded transactions", async () => {
  const run = async (i: unknown, h: string) => (await web.verifyPayment(i, h, source)).status;
  assert.equal(await run(sample, paid!), "PASS");
  assert.equal(await run(sample, duplicate!), "PASS"); // known limit: no duplicate detection
  assert.equal(await run(sample, failed!), "FAIL");
  assert.equal(await run({ ...sample, amount: "1.01" }, paid!), "FAIL");
});
