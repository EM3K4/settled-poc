// The demonstration data the page refers to: the sample invoice and Horizon's saved answers.
import sample from "../../fixtures/invoice.json";
import recorded from "../data/recorded.json";
import type { TransactionSource } from "./core.js";

export { sample };
export type Tx = { hash: string; successful: boolean; ledger: number; created_at: string; envelope_xdr: string; result_xdr: string };
export const recordedAt = recorded.recordedAt;
export const recordedTxs = recorded.transactions as Record<string, Tx>;
/** Answers from the saved copy. A hash that isn't in it gives null, so ask `recordedTxs` first. */
export const recordedSource: TransactionSource = async (hash) => recordedTxs[hash] ?? null;

export const PAID = "9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382";
export const PAID_AGAIN = "224b347ed7c8a15060dd0708c9501ddef54ea2ba19670e99ed6b5575c17b23c5";
export const FAILED = "f10b380ab3ec601c942ead7eda424cec33598a94f5178c6ec044e87ba4e74789";
export const TRUST_ALICE = "d6657c4c808f888b9097853226869baccfa064828bcebf0c8d6611f92ba9c6a0";
export const TRUST_BOB = "43c727294162ff4ac734168c00a1458d39787144bfa5c234bafdcd6a807bebd9";
