import crypto from "node:crypto";
import { Redis } from "@upstash/redis";
import { Ratelimit } from "@upstash/ratelimit";

// Upstash Redis : limitation de débit, journal des modifications, jetons de
// téléchargement (plan B). Sans UPSTASH_* (dev local), repli en mémoire.

const hasUpstash = !!(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
const redis = hasUpstash ? Redis.fromEnv() : null;
if (!hasUpstash && process.env.VERCEL) console.warn("[invoice] UPSTASH_* absent : stockage en mémoire (non persistant)");

const mem = new Map<string, { v: string; exp: number }>();

function limiter(prefix: string, tokens: number, window: `${number} m`) {
  if (!redis) return null;
  return new Ratelimit({ redis, prefix, limiter: Ratelimit.slidingWindow(tokens, window), analytics: false });
}

// 10 tentatives de recherche échouées par IP / 10 min (anti-énumération),
// 60 requêtes au total par IP / 10 min.
const failLimiter = limiter("invoice:rl:fail", 10, "10 m");
const reqLimiter = limiter("invoice:rl:req", 60, "10 m");

const memCounters = new Map<string, number[]>();
function memLimit(key: string, max: number, windowMs: number, consume: boolean): boolean {
  const now = Date.now();
  const hits = (memCounters.get(key) ?? []).filter((t) => now - t < windowMs);
  if (consume) hits.push(now);
  memCounters.set(key, hits);
  return hits.length <= max;
}

/** Vrai si l'IP peut encore faire une requête (consomme 1 jeton). */
export async function allowRequest(ip: string): Promise<boolean> {
  if (reqLimiter) return (await reqLimiter.limit(ip)).success;
  return memLimit(`req:${ip}`, 60, 600_000, true);
}

/** Vrai si l'IP n'a pas épuisé ses tentatives échouées (ne consomme rien). */
export async function lookupAllowed(ip: string): Promise<boolean> {
  if (failLimiter) return (await failLimiter.getRemaining(ip)).remaining > 0;
  return memLimit(`fail:${ip}`, 9, 600_000, false);
}

/** Enregistre une tentative de recherche échouée. */
export async function recordFailedLookup(ip: string): Promise<void> {
  if (failLimiter) await failLimiter.limit(ip);
  else memLimit(`fail:${ip}`, 10, 600_000, true);
}

/** Journal des modifications société / TVA : invoice:log:<orderId>. */
export async function logChange(orderId: string, entry: Record<string, unknown>): Promise<void> {
  const key = `invoice:log:${orderId.split("/").pop()}`;
  const line = JSON.stringify({ at: new Date().toISOString(), ...entry });
  if (redis) await redis.rpush(key, line);
  else console.log("[invoice:log]", key, line);
}

/** Plan B : jeton de téléchargement à usage unique (5 min). */
export async function createDownloadToken(payload: { orderNumber: string; confirmation: string }): Promise<string> {
  const token = crypto.randomBytes(24).toString("base64url");
  const value = JSON.stringify(payload);
  if (redis) await redis.set(`invoice:dl:${token}`, value, { ex: 300 });
  else mem.set(token, { v: value, exp: Date.now() + 300_000 });
  return token;
}

export async function consumeDownloadToken(token: string): Promise<{ orderNumber: string; confirmation: string } | null> {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  let raw: unknown = null;
  if (redis) raw = await redis.getdel(`invoice:dl:${token}`);
  else {
    const e = mem.get(token);
    mem.delete(token);
    raw = e && e.exp > Date.now() ? e.v : null;
  }
  if (!raw) return null;
  return typeof raw === "string" ? JSON.parse(raw) : (raw as { orderNumber: string; confirmation: string });
}
