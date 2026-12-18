import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createBooking } from "@/lib/create-booking";
import { rateLimit, getClientIp } from "@/lib/rate-limit";
export const dynamic = "force-dynamic";

// 10 booking requests per IP per minute
const BOOKING_RATE_LIMIT = { maxRequests: 10, windowMs: 60 * 1000 };


/** Convert 24h "13:30" → "1:30 PM" */
function formatTime24(t: string) {
  const [hh, mm] = t.split(":").map(Number);
  const ampm = hh >= 12 ? "PM" : "AM";
  const h12 = hh % 12 || 12;
  return `${h12}:${String(mm).padStart(2, "0")} ${ampm}`;
}

/**
 * POST /api/bookings — Create a new booking
 *
 * Body: { locationSlug, timeSlotId, date, time, partySize, name, email, phone?, notes?, addOnIds?, source? }
 */
export async function POST(req: Request) {
  try {
    // Rate limit check
    const ip = getClientIp(req);
    const limiter = rateLimit(`booking:${ip}`, BOOKING_RATE_LIMIT);
    if (!limiter.success) {
      return NextResponse.json(
        { error: "Too many requests. Please wait a moment and try again." },
        {
          status: 429,
          headers: {
            "Retry-After": String(Math.ceil(limiter.resetMs / 1000)),
          },
        }
      );
    }

    return createBooking(await req.json(), { admin: false });
  } catch (error) {
    console.error("Booking creation error:", error);
    return NextResponse.json({ error: "Failed to create booking" }, { status: 500 });
  }
}

/**
 * GET /api/bookings?code=DEM-4K7X&token=abc123 — Guest views their booking
 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const code = searchParams.get("code");
  const token = searchParams.get("token");

  if (!code || !token) {
    return NextResponse.json({ error: "Missing code or token" }, { status: 400 });
  }

  const booking = await prisma.booking.findUnique({
    where: { confirmationCode: code },
    include: {
      location: true,
      timeSlot: true,
      guest: true,
      addOns: { include: { addOn: true } },
    },
  });

  if (!booking || booking.managementToken !== token) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  return NextResponse.json({
    booking: {
      confirmationCode: booking.confirmationCode,
      location: booking.location.name,
      locationSlug: booking.location.slug,
      date: booking.date,
      time: booking.time,
      slot: formatTime24(booking.timeSlot.startTime),
      partySize: booking.partySize,
      status: booking.status,
      notes: booking.notes,
      guest: { name: booking.guest.name, email: booking.guest.email, phone: booking.guest.phone },
      depositAmountPence: booking.depositAmountPence,
      depositStatus: booking.depositStatus,
      addOns: booking.addOns.map((ba) => ({
        name: ba.addOn.name,
        pricePence: ba.addOn.pricePence,
        quantity: ba.quantity,
      })),
      createdAt: booking.createdAt,
    },
  });
}
