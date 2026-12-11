import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { api, Health } from "../api/client";
import { relative, timeIST } from "../lib/format";
import { useSignalChime } from "../lib/chime";
import { useRole } from "../lib/role";
import { useApi, useRefresh } from "../lib/hooks";

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button onClick={() => onChange(!on)} className="flex items-center gap-2 text-xs text-ink-soft hover:text-ink" aria-pressed={on}>
      <span className={`relative h-4 w-7 rounded-full transition-colors ${on ? "bg-accent" : "bg-line"}`}>
        <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${on ? "left-3.5" : "left-0.5"}`} />
      </span>
      {label}
    </button>
  );
}

/** No sidebar (#16): the brand goes home to the chat. */
function HomeLink() {
  return (
    <Link to="/" title="Chat home" className="text-lg font-extrabold tracking-wider text-white">OSCOUT</Link>
  );
}

/** Round chat icon, bottom right, on every page except the chat itself. */
function ChatFab() {
  return (
    <Link to="/" aria-label="Back to chat" title="Back to chat"
      className="fixed bottom-5 right-5 z-40 grid h-12 w-12 place-items-center rounded-full bg-accent-strong text-white shadow-lg hover:bg-accent-deep">
      <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.5 4v-4h0A1.5 1.5 0 0 1 4 14.5z" />
        <circle cx="8.5" cy="9.5" r="1" fill="currentColor" stroke="none" /><circle cx="12" cy="9.5" r="1" fill="currentColor" stroke="none" /><circle cx="15.5" cy="9.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    </Link>
  );
}

export function Header({ health, reload, left }: { health: Health | null; reload: () => void; left?: React.ReactNode }) {
  const { autoRefresh, setAutoRefresh, bump } = useRefresh();
  const [scanning, setScanning] = useState(false);
  const signals = useApi(api.activeSignals, [], 15000, true);  // chime polls even with Auto Refresh off
  const { muted, setMuted, blocked } = useSignalChime(
    signals.data?.active.filter((s) => !s.testing && !s.late).map((s) => s.id),  // Testing indexes (#19) and late fills (#2) don't chime
    signals.data?.exited_today.filter((s) => !s.testing && !s.late).map((s) => s.id),
    signals.data?.rejected_today?.filter((s) => !s.testing && !s.late).map((s) => s.id));
  const [msg, setMsg] = useState<string | null>(null);
  const admin = useRole() === "admin";

  const scan = async () => {
    setScanning(true);
    setMsg(null);
    try {
      const r = await api.scanNow();
      setMsg(`Scan #${r.run.id} ${r.run.status}`);
      bump();
      reload();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setScanning(false);
    }
  };
  const connect = async () => {
    try {
      const r = await api.connect();
      // same-tab navigation: Safari/Chrome block window.open() after an await (popup blocker).
      // Kite redirects back to the backend callback, which stores the token and returns here.
      if (r.login_url) window.location.href = r.login_url;
      else setMsg(r.message ?? "Connected");
    } catch (e) {
      setMsg(e instanceof Error ? e.message : String(e));
    }
  };
  const feeds = health?.feeds ?? [];
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-panel/95 backdrop-blur">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-2.5 min-h-14">
        {left}
        <div className="flex items-center gap-2 text-sm">
          <span className={`h-2 w-2 rounded-full ${health?.connected ? "bg-good" : "bg-bad"}`} />
          <span className={health?.connected ? "text-ink" : "text-bad"}>{health ? (health.connected ? "Connected" : "Disconnected") : "…"}</span>
          {health && <span className="text-xs text-ink-faint uppercase">{health.provider}</span>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {feeds.map((f) => (
            <span key={f.feed} title={f.reason ?? `Last candle ${f.last_candle ?? "—"}`}
              className={`rounded border px-1.5 py-0.5 text-xs font-medium ${f.status === "HEALTHY" ? "border-line text-ink-soft" : "border-bad/50 text-bad"}`}>
              {f.feed} {f.status === "HEALTHY" ? "✓" : "✕"}
            </span>
          ))}
        </div>
        <div className="flex items-center gap-4 text-xs text-ink-soft">
          <span>Market <b className={health?.market_open ? "text-good" : "text-ink-faint"}>{health?.market_open ? "OPEN" : "CLOSED"}</b></span>
          <span>Last scan <b className="num text-ink">{timeIST(health?.last_scan?.started_at)}</b></span>
          <span>Next <b className="num text-ink">{health?.auto_scan.enabled ? timeIST(health.auto_scan.next_run) : "off"}</b>
            {health?.auto_scan.enabled && <span className="text-ink-faint"> ({relative(health.auto_scan.next_run)})</span>}</span>
        </div>
        <div className="ml-auto flex items-center gap-4">
          {admin && <Toggle on={!!health?.auto_scan.runtime_enabled} label="Auto Scan"
            onChange={async (v) => { await api.setAutoScan(v); reload(); }} />}
          <Toggle on={autoRefresh} label="Auto Refresh" onChange={setAutoRefresh} />
          <Toggle on={!muted} label="Sound" onChange={(v) => setMuted(!v)} />
          {blocked && <span className="rounded border border-warn/60 px-2 py-1 text-xs text-warn animate-pulse"
            title="Browsers block sound until you click the page after it loads (also after CONNECT). Click anywhere once.">
            Click page to enable sound</span>}
          {!admin ? (
            <span className="rounded border border-line px-2 py-1 text-xs text-ink-soft" title="Shared read-only view">View only</span>
          ) : health?.connected ? (
            <button className="btn border-good/50 text-good hover:text-good" disabled={health.provider !== "kite"}
              title={health.provider === "kite" ? `Kite session valid for ${health.session_date ?? "today"} — click to reconnect` : "Mock data provider"}
              onClick={connect}>
              <span className="h-2 w-2 rounded-full bg-good" />CONNECTED
            </button>
          ) : (
            <button className="btn border-warn/60 text-warn" onClick={connect} title="Log in to Kite to start live data">CONNECT</button>
          )}
          {admin && <button className="btn-primary px-5" onClick={scan} disabled={scanning}>{scanning ? "SCANNING…" : "SCAN NOW"}</button>}
        </div>
      </div>
      {msg && <div className="px-5 pb-2 text-xs text-ink-soft">{msg}</div>}
    </header>
  );
}

export default function Layout() {
  const { data, reload } = useApi(api.health, [], 15000);
  const chat = useLocation().pathname === "/";  // #16: the chat screen manages its own scroll (feed) and pinned composer
  return (
    <div className="flex h-full">
      <div className="flex-1 min-w-0 flex flex-col">
        <Header health={data} reload={reload} left={<HomeLink />} />
        {chat ? (
          <main className="flex-1 min-h-0"><Outlet context={{ health: data }} /></main>
        ) : (
          <main className="flex-1 overflow-y-auto px-5 py-5 md:px-7">
            <Outlet context={{ health: data }} />
            <footer className="mt-8 text-xs text-ink-faint">Educational tool, not investment advice.</footer>
            <ChatFab />
          </main>
        )}
      </div>
    </div>
  );
}
