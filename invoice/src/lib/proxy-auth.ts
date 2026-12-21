import crypto from "node:crypto";

// Vérification de la signature du proxy d'app Shopify.
// https://shopify.dev/docs/apps/build/online-store/app-proxies/authenticate-app-proxies
// Paramètres de la query (sauf `signature`) triés, "clé=valeur" (valeurs multiples
// jointes par ","), concaténés sans séparateur, HMAC-SHA256 hex avec le secret de l'app.

export function verifyProxySignature(params: URLSearchParams, secret: string, now = Date.now()): boolean {
  const signature = params.get("signature");
  if (!secret || !signature) return false;

  const grouped = new Map<string, string[]>();
  for (const [k, v] of params) {
    if (k === "signature") continue;
    grouped.set(k, [...(grouped.get(k) ?? []), v]);
  }
  const message = [...grouped.keys()]
    .sort()
    .map((k) => `${k}=${grouped.get(k)!.join(",")}`)
    .join("");
  const expected = crypto.createHmac("sha256", secret).update(message).digest("hex");

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;

  // Shopify signe chaque requête au moment où elle passe : on refuse les signatures anciennes (rejeu).
  const ts = Number(params.get("timestamp"));
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > 15 * 60) return false;
  return true;
}

export function signProxyParams(params: Record<string, string>, secret: string): string {
  const message = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join("");
  return crypto.createHmac("sha256", secret).update(message).digest("hex");
}
