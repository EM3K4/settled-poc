import { fileURLToPath } from "node:url";
import path from "node:path";
import dotenv from "dotenv";
import { Asset, Horizon, Networks } from "@stellar/stellar-sdk";

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ENV_PATH = path.join(PROJECT_ROOT, ".env");
export const DEFAULT_INVOICE_PATH = path.join(PROJECT_ROOT, "fixtures", "invoice.json");

dotenv.config({ path: ENV_PATH, quiet: true });

export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const HORIZON_URL = process.env.HORIZON_URL ?? "https://horizon-testnet.stellar.org";
export const FRIENDBOT_URL = "https://friendbot.stellar.org";

export const USDC_CODE = "USDC";
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
export const USDC = new Asset(USDC_CODE, USDC_ISSUER);

export function explorerTxUrl(hash: string): string {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}

export function horizon(): Horizon.Server {
  return new Horizon.Server(HORIZON_URL);
}

/** Read a required env var. Never echoes the value (it may be a secret). */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing ${name} in .env. Run \`npm run setup\` first.`);
  }
  return value;
}
