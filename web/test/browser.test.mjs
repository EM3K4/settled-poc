// Drives the built page in a real browser. Horizon is simulated from data/recorded.json, except where a test says live.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import test, { after, before } from "node:test";
import { Account, Asset, Keypair, Memo, Networks, Operation, TransactionBuilder } from "@stellar/stellar-sdk";
import * as core from "../dist/core.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const sample = JSON.parse(read("../../fixtures/invoice.json"));
const { transactions } = JSON.parse(read("../data/recorded.json"));
const [TRUST_A, TRUST_B, FAILED, PAID, AGAIN] = Object.keys(transactions);
const COPYING = { permissions: ["clipboard-read", "clipboard-write"] };
let browser, server, base;

before(async () => {
  browser = await chromium.launch();
  if (process.env.SETTLED_URL) { base = process.env.SETTLED_URL.replace(/#.*|\/$/g, "") + "/"; return; }
  server = createServer((_q, res) => res.setHeader("Content-Type", "text/html; charset=utf-8").end(read("../dist/index.html")));
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}/`;
});
after(async () => { await browser?.close(); server?.close(); });

/** A test with its own page. It fails on any script error, console error or failed asset. */
function ui(name, hash, body, { extra = {}, answer = null, ...options } = {}) {
  test(name, { concurrency: false, timeout: 45_000 }, async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
    const page = await context.newPage();
    const errors = [];
    const asked = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => m.type() === "error" && !/horizon-testnet/.test(m.location().url) && errors.push(m.text()));
    if (answer !== "live") await page.route("https://horizon-testnet.stellar.org/**", async (route) => {
      const h = route.request().url().split("/").pop();
      asked.push(h);
      const reply = answer ? await answer(h, asked.length) : { ...transactions, ...extra }[h];
      if (reply === "drop") return route.abort();
      return reply ? route.fulfill({ json: reply }) : route.fulfill({ status: 404, json: { status: 404 } });
    });
    try {
      await page.goto(base + hash);
      await body(page, { asked, context });
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}
const outcome = async (page, title) => {
  await page.waitForFunction((t) => document.querySelector("#result h2")?.textContent === t, title, { timeout: 20_000 })
    .catch(async () => assert.fail(`wanted "${title}", page shows "${await page.innerText("#result")}"`));
};
const example = (page, label) => page.getByRole("button", { name: label, exact: true }).click();
const failedChecks = (page) => page.$$eval(".group li.fail dd:last-child", (e) => e.filter((x) => x.checkVisibility()).map((x) => x.textContent));
const submit = (page) => page.click("#iform [type=submit]");
const clip = (page) => page.evaluate(() => navigator.clipboard.readText());

/* ---------- homepage ---------- */

ui("homepage: logos, favicon, and no request to Horizon", "", async (page, { asked }) => {
  assert.match(await page.innerText("h1"), /Invoices that prove themselves\./);
  assert.equal(await page.locator(".logo svg").count(), 3);
  assert.ok(await page.evaluate(async () => { const i = new Image(); i.src = document.querySelector("link[rel=icon]").href; await i.decode(); return i.naturalWidth > 0; }));
  assert.ok(await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check("16px Geist") && document.fonts.check("13px 'Geist Mono'"); }));
  await page.waitForTimeout(300);
  assert.deepEqual(asked, []);
});
for (const id of ["how-it-works", "features"]) ui(`homepage: link to #${id}`, "", async (page) => {
  await page.click(`#sitebar a[href="#${id}"]`);
  await page.waitForFunction((i) => { const y = document.getElementById(i).getBoundingClientRect().top; return y >= 0 && y < 200; }, id);
});
for (const [name, selector, h1] of [
  ["Evidence", '#sitebar a[href="#evidence"]', "Transaction evidence"], ["Open app", "#sitebar .open", "Verify a payment"],
  ["Verify a payment", '.hero a[href="#verify"]', "Verify a payment"], ["Create an invoice", '.hero a[href="#create"]', "Create an invoice"],
  ["Open Settled", ".final a", "Verify a payment"],
]) ui(`homepage: ${name} opens "${h1}"`, "", async (page) => {
  await page.click(selector);
  await page.getByRole("heading", { level: 1, name: h1 }).waitFor();
  await page.goBack();
  await page.waitForSelector(".hero");
});
ui("homepage: scenarios run the check they describe", "", async (page) => {
  await page.click("[data-run=failed]");
  await outcome(page, "Transaction failed");
  await page.click("#appbar .logo");
  await page.click("[data-run=paid]");
  await outcome(page, "Payment verified");
});
ui("every internal link leads somewhere", "", async (page) => {
  assert.deepEqual(await page.$$eval('a[href^="#"]', (a) => a.map((x) => x.hash.slice(1)).filter((h) => !["home", "create", "verify", "evidence"].includes(h) && !document.getElementById(h))), []);
});

/* ---------- create ---------- */

for (const [name, field, value, message] of [
  ["no invoice number", "f-id", " ", /^Invoice number must be/], ["no payee name", "f-iname", "", /^Payee's name must be/],
  ["no payer name", "f-cname", "", /^Payer's name must be/], ["no payee address", "f-iaddr", "", /^Payee's Stellar address must be/],
  ["malformed payer address", "f-caddr", "GABC", /^Payer's Stellar address must be a Stellar public key/],
  ["address with one wrong character", "f-caddr", sample.customerAddress.replace("GDJ", "GDK"), /Stellar public key/],
  ["a secret key as an address", "f-iaddr", Keypair.random().secret(), /Stellar public key/],
  ["payer is the payee", "f-caddr", sample.issuerAddress, /payee and payer must be different accounts/],
  ["no amount", "f-amount", "", /amount/i], ["zero amount", "f-amount", "0", /greater than zero/], ["zero with decimals", "f-amount", "0.00", /greater than zero/],
  ["negative amount", "f-amount", "-1", /Invalid amount/], ["text amount", "f-amount", "ten", /Invalid amount/], ["exponent amount", "f-amount", "1e3", /Invalid amount/],
  ["comma amount", "f-amount", "1,000", /Invalid amount/], ["eight decimals", "f-amount", "1.00000001", /Invalid amount/], ["amount beyond Stellar's range", "f-amount", "922337203686", /range/],
]) ui(`create refuses: ${name}`, "#create", async (page) => {
  await page.fill(`#${field}`, value);
  await submit(page);
  assert.match(await page.innerText("#ierr"), message);
  assert.equal(await page.locator("#fp").count(), 0, "no fingerprint for a refused invoice");
  assert.equal(await page.evaluate(() => document.activeElement.id), field);
  assert.equal(await page.getAttribute(`#${field}`, "aria-invalid"), "true");
  await page.fill(`#${field}`, "x");
  assert.equal(await page.innerText("#ierr"), "");
});
ui("create: shown values, fingerprint, JSON and canonical text all describe one invoice", "#create", async (page) => {
  const typed = { "f-id": "INV-7 <b>&", "f-amount": "2500.5", "f-iname": "Ade\u0301 Stúdio 工作室", "f-cname": 'O\'Neil "Ltd"' };
  for (const [k, v] of Object.entries(typed)) await page.fill(`#${k}`, v);
  assert.match(await page.innerText("#made"), /Draft/);
  assert.equal(await page.locator("#fp").count(), 0);
  await submit(page);
  const fp = await page.innerText("#fp");
  await page.click(".print [data-copy]");
  assert.equal(await clip(page), fp);
  assert.match(await page.innerText(".print"), /Copied/);
  await page.getByRole("button", { name: /invoice json/i }).click();
  const invoice = JSON.parse(await clip(page));
  assert.equal(core.fingerprint(invoice), fp);
  const canonical = await page.$eval(".pay details pre", (e) => e.textContent);
  assert.equal(canonical, core.canonicalize(invoice));
  assert.equal(createHash("sha256").update(canonical).digest("hex"), fp);
  const shown = await page.innerText("#made .sheet");
  for (const v of ["INV-7 <b>&", "2,500.50", "Adé Stúdio 工作室", 'O\'Neil "Ltd"', invoice.issuerAddress, invoice.customerAddress, invoice.assetIssuer]) assert.ok(shown.includes(v), v);
  assert.equal(invoice.amount, "2500.5000000");
  const [file] = await Promise.all([page.waitForEvent("download"), page.click("#b-save")]);
  assert.deepEqual(JSON.parse(readFileSync(await file.path(), "utf8")), invoice);
}, COPYING);
ui("create: hands the invoice to Verify, which rejects another invoice's payment", "#create", async (page) => {
  await submit(page);
  await page.click("#b-verify");
  await outcome(page, "Not checked yet");
  assert.equal(await page.inputValue("#pick"), "mine");
  await page.waitForFunction(() => document.activeElement.id === "hash");
  await page.fill("#hash", PAID);
  await page.click("#go");
  await outcome(page, "Payment does not match");
  assert.deepEqual(await failedChecks(page), ["memoMatchesFingerprint"]);
  await page.reload();
  assert.match(await page.innerText("#pick option:nth-child(2)"), /SETTLED-INV-0002, created here/);
});
ui("copying that the browser refuses is not reported as copied", "#create", async (page) => {
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error("no")); });
  await submit(page);
  await page.click(".print [data-copy]");
  await page.getByText("Copying isn't allowed here").waitFor();
  assert.doesNotMatch(await page.innerText(".print"), /Copied/);
});

/* ---------- verify ---------- */

const EXPECTED = [
  ["Real payment", "Payment verified", []],
  ["Amount changed to 1.01", "Payment does not match", ["memoMatchesFingerprint", "amountMatches"]],
  ["Payer and payee swapped", "Payment does not match", ["memoMatchesFingerprint", "recipientMatches", "senderMatches"]],
  ["Failed transaction", "Transaction failed", ["transactionSucceeded", "paymentOperationSucceeded", "memoMatchesFingerprint", "amountMatches"]],
];
for (const source of ["live", "rec"]) for (const [label, title, failed] of EXPECTED)
  ui(`verify, ${source === "live" ? "Horizon" : "recorded copy"}: ${label}`, "#verify", async (page) => {
    await outcome(page, "Payment verified");
    await page.check(`#src-${source}`);
    await example(page, label);
    await outcome(page, title);
    assert.deepEqual((await failedChecks(page)).sort(), [...failed].sort());
    assert.match(await page.innerText("#checks h2"), new RegExp(`^${14 - failed.length} of 14 checks passed`));
    assert.equal(await page.locator(".group li").count(), 14);
    assert.match(await page.innerText("#checks"), failed.length ? /Verifier result: FAIL/ : /Verifier result: PASS/);
    assert.match(await page.innerText("#result"), /This result covers one transaction/);
    assert.equal(await page.locator(".outcome.verified").count(), failed.length ? 0 : 1);
    assert.match(await page.textContent("#say"), new RegExp(title));
  });
ui("verify: every one of the 14 checks can be opened and shows its technical name", "#verify", async (page) => {
  await outcome(page, "Payment verified");
  for (const s of await page.$$("#checks .group > summary")) await s.click();
  const names = await page.$$eval(".group li dd:last-child", (e) => e.map((x) => x.textContent));
  assert.deepEqual(names, (await core.verifyPayment(sample, PAID, async (h) => transactions[h])).checks.map((c) => c.name)
    .sort((a, b) => names.indexOf(a) - names.indexOf(b)));
});
for (const [name, value] of [["empty", ""], ["too short", "abc"], ["wrong characters", "z".repeat(64)], ["65 characters", "a".repeat(65)]])
  ui(`verify: ${name} hash is refused without asking Horizon`, "#verify", async (page, { asked }) => {
    await outcome(page, "Payment verified");
    const before = asked.length;
    await page.fill("#hash", value);
    await page.click("#go");
    await outcome(page, "Check the transaction hash");
    assert.equal(asked.length, before);
  });
ui("verify: a pasted hash with spaces and capitals still works", "#verify", async (page) => {
  await page.fill("#hash", `  ${PAID.toUpperCase()} `);
  await page.click("#go");
  await outcome(page, "Payment verified");
});
ui("verify: unknown hash is inconclusive and never reads as unpaid", "#verify", async (page) => {
  await outcome(page, "Payment verified");
  await example(page, "Unknown hash");
  await outcome(page, "Verification inconclusive");
  assert.match(await page.innerText("#result"), /doesn't prove the invoice is unpaid/);
  assert.match(await page.innerText("#checks"), /stopped early/);
});
for (const [name, text, title] of [
  ["not JSON", "{oops", "Check the invoice"], ["a list", "[]", "Check the invoice"], ["missing fields", '{"invoiceId":"X"}', "Check the invoice"],
  ["extra field", JSON.stringify({ ...sample, note: "paid" }), "Check the invoice"], ["amount as a number", JSON.stringify({ ...sample, amount: 1 }), "Check the invoice"],
  ["markup in fields", JSON.stringify({ ...sample, invoiceId: "<img src=x onerror=alert(1)>" }), "Payment does not match"],
]) ui(`verify: pasted invoice, ${name}`, "#verify", async (page) => {
  await outcome(page, "Payment verified");
  await page.selectOption("#pick", "json");
  await page.fill("#ijson", text);
  await page.click("#go");
  await outcome(page, title);
  assert.equal(await page.locator("#result img").count(), 0);
});
ui("verify: changing any input clears the earlier result", "#verify", async (page) => {
  for (const change of [() => page.fill("#hash", "f".repeat(64)), () => page.selectOption("#pick", "json"), () => page.check("#src-rec")]) {
    await example(page, "Real payment");
    await outcome(page, "Payment verified");
    await change();
    await outcome(page, "Not checked yet");
    assert.equal(await page.innerText("#checks"), "");
  }
});
ui("verify: repeating a check gives the same result", "#verify", async (page, { asked }) => {
  await outcome(page, "Payment verified");
  for (let n = 0; n < 3; n++) {
    await page.click("#go");
    await page.waitForFunction(() => !document.getElementById("go").disabled);
    await outcome(page, "Payment verified");
  }
  assert.equal(asked.length, 4);
});
const slow = async (h) => { await new Promise((r) => setTimeout(r, 700)); return transactions[h]; };
ui("verify: shows it is checking, with the button off until the answer", "#verify", async (page) => {
  await outcome(page, "Checking");
  assert.ok(await page.isDisabled("#go"));
  assert.equal(await page.innerText("#checks"), "");
  await outcome(page, "Payment verified");
  assert.ok(await page.isEnabled("#go"));
}, { answer: slow });
ui("verify: a late answer never replaces newer inputs, and the button recovers", "#create", async (page) => {
  await submit(page);
  await page.click('#appbar a[href="#verify"]');
  await outcome(page, "Checking");
  await page.click('#appbar a[href="#create"]');
  await page.click("#b-verify");
  await page.waitForTimeout(1100);
  await outcome(page, "Not checked yet");
  assert.ok(await page.isEnabled("#go"));
}, { answer: slow });
for (const [name, answer] of [
  ["no connection", async () => "drop"], ["an empty answer", async () => ({ note: "not a transaction" })],
  ["another transaction's content", async (h) => ({ ...transactions[h], envelope_xdr: transactions[AGAIN].envelope_xdr })],
  ["success flag against a failed result", async (h) => ({ ...transactions[h], result_xdr: transactions[FAILED].result_xdr })],
]) ui(`verify: ${name} from Horizon is inconclusive`, "#verify", async (page) => {
  await outcome(page, "Verification inconclusive");
  assert.equal(await page.locator(".outcome.verified").count(), 0);
}, { answer });

// A payment built here, never submitted, to test what no recorded transaction covers.
const payer = Keypair.random(), payee = Keypair.random(), other = Keypair.random();
const foreign = { ...sample, issuerAddress: payee.publicKey(), customerAddress: payer.publicKey(), assetIssuer: other.publicKey() };
const built = new TransactionBuilder(new Account(payer.publicKey(), "1"), { fee: "100", networkPassphrase: Networks.TESTNET })
  .addOperation(Operation.payment({ destination: payee.publicKey(), asset: new Asset("USDC", other.publicKey()), amount: "1" }))
  .addMemo(Memo.hash(core.fingerprint(foreign))).setTimeout(0).build();
const builtHash = Buffer.from(built.hash()).toString("hex");
ui("verify: a USDC that isn't Circle's is pointed out even when every check passes", "#verify", async (page) => {
  await outcome(page, "Payment verified");
  assert.match(await page.innerText("#result"), /Circle's Testnet USDC/);
  assert.doesNotMatch(await page.innerText("#result"), /Not Circle's/);
  await page.selectOption("#pick", "json");
  await page.fill("#ijson", JSON.stringify(foreign));
  await page.fill("#hash", builtHash);
  await page.click("#go");
  await outcome(page, "Payment verified");
  assert.match(await page.innerText("#result"), /Not Circle's Testnet USDC/);
}, { extra: { [builtHash]: { hash: builtHash, successful: true, ledger: 1, created_at: "2026-12-21T12:00:00Z", envelope_xdr: built.toXDR(), result_xdr: transactions[PAID].result_xdr } } });

/* ---------- evidence ---------- */

ui("evidence: every value comes from the recorded transactions", "#evidence", async (page) => {
  await page.waitForSelector("#failed .tx");
  const cards = await page.$$eval("#view-evidence article", (a) => a.map((x) => ({ text: x.textContent, link: x.querySelector("a").href })));
  assert.equal(cards.length, 5);
  for (const [h, amount, invoice] of [[PAID, "1.00", "SETTLED-INV-0001"], [AGAIN, "1.00", "SETTLED-INV-0001"], [FAILED, "1,000,000.00", "SETTLED-INV-UNPAYABLE"], [TRUST_A], [TRUST_B]]) {
    const t = transactions[h];
    const card = cards.find((c) => c.link === `https://stellar.expert/explorer/testnet/tx/${h}`);
    assert.ok(card, h);
    const time = new Date(t.created_at).toISOString().slice(11, 19);
    for (const v of [h, String(t.ledger), time, t.envelope_xdr, t.result_xdr, t.successful ? "ucceeded" : "Failed", ...(amount ? [amount, invoice] : ["Setup step, not a payment"])]) assert.ok(card.text.includes(v), `${h}: ${v}`);
  }
  const demo = await page.innerText(".demo");
  for (const v of ["The same invoice was paid twice.", "First payment", "Second payment", "does not establish that the invoice was paid exactly once"]) assert.ok(demo.includes(v), v);
});
ui("evidence: copy gives the full hash and each payment can be checked", "#evidence", async (page) => {
  for (const [n, h, title] of [[0, PAID, "Payment verified"], [1, AGAIN, "Payment verified"], [2, FAILED, "Transaction failed"]]) {
    await page.locator(".tx [data-copy]").nth(n).click();
    assert.equal(await clip(page), h);
    await page.locator("[data-check]").nth(n).click();
    await outcome(page, title);
    assert.ok((await page.innerText("#result")).includes(h));
    await page.goBack();
    await page.waitForSelector("#twice .tx");
  }
}, COPYING);

/* ---------- layout and accessibility ---------- */

for (const width of [320, 375, 430, 768, 1024, 1440]) ui(`layout at ${width}px: nothing overflows, is clipped or is too small to tap`, "", async (page) => {
  for (const [view, act] of [["home"], ["create"], ["create", "Create"], ["verify"], ["verify", "Amount changed to 1.01"], ["evidence"]]) {
    await page.goto(`${base}#${view}`);
    if (act === "Create") await submit(page);
    else if (act) await example(page, act);
    await page.waitForTimeout(350);
    await page.evaluate(() => document.querySelectorAll("details").forEach((d) => (d.open = true)));
    await page.waitForTimeout(250);
    const bad = await page.evaluate(() => {
      const seen = [...document.querySelectorAll("body *")].filter((e) => e.checkVisibility() && !e.closest("svg,.sr,.skip"));
      const name = (e) => `${e.tagName}.${e.className} ${e.textContent.trim().slice(0, 24)}`;
      return [
        ...(document.documentElement.scrollWidth > innerWidth ? ["page scrolls sideways"] : []),
        ...seen.filter((e) => e.getBoundingClientRect().right > innerWidth + 1 || e.getBoundingClientRect().left < -1).map((e) => `outside: ${name(e)}`),
        ...seen.filter((e) => !/TEXTAREA|SELECT|INPUT/.test(e.tagName) && (e.scrollWidth > e.clientWidth + 1) && e.clientWidth && getComputedStyle(e).display !== "inline").map((e) => `clipped: ${name(e)}`),
        ...seen.filter((e) => e.matches("a,button,summary,select,input:not([type=radio])") && e.getBoundingClientRect().height < 43.5).map((e) => `small: ${name(e)}`),
      ];
    });
    assert.deepEqual(bad, [], `${view} ${act ?? ""}`);
  }
}, { viewport: { width, height: 800 } });
ui("keyboard: skip link, visible focus, and a check from start to finish", "#verify", async (page) => {
  await outcome(page, "Payment verified");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement.id), "skip");
  const stops = [];
  for (let n = 0; n < 60; n++) {
    await page.keyboard.press("Tab");
    const s = await page.evaluate(() => { const e = document.activeElement; return e === document.body ? null : [e.id || e.textContent.trim().slice(0, 30), getComputedStyle(e).outlineStyle, e.checkVisibility()]; });
    if (!s) break;
    stops.push(s);
  }
  assert.deepEqual(stops.filter(([, ring, visible]) => ring === "none" || !visible), []);
  for (const id of ["pick", "hash", "go"]) assert.ok(stops.some(([s]) => s === id), id);
  await page.focus("#hash");
  await page.keyboard.press("Control+A");
  await page.keyboard.type(FAILED);
  await page.focus("#go");
  await page.keyboard.press("Enter");
  await outcome(page, "Transaction failed");
});
ui("labels and structure: named controls, one main and one h1 per view", "", async (page) => {
  for (const view of ["home", "create", "verify", "evidence"]) {
    await page.goto(`${base}#${view}`);
    await page.waitForTimeout(150);
    assert.deepEqual(await page.evaluate(() => {
      const on = (s) => [...document.querySelectorAll(s)].filter((e) => e.checkVisibility());
      return { main: on("main").length, h1: on("h1").length, lang: document.documentElement.lang,
        unnamed: on("input,select,textarea").filter((e) => !e.labels.length).length + on("a,button").filter((e) => !e.textContent.trim() && !e.ariaLabel).length };
    }), { main: 1, h1: 1, lang: "en", unnamed: 0 }, view);
  }
});
ui("reduced motion is respected", "#verify", async (page) => {
  await outcome(page, "Payment verified");
  assert.ok(await page.$eval(".outcome", (e) => parseFloat(getComputedStyle(e).animationDuration) < 0.001));
}, { reducedMotion: "reduce" });

if (process.env.SETTLED_LIVE) ui("LIVE: the sample payment verifies against Stellar Testnet itself", "#verify", async (page) => {
  await outcome(page, "Payment verified");
  assert.match(await page.innerText("#result"), /Stellar Testnet, live/);
  assert.match(await page.innerText("#checks h2"), /14 of 14/);
}, { answer: "live" });
