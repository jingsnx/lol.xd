import { createHash, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { getTierList, hasBlobStore, isTierLists, saveTierLists } from "@/lib/tier-list";

/** The tier list for ?region=na&rank=emerald%2B, or null if there is none yet. */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  return Response.json(await getTierList(searchParams.get("region"), searchParams.get("rank")));
}

/** Called by the crawler when it's done, with every tier list. */
export async function PUT(request: NextRequest) {
  const token = process.env.SITE_UPDATE_TOKEN;
  if (!token || !hasBlobStore()) {
    return Response.json({ error: "Updates aren't set up" }, { status: 503 });
  }
  if (!isEqual(request.headers.get("authorization") ?? "", `Bearer ${token}`)) {
    return Response.json({ error: "Wrong token" }, { status: 401 });
  }

  const lists: unknown = await request.json().catch(() => null);
  if (!isTierLists(lists)) {
    return Response.json({ error: "Not a list of tier lists" }, { status: 400 });
  }
  await saveTierLists(lists);
  return Response.json({ saved: lists.length });
}

/** Takes the same time wherever they differ. Hashed, since the lengths have to match. */
function isEqual(a: string, b: string) {
  const hash = (text: string) => createHash("sha256").update(text).digest();
  return timingSafeEqual(hash(a), hash(b));
}
