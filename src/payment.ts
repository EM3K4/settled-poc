import { Asset, BASE_FEE, Keypair, Memo, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import { NETWORK_PASSPHRASE, explorerTxUrl, horizon, requireEnv } from "./config.js";
import { fingerprint, parseInvoice, readInvoiceFile } from "./invoice.js";
import { toStroops } from "./amount.js";
import { usdcBalance } from "./accounts.js";
import { submitAndConfirm, type ConfirmedTransaction } from "./submit.js";

export interface PaymentOptions {
  /** Skip the pre-flight balance check. Only used to produce a deliberately failing transaction. */
  allowUnderfunded?: boolean;
}

/**
 * Pay an invoice from Alice with a classic USDC payment whose MemoHash is the
 * invoice fingerprint. Resolves only after Horizon shows the transaction in a
 * ledger as successful.
 */
export async function payInvoice(invoicePath: string, opts: PaymentOptions = {}): Promise<ConfirmedTransaction & { fingerprint: string }> {
  const alice = Keypair.fromSecret(requireEnv("ALICE_SECRET"));
  const bobPublic = requireEnv("BOB_PUBLIC");
  const invoice = parseInvoice(readInvoiceFile(invoicePath));
  const fp = fingerprint(invoice);

  // Bob issued the invoice and is paid; Alice is the customer and pays (and signs).
  if (invoice.issuerAddress !== bobPublic) {
    throw new Error(`Invoice issuer (payee) ${invoice.issuerAddress} is not BOB_PUBLIC from .env`);
  }
  if (invoice.customerAddress !== alice.publicKey()) {
    throw new Error(`Invoice customer (payer) ${invoice.customerAddress} is not Alice's account`);
  }

  const asset = new Asset(invoice.assetCode, invoice.assetIssuer);
  const server = horizon();

  if (!opts.allowUnderfunded) {
    const balance = await usdcBalance(server, alice.publicKey());
    if (balance === null) throw new Error("Alice has no USDC trustline. Run `npm run trustlines`.");
    if (balance < toStroops(invoice.amount)) {
      throw new Error(
        `Alice holds insufficient ${invoice.assetCode} for ${invoice.amount}. ` +
          `Fund ${alice.publicKey()} at https://faucet.circle.com/ (Stellar Testnet), then retry.`,
      );
    }
  }

  const source = await server.loadAccount(alice.publicKey()); // current sequence number
  const fee = String(Math.max(Number(BASE_FEE), await server.fetchBaseFee()));
  const tx = new TransactionBuilder(source, { fee, networkPassphrase: NETWORK_PASSPHRASE })
    .addOperation(Operation.payment({ destination: invoice.issuerAddress, asset, amount: invoice.amount }))
    .addMemo(Memo.hash(fp))
    .setTimeout(60)
    .build();
  tx.sign(alice);

  console.log(`Invoice ${invoice.invoiceId}  fingerprint ${fp}`);
  console.log(`Submitting ${invoice.amount} ${invoice.assetCode} from Alice to Bob...`);
  const confirmed = await submitAndConfirm(server, tx);
  console.log(`Confirmed in ledger ${confirmed.ledger}`);
  console.log(`Transaction hash: ${confirmed.hash}`);
  console.log(`Explorer: ${explorerTxUrl(confirmed.hash)}`);
  return { ...confirmed, fingerprint: fp };
}
