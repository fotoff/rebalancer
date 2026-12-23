import { NextResponse } from "next/server";
import { readAutomation } from "@/lib/automation";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json(readAutomation());
}
