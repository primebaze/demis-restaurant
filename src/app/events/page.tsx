import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";

export const metadata: Metadata = {
  title: "Events | Demi's Restaurant",
  description:
    "Live music, Afrobeats nights, Sunday buffet, open-mic events, private hire and celebrations at Demi's Nigerian Restaurant in London. See what's on at Cricklewood and Streatham Hill.",
  keywords: [
    "Demi's events",
    "Nigerian restaurant events London",
    "Afrobeats night London",
    "private hire Nigerian restaurant",
    "Sunday buffet London",
    "Cricklewood events",
    "Streatham events",
  ],
  openGraph: {
    title: "Events | Demi's Restaurant",
    description:
      "Live music, Afrobeats nights, Sunday buffet, open-mic events, private hire and celebrations at Demi's Nigerian Restaurant in London.",
  },
  alternates: {
    canonical: "https://www.demisrestaurant.co.uk/events",
  },
};

export default function EventsPage() {
  return (
    <>
      {/* ─── HERO ─── */}
      <section className="relative h-[60vh] sm:h-[70vh] lg:h-[75vh] overflow-hidden">
        <img
          src="/events.jpeg"
          alt="Events at Demi's Restaurant"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-black/50" />
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center px-6 text-center">
          <p className="text-[10px] font-semibold tracking-[0.3em] uppercase text-gold-300">What&apos;s On</p>
          <h1 className="mt-3 text-4xl sm:text-6xl lg:text-7xl font-bold text-white tracking-tight">
            Events at Demi&apos;s
          </h1>
          <p className="mt-4 text-sm sm:text-base lg:text-lg text-white/60 max-w-md lg:max-w-lg">
            Live music, celebrations, and unforgettable nights out.
          </p>
        </div>
      </section>

      {/* ─── CHRISTMAS EVE ─── */}
      <section className="pt-16 sm:pt-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-8">
            <p className="section-label">This Christmas</p>
            <h2 className="mt-3 heading-lg">Christmas Eve at Demi&apos;s.</h2>
          </div>
          <div className="overflow-hidden rounded-2xl border border-white/[0.06] bg-ink-800 sm:grid sm:grid-cols-[0.8fr_1.2fr]">
            <div className="relative aspect-[4/5] sm:aspect-auto sm:min-h-[380px]">
              <Image
                src="/christmas/hero.webp"
                alt="A Christmas Eve table at Demi's: rotisserie chicken, jollof rice, pepper soup and grilled fish"
                fill
                sizes="(min-width: 640px) 40vw, 100vw"
                className="object-cover object-[center_30%]"
              />
            </div>
            <div className="p-8 sm:p-10">
              <p className="text-[10px] font-semibold tracking-[0.2em] uppercase text-gold-300">23 &amp; 24 December</p>
              <p className="text-xs text-stone-500">5 PM &ndash; 10 PM</p>
              <h3 className="mt-5 text-2xl font-bold text-white">Christmas Eve Set Menu</h3>
              <p className="mt-1 text-sm font-semibold text-gold-300">£30 per person</p>
              <p className="mt-3 text-sm text-stone-400 leading-relaxed">
                Puff puff, meat pie and fish roll, then pepper soup, moi moi and house salad, then a
                whole rotisserie chicken and whole grilled fish with smoky party jollof rice and sweet
                fried plantain. All to share, with one winter warmer drink each.
              </p>
              <a
                href="/christmas-eve"
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-gold-300 px-6 py-2.5 text-xs font-bold text-ink-900 hover:bg-gold-200 transition-all"
              >
                Book a Table &rarr;
              </a>
              <div className="mt-5 flex items-center gap-4">
                <span className="inline-flex items-center rounded-full bg-gold-300/10 px-3 py-1 text-xs font-medium text-gold-300">Cricklewood</span>
                <span className="inline-flex items-center rounded-full bg-gold-300/10 px-3 py-1 text-xs font-medium text-gold-300">Streatham Hill</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── RECURRING EVENTS ─── */}
      <section className="py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="mb-12">
            <p className="section-label">Every Week</p>
            <h2 className="mt-3 heading-lg">Our regular nights.</h2>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            {/* Afrobeats Friday */}
            <div className="rounded-2xl border border-white/[0.06] bg-ink-800 p-8 sm:p-10">
              <div className="flex items-center gap-3 mb-5">
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.2em] uppercase text-gold-300">Every Friday</p>
                  <p className="text-xs text-stone-500">8 PM &ndash; Late</p>
                </div>
              </div>
              <h3 className="text-2xl font-bold text-white">Live Afrobeats Night</h3>
              <p className="mt-1 text-sm font-semibold text-gold-300">with Deejay Why</p>
              <p className="mt-3 text-sm text-stone-400 leading-relaxed">
                The weekend starts here. Deejay Why spins the best Afrobeats, Amapiano and
                Afro-fusion tracks while you enjoy cocktails and our full dinner menu. The vibe
                is electric, the food is fire, and the dance floor is calling.
              </p>
              <a
                href="/booking"
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-gold-300 px-6 py-2.5 text-xs font-bold text-ink-900 hover:bg-gold-200 transition-all"
              >
                Book a Table &rarr;
              </a>
              <div className="mt-5 flex items-center gap-4">
                <span className="inline-flex items-center rounded-full bg-gold-300/10 px-3 py-1 text-xs font-medium text-gold-300">Cricklewood</span>
                <span className="inline-flex items-center rounded-full bg-gold-300/10 px-3 py-1 text-xs font-medium text-gold-300">Streatham Hill</span>
              </div>
            </div>

            {/* Sunday Buffet */}
            <div className="rounded-2xl border border-white/[0.06] bg-ink-800 p-8 sm:p-10">
              <div className="flex items-center gap-3 mb-5">
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.2em] uppercase text-gold-300">Every Sunday</p>
                  <p className="text-xs text-stone-500">12 PM &ndash; 6 PM</p>
                </div>
              </div>
              <h3 className="text-2xl font-bold text-white">Sunday Buffet</h3>
              <p className="mt-3 text-sm text-stone-400 leading-relaxed">
                All-you-can-eat extensive buffet menu &mdash; a feast of Nigerian favourites.
                Jollof and fried rice, grilled meats, small chops, sides and dessert, piled high
                and refilled all afternoon. Bring the family and come hungry.
              </p>
              <a
                href="/sunday-buffet"
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-gold-300 px-6 py-2.5 text-xs font-bold text-ink-900 hover:bg-gold-200 transition-all"
              >
                Book a Table &rarr;
              </a>
              <div className="mt-5 flex items-center gap-4">
                <span className="inline-flex items-center rounded-full bg-gold-300/10 px-3 py-1 text-xs font-medium text-gold-300">Streatham Hill</span>
              </div>
            </div>

            {/* Sunday Feast */}
            <div className="rounded-2xl border border-white/[0.06] bg-ink-800 p-8 sm:p-10">
              <div className="flex items-center gap-3 mb-5">
                <div>
                  <p className="text-[10px] font-semibold tracking-[0.2em] uppercase text-gold-300">Every Sunday</p>
                  <p className="text-xs text-stone-500">1:30 PM &ndash; 6 PM</p>
                </div>
              </div>
              <h3 className="text-2xl font-bold text-white">Sunday Feast</h3>
              <p className="mt-1 text-sm font-semibold text-gold-300">£30 per person &middot; for two or more</p>
              <p className="mt-3 text-sm text-stone-400 leading-relaxed">
                Puff puff, meat pie and fish roll, then pepper soup, moi moi and house salad, then a
                whole rotisserie chicken and whole grilled fish with smoky party jollof rice and sweet
                fried plantain. All to share, with one winter warmer drink each.
              </p>
              <a
                href="/sunday-feast"
                className="mt-4 inline-flex items-center gap-2 rounded-full bg-gold-300 px-6 py-2.5 text-xs font-bold text-ink-900 hover:bg-gold-200 transition-all"
              >
                Book a Table &rarr;
              </a>
              <div className="mt-5 flex items-center gap-4">
                <span className="inline-flex items-center rounded-full bg-gold-300/10 px-3 py-1 text-xs font-medium text-gold-300">Cricklewood</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── PRIVATE HIRE ─── */}
      <section className="py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="rounded-2xl bg-white py-14 sm:py-16 px-6 sm:px-12">
            <div className="grid md:grid-cols-2 gap-10 items-center">
              <div>
                <p className="text-[11px] font-semibold tracking-[0.3em] uppercase text-gold-600">Private Hire</p>
                <h2 className="mt-3 text-3xl sm:text-4xl font-bold text-stone-900 tracking-tight leading-tight">
                  Your celebration,<br />our space.
                </h2>
                <p className="mt-4 text-sm text-stone-500 leading-relaxed">
                  From milestone birthdays to corporate dinners, baby showers to wedding receptions
                  &mdash; Demi&apos;s is the perfect venue. We offer exclusive-use hire at both
                  locations, with bespoke menus, decorations, and entertainment to suit your event.
                </p>
                <div className="mt-7 flex items-center gap-3 flex-wrap">
                  <Link
                    href="/contact"
                    className="inline-flex items-center gap-2 rounded-full bg-stone-900 px-7 py-3 text-sm font-semibold text-white hover:bg-ink-700 transition-all"
                  >
                    Enquire Now
                  </Link>
                  <a
                    href="tel:02039046977"
                    className="inline-flex items-center gap-2 rounded-full border-2 border-stone-300 px-7 py-3 text-sm font-semibold text-stone-700 hover:bg-stone-100 transition-all"
                  >
                    Call Us
                  </a>
                </div>
              </div>
              <div className="space-y-4">
                <div className="flex items-start gap-4">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-500" />
                  <div>
                    <p className="text-sm font-semibold text-stone-900">Birthdays &amp; Milestones</p>
                    <p className="text-sm text-stone-500">Custom menus, decorations, and dedicated service.</p>
                  </div>
                </div>
                <div className="flex items-start gap-4">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-500" />
                  <div>
                    <p className="text-sm font-semibold text-stone-900">Corporate Events</p>
                    <p className="text-sm text-stone-500">Team lunches, client dinners, and networking evenings.</p>
                  </div>
                </div>
                <div className="flex items-start gap-4">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-500" />
                  <div>
                    <p className="text-sm font-semibold text-stone-900">Weddings &amp; Receptions</p>
                    <p className="text-sm text-stone-500">Intimate ceremonies and reception dinners for up to 80 guests.</p>
                  </div>
                </div>
                <div className="flex items-start gap-4">
                  <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-gold-500" />
                  <div>
                    <p className="text-sm font-semibold text-stone-900">Cultural Celebrations</p>
                    <p className="text-sm text-stone-500">Naming ceremonies, graduations, and family gatherings.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ─── CTA ─── */}
      <section className="py-16 sm:py-24">
        <div className="mx-auto max-w-3xl lg:max-w-4xl px-6 text-center">
          <p className="section-label">Don&apos;t Miss Out</p>
          <h2 className="mt-3 heading-lg">Follow us for updates.</h2>
          <p className="mt-5 body-text max-w-lg mx-auto">
            Our events fill up fast. Follow us on Instagram for announcements,
            behind-the-scenes, and ticket releases.
          </p>
          <div className="mt-8 flex items-center justify-center gap-3 flex-wrap">
            <a
              href="https://www.instagram.com/demisrestaurant/"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-gold"
            >
              Follow @demisrestaurant
            </a>
            <Link href="/contact" className="btn-outline-white">
              Contact Us
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
