import type { NextRequest } from "next/server";
import { config } from "@/lib/config";
import { verifyProxySignature } from "@/lib/proxy-auth";
import { findOrder, parseConfirmation, parseOrderNumber, saveInvoiceFields, type GqlOrder, type GqlShop } from "@/lib/order";
import { lookupPage, messagePage, orderPage } from "@/lib/page";
import { allowRequest, createDownloadToken, logChange, lookupAllowed, recordFailedLookup } from "@/lib/store";
import { normalizeVat, validateVat } from "@/lib/vat";
import { generatePdf, isLocked, pdfResponse } from "@/lib/service";

// Point d'entrée du proxy d'app : arte-collective.com/apps/invoice → /api/proxy

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const GENERIC_NOT_FOUND = "We couldn't find an order matching these details. Please check your order number and confirmation number.";
const TOO_MANY = "Too many attempts. Please wait a few minutes and try again.";

function liquid(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": "application/liquid; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}

function clientIp(req: NextRequest): string {
  // À vérifier en production : Shopify transmet l'IP du client dans X-Forwarded-For.
  return (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
}

async function readBody(req: NextRequest): Promise<URLSearchParams> {
  if (req.method !== "POST") return new URLSearchParams();
  const type = req.headers.get("content-type") || "";
  if (type.includes("application/x-www-form-urlencoded")) return new URLSearchParams(await req.text());
  if (type.includes("multipart/form-data")) {
    const fd = await req.formData();
    const p = new URLSearchParams();
    fd.forEach((v, k) => typeof v === "string" && p.append(k, v));
    return p;
  }
  return new URLSearchParams();
}

const clean = (v: string | null, max: number) =>
  (v ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

async function handle(req: NextRequest): Promise<Response> {
  const query = req.nextUrl.searchParams;
  if (!verifyProxySignature(query, config.apiSecret())) {
    return new Response("Forbidden", { status: 403 });
  }

  const ip = clientIp(req);
  if (!(await allowRequest(ip))) return liquid(messagePage("Download your invoice", TOO_MANY), 429);

  const body = await readBody(req);
  const get = (k: string) => body.get(k) ?? query.get(k);
  const action = body.get("action") || "view";
  const rawO = get("o");
  const rawC = get("c");

  // Pas de paramètres : formulaire de recherche.
  if (!rawO && !rawC) return liquid(lookupPage());

  const orderNumber = parseOrderNumber(rawO);
  const confirmation = parseConfirmation(rawC);
  if (!(await lookupAllowed(ip))) return liquid(lookupPage({ error: TOO_MANY }), 429);

  let found: { order: GqlOrder; shop: GqlShop } | null = null;
  if (orderNumber && confirmation) found = await findOrder(orderNumber, confirmation);
  if (!found) {
    await recordFailedLookup(ip);
    return liquid(lookupPage({ error: GENERIC_NOT_FOUND, orderNumber: clean(rawO, 12), confirmation: clean(rawC, 20) }));
  }
  const { order, shop } = found;

  if (order.cancelledAt) {
    return liquid(messagePage(`Order ${order.name}`, `This order was cancelled, so no invoice is available. Questions? Contact ${config.supportEmail()}.`));
  }

  if (action === "save") {
    const company = clean(body.get("company"), 100);
    const vatInput = clean(body.get("vat"), 30);
    if (isLocked(order)) {
      return liquid(orderPage(order, shop, confirmation!, { error: `These details can no longer be changed. Please contact ${config.supportEmail()}.` }));
    }
    const vat = normalizeVat(vatInput, order.billingAddress?.countryCodeV2);
    let vatValid = false;
    let checkedAt: string | null = null;
    let note: string | undefined;
    if (vat) {
      const check = await validateVat(vat);
      if (!check.ok) return liquid(orderPage(order, shop, confirmation!, { error: check.error, company, vat: vatInput }));
      vatValid = check.vatValid;
      checkedAt = check.checkedAt;
      note = check.note;
    }
    const before = { company: order.mfCompany?.value ?? "", vat_number: order.mfVat?.value ?? "" };
    await saveInvoiceFields(order.id, { company, vatNumber: vat, vatValid, vatCheckedAt: checkedAt });
    await logChange(order.id, { event: "update", ip, old: before, new: { company, vat_number: vat, vat_valid: vatValid, note } });

    const updated = await findOrder(orderNumber!, confirmation!);
    const ok = note === "vies-unavailable"
      ? "Details saved. (The EU VAT check service is unavailable right now; your number was saved as entered.)"
      : "Details saved.";
    return liquid(orderPage(updated?.order ?? order, shop, confirmation!, { ok }));
  }

  if (action === "download" && req.method === "POST") {
    if (config.pdfDelivery() === "proxy") {
      const { pdf, filename } = await generatePdf(order, shop);
      return pdfResponse(pdf, filename);
    }
    // Plan B : lien à usage unique (5 min) servi directement par Vercel.
    const base = config.publicUrl();
    if (!base) throw new Error("PUBLIC_URL manquant (PDF_DELIVERY=signed)");
    const token = await createDownloadToken({ orderNumber: orderNumber!, confirmation: confirmation! });
    return Response.redirect(`${base}/api/pdf?t=${token}`, 303);
  }

  return liquid(orderPage(order, shop, confirmation!));
}

async function safe(req: NextRequest): Promise<Response> {
  try {
    return await handle(req);
  } catch (err) {
    console.error("[invoice] proxy error", err);
    return liquid(messagePage("Download your invoice", `Something went wrong on our side. Please try again in a moment, or contact ${config.supportEmail()}.`), 500);
  }
}

export const GET = safe;
export const POST = safe;
