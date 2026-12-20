import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MyOrders from "./My_orders";

const mocks = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("../../../lib/ApiClient", () => ({ default: { get: mocks.get } }));

describe("My Orders shipment progress", () => {
  beforeEach(() => vi.clearAllMocks());

  it("shows a booked India Post article while keeping the order at Processing", async () => {
    mocks.get.mockResolvedValue({ data: [{
      id: 17,
      created_at: "2026-12-20T10:00:00Z",
      status: "Processing",
      items: [],
      total_amount: "149.00",
      shipment: {
        provider: "India Post",
        booking_confirmed: true,
        tracking_number: "CX477490394IN",
        tracking_status: null,
        latest_event: null,
      },
    }] });

    render(<MemoryRouter><MyOrders /></MemoryRouter>);

    expect(await screen.findByText("CX477490394IN")).toBeInTheDocument();
    expect(screen.getByText("Shipment booked. Waiting for the first tracking update.")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Order progress" }).querySelector('[aria-current="step"]')).toHaveTextContent("Processing");
    expect(screen.getByRole("list", { name: "Order progress" }).querySelectorAll(".completed")).toHaveLength(2);
  });
});
