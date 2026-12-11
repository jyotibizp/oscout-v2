import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { api } from "../api/client";
import { resetRoleCache } from "../lib/role";
import { resetSymbolsCache } from "../lib/symbols";
import Chat from "./Chat";

beforeEach(() => {
  localStorage.clear();
  resetRoleCache();
  resetSymbolsCache();
  vi.spyOn(api, "whoami").mockResolvedValue({ role: "viewer" });
  vi.spyOn(api, "symbols").mockResolvedValue([{ symbol: "NIFTY", testing: false }, { symbol: "SENSEX", testing: false }, { symbol: "BANKNIFTY", testing: true }]);
  vi.spyOn(api, "latest").mockResolvedValue({ run: null, symbols: {} });
  vi.spyOn(api, "activeSignals").mockResolvedValue({ active: [], pending: [], exited_today: [] });
  vi.spyOn(api, "health").mockResolvedValue({ connected: true, provider: "mock", market_open: true, feeds: [{ feed: "NIFTY 5m", status: "HEALTHY", last_candle: null, last_sync: null }] } as any);
});
afterEach(() => vi.restoreAllMocks());

const view = () => render(<MemoryRouter><Chat /></MemoryRouter>);

test("live strip shows every index, BANKNIFTY greyed as TEST; no sidebar", async () => {
  view();
  expect(await screen.findByLabelText("show BANKNIFTY")).toHaveClass("opacity-50");
  expect(screen.getByLabelText("show NIFTY")).not.toHaveClass("opacity-50");
  expect(screen.queryByText("Live Signals")).toBeNull();
});

test("typed ask renders an inline answer with open full link, and is kept in this browser", async () => {
  view();
  fireEvent.change(screen.getByLabelText("Ask"), { target: { value: "health" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByText("NIFTY 5m")).toBeInTheDocument();
  expect(screen.getByText("open full ↗")).toHaveAttribute("href", "/data-health");
  expect(JSON.parse(localStorage.getItem("oscout.chatFeed")!)).toHaveLength(2);
});

test("unknown ask answers Try: with chips; viewer gets no Scan now", async () => {
  view();
  fireEvent.change(screen.getByLabelText("Ask"), { target: { value: "weather?" } });
  fireEvent.click(screen.getByRole("button", { name: "Send" }));
  expect(await screen.findByText("Try:")).toBeInTheDocument();
  expect(screen.queryByText("Scan now")).toBeNull();
});

test("/ opens the command list", async () => {
  view();
  fireEvent.change(screen.getByLabelText("Ask"), { target: { value: "/" } });
  expect(screen.getByRole("listbox", { name: "Commands" })).toHaveTextContent("/history");
  expect(screen.getByRole("listbox", { name: "Commands" })).not.toHaveTextContent("/account");
});
