import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MyOrders from "./My_orders";

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("../../../lib/ApiClient", () => ({ default: { get: mocks.get, post: mocks.post } }));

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

  it("shows Delhivery AWB and scan updates after a customer tracking refresh", async () => {
    const order = {
      id: 24,
      created_at: "2026-12-20T10:00:00Z",
      status: "Processing",
      items: [],
      total_amount: "249.00",
      shipment: {
        provider: "Delhivery",
        booking_confirmed: true,
        tracking_number: "123456789012",
        shipping_charge: "52.00",
        tracking_status: null,
        tracking_events: [],
      },
    };
    mocks.get.mockResolvedValue({ data: [order] });
    mocks.post.mockResolvedValue({ data: {
      ...order,
      status: "Shipped",
      shipment: {
        ...order.shipment,
        tracking_status: "In Transit",
        tracking_events: [{ event: "Package dispatched", office: "Kannur", date: "2026-12-21 11:00:00" }],
      },
    } });

    render(<MemoryRouter><MyOrders /></MemoryRouter>);

    expect(await screen.findByText("123456789012")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Check latest tracking" }));
    expect(await screen.findByText("Package dispatched")).toBeInTheDocument();
    expect(screen.getByText("In Transit")).toBeInTheDocument();
    expect(mocks.post).toHaveBeenCalledWith("/my-orders/24/refresh-tracking/");
  });
});
