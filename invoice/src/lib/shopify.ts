import { config, SHOPIFY_API_VERSION } from "./config";

// Client Admin GraphQL. Auth : SHOPIFY_ADMIN_TOKEN, ou client credentials
// (SHOPIFY_CLIENT_ID + secret) comme dans Crésus.

let tokenCache: { token: string; expiresAt: number } | null = null;

async function accessToken(): Promise<string> {
  if (config.adminToken()) return config.adminToken();
  const id = config.clientId();
  const secret = config.apiSecret();
  if (!config.shop() || !id || !secret) throw new Error("Shopify: configuration manquante");
  if (tokenCache && Date.now() < tokenCache.expiresAt - 5 * 60_000) return tokenCache.token;

  const res = await fetch(`https://${config.shop()}/admin/oauth/access_token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ client_id: id, client_secret: secret, grant_type: "client_credentials" }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Shopify token HTTP ${res.status}`);
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error("Shopify: réponse token sans access_token");
  tokenCache = { token: data.access_token, expiresAt: Date.now() + (data.expires_in ?? 86399) * 1000 };
  return tokenCache.token;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function gql<T>(query: string, variables: object = {}): Promise<T> {
  const token = await accessToken();
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(`https://${config.shop()}/admin/api/${SHOPIFY_API_VERSION}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables }),
      cache: "no-store",
    });
    if (res.status === 429) {
      await sleep(1500);
      continue;
    }
    if (!res.ok) throw new Error(`Shopify HTTP ${res.status}`);
    const json = (await res.json()) as { data?: T; errors?: unknown };
    if (json.errors && JSON.stringify(json.errors).includes("THROTTLED")) {
      await sleep(1500);
      continue;
    }
    if (json.errors) throw new Error(`Shopify GraphQL: ${JSON.stringify(json.errors).slice(0, 500)}`);
    return json.data as T;
  }
  throw new Error("Shopify: throttling persistant");
}
