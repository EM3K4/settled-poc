import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Keypair } from "@stellar/stellar-sdk";
import { DEFAULT_INVOICE_PATH, PROJECT_ROOT, USDC_CODE, USDC_ISSUER, explorerTxUrl, requireEnv } from "./config.js";
import { createTrustlines, printBalances, setupAccounts } from "./accounts.js";
import { canonicalize, fingerprint, readInvoiceFile, type Invoice } from "./invoice.js";
import { payInvoice } from "./payment.js";
import { SubmissionError } from "./submit.js";
import { formatResult, verifyPayment } from "./verify.js";

function flag(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

function positional(args: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i]!.startsWith("--")) { if (args[i] !== "--json" && args[i] !== "--force") i++; continue; }
    out.push(args[i]!);
  }
  return out;
}

function buildInvoice(invoiceId: string, amount: string): Invoice {
  return {
    schemaVersion: 2,
    invoiceId,
    issuerName: "Bob Testnet Studio", // freelancer: issues the invoice, receives the USDC
    issuerAddress: requireEnv("BOB_PUBLIC"),
    customerName: "Alice Testnet Ltd", // customer: pays the invoice
    customerAddress: requireEnv("ALICE_PUBLIC"),
    amount,
    assetCode: USDC_CODE,
    assetIssuer: USDC_ISSUER,
    issuedAt: new Date(Math.floor(Date.now() / 1000) * 1000).toISOString(),
  };
}

function writeInvoice(file: string, invoice: Invoice): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(invoice, null, 2) + "\n", "utf8");
}

const rel = (p: string) => path.relative(PROJECT_ROOT, p) || p;

async function main(): Promise<number> {
  const [command, ...args] = process.argv.slice(2);
  const pos = positional(args);

  switch (command) {
    case "setup":
      await setupAccounts();
      return 0;

    case "trustlines":
      await createTrustlines();
      return 0;

    case "balances":
      await printBalances();
      return 0;

    case "invoice": {
      const file = path.resolve(pos[0] ?? DEFAULT_INVOICE_PATH);
      if (existsSync(file) && !args.includes("--force")) {
        console.error(`${rel(file)} already exists; pass --force to overwrite (this changes its fingerprint).`);
        return 1;
      }
      const invoice = buildInvoice(flag(args, "--id") ?? "SETTLED-INV-0001", flag(args, "--amount") ?? "1.00");
      writeInvoice(file, invoice);
      console.log(`Wrote ${rel(file)}`);
      console.log(`Canonical: ${canonicalize(invoice)}`);
      console.log(`Fingerprint (SHA-256): ${fingerprint(invoice)}`);
      return 0;
    }

    case "fingerprint": {
      const file = path.resolve(pos[0] ?? DEFAULT_INVOICE_PATH);
      const invoice = readInvoiceFile(file);
      console.log(`Canonical: ${canonicalize(invoice)}`);
      console.log(`Fingerprint (SHA-256): ${fingerprint(invoice)}`);
      return 0;
    }

    case "pay":
      await payInvoice(path.resolve(pos[0] ?? DEFAULT_INVOICE_PATH));
      return 0;

    case "verify": {
      const [fileArg, hashArg] = pos.length >= 2 ? pos : [DEFAULT_INVOICE_PATH, pos[0]];
      if (!hashArg) {
        console.error("Usage: npm run verify -- [invoice.json] <transactionHash> [--json]");
        return 2;
      }
      const result = await verifyPayment(readInvoiceFile(path.resolve(fileArg!)), hashArg);
      console.log(args.includes("--json") ? JSON.stringify(result, null, 2) : formatResult(result));
      return result.status === "PASS" ? 0 : 1;
    }

    case "tamper": {
      const hash = pos[0];
      if (!hash) {
        console.error("Usage: npm run demo:tamper -- <transactionHash> [invoice.json]");
        return 2;
      }
      const original = readInvoiceFile(path.resolve(pos[1] ?? DEFAULT_INVOICE_PATH)) as Invoice;
      const variants: [string, unknown][] = [
        ["original invoice", original],
        ["amount 1.00 -> 1.01", { ...original, amount: "1.01" }],
        ["payee (issuer) -> other account", { ...original, issuerAddress: Keypair.random().publicKey() }],
        ["payer (customer) -> other acct", { ...original, customerAddress: Keypair.random().publicKey() }],
        ["roles swapped", { ...original, issuerName: original.customerName, issuerAddress: original.customerAddress, customerName: original.issuerName, customerAddress: original.issuerAddress }],
        ["invoiceId changed", { ...original, invoiceId: `${original.invoiceId}-X` }],
        ["issuerName changed", { ...original, issuerName: `${original.issuerName} Inc` }],
      ];
      let ok = true;
      for (const [label, invoice] of variants) {
        const r = await verifyPayment(invoice, hash);
        const failed = r.checks.filter((c) => !c.passed).map((c) => c.name);
        console.log(`${r.status}  ${label.padEnd(30)} fingerprint ${r.invoiceFingerprint}${failed.length ? `  failed: ${failed.join(", ")}` : ""}`);
        const expected = label === "original invoice" ? "PASS" : "FAIL";
        if (r.status !== expected) ok = false;
      }
      console.log(ok ? "Tamper demo: original verifies, every altered invoice is rejected." : "Tamper demo: UNEXPECTED result above.");
      return ok ? 0 : 1;
    }

    case "failed-payment": {
      // Submit a payment Alice cannot afford so a genuinely failed transaction lands in a ledger,
      // then show that verification rejects it even though memo, payee, payer and asset all match.
      const file = path.join(PROJECT_ROOT, "fixtures", "invoice-unpayable.json");
      writeInvoice(file, buildInvoice("SETTLED-INV-UNPAYABLE", "1000000.00"));
      console.log(`Wrote ${rel(file)}; submitting an underfunded payment on purpose...`);
      let hash: string;
      try {
        const r = await payInvoice(file, { allowUnderfunded: true });
        console.error(`Unexpectedly succeeded: ${r.hash}`);
        return 1;
      } catch (err) {
        if (!(err instanceof SubmissionError)) throw err;
        console.log(`Network rejected it as expected: ${err.message}`);
        hash = err.hash;
      }
      console.log(`Failed transaction hash: ${hash}\nExplorer: ${explorerTxUrl(hash)}`);
      const result = await verifyPayment(readInvoiceFile(file), hash);
      console.log(formatResult(result));
      return result.status === "FAIL" ? 0 : 1;
    }

    default:
      console.log("Commands: setup | trustlines | balances | invoice | fingerprint | pay | verify | tamper | failed-payment");
      return command ? 2 : 0;
  }
}

main().then(
  // Set exitCode rather than calling process.exit(): exiting while HTTP keep-alive
  // sockets are closing trips a libuv assertion on Windows.
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  },
);
