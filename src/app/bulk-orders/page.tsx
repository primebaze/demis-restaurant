import type { Metadata } from "next";
import { BulkShop } from "./BulkShop";
import { shopData } from "./data";

export const metadata: Metadata = {
  title: "Christmas Bulk Orders | Party Food Delivery Across London",
  description:
    "Hosting Christmas? Order Demi's party packages for 2 to 25 people: jollof and fried rice, chicken, fish, puff puff, meat pies and more. Order 24 hours ahead, delivered across London or picked up from Cricklewood or Streatham Hill.",
  alternates: { canonical: "https://www.demisrestaurant.co.uk/bulk-orders" },
  openGraph: {
    title: "Christmas bulk orders at Demi's",
    description: "Party packages for 2 to 25 people. Delivered across London or picked up. Order 24 hours ahead.",
    url: "https://www.demisrestaurant.co.uk/bulk-orders",
    images: [{ url: "https://www.demisrestaurant.co.uk/christmas/bulk/owambe.webp" }],
  },
};

export const dynamic = "force-dynamic";

export default async function BulkOrdersPage(props: { searchParams: Promise<{ link?: string }> }) {
  const searchParams = await props.searchParams;
  const data = await shopData();
  return <BulkShop data={data} badLink={searchParams.link === "invalid"} />;
}
