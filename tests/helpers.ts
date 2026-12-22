import { Keypair } from "@stellar/stellar-sdk";
import { USDC_ISSUER } from "../src/config.js";

/** Deterministic test keypairs (fixed seeds, never used on any network). */
export const aliceKp = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 1));
export const bobKp = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2));
export const alice = aliceKp.publicKey();
export const bob = bobKp.publicKey();
/** A third party, for "paid the wrong account" cases. */
export const malloryKp = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 3));
export const mallory = malloryKp.publicKey();

/** Bob (freelancer) issues the invoice and is paid; Alice (customer) pays it. */
export const sampleInvoice = {
  schemaVersion: 2,
  invoiceId: "SETTLED-INV-0001",
  issuerName: "Bob Testnet Studio",
  issuerAddress: bob,
  customerName: "Alice Testnet Ltd",
  customerAddress: alice,
  amount: "1.00",
  assetCode: "USDC",
  assetIssuer: USDC_ISSUER,
  issuedAt: "2026-12-21T12:00:00Z",
} as const;
