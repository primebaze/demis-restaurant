import type { Metadata } from "next";
import { shopData } from "../data";
import { Checkout } from "./Checkout";

export const metadata: Metadata = {
  title: "Checkout | Christmas Bulk Orders",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function CheckoutPage(props: { searchParams: Promise<{ cancelled?: string }> }) {
  const searchParams = await props.searchParams;
  const data = await shopData();
  return <Checkout data={data} cancelled={searchParams.cancelled === "1"} />;
}
