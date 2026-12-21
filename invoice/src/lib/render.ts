import fs from "node:fs";
import path from "node:path";
import type { InvoiceAddress, InvoiceData } from "./invoice";
import { formatMoney } from "./money";
import { esc } from "./html";
import { config } from "./config";

// HTML de la facture : copie conforme du modèle « Packing Slip » (structure + CSS),
// avec la société et le numéro de TVA dans le bloc Bill To.

const DESIRED_IMAGE_SIZE = 58;
const RESOLUTION_ADJUSTED = Math.ceil((DESIRED_IMAGE_SIZE * 300) / 72); // 242

const FONT_FILES: { file: string; range: string }[] = [
  { file: "noto-sans-latin-wght-normal.woff2", range: "U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD" },
  { file: "noto-sans-latin-ext-wght-normal.woff2", range: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF" },
  { file: "noto-sans-greek-wght-normal.woff2", range: "U+0370-0377, U+037A-037F, U+0384-038A, U+038C, U+038E-03A1, U+03A3-03FF" },
  { file: "noto-sans-cyrillic-wght-normal.woff2", range: "U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116" },
];

let fontCss: string | null = null;
/** @font-face Noto Sans (variable, 100–900) embarquée en base64 : rendu identique partout. */
export function noto(): string {
  if (fontCss !== null) return fontCss;
  const dir = path.join(process.cwd(), "fonts");
  fontCss = FONT_FILES.map(({ file, range }) => {
    const b64 = fs.readFileSync(path.join(dir, file)).toString("base64");
    return `@font-face{font-family:"Noto Sans";font-style:normal;font-weight:100 900;font-display:block;src:url(data:font/woff2;base64,${b64}) format("woff2");unicode-range:${range};}`;
  }).join("\n");
  return fontCss;
}

function imageUrl(url: string): string {
  const u = new URL(url);
  u.searchParams.set("width", String(RESOLUTION_ADJUSTED));
  u.searchParams.set("height", String(RESOLUTION_ADJUSTED));
  return u.toString();
}

function addressLines(a: InvoiceAddress, company: string, vat: string): string {
  const out = [esc(a.name)];
  if (company) out.push(esc(company));
  if (vat) out.push(`VAT: ${esc(vat)}`);
  out.push(esc(a.address1));
  if (a.address2) out.push(esc(a.address2));
  out.push(esc(a.cityLine));
  out.push(esc(a.country));
  return out.join("\n          <br>");
}

export function renderInvoiceHtml(inv: InvoiceData): string {
  const m = (cents: number) => esc(formatMoney(cents, inv.currency, config.moneyFormats()));

  const shipTo = inv.shipTo
    ? addressLines(inv.shipTo, inv.shipTo.company, "")
    : "No shipping address";

  let billTo = inv.billTo
    ? addressLines(inv.billTo, inv.billToCompany || inv.billTo.company, inv.vatNumber)
    : "No billing address";
  if (inv.email) billTo += `\n          <br>${esc(inv.email)}`;

  const lines = inv.lines
    .map(
      (l) => `
      <div class="flex-line-item">
        <div class="flex-line-item-img">${
          l.imageUrl
            ? `
            <div class="aspect-ratio" style="width: ${DESIRED_IMAGE_SIZE}px; height: ${DESIRED_IMAGE_SIZE}px;">
              <img src="${esc(imageUrl(l.imageUrl))}" alt="" class="aspect-ratio__content">
            </div>`
            : ""
        }
        </div>
        <div class="col-desc">
          <p>
            <span class="line-item-description-line">${esc(l.title)}</span>${
              l.variantTitle ? `\n            <span class="line-item-description-line subdued">${esc(l.variantTitle)}</span>` : ""
            }
          </p>
        </div>
        <div class="col-price text-align-right">
          <p>${
            l.originalPrice > l.finalPrice
              ? `\n            <span class="line-item-description-line strike">${m(l.originalPrice)}</span>`
              : ""
          }
            <span class="line-item-description-line">${m(l.finalPrice)}</span>
          </p>
        </div>
        <div class="col-qty text-align-right"><p>${l.quantity}</p></div>
        <div class="col-total text-align-right"><p>${m(l.finalLinePrice)}</p></div>
      </div>`
    )
    .join("");

  const row = (label: string, value: string, cls = "") =>
    `\n    <div class="totals-row${cls}">\n      <span>${label}</span>\n      <span>${value}</span>\n    </div>`;

  const totals = [
    row("Subtotal", m(inv.subtotal)),
    ...inv.discounts.map((d) => row(esc(d.title), `-${m(d.amount)}`)),
    ...inv.shipping.map((s) => row(`Shipping (${esc(s.title)})`, m(s.amount))),
    ...inv.taxes.map((t) => row(esc(t.label), m(t.amount))),
    row("Total", m(inv.total), " totals-grand"),
    ...(inv.paid ? [row("Paid", m(inv.total)), row("Balance due", m(0))] : []),
  ].join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Invoice ${esc(inv.invoiceNumber)}</title>
<style type="text/css">
${noto()}
</style>
</head>
<body>
<div class="wrapper">
  <div class="header">
    <div class="shop-title">
      <p class="to-uppercase">${esc(inv.shop.name)}</p>
    </div>
    <div class="order-title">
      <p class="text-align-right"><strong>INVOICE</strong></p>
      <p class="text-align-right">Invoice no. ${esc(inv.invoiceNumber)}</p>
      <p class="text-align-right">Order ${esc(inv.orderName)}</p>
      <p class="text-align-right">Date: ${esc(inv.date)}</p>
    </div>
  </div>

  <div class="customer-addresses">
    <div class="shipping-address">
      <p class="subtitle-bold to-uppercase">Ship to</p>
      <p class="address-detail">
          ${shipTo}
      </p>
    </div>
    <div class="billing-address">
      <p class="subtitle-bold to-uppercase">Bill to</p>
      <p class="address-detail">
          ${billTo}
      </p>
    </div>
  </div>

  <hr>

  <div class="order-container">
    <div class="items-header">
      <p class="subtitle-bold to-uppercase col-desc">Items</p>
      <p class="subtitle-bold to-uppercase col-price text-align-right">Unit price</p>
      <p class="subtitle-bold to-uppercase col-qty text-align-right">Qty</p>
      <p class="subtitle-bold to-uppercase col-total text-align-right">Total</p>
    </div>
${lines}
  </div>

  <hr>

  <div class="totals">${totals}
  </div>


  <div class="legal">
    <p></p>
    <p>
      ${esc(inv.shop.name)} – ${esc(config.legal.line1())}<br>
      ${esc(config.legal.vat())} – ${esc(inv.shop.addressSummary)}
    </p>
  </div>

  <div class="footer">
    <p>Thank you for shopping with us!</p>
    <p>
      <strong>${esc(inv.shop.name)}</strong><br>
      ${esc(inv.shop.email)}<br>
      ${esc(inv.shop.domain)}
    </p>
  </div>
</div>

<style type="text/css">
${TEMPLATE_CSS}
</style>
</body>
</html>`;
}

// CSS du modèle Shopify, à l'identique.
export const TEMPLATE_CSS = `  body { font-size: 15px; }
  * { box-sizing: border-box; }

  .wrapper {
    width: 831px;
    margin: auto;
    padding: 4em;
    font-family: "Noto Sans", sans-serif;
    font-weight: 250;
  }

  .header { width: 100%; display: flex; flex-direction: row; align-items: flex-start; }
  .header p { margin: 0; }
  .shop-title { flex: 6; font-size: 1.9em; }
  .order-title { flex: 4; }

  .customer-addresses { width: 100%; display: inline-block; margin: 2em 0; }
  .address-detail { margin: 0.7em 0 0; line-height: 1.5; }
  .subtitle-bold { font-weight: bold; margin: 0; font-size: 0.85em; }
  .to-uppercase { text-transform: uppercase; }
  .text-align-right { text-align: right; }
  .shipping-address { float: left; min-width: 18em; max-width: 50%; }
  .billing-address { padding-left: 20em; min-width: 18em; }

  .order-container { padding: 0 0.7em; }

  .items-header {
    display: flex;
    margin-top: 1.4em;
    padding-left: calc(58px + 1.4em);
  }

  .flex-line-item {
    display: flex;
    flex-direction: row;
    align-items: center;
    margin: 1.4em 0;
    page-break-inside: avoid;
  }
  .flex-line-item p { margin: 0; line-height: 1.5; }
  .flex-line-item-img { margin-right: 1.4em; min-width: 58px; }

  .col-desc { flex: 5; }
  .col-price { flex: 2; }
  .col-qty { flex: 1; }
  .col-total { flex: 2; }

  .line-item-description-line { display: block; }
  .subdued { color: #666; }
  .strike { text-decoration: line-through; color: #999; font-size: 0.85em; }

  .totals { margin: 1.4em 0 0 auto; width: 50%; padding: 0 0.7em; }
  .totals-row { display: flex; justify-content: space-between; margin: 0.5em 0; }
  .totals-grand {
    font-weight: bold;
    border-top: 1px solid black;
    padding-top: 0.5em;
    margin-top: 0.8em;
  }


  .legal { margin-top: 3em; font-size: 0.8em; color: #555; line-height: 1.5; }
  .legal p { margin: 0 0 0.6em; }

  .footer { margin-top: 2em; text-align: center; line-height: 1.5; }
  .footer p { margin: 0 0 1.4em; }

  hr { height: 0.14em; border: none; background-color: black; margin: 0; }

  .aspect-ratio { position: relative; display: block; background: #fafbfc; padding: 0; }
  .aspect-ratio::before {
    z-index: 1;
    content: "";
    position: absolute;
    top: 0; right: 0; bottom: 0; left: 0;
    border: 1px solid rgba(195,207,216,0.3);
  }
  .aspect-ratio__content {
    position: absolute;
    max-width: 100%;
    max-height: 100%;
    display: block;
    top: 0; right: 0; bottom: 0; left: 0;
    margin: auto;
  }`;
