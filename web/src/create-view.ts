import { canonicalize, fingerprint, parseInvoice, USDC_CODE, USDC_ISSUER, type Invoice } from "./core.js";
import { sample } from "./demo.js";
import { $, bars, copyButton, esc, icon, invoiceSheet, isPhone, pretty, scrollToEl, store, toast, val } from "./ui.js";
import { openVerify, setMine } from "./verify-view.js";

declare const PREVIEW: boolean;

const FIELDS = ["f-id", "f-amount", "f-iname", "f-iaddr", "f-cname", "f-caddr"];
const defaults: Record<string, string> = {
  "f-id": "SETTLED-INV-0002", "f-amount": "1.00",
  "f-iname": sample.issuerName, "f-iaddr": sample.issuerAddress, "f-cname": sample.customerName, "f-caddr": sample.customerAddress,
};
let mine: Invoice | null = null;

/** The form field and plain name behind each invoice field that validation can refuse. */
const NAMES: Record<string, [id: string, name: string]> = {
  invoiceId: ["f-id", "Invoice number"], amount: ["f-amount", "Amount"], issuerName: ["f-iname", "Payee's name"], issuerAddress: ["f-iaddr", "Payee's Stellar address"],
  customerName: ["f-cname", "Payer's name"], customerAddress: ["f-caddr", "Payer's Stellar address"],
};
const clearErrors = () => { $("ierr").textContent = ""; FIELDS.forEach((f) => $(f).removeAttribute("aria-invalid")); };

/** Validation itself is the repository's parseInvoice. This only names the field and moves to it. */
function showError(message: string) {
  const key = /^Invoice field "(\w+)"/.exec(message)?.[1] ?? (/amount/i.test(message) ? "amount" : /different accounts/.test(message) ? "customerAddress" : "");
  $("ierr").textContent = message.replace(/^Invoice field "(\w+)"/, (all, k) => NAMES[k]?.[1] ?? all)
    .replace("issuerAddress (payee) and customerAddress (payer)", "payee and payer");
  if (!NAMES[key]) return;
  $(NAMES[key][0]).setAttribute("aria-invalid", "true");
  $(NAMES[key][0]).focus();
}

const formValues = () => ({
  invoiceId: val("f-id").trim(), issuerName: val("f-iname").trim(), issuerAddress: val("f-iaddr").trim(),
  customerName: val("f-cname").trim(), customerAddress: val("f-caddr").trim(), amount: val("f-amount").trim(),
  assetCode: USDC_CODE, assetIssuer: USDC_ISSUER,
});

function renderDraft() {
  $("made").className = "draft";
  $("made").innerHTML = invoiceSheet(formValues(), `<span class="tag">Draft</span>`,
    `<div class="print empty"><h3>Invoice fingerprint</h3><p>It is generated when you create the invoice, because the issue time is part of it.</p></div>`) +
    (mine ? `<button type="button" class="btn" id="b-back">Show ${esc(mine.invoiceId)}, created earlier</button>` : "");
  if (mine) $("b-back").onclick = renderMade;
}

function renderMade() {
  if (!mine) return renderDraft();
  const fp = fingerprint(mine);
  $("made").className = "";
  $("made").innerHTML = invoiceSheet(mine, `<span class="tag done">${icon("check")}Created</span>`,
    `<div class="print"><div class="row"><h3>Invoice fingerprint</h3>${copyButton(fp, "Fingerprint")}</div>${bars(fp)}<p class="mono" id="fp">${fp}</p>
     <p>A payment that carries this fingerprint can be tied to this invoice. Change any detail and the fingerprint changes too.</p></div>`) +
    `<div class="row acts"><button type="button" class="btn primary" id="b-verify">Verify a payment for it</button>${copyButton(pretty(mine), "Invoice JSON", "Copy JSON")}${PREVIEW ? "" : `<button type="button" class="btn small" id="b-save">Save file</button>`}</div>
    <div class="card pay"><h3>To pay it on Testnet</h3><p>Payment happens in the command line tool, with the two accounts set up there. Save the JSON as invoice.json in the settled-poc folder, then run this once. Each run sends a new payment.</p><pre>npm run pay -- invoice.json</pre>
    <details class="plain"><summary>Exact text that is fingerprinted${icon("chevron", "turn")}</summary><pre>${esc(canonicalize(mine))}</pre></details></div>`;
  if (!PREVIEW) $("b-save").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([pretty(mine) + "\n"], { type: "application/json" }));
    a.download = "invoice.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $("b-verify").onclick = () => openVerify(mine);
}

export function initCreate() {
  const draft = store.get("draft") ?? {};
  for (const f of FIELDS) {
    $<HTMLInputElement>(f).value = typeof draft[f] === "string" ? draft[f] : defaults[f]!;
    $(f).setAttribute("aria-describedby", "ierr");
    $(f).oninput = () => { clearErrors(); store.set("draft", Object.fromEntries(FIELDS.map((k) => [k, val(k)]))); renderDraft(); };
  }
  try { mine = parseInvoice(store.get("mine")); } catch { mine = null; }
  setMine(mine);
  $<HTMLFormElement>("iform").onsubmit = (e) => {
    e.preventDefault();
    clearErrors();
    try {
      mine = parseInvoice({ schemaVersion: 2, ...formValues(), issuedAt: new Date(Math.floor(Date.now() / 1000) * 1000).toISOString() });
      store.set("mine", mine);
      setMine(mine);
      renderMade();
      toast("Invoice created");
      if (isPhone()) scrollToEl($("made"));
    } catch (err) {
      showError((err as Error).message);
    }
  };
  renderMade();
}
