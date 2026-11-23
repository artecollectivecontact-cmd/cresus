import { hasEnv } from "./config";

// ---------------------------------------------------------------------------
// Audience Meta — qui voit la pub et qui achète (démographie).
// Meta Insights avec breakdowns : age, gender, region, publisher_platform.
// Donne, par segment : dépense, achats (si pixel), CA attribué, ROAS.
// Source : https://developers.facebook.com/docs/marketing-api/insights
// ---------------------------------------------------------------------------

const ENV = ["META_ACCESS_TOKEN", "META_AD_ACCOUNT_ID"];
const VERSION = process.env.META_API_VERSION || "v21.0";

interface Row {
  spend?: string;
  age?: string;
  gender?: string;
  region?: string;
  publisher_platform?: string;
  platform_position?: string;
  account_currency?: string;
  actions?: { action_type: string; value: string }[];
  action_values?: { action_type: string; value: string }[];
}

interface Segment {
  label: string;
  spend: number;
  purchases: number;
  revenue: number;
  roas: number | null;
  currency: string;
}

/** Somme les achats (toutes variantes "purchase") d'une liste d'actions. */
function sumPurchases(list?: { action_type: string; value: string }[]): number {
  if (!list) return 0;
  let n = 0;
  for (const a of list) {
    if (/purchase/i.test(a.action_type) && !/view|add_to_cart|initiate/i.test(a.action_type)) {
      n += Number(a.value) || 0;
    }
  }
  return n;
}

async function insights(breakdowns: string, since: string, until: string): Promise<Row[]> {
  const token = process.env.META_ACCESS_TOKEN!;
  const acct = process.env.META_AD_ACCOUNT_ID!;
  const url =
    `https://graph.facebook.com/${VERSION}/${acct}/insights` +
    `?fields=spend,account_currency,actions,action_values&level=account` +
    `&breakdowns=${encodeURIComponent(breakdowns)}` +
    `&time_range=${encodeURIComponent(JSON.stringify({ since, until }))}` +
    `&limit=500&access_token=${encodeURIComponent(token)}`;
  const rows: Row[] = [];
  let next: string | null = url;
  let guard = 0;
  while (next && guard++ < 20) {
    const res: Response = await fetch(next, { cache: "no-store" });
    if (!res.ok) throw new Error(`Meta HTTP ${res.status}`);
    const data = (await res.json()) as { data?: Row[]; paging?: { next?: string } };
    rows.push(...(data.data ?? []));
    next = data.paging?.next ?? null;
  }
  return rows;
}

/** Agrège des lignes Insights par clé de segment (label lisible). */
function group(rows: Row[], keyOf: (r: Row) => string): Segment[] {
  const map = new Map<string, Segment>();
  for (const r of rows) {
    const label = keyOf(r) || "—";
    const cur = map.get(label) || { label, spend: 0, purchases: 0, revenue: 0, roas: null, currency: r.account_currency || "USD" };
    cur.spend += Number(r.spend) || 0;
    cur.purchases += sumPurchases(r.actions);
    cur.revenue += sumPurchases(r.action_values); // action_values "purchase" = CA attribué
    map.set(label, cur);
  }
  const out = [...map.values()].map((s) => ({
    ...s,
    spend: Math.round(s.spend * 100) / 100,
    revenue: Math.round(s.revenue * 100) / 100,
    roas: s.spend > 0 ? Math.round((s.revenue / s.spend) * 100) / 100 : null,
  }));
  return out.sort((a, b) => b.spend - a.spend);
}

const GENDER_FR: Record<string, string> = { male: "Hommes", female: "Femmes", unknown: "Inconnu" };

export async function metaAudience(days = 30): Promise<{
  configured: boolean;
  period: { since: string; until: string };
  byAge: Segment[];
  byGender: Segment[];
  byAgeGender: Segment[];
  byRegion: Segment[];
  byPlatform: Segment[];
  note: string;
}> {
  const until = new Date().toISOString().slice(0, 10);
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  if (!hasEnv(ENV)) {
    return {
      configured: false,
      period: { since, until },
      byAge: [], byGender: [], byAgeGender: [], byRegion: [], byPlatform: [],
      note: "Meta non configuré (META_ACCESS_TOKEN / META_AD_ACCOUNT_ID).",
    };
  }
  // Un appel par dimension (Meta limite les combinaisons de breakdowns).
  const [ag, reg, plat] = await Promise.all([
    insights("age,gender", since, until),
    insights("region", since, until),
    insights("publisher_platform", since, until),
  ]);

  const byAgeGender = group(ag, (r) => `${r.age ?? "?"} · ${GENDER_FR[r.gender ?? ""] ?? r.gender ?? "?"}`);
  const byAge = group(ag, (r) => r.age ?? "?");
  const byGender = group(ag, (r) => GENDER_FR[r.gender ?? ""] ?? r.gender ?? "?");
  const byRegion = group(reg, (r) => r.region ?? "?").slice(0, 15);
  const byPlatform = group(plat, (r) => r.publisher_platform ?? "?");

  return {
    configured: true,
    period: { since, until },
    byAge,
    byGender,
    byAgeGender,
    byRegion,
    byPlatform,
    note: "Démographie des PUBS Meta (impressions/achats attribués par le pixel), pas un fichier client. Les achats/CA par segment dépendent du suivi des conversions.",
  };
}
