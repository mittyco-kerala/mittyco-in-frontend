import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { FiArrowLeft, FiDownload, FiPrinter } from "react-icons/fi";
import client from "../../../lib/ApiClient";
import Code128Barcode from "../../../components/Code128Barcode";
import mittycoLogo from "../../../assets/mittyco/mittyco-logo-transparent-dark.png";
import "../styles/PackagingSlip.css";

const formatDate = (value) => value
    ? new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
    : "—";

const addressLines = (order) => [
    order.address_name,
    order.address_line,
    order.city,
    order.postcode,
    order.country,
].filter(Boolean);

export default function PackagingSlip() {
    const { id } = useParams();
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const requestedIds = searchParams.get("order_ids") || id || "";
    const orderKey = requestedIds.split(",").map((value) => Number(value.trim())).filter(Number.isInteger).filter((value) => value > 0).join(",");
    const [slip, setSlip] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [downloading, setDownloading] = useState(false);
    const [downloadError, setDownloadError] = useState("");
    const sheetRef = useRef(null);

    const loadSlip = useCallback(async () => {
        if (!orderKey) {
            setError("At least one order is required to create a packaging slip.");
            setLoading(false);
            return;
        }
        try {
            setError("");
            const response = await client.post("/admin/packaging-slips/", {
                order_ids: orderKey.split(",").map(Number),
            });
            setSlip(response.data);
        } catch (requestError) {
            setError(requestError.response?.status === 403
                ? "Super Admin access required."
                : requestError.response?.data?.detail || "Unable to generate the packaging slip.");
        } finally {
            setLoading(false);
        }
    }, [orderKey]);

    useEffect(() => {
        // The request updates state after the external API call.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        loadSlip();
    }, [loadSlip]);

    if (loading) return <section className="packaging-page"><div className="packaging-state">Generating packaging slip…</div></section>;
    if (error || !slip) return <section className="packaging-page"><div className="packaging-state packaging-error">{error || "Packaging slip not found."}</div></section>;

    const items = slip.items || [];
    const orders = slip.orders || [];
    const downloadSlip = async () => {
        if (!sheetRef.current || downloading) return;
        setDownloading(true);
        setDownloadError("");
        try {
            const { default: html2pdf } = await import("html2pdf.js");
            const slipName = String(slip.slip_number || "orders").replace(/[^a-zA-Z0-9_-]/g, "-");
            await html2pdf().set({
                margin: 0,
                filename: `mittyco-packaging-slip-${slipName}.pdf`,
                image: { type: "png", quality: 0.98 },
                html2canvas: { scale: 2, useCORS: true, logging: false, backgroundColor: "#ffffff" },
                jsPDF: { unit: "mm", format: [102, 152], orientation: "portrait" },
                pagebreak: {
                    mode: ["css", "legacy"],
                    avoid: [".packaging-label", ".packaging-label-header", ".packaging-label-address", ".packaging-label-items", ".packaging-label-tracking"],
                },
            }).from(sheetRef.current).save();
        } catch (downloadFailure) {
            console.error("Unable to download packaging slip PDF", downloadFailure);
            setDownloadError("Could not create the PDF. Please try again or use Print packaging slip.");
        } finally {
            setDownloading(false);
        }
    };

    return (
        <section className="packaging-page">
            <div className="packaging-actions no-print">
                <button type="button" className="packaging-back-button" onClick={() => navigate(-1)}>
                    <FiArrowLeft /> Back to orders
                </button>
                <div className="packaging-action-group">
                    <button type="button" className="packaging-print-button" onClick={() => window.print()}>
                        <FiPrinter /> Print packaging slip
                    </button>
                    <button type="button" className="packaging-download-button" onClick={downloadSlip} disabled={downloading}>
                        <FiDownload /> {downloading ? "Preparing PDF…" : "Download slip PDF"}
                    </button>
                </div>
            </div>
            {downloadError && <p className="packaging-download-error no-print" role="alert">{downloadError}</p>}

            <article className="packaging-sheet" ref={sheetRef}>
                {orders.map((order) => {
                    const orderItems = items.filter((item) => Number(item.order_id) === Number(order.id));
                    const isIndiaPost = order.fulfillment_provider === "india_post"
                        || Boolean(order.india_post_booking_status)
                        || Boolean(order.india_post_barcode);
                    const address = addressLines(order);

                    return (
                        <section className="packaging-label" key={order.id}>
                            <div className="packaging-label-topline">
                                <span>{isIndiaPost ? "INDIA POST BUSINESS PARCEL" : "MITTYCO FULFILMENT"}</span>
                                <strong>{order.payment_status === "Paid" ? "PREPAID" : `PAYMENT ${order.payment_status || "PENDING"}`}</strong>
                            </div>

                            <header className="packaging-label-header">
                                <img src={mittycoLogo} alt="Mittyco" />
                                <div className="packaging-label-heading">
                                    <span>SHIPMENT LABEL</span>
                                    <strong>{order.order_number}</strong>
                                </div>
                            </header>

                            <div className="packaging-label-reference">
                                <span>PACKING SLIP</span><strong>{slip.slip_number}</strong>
                                <span>PAYMENT</span><strong>{order.payment_status === "Paid" ? "PREPAID" : order.payment_status || "PENDING"}</strong>
                            </div>

                            <section className="packaging-label-address">
                                <div className="packaging-label-section-title">SHIPPING / CUSTOMER ADDRESS</div>
                                <strong className="packaging-label-customer">{order.address_name || order.customer_name || "Customer"}</strong>
                                {address.map((line, index) => <span key={`${order.id}-${line}-${index}`}>{line}</span>)}
                                {order.address_phone && <strong className="packaging-label-phone">MOB: {order.address_phone}</strong>}
                            </section>

                            <section className="packaging-label-items">
                                <div className="packaging-label-section-title">ITEMS IN THIS ORDER <span>QTY</span></div>
                                {orderItems.length ? orderItems.map((item) => (
                                    <div className="packaging-label-item" key={item.id}>
                                        <div className="packaging-label-item-name">
                                            <strong>{item.product_name || "Product"}</strong>
                                            {item.sku && <span>SKU: {item.sku}</span>}
                                            <span>{[item.color, item.unit_type && item.size ? `${item.unit_type}: ${item.size}` : item.size].filter(Boolean).join(" · ") || "Standard"}</span>
                                        </div>
                                        <strong className="packaging-label-quantity">{item.quantity || 0}</strong>
                                        {item.barcode && (
                                            <div className="packaging-label-item-code">
                                                <span>MITTYCO ITEM BARCODE</span>
                                                <Code128Barcode value={item.barcode} label={`Product barcode ${item.barcode}`} />
                                            </div>
                                        )}
                                    </div>
                                )) : <p className="packaging-label-empty">No item lines found for this order.</p>}
                            </section>

                            <section className="packaging-label-tracking" aria-label="Shipment barcode">
                                <span>{order.india_post_barcode ? "INDIA POST ARTICLE BARCODE" : isIndiaPost ? "INDIA POST BOOKING BARCODE" : "MITTYCO INTERNAL SLIP BARCODE"}</span>
                                {order.india_post_barcode ? (
                                    <>
                                        <Code128Barcode value={order.india_post_barcode} label={`India Post article ${order.india_post_barcode}`} />
                                        <strong>{order.india_post_booking_status === "Booked"
                                            ? "BOOKING CONFIRMED"
                                            : `BOOKING STATUS: ${order.india_post_booking_status || "NOT CONFIRMED"}`}</strong>
                                    </>
                                ) : isIndiaPost ? (
                                    <div className="packaging-label-unassigned">
                                        <strong>{order.payment_status === "Paid" ? "BARCODE NOT ASSIGNED" : "PAYMENT NOT CONFIRMED"}</strong>
                                        <small>{order.payment_status === "Paid"
                                            ? "Book this shipment from the paid order to receive its India Post barcode."
                                            : "India Post booking and its barcode are available after payment is confirmed."}</small>
                                    </div>
                                ) : (
                                    <Code128Barcode value={slip.slip_number} label={`Internal packing slip ${slip.slip_number}`} />
                                )}
                            </section>

                            <footer className="packaging-label-footer">
                                <span>MITTYCO · HANDLE WITH CARE</span>
                                <strong>{order.order_number} · {formatDate(slip.created_at)}</strong>
                            </footer>
                        </section>
                    );
                })}
            </article>
        </section>
    );
}
