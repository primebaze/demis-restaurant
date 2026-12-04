import { NextResponse } from "next/server";
import { getBulkSettings, parseBasket, priceBasket, quoteDelivery, OrderError } from "@/lib/bulk-orders-server";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
export const dynamic = "force-dynamic";

const QUOTE_LIMIT = { maxRequests: 40, windowMs: 10 * 60 * 1000 };

/** POST { postcode, basket }: is it in the delivery area, how far, and the delivery fee. */
export async function POST(req: Request) {
  const limit = rateLimit(`bulk-quote:${getClientIp(req)}`, QUOTE_LIMIT);
  if (!limit.success) return NextResponse.json({ error: "Too many postcode checks. Please wait a minute and try again." }, { status: 429 });
  const body = await req.json().catch(() => ({}));
  try {
    const s = await getBulkSettings();
    const basket = parseBasket(body.basket);
    const subtotal = basket.length ? (await priceBasket(basket)).subtotalPence : 0;
    const q = await quoteDelivery(String(body.postcode || ""), s, subtotal);
    return NextResponse.json({ ok: true, postcode: q.postcode, outcode: q.outcode, miles: q.miles, branchName: q.branchName, feePence: q.feePence });
  } catch (e) {
    if (e instanceof OrderError) return NextResponse.json({ ok: false, error: e.message }, { status: e.status });
    console.error("[Bulk orders] quote failed", e);
    return NextResponse.json({ ok: false, error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
