"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Phones only: a "Book a table" bar that sits just above the site's Menu button while
 * guests read the menu, and jumps back to the booking form. It hides whenever the form
 * itself is on screen, and above the form (in the photo at the top).
 *
 * The Menu button hides while scrolling down and comes back on scrolling up
 * (src/components/FloatingMenu.tsx); this bar follows the same rule so it sits just
 * above the Menu button when that's showing, and at the bottom edge when it isn't.
 */
export function StickyBook({ price, when }: { price: number; when: string }) {
  const [show, setShow] = useState(false);
  const [menuUp, setMenuUp] = useState(true);
  const lastY = useRef(0);

  useEffect(() => {
    const form = document.getElementById("book");
    if (!form) return;
    const update = () => {
      const r = form.getBoundingClientRect();
      // Show only once the form has scrolled up off the screen (the guest is below it).
      setShow(r.bottom < 0);
      // Same rule as the Menu button.
      const y = window.scrollY;
      if (y < 100 || y < lastY.current) setMenuUp(true);
      else if (y > lastY.current + 10) setMenuUp(false);
      lastY.current = y;
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <div
      aria-hidden={!show}
      className={`fixed inset-x-4 z-[9998] sm:inset-x-6 lg:hidden transition-all duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
        menuUp ? "bottom-[92px] sm:bottom-[100px]" : "bottom-6"
      } ${show ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-4 opacity-0"}`}
    >
      {/* Solid, and the same pill shape as the Menu button below it, so nothing shows through. */}
      <div className="flex items-center gap-3 rounded-full border border-white/10 bg-ink-700 py-1.5 pl-6 pr-1.5 shadow-lg">
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-5 text-white">
            £{price} <span className="font-normal text-stone-400">per person</span>
          </p>
          <p className="truncate text-xs leading-4 text-stone-400">{when}</p>
        </div>
        <a
          href="#book"
          tabIndex={show ? 0 : -1}
          className="shrink-0 rounded-full bg-gold-300 px-5 py-3.5 text-sm font-semibold text-ink-900 transition hover:bg-gold-400"
        >
          Book a table
        </a>
      </div>
    </div>
  );
}
