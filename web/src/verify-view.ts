import { explorerTxUrl, horizonSource, lastFetched, USDC_CODE, USDC_ISSUER, verifyPayment, type Check, type Invoice, type VerificationResult } from "./core.js";
import { FAILED, PAID, PAID_AGAIN, recordedAt, recordedTxs, sample, type Tx } from "./demo.js";
import { differences, groupChecks, groupsNotRun, LABELS, outcomeOf, shortName, type Kind, type Outcome } from "./outcome.js";
import { $, bars, copyButton, esc, icon, isPhone, party, pretty, scrollToEl, shortAmount, val, when } from "./ui.js";

declare const PREVIEW: boolean;
type Source = "live" | "recorded";
type Shown = Partial<Invoice> | null;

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
let opened = false;

const sourceNow = (): Source => ($<HTMLInputElement>("src-live").checked ? "live" : "recorded");
const pressed = (n: number | null) =>
  document.querySelectorAll<HTMLElement>("#tries button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.n === String(n))));

export function setMine(invoice: Invoice | null) {
  mine = invoice;
  const opt = $<HTMLSelectElement>("pick").options[1]!;
  opt.disabled = !mine;
  opt.textContent = mine ? `${mine.invoiceId}, created here` : "The invoice you created (none yet)";
}

function selectedInvoice(): unknown {
  if (val("pick") === "sample") return sample;
  if (val("pick") === "mine") return mine;
  try { return JSON.parse(val("ijson")); } catch { throw new Error("That invoice isn't valid JSON."); }
}

function fill(invoice: unknown, hash: string) {
  $<HTMLSelectElement>("pick").value = invoice === sample ? "sample" : invoice === mine ? "mine" : "json";
  if (val("pick") === "json") $<HTMLTextAreaElement>("ijson").value = pretty(invoice);
  $("jsonbox").hidden = val("pick") !== "json";
  $<HTMLTextAreaElement>("hash").value = hash;
}

/* ---------- result ---------- */

const ICONS = { verified: "check", failed: "cross", mismatch: "differ", inconclusive: "question", input: "pencil", waiting: "clock" } as const;

function resultCard(kind: Kind | "waiting", title: string, text: string, invoice: Shown, body = "") {
  const i = invoice ?? {};
  return `<article class="outcome ${kind}"><header><span class="seal">${icon(ICONS[kind])}</span><div><h2>${esc(title)}</h2><p>${esc(text)}</p></div></header>
    <div class="inner">${invoice ? `<div class="headline"><div><p class="kind">${kind === "verified" ? "Amount paid" : "Invoice amount"}</p>
      <p class="amount">${esc(shortAmount(i.amount) || "Not given")}<small>${esc(i.assetCode ?? "")}</small></p></div>
      <div><p class="kind">Invoice</p><p class="ref">${esc(i.invoiceId ?? "No number")}</p></div></div>` : ""}${body}</div></article>`;
}

/** The invoice's fingerprint against the payment's memo, as the verifier reported them. */
function compareHashes(checks: Check[]) {
  const memo = checks.find((c) => c.name === "memoMatchesFingerprint");
  if (!memo) return "";
  const none = !/^[0-9a-f]{64}$/.test(memo.actual ?? "");
  return `<div class="compare ${memo.passed ? "same" : "other"}">
    <div><p class="kind">Fingerprint of the invoice</p>${bars(memo.expected ?? "")}<p class="mono">${esc(memo.expected)}</p></div>
    <p class="join">${icon(memo.passed ? "check" : "cross")}${memo.passed ? "Identical" : none ? "No fingerprint in the payment" : "Different"}</p>
    <div><p class="kind">Memo on the Stellar transaction</p>${bars(memo.actual ?? "")}<p class="mono">${none ? "None" : esc(memo.actual)}</p></div></div>`;
}

function resultBody(r: VerificationResult, o: Outcome, invoice: Shown, tx: Tx | null, hash: string, from: string) {
  const diff = o.kind === "mismatch" || o.kind === "failed" ? differences(r).filter((d) => d.label !== "Invoice fingerprint") : []; // the two fingerprints are drawn side by side below
  const show = (label: string, v: string) => (label === "Amount" ? shortAmount(v) : v);
  const twice = o.kind === "verified" && r.invoiceFingerprint && [PAID, PAID_AGAIN].includes(hash);
  return `${diff.length ? `<section class="diff"><h3>${o.kind === "failed" ? "What the checks found" : "What doesn't match"}</h3><ul>${diff.map((d) =>
    `<li><b>${esc(d.label)}</b><p><span>Expected</span> ${esc(show(d.label, d.expected))}</p><p><span>Found</span> ${esc(show(d.label, d.actual))}</p></li>`).join("")}</ul></section>` : ""}
    ${compareHashes(r.checks)}
    <dl class="facts">${o.kind === "verified" && invoice ? `<dt>Payer</dt><dd>${party(invoice.customerName, invoice.customerAddress)}</dd><dt>Payee</dt><dd>${party(invoice.issuerName, invoice.issuerAddress)}</dd>` : ""}
      ${o.kind === "verified" && invoice ? `<dt>Asset issuer</dt><dd>${knownUsdc(invoice) ? "<b>Circle's Testnet USDC</b>" : `<b class="warn">Not Circle's Testnet USDC</b>`}<span class="mono">${esc(invoice.assetIssuer)}</span></dd>` : ""}
      <dt>Network</dt><dd>Stellar Testnet</dd>
      ${tx ? `<dt>Ledger</dt><dd>${esc(tx.ledger)}, closed ${esc(when(tx.created_at))}</dd>
      <dt>Transaction</dt><dd><span class="mono">${esc(tx.hash)}</span><span class="acts">${copyButton(tx.hash, "Transaction hash")}<a class="btn small" href="${esc(explorerTxUrl(tx.hash))}" target="_blank" rel="noopener">View on explorer${icon("out")}</a></span></dd>` : ""}
      <dt>Read from</dt><dd>${esc(from)}</dd></dl>
    ${o.kind === "input" || o.kind === "inconclusive" ? "" : `<p class="scope"><b>This result covers one transaction.</b> It doesn't show whether the invoice was also paid by another one.${twice ? ` In fact, this sample invoice was paid twice. <a href="#evidence">See both payments</a>` : ""}</p>`}`;
}

/** Anyone can issue an asset called USDC, and the verifier compares with the issuer the invoice names. */
const knownUsdc = (i: Partial<Invoice>) => i.assetCode === USDC_CODE && i.assetIssuer === USDC_ISSUER;

function checkRow(c: Check) {
  const rows = ([["Expected", c.expected], ["Found", c.actual], ["Note", c.detail]] as const).filter(([, v]) => v !== undefined && v !== "");
  return `<li class="${c.passed ? "pass" : "fail"}"><details${c.passed ? "" : " open"}><summary>${icon(c.passed ? "check" : "cross")}<span class="state">${c.passed ? "Passed" : "Failed"}</span><span class="name">${esc(LABELS[c.name] ?? c.name)}</span>${icon("chevron", "turn")}</summary>
    <dl class="facts">${rows.map(([k, v]) => `<dt>${k}</dt><dd class="mono">${esc(v)}</dd>`).join("")}<dt>Check</dt><dd class="mono">${esc(c.name)}</dd></dl></details></li>`;
}

function renderChecks(r: VerificationResult | null) {
  if (!r) { $("checks").innerHTML = ""; return; }
  const passed = r.checks.filter((c) => c.passed).length;
  const missing = groupsNotRun(r.checks);
  $("checks").innerHTML = `<div class="checkhead"><h2>${passed} of ${r.checks.length} checks passed</h2><p>Verifier result: <b>${esc(r.status)}</b></p></div>
    ${groupChecks(r.checks).map((g) => {
      const bad = g.failed.length > 0;
      return `<details class="group ${bad ? "fail" : "pass"}"${bad ? " open" : ""}><summary>${icon(bad ? "cross" : "check", "dot")}<span class="gt"><b>${esc(g.title)}</b>${bad ? `<span class="why">Failed: ${esc(g.failed.map((c) => shortName(c.name)).join(", "))}</span>` : ""}</span>
        <span class="count">${g.checks.length - g.failed.length} of ${g.checks.length} passed</span>${icon("chevron", "turn")}</summary>
        <ul>${[...g.failed, ...g.checks.filter((c) => c.passed)].map(checkRow).join("")}</ul></details>`;
    }).join("")}${missing.length ? `<p class="note">The verifier stopped early, so these weren't checked: ${esc(missing.join(", ").toLowerCase())}.</p>` : ""}`;
}

/** Drops any check in progress and any earlier result, so a result never sits beside inputs it isn't about. */
function showNotChecked(invoice: Shown, text: string) {
  run++;
  setBusy(false);
  $("say").textContent = "";
  $("result").innerHTML = resultCard("waiting", "Not checked yet", text, invoice);
  renderChecks(null);
}

function inputsChanged() {
  pressed(null);
  let invoice: Shown = null;
  try { invoice = selectedInvoice() as Shown; } catch { /* unfinished JSON: show no invoice */ }
  showNotChecked(invoice && typeof invoice === "object" && !Array.isArray(invoice) ? invoice : null, "The details changed. Select Verify payment to check them.");
}

/* ---------- running a check ---------- */

function setBusy(busy: boolean) {
  const go = $<HTMLButtonElement>("go");
  go.disabled = busy;
  go.classList.toggle("busy", busy);
  go.firstElementChild!.textContent = busy ? "Checking" : "Verify payment";
}

async function check(scroll = true) {
  const id = ++run;
  const live = sourceNow() === "live";
  const hash = val("hash").trim().toLowerCase();
  const from = live ? "Stellar Testnet, live" : `Copy recorded ${when(recordedAt)}`;
  let shown: Shown = null;
  let tx: Tx | null = null;
  if (scroll && isPhone()) scrollToEl($("result"));
  try {
    const invoice = selectedInvoice();
    if (invoice && typeof invoice === "object" && !Array.isArray(invoice)) shown = invoice as Partial<Invoice>;
    setBusy(true);
    if (live) {
      $("result").innerHTML = resultCard("waiting", "Checking", "Reading the transaction from Stellar Testnet.", shown);
      renderChecks(null);
    }
    const r = await verifyPayment(invoice, hash, live ? horizonSource : async (h) => {
      const saved = recordedTxs[h];
      if (!saved) throw new NoCopy("There's no recorded copy of that transaction, so nothing was checked.");
      return (tx = saved);
    });
    if (id !== run) return;
    if (live && lastFetched?.hash === hash) tx = lastFetched;
    const o = outcomeOf(r);
    $("result").innerHTML = resultCard(o.kind, o.title, o.text, shown, resultBody(r, o, shown, tx, hash, from));
    renderChecks(r);
    $("say").textContent = `${o.title}. ${o.text}`;
  } catch (err) {
    if (id !== run) return;
    // A failed read is never shown as a mismatch or as "unpaid".
    const badInput = shown === null;
    const text = err instanceof NoCopy || !live || badInput
      ? (err as Error).message
      : "Stellar Testnet couldn't be read, so this says nothing about the payment. Try again, or use the recorded copy.";
    const title = badInput ? "Check the invoice" : "Verification inconclusive";
    $("result").innerHTML = resultCard(badInput ? "input" : "inconclusive", title, text, shown, badInput ? "" : `<dl class="facts"><dt>Read from</dt><dd>${esc(from)}</dd></dl>`);
    renderChecks(null);
    $("say").textContent = `${title}. ${text}`;
  } finally {
    if (id === run) setBusy(false);
  }
}

function tryExample(n: number, scroll: boolean) {
  const e = examples[n]!;
  opened = true;
  fill(e.invoice, e.hash);
  pressed(n);
  void check(scroll);
}

/** Opens Verify with this invoice and hash. With no hash, it waits for one. */
export function openVerify(invoice: unknown, hash = "") {
  opened = true;
  fill(invoice, hash);
  const n = examples.findIndex((e) => e.invoice === invoice && e.hash === hash);
  pressed(n < 0 ? null : n);
  location.hash = "verify";
  if (hash) void check();
  else {
    showNotChecked(invoice as Partial<Invoice>, "Paste the hash of the payment, then verify it.");
    setTimeout(() => $("hash").focus());
  }
}

/** The first visit to Verify checks the real sample payment, so the page never opens empty. */
export function verifyShown() {
  if (!opened) tryExample(0, false);
}

function sourceNote() {
  $("srcnote").textContent = PREVIEW
    ? "This hosted preview can't reach other sites, so it checks a recorded copy with the same code. The version you run yourself reads Testnet live."
    : sourceNow() === "live"
      ? "Only the transaction hash is sent, to horizon-testnet.stellar.org."
      : `Horizon's own answers for five transactions, saved ${when(recordedAt)}. Not a live check.`;
}

export function initVerify() {
  $("tries").innerHTML = examples.map((e, n) => (e.liveOnly && PREVIEW ? "" : `<button type="button" data-n="${n}" aria-pressed="false">${esc(e.label)}</button>`)).join("");
  document.querySelectorAll<HTMLButtonElement>("#tries button").forEach((b) => (b.onclick = () => tryExample(Number(b.dataset.n), true)));
  $("pick").onchange = () => {
    if (val("pick") === "json" && !val("ijson")) $<HTMLTextAreaElement>("ijson").value = pretty(sample);
    $("jsonbox").hidden = val("pick") !== "json";
    inputsChanged();
  };
  $("ijson").oninput = $("hash").oninput = inputsChanged;
  $<HTMLInputElement>(PREVIEW ? "src-rec" : "src-live").checked = true;
  $<HTMLInputElement>("src-live").disabled = PREVIEW;
  $("srcs").onchange = () => { sourceNote(); inputsChanged(); };
  $<HTMLFormElement>("vform").onsubmit = (e) => { e.preventDefault(); pressed(null); void check(); };
  sourceNote();
}
