import sample from "../../fixtures/invoice.json";
import recorded from "../data/recorded.json";
import {
  canonicalize, explorerTxUrl, fingerprint, horizonSource, lastFetched, parseInvoice, verifyPayment,
  USDC_CODE, USDC_ISSUER, type Check, type Invoice, type VerificationResult,
} from "./core.js";

declare const PREVIEW: boolean;

type Tx = { hash: string; successful: boolean; ledger: number; created_at: string; envelope_xdr: string; result_xdr: string };
type Source = "live" | "recorded";
const recordedTxs = recorded.transactions as Record<string, Tx>;

const PAID = "9fac55c2aab41a804a005f6ced6194a9443a8f77f46691fce0d22fe6bc903382";
const DUPLICATE = "224b347ed7c8a15060dd0708c9501ddef54ea2ba19670e99ed6b5575c17b23c5";
const FAILED = "f10b380ab3ec601c942ead7eda424cec33598a94f5178c6ec044e87ba4e74789";
const TRUST_A = "d6657c4c808f888b9097853226869baccfa064828bcebf0c8d6611f92ba9c6a0";
const TRUST_B = "43c727294162ff4ac734168c00a1458d39787144bfa5c234bafdcd6a807bebd9";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const val = (id: string) => $<HTMLInputElement>(id).value;
const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC";
const store = {
  get(k: string) { try { return JSON.parse(localStorage.getItem(`settled-demo-${k}`) ?? "null"); } catch { return null; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`settled-demo-${k}`, JSON.stringify(v)); } catch { /* optional */ } },
};
let toastTimer = 0;
function toast(text: string) {
  $("toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ($("toast").textContent = ""), 2500);
}
async function copy(text: string, what: string) {
  try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { toast("Copying isn't allowed here. Select the text instead."); }
}

/* ---------- verify ---------- */

const LABELS: Record<string, string> = {
  invoiceValid: "The invoice is complete and valid",
  txHashFormat: "The transaction hash is well formed",
  transactionExists: "Horizon has this transaction",
  envelopeHashMatches: "Its content matches its hash",
  envelopeDecodes: "Its content can be decoded",
  transactionSucceeded: "The transaction succeeded",
  memoTypeHash: "It carries a hash memo",
  memoLength32: "The memo is 32 bytes long",
  memoMatchesFingerprint: "The memo is this invoice's fingerprint",
  paymentOperationSucceeded: "It holds exactly one successful payment",
  recipientMatches: "The money went to the invoice's issuer",
  senderMatches: "The money came from the customer",
  amountMatches: "The amount is exact",
  assetCodeMatches: "The asset is USDC",
  assetIssuerMatches: "The USDC comes from the right issuer",
};

const examples: { label: string; hash: string; invoice: unknown; liveOnly?: boolean }[] = [
  { label: "Real payment", hash: PAID, invoice: sample },
  { label: "Amount changed to 1.01", hash: PAID, invoice: { ...sample, amount: "1.01" } },
  { label: "Payer and payee swapped", hash: PAID, invoice: { ...sample, issuerName: sample.customerName, issuerAddress: sample.customerAddress, customerName: sample.issuerName, customerAddress: sample.issuerAddress } },
  { label: "Failed transaction", hash: FAILED, invoice: sample },
  { label: "Unknown hash", hash: "0".repeat(64), invoice: sample, liveOnly: true },
];

class NoCopy extends Error {}
let mine: Invoice | null = null;
let run = 0;

const sourceNow = (): Source => ($<HTMLInputElement>("src-live").checked ? "live" : "recorded");
const pretty = (i: unknown) => JSON.stringify(i, null, 2);

function selectedInvoice(): unknown {
  if (val("pick") === "sample") return sample;
  if (val("pick") === "mine") return mine;
  try { return JSON.parse(val("ijson")); } catch { throw new Error("That invoice isn't valid JSON."); }
}

function setInvoice(invoice: unknown) {
  $<HTMLSelectElement>("pick").value = invoice === sample ? "sample" : invoice === mine ? "mine" : "json";
  if (val("pick") === "json") $<HTMLTextAreaElement>("ijson").value = pretty(invoice);
  $("jsonbox").hidden = val("pick") !== "json";
}

/** "25.5000000" reads as 25.50; digits beyond two decimals are kept when they matter. */
const shortAmount = (a: unknown) => String(a ?? "0").replace(/^(\d+\.\d{2}\d*?)0+$/, "$1");
/** On a phone the result sits above the form, so bring it back into view. */
const showResult = () => { if (matchMedia("(max-width:760px)").matches) $("result").scrollIntoView(); };

function sheet(invoice: Partial<Invoice> | null, verdict: string, extra = "") {
  const i = invoice ?? {};
  const party = (name: unknown, addr: unknown) => `${esc(name ?? "Not given")}<div class="addr">${esc(addr ?? "")}</div>`;
  return `<article class="sheet"><div class="top"><b>${esc(i.invoiceId ?? "Invoice")}</b><span>${i.issuedAt && !Number.isNaN(Date.parse(i.issuedAt)) ? esc(when(i.issuedAt)) : ""}</span></div>
  <div class="amt">${esc(shortAmount(i.amount))}<small>${esc(i.assetCode ?? "")}</small></div>${verdict}
  <dl><dt>From</dt><dd>${party(i.issuerName, i.issuerAddress)}</dd><dt>To</dt><dd>${party(i.customerName, i.customerAddress)}</dd>${extra}</dl></article>`;
}
const verdict = (cls: string, title: string, text: string) => `<div class="verdict ${cls}"><b>${esc(title)}</b><span>${esc(text)}</span></div>`;

function failureText(r: VerificationResult): string {
  const failed = r.checks.filter((c) => !c.passed);
  if (failed[0]?.name === "transactionExists") return "This Horizon server has no transaction with that hash. That doesn't prove the invoice is unpaid.";
  if (failed[0]?.name === "invoiceValid") return failed[0].detail ?? "The invoice isn't valid.";
  if (failed[0]?.name === "txHashFormat") return "A transaction hash has 64 characters, 0 to 9 and a to f.";
  return `${failed.length} of ${r.checks.length} checks failed. This transaction isn't a valid payment of this invoice.`;
}

function renderChecks(checks: Check[]) {
  const sorted = [...checks].sort((a, b) => Number(a.passed) - Number(b.passed));
  $("checks").innerHTML = checks.length ? `<h2>${checks.filter((c) => c.passed).length} of ${checks.length} checks passed</h2><div class="group">${sorted.map((c) => {
    const rows = ([["Expected", c.expected], ["Found", c.actual], ["Note", c.detail]] as const).filter(([, v]) => v !== undefined && v !== "");
    return `<details class="chk ${c.passed ? "ok" : "bad"}"${c.passed ? "" : " open"}><summary><span class="tag">${c.passed ? "Pass" : "Fail"}</span>${esc(LABELS[c.name] ?? c.name)}</summary><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("")}<dt>Check</dt><dd>${esc(c.name)}</dd></dl></details>`;
  }).join("")}</div>` : "";
}

async function check() {
  const id = ++run;
  const live = sourceNow() === "live";
  const hash = val("hash").trim().toLowerCase();
  document.querySelectorAll<HTMLButtonElement>("#tries button").forEach((b) => b.setAttribute("aria-pressed", "false"));
  let invoice: unknown = null;
  let shown: Partial<Invoice> | null = null;
  let tx: Tx | null = null;
  const from = live ? "Stellar Testnet, live" : `Copy recorded ${when(recorded.recordedAt)}`;
  const go = $<HTMLButtonElement>("go");
  try {
    invoice = selectedInvoice();
    if (invoice && typeof invoice === "object" && !Array.isArray(invoice)) shown = invoice as Partial<Invoice>;
    go.disabled = true;
    go.textContent = "Checking";
    if (live) $("result").innerHTML = sheet(shown, verdict("wait", "Checking", "Reading the transaction from Stellar Testnet."));
    if (live) $("checks").innerHTML = "";
    const r = await verifyPayment(invoice, hash, live ? horizonSource : async (h) => {
      const copyOf = recordedTxs[h];
      if (!copyOf) throw new NoCopy("There's no recorded copy of that transaction, so nothing was checked.");
      return (tx = copyOf);
    });
    if (id !== run) return;
    if (live && lastFetched?.hash === hash) tx = lastFetched;
    const pass = r.status === "PASS";
    $("result").innerHTML = sheet(shown,
      pass ? verdict("ok", "Payment verified", `All ${r.checks.length} checks passed for this one transaction.`) : verdict("bad", "Not verified", failureText(r)),
      `${tx ? `<dt>Ledger</dt><dd>${esc(tx.ledger)}, closed ${esc(when(tx.created_at))}</dd><dt>Transaction</dt><dd><a href="${esc(explorerTxUrl(tx.hash))}" target="_blank" rel="noopener">${esc(tx.hash)}</a></dd>` : ""}
       ${r.invoiceFingerprint ? `<dt>Fingerprint</dt><dd>${esc(r.invoiceFingerprint)}</dd>` : ""}<dt>Read from</dt><dd>${esc(from)}</dd>`);
    renderChecks(r.checks);
  } catch (err) {
    if (id !== run) return;
    // A failed read is never shown as "not verified" or "unpaid".
    const text = err instanceof NoCopy || !live || shown === null
      ? (err as Error).message
      : "Stellar Testnet couldn't be read, so this says nothing about the payment. Try again, or use the recorded copy.";
    $("result").innerHTML = sheet(shown, verdict("wait", "Couldn't check", text), `<dt>Read from</dt><dd>${esc(from)}</dd>`);
    renderChecks([]);
  } finally {
    if (id === run) { go.disabled = false; go.textContent = "Check payment"; }
  }
}

function tryExample(n: number) {
  const e = examples[n]!;
  setInvoice(e.invoice);
  $<HTMLTextAreaElement>("hash").value = e.hash;
  void check();
  document.querySelectorAll("#tries button").forEach((b) => b.setAttribute("aria-pressed", String((b as HTMLElement).dataset.n === String(n))));
}

function sourceNote() {
  $("srcnote").textContent = PREVIEW
    ? "This hosted preview can't reach other sites, so it checks a recorded copy with the same code. The version you run yourself reads Testnet live."
    : sourceNow() === "live"
      ? "Only the transaction hash is sent, to horizon-testnet.stellar.org."
      : `Horizon's own answers for five transactions, saved ${when(recorded.recordedAt)}. Not a live check.`;
}

/* ---------- create ---------- */

const FIELDS = ["f-id", "f-amount", "f-iname", "f-iaddr", "f-cname", "f-caddr"];
const defaults: Record<string, string> = {
  "f-id": "SETTLED-INV-0002", "f-amount": "1.00",
  "f-iname": sample.issuerName, "f-iaddr": sample.issuerAddress, "f-cname": sample.customerName, "f-caddr": sample.customerAddress,
};

function renderMade() {
  const opt = $<HTMLSelectElement>("pick").options[1]!;
  opt.disabled = !mine;
  opt.textContent = mine ? `${mine.invoiceId}, created here` : "The invoice you created (none yet)";
  if (!mine) {
    $("made").innerHTML = `<article class="sheet"><h2>Your invoice appears here</h2><p class="note">Settled turns the invoice into a fingerprint. A payment that carries this fingerprint can be tied to this invoice, and to no altered version of it.</p></article>`;
    return;
  }
  const fp = fingerprint(mine);
  $("made").innerHTML = sheet(mine, "", `<dt>Fingerprint</dt><dd>${fp}</dd>`) +
    `<div class="row"><button id="b-json">Copy invoice JSON</button>${PREVIEW ? "" : `<button id="b-save">Save invoice file</button>`}<button id="b-verify">Check a payment for it</button></div>
    <h3>To pay it on Testnet</h3><p class="note">Payment happens in the command line tool, with the two accounts set up there. Save the JSON as invoice.json in the settled-poc folder, then run this once. Each run sends a new payment.</p><pre>npm run pay -- invoice.json</pre>
    <details class="tx"><summary>Exact text that is fingerprinted</summary><pre>${esc(canonicalize(mine))}</pre></details>`;
  $("b-json").onclick = () => copy(pretty(mine), "Invoice JSON");
  if (!PREVIEW) $("b-save").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([pretty(mine) + "\n"], { type: "application/json" }));
    a.download = "invoice.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $("b-verify").onclick = () => {
    run++;
    setInvoice(mine);
    $<HTMLTextAreaElement>("hash").value = "";
    $("result").innerHTML = sheet(mine, verdict("wait", "Not checked yet", "Paste the hash of the payment, then check it."));
    renderChecks([]);
    document.querySelectorAll("#tries button").forEach((b) => b.setAttribute("aria-pressed", "false"));
    location.hash = "verify";
    $("hash").focus();
  };
}

/* ---------- evidence ---------- */

const evidence: [string, string, string][] = [
  [PAID, "Payment of SETTLED-INV-0001", "1.00 USDC. Its memo is the invoice's fingerprint, and it passes every check."],
  [DUPLICATE, "The same invoice, paid again", "A real second payment, about five seconds later. It passes every check too, because this version looks at one transaction at a time."],
  [FAILED, "A payment that failed", "Sent on purpose with too little USDC. Stellar recorded it as failed, and Settled doesn't accept it."],
  [TRUST_A, "The customer's account accepts USDC", "Setup step, not a payment."],
  [TRUST_B, "The issuer's account accepts USDC", "Setup step, not a payment."],
];

function renderEvidence() {
  $("recnote").textContent = `Read from Horizon ${when(recorded.recordedAt)}. Follow a link to see each one on a public explorer.`;
  $("txs").innerHTML = evidence.map(([hash, title, text], n) => {
    const t = recordedTxs[hash]!;
    return `<article class="tx ${t.successful ? "ok" : "bad"}"><div class="head"><h2>${esc(title)}</h2><span class="st">${t.successful ? "Succeeded" : "Failed"} on Stellar</span></div>
    <p>${esc(text)}</p><p class="note">Ledger ${t.ledger}, ${esc(when(t.created_at))}</p>
    <p class="hash"><a href="${esc(explorerTxUrl(hash))}" target="_blank" rel="noopener">${hash}</a></p>
    ${n < 3 ? `<div class="row"><button data-check="${hash}">Check against SETTLED-INV-0001</button></div>` : ""}
    <details><summary>Raw data from Horizon</summary><pre>envelope_xdr ${esc(t.envelope_xdr)}\n\nresult_xdr ${esc(t.result_xdr)}</pre></details></article>`;
  }).join("");
  document.querySelectorAll<HTMLButtonElement>("[data-check]").forEach((b) => (b.onclick = () => {
    setInvoice(sample);
    $<HTMLTextAreaElement>("hash").value = b.dataset.check!;
    location.hash = "verify";
    void check();
  }));
}

/* ---------- start ---------- */

function route() {
  const view = ["invoice", "verify", "evidence"].find((v) => location.hash === `#${v}`) ?? "verify";
  for (const v of ["invoice", "verify", "evidence"]) $(`view-${v}`).hidden = v !== view;
  document.querySelectorAll("nav a").forEach((a) => a.getAttribute("href") === `#${view}` ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  scrollTo(0, 0);
}

const draft = store.get("draft") ?? {};
for (const f of FIELDS) {
  $<HTMLInputElement>(f).value = typeof draft[f] === "string" ? draft[f] : defaults[f]!;
  $(f).oninput = () => store.set("draft", Object.fromEntries(FIELDS.map((k) => [k, val(k)])));
}
try { mine = parseInvoice(store.get("mine")); } catch { mine = null; }

$<HTMLFormElement>("iform").onsubmit = (e) => {
  e.preventDefault();
  $("ierr").textContent = "";
  try {
    mine = parseInvoice({
      schemaVersion: 2, invoiceId: val("f-id").trim(), issuerName: val("f-iname").trim(), issuerAddress: val("f-iaddr").trim(),
      customerName: val("f-cname").trim(), customerAddress: val("f-caddr").trim(), amount: val("f-amount").trim(),
      assetCode: USDC_CODE, assetIssuer: USDC_ISSUER, issuedAt: new Date(Math.floor(Date.now() / 1000) * 1000).toISOString(),
    });
    store.set("mine", mine);
    renderMade();
    toast("Invoice created");
    $("made").scrollIntoView({ block: matchMedia("(max-width:760px)").matches ? "start" : "nearest" });
  } catch (err) {
    $("ierr").textContent = (err as Error).message;
  }
};

$("tries").innerHTML = examples.map((e, n) => (e.liveOnly && PREVIEW ? "" : `<button type="button" data-n="${n}" aria-pressed="false">${esc(e.label)}</button>`)).join("");
document.querySelectorAll<HTMLButtonElement>("#tries button").forEach((b) => (b.onclick = () => { showResult(); tryExample(Number(b.dataset.n)); }));
$("pick").onchange = () => {
  if (val("pick") === "json" && !val("ijson")) $<HTMLTextAreaElement>("ijson").value = pretty(sample);
  $("jsonbox").hidden = val("pick") !== "json";
};
$<HTMLInputElement>(PREVIEW ? "src-rec" : "src-live").checked = true;
$<HTMLInputElement>("src-live").disabled = PREVIEW;
$("srcs").onchange = sourceNote;
$<HTMLFormElement>("vform").onsubmit = (e) => { e.preventDefault(); showResult(); void check(); };

sourceNote();
renderMade();
renderEvidence();
route();
addEventListener("hashchange", route);
tryExample(0);
