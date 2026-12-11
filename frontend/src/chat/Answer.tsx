import { ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, Setup } from "../api/client";
import { CandleChart } from "../components/CandleChart";
import { LineChart } from "../components/Charts";
import { Commentary } from "../components/Commentary";
import { ChainPanel } from "../components/OptionChain";
import { Pipeline } from "../components/Pipeline";
import { SignalCard } from "../components/SignalCard";
import { Badge, Dir, ErrorNote, Stat } from "../components/ui";
import { dateTimeIST, minutes, n, relative, signed } from "../lib/format";
import { useApi } from "../lib/hooks";
import { Chip, COMMANDS, Intent, pageFor } from "./router";

/** Inline answers: existing components fed by the same client.ts calls as the pages, re-fetched on render. */

const ROWS = 10;
const pnlTone = (v?: number | null) => ((v ?? 0) > 0 ? "text-good" : v ? "text-bad" : "text-ink-faint");
const Muted = ({ children }: { children: ReactNode }) => <p className="text-sm text-ink-faint">{children}</p>;

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead><tr>{head.map((h, i) => <th key={i} className="th">{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className="td">{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

/** Signal for the ask: the open one on that index, else the first open one. */
const pick = (list: Setup[], sym?: string) => (sym ? list.find((s) => s.symbol === sym) : list[0]);

function IndexAnswer({ sym }: { sym: string }) {
  const latest = useApi(api.latest, [], 30000);
  const sig = useApi(api.activeSignals, [], 15000);
  const r = latest.data?.symbols[sym];
  const s = pick(sig.data?.active ?? [], sym);
  if (latest.error) return <ErrorNote error={latest.error} />;
  if (!latest.data) return <Muted>Loading…</Muted>;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        {s ? <SignalCard s={s} /> : <p className="text-sm">No open {sym} signal. State <Badge s={r?.state} /></p>}
        {r ? <Pipeline r={r} compact /> : <Muted>No scan yet for {sym}.</Muted>}
      </div>
      <Commentary c={r?.details?.commentary ?? r?.commentary} />
    </div>
  );
}

function TrackAnswer({ sym, why }: { sym?: string; why?: boolean }) {
  const sig = useApi(api.activeSignals, [], 15000);
  const latest = useApi(api.latest, [], 30000);
  if (sig.error) return <ErrorNote error={sig.error} />;
  if (!sig.data) return <Muted>Loading…</Muted>;
  const s = pick(sig.data.active, sym);
  if (!s) return <Muted>No open {sym ?? ""} trade right now.</Muted>;
  const t = s.tracking;
  const r = latest.data?.symbols[s.symbol];
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <SignalCard s={s} />
      <div className="space-y-3">
        {t && (
          <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
            <dt className="text-ink-faint">Now ({dateTimeIST(t.ts)})</dt><dd className="num text-right">{n(t.price, 2)}</dd>
            <dt className="text-ink-faint">P&amp;L</dt><dd className={`num text-right font-semibold ${pnlTone(t.pnl_points)}`}>{signed(t.pnl_points)} pts · {signed(t.r, 2)}R</dd>
            <dt className="text-ink-faint">Stop{t.stop_moved ? " (moved)" : ""} / target</dt><dd className="num text-right">{n(t.stop, 1)} / {n(t.target, 1)}</dd>
            <dt className="text-ink-faint">To stop / target</dt><dd className="num text-right">{n(t.to_stop, 0)} / {n(t.to_target, 0)}</dd>
            <dt className="text-ink-faint">Held · left</dt><dd className="num text-right">{t.held} · {t.candles_left} candles</dd>
            <dt className="text-ink-faint">Verdict</dt><dd className="text-right"><Badge s={t.verdict} /></dd>
          </dl>
        )}
        {t?.reasons.length ? <p className="text-xs text-ink-soft">{t.reasons.join(" · ")}</p> : null}
        {why && <Commentary c={r?.details?.commentary ?? r?.commentary} />}
      </div>
    </div>
  );
}

function PendingAnswer({ sym }: { sym?: string }) {
  const sig = useApi(api.activeSignals, [], 15000);
  const latest = useApi(api.latest, [], 30000);
  if (sig.error) return <ErrorNote error={sig.error} />;
  if (!sig.data) return <Muted>Loading…</Muted>;
  const rows = sig.data.pending.filter((s) => !sym || s.symbol === sym);
  const r = sym ? latest.data?.symbols[sym] : null;
  return (
    <div className="space-y-3">
      {rows.length ? (
        <Table head={["Breakout", "Symbol", "Direction", "ADX", "Compression", "State"]} rows={rows.map((s) => [
          <span className="num">{dateTimeIST(s.breakout_ts)}</span>, s.symbol, <Dir d={s.direction} />,
          <span className="num">{n(s.breakout?.adx_before)} → {n(s.breakout?.adx_at)}</span>,
          <span className="num">{s.breakout?.compression_candles} candles</span>, <Badge s={s.state} />])} />
      ) : <Muted>Nothing waiting for 15m confirmation{sym ? ` on ${sym}` : ""}.</Muted>}
      {r && <Commentary c={r.details?.commentary ?? r.commentary} />}
    </div>
  );
}

function LiveAnswer() {
  const sig = useApi(api.activeSignals, [], 15000);
  if (sig.error) return <ErrorNote error={sig.error} />;
  if (!sig.data) return <Muted>Loading…</Muted>;
  return (
    <div className="space-y-2">
      {sig.data.active.length
        ? <div className="grid gap-4 lg:grid-cols-2">{sig.data.active.map((s) => <SignalCard key={s.id} s={s} />)}</div>
        : <Muted>No active signal.</Muted>}
      <p className="text-xs text-ink-faint">{sig.data.pending.length} waiting for confirmation · {sig.data.exited_today.length} exited today</p>
    </div>
  );
}

function ChartAnswer({ sym }: { sym: string }) {
  const c = useApi(() => api.candles(sym, "5m", 300), [sym], 60000);
  const sig = useApi(api.activeSignals, [], 15000);
  const setups = [...(sig.data?.active ?? []), ...(sig.data?.exited_today ?? [])].filter((s) => s.symbol === sym);
  return c.data?.length ? <CandleChart candles={c.data} setups={setups} height={320} /> : <Muted>{c.error ?? "Loading candles…"}</Muted>;
}

function ChainAnswer({ sym }: { sym: string }) {
  const { data, error } = useApi(() => api.chain(sym), [sym], 15000);
  return <ChainPanel sym={sym} c={data} error={error} />;
}

function HistoryAnswer({ i }: { i: Intent }) {
  const p = { symbol: i.sym, date_from: i.range?.date_from, date_to: i.range?.date_to, limit: ROWS };
  const { data, error } = useApi(() => api.signalHistory(p), [JSON.stringify(p)]);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Muted>Loading…</Muted>;
  if (!data.items.length) return <Muted>No setups{i.range ? ` ${i.range.label}` : ""}.</Muted>;
  return (
    <>
      <Table head={["Time", "Symbol", "Direction", "Result", "Status", "P&L", "Opt R"]} rows={data.items.map((s) => [
        <span className="num">{dateTimeIST(s.signal_ts ?? s.breakout_ts)}</span>, s.symbol, <Dir d={s.direction} />,
        s.signal_ts ? <Badge s="SIGNAL" label={`${s.direction} BUY${s.late ? " · LATE" : ""}`} /> : <span className="text-xs text-ink-faint" title={s.closed_reason ?? ""}>{s.state === "EXPIRED" ? "EXPIRED" : "REJECTED"}</span>,
        <Badge s={s.state} />,
        <span className={`num ${pnlTone(s.trade?.pnl_points)}`}>{s.trade?.pnl_points != null ? `${signed(s.trade.pnl_points)} pts` : "—"}</span>,
        <span className={`num ${pnlTone(s.option?.option_r)}`}>{signed(s.option?.option_r, 2)}</span>])} />
      <p className="mt-1 text-xs text-ink-faint">{Math.min(ROWS, data.items.length)} of {data.total}</p>
    </>
  );
}

function ScansAnswer({ i }: { i: Intent }) {
  const p = { symbol: i.sym, date_from: i.range?.date_from, date_to: i.range?.date_to, limit: ROWS };
  const { data, error } = useApi(() => api.scanHistory(p), [JSON.stringify(p)], 30000);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Muted>Loading…</Muted>;
  if (!data.items.length) return <Muted>No scans{i.range ? ` ${i.range.label}` : ""}.</Muted>;
  return (
    <>
      <Table head={["Candle", "Symbol", "5M ADX", "15M ADX", "State", "Final", "Reason"]} rows={data.items.map((r) => [
        <span className="num">{dateTimeIST(r.candle_ts)}</span>, r.symbol, <span className="num">{n(r.adx5)}</span>, <span className="num">{n(r.adx15)}</span>,
        <Badge s={r.state} />, r.final_result === "SIGNAL" ? <Badge s="SIGNAL" label={`${r.direction} BUY`} /> : <span className="text-xs text-ink-faint">NO SIGNAL</span>,
        <span className="text-xs text-ink-soft">{r.rejection_reason ?? r.reason ?? ""}</span>])} />
      <p className="mt-1 text-xs text-ink-faint">{Math.min(ROWS, data.items.length)} of {data.total}</p>
    </>
  );
}

function TradesAnswer({ i }: { i: Intent }) {
  const { data, error } = useApi(() => api.trades({ symbol: i.sym }), [i.sym]);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Muted>Loading…</Muted>;
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const rows = data.filter((t) => !i.range || (day(t.entry_ts) >= i.range.date_from && day(t.entry_ts) <= i.range.date_to));
  if (!rows.length) return <Muted>No trades{i.range ? ` ${i.range.label}` : ""}.</Muted>;
  return (
    <>
      <Table head={["Entry", "Symbol", "Direction", "Exit reason", "P&L pts", "R", "Opt R", "Held", "Status"]} rows={rows.slice(0, ROWS).map((t) => [
        <span className="num">{dateTimeIST(t.entry_ts)}</span>, t.symbol, <Dir d={t.direction} />, <span className="text-xs">{t.exit_reason ?? "—"}</span>,
        <span className={`num ${pnlTone(t.pnl_points)}`}>{signed(t.pnl_points)}</span>, <span className="num">{signed(t.r_multiple, 2)}</span>,
        <span className={`num ${pnlTone(t.option?.option_r)}`}>{signed(t.option?.option_r, 2)}</span>, <span className="num">{minutes(t.holding_minutes)}</span>, <Badge s={t.status} />])} />
      <p className="mt-1 text-xs text-ink-faint">{Math.min(ROWS, rows.length)} of {rows.length}</p>
    </>
  );
}

function PerformanceAnswer({ i, chart = true }: { i: Intent; chart?: boolean }) {
  const rg = { date_from: i.range?.date_from, date_to: i.range?.date_to };
  const sum = useApi(() => api.summary(i.sym, false, rg), [JSON.stringify(rg), i.sym], 60000);
  const eq = useApi(() => (chart ? api.equity(false, rg) : Promise.resolve([])), [JSON.stringify(rg), chart], 60000);
  if (sum.error) return <ErrorNote error={sum.error} />;
  const t = sum.data?.trading;
  const s = sum.data?.signals;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
        <Stat label="Signals" value={s?.total_signals ?? "—"} sub={`${s?.call_signals ?? 0} CALL · ${s?.put_signals ?? 0} PUT`} />
        <Stat label="Win Rate" value={t?.trades ? `${t.win_rate}%` : "—"} sub={`${t?.wins ?? 0}W / ${t?.losses ?? 0}L`} />
        <Stat label="Expectancy" value={t?.trades ? `${signed(t.expectancy_r, 3)} R` : "—"} />
        <Stat label="Net P&L" value={t?.trades ? `${signed(t.net_points)} pts` : "—"} sub={t?.net_r != null ? `${signed(t.net_r, 2)} R` : undefined} />
        <Stat label="Open" value={s?.open_trades ?? "—"} />
      </div>
      {chart && <LineChart label="Cumulative P&L" points={(eq.data ?? []).map((p) => ({ x: dateTimeIST(p.ts), y: p.cum_points, tip: `${p.symbol} ${signed(p.pnl_points)} pts` }))} />}
    </div>
  );
}

function AnalyticsAnswer() {
  const { data, error } = useApi(() => api.analytics(), [], 60000);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Muted>Loading…</Muted>;
  const rows = (k: string) => (data[k] ?? []).map((r: any) => [r.bucket, <span className="num">{r.trades}</span>, <span className="num">{r.win_rate ?? "—"}%</span>, <span className={`num ${pnlTone(r.net_points)}`}>{signed(r.net_points)}</span>]);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <Table head={["Index", "Trades", "Win", "Net pts"]} rows={rows("symbol")} />
      <Table head={["Direction", "Trades", "Win", "Net pts"]} rows={rows("direction")} />
    </div>
  );
}

function HealthAnswer() {
  const { data, error } = useApi(api.health, [], 15000);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Muted>Loading…</Muted>;
  return (
    <>
      <p className="mb-2 text-sm">{data.connected ? "Connected" : "Disconnected"} · {data.provider} · market {data.market_open ? "open" : "closed"}</p>
      <Table head={["Feed", "Status", "Last candle", "Last sync", "Note"]} rows={data.feeds.map((f) => [
        f.feed, <Badge s={f.status} />, <span className="num">{dateTimeIST(f.last_candle)}</span>, <span className="num">{f.last_sync ? relative(f.last_sync) : "—"}</span>,
        <span className="text-xs text-bad">{f.last_error ?? f.reason ?? ""}</span>])} />
    </>
  );
}

function ConfigAnswer() {
  const { data, error } = useApi(api.config, []);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Muted>Loading…</Muted>;
  return (
    <>
      <p className="mb-2 text-xs text-ink-faint">Version {data.version} · read only, edit on its page</p>
      <div className="grid gap-4 md:grid-cols-2">
        {data.schema.map((g) => (
          <div key={g.key}>
            <div className="text-xs uppercase tracking-widest text-ink-faint mb-1">{g.title}</div>
            <dl className="grid grid-cols-[1fr_auto] gap-x-4 text-sm">
              {g.params.map((p) => [<dt key={`${p.key}t`} className="text-ink-soft">{p.title}</dt>,
                <dd key={`${p.key}v`} className="num text-right">{String(data.params[g.key]?.[p.key] ?? "—")}</dd>])}
            </dl>
          </div>
        ))}
      </div>
    </>
  );
}

function GapsAnswer() {
  const { data, error } = useApi(() => api.gaps(), []);
  if (error) return <ErrorNote error={error} />;
  if (!data) return <Muted>Loading…</Muted>;
  return <p className="text-sm">{data.total_missing} missing candles from {data.from} to {data.to}{data.replay_pending ? ` · ${data.replay_pending} to replay` : ""}.</p>;
}

export function HelpAnswer({ chips, admin, onAsk, note }: { chips: Chip[]; admin: boolean; onAsk: (text: string) => void; note?: string }) {
  return (
    <div className="space-y-2 text-sm">
      {note && <p className="text-ink-soft">{note}</p>}
      <div className="flex flex-wrap gap-1.5">
        <span className="text-ink-faint">Try:</span>
        {chips.map((c) => <button key={c.label} className="chip" onClick={() => onAsk(c.label)}>{c.label}</button>)}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-ink-faint">
        {COMMANDS.filter((c) => admin || !c.admin).map((c) => <button key={c.cmd} className="hover:text-ink" onClick={() => onAsk(c.cmd)}>{c.cmd}</button>)}
      </div>
    </div>
  );
}

export function Answer({ i, result }: { i: Intent; result?: string }) {
  const body = (() => {
    switch (i.kind) {
      case "index": return <IndexAnswer sym={i.sym ?? "NIFTY"} />;
      case "track": return <TrackAnswer sym={i.sym} />;
      case "why": return <TrackAnswer sym={i.sym} why />;
      case "pending": return <PendingAnswer sym={i.sym} />;
      case "live": return <LiveAnswer />;
      case "chart": return <ChartAnswer sym={i.sym ?? "NIFTY"} />;
      case "chain": return <ChainAnswer sym={i.sym ?? "NIFTY"} />;
      case "history": return <HistoryAnswer i={i} />;
      case "scans": return <ScansAnswer i={i} />;
      case "trades": return <TradesAnswer i={i} />;
      case "performance": return <PerformanceAnswer i={i} />;
      case "recap": return <div className="space-y-3"><PerformanceAnswer i={i} chart={false} /><HistoryAnswer i={i} /></div>;
      case "analytics": return <AnalyticsAnswer />;
      case "health": return <HealthAnswer />;
      case "config": return <ConfigAnswer />;
      case "gaps": return <GapsAnswer />;
      case "scan": return <p className="text-sm">{result ?? "Scanning…"}</p>;
      default: return <Muted>Open the full page.</Muted>;
    }
  })();
  const to = pageFor(i);
  return (
    <div>
      {body}
      {to && <div className="mt-2 text-right"><Link to={to} className="text-xs text-accent hover:underline">open full ↗</Link></div>}
    </div>
  );
}
