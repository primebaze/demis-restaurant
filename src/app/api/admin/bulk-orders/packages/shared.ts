/** Reads and checks a package from an admin request. `full` = all fields required (new package). */
export function readPackage(b: Record<string, unknown>, full: boolean): { name?: string; serves?: string; pricePence?: number; items?: string; photo?: string; active?: boolean } | { error: string } {
  const out: { name?: string; serves?: string; pricePence?: number; items?: string; photo?: string; active?: boolean } = {};
  if (full || b.name !== undefined) {
    out.name = String(b.name ?? "").trim().slice(0, 80);
    if (!out.name) return { error: "Give the package a name." };
  }
  if (full || b.serves !== undefined) {
    out.serves = String(b.serves ?? "").trim().slice(0, 30);
    if (!out.serves) return { error: "Say how many it serves, e.g. 4 or 10 to 12." };
  }
  if (full || b.price !== undefined) {
    const pounds = Number(String(b.price ?? "").replace(/[£,\s]/g, ""));
    if (!Number.isFinite(pounds) || pounds <= 0 || pounds > 100000) return { error: "Enter a price in pounds, e.g. 200." };
    out.pricePence = Math.round(pounds * 100);
  }
  if (b.items !== undefined) out.items = String(b.items).split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join("\n").slice(0, 2000);
  if (b.photo !== undefined) {
    const photo = String(b.photo).trim();
    if (photo && !/^(\/[\w\-./]+|https:\/\/[^\s"'<>]+)$/.test(photo)) return { error: "The photo must be a site path like /christmas/bulk/family.webp or an https link." };
    out.photo = photo;
  }
  if (b.active !== undefined) out.active = b.active === true;
  return out;
}
