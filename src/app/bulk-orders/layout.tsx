import { Inter } from "next/font/google";

// The Christmas bulk order pages use Inter (chosen for these pages only); the rest of the site keeps its fonts.
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export default function BulkOrdersLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${inter.variable} ${inter.className} min-h-screen bg-ink-900 text-white [font-variant-numeric:lining-nums]`}>{children}</div>;
}
