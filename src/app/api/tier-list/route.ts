import type { NextRequest } from "next/server";
import { getTierList } from "@/lib/tier-list";

/** The tier list for ?region=na&rank=emerald%2B, or null if there is none yet. */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  return Response.json(
    await getTierList(searchParams.get("region"), searchParams.get("rank")),
  );
}
