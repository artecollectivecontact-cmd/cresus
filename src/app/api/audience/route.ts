import { NextResponse } from "next/server";
import { metaAudience } from "@/lib/audience";

// Démographie Meta (âge, sexe, région, plateforme). Protégé par le middleware.
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET() {
  try {
    return NextResponse.json(await metaAudience(30));
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
