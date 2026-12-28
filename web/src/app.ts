import { fingerprint } from "./core.js";
import { FAILED, PAID, sample } from "./demo.js";
import { initCreate } from "./create-view.js";
import { initEvidence } from "./evidence-view.js";
import { $, bars, initCopy } from "./ui.js";
import { initVerify, openVerify, verifyShown } from "./verify-view.js";

const TITLES = { home: "Settled: invoices that prove themselves", create: "Create an invoice, Settled", verify: "Verify a payment, Settled", evidence: "Evidence, Settled" };
type View = keyof typeof TITLES;
let current: View | null = null;

/** #create, #verify and #evidence open the app. Anything else is the homepage or one of its sections. */
function route() {
  const name = location.hash.slice(1);
  const view: View = name === "invoice" ? "create" : name === "create" || name === "verify" || name === "evidence" ? name : "home";
  const changed = view !== current;
  for (const v of Object.keys(TITLES)) $(`view-${v}`).hidden = v !== view;
  document.body.dataset.view = view;
  document.title = TITLES[view];
  $("sitebar").hidden = view !== "home";
  $("appbar").hidden = view === "home";
  document.querySelectorAll("#appbar nav a").forEach((a) =>
    a.getAttribute("href") === `#${view}` ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"));
  const section = view === "home" && name ? document.getElementById(name) : null;
  if (section) section.scrollIntoView();
  else if (changed || view === "home") scrollTo(0, 0);
  if (changed && current !== null && !section) $(`view-${view}`).querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  current = view;
  if (view === "verify") verifyShown();
}

const fp = fingerprint(sample);
document.querySelectorAll<HTMLElement>("[data-bars]").forEach((el) => (el.innerHTML = bars(fp)));
document.querySelectorAll<HTMLElement>("[data-fp]").forEach((el) => (el.textContent = fp));
document.querySelectorAll<HTMLButtonElement>("[data-run]").forEach((b) => (b.onclick = () => openVerify(sample, b.dataset.run === "failed" ? FAILED : PAID)));

initCopy();
initVerify();
initCreate();
void initEvidence();
route();
addEventListener("hashchange", route);
