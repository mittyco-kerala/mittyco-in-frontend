import React, { useEffect, useRef, useState } from "react";
import "../style/Cart.css";
import { AiOutlineDoubleRight } from "react-icons/ai";
import Cart_query from "../queries/Cart_query";
import { RemoveCart, saveQuantity } from "../api/Cart_api";
import { Link, useNavigate } from "react-router-dom";
import showToast from "../../../utils/toast";
import { getImageUrl } from "../../../utils/imageUrl";
import { clearCouponApplication, isInactiveCouponError } from "../../coupon/couponState";
import DirhamAmount from "../../../components/DirhamAmount";
import { getProductUrl } from "../../../utils/productUrl";
import client from "../../../lib/ApiClient";
import { NEW_ADDRESS_FOR_CART_URL, SHIPPING_ADDRESS_STORAGE_KEY } from "../addressFlow";

function Cart_page() {

    const navigate = useNavigate();

    const {
        data,
        isLoading,
        error,
        refetch
    } = Cart_query();

    const [cartItems, setCartItems] = useState([]);
    const [addresses, setAddresses] = useState([]);
    const [addressLookup, setAddressLookup] = useState("loading");
    const [selectedAddress, setSelectedAddress] = useState("");
    const [shippingQuote, setShippingQuote] = useState(null);
    const [shippingQuoteLoading, setShippingQuoteLoading] = useState(false);
    const [shippingQuoteError, setShippingQuoteError] = useState("");

    const timers = useRef({});
    const inactiveCouponsNotified = useRef(new Set());

    useEffect(() => {

        if (data?.items) {

            const nextItems = (Array.isArray(data.items) ? data.items : []).map(item => ({

        id: item.id,

        product: item.product,

        variant: item.variant,

        variant_size: item.variant_size,

        name: item.product_name || "Unknown Product",

        image: item.product_image || "",

        color: item.color || "",

        size: item.size || "",

        unit_type: item.unit_type || "",

        price: Number(item.discounted_price ?? item.original_price ?? 0),
        discountedPrice: Number(item.discounted_price ?? item.original_price ?? 0),

        originalPrice: Number(item.original_price || 0),

        discount: Number(item.discount_amount || 0),

        totalPrice: Number(item.total_price ?? 0),

        couponCode: item.coupon_code || "",

        couponStatus: item.coupon_status || "",

        quantity: item.quantity || 1,

        stock: item.stock || 0
    }));

            nextItems.filter((item) => item.couponStatus === "COUPON_INACTIVE").forEach((item) => {
                clearCouponApplication(item.product, item.couponCode);
                const notificationKey = `${item.product}:${item.couponCode}`;
                if (!inactiveCouponsNotified.current.has(notificationKey)) {
                    inactiveCouponsNotified.current.add(notificationKey);
                    showToast.warning("This coupon is no longer active.");
                }
            });
            setCartItems(nextItems);

        }

    }, [data]);

    useEffect(() => {
        let active = true;
        client.get("addresses/").then((response) => {
            const rows = Array.isArray(response.data)
                ? response.data
                : response.data?.results || [];
            if (!active) return;
            setAddresses(rows);
            setAddressLookup("ready");
            const storedAddressId = localStorage.getItem(SHIPPING_ADDRESS_STORAGE_KEY);
            const preferredAddress = rows.find((address) => String(address.id) === storedAddressId);
            const nextAddressId = preferredAddress?.id ?? rows[0]?.id ?? "";
            setSelectedAddress(String(nextAddressId));
            if (nextAddressId) localStorage.setItem(SHIPPING_ADDRESS_STORAGE_KEY, String(nextAddressId));
        }).catch(() => {
            if (active) setAddressLookup("error");
        });
        return () => { active = false; };
    }, []);

    useEffect(() => {
        if (addressLookup === "ready" && addresses.length === 0 && cartItems.length > 0) {
            navigate(NEW_ADDRESS_FOR_CART_URL, { replace: true });
        }
    }, [addressLookup, addresses.length, cartItems.length, navigate]);

    const cartQuoteKey = JSON.stringify({
        items: (data?.items || []).map((item) => [
            item.id,
            item.variant,
            item.variant_unit,
            item.quantity,
        ]),
        subtotal: data?.subtotal,
    });

    useEffect(() => {
        let active = true;
        if (!selectedAddress || !(data?.items || []).length) {
            setShippingQuote(null);
            setShippingQuoteLoading(false);
            setShippingQuoteError("");
            return () => { active = false; };
        }

        setShippingQuote(null);
        setShippingQuoteLoading(true);
        setShippingQuoteError("");
        client.get("shipping/quote/", { params: { address: selectedAddress } })
            .then((response) => {
                if (active) setShippingQuote(response.data || null);
            })
            .catch((requestError) => {
                if (active) {
                    setShippingQuoteError(
                        requestError.response?.data?.message
                        || "Could not calculate shipping for this address."
                    );
                }
            })
            .finally(() => {
                if (active) setShippingQuoteLoading(false);
            });

        return () => { active = false; };
    }, [selectedAddress, cartQuoteKey, data?.items]);

    const updateQuantity = (id, quantity) => {

        setShippingQuote(null);
        setShippingQuoteLoading(Boolean(selectedAddress));
        setShippingQuoteError("");

        setCartItems(prev =>
            prev.map(item => {

                if (item.id !== id)
                    return item;

                clearTimeout(
                    timers.current[id]
                );

                timers.current[id] = setTimeout(async () => {

                    try {

                        await saveQuantity(
                            id,
                            quantity
                        );

                        await refetch();

                    } catch (err) {
                        setShippingQuoteLoading(false);
                        setShippingQuoteError("Could not update the cart. Refresh it to recalculate shipping.");
                        if (isInactiveCouponError(err)) {
                            const item = cartItems.find((cartItem) => cartItem.id === id);
                            clearCouponApplication(item?.product, item?.couponCode);
                            showToast.warning("This coupon is no longer active.");
                        }
                        console.log(err);

                    }

                }, 500);

                return {
                    ...item,
                    quantity
                };

            })
        );

    };

    const increaseQuantity = (id) => {

        const item = cartItems.find(
            item => item.id === id
        );

        if (!item) {
            return;
        }

        if (item.quantity >= item.stock) {

            showToast.error(
                `Only ${item.stock} item${item.stock > 1 ? "s" : ""} available in stock`
            );

            return;
        }

        const newQuantity = item.quantity + 1;

        setShippingQuote(null);
        setShippingQuoteLoading(Boolean(selectedAddress));
        setShippingQuoteError("");

        setCartItems(prev =>
            prev.map(cart =>
                cart.id === id
                    ? {
                        ...cart,
                        quantity: newQuantity
                    }
                    : cart
            )
        );

        clearTimeout(timers.current[id]);

        timers.current[id] = setTimeout(async () => {

            try {

                await saveQuantity(
                    id,
                    newQuantity
                );

                await refetch();

            } catch (error) {

                setShippingQuoteLoading(false);
                setShippingQuoteError("Could not update the cart. Refresh it to recalculate shipping.");

                if (isInactiveCouponError(error)) {
                    const latestItem = cartItems.find((cartItem) => cartItem.id === id);
                    clearCouponApplication(latestItem?.product, latestItem?.couponCode);
                    showToast.warning("This coupon is no longer active.");
                }

                showToast.error(
                    "Failed to update quantity"
                );

                console.log(error);

            }

        }, 500);

    };

    const decreaseQuantity = (id) => {

        const item = cartItems.find(
            i => i.id === id
        );

        if (!item)
            return;

        updateQuantity(
            id,
            Math.max(
                1,
                item.quantity - 1
            )
        );

    };

    const removeItem = async (id) => {

        setShippingQuote(null);
        setShippingQuoteLoading(Boolean(selectedAddress));
        setShippingQuoteError("");

        try {

            await RemoveCart(id);

            showToast.success(
                "Item removed from cart"
            );

            await refetch();

        } catch (err) {

            setShippingQuoteLoading(false);
            setShippingQuoteError("Could not update the cart. Refresh it to recalculate shipping.");

            console.log(err);

        }

    };

    const subtotal = Number(shippingQuote?.subtotal ?? data?.subtotal ?? 0);

    const shipping = shippingQuote ? Number(shippingQuote.shipping || 0) : null;
    const total = shippingQuote ? Number(shippingQuote.total || 0) : null;

    if (isLoading)
        return <p>Loading...</p>;

    if (error)
        return <p>Something went wrong</p>;

    return (
        <div className="checkout-page">

            <div
                className="toshop"
                style={{
                    paddingLeft: "10px"
                }}
            >
                <Link to="/shop">
                    Shop
                </Link>

                <AiOutlineDoubleRight />
            </div>

            <div className="checkout-container">

                <aside className="order-summary">

                    <h2>
                        Cart Items
                    </h2>

                    {
                        cartItems.length > 0
                            ? (

                                cartItems.map(cart => (

                                    <div
                                        className="product"
                                        key={cart.id}
                                    >

                                        <img

                                            src={getImageUrl(cart.image)}

                                            alt={cart.name}

                                            onClick={() => navigate(getProductUrl(
                                                { id: cart.product, name: cart.name },
                                                { id: cart.variant, color: cart.color, price: cart.originalPrice },
                                                {
                                                    id: cart.variant_size,
                                                    unit: cart.size,
                                                    unit_type: cart.unit_type,
                                                    price: cart.originalPrice,
                                                },
                                            ))}

                                        />

                                        <div className="product-details">

                                            <h4>
                                                {cart.name}
                                            </h4>

                                            {cart.couponStatus === "COUPON_INACTIVE" && (
                                                <p className="coupon-inactive-warning" role="alert">
                                                    This coupon is no longer active.
                                                </p>
                                            )}

                                            <p>
                                                Color : {cart.color}
                                            </p>

                                            {cart.variant_size !== null && (
                                                <p>
                                                    {cart.unit_type || "Variant Option"} : {cart.size}
                                                </p>
                                            )}

                                            <div className="quantity-box">

                                                <button
                                                    onClick={() =>
                                                        decreaseQuantity(cart.id)
                                                    }
                                                >
                                                    -
                                                </button>

                                                <span>
                                                    {cart.quantity}
                                                </span>

                                                <button
                                                    onClick={() =>
                                                        increaseQuantity(cart.id)
                                                    }
                                                >
                                                    +
                                                </button>

                                            </div>

                                            <button

                                                className="cart_remove-btn"

                                                onClick={() =>
                                                    removeItem(cart.id)
                                                }

                                            >
                                                Remove
                                            </button>

                                        </div>

                                        <div className="cart-price">

                                            {
                                                cart.originalPrice >
                                                cart.price && (

                                                    <del>
                                                        <DirhamAmount value={cart.originalPrice * cart.quantity} />

                                                    </del>

                                                )
                                            }

                                            <h5>
                                                <DirhamAmount value={cart.totalPrice} />

                                            </h5>

                                        </div>

                                    </div>

                                ))

                            )

                            : (

                                <p>
                                    Cart is empty
                                </p>

                            )
                    }

                </aside>

                <div className="checkout-right">

                    <div className="sticky-summary">

                        <div className="Checkout_card">

                            <div className="cart-shipping-address">
                                <label htmlFor="cart-shipping-address">Delivery address</label>
                                {addresses.length > 0 ? (
                                    <select
                                        id="cart-shipping-address"
                                        value={selectedAddress}
                                        onChange={(event) => {
                                            setSelectedAddress(event.target.value);
                                            localStorage.setItem(SHIPPING_ADDRESS_STORAGE_KEY, event.target.value);
                                        }}
                                    >
                                        {addresses.map((address) => (
                                            <option key={address.id} value={String(address.id)}>
                                                {[address.full_name, address.city, address.postal_code]
                                                    .filter(Boolean)
                                                    .join(" · ")}
                                            </option>
                                        ))}
                                    </select>
                                ) : addressLookup === "error" ? (
                                    <p role="alert">Could not load your addresses. Refresh the page and try again.</p>
                                ) : (
                                    <p>No saved address. <Link to={NEW_ADDRESS_FOR_CART_URL}>Add an address</Link> to calculate shipping.</p>
                                )}
                                {shippingQuoteError && <p className="cart-shipping-error" role="alert">{shippingQuoteError}</p>}
                            </div>

                            <div className="price-row">

                                <span>
                                    Subtotal
                                </span>

                                <span>
                                    <DirhamAmount value={subtotal} />
                                </span>

                            </div>

                            <div className="price-row">

                                <span>
                                    Shipping
                                </span>

                                <span>
                                    {shippingQuoteLoading
                                        ? "Calculating…"
                                        : shippingQuote
                                            ? shipping === 0 ? "FREE" : <DirhamAmount value={shipping} />
                                            : shippingQuoteError
                                                ? "Unavailable"
                                                : "Address needed"}
                                </span>

                            </div>

                            {shippingQuote && (
                                <div className="cart-shipping-detail">
                                    {shippingQuote.free_delivery
                                        ? `Local delivery · ${shippingQuote.distance_km ?? "within 5"} km`
                                        : `${shippingQuote.tariff_source === "india_post_api" ? "Live India Post quote" : shippingQuote.tariff_source === "delhivery_api" ? "Delhivery quote" : "Estimated delivery charge"} · PIN ${shippingQuote.destination_pincode || "—"} · Parcel ${shippingQuote.weight_grams} g${shippingQuote.chargeable_weight_grams ? ` · Chargeable ${shippingQuote.chargeable_weight_grams} g` : ""}`}
                                </div>
                            )}
                            {shippingQuote && shippingQuote.distance_km == null && (
                                <div className="cart-shipping-detail" role="status">
                                    5 km free delivery needs the store and delivery locations. Edit this address and tap Use delivery location to check eligibility.
                                </div>
                            )}

                            <div className="total-row">

                                <span>
                                    Total
                                </span>

                                <span>
                                    {total === null
                                        ? shippingQuoteLoading
                                            ? "Calculating…"
                                            : shippingQuoteError
                                                ? "Unavailable"
                                                : "Select address"
                                        : <DirhamAmount value={total} />}
                                </span>

                            </div>

                            <button

                                className="continue-btn"

                                disabled={
                                    cartItems.length === 0
                                }

                                onClick={() => {
                                    if (addressLookup === "loading") {
                                        showToast.info("Checking your delivery addresses...");
                                        return;
                                    }
                                    if (addressLookup === "error") {
                                        showToast.error("Could not load your addresses. Refresh the page and try again.");
                                        return;
                                    }
                                    navigate(selectedAddress ? "/checkoutpage" : NEW_ADDRESS_FOR_CART_URL);
                                }}

                            >
                                Proceed to Checkout

                            </button>

                        </div>

                    </div>

                </div>

            </div>

        </div>

    );

}

export default Cart_page;
