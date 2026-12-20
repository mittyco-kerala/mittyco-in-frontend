import { describe, expect, it } from "vitest";
import { orderStepIndex, trackingSummary } from "./orderTracking";

describe("customer order tracking", () => {
    it("keeps a booked parcel in processing until the order is actually shipped", () => {
        const order = { status: "Processing", shipment: { booking_confirmed: true } };
        expect(orderStepIndex(order.status)).toBe(1);
        expect(trackingSummary(order)).toContain("Waiting for the first tracking update");
    });

    it("shows a carrier update when available", () => {
        expect(trackingSummary({ status: "Shipped", shipment: { tracking_status: "Item dispatched" } })).toBe("Item dispatched");
    });

    it("shows shipped even if the carrier has not published an event yet", () => {
        expect(trackingSummary({ status: "Shipped", shipment: { booking_confirmed: true } })).toContain("Your order has shipped");
    });

    it("does not show tracking for a cancelled order", () => {
        expect(trackingSummary({ status: "Cancelled", shipment: { tracking_status: "Item dispatched" } })).toBe("This order was cancelled.");
    });
});
