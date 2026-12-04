import type { Metadata } from "next";
import PublicShootPlan from "@/components/shoot-plans/PublicShootPlan";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Shoot plan | Demi’s",
  description:
    "Enter your collaborator PIN to edit the shoot plan shared with you.",
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: { index: false, follow: false, noimageindex: true },
  },
  referrer: "no-referrer",
  alternates: { canonical: null },
  openGraph: {
    title: "Demi’s shoot plan",
    description: "A PIN-protected shoot plan.",
    images: [],
  },
  twitter: {
    title: "Demi’s shoot plan",
    description: "A PIN-protected shoot plan.",
    images: [],
  },
};
export default async function PublicShootPage(
  props: {
    params: Promise<{ token: string }>;
  }
) {
  const params = await props.params;
  return <PublicShootPlan token={params.token} editable />;
}
