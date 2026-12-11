import type { Health, Setup } from "../api/client";

/** #16 chat-native UI: deterministic intent router + state chips. No LLM (workflow.md §33). */

export type Kind =
  | "index" | "track" | "why" | "chart" | "chain" | "pending" | "live" | "history" | "scans" | "trades"
  | "performance" | "analytics" | "recap" | "health" | "config" | "gaps" | "account" | "settings" | "dashboard"
  | "scan" | "help" | "unknown";

export interface Range { label: string; date_from: string; date_to: string }
export interface Intent { kind: Kind; sym?: string; range?: Range }
export interface Chip { label: string; intent: Intent }

const IST = "Asia/Kolkata";
/** YYYY-MM-DD in IST. */
export const dayIST = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: IST });
const shift = (day: string, days: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const weekday = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7; // Mon = 0

/** Date words → IST range. */
export function parseRange(t: string, now: Date = new Date()): Range | undefined {
  const today = dayIST(now);
  if (/\byesterday\b/.test(t)) { const y = shift(today, -1); return { label: "yesterday", date_from: y, date_to: y }; }
  if (/\btoday\b|\btoday's\b/.test(t)) return { label: "today", date_from: today, date_to: today };
  if (/\blast week\b/.test(t)) { const mon = shift(today, -weekday(today) - 7); return { label: "last week", date_from: mon, date_to: shift(mon, 6) }; }
  if (/\b(this )?week\b/.test(t)) return { label: "this week", date_from: shift(today, -weekday(today)), date_to: today };
  if (/\blast month\b/.test(t)) {
    const first = `${today.slice(0, 7)}-01`;
    const end = shift(first, -1);
    return { label: "last month", date_from: `${end.slice(0, 7)}-01`, date_to: end };
  }
  if (/\b(this )?month\b/.test(t)) return { label: "this month", date_from: `${today.slice(0, 7)}-01`, date_to: today };
  const m = t.match(/\blast (\d{1,3}) days?\b/);
  if (m) return { label: `last ${m[1]} days`, date_from: shift(today, -(Number(m[1]) - 1)), date_to: today };
  return undefined;
}

export function parseSymbol(t: string): string | undefined {
  if (/\b(bank ?nifty|bnf)\b/.test(t)) return "BANKNIFTY";
  if (/\bsensex\b/.test(t)) return "SENSEX";
  if (/\bnifty\b/.test(t)) return "NIFTY";
  return undefined;
}

/** Slash commands; also the "every page is reachable" list. */
export const COMMANDS: { cmd: string; label: string; kind: Kind; admin?: boolean }[] = [
  { cmd: "/live", label: "Live signals", kind: "live" },
  { cmd: "/track", label: "Track open trade", kind: "track" },
  { cmd: "/why", label: "Why this signal?", kind: "why" },
  { cmd: "/pending", label: "What's pending?", kind: "pending" },
  { cmd: "/chart", label: "Chart", kind: "chart" },
  { cmd: "/chain", label: "Option chain", kind: "chain" },
  { cmd: "/history", label: "Signal history", kind: "history" },
  { cmd: "/scans", label: "Scan history", kind: "scans" },
  { cmd: "/gaps", label: "Scan gaps", kind: "gaps" },
  { cmd: "/trades", label: "Trades", kind: "trades" },
  { cmd: "/performance", label: "Performance", kind: "performance" },
  { cmd: "/analytics", label: "Analytics", kind: "analytics" },
  { cmd: "/recap", label: "Today's recap", kind: "recap" },
  { cmd: "/account", label: "My Trades", kind: "account", admin: true },
  { cmd: "/config", label: "ADX configuration", kind: "config" },
  { cmd: "/health", label: "Data health", kind: "health" },
  { cmd: "/settings", label: "Settings", kind: "settings" },
  { cmd: "/dashboard", label: "Old dashboard", kind: "dashboard" },
  { cmd: "/scan", label: "Scan now", kind: "scan", admin: true },
];

/** Keyword rules, first match wins. Order matters ("track trade" before "trades", "scan now" before "scans"). */
const RULES: [RegExp, Kind][] = [
  [/\b(scan now|run (a )?scan)\b/, "scan"],
  [/\b(help|commands?)\b/, "help"],
  [/\b(health|feeds?|stale|data)\b/, "health"],
  [/\b(config|configuration|params?|parameters?|strategy)\b/, "config"],
  [/\bsettings?\b/, "settings"],
  [/\bgaps?\b/, "gaps"],
  [/\banalytics?\b/, "analytics"],
  [/\b(account|my trades)\b/, "account"],
  [/\brecap\b/, "recap"],
  [/\b(perf|performance|p&l|pnl|win ?rate|expectancy)\b/, "performance"],
  [/\btrack\b/, "track"],
  [/\btrades?\b/, "trades"],
  [/\bwhy\b/, "why"],
  [/\b(pending|waiting|breakout)\b/, "pending"],
  [/\bchart\b/, "chart"],
  [/\b(chain|oi|greeks?)\b/, "chain"],
  [/\bhistory\b/, "history"],
  [/\bscans?\b/, "scans"],
  [/\b(live|active|open|signals?)\b/, "live"],
  [/\bdashboard\b/, "dashboard"],
];

export function route(text: string, now: Date = new Date()): Intent {
  const t = text.trim().toLowerCase();
  if (!t) return { kind: "unknown" };
  const sym = parseSymbol(t);
  const range = parseRange(t, now);
  const extra = { ...(sym ? { sym } : {}), ...(range ? { range } : {}) };
  if (t.startsWith("/")) {
    const c = COMMANDS.find((x) => t.split(/\s+/)[0] === x.cmd);
    return c ? { kind: c.kind, ...extra } : { kind: "unknown" };
  }
  for (const [re, kind] of RULES) if (re.test(t)) return { kind, ...extra };
  if (sym) return { kind: "index", sym, ...(range ? { range } : {}) };
  if (range) return { kind: "history", range };
  return { kind: "unknown" };
}

export interface ChipState { active: Setup[]; pending: Setup[]; health: Health | null; admin: boolean }

export const feedBad = (h: Health | null) => !!h && h.feeds.some((f) => f.status !== "HEALTHY");

/** Up to 6 chips from current state (spec #16). */
export function chipsFor({ active, pending, health, admin }: ChipState, now: Date = new Date()): Chip[] {
  const out: Chip[] = [];
  const live = active.filter((s) => !s.testing);
  const sig = live[0] ?? active[0];
  if (sig) {
    out.push({ label: `Track ${sig.symbol} trade`, intent: { kind: "track", sym: sig.symbol } });
    out.push({ label: "Why this signal?", intent: { kind: "why", sym: sig.symbol } });
    out.push({ label: `Chart ${sig.symbol}`, intent: { kind: "chart", sym: sig.symbol } });
  }
  const p = pending.find((s) => !s.testing) ?? pending[0];
  if (p) out.push({ label: `What's pending on ${p.symbol}?`, intent: { kind: "pending", sym: p.symbol } });
  if (health && !health.market_open) {
    const today = dayIST(now);
    out.push({ label: "Today's recap", intent: { kind: "recap", range: { label: "today", date_from: today, date_to: today } } });
    out.push({ label: "Performance this week", intent: { kind: "performance", range: parseRange("this week", now) } });
  }
  const always: Chip[] = [
    ...(admin ? [{ label: "Scan now", intent: { kind: "scan" as Kind } }] : []),
    { label: "Data health", intent: { kind: "health" } },
    { label: "Signal history", intent: { kind: "history" } },
  ];
  let all = [...out, ...always];
  if (feedBad(health)) all = [always.find((c) => c.intent.kind === "health")!, ...all.filter((c) => c.intent.kind !== "health")];
  // Keep the always-on chips when trimming to 6: drop state chips from the end first.
  while (all.length > 6) {
    const i = all.map((c) => always.includes(c)).lastIndexOf(false);
    all.splice(i >= 0 ? i : all.length - 1, 1);
  }
  return all;
}

/** Human label for an intent (feed header). */
export function describe(i: Intent): string {
  const base: Record<Kind, string> = {
    index: "Index", track: "Track trade", why: "Why this signal", chart: "Chart", chain: "Option chain", pending: "Pending",
    live: "Live signals", history: "Signal history", scans: "Scan history", trades: "Trades", performance: "Performance",
    analytics: "Analytics", recap: "Recap", health: "Data health", config: "ADX configuration", gaps: "Scan gaps",
    account: "My Trades", settings: "Settings", dashboard: "Dashboard", scan: "Scan now", help: "Commands", unknown: "Not understood",
  };
  return [base[i.kind], i.sym, i.range?.label].filter(Boolean).join(" · ");
}

/** "Open full" link for an answer, carrying its filters. */
export function pageFor(i: Intent): string | null {
  const q = (p: Record<string, string | undefined>) => {
    const s = new URLSearchParams();
    Object.entries(p).forEach(([k, v]) => v && s.set(k, v));
    const t = s.toString();
    return t ? `?${t}` : "";
  };
  const r = { date_from: i.range?.date_from, date_to: i.range?.date_to };
  switch (i.kind) {
    case "index": case "chart": case "chain": case "dashboard": return `/dashboard${q({ symbol: i.sym })}`;
    case "track": case "why": case "pending": case "live": return "/signals/live";
    case "history": return `/signals/history${q({ symbol: i.sym, ...r })}`;
    case "recap": return `/signals/history${q(r)}`;
    case "scans": return `/scans${q({ symbol: i.sym, ...r })}`;
    case "trades": return `/performance/trades${q({ symbol: i.sym })}`;
    case "performance": return `/performance${q(r)}`;
    case "analytics": return "/performance/analytics";
    case "health": return "/data-health";
    case "config": return "/strategy";
    case "gaps": return "/gaps";
    case "account": return "/account";
    case "settings": return "/settings";
    default: return null;
  }
}

export interface SysPost { key: string; text: string; tone: "good" | "bad" | "warn"; intent?: Intent }

/** Feed system posts: the same events that ring the chime (#14): new signal, exit (live, non-testing),
 *  plus scan failure and stale feed. Keys dedupe across reloads. */
export function systemPosts(sig: { active: Setup[]; exited_today: Setup[] } | null, health: Health | null): SysPost[] {
  const out: SysPost[] = [];
  const hhmm = (iso?: string | null) => iso ? new Date(iso).toLocaleTimeString("en-IN", { timeZone: IST, hour: "2-digit", minute: "2-digit", hour12: false }) : "—";
  const chime = (s: Setup) => !s.testing && !s.late;
  for (const s of (sig?.active ?? []).filter(chime))
    out.push({ key: `sig:${s.id}`, tone: "good", intent: { kind: "track", sym: s.symbol },
      text: `New ${s.symbol} ${s.direction} signal at ${hhmm(s.signal_ts)} IST, entry ${s.entry_price?.toFixed(1) ?? "—"}.` });
  for (const s of (sig?.exited_today ?? []).filter(chime)) {
    const p = s.trade?.pnl_points;
    const r = s.trade?.r_multiple;
    out.push({ key: `exit:${s.id}`, tone: (p ?? 0) >= 0 ? "good" : "bad", intent: { kind: "history", sym: s.symbol },
      text: `${s.symbol} ${s.direction} exited ${hhmm(s.exit_ts)} IST: ${s.exit_reason ?? "—"}${p != null ? `, ${p > 0 ? "+" : ""}${p.toFixed(1)} pts` : ""}${r != null ? ` (${r > 0 ? "+" : ""}${r.toFixed(2)}R)` : ""}.` });
  }
  const run = health?.last_scan;
  if (run && (run.status === "ERROR" || run.status === "PARTIAL"))
    out.push({ key: `scanfail:${run.id}`, tone: "bad", intent: { kind: "scans" }, text: `Scan #${run.id} ${run.status}.` });
  for (const f of health?.feeds ?? [])
    if (f.status !== "HEALTHY")
      out.push({ key: `stale:${f.feed}:${f.last_candle ?? ""}`, tone: "warn", intent: { kind: "health" },
        text: `${f.feed} feed ${f.status}${f.reason ? `: ${f.reason}` : ""}.` });
  return out;
}
