import type { NextRequest } from "next/server";
import { consumeDownloadToken } from "@/lib/store";
import { findOrder } from "@/lib/order";
import { generatePdf, pdfResponse } from "@/lib/service";

// Plan B : téléchargement direct depuis le domaine Vercel, via un jeton
// à usage unique (5 min) émis par /api/proxy.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(req: NextRequest): Promise<Response> {
  const text = (s: string, status: number) =>
    new Response(s, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } });
  try {
    const payload = await consumeDownloadToken(req.nextUrl.searchParams.get("t") || "");
    if (!payload) return text("This download link has expired. Please go back to the invoice page and click “Download invoice” again.", 410);
    const found = await findOrder(payload.orderNumber, payload.confirmation);
    if (!found || found.order.cancelledAt) return text("Invoice not available.", 404);
    const { pdf, filename } = await generatePdf(found.order, found.shop);
    return pdfResponse(pdf, filename);
  } catch (err) {
    console.error("[invoice] pdf error", err);
    return text("Something went wrong. Please try again in a moment.", 500);
  }
}
