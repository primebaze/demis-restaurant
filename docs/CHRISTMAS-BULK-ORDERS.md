# Christmas bulk orders

Party packages (Cosy Christmas for Two up to Christmas Owambe) ordered on the website and
paid by card through Stripe Checkout, or taken by phone in admin. Delivered across London or
picked up from Cricklewood or Streatham Hill, with 24 hours' notice.

Everything the owner changes lives in the database and is edited in admin
(**Christmas orders > Packages and settings**): packages, prices, contents, photos, the days,
closed days, time windows and their limits, notice, delivery fee and area, pick-up branches,
alert emails, and the orders on/off switch. Nothing needs a code change for a new season.

| Part | File |
|---|---|
| Rules: fees, notice, London time, postcodes, kitchen totals, default settings, launch packages | `src/lib/bulk-orders.ts` |
| Database: settings, packages, availability, pricing an order, marking paid | `src/lib/bulk-orders-server.ts` |
| Postcode lookups (postcodes.io, free, no key) | `src/lib/postcodes.ts` |
| Stripe Checkout and refunds | `src/lib/bulk-stripe.ts` |
| Emails (customer confirmation with calendar invite, payment link, admin alert) | `src/lib/bulk-orders-email.ts` |
| Confirmation page asks Stripe directly if the webhook is slow | `src/lib/bulk-orders-sync.ts` |
| Website: packages, basket, checkout, confirmed, phone-order payment link | `src/app/bulk-orders/` |
| Public API: shop data, postcode quote, checkout | `src/app/api/bulk-orders/` |
| Stripe webhook (bulk orders have `metadata.type = "bulk_order"`) | `src/app/api/stripe/webhook/route.ts` |
| Admin: orders and kitchen list, one order, new phone order, packages and settings | `src/app/admin/bulk-orders/`, `src/app/api/admin/bulk-orders/` |
| Calendar ("+ New": table booking or Christmas order) and the dashboard Today list | `src/app/admin/calendar/`, `src/app/api/admin/calendar/`, `src/app/api/admin/dashboard/` |
| Database tables | `BulkPackage`, `BulkOrder` in `prisma/schema.prisma`; settings in `AppSetting` "bulk_settings" |
| Photos | `public/christmas/bulk/*.webp` |

## How an order works

1. The guest adds packages (the basket is kept in their browser) and opens checkout.
2. Checkout checks everything again on the server: prices from the database, the day and
   time (open, enough notice, not full), the postcode (Greater London, or the areas set in
   admin) and the delivery fee from the nearest branch.
3. The order is saved as **waiting for payment** and the guest goes to Stripe Checkout.
   It holds its place in the time window for 35 minutes.
4. When Stripe confirms the payment (webhook, or the confirmation page asking Stripe), the
   order becomes **New**, and the customer and the admin emails are sent once.
5. Unpaid checkouts are marked expired when Stripe says so.

Phone orders are **New** straight away. They're paid by a card link (`/bulk-orders/pay/XM-…`,
opens a fresh Stripe page each time, turns Paid by itself), marked paid in admin, or paid on
the day.

## Payment safety

- Opening a pay link again closes the previous Stripe page, so two tabs can't both take a payment.
- Cancelling an unpaid order closes its open Stripe page.
- If an extra payment still gets through (already paid, or the order was cancelled), it's
  refunded automatically and noted on the order (`recordBulkPayment` in `bulk-orders-sync.ts`).
- Only phone orders have a pay link. Email fields take one plain address (no commas or brackets).

## Delivery fee

Like Uber Direct: a base fee for the first mile, then a charge for each extra half mile
(defaults £5.00 and 75p). The distance is the straight line between the postcodes times
1.35 (`ROAD_FACTOR`), the usual allowance for London roads, from whichever branch is nearer.

## Checks

```bash
npm run test:bulk
npx tsc --noEmit
```

## Going live

1. `npx prisma db push` (adds `BulkPackage` and `BulkOrder`), then enable row level security
   on both tables in Supabase, like the other tables.
2. Stripe's webhook endpoint (`/api/stripe/webhook`) needs `checkout.session.completed` and
   `checkout.session.expired` (it already uses them for table bookings).
3. Check the settings in admin before switching orders on.
4. Next season: change the first and last day in admin. Orders are kept by date.
