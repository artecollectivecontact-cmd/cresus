import type { GqlOrder, GqlShop } from "./order";
import { buildInvoice } from "./invoice";
import { formatMoney } from "./money";
import { escLiquid as e } from "./html";
import { config } from "./config";
import { isLocked } from "./service";

// Pages renvoyées au proxy en `application/liquid` : Shopify les affiche dans le
// thème (header + footer). Toute donnée dynamique passe par escLiquid.

const STYLE = `
<style>
  .arte-invoice { max-width: 640px; margin: 3rem auto; padding: 0 1.25rem; line-height: 1.5; }
  .arte-invoice h1 { margin: 0 0 .5rem; }
  .arte-invoice .ai-muted { opacity: .7; }
  .arte-invoice form { margin: 1.5rem 0; }
  .arte-invoice label { display: block; margin: 1rem 0 .3rem; font-weight: 600; }
  .arte-invoice input[type=text] { width: 100%; padding: .7rem .8rem; border: 1px solid rgba(0,0,0,.25); border-radius: 4px; font: inherit; }
  .arte-invoice button { margin-top: 1.25rem; padding: .8rem 1.4rem; border: 0; border-radius: 4px; background: #111; color: #fff; font: inherit; cursor: pointer; }
  .arte-invoice button.ai-secondary { background: transparent; color: inherit; border: 1px solid currentColor; }
  .arte-invoice .ai-msg { padding: .8rem 1rem; border-radius: 4px; margin: 1rem 0; }
  .arte-invoice .ai-error { background: #fdecea; color: #8a1c13; }
  .arte-invoice .ai-ok { background: #eaf6ec; color: #1d5b2a; }
  .arte-invoice table { width: 100%; border-collapse: collapse; margin: 1rem 0; }
  .arte-invoice td { padding: .45rem 0; border-bottom: 1px solid rgba(0,0,0,.1); vertical-align: top; }
  .arte-invoice td.ai-r { text-align: right; white-space: nowrap; padding-left: 1rem; }
  .arte-invoice .ai-total td { font-weight: 700; border-bottom: 0; }
</style>`;

const wrap = (body: string) => `${STYLE}\n<div class="arte-invoice">\n${body}\n</div>`;
const msg = (m: { error?: string; ok?: string }) =>
  (m.error ? `<p class="ai-msg ai-error" role="alert">${e(m.error)}</p>` : "") +
  (m.ok ? `<p class="ai-msg ai-ok" role="status">${e(m.ok)}</p>` : "");

export function lookupPage(opts: { error?: string; orderNumber?: string; confirmation?: string } = {}): string {
  return wrap(`
  <h1>Download your invoice</h1>
  <p class="ai-muted">Enter your order number and confirmation number. You'll find both in your order confirmation email.</p>
  ${msg(opts)}
  <form method="post" action="${e(config.proxyPath())}">
    <input type="hidden" name="action" value="lookup">
    <label for="ai-o">Order number</label>
    <input id="ai-o" type="text" name="o" inputmode="numeric" placeholder="e.g. 8887" value="${e(opts.orderNumber ?? "")}" required autocomplete="off">
    <label for="ai-c">Confirmation number</label>
    <input id="ai-c" type="text" name="c" placeholder="e.g. 5AC85XQ5X" value="${e(opts.confirmation ?? "")}" required autocomplete="off" autocapitalize="characters">
    <button type="submit">Find my order</button>
  </form>`);
}

export function messagePage(title: string, text: string): string {
  return wrap(`<h1>${e(title)}</h1>\n<p>${e(text)}</p>\n<p><a href="${e(config.proxyPath())}">Back</a></p>`);
}

export function orderPage(
  order: GqlOrder,
  shop: GqlShop,
  confirmation: string,
  opts: { error?: string; ok?: string; company?: string; vat?: string } = {}
): string {
  const inv = buildInvoice(order, shop);
  const money = (c: number) => e(formatMoney(c, inv.currency, config.moneyFormats()));
  const hidden = `<input type="hidden" name="o" value="${e(inv.orderNumber)}"><input type="hidden" name="c" value="${e(confirmation)}">`;
  const company = opts.company ?? order.mfCompany?.value ?? "";
  const vat = opts.vat ?? order.mfVat?.value ?? "";

  const rows = inv.lines
    .map((l) => `<tr><td>${e(l.title)}${l.variantTitle ? ` - ${e(l.variantTitle)}` : ""}${l.quantity > 1 ? ` × ${l.quantity}` : ""}</td><td class="ai-r">${money(l.finalLinePrice)}</td></tr>`)
    .join("\n      ");

  const fields = isLocked(order)
    ? `<h2>Company details</h2>
  <p>${company ? `Company name: <strong>${e(company)}</strong><br>` : ""}${vat ? `VAT number: <strong>${e(vat)}</strong>` : ""}</p>
  <p class="ai-muted">An invoice with these details has already been issued, so they can no longer be changed here. Need a correction? Contact <a href="mailto:${e(config.supportEmail())}">${e(config.supportEmail())}</a>.</p>`
    : `<h2>Company details <span class="ai-muted">(optional)</span></h2>
  <p class="ai-muted">Add your company name and VAT number to show them on the invoice. Once you've downloaded an invoice with company details, they can't be changed anymore.</p>
  <form method="post" action="${e(config.proxyPath())}">
    <input type="hidden" name="action" value="save">${hidden}
    <label for="ai-company">Company name</label>
    <input id="ai-company" type="text" name="company" maxlength="100" value="${e(company)}" autocomplete="organization">
    <label for="ai-vat">VAT number</label>
    <input id="ai-vat" type="text" name="vat" maxlength="30" placeholder="e.g. IT12345678901" value="${e(vat)}" autocapitalize="characters">
    <button type="submit" class="ai-secondary">Save details</button>
  </form>`;

  return wrap(`
  <h1>Order ${e(inv.orderName)}</h1>
  <p class="ai-muted">${e(inv.date)}</p>
  ${msg(opts)}
  <table>
      ${rows}
      <tr class="ai-total"><td>Total</td><td class="ai-r">${money(inv.total)}</td></tr>
  </table>
  ${fields}
  <form method="post" action="${e(config.proxyPath())}">
    <input type="hidden" name="action" value="download">${hidden}
    <button type="submit">Download invoice (PDF)</button>
  </form>`);
}
