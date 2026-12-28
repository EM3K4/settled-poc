import { explorerTxUrl, verifyPayment, type VerificationResult } from "./core.js";
import { FAILED, PAID, PAID_AGAIN, recordedAt, recordedSource, recordedTxs, sample, TRUST_ALICE, TRUST_BOB } from "./demo.js";
import { $, bars, copyButton, esc, icon, shortAmount, when } from "./ui.js";
import { openVerify } from "./verify-view.js";

/** What the verifier read from the transaction, so the page never decodes one itself. */
const found = (r: VerificationResult, name: string) => r.checks.find((c) => c.name === name)?.actual ?? "";

async function card(hash: string, title: string, invoice: string, text: string) {
  const t = recordedTxs[hash]!;
  const r = await verifyPayment(sample, hash, recordedSource);
  const memo = found(r, "memoMatchesFingerprint");
  return `<article class="tx ${t.successful ? "good" : "bad"}"><header><h3>${esc(title)}</h3><span class="tag ${t.successful ? "done" : "fail"}">${icon(t.successful ? "check" : "cross")}${t.successful ? "Succeeded" : "Failed"} on Stellar</span></header>
    <p class="amount">${esc(shortAmount(found(r, "amountMatches")))}<small>${esc(found(r, "assetCodeMatches"))}${t.successful ? "" : " attempted"}</small></p>
    <p>${esc(text)}</p>
    <div class="memo"><p class="kind">Fingerprint in its memo</p>${bars(memo)}<p class="mono">${esc(memo)}</p></div>
    <dl class="facts"><dt>Invoice</dt><dd>${esc(invoice)}</dd><dt>Ledger</dt><dd>${t.ledger}</dd><dt>Time</dt><dd>${esc(when(t.created_at))}</dd><dt>Hash</dt><dd class="mono">${hash}</dd></dl>
    <div class="row acts"><button type="button" class="btn small primary" data-check="${hash}">Check against ${esc(sample.invoiceId)}</button><a class="btn small" href="${esc(explorerTxUrl(hash))}" target="_blank" rel="noopener">View on explorer${icon("out")}</a>${copyButton(hash, "Transaction hash", "Copy hash")}</div>
    ${raw(hash)}</article>`;
}

const raw = (hash: string) => {
  const t = recordedTxs[hash]!;
  return `<details class="plain"><summary>Raw data from Horizon${icon("chevron", "turn")}</summary><pre>successful ${t.successful}\n\nenvelope_xdr ${esc(t.envelope_xdr)}\n\nresult_xdr ${esc(t.result_xdr)}</pre></details>`;
};

const setup = (hash: string, title: string) => {
  const t = recordedTxs[hash]!;
  return `<article class="setup"><div><h3>${esc(title)}</h3><p>Setup step, not a payment. ${t.successful ? "Succeeded" : "Failed"} in ledger ${t.ledger}, ${esc(when(t.created_at))}.</p><p class="mono">${hash}</p></div>
    <a class="btn small" href="${esc(explorerTxUrl(hash))}" target="_blank" rel="noopener">View on explorer${icon("out")}</a>${raw(hash)}</article>`;
};

export async function initEvidence() {
  $("recnote").textContent = `Five transactions, read from Horizon ${when(recordedAt)}. Follow a link to see each one on a public explorer.`;
  $("setups").innerHTML = setup(TRUST_ALICE, "The payer's account accepts USDC") + setup(TRUST_BOB, "The payee's account accepts USDC");
  const gap = (Date.parse(recordedTxs[PAID_AGAIN]!.created_at) - Date.parse(recordedTxs[PAID]!.created_at)) / 1000;
  const [first, second, failed] = await Promise.all([
    card(PAID, "First payment", sample.invoiceId, "It passes every check."),
    card(PAID_AGAIN, "Second payment", sample.invoiceId, `Sent ${gap} seconds later. It passes every check too.`),
    card(FAILED, "A payment that failed", "SETTLED-INV-UNPAYABLE, a retired test invoice", "Sent on purpose for more USDC than the account held, so Stellar refused it. It was for a separate test invoice, so its amount and fingerprint don't match the sample invoice either."),
  ]);
  $("twice").innerHTML = first + second;
  $("failed").innerHTML = failed;
  document.querySelectorAll<HTMLButtonElement>("[data-check]").forEach((b) => (b.onclick = () => openVerify(sample, b.dataset.check!)));
}
