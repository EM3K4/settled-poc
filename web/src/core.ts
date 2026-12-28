// Everything here is the repository's own Phase 1 code, unchanged.
export { canonicalize, fingerprint, parseInvoice, type Invoice } from "../../src/invoice.js";
export { verifyPayment, horizonSource, type Check, type TransactionSource, type VerificationResult } from "../../src/verify.js";
export { HORIZON_URL, USDC_CODE, USDC_ISSUER, explorerTxUrl, lastFetched } from "./shims/config.js";
