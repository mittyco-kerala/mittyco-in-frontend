import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import client from "../../../lib/ApiClient";
import "../style/Checkout.css";
import { getImageUrl } from "../../../utils/imageUrl";
import showToast from "../../../utils/toast";
import { clearCouponApplication, isInactiveCouponError } from "../../coupon/couponState";
import DirhamAmount from "../../../components/DirhamAmount";
import { loadRazorpayCheckout } from "../../../lib/razorpay";
import { NEW_ADDRESS_FOR_CART_URL, SHIPPING_ADDRESS_STORAGE_KEY } from "../addressFlow";

const Checkout = () => {

    const navigate = useNavigate();
    const ORDER_REQUEST_TIMEOUT = 35000;

    const [addresses, setAddresses] = useState([]);
    const [addressesLoaded, setAddressesLoaded] = useState(false);
    const [cartItems, setCartItems] = useState([]);
    const [selectedAddress, setSelectedAddress] = useState(null);

    const [cartSummary, setCartSummary] = useState({
        subtotal: 0,
        shipping: 0,
        total: 0,
        discount: 0,
    });
    const [shippingQuote, setShippingQuote] = useState(null);

    const [loading, setLoading] = useState(true);
    const [processing, setProcessing] = useState(false);
    const [checkoutError, setCheckoutError] = useState("");
    const [paymentMethod, setPaymentMethod] = useState("RAZORPAY");
    const [partnerNotice, setPartnerNotice] = useState("");
    const delhiveryAvailable = shippingQuote?.fulfillment_provider === "delhivery";

    useEffect(() => {
        if (!partnerNotice) return undefined;
        const closeOnEscape = (event) => {
            if (event.key === "Escape") setPartnerNotice("");
        };
        window.addEventListener("keydown", closeOnEscape);
        return () => window.removeEventListener("keydown", closeOnEscape);
    }, [partnerNotice]);

    const fetchShippingQuote = useCallback(async (addressId) => {
        if (!addressId) return null;
        try {
            const response = await client.get("shipping/quote/", {
                params: { address: addressId },
                timeout: ORDER_REQUEST_TIMEOUT,
            });
            const quote = response.data || {};
            setShippingQuote(quote);
            setCartSummary((current) => ({
                ...current,
                shipping: Number(quote.shipping || 0),
                total: Number(quote.total || current.total || 0),
            }));
            return quote;
        } catch (error) {
            setShippingQuote(null);
            setCheckoutError(error.response?.data?.message || "Could not calculate the delivery charge.");
            return null;
        }
    }, []);

    const fetchAddresses = useCallback(async () => {

        try {

            const response = await client.get("addresses/");

            setAddresses(response.data);
            setAddressesLoaded(true);

            const storedAddressId = localStorage.getItem(SHIPPING_ADDRESS_STORAGE_KEY);
            const preferredAddress = response.data.find(
                (address) => String(address.id) === storedAddressId
            );
            const selectedAddressId = preferredAddress?.id || response.data[0]?.id || null;
            if (selectedAddressId) setSelectedAddress(selectedAddressId);
            return selectedAddressId;

        } catch (error) {

            console.log(error);
            return null;

        }

    }, []);

    const fetchCart = useCallback(async () => {

        try {

            const response = await client.get("cart/", { timeout: ORDER_REQUEST_TIMEOUT });

            const cartData = response.data || {};
            const inactiveItems = (Array.isArray(cartData.items) ? cartData.items : []).filter((item) => item.coupon_status === "COUPON_INACTIVE");
            inactiveItems.forEach((item) => clearCouponApplication(item.product, item.coupon_code));

            setCartItems(cartData.items || []);

            setCartSummary({
                subtotal: Number(cartData.subtotal || 0),
                shipping: Number(cartData.shipping || 0),
                total: Number(cartData.total || 0),
                discount: Number(cartData.discount || 0),
            });

            return cartData;

        } catch (error) {

            console.log(error);
            setCheckoutError("Could not refresh your cart. Please try again.");
            return null;

        }

    }, []);

    useEffect(() => {
        const loadCheckout = async () => {
            const [firstAddressId] = await Promise.all([
                fetchAddresses(),
                fetchCart()
            ]);
            if (firstAddressId) await fetchShippingQuote(firstAddressId);

            setLoading(false);
        };

        loadCheckout();
    }, [fetchAddresses, fetchCart, fetchShippingQuote]);

    useEffect(() => {
        if (!loading && addressesLoaded && addresses.length === 0 && cartItems.length > 0) {
            navigate(NEW_ADDRESS_FOR_CART_URL, { replace: true });
        }
    }, [loading, addressesLoaded, addresses.length, cartItems.length, navigate]);

    const placeOrder = async () => {

        if (processing) return;

        if (!selectedAddress) {

            alert("Please select delivery address");

            return;

        }

        try {

            setProcessing(true);
            setCheckoutError("");

            const latestCart = await fetchCart();
            if (!latestCart) {
                setProcessing(false);
                return;
            }

            const latestShippingQuote = await fetchShippingQuote(selectedAddress);
            if (!latestShippingQuote) {
                setProcessing(false);
                return;
            }

            const inactiveItems = (Array.isArray(latestCart.items) ? latestCart.items : []).filter((item) => item.coupon_status === "COUPON_INACTIVE");
            if (inactiveItems.length) {
                inactiveItems.forEach((item) => clearCouponApplication(item.product, item.coupon_code));
                setCheckoutError("This coupon is no longer active. Your cart has been updated.");
                showToast.warning("This coupon is no longer active. Your cart has been updated.");
                setProcessing(false);
                return;
            }

            const idempotencyKey = crypto.randomUUID();

            const Razorpay = await loadRazorpayCheckout();
            const response = await client.post(
                "payment/create-razorpay-order/",
                { address: selectedAddress },
                {
                    timeout: ORDER_REQUEST_TIMEOUT,
                    headers: { "Idempotency-Key": idempotencyKey },
                },
            );
            const checkout = response.data || {};
            if (!checkout.razorpay_order_id || !checkout.key_id || !checkout.amount) {
                throw new Error("Razorpay checkout could not be started.");
            }

            await new Promise((resolve, reject) => {
                let settled = false;
                let failureReported = false;
                const finish = (callback, value) => {
                    if (settled) return;
                    settled = true;
                    callback(value);
                };
                const reportCheckoutIncomplete = () => {
                    if (settled || failureReported) return;
                    failureReported = true;
                    client.post(
                        "payment/report-razorpay-checkout-incomplete/",
                        { razorpay_order_id: checkout.razorpay_order_id },
                        { timeout: ORDER_REQUEST_TIMEOUT },
                    ).catch((reportError) => {
                        console.warn("Could not record the incomplete checkout notification.", reportError);
                    });
                };
                const razorpay = new Razorpay({
                    key: checkout.key_id,
                    amount: checkout.amount,
                    currency: checkout.currency,
                    name: checkout.name || "Mittyco",
                    description: checkout.description || "Mittyco online order",
                    order_id: checkout.razorpay_order_id,
                    prefill: checkout.prefill,
                    theme: checkout.theme,
                    modal: {
                        ondismiss: () => {
                            reportCheckoutIncomplete();
                            finish(reject, new Error("Payment was cancelled."));
                        },
                    },
                    handler: async (paymentResponse) => {
                        try {
                            const verification = await client.post(
                                "payment/verify-razorpay-payment/",
                                paymentResponse,
                                { timeout: ORDER_REQUEST_TIMEOUT },
                            );
                            finish(resolve, verification.data);
                        } catch (verificationError) {
                            finish(reject, verificationError);
                        }
                    },
                });
                razorpay.on("payment.failed", () => {
                    reportCheckoutIncomplete();
                    finish(reject, new Error("Razorpay payment failed."));
                });
                razorpay.open();
            });

            showToast.success("Razorpay payment successful. Order placed.");
            setProcessing(false);
            navigate(`/payment-success?provider=razorpay&order_id=${encodeURIComponent(response.data?.razorpay_order_id || checkout.razorpay_order_id)}`);

        } catch (error) {

            console.log(error);
            if (isInactiveCouponError(error)) {
                const responseData = error.response?.data || {};
                clearCouponApplication(null, responseData.coupon_code);
                setCheckoutError("This coupon is no longer active. Your cart has been updated.");
                showToast.warning("This coupon is no longer active. Your cart has been updated.");
                await fetchCart();
            } else {
                setCheckoutError("Unable to place the order. Please try again.");
            }

            setProcessing(false);

        }

    };

    if (loading) {

        return (

            <div className="checkout-loading">

                Loading...

            </div>

        );

    }
        return (

        <div className="mittyco-checkout">

            <div className="mittyco-checkout-header">

                <h1 className="mittyco-checkout-title">

                    Checkout

                </h1>

                <p className="mittyco-checkout-subtitle">

                    Pay securely online using Razorpay.

                </p>

                {checkoutError && <p className="coupon-inactive-warning" role="alert">{checkoutError}</p>}

            </div>

            <div className="mittyco-checkout-wrapper">

                <div className="mittyco-checkout-left">

                    <div className="mittyco-checkout-card">

                        <div className="mittyco-card-header">

                            <h2>

                                Delivery Address

                            </h2>

                            <button
                                className="mittyco-add-address-btn"
                                onClick={() => navigate(NEW_ADDRESS_FOR_CART_URL)}
                            >

                                + Add Address

                            </button>

                        </div>

                        {

                            addresses.length === 0 ?

                                <div className="mittyco-empty-box">

                                    <p>

                                        No address found

                                    </p>

                                </div>

                                :

                                addresses.map((address) => (

                                    <div
                                        key={address.id}
                                        className={`mittyco-address-card ${
                                            selectedAddress === address.id
                                                ? "active"
                                                : ""
                                        }`}
                                        onClick={() => {
                                            setSelectedAddress(address.id);
                                            localStorage.setItem(SHIPPING_ADDRESS_STORAGE_KEY, String(address.id));
                                            fetchShippingQuote(address.id);
                                        }}
                                    >

                                        <input
                                            type="radio"
                                            checked={
                                                selectedAddress === address.id
                                            }
                                            onChange={() => {
                                                setSelectedAddress(address.id);
                                                localStorage.setItem(SHIPPING_ADDRESS_STORAGE_KEY, String(address.id));
                                                fetchShippingQuote(address.id);
                                            }}
                                        />

                                        <div className="mittyco-address-info">

                                            <h4>

                                                {address.full_name}

                                            </h4>

                                            <p>

                                                {address.phone}

                                            </p>

                                            <p>

                                                {address.address_line}

                                            </p>

                                            <p>

                                                {address.city},{" "}
                                                {address.postal_code}

                                            </p>

                                            <p>

                                                {address.country}

                                            </p>

                                        </div>

                                    </div>

                                ))

                        }

                    </div>

                    <div className="mittyco-checkout-card mittyco-delivery-partners">
                        <h2>Delivery partner</h2>
                        <p className="mittyco-delivery-partners-intro">
                            {delhiveryAvailable
                                ? "Delhivery is the default delivery partner for this order."
                                : "Your order currently uses the store's available delivery service. More choices are on the way."}
                        </p>
                        <div className="mittyco-delivery-partner-list">
                            <button
                                type="button"
                                className={`mittyco-delivery-partner-option ${delhiveryAvailable ? "active" : ""}`}
                                aria-pressed={delhiveryAvailable}
                                onClick={() => {
                                    if (!delhiveryAvailable) setPartnerNotice("Delhivery is being set up. For now, your order will use the store's current delivery service.");
                                }}
                            >
                                <span className="mittyco-delivery-partner-radio" aria-hidden="true" />
                                <span className="mittyco-delivery-partner-icon" aria-hidden="true">D</span>
                                <span className="mittyco-delivery-partner-copy">
                                    <strong>Delhivery</strong>
                                    <small>{delhiveryAvailable ? "Selected for this order" : "Planned default when available"}</small>
                                </span>
                                <span className="mittyco-delivery-partner-badge">{delhiveryAvailable ? "Selected" : "Coming soon"}</span>
                            </button>
                            <button
                                type="button"
                                className="mittyco-delivery-partner-option"
                                aria-pressed={false}
                                onClick={() => setPartnerNotice(delhiveryAvailable
                                    ? "India Post delivery is currently unavailable. Your order will stay with Delhivery. Please continue checkout with Delhivery."
                                    : "India Post delivery is currently unavailable. Please continue checkout with the available delivery service.")}
                            >
                                <span className="mittyco-delivery-partner-radio" aria-hidden="true" />
                                <span className="mittyco-delivery-partner-icon" aria-hidden="true">IP</span>
                                <span className="mittyco-delivery-partner-copy">
                                    <strong>India Post</strong>
                                    <small>Customer selection is coming soon</small>
                                </span>
                                <span className="mittyco-delivery-partner-badge">Coming soon</span>
                            </button>
                        </div>
                    </div>

                    <div className="mittyco-checkout-card">

                        <h2>

                            Order Method

                        </h2>

                        <div className="mittyco-payment-card">

                            <div className="mittyco-payment-title">

                            Choose how to place your order

                            </div>

                            <p>

                                Pay securely with Razorpay.

                            </p>

                            <label className={`mittyco-payment-option ${paymentMethod === "RAZORPAY" ? "active" : ""}`}>
                                <input
                                    type="radio"
                                    name="payment-method"
                                    value="RAZORPAY"
                                    checked={paymentMethod === "RAZORPAY"}
                                    onChange={() => setPaymentMethod("RAZORPAY")}
                                />
                                <span>
                                    <strong>Pay online with Razorpay</strong>
                                    <small>Choose your preferred payment method securely.</small>
                                </span>
                            </label>

                        </div>

                    </div>

                </div>

                <div className="mittyco-checkout-right">

                    <div className="mittyco-checkout-card">

                        <h2>

                            Order Summary

                        </h2>

                        {

                            cartItems.length === 0 ?

                                <div className="mittyco-empty-box">

                                    <p>

                                        Your cart is empty

                                    </p>

                                </div>

                                :

                                cartItems.map((item) => (

                                    <div
                                        key={item.id}
                                        className="mittyco-summary-item"
                                    >

                                        <div className="mittyco-summary-image">

                                            <img
                                                src={getImageUrl(item.product_image)}
                                                alt={item.product_name}
                                            />

                                        </div>

                                        <div className="mittyco-summary-details">

                                            <h4>

                                                {item.product_name}

                                            </h4>

                                            {item.variant_size !== null && (
                                                <p>

                                                    {item.unit_type || "Variant Option"} : {item.size}

                                                </p>
                                            )}

                                            <p>

                                                Color : {item.color}

                                            </p>

                                            {item.coupon_status === "COUPON_INACTIVE" && (
                                                <p className="coupon-inactive-warning" role="alert">
                                                    This coupon is no longer active.
                                                </p>
                                            )}

                                            <p>

                                                Qty : {item.quantity}

                                            </p>

                                        </div>

                                        <div className="mittyco-summary-price">

                                            <DirhamAmount value={Number(item.total_price)} />

                                        </div>

                                    </div>

                                ))

                        }

                        <div className="mittyco-summary-total">
                                                        <div className="mittyco-summary-row">

                                <span>

                                    Subtotal

                                </span>

                                <span>

                                            <DirhamAmount value={cartSummary.subtotal} />

                                </span>

                            </div>

                            {/* <div className="mittyco-summary-row">

                                <span>

                                    Offer Discount

                                </span>

                                <span
                                    style={{
                                        color: "#1d9d55",
                                        fontWeight: "600",
                                    }}
                                >

                                    <DirhamAmount value={-cartSummary.discount} />

                                </span>

                            </div> */}

                            <div className="mittyco-summary-row mittyco-shipping-row">

                                <span className="mittyco-shipping-label">

                                    Shipping

                                </span>

                                <span className="mittyco-shipping-value">

                                    {
                                        cartSummary.shipping === 0
                                            ? "FREE"
                                            : <DirhamAmount value={cartSummary.shipping} />
                                    }

                                </span>

                                {shippingQuote?.weight_grams ? (
                                    <small className="mittyco-shipping-note">
                                        {shippingQuote.free_delivery
                                            ? `Local delivery · within ${shippingQuote.free_delivery_radius_km || 5} km`
                                            : `${shippingQuote.tariff_source === "india_post_api" ? "Live India Post quote" : shippingQuote.tariff_source === "delhivery_api" ? "Delhivery quote" : "Estimated delivery charge"} · Parcel ${shippingQuote.weight_grams} g${shippingQuote.chargeable_weight_grams ? ` · Chargeable ${shippingQuote.chargeable_weight_grams} g` : ""}`}
                                    </small>
                                ) : null}
                                {shippingQuote && shippingQuote.distance_km == null && (
                                    <small className="mittyco-shipping-note" role="status">
                                        5 km free delivery needs the store and delivery locations. Edit this address and tap Use delivery location to check eligibility.
                                    </small>
                                )}

                            </div>

                            <div className="mittyco-summary-row">

                                <span>

                                    Tax

                                </span>

                                <span>

                                    Included

                                </span>

                            </div>

                            <div className="mittyco-summary-divider"></div>

                            <div className="mittyco-grand-total">

                                <div>

                                    <h3>

                                        Total

                                    </h3>

                                </div>

                                <h2>

                                            <DirhamAmount value={cartSummary.total} />

                                </h2>

                            </div>

                        </div>

                        <button
                            className="mittyco-checkout-btn"
                            onClick={placeOrder}
                            disabled={processing || cartItems.length === 0}
                        >

                            {

                                processing

                                    ?

                                    "Placing order..."

                                    :

                                    "Pay with Razorpay"

                            }

                        </button>

                        <p className="mittyco-payment-note">

                            Complete your payment securely through Razorpay.

                        </p>

                    </div>

                </div>

            </div>

            {partnerNotice && (
                <div className="mittyco-partner-dialog-backdrop" onClick={() => setPartnerNotice("")}>
                    <div
                        className="mittyco-partner-dialog"
                        role="alertdialog"
                        aria-modal="true"
                        aria-labelledby="mittyco-partner-dialog-title"
                        aria-describedby="mittyco-partner-dialog-description"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <h2 id="mittyco-partner-dialog-title">{delhiveryAvailable ? "India Post is currently unavailable" : "Delivery option is currently unavailable"}</h2>
                        <p id="mittyco-partner-dialog-description">{partnerNotice}</p>
                        <button type="button" autoFocus onClick={() => setPartnerNotice("")}>{delhiveryAvailable ? "Continue with Delhivery" : "Continue checkout"}</button>
                    </div>
                </div>
            )}

        </div>

    );

};

export default Checkout;
