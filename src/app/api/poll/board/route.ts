import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { pollBoard } from "@/lib/queries";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = await getDb();
  const payload = await pollBoard(db);
  return NextResponse.json(payload);
}
