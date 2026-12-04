import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
import { readPackage } from "../shared";
export const dynamic = "force-dynamic";

/** PATCH: edit a package. Orders already taken keep the details they were sold with. */
export async function PATCH(req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const r = readPackage(await req.json().catch(() => ({})), false);
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 400 });
  const p = await prisma.bulkPackage.update({ where: { id: params.id }, data: r }).catch(() => null);
  if (!p) return NextResponse.json({ error: "Package not found" }, { status: 404 });
  return NextResponse.json({ package: p });
}

/** DELETE: only for packages never ordered; ordered ones can be hidden instead. */
export async function DELETE(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const orders = await prisma.bulkOrder.findMany({ select: { items: true } });
  const used = orders.some((o) => Array.isArray(o.items) && (o.items as { packageId?: string }[]).some((l) => l.packageId === params.id));
  if (used) return NextResponse.json({ error: "This package has orders, so it can't be deleted. Hide it instead." }, { status: 409 });
  await prisma.bulkPackage.delete({ where: { id: params.id } }).catch(() => null);
  return NextResponse.json({ ok: true });
}
