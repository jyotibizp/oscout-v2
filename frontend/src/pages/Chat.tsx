import { useEffect, useMemo, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { api, Health, ScanResult, Setup } from "../api/client";
import { Answer, HelpAnswer } from "../chat/Answer";
import { chipsFor, COMMANDS, describe, Intent, route, systemPosts } from "../chat/router";
import { Badge } from "../components/ui";
import { signed } from "../lib/format";
import { useApi, useRefresh } from "../lib/hooks";
import { useRole } from "../lib/role";
import { useSymbols } from "../lib/symbols";

/** #16 chat-native home: live strip, feed of asks + inline answers, chips + text box. Rule-based, no AI. */

export interface Item { id: string; ts: number; who: "me" | "bot" | "sys"; text?: string; intent?: Intent; result?: string; note?: string; tone?: "good" | "bad" | "warn" }

const FEED_KEY = "oscout.chatFeed";
const SEEN_KEY = "oscout.chatSeen";
const MAX_ITEMS = 50;

const load = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v ? (JSON.parse(v) as T) : d; } catch { return d; } };
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };
let seq = 0;
const newId = () => `${Date.now()}-${seq++}`;

/** Feed kept per browser, last 50 items. */
function useFeed(): [Item[], (add: Item[]) => void, (id: string, patch: Partial<Item>) => void, () => void] {
  const [items, setItems] = useState<Item[]>(() => load<Item[]>(FEED_KEY, []));
  useEffect(() => save(FEED_KEY, items), [items]);
  const add = (add: Item[]) => setItems((xs) => [...xs, ...add].slice(-MAX_ITEMS));
  const patch = (id: string, p: Partial<Item>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));
  return [items, add, patch, () => setItems([])];
}

const DOT: Record<string, string> = { PASS: "bg-good", FAIL: "bg-bad", WAIT: "bg-warn", SKIP: "bg-line" };

function MiniCard({ sym, testing, r, sig, onTap }: { sym: string; testing: boolean; r?: ScanResult | null; sig?: Setup; onTap: () => void }) {
  const gates: [string, string | undefined][] = [["Gate 1", r?.gate1], ["Gate 2", r?.gate2], ["ATR", r?.atr_filter], ["VIX", r?.vix_filter]];
  const R = sig?.tracking?.r;
  return (
    <button onClick={onTap} aria-label={`show ${sym}`}
      className={`card shrink-0 min-w-[200px] px-4 py-2.5 text-left hover:border-accent ${testing ? "opacity-50" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-bold tracking-wide">{sym}{testing && <span className="ml-1.5 text-[10px] font-medium text-ink-faint">TEST</span>}</span>
        <Badge s={sig ? "ACTIVE" : r?.state ?? "—"} label={sig ? `${sig.direction} open` : undefined} />
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-3">
        <span className="flex gap-1" aria-label="gates">
          {gates.map(([k, s]) => <span key={k} title={`${k} ${s ?? "—"}`} className={`h-2 w-2 rounded-full ${DOT[s ?? "SKIP"] ?? "bg-line"}`} />)}
        </span>
        {sig && <span className={`num text-xs font-semibold ${(R ?? 0) >= 0 ? "text-good" : "text-bad"}`}>{signed(R, 2)}R</span>}
      </div>
    </button>
  );
}

export default function Chat() {
  const ctx = useOutletContext<{ health: Health | null } | undefined>();
  const health = ctx?.health ?? null;
  const admin = useRole() === "admin";
  const symbols = useSymbols();
  const { tick } = useRefresh();
  const latest = useApi(api.latest, [], 30000);
  const sig = useApi(api.activeSignals, [], 15000, true);
  const [items, add, patch, clear] = useFeed();
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);

  const chips = useMemo(() => chipsFor({ active: sig.data?.active ?? [], pending: sig.data?.pending ?? [], health, admin }), [sig.data, health, admin]);

  // System posts (new signal, exit, scan failure, stale feed), deduped across reloads; the first visit only seeds.
  useEffect(() => {
    if (!sig.data && !health) return;
    const posts = systemPosts(sig.data, health);
    const seen = load<string[] | null>(SEEN_KEY, null);
    const fresh = seen ? posts.filter((p) => !seen.includes(p.key)) : [];
    save(SEEN_KEY, [...(seen ?? []), ...posts.map((p) => p.key).filter((k) => !seen?.includes(k))].slice(-300));
    if (fresh.length) add(fresh.map((p) => ({ id: newId(), ts: Date.now(), who: "sys", text: p.text, intent: p.intent, tone: p.tone })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig.data, health]);

  useEffect(() => {  // again after answers load their data
    const go = () => end.current?.scrollIntoView?.({ block: "end" });
    go();
    const t = setTimeout(go, 800);
    return () => clearTimeout(t);
  }, [items.length]);

  const ask = async (q: string, given?: Intent) => {
    const t = q.trim();
    if (!t) return;
    setText("");
    const i = given ?? route(t);
    const me: Item = { id: newId(), ts: Date.now(), who: "me", text: t };
    const adminOnly = COMMANDS.find((c) => c.kind === i.kind)?.admin && !admin;
    if (i.kind === "unknown" || i.kind === "help" || adminOnly) {
      const note = adminOnly ? "That one is admin only." : i.kind === "unknown" ? "I didn't get that." : undefined;
      add([me, { id: newId(), ts: Date.now(), who: "bot", intent: { kind: "help" }, note }]);
      return;
    }
    const bot: Item = { id: newId(), ts: Date.now(), who: "bot", intent: i };
    add([me, bot]);
    if (i.kind === "scan") {
      try {
        const r = await api.scanNow();
        patch(bot.id, { result: `Scan #${r.run.id} ${r.run.status}: ${r.results.map((x) => `${x.symbol} ${x.final_result === "SIGNAL" ? `${x.direction} SIGNAL` : x.state}`).join(" · ")}` });
        latest.reload();
        sig.reload();
      } catch (e) {
        patch(bot.id, { result: `Scan failed: ${e instanceof Error ? e.message : String(e)}` });
      }
    }
  };

  const slash = text.startsWith("/") ? COMMANDS.filter((c) => (admin || !c.admin) && c.cmd.startsWith(text.split(/\s+/)[0].toLowerCase())) : [];

  return (
    <div className="flex h-full flex-col" data-tick={tick}>
      <div className="shrink-0 px-5 md:px-7 pt-4 pb-3 flex gap-3 overflow-x-auto" aria-label="Live strip">
        {symbols.map(({ symbol, testing }) => (
          <MiniCard key={symbol} sym={symbol} testing={testing} r={latest.data?.symbols[symbol]}
            sig={sig.data?.active.find((s) => s.symbol === symbol)} onTap={() => ask(`show ${symbol}`, { kind: "index", sym: symbol })} />
        ))}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-5 md:px-7 pb-4 space-y-3" aria-label="Feed">
        {!items.length && <p className="py-10 text-center text-sm text-ink-faint">Ask below, tap a chip, or type / for commands.</p>}
        {items.map((it) => it.who === "me" ? (
          <div key={it.id} className="flex justify-end">
            <span className="rounded-2xl rounded-br-sm bg-accent-strong px-3.5 py-1.5 text-sm text-white">{it.text}</span>
          </div>
        ) : it.who === "sys" ? (
          <div key={it.id} className={`flex flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-sm ${it.tone === "bad" ? "border-bad/40" : it.tone === "warn" ? "border-warn/40" : "border-good/40"}`}>
            <span className="text-xs uppercase tracking-widest text-ink-faint">System</span>
            <span>{it.text}</span>
            {it.intent && <button className="chip ml-auto" onClick={() => ask(describe(it.intent!), it.intent)}>{describe(it.intent)}</button>}
          </div>
        ) : (
          <div key={it.id} className="card p-4">
            <div className="mb-2 text-xs uppercase tracking-widest text-ink-faint">{it.intent ? describe(it.intent.kind === "help" ? { kind: "help" } : it.intent) : ""}</div>
            {it.intent?.kind === "help"
              ? <HelpAnswer chips={chips} admin={admin} onAsk={(q) => ask(q)} note={it.note} />
              : it.intent && <Answer i={it.intent} result={it.result} />}
          </div>
        ))}
        <div ref={end} />
      </div>

      <div className="shrink-0 border-t border-line bg-panel/95 px-5 md:px-7 pt-3 pb-2">
        {slash.length > 0 && (
          <ul className="card mb-2 max-h-60 overflow-y-auto py-1" role="listbox" aria-label="Commands">
            {slash.map((c) => (
              <li key={c.cmd}><button className="flex w-full gap-3 px-3 py-1.5 text-left text-sm hover:bg-raise" onClick={() => ask(c.cmd)}>
                <span className="num text-accent">{c.cmd}</span><span className="text-ink-soft">{c.label}</span></button></li>
            ))}
          </ul>
        )}
        <div className="mb-2 flex flex-wrap gap-1.5" aria-label="Suggestions">
          {chips.map((c) => <button key={c.label} className="chip" onClick={() => ask(c.label, c.intent)}>{c.label}</button>)}
          {items.length > 0 && <button className="ml-auto text-xs text-ink-faint hover:text-ink" onClick={clear}>Clear</button>}
        </div>
        <form onSubmit={(e) => { e.preventDefault(); ask(text); }} className="flex gap-2">
          <input className="input flex-1 !py-2" placeholder='Ask: "nifty", "history yesterday", "trades this week", "why", "health" or /' value={text}
            onChange={(e) => setText(e.target.value)} aria-label="Ask" />
          <button className="btn-primary !px-3" type="submit" aria-label="Send" title="Send (Enter)">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4 20-7z" />
            </svg>
          </button>
        </form>
        <p className="mt-1.5 text-[11px] text-ink-faint">Rule-based answers from scanner data, no AI · Educational tool, not investment advice.</p>
      </div>
    </div>
  );
}
