import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { pollHost } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = await getDb();
  const payload = await pollHost(db);
  return NextResponse.json(payload);
}
