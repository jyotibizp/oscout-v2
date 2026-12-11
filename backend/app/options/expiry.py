"""Option expiry for a signal (#1 item 1, #25), frozen 18 Nov 2026.

NIFTY / SENSEX signal: the NIFTY or SENSEX weekly with 2-4 trading days to expiry (expiry day counts, today doesn't),
nearer if both fit, own index on a tie. Never the last day or expiry day. BANKNIFTY: its own monthly, same 2-day floor.
Trading days = weekdays. Modelled calendar (no Kite list): NIFTY Tue / SENSEX Thu weekly, BANKNIFTY last Tue
monthly; before 1 Sep 2025 NIFTY Thu / SENSEX Tue / BANKNIFTY last Thu. Holiday shifts ignored.
"""
from datetime import date, timedelta

SWITCH = date(2025, 9, 1)
WEEKLY = ("NIFTY", "SENSEX")
MIN_DTE, MAX_DTE = 2, 4


def trading_dte(d: date, expiry: date) -> int:
    n, x = 0, d
    while x < expiry:
        x += timedelta(days=1)
        if x.weekday() < 5:
            n += 1
    return n


def _weekday(symbol: str, d: date) -> int:
    if symbol == "NIFTY":
        return 1 if d >= SWITCH else 3
    if symbol == "SENSEX":
        return 3 if d >= SWITCH else 1
    return 1 if d >= SWITCH else 3  # BANKNIFTY monthly: last Tue (last Thu before the switch)


def calendar_expiries(symbol: str, d: date, n: int = 4) -> list[date]:
    """First n expiries on or after d."""
    out, x = [], d
    while len(out) < n:
        if x.weekday() == _weekday(symbol, x) and (symbol in WEEKLY or (x + timedelta(days=7)).month != x.month):
            out.append(x)
        x += timedelta(days=1)
    return out


def pick(signal_symbol: str, d: date, expiries=calendar_expiries) -> tuple[str, date, int]:
    """(option index, expiry, trading DTE). `expiries(symbol, d)` lists that index's expiries on/after d."""
    cands = WEEKLY if signal_symbol in WEEKLY else (signal_symbol,)
    opts = []
    for sym in cands:
        for e in expiries(sym, d):
            k = trading_dte(d, e)
            if k >= MIN_DTE:
                opts.append((k, sym != signal_symbol, sym, e))
                break  # nearest contract of this index with 2+ days left
    window = [o for o in opts if o[0] <= MAX_DTE] if signal_symbol in WEEKLY else opts
    k, _, sym, e = min(window or opts)
    return sym, e, k
