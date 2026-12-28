export function readFileSync(): never {
  throw new Error("Files can't be read in the browser");
}
