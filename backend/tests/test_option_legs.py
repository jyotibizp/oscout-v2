"""#1 / #25: option leg per signal — expiry pick, strike, premium levels, option R."""
from datetime import date, timedelta

from app.core.clock import now_utc
from app.db.models import MarketCandle, OptionLeg, SignalSetup
from app.market.providers import MockProvider
from app.options import expiry, legs
from app.options import greeks as bs
from app.strategy import store
from tests.conftest import ist


def test_expiry_rule_frozen_18_nov():
    p = expiry.pick
    assert p("NIFTY", date(2026, 12, 11)) == ("NIFTY", date(2026, 12, 15), 2)    # Fri -> NIFTY Tue
    assert p("NIFTY", date(2026, 12, 14)) == ("SENSEX", date(2026, 12, 17), 3)   # Mon -> SENSEX Thu (cross-index)
    assert p("SENSEX", date(2026, 12, 15)) == ("SENSEX", date(2026, 12, 17), 2)  # Tue -> SENSEX
    assert p("SENSEX", date(2026, 12, 16)) == ("NIFTY", date(2026, 12, 22), 4)   # Wed -> NIFTY
    assert p("NIFTY", date(2026, 12, 17)) == ("NIFTY", date(2026, 12, 22), 3)    # Thu: SENSEX expiry day skipped
    assert p("BANKNIFTY", date(2026, 12, 28)) == ("BANKNIFTY", date(2027, 1, 26), 21)  # monthly, last day skipped
    assert p("NIFTY", date(2025, 6, 2)) == ("NIFTY", date(2025, 6, 5), 3)       # before Sep 2025: NIFTY Thu


def test_model_strike_near_070_delta():
    t = 3 / 365
    k = legs.model_strike(25000, t, 0.13, True, 50)
    assert abs(bs.greeks(25000, k, t, 0.13, True)["delta"] - 0.70) <= 0.05
    k = legs.model_strike(25000, t, 0.13, False, 50)
    assert abs(abs(bs.greeks(25000, k, t, 0.13, False)["delta"]) - 0.70) <= 0.05


def _candle(db, sym, ts, close):
    db.add(MarketCandle(symbol=sym, timeframe="5m", ts=ts, open=close, high=close, low=close, close=close, source="mock"))


def _setup(db, sym, direction, sig_ts, entry, stop, target):
    store.get_active(db)
    s = SignalSetup(symbol=sym, direction=direction, state="ACTIVE", breakout_ts=sig_ts, detected_at=sig_ts, config_id=1,
                    config_version="t", breakout={}, signal_ts=sig_ts, entry_price=entry, stop_price=stop, target_price=target)
    db.add(s)
    db.flush()
    return s


def test_modelled_leg_open_close_and_option_r(db):
    t0, tx = ist(2026, 12, 11, 10, 0), ist(2026, 12, 11, 11, 0)   # Fri: NIFTY weekly, own index
    for ts in (t0, tx):
        _candle(db, "INDIAVIX", ts, 13.0)
    s = _setup(db, "NIFTY", "CALL", t0, 25000, 24940, 25090)
    out = legs.sync(db, None, t0 + timedelta(minutes=6), False, t0)
    assert out["opened"] == 1
    o = db.query(OptionLeg).one()
    assert (o.option_symbol, o.option_type, o.expiry, o.source, o.status) == ("NIFTY", "CE", date(2026, 12, 15), "MODELLED", "OPEN")
    assert abs(o.delta - 0.70) <= 0.05 and o.iv == 13.0 and o.lot_size == 65 and o.cost == 1
    assert o.stop_premium < o.entry_premium < o.target_premium
    s.exit_ts, s.exit_price, s.state = tx, 25090, "EXIT_TRIGGERED"
    assert legs.sync(db, None, tx + timedelta(minutes=6), False, tx)["closed"] == 1
    db.refresh(o)
    pnl = o.exit_premium - o.entry_premium - 1
    assert o.status == "CLOSED" and o.exit_source == "MODELLED"
    assert o.pnl_points == round(pnl, 2) and o.pnl_rupees == round(pnl * 65, 2)
    assert o.option_r == round(pnl / (o.entry_premium - o.stop_premium), 3) and o.option_r > 0


def test_cross_index_leg_uses_other_index_scaled(db):
    t0 = ist(2026, 12, 14, 10, 0)  # Mon: NIFTY signal -> SENSEX option
    _candle(db, "INDIAVIX", t0, 13.0)
    _candle(db, "SENSEX", t0, 82000.0)
    s = _setup(db, "NIFTY", "PUT", t0, 25000, 25060, 24910)
    legs.sync(db, None, t0 + timedelta(minutes=6), False, t0)
    o = db.query(OptionLeg).one()
    assert (o.option_symbol, o.option_type, o.expiry, o.lot_size, o.cost) == ("SENSEX", "PE", date(2026, 12, 17), 20, 3)
    assert o.underlying_entry == 82000.0 and o.strike % 100 == 0
    t = (o.entry_ts and legs.chain_mod.years_to_expiry(o.expiry, o.entry_ts))
    want = round(bs.price(82000 * 25060 / 25000, o.strike, t, 0.13, False), 2)
    assert o.stop_premium == want


def test_no_vix_no_leg_then_retry(db):
    t0 = ist(2026, 12, 11, 10, 0)
    _setup(db, "NIFTY", "CALL", t0, 25000, 24940, 25090)
    assert legs.sync(db, None, t0, False, t0)["opened"] == 0
    _candle(db, "INDIAVIX", t0, 12.0)
    assert legs.sync(db, None, t0, False, t0)["opened"] == 1


def test_live_leg_from_chain(db):
    p = MockProvider()
    t0 = now_utc() - timedelta(minutes=5)
    s = _setup(db, "BANKNIFTY", "CALL", t0, 51000, 50900, 51150)
    o = legs._live_entry(db, p, s, now_utc())
    assert o is not None and o.source == "LIVE" and o.option_symbol == "BANKNIFTY" and o.tradingsymbol
    assert abs(o.delta - 0.70) <= 0.06 and o.entry_premium > 0 and o.stop_premium < o.entry_premium
