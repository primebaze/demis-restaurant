import { NextResponse } from "next/server";
import { readdirSync } from "node:fs";
import path from "node:path";
import { requireAdmin } from "@/lib/admin-auth";
import { getBulkSettings, saveBulkSettings, listPackages } from "@/lib/bulk-orders-server";
export const dynamic = "force-dynamic";

/** Photos staff can pick for a package: everything in public/christmas/bulk. */
function photoChoices(): string[] {
  try {
    return readdirSync(path.join(process.cwd(), "public", "christmas", "bulk"))
      .filter((f) => /\.(webp|jpe?g|png)$/i.test(f))
      .map((f) => `/christmas/bulk/${f}`);
  } catch {
    return [];
  }
}

export async function GET() {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const [settings, packages] = await Promise.all([getBulkSettings(), listPackages()]);
  return NextResponse.json({ settings, packages, photos: photoChoices(), defaultAlertEmail: process.env.ADMIN_NOTIFICATION_EMAIL || "bookings@demisrestaurant.co.uk" });
}

/** PUT: the whole settings object (it's checked and tidied before saving). */
export async function PUT(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Nothing to save" }, { status: 400 });
  const settings = await saveBulkSettings(body);
  return NextResponse.json({ settings });
}
