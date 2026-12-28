// The verifier needs only the SDK's XDR, key and transaction code, not its HTTP client.
export * from "@stellar/stellar-sdk/base";
export class NotFoundError extends Error {}
