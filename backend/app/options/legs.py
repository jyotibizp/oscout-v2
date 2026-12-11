"""Option leg per signal (#1, #25): strike nearest 0.70 delta, premium entry / stop / target, exit premium, option R.

- Expiry and option index: app.options.expiry.pick (cross-index for NIFTY / SENSEX).
- Cross-index leg: the option index's price on the same candles; stop / target scaled by price (same % move).
- Premium stop / target = Black-Scholes at the index stop / target, entry IV, time left at entry. Display only.
- LIVE: real-time scan on the signal candle -> chain LTP / IV / delta. Otherwise MODELLED: IV = India VIX.
- Exit: chain LTP when the exit fires in a live scan, else Black-Scholes (IV = VIX at exit; entry IV for a LIVE leg).
- Option R = (exit - entry - cost) / (entry - stop premium).
`sync` runs at the end of every scan and never fails it.
"""
import logging
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.clock import is_market_open, to_ist
from app.db.models import MarketCandle, OptionLeg, SignalSetup
from app.market.symbols import INSTRUMENTS, VIX
from app.options import chain as chain_mod
from app.options import expiry as exp_mod
from app.options import greeks as bs

log = logging.getLogger(__name__)
TARGET_DELTA = chain_mod.TARGET_DELTA
CANDLE = timedelta(minutes=5)
LIVE_WINDOW = timedelta(minutes=10)  # a candle this recent, in a real-time scan, is priced off the live chain


def _close_at(db: Session, symbol: str, ts: datetime, same_day: bool = True) -> float | None:
    """Close of `symbol`'s 5m candle at ts, else the latest before it (same IST day unless same_day=False)."""
    c = db.scalar(select(MarketCandle).where(MarketCandle.symbol == symbol, MarketCandle.timeframe == "5m",
                                             MarketCandle.ts <= ts).order_by(MarketCandle.ts.desc()).limit(1))
    if c is None or (same_day and to_ist(c.ts).date() != to_ist(ts).date()):
        return None
    return c.close


def _vix(db: Session, ts: datetime) -> float | None:
    v = _close_at(db, VIX, ts, same_day=False)
    return v / 100 if v else None


def _underlying(db: Session, s: SignalSetup, opt_sym: str, ts: datetime, own_price: float) -> float | None:
    return own_price if opt_sym == s.symbol else _close_at(db, opt_sym, ts)


def model_strike(spot: float, t: float, iv: float, call: bool, step: int) -> float:
    k0 = round(spot / step) * step
    return min((k0 + i * step for i in range(-40, 41)),
               key=lambda k: abs(abs(bs.greeks(spot, k, t, iv, call)["delta"]) - TARGET_DELTA))


def _levels(s: SignalSetup, spot: float, strike: float, t: float, iv: float, call: bool) -> tuple[float | None, float | None]:
    """Premium at the index stop / target, scaled to the option index by price (same % move)."""
    def at(level):
        return round(bs.price(spot * level / s.entry_price, strike, t, iv, call), 2) if level else None
    return at(s.stop_price), at(s.target_price)


def _expiries_live(provider):
    def f(sym, d):
        return [e for e in provider.option_expiries(sym) if e >= d]
    return f


def _live_entry(db: Session, provider, s: SignalSetup, now: datetime) -> OptionLeg | None:
    d, call = to_ist(s.signal_ts + CANDLE).date(), s.direction == "CALL"
    sym, exp, dte = exp_mod.pick(s.symbol, d, _expiries_live(provider))
    raw = provider.option_chain(sym, 15, expiry=exp)
    built = chain_mod.build(raw, s.direction, now)
    if not built["signal"]:
        return None
    k = built["signal"]["strike"]
    row = next(r for r in built["rows"] if r["strike"] == k)[("ce" if call else "pe")]
    if not row or not row.get("ltp") or not row.get("iv"):
        return None
    iv, spot, t = row["iv"] / 100, built["implied_spot"], chain_mod.years_to_expiry(exp, now)
    stop, target = _levels(s, spot, k, t, iv, call)
    side = "ce" if call else "pe"
    raw_sym = next(((r.get(side) or {}).get("tradingsymbol") for r in raw["rows"] if r["strike"] == k), None)
    return _leg(s, sym, call, k, exp, dte, "LIVE", iv, abs(row["delta"]), s.signal_ts + CANDLE, built["spot"],
                row["ltp"], stop, target, raw_sym)


def _modelled_entry(db: Session, s: SignalSetup) -> OptionLeg | None:
    te = s.signal_ts + CANDLE
    call = s.direction == "CALL"
    sym, exp, dte = exp_mod.pick(s.symbol, to_ist(te).date())
    spot, iv = _underlying(db, s, sym, s.signal_ts, s.entry_price), _vix(db, s.signal_ts)
    if not spot or not iv:
        return None
    t = chain_mod.years_to_expiry(exp, te)
    k = model_strike(spot, t, iv, call, INSTRUMENTS[sym].strike_step)
    stop, target = _levels(s, spot, k, t, iv, call)
    return _leg(s, sym, call, k, exp, dte, "MODELLED", iv, abs(bs.greeks(spot, k, t, iv, call)["delta"]), te, spot,
                round(bs.price(spot, k, t, iv, call), 2), stop, target, None)


def _leg(s, sym, call, k, exp, dte, source, iv, delta, ts, spot, prem, stop, target, tsym) -> OptionLeg:
    inst = INSTRUMENTS[sym]
    return OptionLeg(setup_id=s.id, signal_symbol=s.symbol, option_symbol=sym, option_type="CE" if call else "PE",
                     strike=k, expiry=exp, dte=dte, tradingsymbol=tsym, source=source, iv=round(iv * 100, 2),
                     delta=round(delta, 3), lot_size=inst.lot_size, cost=inst.option_cost, status="OPEN", entry_ts=ts,
                     underlying_entry=round(spot, 2), entry_premium=prem, stop_premium=stop, target_premium=target)


def _live_exit(provider, leg: OptionLeg, now: datetime) -> float | None:
    raw = provider.option_chain(leg.option_symbol, 25, expiry=leg.expiry)
    for r in raw["rows"]:
        if r["strike"] == leg.strike:
            q = r.get("ce" if leg.option_type == "CE" else "pe")
            return q.get("ltp") if q else None
    return None


def close_leg(db: Session, leg: OptionLeg, s: SignalSetup, provider=None, live: bool = False,
              now: datetime | None = None) -> bool:
    tx = s.exit_ts + CANDLE
    spot = _underlying(db, s, leg.option_symbol, s.exit_ts, s.exit_price)
    prem, src = None, "MODELLED"
    if live and provider is not None:
        try:
            prem, src = _live_exit(provider, leg, now), "LIVE"
        except Exception:  # noqa: BLE001 - fall back to the model
            log.exception("live option exit failed", extra={"ctx": {"setup_id": s.id}})
            prem = None
    if prem is None:
        src = "MODELLED"
        iv = leg.iv / 100 if leg.source == "LIVE" else (_vix(db, s.exit_ts) or leg.iv / 100)
        if spot is None:
            return False
        prem = round(bs.price(spot, leg.strike, chain_mod.years_to_expiry(leg.expiry, tx), iv, leg.option_type == "CE"), 2)
    pnl = prem - leg.entry_premium - leg.cost
    risk = leg.entry_premium - leg.stop_premium if leg.stop_premium is not None else None
    leg.status, leg.exit_ts, leg.underlying_exit, leg.exit_premium, leg.exit_source = "CLOSED", tx, spot, prem, src
    leg.pnl_points, leg.pnl_rupees = round(pnl, 2), round(pnl * leg.lot_size, 2)
    leg.option_r = round(pnl / risk, 3) if risk and risk > 0 else None
    return True


def open_leg(db: Session, s: SignalSetup, provider=None, live: bool = False, now: datetime | None = None) -> OptionLeg | None:
    leg = None
    if live and provider is not None:
        try:
            leg = _live_entry(db, provider, s, now)
        except Exception:  # noqa: BLE001
            log.exception("live option entry failed", extra={"ctx": {"setup_id": s.id}})
    leg = leg or _modelled_entry(db, s)
    if leg is not None:
        db.add(leg)
    return leg


def sync(db: Session, provider, now: datetime, realtime: bool, candle: datetime) -> dict:
    """Open legs for signals without one, close legs of exited signals. `realtime` = live AUTO / MANUAL scan;
    only a signal / exit on the scanned candle, while the market is open, is priced off the chain."""
    live_ok = realtime and is_market_open(now) and now - (candle + CANDLE) <= LIVE_WINDOW
    opened = closed = 0
    have = select(OptionLeg.setup_id)
    for s in db.scalars(select(SignalSetup).where(SignalSetup.signal_ts.is_not(None), SignalSetup.entry_price.is_not(None),
                                                  SignalSetup.id.not_in(have)).order_by(SignalSetup.signal_ts)):
        try:
            with db.begin_nested():
                if open_leg(db, s, provider, live_ok and s.signal_ts == candle, now):
                    opened += 1
        except Exception:  # noqa: BLE001
            log.exception("option leg open failed", extra={"ctx": {"setup_id": s.id}})
    db.flush()
    for leg, s in db.execute(select(OptionLeg, SignalSetup).join(SignalSetup, SignalSetup.id == OptionLeg.setup_id)
                             .where(OptionLeg.status == "OPEN", SignalSetup.exit_ts.is_not(None))).all():
        try:
            with db.begin_nested():
                if close_leg(db, leg, s, provider, live_ok and s.exit_ts == candle, now):
                    closed += 1
        except Exception:  # noqa: BLE001
            log.exception("option leg close failed", extra={"ctx": {"setup_id": s.id}})
    db.commit()
    return {"opened": opened, "closed": closed}
