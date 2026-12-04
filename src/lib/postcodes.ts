import { normalisePostcode } from "@/lib/bulk-orders";

/*
 * UK postcode lookups through postcodes.io (free, Ordnance Survey and ONS data, no key).
 * Gives where a postcode is and its region ("London" for every Greater London postcode),
 * which is how bulk orders check the delivery area and estimate the distance.
 */

export type PostcodeInfo = { postcode: string; outcode: string; region: string; lat: number; lng: number };

const cache = new Map<string, { at: number; info: PostcodeInfo | null }>();
const DAY_MS = 24 * 3600_000;

export class PostcodeServiceError extends Error {}

/**
 * null = not a real postcode. Throws PostcodeServiceError when the lookup service can't be
 * reached, so callers can say "try again" rather than "not a postcode".
 */
export async function lookupPostcode(input: string): Promise<PostcodeInfo | null> {
  const pc = normalisePostcode(input);
  if (!pc) return null;
  const hit = cache.get(pc);
  if (hit && Date.now() - hit.at < DAY_MS) return hit.info;

  let res: Response;
  try {
    res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(pc)}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });
  } catch {
    throw new PostcodeServiceError("Postcode lookup unavailable");
  }
  if (res.status === 404) {
    cache.set(pc, { at: Date.now(), info: null });
    return null;
  }
  if (!res.ok) throw new PostcodeServiceError(`Postcode lookup failed (${res.status})`);
  const body = (await res.json().catch(() => null)) as { result?: Record<string, unknown> } | null;
  const r = body?.result;
  if (!r || typeof r.latitude !== "number" || typeof r.longitude !== "number") {
    cache.set(pc, { at: Date.now(), info: null });
    return null;
  }
  const info: PostcodeInfo = {
    postcode: String(r.postcode || pc),
    outcode: String(r.outcode || pc.split(" ")[0]),
    region: String(r.region || ""),
    lat: r.latitude,
    lng: r.longitude,
  };
  cache.set(pc, { at: Date.now(), info });
  return info;
}
