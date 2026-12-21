// Génère un PDF d'exemple à partir des commandes de test (sans Shopify).
// Usage : CHROME_EXECUTABLE_PATH=/chemin/chrome npm run sample -- [6928|6998] [sortie.pdf]
import fs from "node:fs";
import { buildInvoice, invoiceFilename } from "../src/lib/invoice";
import { renderInvoiceHtml } from "../src/lib/render";
import { htmlToPdf } from "../src/lib/pdf";
import { order6928, order6998, shop } from "../test/fixtures";

const which = process.argv[2] || "6928";
const order = which === "6998" ? order6998 : { ...order6928, mfCompany: { value: "ACME GmbH" }, mfVat: { value: "DE123456789" } };
const inv = buildInvoice(order, shop);
const html = renderInvoiceHtml(inv);
const out = process.argv[3] || invoiceFilename(inv);
htmlToPdf(html).then((pdf) => {
  fs.writeFileSync(out, pdf);
  fs.writeFileSync(out.replace(/\.pdf$/, ".html"), html);
  console.log(`OK → ${out} (${pdf.length} octets)`);
});
