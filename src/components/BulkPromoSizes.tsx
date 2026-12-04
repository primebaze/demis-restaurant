import { listPackages } from "@/lib/bulk-orders-server";
import { money } from "@/lib/bulk-orders";

/**
 * Home page: three Christmas bulk order packages (smallest, a middle one, largest), read from
 * the packages in admin so prices stay in step. Shows nothing if the packages can't be read.
 */
/** "20 to 25" → "20+", "4" → "4". */
function short(serves: string): string {
  const n = serves.match(/\d+/g) || [];
  return n.length > 1 ? `${n[0]}+` : serves;
}

export async function BulkPromoSizes() {
  let pkgs: { id: string; name: string; serves: string; pricePence: number }[] = [];
  try {
    pkgs = await listPackages({ activeOnly: true });
  } catch {
    return null;
  }
  if (!pkgs.length) return null;
  const pick = pkgs.length <= 3 ? pkgs : [pkgs[0], pkgs[Math.floor((pkgs.length - 1) / 2)], pkgs[pkgs.length - 1]];
  return (
    <div className={`grid gap-2 text-center sm:gap-4 ${pick.length === 3 ? "grid-cols-3" : pick.length === 2 ? "grid-cols-2" : "grid-cols-1"}`}>
      {pick.map((p, i) => (
        <div key={p.id}>
          <p className={`text-[clamp(1.25rem,2.5vw,3rem)] font-bold ${i === 1 ? "text-gold-600" : "text-stone-900"}`}>For {short(p.serves)}</p>
          <p className="mt-1 text-xs text-stone-500">{p.name}</p>
          <p className="mt-0.5 text-[11px] text-stone-400">{/\d+\D+\d+/.test(p.serves) ? `Serves ${p.serves} · ` : ""}{money(p.pricePence)}</p>
        </div>
      ))}
    </div>
  );
}
