"""Performance analytics for the ADX strategy, measured on the underlying (index points, % and R)."""
from collections import defaultdict

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.clock import to_ist
from app.db.models import OptionLeg, ScanResult, ScanRun, SignalSetup, Trade


def _in(q, col, lo, hi):
    if lo is not None:
        q = q.where(col >= lo)
    if hi is not None:
        q = q.where(col <= hi)
    return q


def _trades(db: Session, symbol: str | None = None, version: str | None = None, exclude_late: bool = False,
            lo=None, hi=None) -> list[Trade]:
    """Closed trades; lo / hi filter on entry time (UTC)."""
    q = _in(select(Trade).where(Trade.status == "CLOSED"), Trade.entry_ts, lo, hi)
    if exclude_late:
        from app.scanner.gaps import late_setup_ids
        late = late_setup_ids(db)
        if late:
            q = q.where(Trade.setup_id.not_in(late))
    if symbol:
        q = q.where(Trade.symbol == symbol)
    if version:
        q = q.where(Trade.config_version == version)
    return list(db.scalars(q.order_by(Trade.exit_ts)))


def trade_stats(ts: list[Trade]) -> dict:
    n = len(ts)
    if n == 0:
        return {"trades": 0}
    pts = [t.pnl_points for t in ts]
    wins = [p for p in pts if p > 0]
    losses = [p for p in pts if p <= 0]
    rs = [t.r_multiple for t in ts if t.r_multiple is not None]
    eq, peak, mdd = 0.0, 0.0, 0.0
    for p in pts:
        eq += p
        peak = max(peak, eq)
        mdd = min(mdd, eq - peak)
    avg_gain = sum(wins) / len(wins) if wins else 0.0
    avg_loss = sum(losses) / len(losses) if losses else 0.0
    return {"trades": n, "wins": len(wins), "losses": len(losses), "win_rate": round(100 * len(wins) / n, 1),
            "avg_gain_points": round(avg_gain, 2), "avg_loss_points": round(avg_loss, 2),
            "risk_reward": round(avg_gain / abs(avg_loss), 2) if avg_loss else None,
            "expectancy_points": round(sum(pts) / n, 2), "expectancy_r": round(sum(rs) / len(rs), 3) if rs else None,
            "net_points": round(sum(pts), 2), "net_pct": round(sum(t.pnl_pct or 0 for t in ts), 3),
            "net_r": round(sum(rs), 2) if rs else None,
            "profit_factor": round(sum(wins) / abs(sum(losses)), 2) if losses and sum(losses) != 0 else None,
            "max_drawdown_points": round(mdd, 2),
            "avg_holding_minutes": round(sum(t.holding_minutes or 0 for t in ts) / n, 1)}


def option_stats(db: Session, ts: list[Trade]) -> dict:
    """Option R view (#1): closed option legs of these trades."""
    legs = [o for o in db.scalars(select(OptionLeg).where(OptionLeg.setup_id.in_([t.setup_id for t in ts]),
                                                          OptionLeg.status == "CLOSED"))] if ts else []
    n = len(legs)
    if n == 0:
        return {"trades": 0}
    rs = [o.option_r for o in legs if o.option_r is not None]
    wins = [o for o in legs if (o.pnl_points or 0) > 0]
    return {"trades": n, "wins": len(wins), "losses": n - len(wins), "win_rate": round(100 * len(wins) / n, 1),
            "expectancy_r": round(sum(rs) / len(rs), 3) if rs else None, "net_r": round(sum(rs), 2) if rs else None,
            "expectancy_points": round(sum(o.pnl_points for o in legs) / n, 2),
            "avg_rupees_per_lot": round(sum(o.pnl_rupees for o in legs) / n), "net_rupees_per_lot": round(sum(o.pnl_rupees for o in legs)),
            "avg_entry_premium": round(sum(o.entry_premium for o in legs) / n, 2),
            "avg_capital_per_lot": round(sum(o.entry_premium * o.lot_size for o in legs) / n),
            "live": sum(o.source == "LIVE" for o in legs), "modelled": sum(o.source == "MODELLED" for o in legs),
            "by_option_symbol": {k: sum(o.option_symbol == k for o in legs) for k in sorted({o.option_symbol for o in legs})}}


def summary(db: Session, symbol: str | None = None, version: str | None = None, exclude_late: bool = False,
            lo=None, hi=None) -> dict:
    ts = _trades(db, symbol, version, exclude_late, lo, hi)
    scans = db.scalar(select(func.count()).select_from(ScanRun)) or 0
    setups = db.scalar(select(func.count()).select_from(SignalSetup)) or 0
    sig_q = _in(select(SignalSetup.direction, func.count()).where(SignalSetup.signal_ts.is_not(None)),
                SignalSetup.signal_ts, lo, hi).group_by(SignalSetup.direction)
    by_dir = dict(db.execute(sig_q).all())
    rejected = db.scalar(select(func.count()).select_from(SignalSetup).where(SignalSetup.state.in_(("REJECTED", "EXPIRED")))) or 0
    open_trades = db.scalar(select(func.count()).select_from(Trade).where(Trade.status == "OPEN")) or 0
    return {"signals": {"total_scans": scans, "total_setups": setups, "total_signals": sum(by_dir.values()),
                        "call_signals": by_dir.get("CALL", 0), "put_signals": by_dir.get("PUT", 0),
                        "rejected_or_expired_setups": rejected, "open_trades": open_trades},
            "trading": trade_stats(ts), "option": option_stats(db, ts), "funnel": funnel(db, lo, hi)}


def funnel(db: Session, lo=None, hi=None) -> dict:
    """Gate-wise outcome of every symbol evaluation (scan_results), by candle time."""
    base = _in(select(func.count()).select_from(ScanResult), ScanResult.candle_ts, lo, hi)
    total = db.scalar(base) or 0
    g1 = db.scalar(base.where(ScanResult.gate1 == "PASS")) or 0
    g2 = db.scalar(base.where(ScanResult.gate2 == "PASS")) or 0
    atr = db.scalar(base.where(ScanResult.gate2 == "PASS", ScanResult.atr_filter == "PASS")) or 0
    vix = db.scalar(base.where(ScanResult.atr_filter == "PASS", ScanResult.vix_filter == "PASS", ScanResult.gate2 == "PASS")) or 0
    sig = db.scalar(base.where(ScanResult.final_result == "SIGNAL")) or 0
    def rate(a, b):
        return round(100 * (1 - a / b), 1) if b else None
    return {"evaluations": total, "gate1_pass": g1, "gate2_pass": g2, "atr_pass": atr, "vix_pass": vix, "signals": sig,
            "rejection_rate": {"gate1": rate(g1, total), "gate2": rate(g2, g1), "atr": rate(atr, g2), "vix": rate(vix, atr)}}


def equity_curve(db: Session, symbol: str | None = None, exclude_late: bool = False, lo=None, hi=None) -> list[dict]:
    out, eq, eqr, eqo = [], 0.0, 0.0, 0.0
    ts = _trades(db, symbol, exclude_late=exclude_late, lo=lo, hi=hi)
    opt = {o.setup_id: o.option_r for o in db.scalars(select(OptionLeg).where(
        OptionLeg.setup_id.in_([t.setup_id for t in ts]), OptionLeg.status == "CLOSED"))} if ts else {}
    for t in ts:
        eq += t.pnl_points
        eqr += t.r_multiple or 0
        eqo += opt.get(t.setup_id) or 0
        out.append({"ts": t.exit_ts.isoformat(), "symbol": t.symbol, "pnl_points": t.pnl_points, "cum_points": round(eq, 2),
                    "r": t.r_multiple, "cum_r": round(eqr, 3), "option_r": opt.get(t.setup_id), "cum_option_r": round(eqo, 3)})
    return out


def _bucket(v, edges, labels):
    if v is None:
        return "n/a"
    for e, lab in zip(edges, labels):
        if v < e:
            return lab
    return labels[-1]


def analytics(db: Session, exclude_late: bool = False, lo=None, hi=None) -> dict:
    ts = _trades(db, exclude_late=exclude_late, lo=lo, hi=hi)
    dims = {
        "symbol": lambda t: t.symbol,
        "direction": lambda t: t.direction,
        "hour": lambda t: f"{to_ist(t.entry_ts):%H}:00",
        "weekday": lambda t: f"{to_ist(t.entry_ts):%a}",
        "breakout_strength": lambda t: _bucket(t.breakout_adx_change, [1, 2, 3], ["<1", "1–2", "2–3", "3+"]),
        "adx15": lambda t: _bucket(t.adx15_entry, [15, 20, 25, 30], ["<15", "15–20", "20–25", "25–30", "30+"]),
        "atr_status": lambda t: t.atr_status or "n/a",
        "vix_regime": lambda t: _bucket(t.vix_entry, [13, 18], ["LOW (<13)", "NORMAL (13–18)", "HIGH (18+)"]),
    }
    out = {}
    for name, fn in dims.items():
        groups = defaultdict(list)
        for t in ts:
            groups[fn(t)].append(t)
        out[name] = [{"bucket": k, **trade_stats(v)} for k, v in sorted(groups.items())]
    hist = defaultdict(int)
    for t in ts:
        r = t.r_multiple if t.r_multiple is not None else 0
        hist[max(-3.0, min(3.0, round(r * 2) / 2))] += 1
    out["r_distribution"] = [{"r": k, "count": v} for k, v in sorted(hist.items())]
    sig_hours = defaultdict(int)
    for s in db.scalars(_in(select(SignalSetup).where(SignalSetup.signal_ts.is_not(None)), SignalSetup.signal_ts, lo, hi)):
        sig_hours[f"{to_ist(s.signal_ts):%H}:00"] += 1
    out["signals_by_hour"] = [{"hour": k, "count": v} for k, v in sorted(sig_hours.items())]
    return out
