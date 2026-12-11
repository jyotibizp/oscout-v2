# #8 Daily ATR "day range used" warning

Status: Live (11 Dec 2026, cd92749) · Index: [BACKLOG.md](../../../BACKLOG.md)

**Why:** the 5m ATR warning sees only the last 12 candles; this shows how much of a normal day's move is already spent.

**Rule (pradeep, 11 Dec 2026)**
- Daily ATR = Wilder 14 on daily candles built from stored 5m candles, previous completed days only (today excluded).
- Day range used = (today's high − low, completed 5m candles up to the scan candle) ÷ daily ATR.
- ≥ 80 % highlighted. Warning only, never blocks.
- Settings: `atr.day_atr_period` (14), `atr.day_range_highlight_pct` (80).

**vs 5m ATR warning (v1.0.2):** that one = move from the 12-candle extreme ÷ 5m ATR (short stretch). This one = whole day. Both warnings only.

**Shown:** signal card ("DAY RANGE USED"), dashboard ATR step, ATR commentary line. Saved in the ATR metrics of every scan and signal (`signal_context.atr.day_range_pct`); replay tool adds `day_range_pct` per trade.

**Later:** blocking rule only once there is more data.

**Built:** `strategy/engine.py` (`daily_bars`, `daily_atr`, `day_range`), `market/repository.py` (`day_atr`), tests in `tests/test_engine.py`.
