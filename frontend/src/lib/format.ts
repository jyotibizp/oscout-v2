const IST = "Asia/Kolkata";

export const timeIST = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleTimeString("en-IN", { timeZone: IST, hour: "2-digit", minute: "2-digit", hour12: false }) : "—";

export const dateTimeIST = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", { timeZone: IST, day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })
    : "—";

export const dateIST = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-IN", { timeZone: IST, day: "2-digit", month: "short", year: "numeric" }) : "—";

export const n = (v?: number | null, d = 1) => (v === null || v === undefined || Number.isNaN(v) ? "—" : v.toFixed(d));
export const signed = (v?: number | null, d = 1) => (v === null || v === undefined ? "—" : `${v > 0 ? "+" : ""}${v.toFixed(d)}`);
export const minutes = (m?: number | null) => (m === null || m === undefined ? "—" : m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m` : `${Math.round(m)}m`);
export const relative = (iso?: string | null) => {
  if (!iso) return "—";
  const s = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const a = Math.abs(s);
  const txt = a < 60 ? `${a}s` : a < 3600 ? `${Math.round(a / 60)}m` : `${Math.round(a / 3600)}h`;
  return s >= 0 ? `in ${txt}` : `${txt} ago`;
};

/** "SENSEX 82000 PE · 17 Dec" for an option leg (#1 / #25). */
export const optionLabel = (o?: { option_symbol: string; strike: number; option_type: string; expiry: string } | null) =>
  o ? `${o.option_symbol} ${o.strike} ${o.option_type} · ${new Date(o.expiry + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}` : "—";
