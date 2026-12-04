"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import Image from "next/image";
import Link from "next/link";
import { ChevronRight, ShoppingBag } from "lucide-react";
import { BasketPanel } from "./BasketPanel";
import { Stepper, itemText, money, servesShort, useBasket, type ShopData } from "./shared";

/** The Christmas bulk order page: banner, "How many people?", the packages, and the basket. */
export function BulkShop({ data, badLink }: { data: ShopData; badLink?: boolean }) {
  const { basket, setQty, lines, count, subtotal } = useBasket(data.packages);
  const [basketOpen, setBasketOpen] = useState(false);
  const anyDay = data.days.some((d) => d.available);
  const ordering = data.open && anyDay && (data.delivery.on || data.pickup.length > 0);
  const banner = data.packages.find((p) => p.photo.includes("owambe"))?.photo || data.packages[data.packages.length - 1]?.photo;

  // The basket bar sits just above the site's Menu button, which hides while scrolling down.
  const [menuUp, setMenuUp] = useState(true);
  const lastY = useRef(0);
  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      if (y < 100 || y < lastY.current) setMenuUp(true);
      else if (y > lastY.current + 10) setMenuUp(false);
      lastY.current = y;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const barRef = useRef<HTMLDivElement>(null);

  /** The package photo flies from its card into the basket bar, which then gives a small bounce. */
  const flyToBasket = (id: string) => {
    if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const img = document.querySelector<HTMLImageElement>(`#pkg-${CSS.escape(id)} img`);
    if (!img) return;
    const from = img.getBoundingClientRect();
    // Wait for React to draw the bar after the first add.
    window.setTimeout(() => {
      {
        const bar = barRef.current;
        if (!bar) return;
        const to = bar.getBoundingClientRect();
        const size = 72;
        const ghost = document.createElement("img");
        ghost.src = img.currentSrc || img.src;
        ghost.alt = "";
        ghost.setAttribute("aria-hidden", "true");
        Object.assign(ghost.style, {
          position: "fixed", zIndex: "10001", pointerEvents: "none", objectFit: "contain",
          width: `${size}px`, height: `${size}px`, borderRadius: "16px", background: "#222222",
          left: `${from.left + from.width / 2 - size / 2}px`, top: `${from.top + from.height / 2 - size / 2}px`,
        });
        document.body.appendChild(ghost);
        const dx = to.left + 40 - (from.left + from.width / 2);
        const dy = to.top + to.height / 2 - (from.top + from.height / 2);
        const anim = ghost.animate(
          [
            { transform: "translate(0, 0) scale(1)", opacity: 1 },
            { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 60}px) scale(0.8)`, opacity: 1, offset: 0.5 },
            { transform: `translate(${dx}px, ${dy}px) scale(0.25)`, opacity: 0.4 },
          ],
          { duration: 650, easing: "cubic-bezier(0.5, 0, 0.3, 1)" }
        );
        // Never leave the photo on screen (e.g. if the tab is hidden mid-flight).
        const cleanup = window.setTimeout(() => ghost.remove(), 1500);
        anim.onfinish = () => {
          window.clearTimeout(cleanup);
          ghost.remove();
          bar.animate([{ transform: "scale(1)" }, { transform: "scale(1.04)" }, { transform: "scale(1)" }], { duration: 300, easing: "ease-out" });
        };
      }
    }, 60);
  };

  const peopleRow = useRef<HTMLDivElement>(null);
  const packageRow = useRef<HTMLDivElement>(null);
  useDragScroll(peopleRow);
  useDragScroll(packageRow);

  const jump = (id: string) => document.getElementById(`pkg-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });

  return (
    <div className="pb-48 lg:pt-24">
      {/* Stays at the top while scrolling. On large screens it sits under the site's own top bar, showing just the basket. */}
      <div className="sticky top-0 z-40 bg-ink-900 lg:hidden">
      <header className="mx-auto flex max-w-[1200px] items-center px-4 py-3 md:px-8 md:py-4 lg:pt-6">
        <Link href="/" aria-label="Demi's home" className="flex-1 lg:invisible">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Demi's Nigerian Restaurant" className="h-6 w-auto md:h-7" />
        </Link>
        <button
          type="button"
          onClick={() => setBasketOpen(true)}
          aria-label={`Your order, ${count} package${count === 1 ? "" : "s"}`}
          className="relative flex h-11 w-11 items-center justify-center rounded-full bg-ink-700 text-white transition hover:bg-ink-600"
        >
          <ShoppingBag className="h-[21px] w-[21px]" strokeWidth={1.8} />
          {count > 0 && (
            <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gold-300 px-1 text-[11px] font-bold text-ink-900">{count}</span>
          )}
        </button>
      </header>
      </div>

      <main className="mx-auto max-w-[1200px] px-4 md:px-8">
        {badLink && (
          <p role="status" className="mt-4 rounded-2xl bg-ink-800 px-4 py-3 text-sm text-stone-300">
            That payment link isn&rsquo;t valid any more. Please call us on 020 3904 6977.
          </p>
        )}

        {/* Banner */}
        <section aria-labelledby="hero-h" className="mt-1 overflow-hidden rounded-[20px] bg-ink-800 md:mt-1 md:flex md:h-[280px]">
          {banner && (
            <div className="relative h-[104px] md:order-2 md:h-full md:w-[440px] md:shrink-0">
              <Image src={banner} alt="Christmas party trays: jollof rice, chicken, pepper soup, plantain and fried rice" fill priority sizes="(min-width: 768px) 440px, 100vw" className="object-contain px-4 pt-3 md:px-0 md:py-5 md:pr-7" />
            </div>
          )}
          <div className="px-[18px] pb-[18px] pt-2.5 md:flex md:flex-1 md:flex-col md:justify-center md:px-12 md:py-10">
            <p className="text-[11px] font-semibold uppercase tracking-[0.35em] text-gold-300 md:text-xs">Christmas bulk orders</p>
            <h1 id="hero-h" className="mt-2 text-[clamp(21px,6.2vw,26px)] font-semibold leading-[1.12] tracking-[-0.025em] text-white md:mt-3.5 md:text-[44px] md:leading-[1.05]">
              Hosting Christmas?
              <br />
              Let Demi&rsquo;s do the cooking.
            </h1>
            <p className="mt-2 text-[13px] text-stone-400 md:mt-3.5 md:text-base">
              Order {data.noticeHours} hours ahead &middot; London delivery or pick up<span className="hidden md:inline"> &middot; Pay online</span>
            </p>
          </div>
        </section>

        {!ordering && (
          <p role="status" className="mt-5 rounded-2xl bg-ink-800 px-5 py-4 text-stone-200">
            <strong className="block text-white">{data.open && !anyDay ? "Christmas orders are finished for this year" : "Christmas bulk orders are closed"}</strong>
            <span className="text-sm text-stone-400">
              For a large order, call us on <a href="tel:02039046977" className="font-semibold text-gold-300">020 3904 6977</a>.
            </span>
          </p>
        )}

        {/* How many people? */}
        <section aria-labelledby="people-h" className="mt-6 md:mt-10">
          <div className="flex items-center gap-2">
            <h2 id="people-h" className="text-xl font-semibold tracking-[-0.01em]">How many people?</h2>
            <NextButton row={peopleRow} label="More sizes" />
          </div>
          <div ref={peopleRow} className="-mx-4 mt-3 flex gap-3.5 overflow-x-auto px-4 pb-1 md:mx-0 md:mt-4 md:gap-7 md:px-0 [scrollbar-width:none]">
            {data.packages.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => jump(p.id)}
                aria-label={`Serves ${p.serves}: ${p.name}`}
                className="flex h-[62px] w-[62px] shrink-0 items-center justify-center rounded-full bg-ink-800 text-xl font-semibold tracking-[-0.02em] text-white transition hover:bg-ink-700 md:h-24 md:w-24 md:text-[30px]"
              >
                {servesShort(p.serves)}
              </button>
            ))}
          </div>
        </section>

        {/* Packages */}
        <section aria-labelledby="pk-h" className="mt-6 md:mt-11">
          <div className="flex items-center gap-2">
            <h2 id="pk-h" className="text-xl font-semibold tracking-[-0.01em]">Packages</h2>
            <NextButton row={packageRow} label="More packages" />
          </div>
          <div ref={packageRow} className="-mx-4 mt-3 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 md:mx-0 md:mt-4 md:grid md:grid-cols-[repeat(auto-fill,minmax(200px,1fr))] md:gap-5 md:overflow-visible md:px-0 [scrollbar-width:none]">
            {data.packages.map((p) => {
              const qty = basket[p.id] || 0;
              return (
                <article id={`pkg-${p.id}`} key={p.id} className="flex w-[168px] shrink-0 snap-start flex-col md:w-auto">
                  <div className="relative aspect-[4/3] overflow-hidden rounded-2xl bg-ink-800">
                    {p.photo && <Image src={p.photo} alt={`${p.name}: the trays in this package`} fill sizes="(min-width: 768px) 230px, 168px" className="object-contain p-2" />}
                  </div>
                  <p className="mt-2 text-[13px] text-stone-400 md:mt-3 md:text-sm">Serves {p.serves}</p>
                  <h3 className="mt-0.5 text-[15px] font-semibold leading-snug text-white md:text-[17px]">{p.name}</h3>
                  <p className="mt-1 text-base font-bold md:mt-1.5 md:text-lg">{money(p.pricePence)}</p>
                  <p className="mt-2.5 hidden text-sm leading-relaxed text-stone-400 md:block">{itemText(p.items)}</p>
                  <div className="mt-auto pt-3.5">
                    {!ordering ? null : qty > 0 ? (
                      <Stepper name={p.name} qty={qty} onChange={(n) => { if (n > qty) flyToBasket(p.id); setQty(p.id, n); }} />
                    ) : (
                      <button
                        type="button"
                        onClick={() => { flyToBasket(p.id); setQty(p.id, 1); }}
                        className="h-11 w-full rounded-full bg-gold-300 text-base font-semibold text-ink-900 transition hover:bg-gold-400"
                        aria-label={`Add ${p.name}`}
                      >
                        Add
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      </main>

      {/* Basket bar: just above the site's Menu button */}
      {count > 0 && (
        <div className={`fixed inset-x-4 z-[9998] transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] sm:inset-x-6 ${menuUp ? "bottom-[92px] sm:bottom-[100px] lg:bottom-6" : "bottom-6"}`}>
          <div ref={barRef} className="mx-auto flex max-w-[1200px] items-center gap-3 rounded-full bg-ink-950 py-1.5 pl-6 pr-1.5 shadow-lg ring-1 ring-white/10">
            <button type="button" onClick={() => setBasketOpen(true)} className="min-w-0 flex-1 text-left">
              <span className="block text-[15px] font-semibold leading-5 text-white">
                {count} package{count === 1 ? "" : "s"} &middot; {money(subtotal)}
              </span>
              <span className="block truncate text-xs leading-4 text-stone-400">{lines.map((l) => l.name).join(", ")}</span>
            </button>
            <button type="button" onClick={() => setBasketOpen(true)} className="shrink-0 rounded-full bg-gold-300 px-5 py-3.5 text-sm font-semibold text-ink-900 transition hover:bg-gold-400">
              View order
            </button>
          </div>
        </div>
      )}

      <BasketPanel open={basketOpen} onClose={() => setBasketOpen(false)} lines={lines} subtotal={subtotal} setQty={setQty} checkoutHref="/bulk-orders/checkout" />
    </div>
  );
}

/** The › next to a heading: moves its row along by most of a screen (only where the row scrolls). */
function NextButton({ row, label }: { row: RefObject<HTMLDivElement>; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        const el = row.current;
        if (!el) return;
        const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
        el.scrollTo({ left: atEnd ? 0 : el.scrollLeft + el.clientWidth * 0.8, behavior: "smooth" });
      }}
      className="flex h-7 w-7 items-center justify-center rounded-full bg-ink-700 text-white transition hover:bg-ink-600 md:hidden"
    >
      <ChevronRight className="h-4 w-4" strokeWidth={2.2} />
    </button>
  );
}

/**
 * Lets a mouse drag a sideways row, the way a finger swipes it on a phone. Touch is left to
 * the browser. A drag doesn't count as a click on the card underneath it.
 */
function useDragScroll(ref: RefObject<HTMLDivElement>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let startX = 0;
    let startLeft = 0;
    let down = false;
    let moved = false;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0 || el.scrollWidth <= el.clientWidth) return;
      down = true;
      moved = false;
      startX = e.clientX;
      startLeft = el.scrollLeft;
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) < 5) return;
      if (!moved) {
        moved = true;
        el.style.scrollSnapType = "none"; // snapping fights a mouse drag
        el.style.cursor = "grabbing";
        el.style.userSelect = "none";
      }
      el.scrollLeft = startLeft - dx;
    };
    const onUp = () => {
      if (!down) return;
      down = false;
      el.style.cursor = "";
      el.style.userSelect = "";
      el.style.scrollSnapType = "";
    };
    const onClick = (e: MouseEvent) => {
      if (moved) {
        e.preventDefault();
        e.stopPropagation();
        moved = false;
      }
    };
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    el.addEventListener("click", onClick, true);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      el.removeEventListener("click", onClick, true);
    };
  }, [ref]);
}
