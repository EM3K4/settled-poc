import { describe, expect, it } from "vitest";
import { canonicalize, fingerprint, parseInvoice } from "../src/invoice.js";
import { toStroops } from "../src/amount.js";
import { USDC_ISSUER } from "../src/config.js";
import { alice, bob, mallory, sampleInvoice } from "./helpers.js";

describe("fingerprint", () => {
  it("is a 64-char lowercase hex SHA-256", () => {
    expect(fingerprint(sampleInvoice)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is identical for identical invoices", () => {
    expect(fingerprint({ ...sampleInvoice })).toBe(fingerprint(structuredClone(sampleInvoice)));
  });

  it("ignores JSON property order in the input", () => {
    const reversed = Object.fromEntries(Object.entries(sampleInvoice).reverse());
    expect(fingerprint(reversed)).toBe(fingerprint(sampleInvoice));
  });

  it("treats equal decimal amounts as the same invoice", () => {
    expect(fingerprint({ ...sampleInvoice, amount: "1.0000000" })).toBe(fingerprint(sampleInvoice));
    expect(fingerprint({ ...sampleInvoice, amount: "1" })).toBe(fingerprint(sampleInvoice));
  });

  it("changes when the amount changes", () => {
    expect(fingerprint({ ...sampleInvoice, amount: "1.01" })).not.toBe(fingerprint(sampleInvoice));
    expect(fingerprint({ ...sampleInvoice, amount: "1.0000001" })).not.toBe(fingerprint(sampleInvoice));
  });

  it("changes when the payee (issuer) changes", () => {
    expect(fingerprint({ ...sampleInvoice, issuerAddress: mallory })).not.toBe(fingerprint(sampleInvoice));
    expect(fingerprint({ ...sampleInvoice, issuerName: "Mallory" })).not.toBe(fingerprint(sampleInvoice));
  });

  it("changes when the payer (customer) changes", () => {
    expect(fingerprint({ ...sampleInvoice, customerAddress: mallory })).not.toBe(fingerprint(sampleInvoice));
    expect(fingerprint({ ...sampleInvoice, customerName: "Mallory" })).not.toBe(fingerprint(sampleInvoice));
  });

  it("changes when issuer and customer roles are swapped", () => {
    const swapped = {
      ...sampleInvoice,
      issuerName: sampleInvoice.customerName,
      issuerAddress: sampleInvoice.customerAddress,
      customerName: sampleInvoice.issuerName,
      customerAddress: sampleInvoice.issuerAddress,
    };
    expect(fingerprint(swapped)).not.toBe(fingerprint(sampleInvoice));
  });

  it("changes when the invoice reference changes", () => {
    expect(fingerprint({ ...sampleInvoice, invoiceId: "SETTLED-INV-0002" })).not.toBe(fingerprint(sampleInvoice));
  });

  it("changes when any other field changes", () => {
    const base = fingerprint(sampleInvoice);
    expect(fingerprint({ ...sampleInvoice, issuedAt: "2026-12-21T12:00:01Z" })).not.toBe(base);
    expect(fingerprint({ ...sampleInvoice, assetCode: "USDT" })).not.toBe(base);
  });

  it("uses a fixed, documented canonical form", () => {
    expect(canonicalize(sampleInvoice)).toBe(
      `{"schemaVersion":2,"invoiceId":"SETTLED-INV-0001","issuerName":"Bob Testnet Studio","issuerAddress":"${bob}",` +
        `"customerName":"Alice Testnet Ltd","customerAddress":"${alice}","amount":"1.0000000","assetCode":"USDC",` +
        `"assetIssuer":"${USDC_ISSUER}","issuedAt":"2026-12-21T12:00:00.000Z"}`,
    );
  });
});

describe("parseInvoice", () => {
  it("rejects floating-point amounts", () => {
    expect(() => parseInvoice({ ...sampleInvoice, amount: 1.0 })).toThrow(/decimal string/);
  });
  it("rejects more than 7 decimals, negatives and zero", () => {
    expect(() => parseInvoice({ ...sampleInvoice, amount: "1.00000001" })).toThrow();
    expect(() => parseInvoice({ ...sampleInvoice, amount: "-1" })).toThrow();
    expect(() => parseInvoice({ ...sampleInvoice, amount: "0.00" })).toThrow();
  });
  it("rejects unknown and missing fields", () => {
    expect(() => parseInvoice({ ...sampleInvoice, note: "x" })).toThrow(/unknown/);
    const { invoiceId: _drop, ...rest } = sampleInvoice;
    expect(() => parseInvoice(rest)).toThrow(/missing/);
  });
  it("rejects invalid addresses and timestamps", () => {
    expect(() => parseInvoice({ ...sampleInvoice, issuerAddress: "GABC" })).toThrow();
    expect(() => parseInvoice({ ...sampleInvoice, customerAddress: "GABC" })).toThrow();
    expect(() => parseInvoice({ ...sampleInvoice, issuedAt: "21/12/2026" })).toThrow();
  });
  it("rejects an invoice where payee and payer are the same account", () => {
    expect(() => parseInvoice({ ...sampleInvoice, customerAddress: bob })).toThrow(/must be different/);
  });
  it("rejects schema v1 invoices (old recipient* fields, opposite issuer meaning)", () => {
    const { customerName, customerAddress, ...rest } = sampleInvoice;
    const v1 = { ...rest, schemaVersion: 1, issuerName: customerName, issuerAddress: customerAddress, recipientName: "Bob", recipientAddress: bob };
    expect(() => parseInvoice(v1)).toThrow();
    expect(() => parseInvoice({ ...sampleInvoice, schemaVersion: 1 })).toThrow(/schemaVersion/);
  });
});

describe("toStroops", () => {
  it("converts exactly without floating point", () => {
    expect(toStroops("0.1") + toStroops("0.2")).toBe(toStroops("0.3"));
    expect(toStroops("922337203685.4775807")).toBe(9_223_372_036_854_775_807n);
    expect(() => toStroops("922337203685.4775808")).toThrow(/int64/);
  });
});
