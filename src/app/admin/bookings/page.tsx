import { redirect } from "next/navigation";

// Table bookings now live on the Booking calendar (one calendar for everything).
export default function TableBookingsMoved() {
  redirect("/admin/calendar");
}
