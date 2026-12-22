import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { StrKey } from "@stellar/stellar-sdk";
import { canonicalAmount, toStroops } from "./amount.js";

/**
 * Settled invoice, schema version 2.
 *
 * Roles:
 * - `issuer*`   issues the invoice and is paid: the payment's destination.
 * - `customer*` is billed and pays: the payment's source account.
 *
 * (v1 used `recipient*` with the opposite reading of `issuer*`; it is rejected.)
 */
export interface Invoice {
  schemaVersion: 2;
  invoiceId: string;
  issuerName: string;
  issuerAddress: string;
  customerName: string;
  customerAddress: string;
  amount: string;
  assetCode: string;
  assetIssuer: string;
  issuedAt: string;
}

/** The fixed property order used for serialization. Changing it is a schema change. */
export const INVOICE_FIELDS = [
  "schemaVersion",
  "invoiceId",
  "issuerName",
  "issuerAddress",
  "customerName",
  "customerAddress",
  "amount",
  "assetCode",
  "assetIssuer",
  "issuedAt",
] as const satisfies readonly (keyof Invoice)[];

const ISO_UTC_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/;
const ASSET_CODE_RE = /^[A-Za-z0-9]{1,12}$/;

function requireText(obj: Record<string, unknown>, key: string): string {
  const value = obj[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`Invoice field "${key}" must be a non-empty string`);
  }
  return value;
}

function requireAccount(obj: Record<string, unknown>, key: string): string {
  const value = requireText(obj, key);
  if (!StrKey.isValidEd25519PublicKey(value)) {
    throw new Error(`Invoice field "${key}" must be a Stellar public key (G...)`);
  }
  return value;
}

/**
 * Strictly validate untrusted input against schema v1 and return the
 * canonical invoice. Unknown fields are rejected: anything not in the
 * fingerprint must not be able to ride along looking authoritative.
 */
export function parseInvoice(input: unknown): Invoice {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    throw new Error("Invoice must be a JSON object");
  }
  const obj = input as Record<string, unknown>;

  const allowed = new Set<string>(INVOICE_FIELDS);
  const unknown = Object.keys(obj).filter((k) => !allowed.has(k));
  if (unknown.length > 0) throw new Error(`Invoice has unknown fields: ${unknown.join(", ")}`);
  const missing = INVOICE_FIELDS.filter((k) => !(k in obj));
  if (missing.length > 0) throw new Error(`Invoice is missing fields: ${missing.join(", ")}`);

  if (obj.schemaVersion !== 2) throw new Error("Unsupported schemaVersion (expected 2)");

  if (typeof obj.amount !== "string") {
    throw new Error('Invoice field "amount" must be a decimal string such as "1.00", not a number');
  }
  if (toStroops(obj.amount) <= 0n) throw new Error("Invoice amount must be greater than zero");

  const assetCode = requireText(obj, "assetCode");
  if (!ASSET_CODE_RE.test(assetCode)) throw new Error("Invoice assetCode must be 1-12 alphanumeric characters");

  const issuedAt = requireText(obj, "issuedAt");
  const issuedAtMs = Date.parse(issuedAt);
  if (!ISO_UTC_RE.test(issuedAt) || Number.isNaN(issuedAtMs)) {
    throw new Error('Invoice issuedAt must be an ISO-8601 UTC timestamp, e.g. "2026-12-21T12:00:00Z"');
  }

  const issuerAddress = requireAccount(obj, "issuerAddress");
  const customerAddress = requireAccount(obj, "customerAddress");
  if (issuerAddress === customerAddress) {
    throw new Error("Invoice issuerAddress (payee) and customerAddress (payer) must be different accounts");
  }

  const nfc = (s: string) => s.normalize("NFC");
  return {
    schemaVersion: 2,
    invoiceId: nfc(requireText(obj, "invoiceId")),
    issuerName: nfc(requireText(obj, "issuerName")),
    issuerAddress,
    customerName: nfc(requireText(obj, "customerName")),
    customerAddress,
    amount: canonicalAmount(obj.amount),
    assetCode,
    assetIssuer: requireAccount(obj, "assetIssuer"),
    issuedAt: new Date(issuedAtMs).toISOString(),
  };
}

/**
 * Deterministic serialization: compact JSON, fields in INVOICE_FIELDS order,
 * values already canonicalized by parseInvoice (amount as 7-decimal string,
 * timestamp as toISOString(), text NFC-normalized).
 */
export function canonicalize(input: unknown): string {
  const invoice = parseInvoice(input);
  const ordered: Record<string, unknown> = {};
  for (const key of INVOICE_FIELDS) ordered[key] = invoice[key];
  return JSON.stringify(ordered);
}

/** SHA-256 over the UTF-8 bytes of the canonical form, as 64 lowercase hex chars. */
export function fingerprint(input: unknown): string {
  return createHash("sha256").update(Buffer.from(canonicalize(input), "utf8")).digest("hex");
}

export function readInvoiceFile(filePath: string): unknown {
  return JSON.parse(readFileSync(filePath, "utf8"));
}
