import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import client from "../../../lib/ApiClient";
import "../styles/Myorders.css";
import { getImageUrl } from "../../../utils/imageUrl";
import DirhamAmount from "../../../components/DirhamAmount";
import showToast from "../../../utils/toast";
import { ORDER_STEPS, orderStepIndex, trackingSummary } from "../orderTracking";

function OrderJourney({ status }) {
    if (status === "Cancelled") return <p className="order-journey-cancelled">This order was cancelled.</p>;
    const activeStep = orderStepIndex(status);
    return (
        <ol className="order-journey" aria-label="Order progress">
            {ORDER_STEPS.map((step, index) => (
                <li key={step} className={index <= activeStep ? "completed" : ""} aria-current={index === activeStep ? "step" : undefined}>
                    <span className="order-journey-dot" aria-hidden="true" />
                    <span>{step}</span>
                </li>
            ))}
        </ol>
    );
}

function OrderTracking({ order, onRefreshTracking, refreshingTracking }) {
    if (order.status === "Cancelled") return null;
    const shipment = order.shipment;
    const event = shipment?.latest_event;
    const updated = shipment?.tracking_updated_at ? new Date(shipment.tracking_updated_at) : null;
    return (
        <section className="order-tracking" aria-label={`Tracking for order ${order.id}`}>
            <div className="order-tracking-header">
                <strong>Shipping & tracking</strong>
                {shipment?.provider && <span>{shipment.provider}</span>}
            </div>
            <p className="order-tracking-status" role="status">{trackingSummary(order)}</p>
            {shipment?.tracking_number && (
                <p><span>{shipment.provider === "India Post" ? "Article number" : shipment.provider === "Delhivery" ? "AWB" : "Tracking number"}</span><strong>{shipment.tracking_number}</strong></p>
            )}
            {shipment?.provider === "Delhivery" && shipment.shipping_charge != null && (
                <p><span>Shipping fee</span><strong><DirhamAmount value={shipment.shipping_charge} /></strong></p>
            )}
            {shipment?.provider === "Delhivery" && Array.isArray(shipment.tracking_events) && shipment.tracking_events.length > 0 ? (
                <ol className="order-tracking-events" aria-label="Delhivery tracking updates">
                    {shipment.tracking_events.map((update, index) => (
                        <li key={`${update.date}-${index}`}>
                            <strong>{update.event || "Tracking update"}</strong>
                            <span>{[update.office, update.date].filter(Boolean).join(" · ")}</span>
                        </li>
                    ))}
                </ol>
            ) : event?.event && (
                <p className="order-tracking-event">
                    Latest update: {event.event}
                    {event.office ? ` · ${event.office}` : ""}
                    {event.date ? ` · ${event.date}${event.time ? ` ${event.time}` : ""}` : ""}
                </p>
            )}
            {updated && !Number.isNaN(updated.getTime()) && (
                <small>Last checked {updated.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</small>
            )}
            {shipment?.tracking_url && (
                <a href={shipment.tracking_url} target="_blank" rel="noopener noreferrer">Open tracking ↗</a>
            )}
            {shipment?.provider === "Delhivery" && shipment.booking_confirmed && (
                <button className="order-tracking-refresh" type="button" onClick={() => onRefreshTracking(order.id)} disabled={refreshingTracking}>
                    {refreshingTracking ? "Checking tracking..." : "Check latest tracking"}
                </button>
            )}
        </section>
    );
}

const MyOrders = () => {

    const navigate = useNavigate();

    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [trackingOrderId, setTrackingOrderId] = useState(null);
    const [error, setError] = useState("");

    const fetchOrders = useCallback(async (silent = false) => {

        try {

            if (silent) setRefreshing(true);
            else {
                setLoading(true);
                setError("");
            }

            const response = await client.get(
                "/my-orders/"
            );

            setOrders(Array.isArray(response.data) ? response.data : []);

        } catch (error) {

            console.error(
                "Failed to load orders:",
                error
            );

            if (silent) showToast.error("Could not refresh your orders. Please try again.");
            else setError("Unable to load your orders.");

        } finally {

            if (silent) setRefreshing(false);
            else setLoading(false);

        }

    }, []);

    const refreshTracking = async (orderId) => {
        setTrackingOrderId(orderId);
        try {
            const response = await client.post(`/my-orders/${orderId}/refresh-tracking/`);
            if (response.data?.id === orderId) {
                setOrders((current) => current.map((order) => order.id === orderId ? response.data : order));
            }
        } catch (requestError) {
            showToast.error(requestError.response?.data?.message || "Could not check tracking. Please try again later.");
        } finally {
            setTrackingOrderId(null);
        }
    };

    useEffect(() => {

        // The request updates loading/error state after the external API call.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        fetchOrders();

    }, [fetchOrders]);


    const getStatusClass = (status) => {

        switch (status?.toLowerCase()) {

            case "pending":
                return "pending";

            case "confirmed":
                return "confirmed";

            case "processing":
                return "processing";

            case "shipped":
                return "shipped";

            case "delivered":
                return "delivered";

            case "cancelled":
                return "cancelled";

            default:
                return "default";

        }

    };


    const formatDate = (date) => {

        if (!date) return "—";

        return new Date(date).toLocaleDateString(
            "en-IN",
            {
                day: "2-digit",
                month: "short",
                year: "numeric"
            }
        );

    };


    const getItemCount = (items = []) => {

        return items.reduce(
            (total, item) =>
                total + Number(item.quantity || 1),
            0
        );

    };


    if (loading) {

        return (

            <main className="orders-page">

                <div className="orders-state">

                    <div className="orders-loader"></div>

                    <p>
                        Loading your orders...
                    </p>

                </div>

            </main>

        );

    }


    if (error) {

        return (

            <main className="orders-page">

                <div className="orders-state orders-error">

                    <h2>
                        We couldn't load your orders
                    </h2>

                    <p>
                        {error}
                    </p>

                    <button
                        type="button"
                        onClick={() => fetchOrders()}
                    >
                        Try Again
                    </button>

                </div>

            </main>

        );

    }


    if (!orders.length) {

        return (

            <main className="orders-page">

                <div className="orders-empty">

                    <div className="orders-empty-icon">
                        ♡
                    </div>

                    <h1>
                        No orders yet
                    </h1>

                    <p>
                        Your purchases will appear here
                        once you place your first order.
                    </p>

                </div>

            </main>

        );

    }
        return (

        <main className="orders-page">

            <div className="orders-container">

                <header className="orders-header">

                    <div>

                        <span className="orders-eyebrow">
                            PURCHASE HISTORY
                        </span>

                        <h1>
                            My Orders
                        </h1>

                        <p>
                            View and track your purchases.
                        </p>

                    </div>

                    <div className="orders-count">

                        <strong>
                            {orders.length}
                        </strong>

                        <span>
                            {orders.length === 1
                                ? "Order"
                                : "Orders"
                            }
                        </span>

                    </div>

                    <button className="orders-refresh" type="button" onClick={() => fetchOrders(true)} disabled={refreshing}>
                        {refreshing ? "Refreshing..." : "Refresh orders"}
                    </button>

                </header>


                <div className="orders-list">

                    {orders.map((order) => (

                        <article
                            className="order-card"
                            key={order.id}
                        >

                            <div className="order-card-header">

                                <div className="order-reference">

                                    <span className="order-number">
                                        Order #{order.id}
                                    </span>

                                    <span className="order-separator">
                                        •
                                    </span>

                                    <span className="order-date">
                                        {formatDate(order.created_at)}
                                    </span>

                                </div>


                                <span
                                    className={`order-status ${getStatusClass(order.status)}`}
                                >
                                    {order.status}
                                </span>

                            </div>

                            <OrderJourney status={order.status} />
                            <OrderTracking order={order} onRefreshTracking={refreshTracking} refreshingTracking={trackingOrderId === order.id} />


                            <div className="order-products">

                                {order.items?.map((item) => (

                                    <div
                                        className="order-product"
                                        key={item.id}
                                    >

                                        <div className="order-product-image">

                                            <img
                                                src={
                                                    item.product_image
                                                        ? getImageUrl(
                                                            item.product_image
                                                        )
                                                        : "/images/no-image.png"
                                                }
                                                alt={
                                                    item.product_name ||
                                                    "Product"
                                                }
                                            />

                                        </div>


                                        <div className="order-product-info">

                                            <h2>
                                                {item.product_name}
                                            </h2>


                                            <div className="order-product-meta">

                                                {item.color && (

                                                    <span>
                                                        {item.color}
                                                    </span>

                                                )}

                                                {item.size && (

                                                    <>

                                                        {item.color && (
                                                            <i>•</i>
                                                        )}

                                                        <span>
                                                            {item.unit_type ? `${item.unit_type}: ${item.size}` : item.size}
                                                        </span>

                                                    </>

                                                )}

                                            </div>


                                            <div className="order-product-quantity">

                                                <span>
                                                    Qty
                                                </span>

                                                <strong>
                                                    {item.quantity || 1}
                                                </strong>

                                            </div>

                                        </div>

                                    </div>

                                ))}

                            </div>


                            <footer className="order-card-footer">

                                <div className="order-items-total">

                                    {getItemCount(order.items)}

                                    {" "}

                                    {getItemCount(order.items) === 1
                                        ? "item"
                                        : "items"
                                    }

                                </div>


                                <div className="order-card-actions">

                                    {order.invoice && (
                                        <button
                                            type="button"
                                            className="order-invoice-button"
                                            onClick={() => navigate(`/myorders/${order.id}/invoice`)}
                                        >
                                            View invoice
                                        </button>
                                    )}

                                    <div className="order-total">

                                        <span>
                                            Order Total
                                        </span>

                                        <strong>
                                            <DirhamAmount value={order.total_amount || 0} />
                                        </strong>

                                    </div>
                                </div>

                            </footer>

                        </article>

                    ))}

                </div>

            </div>

        </main>

    );

};

export default MyOrders;
