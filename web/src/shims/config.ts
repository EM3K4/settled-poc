// Browser stand-in for ../../src/config.ts, which needs Node paths and .env.
// Same network, same asset, no secrets, and only the one read the verifier makes.
import { Networks } from "@stellar/stellar-sdk/base";
import { NotFoundError } from "./sdk.js";

export const NETWORK_PASSPHRASE = Networks.TESTNET;
export const HORIZON_URL = "https://horizon-testnet.stellar.org";
export const USDC_CODE = "USDC";
export const USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";

export const explorerTxUrl = (hash: string) => `https://stellar.expert/explorer/testnet/tx/${hash}`;

export interface HorizonTransaction {
  hash: string;
  successful: boolean;
  envelope_xdr: string;
  result_xdr: string;
  ledger: number;
  created_at: string;
}

/** The last transaction Horizon returned, for showing its ledger and time beside the result. */
export let lastFetched: HorizonTransaction | null = null;

export function horizon() {
  return {
    transactions: () => ({
      transaction: (hash: string) => ({
        async call(): Promise<HorizonTransaction> {
          const res = await fetch(`${HORIZON_URL}/transactions/${hash}`, {
            cache: "no-store",
            signal: AbortSignal.timeout(15_000),
          });
          if (res.status === 404) throw new NotFoundError("Not Found");
          if (!res.ok) throw new Error(`Horizon answered HTTP ${res.status}`);
          return (lastFetched = (await res.json()) as HorizonTransaction);
        },
      }),
    }),
  };
}
