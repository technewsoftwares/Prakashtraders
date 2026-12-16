
import {
  useContext,
  useRef,
  useState,
} from "react";

import {
  Link,
  useNavigate,
} from "react-router-dom";

import { IoTrashOutline } from "react-icons/io5";

import {
  ShoppingCart,
  Plus,
  Minus,
  Truck,
  RefreshCw,
} from "lucide-react";

import { ShopContext } from "../Context/Context";

import toast from "react-hot-toast";


const Cart = () => {

  const {
    isAuth,
    role,
    cartItems,
    cartLoading,
    cartError,
    removeFromCart,
    updateCartQuantity,
    reloadCart,
  } = useContext(ShopContext);

  const navigate = useNavigate();

  const [busyIds, setBusyIds] =
    useState([]);

  const pending = useRef(new Set());

  // ========================================
  // CART CALCULATIONS
  // ========================================

  const total = cartItems.reduce(
    (sum, item) =>
      sum +
      Number(item.price || 0) *
      Number(item.qty || 1),
    0
  );

  const totalQuantity = cartItems.reduce(
    (sum, item) =>
      sum + Number(item.qty || 1),
    0
  );

  const unavailableItems = cartItems.some(
    (item) =>
      item.is_active === false ||
      Number(item.stock || 0) <
        Number(item.qty || 1)
  );

  const formatPrice = (amount) =>
    Number(amount || 0).toLocaleString(
      "en-IN",
      {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }
    );

  // ========================================
  // PRODUCT REQUEST LOCK
  // ========================================

  const startOperation = (id) => {

    if (pending.current.has(id)) {
      return false;
    }

    pending.current.add(id);

    setBusyIds((previous) => [
      ...previous,
      id,
    ]);

    return true;

  };

  const finishOperation = (id) => {

    pending.current.delete(id);

    setBusyIds((previous) =>
      previous.filter(
        (itemId) => itemId !== id
      )
    );

  };

  // ========================================
  // UPDATE QUANTITY
  // ========================================

  const handleQuantity = async (
    item,
    quantity
  ) => {

    if (
      quantity < 1 ||
      quantity > 100 ||
      quantity > Number(item.stock || 0)
    ) {
      return;
    }

    if (!startOperation(item.id)) return;

    try {

      await updateCartQuantity(
        item.id,
        quantity
      );

    } finally {

      finishOperation(item.id);

    }

  };

  // ========================================
  // REMOVE PRODUCT
  // ========================================

  const handleRemove = async (id) => {

    if (!startOperation(id)) return;

    try {

      await removeFromCart(id);

    } finally {

      finishOperation(id);

    }

  };

  // ========================================
  // CHECKOUT
  // ========================================

  const handleCheckout = () => {

    if (
      !isAuth ||
      role !== "user"
    ) {

      navigate("/login");

      return;

    }

    if (
      cartLoading ||
      cartError ||
      busyIds.length > 0 ||
      !cartItems.length
    ) {
      return;
    }

    if (unavailableItems) {

      toast.error(
        "Please remove unavailable products or correct their quantities."
      );

      return;

    }

    if (totalQuantity !== 1) {

      toast.error(
        "Automatic shipping is currently available for one product per order."
      );

      return;

    }

    navigate("/payment", {
      state: {
        items: cartItems,
        total,
        source: "cart",
      },
    });

  };

  // ========================================
  // LOGIN REQUIRED
  // ========================================

  if (!isAuth || role !== "user") {

    return (

      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center px-4">

        <ShoppingCart
          size={72}
          className="text-zinc-500 mb-6"
        />

        <h1 className="text-3xl font-bold mb-3 text-center">
          Login to View Your Cart
        </h1>

        <p className="text-zinc-400 text-center mb-8">
          Sign in to access your saved shopping cart.
        </p>

        <Link
          to="/login"
          className="bg-emerald-500 hover:bg-emerald-400 text-black font-bold px-8 py-3 rounded-xl"
        >
          Customer Login
        </Link>

      </div>

    );

  }

  // ========================================
  // LOADING STATE
  // ========================================

  if (cartLoading) {

    return (

      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center">

        <RefreshCw
          size={36}
          className="animate-spin text-emerald-400 mb-4"
        />

        <p className="text-zinc-400">
          Loading your saved cart...
        </p>

      </div>

    );

  }

  // ========================================
  // ERROR STATE
  // ========================================

  if (cartError) {

    return (

      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center px-4">

        <h2 className="text-2xl font-bold mb-3">
          Unable to Load Cart
        </h2>

        <p className="text-zinc-400 mb-6">
          Please try again.
        </p>

        <button
          type="button"
          onClick={reloadCart}
          className="bg-emerald-500 text-black font-bold px-6 py-3 rounded-xl"
        >
          Try Again
        </button>

      </div>

    );

  }

  // ========================================
  // EMPTY CART
  // ========================================

  if (cartItems.length === 0) {

    return (

      <div className="min-h-screen bg-black text-white flex flex-col items-center justify-center px-4">

        <div className="text-7xl mb-6">
          🛒
        </div>

        <h1 className="text-3xl font-bold mb-3">
          Your Cart is Empty
        </h1>

        <p className="text-zinc-400 text-center mb-8">
          Explore our products and add your favourite
          items to your cart.
        </p>

        <Link
          to="/products/all-products"
          className="bg-emerald-500 hover:bg-emerald-400 text-black font-bold px-8 py-3 rounded-xl"
        >
          Continue Shopping
        </Link>

      </div>

    );

  }

  // ========================================
  // SHOPPING CART
  // ========================================

  return (

    <div className="min-h-screen bg-black text-white py-10 px-4 sm:px-6 lg:px-12">

      <div className="max-w-7xl mx-auto">

        {/* PAGE HEADER */}

        <div className="mb-8">

          <h1 className="text-3xl md:text-4xl font-black">
            Shopping{" "}
            <span className="text-emerald-400">
              Cart
            </span>
          </h1>

          <p className="text-zinc-400 mt-2">
            {totalQuantity} item(s) in your cart
          </p>

        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">

          {/* CART PRODUCTS */}

          <div className="lg:col-span-2 space-y-4">

            {cartItems.map((item) => {

              const quantity =
                Number(item.qty || 1);

              const stock =
                Number(item.stock || 0);

              const busy =
                busyIds.includes(item.id);

              const unavailable =
                item.is_active === false ||
                stock < quantity;

              return (

                <div
                  key={item.id}
                  className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row items-center gap-5"
                >

                  {/* PRODUCT IMAGE */}

                  <Link
                    to={`/product/${item.id}`}
                    className="w-full sm:w-32 h-36 sm:h-32 bg-white rounded-xl overflow-hidden flex items-center justify-center shrink-0"
                  >

                    <img
                      src={
                        item.image ||
                        item.image_1 ||
                        "/image.jpeg"
                      }
                      alt={item.name}
                      className="w-full h-full object-contain p-2"
                      loading="lazy"
                      onError={(event) => {

                        if (
                          !event.currentTarget.src.endsWith(
                            "/image.jpeg"
                          )
                        ) {
                          event.currentTarget.src =
                            "/image.jpeg";
                        }

                      }}
                    />

                  </Link>

                  {/* PRODUCT INFORMATION */}

                  <div className="flex-1 w-full">

                    <h2 className="text-lg font-bold mb-2">
                      {item.name}
                    </h2>

                    {item.brand && (

                      <p className="text-sm text-zinc-400 mb-2">
                        {item.brand}
                      </p>

                    )}

                    <p className="text-emerald-400 text-xl font-bold">
                      ₹{formatPrice(item.price)}
                    </p>

                    {/* QUANTITY CONTROLS */}

                    <div className="flex items-center gap-3 mt-4">

                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        disabled={
                          busy ||
                          quantity <= 1 ||
                          item.is_active === false
                        }
                        onClick={() =>
                          handleQuantity(
                            item,
                            quantity - 1
                          )
                        }
                        className="bg-zinc-800 hover:bg-zinc-700 p-2 rounded-lg disabled:opacity-40"
                      >
                        <Minus size={16} />
                      </button>

                      <span className="min-w-8 text-center font-semibold">
                        {quantity}
                      </span>

                      <button
                        type="button"
                        aria-label="Increase quantity"
                        disabled={
                          busy ||
                          item.is_active === false ||
                          quantity >= Math.min(stock, 100)
                        }
                        onClick={() =>
                          handleQuantity(
                            item,
                            quantity + 1
                          )
                        }
                        className="bg-zinc-800 hover:bg-zinc-700 p-2 rounded-lg disabled:opacity-40"
                      >
                        <Plus size={16} />
                      </button>

                      {busy && (

                        <RefreshCw
                          size={16}
                          className="animate-spin text-zinc-400"
                        />

                      )}

                    </div>

                    {unavailable && (

                      <p className="text-red-400 text-sm mt-3">

                        {
                          item.is_active === false
                            ? "Product unavailable"
                            : "Insufficient stock for selected quantity"
                        }

                      </p>

                    )}

                    <p className="text-white font-semibold mt-3">

                      Item Total: ₹

                      {formatPrice(
                        Number(item.price || 0) *
                        quantity
                      )}

                    </p>

                  </div>

                  {/* REMOVE PRODUCT */}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleRemove(item.id)
                    }
                    title="Remove product"
                    aria-label={`Remove ${item.name}`}
                    className="bg-red-500/10 hover:bg-red-500/20 text-red-400 p-3 rounded-xl disabled:opacity-50"
                  >

                    <IoTrashOutline size={22} />

                  </button>

                </div>

              );

            })}

            <Link
              to="/products/all-products"
              className="inline-block text-emerald-400 hover:text-emerald-300 font-semibold mt-4"
            >
              ← Continue Shopping
            </Link>

          </div>

          {/* ORDER SUMMARY */}

          <div className="lg:col-span-1">

            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-6 lg:sticky lg:top-24">

              <h2 className="text-xl font-bold mb-6">
                Order Summary
              </h2>

              <div className="flex justify-between mb-4">

                <span className="text-zinc-400">
                  Subtotal
                </span>

                <span className="font-semibold">
                  ₹{formatPrice(total)}
                </span>

              </div>

              <div className="flex justify-between mb-4">

                <span className="text-zinc-400">
                  Total Items
                </span>

                <span className="font-semibold">
                  {totalQuantity}
                </span>

              </div>

              <div className="flex justify-between gap-3 mb-5">

                <span className="text-zinc-400">
                  Shipping
                </span>

                <span className="text-zinc-400 text-sm text-right">
                  Calculated at checkout
                </span>

              </div>

              <div className="border-t border-zinc-700 my-5" />

              <div className="flex justify-between items-center gap-3 mb-2">

                <span className="text-lg font-bold">
                  Estimated Total
                </span>

                <span className="text-2xl font-black text-emerald-400">
                  ₹{formatPrice(total)}
                </span>

              </div>

              <p className="text-xs text-zinc-500 text-right mb-6">
                Excluding shipping charges
              </p>

              {/* DELIVERY INFORMATION */}

              <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-4 mb-5">

                <div className="flex items-center gap-2 text-emerald-400 font-semibold text-sm">

                  <Truck size={18} />

                  Delivery Information

                </div>

                <p className="text-zinc-400 text-xs leading-relaxed mt-2">
                  Shipping charges and estimated delivery
                  dates will be calculated using your
                  delivery PIN code during checkout.
                </p>

              </div>

              {/* MULTI-ITEM SHIPPING RESTRICTION */}

              {totalQuantity > 1 && (

                <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 mb-5">

                  <p className="text-amber-400 text-sm font-semibold">
                    Multi-item Delivery
                  </p>

                  <p className="text-zinc-400 text-xs mt-2">
                    Automatic shipping is currently
                    available for one product per order.
                    Contact Prakash Traders for
                    multi-item delivery.
                  </p>

                </div>

              )}

              {unavailableItems && (

                <p className="text-red-400 text-sm mb-4">
                  Please correct unavailable products
                  before proceeding.
                </p>

              )}

              {/* CHECKOUT BUTTON */}

              <button
                type="button"
                onClick={handleCheckout}
                disabled={
                  totalQuantity !== 1 ||
                  unavailableItems ||
                  busyIds.length > 0
                }
                className="w-full bg-emerald-500 hover:bg-emerald-400 text-black font-bold py-4 rounded-xl disabled:opacity-50 disabled:cursor-not-allowed"
              >

                Proceed to Checkout →

              </button>

              <p className="text-center text-zinc-500 text-xs mt-4">
                🔒 Safe and Secure Payment
              </p>

            </div>

          </div>

        </div>

      </div>

    </div>

  );

};

export default Cart;
