export const ORDER_STEPS = ["Pending", "Processing", "Shipped", "Delivered"];

export function orderStepIndex(status) {
    return ORDER_STEPS.indexOf(status);
}

export function trackingSummary(order) {
    if (order?.status === "Cancelled") return "This order was cancelled.";
    const shipment = order?.shipment;
    if (shipment?.tracking_status) return shipment.tracking_status;
    if (order?.status === "Delivered") return "Your order has been delivered.";
    if (order?.status === "Shipped") return "Your order has shipped. Tracking will appear when the carrier updates it.";
    if (shipment?.booking_confirmed) return "Shipment booked. Waiting for the first tracking update.";
    if (order?.status === "Processing") return "Your order is being prepared. Tracking will appear after dispatch.";
    return "Your order has been placed. Tracking will appear after dispatch.";
}
