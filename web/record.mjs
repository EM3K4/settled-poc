// Read-only: saves Horizon's own answers for the transactions listed in the README.
import { writeFileSync } from "node:fs";
const HORIZON = "https://horizon-testnet.stellar.org";
const hashes = [
  "d6657c4c808f888b9097853226869baccfa064828bcebf0c8d6611f92ba9c6a0",
  "43c727294162ff4ac734168c00a1458d39787144bfa5c234bafdcd6a807bebd9",
  "f10b380ab3ec601c942ead7eda424cec33598a94f5178c6ec044e87ba4e74789",
  "9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382",
  "224b347ed7c8a15060dd0708c9501ddef54ea2ba19670e99ed6b5575c17b23c5",
];
const transactions = {};
for (const h of hashes) {
  const res = await fetch(`${HORIZON}/transactions/${h}`);
  if (!res.ok) throw new Error(`${h}: HTTP ${res.status}`);
  const { hash, successful, ledger, created_at, envelope_xdr, result_xdr } = await res.json();
  transactions[h] = { hash, successful, ledger, created_at, envelope_xdr, result_xdr };
}
writeFileSync(new URL("./data/recorded.json", import.meta.url), JSON.stringify({ recordedAt: new Date().toISOString(), source: HORIZON, transactions }, null, 2) + "\n");
console.log(`Recorded ${hashes.length} transactions.`);
