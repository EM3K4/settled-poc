// node:crypto's createHash("sha256"), as used by ../../src/invoice.ts.
import { sha256 } from "@noble/hashes/sha2.js";

export function createHash(algorithm: string) {
  if (algorithm !== "sha256") throw new Error(`Unsupported hash ${algorithm}`);
  const h = sha256.create();
  const api = {
    update: (data: Uint8Array) => (h.update(data), api),
    digest: (_encoding: "hex") => Array.from(h.digest(), (b) => b.toString(16).padStart(2, "0")).join(""),
  };
  return api;
}
