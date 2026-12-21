import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { signProxyParams, verifyProxySignature } from "../src/lib/proxy-auth";
import { normalizeVat, validateVat } from "../src/lib/vat";
import { order6928, shop } from "./fixtures";
import type { GqlOrder } from "../src/lib/order";

const SECRET = "test-secret";
process.env.SHOPIFY_SHOP = "test.myshopify.com";
process.env.SHOPIFY_ADMIN_TOKEN = "shpat_test";
process.env.SHOPIFY_API_SECRET = SECRET;
process.env.PDF_DELIVERY = "proxy";

vi.mock("../src/lib/pdf", () => ({ htmlToPdf: vi.fn(async () => Buffer.from("%PDF-1.4 fake")) }));

// Faux Admin API : une commande en mémoire, metafields modifiables.
let current: GqlOrder;
const calls: { query: string; variables: any }[] = [];
let viesValid: boolean | "down" = true;

function mockFetch() {
  return vi.fn(async (url: string, init: any) => {
    if (String(url).includes("ec.europa.eu")) {
      if (viesValid === "down") return new Response("", { status: 503 });
      return Response.json({ valid: viesValid, userError: viesValid ? "VALID" : "INVALID" });
    }
    const { query, variables } = JSON.parse(init.body);
    calls.push({ query, variables });
    if (query.includes("FindOrder")) {
      const nodes = variables.q === `name:${current.name}` ? [current] : [];
      return Response.json({ data: { orders: { nodes }, shop } });
    }
    if (query.includes("metafieldsSet")) {
      for (const m of variables.m) {
        const v = { value: m.value };
        if (m.key === "company") current.mfCompany = v;
        if (m.key === "vat_number") current.mfVat = v;
        if (m.key === "vat_valid") current.mfVatValid = v;
        if (m.key === "issued_at") current.mfIssuedAt = v;
      }
      return Response.json({ data: { metafieldsSet: { userErrors: [] } } });
    }
    if (query.includes("metafieldsDelete")) {
      for (const m of variables.m) {
        if (m.key === "company") current.mfCompany = null;
        if (m.key === "vat_number") current.mfVat = null;
      }
      return Response.json({ data: { metafieldsDelete: { userErrors: [] } } });
    }
    throw new Error("unexpected query");
  });
}

function signedUrl(extra: Record<string, string> = {}) {
  const params: Record<string, string> = {
    shop: "test.myshopify.com",
    path_prefix: "/apps/invoice",
    timestamp: String(Math.floor(Date.now() / 1000)),
    logged_in_customer_id: "",
    ...extra,
  };
  const signature = signProxyParams(params, SECRET);
  return `https://x.vercel.app/api/proxy?${new URLSearchParams({ ...params, signature })}`;
}

const req = (url: string, form?: Record<string, string>, ip = "1.2.3.4") =>
  new NextRequest(url, {
    method: form ? "POST" : "GET",
    headers: { "x-forwarded-for": ip, ...(form ? { "content-type": "application/x-www-form-urlencoded" } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined,
  });

let route: typeof import("../src/app/api/proxy/route");

beforeEach(async () => {
  current = structuredClone(order6928);
  calls.length = 0;
  viesValid = true;
  vi.stubGlobal("fetch", mockFetch());
  route = await import("../src/app/api/proxy/route");
});

describe("signature du proxy", () => {
  it("accepte une signature valide, refuse le reste", () => {
    const u = new URL(signedUrl({ o: "6928" }));
    expect(verifyProxySignature(u.searchParams, SECRET)).toBe(true);
    u.searchParams.set("o", "6929");
    expect(verifyProxySignature(u.searchParams, SECRET)).toBe(false);
    expect(verifyProxySignature(new URLSearchParams("a=1"), SECRET)).toBe(false);
  });
  it("refuse une requête non signée (403)", async () => {
    const res = await route.GET(req("https://x.vercel.app/api/proxy?o=6928&c=4X51FFFG0"));
    expect(res.status).toBe(403);
  });
});

describe("parcours client", () => {
  it("sans paramètres : formulaire en application/liquid", async () => {
    const res = await route.GET(req(signedUrl()));
    expect(res.headers.get("content-type")).toContain("application/liquid");
    expect(await res.text()).toContain("Find my order");
  });

  it("lien du mail : page commande", async () => {
    const res = await route.GET(req(signedUrl({ o: "6928", c: "4x51fffg0" }), undefined, "9.9.9.1"));
    const html = await res.text();
    expect(html).toContain("Order #6928");
    expect(html).toContain("€105,90");
    expect(html).toContain("Download invoice (PDF)");
  });

  it("mauvaise paire : message générique, puis blocage après 10 échecs", async () => {
    const ip = "6.6.6.6";
    for (let i = 0; i < 10; i++) {
      const html = await (await route.POST(req(signedUrl(), { action: "lookup", o: "6928", c: `WRONG${i}` }, ip))).text();
      expect(html).toContain("couldn&#39;t find an order");
    }
    const res = await route.POST(req(signedUrl(), { action: "lookup", o: "6928", c: "4X51FFFG0" }, ip));
    expect(res.status).toBe(429);
  });

  it("les données utilisateur ne sont jamais interprétées comme du Liquid", async () => {
    const html = await (await route.POST(req(signedUrl(), { action: "lookup", o: "1", c: "{{shop.x}}" }, "7.7.7.7"))).text();
    expect(html).not.toContain("{{");
  });

  it("enregistre société + TVA (normalisée, VIES ok), puis verrouille au téléchargement", async () => {
    const ip = "5.5.5.5";
    let html = await (await route.POST(req(signedUrl(), { action: "save", o: "6928", c: "4X51FFFG0", company: "ACME GmbH", vat: "de 123 456 789" }, ip))).text();
    expect(html).toContain("Details saved.");
    expect(current.mfVat?.value).toBe("DE123456789");
    expect(current.mfVatValid?.value).toBe("true");

    const res = await route.POST(req(signedUrl(), { action: "download", o: "6928", c: "4X51FFFG0" }, ip));
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toContain('filename="Invoice Order #6928 Max Mustermann.pdf"');
    expect(current.mfIssuedAt).not.toBeNull();

    html = await (await route.POST(req(signedUrl(), { action: "save", o: "6928", c: "4X51FFFG0", company: "Other", vat: "" }, ip))).text();
    expect(html).toContain("can no longer be changed");
    expect(current.mfCompany?.value).toBe("ACME GmbH");
  });

  it("téléchargement sans société : pas de verrouillage", async () => {
    await route.POST(req(signedUrl(), { action: "download", o: "6928", c: "4X51FFFG0" }, "4.4.4.4"));
    expect(current.mfIssuedAt).toBeNull();
  });

  it("VIES indisponible : enregistré avec vat_valid=false ; numéro invalide : refusé", async () => {
    viesValid = "down";
    await route.POST(req(signedUrl(), { action: "save", o: "6928", c: "4X51FFFG0", company: "", vat: "DE123456789" }, "3.3.3.3"));
    expect(current.mfVatValid?.value).toBe("false");

    viesValid = false;
    const html = await (await route.POST(req(signedUrl(), { action: "save", o: "6928", c: "4X51FFFG0", company: "", vat: "DE999999999" }, "3.3.3.3"))).text();
    expect(html).toContain("isn&#39;t registered");
    expect(current.mfVat?.value).toBe("DE123456789");
  });

  it("commande annulée : pas de facture", async () => {
    current.cancelledAt = "2026-11-28T00:00:00Z";
    const html = await (await route.GET(req(signedUrl({ o: "6928", c: "4X51FFFG0" }), undefined, "2.2.2.2"))).text();
    expect(html).toContain("was cancelled");
  });
});

describe("TVA", () => {
  it("normalise", () => {
    expect(normalizeVat(" it 123.456-789 01 ")).toBe("IT12345678901");
    expect(normalizeVat("12345678901", "IT")).toBe("IT12345678901");
    expect(normalizeVat("123456789", "GR")).toBe("EL123456789");
    expect(normalizeVat("GR123456789")).toBe("EL123456789");
  });
  it("UK : format seulement", async () => {
    expect(await validateVat("GB123456789")).toMatchObject({ ok: true, vatValid: false });
    expect((await validateVat("GB12")).ok).toBe(false);
  });
  it("format pays", async () => {
    expect((await validateVat("IT1234")).ok).toBe(false);
  });
});
