import type { Metadata } from "next";
import Image from "next/image";
import { Check } from "lucide-react";
import { ChristmasBooking } from "./ChristmasBooking";
import { FeastSlider } from "../sunday-feast/FeastSlider";
import { XMAS_PRICE, XMAS_START, XMAS_END, XMAS_BRANCHES, XMAS_DATE, prettyDate } from "@/lib/christmas-eve";

export const metadata: Metadata = {
  title: "Christmas Eve Feast | Cricklewood & Streatham Hill",
  description: `Christmas Eve at Demi's: three courses brought to your table to share, £${XMAS_PRICE} per person, with a winter warmer each. Cricklewood and Streatham Hill, ${XMAS_START} to ${XMAS_END}.`,
  alternates: { canonical: "https://www.demisrestaurant.co.uk/christmas-eve" },
  openGraph: {
    title: "Christmas Eve Feast at Demi's",
    description: `A three course feast to share. £${XMAS_PRICE} per person.`,
    url: "https://www.demisrestaurant.co.uk/christmas-eve",
    images: [{ url: "https://www.demisrestaurant.co.uk/christmas/hero.webp" }],
  },
};

export const dynamic = "force-dynamic";

// The menu: the Sunday Feast's, as printed on its card.
const APPETISERS = ["Puff Puff", "Meat Pie", "Fish Roll"];

const STARTERS = [
  { name: "Pepper Soup", note: "A fiery, aromatic spiced broth with goat meat or fish." },
  { name: "Moi Moi (V)", note: "Silky steamed bean pudding with sweet peppers and onion." },
  { name: "House Salad", note: "Crisp, fresh garden leaves with our house dressing." },
];

const FEAST = [
  { name: "Whole Rotisserie Chicken", note: "Rubbed in our house spice blend and slow-roasted until golden." },
  { name: "Whole Grilled Fish", note: "Peppered, spiced and grilled until the skin crackles and the flesh falls off the bone." },
];

const WARMERS = [
  { name: "Mulled Wine", price: "3.25" },
  { name: "Ginger Tea", price: "2.50" },
  { name: "Mint Tea", price: "2.50" },
];

const DEAL_POINTS = ["Three courses to share", "Whole chicken and whole fish", "One winter warmer each"];

// The table, shot by shot (the Sunday Feast photos: the same dishes).
const SLIDES = [
  { src: "/feast/oct-10.webp", alt: "Puff puff, moi moi and pepper sauce on the table", caption: "Puff puff & moi moi" },
  { src: "/feast/oct-12.webp", alt: "Pepper soup, house salad, jollof rice and plantain", caption: "Pepper soup & party jollof" },
  { src: "/feast/oct-20.webp", alt: "Whole rotisserie chicken on a bed of salad", caption: "Whole rotisserie chicken" },
  { src: "/feast/oct-49.webp", alt: "Rotisserie chicken with jollof rice and fried plantain", caption: "Chicken, jollof & plantain" },
  { src: "/feast/oct-11.webp", alt: "Rotisserie chicken in pepper sauce with moi moi on the side", caption: "Chicken in pepper sauce" },
  { src: "/feast/oct-13.webp", alt: "House salad, jollof rice and fried plantain", caption: "House salad & jollof" },
];

const card = "rounded-2xl border border-white/[0.06] bg-ink-950";
const label = "text-[11px] font-semibold tracking-[0.2em] uppercase text-gold-300/70";

/** One course of the menu. */
function Course({ no, title, children }: { no: string; title: string; children: React.ReactNode }) {
  return (
    <div className="py-8 first:pt-0 last:pb-0 border-b border-white/[0.06] last:border-0">
      <div className="flex items-baseline gap-3 mb-5">
        <span className="text-xs font-semibold text-gold-300 tabular-nums">{no}</span>
        <h3 className="text-xl font-bold text-white">{title}</h3>
      </div>
      {children}
    </div>
  );
}

export default function ChristmasEvePage() {
  const day = prettyDate(XMAS_DATE); // "Thursday 24 December"
  const hours = `${XMAS_START} to ${XMAS_END}`;
  return (
    <div className="min-h-screen bg-ink-900 pb-24">
      {/* ── Hero: the photo fills a phone screen; on a computer it sits beside the title, so the portrait isn't cropped. ── */}
      <section className="relative lg:mx-auto lg:grid lg:max-w-6xl lg:grid-cols-[1fr_400px] lg:items-center lg:gap-14 lg:px-6 lg:pb-14 lg:pt-32">
        <div className="absolute inset-0 lg:relative lg:inset-auto lg:order-2 lg:aspect-[2/3] lg:overflow-hidden lg:rounded-3xl">
          <Image
            src="/christmas/hero.webp"
            alt="A Christmas Eve table at Demi's: rotisserie chicken, jollof rice, pepper soup, moi moi and grilled fish"
            fill
            priority
            sizes="(min-width: 1024px) 400px, 100vw"
            className="object-cover object-[center_30%]"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-black/30 to-ink-900 lg:hidden" />
        </div>
        <div className="relative flex min-h-[80vh] flex-col justify-end px-6 pb-24 text-center lg:order-1 lg:min-h-0 lg:p-0 lg:text-left">
          <p className="text-xs uppercase tracking-[0.35em] text-gold-300 font-semibold mb-5">{day}</p>
          <h1 className="text-5xl sm:text-6xl lg:text-7xl font-semibold text-white font-[family-name:var(--font-display)] leading-[1.02]">
            Christmas Eve Feast
          </h1>
          <p className="mt-4 text-base text-stone-300">A three course feast to share</p>
          <p className="mt-1.5 text-sm text-stone-400">{hours} · Cricklewood &amp; Streatham Hill</p>
          <div className="mt-7 flex items-center justify-center gap-2.5 flex-wrap lg:justify-start">
            <span className="rounded-full bg-gold-300 px-4 py-2 text-[13px] font-semibold text-ink-900">£{XMAS_PRICE} per person</span>
            <a href="#book" className="hidden rounded-full border border-white/20 px-4 py-2 text-[13px] font-semibold text-white transition hover:border-white/40 lg:inline-block">
              Book a table
            </a>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-6 -mt-12 lg:mt-0 relative">
        <FeastSlider photos={SLIDES} />

        {/* No items-start: the booking column must stretch to the row height, or the sticky card inside it has no travel. */}
        <div className="mt-8 grid lg:grid-cols-[1fr_400px] gap-8 lg:gap-12">
          <div className="space-y-8 order-2 lg:order-1">
            {/* The deal */}
            <section className={`${card} overflow-hidden sm:grid sm:grid-cols-[0.95fr_1.05fr]`}>
              <div className="relative aspect-[16/10] sm:aspect-auto sm:min-h-[340px]">
                <Image
                  src="/feast/oct-14.webp"
                  alt="The whole feast laid out on one table"
                  fill
                  sizes="(min-width: 1024px) 320px, (min-width: 640px) 45vw, 100vw"
                  className="object-cover"
                />
              </div>
              <div className="p-7 sm:p-9">
                <p className={label}>Christmas Eve Feast</p>
                <p className="mt-4 flex items-baseline gap-2.5">
                  <span className="text-6xl leading-none text-gold-300 font-[family-name:var(--font-display)]">£{XMAS_PRICE}</span>
                  <span className="text-sm text-stone-400">per person</span>
                </p>
                <p className="mt-4 text-[15px] text-stone-300 leading-relaxed">
                  Three courses brought to your table to share, with a winter warmer each.
                </p>
                <ul className="mt-6 space-y-2.5 border-t border-white/[0.06] pt-6">
                  {DEAL_POINTS.map((v) => (
                    <li key={v} className="flex items-center gap-3 text-[14px] text-stone-200">
                      <Check className="h-4 w-4 shrink-0 text-gold-300" strokeWidth={1.75} aria-hidden />
                      {v}
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            {/* The menu */}
            <section className={`${card} p-8 sm:p-10`}>
              <p className={`${label} mb-2`}>The menu</p>
              <h2 className="text-2xl font-bold text-white">Three courses, all to share</h2>

              <Course no="01" title="Appetisers">
                <div className="flex flex-wrap gap-2.5">
                  {APPETISERS.map((a) => (
                    <span key={a} className="rounded-full border border-white/[0.09] px-4 py-2 text-[14px] font-medium text-stone-200">{a}</span>
                  ))}
                </div>
              </Course>

              <Course no="02" title="Starters">
                <ul className="space-y-5">
                  {STARTERS.map((d) => (
                    <li key={d.name}>
                      <p className="text-[15px] font-semibold text-white">{d.name}</p>
                      <p className="mt-0.5 text-[14px] text-stone-400 leading-relaxed">{d.note}</p>
                    </li>
                  ))}
                </ul>
              </Course>

              <Course no="03" title="The Feast">
                <ul className="space-y-5">
                  {FEAST.map((d) => (
                    <li key={d.name}>
                      <p className="text-[15px] font-semibold text-white">{d.name}</p>
                      <p className="mt-0.5 text-[14px] text-stone-400 leading-relaxed">{d.note}</p>
                    </li>
                  ))}
                </ul>
                <p className="mt-6 pt-5 border-t border-white/[0.06] text-[14px] font-semibold text-gold-300">
                  Both served with smoky party jollof rice &amp; sweet fried plantain
                </p>
              </Course>
            </section>

            {/* Winter warmers */}
            <section className={`${card} p-8 sm:p-10`}>
              <p className={`${label} mb-2`}>One cup included</p>
              <h2 className="text-2xl font-bold text-white mb-6">Winter warmers</h2>
              <ul className="divide-y divide-white/[0.06]">
                {WARMERS.map((w) => (
                  <li key={w.name} className="flex items-baseline justify-between py-3 first:pt-0 last:pb-0">
                    <span className="text-[15px] text-stone-200">{w.name}</span>
                    <span className="text-[15px] text-stone-400 tabular-nums">£{w.price}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-5 text-xs text-stone-500">The feast includes one cup of any winter warmer drink.</p>
            </section>

            {/* Details */}
            <section className={`${card} p-8 sm:p-10`}>
              <div className="grid sm:grid-cols-3 gap-6">
                {[
                  { k: "When", v: [day, hours] },
                  { k: "Where", v: [`${XMAS_BRANCHES.cricklewood.name} or ${XMAS_BRANCHES.streatham.name}`, XMAS_BRANCHES.cricklewood.address, XMAS_BRANCHES.streatham.address] },
                  { k: "Price", v: [`£${XMAS_PRICE} per person`, "Free to reserve, pay on the night"] },
                ].map((d) => (
                  <div key={d.k}>
                    <p className="text-[10px] uppercase tracking-[0.2em] text-gold-300/70 mb-2">{d.k}</p>
                    {d.v.map((line, i) => (
                      <p key={i} className={i === 0 ? "text-sm text-white" : "text-xs text-stone-500 mt-0.5"}>{line}</p>
                    ))}
                  </div>
                ))}
              </div>
              <p className="mt-8 pt-6 border-t border-white/[0.06] text-xs text-stone-500 leading-relaxed">
                Please be aware that food may contain or come into contact with allergens. Please inform a member of
                staff of any allergies or dietary requirements before ordering.
              </p>
            </section>
          </div>

          {/* ── Booking ── */}
          <div id="book" className="order-1 lg:order-2 scroll-mt-24">
            <div className="lg:sticky lg:top-24 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto">
              <ChristmasBooking />
            </div>
          </div>
        </div>

        <div className="mt-16 text-center">
          <p className="text-lg text-stone-300 mb-4 font-[family-name:var(--font-display)]">Ready for Christmas Eve?</p>
          <a href="#book" className="inline-block px-8 py-4 bg-gold-300 text-black font-semibold rounded-xl hover:bg-gold-400 transition">
            Book a table
          </a>
        </div>
      </div>
    </div>
  );
}
