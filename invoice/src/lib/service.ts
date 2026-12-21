import type { GqlOrder, GqlShop } from "./order";
import { markIssued } from "./order";
import { buildInvoice, invoiceFilename } from "./invoice";
import { renderInvoiceHtml } from "./render";
import { htmlToPdf } from "./pdf";
import { logChange } from "./store";

export const isLocked = (o: GqlOrder) => !!o.mfIssuedAt?.value;
export const hasCompanyData = (o: GqlOrder) => !!(o.mfCompany?.value?.trim() || o.mfVat?.value?.trim());

/**
 * Génère le PDF. Si la facture porte une société / un n° de TVA, le premier
 * téléchargement fige ces champs (metafield issued_at).
 */
export async function generatePdf(order: GqlOrder, shop: GqlShop): Promise<{ pdf: Buffer; filename: string }> {
  const inv = buildInvoice(order, shop);
  const pdf = await htmlToPdf(renderInvoiceHtml(inv));
  if (hasCompanyData(order) && !isLocked(order)) {
    const at = new Date().toISOString();
    await markIssued(order.id, at);
    await logChange(order.id, { event: "issued", company: inv.billToCompany, vat_number: inv.vatNumber });
  }
  return { pdf, filename: invoiceFilename(inv) };
}

export function pdfResponse(pdf: Buffer, filename: string): Response {
  const ascii = filename.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\x20-\x7E]/g, "_").replace(/"/g, "");
  return new Response(new Uint8Array(pdf), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
      "Content-Length": String(pdf.length),
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
