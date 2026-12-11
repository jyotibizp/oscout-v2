import type { Health, Setup } from "../api/client";
import { chipsFor, pageFor, parseRange, route, systemPosts } from "./router";

const NOW = new Date("2026-12-11T10:00:00+05:30"); // Friday

test.each([
  ["nifty", { kind: "index", sym: "NIFTY" }],
  ["show SENSEX", { kind: "index", sym: "SENSEX" }],
  ["bank nifty", { kind: "index", sym: "BANKNIFTY" }],
  ["history yesterday", { kind: "history", range: { label: "yesterday", date_from: "2026-12-10", date_to: "2026-12-10" } }],
  ["trades this week", { kind: "trades", range: { label: "this week", date_from: "2026-12-07", date_to: "2026-12-11" } }],
  ["why", { kind: "why" }],
  ["Why this signal?", { kind: "why" }],
  ["health", { kind: "health" }],
  ["config", { kind: "config" }],
  ["Track NIFTY trade", { kind: "track", sym: "NIFTY" }],
  ["What's pending on SENSEX?", { kind: "pending", sym: "SENSEX" }],
  ["Chart NIFTY", { kind: "chart", sym: "NIFTY" }],
  ["chain sensex", { kind: "chain", sym: "SENSEX" }],
  ["Today's recap", { kind: "recap", range: { label: "today", date_from: "2026-12-11", date_to: "2026-12-11" } }],
  ["Performance this week", { kind: "performance", range: { label: "this week", date_from: "2026-12-07", date_to: "2026-12-11" } }],
  ["scans nifty today", { kind: "scans", sym: "NIFTY", range: { label: "today", date_from: "2026-12-11", date_to: "2026-12-11" } }],
  ["Scan now", { kind: "scan" }],
  ["Signal history", { kind: "history" }],
  ["/gaps", { kind: "gaps" }],
  ["/history nifty", { kind: "history", sym: "NIFTY" }],
  ["/nope", { kind: "unknown" }],
  ["what is the weather", { kind: "unknown" }],
])("router: %s", (ask, intent) => expect(route(ask, NOW)).toEqual(intent));

test("date words", () => {
  expect(parseRange("last week", NOW)).toMatchObject({ date_from: "2026-11-30", date_to: "2026-12-06" });
  expect(parseRange("last 5 days", NOW)).toMatchObject({ date_from: "2026-12-07", date_to: "2026-12-11" });
  expect(parseRange("this month", NOW)).toMatchObject({ date_from: "2026-12-01", date_to: "2026-12-11" });
});

test("open full carries filters", () => {
  expect(pageFor(route("history nifty yesterday", NOW))).toBe("/signals/history?symbol=NIFTY&date_from=2026-12-10&date_to=2026-12-10");
  expect(pageFor({ kind: "chart", sym: "SENSEX" })).toBe("/dashboard?symbol=SENSEX");
});

const sig = (p: Partial<Setup>) => ({ id: 1, symbol: "NIFTY", direction: "CALL", testing: false, late: false, ...p }) as Setup;
const health = (p: Partial<Health> = {}) => ({ market_open: true, feeds: [{ feed: "NIFTY 5m", status: "HEALTHY" }], last_scan: null, ...p }) as unknown as Health;
const labels = (s: Parameters<typeof chipsFor>[0]) => chipsFor(s, NOW).map((c) => c.label);

test("chips: signal open", () => {
  expect(labels({ active: [sig({})], pending: [], health: health(), admin: true }))
    .toEqual(["Track NIFTY trade", "Why this signal?", "Chart NIFTY", "Scan now", "Data health", "Signal history"]);
});

test("chips: breakout waiting, viewer has no Scan now", () => {
  expect(labels({ active: [], pending: [sig({ symbol: "SENSEX" })], health: health(), admin: false }))
    .toEqual(["What's pending on SENSEX?", "Data health", "Signal history"]);
});

test("chips: market closed", () => {
  expect(labels({ active: [], pending: [], health: health({ market_open: false }), admin: true }))
    .toEqual(["Today's recap", "Performance this week", "Scan now", "Data health", "Signal history"]);
});

test("chips: bad feed puts Data health first, max 6", () => {
  const h = health({ feeds: [{ feed: "NIFTY 5m", status: "STALE" }] as Health["feeds"] });
  const c = labels({ active: [sig({})], pending: [sig({ symbol: "SENSEX" })], health: h, admin: true });
  expect(c[0]).toBe("Data health");
  expect(c).toHaveLength(6);
  expect(c).toContain("Scan now");
  expect(c).toContain("Signal history");
});

test("system posts skip testing and late, flag scan failure and stale feed", () => {
  const p = systemPosts(
    { active: [sig({ id: 5, entry_price: 26000 }), sig({ id: 6, symbol: "BANKNIFTY", testing: true }), sig({ id: 7, late: true })],
      exited_today: [sig({ id: 4, exit_reason: "TARGET", trade: { pnl_points: 40, r_multiple: 1.5 } as Setup["trade"] })] },
    health({ last_scan: { id: 9, status: "ERROR" } as Health["last_scan"], feeds: [{ feed: "SENSEX 5m", status: "STALE", last_candle: "x" }] as Health["feeds"] }));
  expect(p.map((x) => x.key)).toEqual(["sig:5", "exit:4", "scanfail:9", "stale:SENSEX 5m:x"]);
  expect(p[1].text).toContain("+40.0 pts (+1.50R)");
});
