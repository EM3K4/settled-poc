// Small helpers shared by the views.
import type { Invoice } from "./core.js";

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const val = (id: string) => $<HTMLInputElement>(id).value;
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone: "UTC" }) + " UTC";
export const pretty = (i: unknown) => JSON.stringify(i, null, 2);
export const isPhone = () => matchMedia("(max-width:767px)").matches;
export const scrollToEl = (el: HTMLElement) =>
  el.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });

/** "25.5000000" reads as 25.50; digits beyond two decimals are kept when they matter. */
export const shortAmount = (a: unknown) => {
  const s = String(a ?? "").replace(/^(\d+\.\d{2}\d*?)0+$/, "$1");
  return s.replace(/^\d{4,}(?=\.|$)/, (n) => n.replace(/\B(?=(\d{3})+$)/g, ","));
};

export const store = {
  get(k: string) { try { return JSON.parse(localStorage.getItem(`settled-demo-${k}`) ?? "null"); } catch { return null; } },
  set(k: string, v: unknown) { try { localStorage.setItem(`settled-demo-${k}`, JSON.stringify(v)); } catch { /* optional */ } },
};

let toastTimer = 0;
export function toast(text: string) {
  $("toast").textContent = text;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ($("toast").textContent = ""), 2500);
}

const paths = {
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cross: '<path d="M7 7l10 10M17 7L7 17"/>',
  differ: '<path d="M6 9.5h12M6 14.5h12M15 6l-6 12"/>',
  question: '<path d="M9.2 9.2a2.9 2.9 0 1 1 4.3 2.6c-1 .6-1.5 1.1-1.5 2.2M12 17.4v.1"/>',
  pencil: '<path d="M5 19l1-4L15.5 5.5l3 3L9 18z"/>',
  clock: '<path d="M12 7v5.2l3.2 2"/><circle cx="12" cy="12" r="8"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  out: '<path d="M8 16L17 7M9.5 7H17v7.5"/>',
  chevron: '<path d="M7 10l5 5 5-5"/>',
  copy: '<rect x="9" y="9" width="10" height="10" rx="2"/><path d="M6 15H5V5h10v1"/>',
};
export const icon = (name: keyof typeof paths, cls = "") =>
  `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;

/** Draws a 32-byte hash as 32 bars, one per byte, so two hashes can be compared at a glance. The hash itself is always shown as text too. */
export function bars(hex: string) {
  const bytes = /^[0-9a-f]{64}$/.test(hex) ? hex.match(/../g)!.map((b) => parseInt(b, 16)) : [];
  if (!bytes.length) return `<span class="bars none" aria-hidden="true"></span>`;
  return `<svg class="bars" viewBox="0 0 159 32" preserveAspectRatio="none" aria-hidden="true">${bytes.map((b, n) => {
    const h = 5 + (b / 255) * 27;
    return `<rect x="${n * 5}" y="${(32 - h).toFixed(1)}" width="4" height="${h.toFixed(1)}"/>`;
  }).join("")}</svg>`;
}

/** Any element with data-copy copies that exact text. data-what names it in the message. */
export function initCopy() {
  document.addEventListener("click", async (e) => {
    const b = (e.target as Element).closest<HTMLElement>("[data-copy]");
    if (!b) return;
    const label = b.querySelector("span");
    try {
      await navigator.clipboard.writeText(b.dataset.copy!);
      toast(`${b.dataset.what} copied`);
      if (label && !b.dataset.was) {
        b.dataset.was = label.textContent!;
        label.textContent = "Copied";
        setTimeout(() => { label.textContent = b.dataset.was!; delete b.dataset.was; }, 1800);
      }
    } catch { toast("Copying isn't allowed here. Select the text instead."); }
  });
}
export const copyButton = (text: string, what: string, label = "Copy") =>
  `<button type="button" class="btn small" data-copy="${esc(text)}" data-what="${esc(what)}" aria-label="${esc(`${label} ${what.toLowerCase()}`)}">${icon("copy")}<span>${esc(label)}</span></button>`;

export const party = (name: unknown, address: unknown) =>
  `<b>${esc(name || "Not given")}</b>${address ? `<span class="mono">${esc(address)}</span>` : ""}`;

export const validDate = (iso: unknown) => typeof iso === "string" && !Number.isNaN(Date.parse(iso));

/** The invoice as a document. Shows only fields the invoice has. */
export function invoiceSheet(i: Partial<Invoice>, tag: string, foot: string) {
  return `<article class="sheet">
    <header><div><p class="kind">Invoice</p><h2>${esc(i.invoiceId || "No number yet")}</h2></div>${tag}</header>
    <p class="amount">${esc(shortAmount(i.amount) || "0.00")}<small>${esc(i.assetCode ?? "")}</small></p>
    <dl class="parties"><div><dt>Payee, invoice issuer</dt><dd>${party(i.issuerName, i.issuerAddress)}</dd></div>
    <div><dt>Payer, customer</dt><dd>${party(i.customerName, i.customerAddress)}</dd></div></dl>
    <dl class="facts">${validDate(i.issuedAt) ? `<dt>Issued</dt><dd>${esc(when(i.issuedAt!))}</dd>` : ""}
    ${i.assetIssuer ? `<dt>Asset issuer</dt><dd class="mono">${esc(i.assetIssuer)}</dd>` : ""}</dl>${foot}</article>`;
}
