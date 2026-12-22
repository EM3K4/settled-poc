import { existsSync, readFileSync, writeFileSync } from "node:fs";
import dotenv from "dotenv";
import { BASE_FEE, Horizon, Keypair, NotFoundError, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { ENV_PATH, NETWORK_PASSPHRASE, USDC, USDC_CODE, USDC_ISSUER, explorerTxUrl, horizon, requireEnv } from "./config.js";
import { toStroops } from "./amount.js";
import { submitAndConfirm } from "./submit.js";

const ROLES = ["ALICE", "BOB"] as const;
type Role = (typeof ROLES)[number];

async function accountExists(server: Horizon.Server, publicKey: string): Promise<boolean> {
  try {
    await server.loadAccount(publicKey);
    return true;
  } catch (err) {
    if (err instanceof NotFoundError) return false;
    throw err;
  }
}

/** Merge keys into .env without dropping other lines' values. File is owner-only where the OS supports it. */
function writeEnv(updates: Record<string, string>): void {
  const current = existsSync(ENV_PATH) ? dotenv.parse(readFileSync(ENV_PATH, "utf8")) : {};
  const merged = { ...current, ...updates };
  const body = Object.entries(merged).map(([k, v]) => `${k}=${v}`).join("\n") + "\n";
  writeFileSync(ENV_PATH, body, { encoding: "utf8", mode: 0o600 });
  Object.assign(process.env, updates);
}

/** Generate Alice and Bob (once), store them in .env, fund both with Friendbot. Prints public keys only. */
export async function setupAccounts(): Promise<void> {
  const server = horizon();
  const generated: Record<string, string> = {};
  for (const role of ROLES) {
    if (process.env[`${role}_SECRET`] && process.env[`${role}_PUBLIC`]) continue;
    const kp = Keypair.random();
    generated[`${role}_PUBLIC`] = kp.publicKey();
    generated[`${role}_SECRET`] = kp.secret();
  }
  if (Object.keys(generated).length > 0) {
    writeEnv(generated);
    console.log(`Generated new keypairs and saved them to .env (secrets not shown).`);
  } else {
    console.log("Reusing existing keypairs from .env.");
  }

  for (const role of ROLES) {
    const publicKey = requireEnv(`${role}_PUBLIC`);
    if (Keypair.fromSecret(requireEnv(`${role}_SECRET`)).publicKey() !== publicKey) {
      throw new Error(`${role}_SECRET does not match ${role}_PUBLIC in .env`);
    }
    if (await accountExists(server, publicKey)) {
      console.log(`${label(role)} ${publicKey} already exists on Testnet.`);
      continue;
    }
    console.log(`Funding ${label(role)} ${publicKey} via Friendbot...`);
    await server.friendbot(publicKey).call();
    if (!(await accountExists(server, publicKey))) throw new Error(`Friendbot did not create ${publicKey}`);
    console.log(`  funded.`);
  }
}

function label(role: Role): string {
  return role === "ALICE" ? "Alice (customer, payer)" : "Bob (issuer, payee)";
}

function hasUsdcTrustline(account: Horizon.AccountResponse): boolean {
  return account.balances.some(
    (b) => (b.asset_type === "credit_alphanum4" || b.asset_type === "credit_alphanum12") &&
      b.asset_code === USDC_CODE && b.asset_issuer === USDC_ISSUER,
  );
}

/** Add a classic ChangeTrust USDC trustline to Alice and Bob where missing. */
export async function createTrustlines(): Promise<void> {
  const server = horizon();
  for (const role of ROLES) {
    const keypair = Keypair.fromSecret(requireEnv(`${role}_SECRET`));
    const account = await server.loadAccount(keypair.publicKey());
    if (hasUsdcTrustline(account)) {
      console.log(`${label(role)} already trusts USDC.`);
      continue;
    }
    const fee = String(Math.max(Number(BASE_FEE), await server.fetchBaseFee()));
    const tx = new TransactionBuilder(account, { fee, networkPassphrase: NETWORK_PASSPHRASE })
      .addOperation(Operation.changeTrust({ asset: USDC }))
      .setTimeout(60)
      .build();
    tx.sign(keypair);
    const confirmed = await submitAndConfirm(server, tx);
    console.log(`${label(role)} USDC trustline confirmed in ledger ${confirmed.ledger}: ${explorerTxUrl(confirmed.hash)}`);
  }
}

export async function usdcBalance(server: Horizon.Server, publicKey: string): Promise<bigint | null> {
  const account = await server.loadAccount(publicKey);
  const line = account.balances.find(
    (b) => (b.asset_type === "credit_alphanum4" || b.asset_type === "credit_alphanum12") &&
      b.asset_code === USDC_CODE && b.asset_issuer === USDC_ISSUER,
  );
  return line ? toStroops(line.balance) : null;
}

export async function printBalances(): Promise<void> {
  const server = horizon();
  for (const role of ROLES) {
    const publicKey = requireEnv(`${role}_PUBLIC`);
    const account = await server.loadAccount(publicKey);
    const xlm = account.balances.find((b) => b.asset_type === "native")?.balance ?? "0";
    const usdc = account.balances.find(
      (b) => b.asset_type !== "native" && b.asset_type !== "liquidity_pool_shares" &&
        b.asset_code === USDC_CODE && b.asset_issuer === USDC_ISSUER,
    );
    console.log(`${label(role).padEnd(23)} ${publicKey}  XLM ${xlm}  USDC ${usdc ? usdc.balance : "(no trustline)"}`);
  }
}
