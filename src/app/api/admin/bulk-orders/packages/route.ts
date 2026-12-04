import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { listPackages } from "@/lib/bulk-orders-server";
import { readPackage } from "./shared";
export const dynamic = "force-dynamic";

/** POST: add a package (hidden until switched on). */
export async function POST(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const r = readPackage(await req.json().catch(() => ({})), true);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  const all = await listPackages();
  const p = await prisma.bulkPackage.create({ data: { name: r.name!, serves: r.serves!, pricePence: r.pricePence!, items: r.items ?? "", photo: r.photo ?? "", active: r.active ?? false, sortOrder: all.length } });
  return NextResponse.json({ package: p });
}

/** PATCH { order: [ids] }: save the display order. */
export async function PATCH(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.order) ? body.order.filter((x: unknown) => typeof x === "string") : [];
  await prisma.$transaction(ids.map((id, i) => prisma.bulkPackage.update({ where: { id }, data: { sortOrder: i } })));
  return NextResponse.json({ packages: await listPackages() });
}
