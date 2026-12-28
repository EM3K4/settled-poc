// Bundles the page into one HTML file. The repository's src/ is imported as it is;
// only its Node-specific imports are swapped for the small files in src/shims/.
import { build } from "esbuild";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const web = path.dirname(fileURLToPath(import.meta.url));
const repoSrc = path.resolve(web, "../src");
const shim = (name) => path.join(web, "src/shims", `${name}.ts`);
const swaps = {
  "@stellar/stellar-sdk": shim("sdk"),
  "node:crypto": shim("crypto"),
  "node:fs": shim("fs"),
  "./config.js": shim("config"),
};

const plugin = {
  name: "browser-shims",
  setup(b) {
    b.onResolve({ filter: /^(@stellar\/stellar-sdk|node:crypto|node:fs|\.\/config\.js)$/ }, (a) =>
      path.dirname(a.importer) === repoSrc ? { path: swaps[a.path] } : undefined);
  },
};

const common = {
  bundle: true, write: false, format: "esm", platform: "browser", target: "es2022",
  inject: [shim("buffer")], plugins: [plugin], define: { global: "globalThis" }, loader: { ".json": "json" },
};

const read = (p) => readFileSync(path.join(web, p));
mkdirSync(path.join(web, "dist"), { recursive: true });

const core = await build({ ...common, entryPoints: [path.join(web, "src/core.ts")] });
writeFileSync(path.join(web, "dist/core.mjs"), core.outputFiles[0].contents);

// The hosted preview can't reach other sites, so it offers only the recorded copy.
for (const [file, preview] of [["index.html", false], ["preview.html", true]]) {
  const app = await build({ ...common, minify: true, define: { ...common.define, PREVIEW: String(preview) }, entryPoints: [path.join(web, "src/app.ts")] });
  const font = read("node_modules/@fontsource-variable/inter-tight/files/inter-tight-latin-wght-normal.woff2").toString("base64");
  const css = read("src/style.css").toString().replace("FONT_DATA", () => `data:font/woff2;base64,${font}`);
  const js = app.outputFiles[0].text.replaceAll("</script", "<\\/script");
  const csp = preview ? "" : `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; connect-src https://horizon-testnet.stellar.org; base-uri 'none'; form-action 'none'">`;
  const html = read("src/index.html").toString()
    .replace("<!--CSP-->", () => csp)
    .replace("/*CSS*/", () => css)
    .replace("/*JS*/", () => js);
  writeFileSync(path.join(web, "dist", file), html);
  console.log(`dist/${file}  ${(html.length / 1024).toFixed(0)} KB`);
}
