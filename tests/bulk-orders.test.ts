/**
 * Checks for Christmas bulk orders (src/lib/bulk-orders.ts).
 * Run with: npm run test:bulk
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETTINGS, LAUNCH_PACKAGES, normaliseSettings, orderDays, hasEnoughNotice, windowLabel, longDay, shortDay, money,
  normalisePostcode, outcodeOf, matchesArea, inDeliveryArea, deliveryFeePence, drivingMiles, straightLineMiles,
  parseItemLine, kitchenTotals, statusSteps, itemLines,
} from "../src/lib/bulk-orders";

test("launch packages match the flyers and the owner's prices", () => {
  const byName = Object.fromEntries(LAUNCH_PACKAGES.map((p) => [p.name, p]));
  assert.equal(byName["Cosy Christmas for Two"].pricePence, 10000);
  assert.equal(byName["Family Feast"].pricePence, 20000);
  assert.equal(byName["Christmas Table"].pricePence, 35000);
  assert.equal(byName["Christmas Table"].serves, "6");
  assert.equal(byName["Friends are Coming"].pricePence, 60000);
  assert.equal(byName["Christmas Owambe"].pricePence, 110000);
  for (const p of LAUNCH_PACKAGES) for (const line of p.items) assert.ok(parseItemLine(line), `${p.name}: can't read "${line}"`);
});

test("settings: defaults, and bad values are thrown away", () => {
  assert.deepEqual(normaliseSettings({}), DEFAULT_SETTINGS);
  const s = normaliseSettings({ firstDay: "2026-12-24", lastDay: "2026-12-20", noticeHours: "-5", windows: [{ start: "16:00", end: "14:00" }], delivery: { baseFeePence: "abc" } });
  assert.equal(s.lastDay, "2026-12-24", "last day can't be before the first");
  assert.equal(s.noticeHours, 0);
  assert.deepEqual(s.windows, DEFAULT_SETTINGS.windows, "a backwards window falls back to the defaults");
  assert.equal(s.delivery.baseFeePence, DEFAULT_SETTINGS.delivery.baseFeePence);
  const t = normaliseSettings({ area: { mode: "list", include: "nw, se15, bogus!!" }, notifyEmails: "a@b.co, nope" });
  assert.deepEqual(t.area.include, ["NW", "SE15"]);
  assert.deepEqual(t.notifyEmails, ["a@b.co"]);
});

test("order days run first to last, skipping closed days", () => {
  const s = normaliseSettings({ firstDay: "2026-12-19", lastDay: "2026-12-24", closedDays: ["2026-12-22"] });
  assert.deepEqual(orderDays(s), ["2026-12-19", "2026-12-20", "2026-12-21", "2026-12-23", "2026-12-24"]);
});

test("24 hours' notice is measured in London time", () => {
  // 19 Dec 2026 is in GMT, so London = UTC.
  assert.equal(hasEnoughNotice("2026-12-19", "14:00", 24, new Date("2026-12-18T13:59:00Z")), true);
  assert.equal(hasEnoughNotice("2026-12-19", "14:00", 24, new Date("2026-12-18T14:01:00Z")), false);
  // Summer (BST): 14:00 London = 13:00 UTC.
  assert.equal(hasEnoughNotice("2026-07-10", "14:00", 24, new Date("2026-07-09T12:59:00Z")), true);
  assert.equal(hasEnoughNotice("2026-07-10", "14:00", 24, new Date("2026-07-09T13:01:00Z")), false);
});

test("labels read naturally", () => {
  assert.equal(windowLabel("14:00", "16:00"), "2 to 4pm");
  assert.equal(windowLabel("11:00", "13:00"), "11am to 1pm");
  assert.equal(windowLabel("12:30", "14:00"), "12:30 to 2pm");
  assert.equal(longDay("2026-12-19"), "Saturday 19 December");
  assert.equal(shortDay("2026-12-23"), "Wed 23 Dec");
  assert.equal(money(110000), "£1,100");
  assert.equal(money(725), "£7.25");
});

test("postcodes", () => {
  assert.equal(normalisePostcode(" nw104ab "), "NW10 4AB");
  assert.equal(normalisePostcode("sw2 4tx"), "SW2 4TX");
  assert.equal(normalisePostcode("EC1A1BB"), "EC1A 1BB");
  assert.equal(normalisePostcode("hello"), "");
  assert.equal(outcodeOf("SE15 3AB"), "SE15");
  assert.equal(matchesArea("SE15", "SE"), true);
  assert.equal(matchesArea("SE15", "S"), false, "area S must not match SE");
  assert.equal(matchesArea("SE15", "SE15"), true);
  assert.equal(matchesArea("SE1", "SE15"), false);
});

test("delivery area: Greater London by default, with exclusions and an area list", () => {
  const london = DEFAULT_SETTINGS.area;
  assert.equal(inDeliveryArea("NW10", "London", london), true);
  assert.equal(inDeliveryArea("AL1", "East of England", london), false);
  assert.equal(inDeliveryArea("RM14", "London", { ...london, exclude: ["RM14"] }), false);
  const list = { mode: "list" as const, include: ["NW", "N"], exclude: [] };
  assert.equal(inDeliveryArea("NW2", "London", list), true);
  assert.equal(inDeliveryArea("SE15", "London", list), false);
});

test("delivery fee works like Uber Direct: base for the first mile, then per half mile", () => {
  const d = DEFAULT_SETTINGS.delivery; // £5 first mile, 75p per extra half mile
  assert.equal(deliveryFeePence(0.6, d, 30000), 500);
  assert.equal(deliveryFeePence(1, d, 30000), 500);
  assert.equal(deliveryFeePence(1.1, d, 30000), 575, "part of a half mile counts as a half mile");
  assert.equal(deliveryFeePence(2.5, d, 30000), 725);
  assert.equal(deliveryFeePence(4, d, 30000), 950);
  assert.equal(deliveryFeePence(5, d, 30000), 1100);
  assert.equal(deliveryFeePence(5, { ...d, freeOverPence: 50000 }, 60000), 0, "free over the threshold");
  assert.equal(deliveryFeePence(5, { ...d, freeOverPence: 50000 }, 40000), 1100);
});

test("distance estimate: London roads are longer than a straight line", () => {
  const cricklewood = { lat: 51.5568, lng: -0.2136 }; // NW2 3JG, roughly
  const harlesden = { lat: 51.5363, lng: -0.2489 }; // NW10, roughly
  const straight = straightLineMiles(cricklewood, harlesden);
  assert.ok(straight > 1.5 && straight < 2.5, `straight line ${straight}`);
  assert.ok(drivingMiles(cricklewood, harlesden) > straight);
});

test("kitchen list adds up packages across orders", () => {
  const owambe = LAUNCH_PACKAGES.find((p) => p.name === "Christmas Owambe")!;
  const family = LAUNCH_PACKAGES.find((p) => p.name === "Family Feast")!;
  const line = (p: typeof owambe, qty: number) => ({ packageId: p.name, name: p.name, serves: p.serves, pricePence: p.pricePence, qty, items: p.items.join("\n") });
  const totals = kitchenTotals([{ items: [line(owambe, 1)] }, { items: [line(family, 2)] }]);
  const get = (n: string) => totals.find((t) => t.name.toLowerCase() === n)?.amount;
  assert.equal(get("jollof rice"), "12L", "2 × 4L (Owambe) + 2 × 2L (two Family Feasts)");
  assert.equal(get("chicken"), "41", "25 + 2 × 8");
  assert.equal(get("puff puff"), "80");
  assert.equal(get("plantain"), "4L");
  assert.deepEqual(parseItemLine("2 × 4L jollof rice"), { count: 8, unit: "L", name: "jollof rice" });
  assert.deepEqual(parseItemLine("25 chicken"), { count: 25, unit: "", name: "chicken" });
  assert.deepEqual(parseItemLine("4 lamb chops"), { count: 4, unit: "", name: "lamb chops" }, "an L at the start of a word isn't litres");
  assert.deepEqual(itemLines("a\n\n b \nc"), ["a", "b", "c"]);
});

test("status steps are worded for delivery and collection", () => {
  assert.deepEqual(statusSteps("delivery").map((s) => s.label), ["New", "Cooking", "Out for delivery", "Delivered"]);
  assert.deepEqual(statusSteps("collection").map((s) => s.label), ["New", "Cooking", "Ready to collect", "Collected"]);
});
