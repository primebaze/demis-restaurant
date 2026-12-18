// Kept in components/ (not lib/) so Tailwind scans these class names.
/** A colour per kind, so each one is easy to spot in a list (flat pills, no glow). Full class names so Tailwind keeps them. */
const KIND_COLOURS: Record<string, { pill: string; dot: string }> = {
  table: { pill: "bg-sky-100 text-sky-900", dot: "bg-sky-500" },
  feast: { pill: "bg-amber-100 text-amber-900", dot: "bg-amber-500" },
  sunday_buffet: { pill: "bg-orange-100 text-orange-900", dot: "bg-orange-500" },
  christmas_eve: { pill: "bg-rose-100 text-rose-900", dot: "bg-rose-500" },
  bulk: { pill: "bg-emerald-100 text-emerald-900", dot: "bg-emerald-600" },
  set_menu: { pill: "bg-violet-100 text-violet-900", dot: "bg-violet-500" },
  group_buffet: { pill: "bg-teal-100 text-teal-900", dot: "bg-teal-600" },
  other: { pill: "bg-stone-200 text-stone-800", dot: "bg-stone-500" },
};
export const kindColour = (k: string) => KIND_COLOURS[k] || KIND_COLOURS.other;
/** Class for a small coloured label showing the kind. */
export const kindPill = (k: string) => `inline-flex h-[22px] shrink-0 items-center rounded-full px-2.5 text-[12px] font-normal ${kindColour(k).pill}`;
