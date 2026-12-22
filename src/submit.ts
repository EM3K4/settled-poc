import { Horizon, NotFoundError, Transaction, TransactionFailedError } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE } from "./config.js";

export interface ConfirmedTransaction {
  hash: string;
  ledger: number;
  successful: boolean;
}

export class SubmissionError extends Error {
  constructor(
    message: string,
    readonly hash: string,
    readonly resultCodes?: { transaction: string; operations: string[] },
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Re-read a transaction from Horizon until it appears in a closed ledger.
 * This is the confirmation step: the submit response alone is never trusted.
 */
export async function waitForLedger(
  server: Horizon.Server,
  hash: string,
  timeoutMs = 60_000,
): Promise<ConfirmedTransaction> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const record = await server.transactions().transaction(hash).call();
      return { hash: record.hash, ledger: record.ledger_attr, successful: record.successful };
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
      if (Date.now() > deadline) throw new SubmissionError(`Transaction ${hash} not found in a ledger after ${timeoutMs / 1000}s`, hash);
      await sleep(2_000);
    }
  }
}

/**
 * Submit a signed transaction, then independently confirm it from Horizon.
 * Resolves only when the transaction is in a ledger AND marked successful.
 * A failed transaction that still made it into a ledger rejects with its hash
 * and Horizon's result codes.
 */
export async function submitAndConfirm(server: Horizon.Server, tx: Transaction): Promise<ConfirmedTransaction> {
  const hash = Buffer.from(tx.hash()).toString("hex");
  if (tx.networkPassphrase !== NETWORK_PASSPHRASE) {
    throw new Error("Refusing to submit: transaction is not built for Stellar Testnet");
  }
  try {
    await server.submitTransaction(tx);
  } catch (err) {
    if (err instanceof TransactionFailedError) {
      const codes = err.getResultCodes();
      throw new SubmissionError(
        `Transaction rejected: ${codes.transaction}${codes.operations.length ? ` [${codes.operations.join(", ")}]` : ""}`,
        hash,
        codes,
      );
    }
    // Timeouts (e.g. HTTP 504) do not mean failure; fall through and check the ledger.
    console.warn(`Submission response was not conclusive (${(err as Error).message}); checking the ledger...`);
  }
  const confirmed = await waitForLedger(server, hash);
  if (!confirmed.successful) {
    throw new SubmissionError(`Transaction ${hash} is in ledger ${confirmed.ledger} but FAILED`, hash);
  }
  return confirmed;
}
