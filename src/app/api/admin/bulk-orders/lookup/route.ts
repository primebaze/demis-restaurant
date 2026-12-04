import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/admin-auth";
export const dynamic = "force-dynamic";

/** GET ?phone=: a returning customer's name and email, from Guests and past Christmas orders. */
export async function GET(req: Request) {
  const { unauthorized } = await requireAdmin();
  if (unauthorized) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const digits = (new URL(req.url).searchParams.get("phone") || "").replace(/\D/g, "");
  if (digits.length < 7) return NextResponse.json({ match: null });
  const tail = digits.slice(-9); // ignores 0 / +44 at the start
  const [order, guests] = await Promise.all([
    prisma.bulkOrder.findFirst({ where: { phone: { contains: tail.slice(-6) } }, orderBy: { createdAt: "desc" }, select: { name: true, email: true, phone: true, postcode: true, address: true } }),
    prisma.guest.findMany({ where: { phone: { contains: tail.slice(-6) } }, take: 10, select: { name: true, email: true, phone: true } }),
  ]);
  const same = (p?: string | null) => (p || "").replace(/\D/g, "").endsWith(tail);
  if (order && same(order.phone)) return NextResponse.json({ match: order });
  const g = guests.find((x) => same(x.phone));
  return NextResponse.json({ match: g ? { name: g.name, email: g.email, phone: g.phone, postcode: "", address: "" } : null });
}
