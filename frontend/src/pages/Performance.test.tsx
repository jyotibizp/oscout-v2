import { fireEvent, render, screen } from "@testing-library/react";
import { vi } from "vitest";
import { api } from "../api/client";
import { PerformanceOverview } from "./Performance";

afterEach(() => vi.restoreAllMocks());

test("date range filters every performance call", async () => {
  const sum = vi.spyOn(api, "summary").mockResolvedValue({ trading: { trades: 0 }, signals: {}, funnel: {} } as any);
  const eq = vi.spyOn(api, "equity").mockResolvedValue([]);
  const an = vi.spyOn(api, "analytics").mockResolvedValue({});
  render(<PerformanceOverview />);
  fireEvent.change(screen.getByLabelText("From"), { target: { value: "2026-10-01" } });
  fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-10-31" } });
  const r = { date_from: "2026-10-01", date_to: "2026-10-31" };
  await vi.waitFor(() => expect(sum).toHaveBeenLastCalledWith(undefined, false, r));
  expect(eq).toHaveBeenLastCalledWith(false, r);
  expect(an).toHaveBeenLastCalledWith(false, r);
  fireEvent.click(await screen.findByRole("button", { name: "All time" }));
  await vi.waitFor(() => expect(sum).toHaveBeenLastCalledWith(undefined, false, {}));
});

test("Option R view shows option stats", async () => {
  vi.spyOn(api, "summary").mockResolvedValue({ trading: { trades: 2 }, signals: {}, funnel: {},
    option: { trades: 2, wins: 1, losses: 1, win_rate: 50, expectancy_r: 0.125, net_r: 0.25, expectancy_points: 4, avg_rupees_per_lot: 260, net_rupees_per_lot: 520, avg_entry_premium: 300, avg_capital_per_lot: 19500, live: 1, modelled: 1, by_option_symbol: { NIFTY: 2 } } } as any);
  vi.spyOn(api, "equity").mockResolvedValue([]);
  vi.spyOn(api, "analytics").mockResolvedValue({});
  render(<PerformanceOverview />);
  fireEvent.click(screen.getByRole("button", { name: "Option R" }));
  expect(await screen.findByText("+0.125 R")).toBeInTheDocument();
  expect(screen.getByText("1 live · 1 modelled")).toBeInTheDocument();
});
