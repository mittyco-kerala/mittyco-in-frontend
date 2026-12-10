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

const productPages = (items) => {
    if (!items.length) return [[]];
    const pages = [];
    for (let index = 0; index < items.length; index += 2) pages.push(items.slice(index, index + 2));
    return pages;
};

const createBlackLogo = async () => {
    const image = new Image();
    image.src = mittycoLogo;
    await image.decode();

    const canvas = document.createElement("canvas");
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to prepare the packaging logo.");
    context.drawImage(image, 0, 0);
    context.globalCompositeOperation = "source-in";
    context.fillStyle = "#000000";
    context.fillRect(0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/png");
};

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
    const [printMode, setPrintMode] = useState("");
    const labelRef = useRef(null);
    const detailsRef = useRef(null);
    const printPageStyleRef = useRef(null);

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

    useEffect(() => {
        const resetPrintMode = () => {
            setPrintMode("");
            printPageStyleRef.current?.remove();
            printPageStyleRef.current = null;
        };
        window.addEventListener("afterprint", resetPrintMode);
        return () => {
            window.removeEventListener("afterprint", resetPrintMode);
            printPageStyleRef.current?.remove();
        };
    }, []);

    if (loading) return <section className="packaging-page"><div className="packaging-state">Generating packaging slip…</div></section>;
    if (error || !slip) return <section className="packaging-page"><div className="packaging-state packaging-error">{error || "Packaging slip not found."}</div></section>;

    const items = slip.items || [];
    const orders = slip.orders || [];
    const downloadSlip = async () => {
        if (!labelRef.current || !detailsRef.current || downloading) return;
        setDownloading(true);
        setDownloadError("");
        const pageRoot = labelRef.current.closest(".packaging-page");
        const logos = Array.from(pageRoot.querySelectorAll(".packaging-label-header img, .packaging-details-header img"));
        const originalLogoSources = logos.map((logo) => logo.src);
        try {
            const [{ jsPDF }, { default: html2canvas }] = await Promise.all([
                import("jspdf"),
                import("html2canvas"),
            ]);
            const slipName = String(slip.slip_number || "orders").replace(/[^a-zA-Z0-9_-]/g, "-");
            const blackLogo = await createBlackLogo();
            logos.forEach((logo) => { logo.src = blackLogo; });
            await Promise.all(logos.map((logo) => logo.decode()));
            pageRoot.classList.add("pdf-export");
            await new Promise((resolve) => window.requestAnimationFrame(resolve));

            const labels = Array.from(labelRef.current.querySelectorAll(".packaging-label"));
            const detailPages = Array.from(detailsRef.current.querySelectorAll(".packaging-details-page"));
            if (!labels.length || !detailPages.length) {
                throw new Error("The label or product detail pages are missing.");
            }

            const pdf = new jsPDF({ unit: "mm", format: [100, 150], orientation: "portrait", compress: true });
            const addPageImage = async (element, width, height, addPage = false) => {
                const canvas = await html2canvas(element, {
                    scale: 2,
                    useCORS: true,
                    logging: false,
                    backgroundColor: "#ffffff",
                    windowWidth: Math.max(element.scrollWidth, element.offsetWidth),
                });
                if (addPage) pdf.addPage([width, height], "portrait");
                pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, width, height, undefined, "FAST");
                canvas.width = 0;
                canvas.height = 0;
            };

            for (let index = 0; index < labels.length; index += 1) {
                if (index > 0) pdf.addPage([100, 150], "portrait");
                await addPageImage(labels[index], 100, 150);
                const orderDetailPages = detailPages.filter((page) => page.dataset.orderId === labels[index].dataset.orderId);
                if (!orderDetailPages.length) throw new Error("Product details are missing for an order.");
                for (const page of orderDetailPages) {
                    await addPageImage(page, 100, 150, true);
                }
            }
            pdf.save(`mittyco-packing-${slipName}.pdf`);
        } catch (downloadFailure) {
            console.error("Unable to download packaging slip PDF", downloadFailure);
            setDownloadError("Could not create the combined PDF. Please try again or print the label and product details separately.");
        } finally {
            logos.forEach((logo, index) => { logo.src = originalLogoSources[index]; });
            pageRoot?.classList.remove("pdf-export");
            setDownloading(false);
        }
    };

    const printSlip = (type) => {
        // This also sets the paper size for browsers that ignore named @page rules.
        if (!printPageStyleRef.current) {
            const style = document.createElement("style");
            style.media = "print";
            style.textContent = "@page { size: 100mm 150mm; margin: 0; } body { margin: 0; }";
            document.head.appendChild(style);
            printPageStyleRef.current = style;
        }
        setPrintMode(type);
        window.requestAnimationFrame(() => window.print());
    };

    return (
        <section className={`packaging-page${printMode ? ` print-mode-${printMode}` : ""}`}>
            <div className="packaging-actions no-print">
                <button type="button" className="packaging-back-button" onClick={() => navigate(-1)}>
                    <FiArrowLeft /> Back to orders
                </button>
                <div className="packaging-action-group">
                    <button type="button" className="packaging-print-button" onClick={() => printSlip("label")}>
                        <FiPrinter /> Print 100 × 150 mm label
                    </button>
                    <button type="button" className="packaging-print-button" onClick={() => printSlip("details")}>
                        <FiPrinter /> Print 100 × 150 mm product details
                    </button>
                    <button type="button" className="packaging-download-button" onClick={downloadSlip} disabled={downloading}>
                        <FiDownload /> {downloading ? "Preparing PDF…" : "Download 100 × 150 mm label + product PDF"}
                    </button>
                </div>
            </div>
            {downloadError && <p className="packaging-download-error no-print" role="alert">{downloadError}</p>}

            <article className="packaging-sheet" ref={labelRef}>
                {orders.map((order) => {
                    const isIndiaPost = order.fulfillment_provider === "india_post"
                        || Boolean(order.india_post_booking_status)
                        || Boolean(order.india_post_barcode);
                    const address = addressLines(order);

                    return (
                        <section className="packaging-label" key={order.id} data-order-id={order.id}>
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

            <article className="packaging-details-sheet" ref={detailsRef}>
                {orders.map((order) => {
                    const orderItems = items.filter((item) => Number(item.order_id) === Number(order.id));
                    return productPages(orderItems).map((pageItems, pageIndex, pages) => (
                        <section className="packaging-details-page" key={`${order.id}-${pageIndex}`} data-order-id={order.id}>
                            <header className="packaging-details-header">
                                <div>
                                    <p>MITTYCO · PRODUCT DETAILS</p>
                                    <h1>{order.order_number}</h1>
                                </div>
                                <img src={mittycoLogo} alt="Mittyco" />
                            </header>
                            <div className="packaging-details-meta">
                                <span>Packing slip: <strong>{slip.slip_number}</strong></span>
                                <span>Page <strong>{pageIndex + 1} / {pages.length}</strong></span>
                            </div>
                            <section className="packaging-details-items">
                                <div className="packaging-details-items-title"><h2>Product details</h2><strong>Quantity</strong></div>
                                {pageItems.length ? pageItems.map((item) => (
                                    <div className="packaging-details-item" key={item.id}>
                                        <div className="packaging-details-item-info">
                                            <strong>{item.product_name || "Product"}</strong>
                                            {item.sku && <span>SKU: {item.sku}</span>}
                                            <span>{[item.color, item.unit_type && item.size ? `${item.unit_type}: ${item.size}` : item.size].filter(Boolean).join(" · ") || "Standard"}</span>
                                        </div>
                                        <strong className="packaging-details-quantity">{item.quantity || 0}</strong>
                                        {item.barcode && (
                                            <div className="packaging-details-barcode">
                                                <span>MITTYCO ITEM BARCODE</span>
                                                <Code128Barcode value={item.barcode} label={`Product barcode ${item.barcode}`} />
                                            </div>
                                        )}
                                    </div>
                                )) : <p className="packaging-details-empty">No product items found for this order.</p>}
                            </section>
                            <footer className="packaging-details-footer">
                                <span>Total items: <strong>{orderItems.reduce((total, item) => total + Number(item.quantity || 0), 0)}</strong></span>
                                <span>{formatDate(slip.created_at)}</span>
                            </footer>
                        </section>
                    ));
                })}
            </article>
        </section>
    );
}
