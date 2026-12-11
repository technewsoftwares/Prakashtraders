
import React, { useContext } from "react";
import { Link, useNavigate } from "react-router-dom";
import { IoTrashOutline } from "react-icons/io5";
import { ShopContext } from "../Context/ShopContext";

const Cart = () => {
  const { cartItems, removeFromCart } =
    useContext(ShopContext);

  const navigate = useNavigate();

  const total = cartItems.reduce(
    (sum, item) =>
      sum +
      Number(item.price || 0) *
        Number(item.qty || 1),
    0
  );

  const totalQuantity = cartItems.reduce(
    (sum, item) => sum + Number(item.qty || 1),
    0
  );

  const formatPrice = (amount) =>
    Number(amount || 0).toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });

  const handleCheckout = () => {
    if (!cartItems.length) return;

    if (totalQuantity !== 1) {
      alert(
        "Automatic shipping is currently available for one product per order. Please contact Prakash Traders for multi-item delivery."
      );
      return;
    }

    navigate("/payment", {
      state: {
        items: cartItems,
        total: total,
        source: "cart",
      },
    });
  };

  // EMPTY CART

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
          className="bg-emerald-500 hover:bg-emerald-400 text-black font-bold px-8 py-3 rounded-xl transition"
        >
          Continue Shopping
        </Link>

      </div>
    );
  }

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

            {cartItems.map((item) => (

              <div
                key={item.id}
                className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 sm:p-6 flex flex-col sm:flex-row items-center gap-5"
              >

                {/* PRODUCT IMAGE */}

                <Link
                  to={`/product/${item.id}`}
                  className="w-full sm:w-32 h-36 sm:h-32 bg-white rounded-xl overflow-hidden flex items-center justify-center shrink-0"
                >

                  {item.image || item.image_1 ? (
                    <img
                      src={item.image || item.image_1}
                      alt={item.name}
                      className="w-full h-full object-contain p-2"
                      loading="lazy"
                    />
                  ) : (
                    <span className="text-zinc-500 text-sm">
                      No Image
                    </span>
                  )}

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

                  <p className="text-zinc-400 text-sm mt-2">
                    Quantity: {item.qty || 1}
                  </p>

                  <p className="text-white font-semibold mt-2">
                    Item Total: ₹
                    {formatPrice(
                      Number(item.price || 0) *
                        Number(item.qty || 1)
                    )}
                  </p>

                </div>

                {/* REMOVE PRODUCT */}

                <button
                  type="button"
                  onClick={() =>
                    removeFromCart(item.id)
                  }
                  title="Remove product"
                  aria-label={`Remove ${item.name}`}
                  className="bg-red-500/10 hover:bg-red-500/20 text-red-400 p-3 rounded-xl transition"
                >
                  <IoTrashOutline size={22} />
                </button>

              </div>

            ))}

            {/* CONTINUE SHOPPING */}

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

              {/* PRODUCT SUBTOTAL */}

              <div className="flex justify-between items-center mb-4">

                <span className="text-zinc-400">
                  Subtotal
                </span>

                <span className="font-semibold">
                  ₹{formatPrice(total)}
                </span>

              </div>

              {/* TOTAL QUANTITY */}

              <div className="flex justify-between items-center mb-4">

                <span className="text-zinc-400">
                  Total Items
                </span>

                <span className="font-semibold">
                  {totalQuantity}
                </span>

              </div>

              {/* SHIPROCKET SHIPPING CHARGE */}

              <div className="flex justify-between items-center gap-3 mb-5">

                <span className="text-zinc-400">
                  Shipping
                </span>

                <span className="text-zinc-400 text-sm text-right">
                  Calculated at checkout
                </span>

              </div>

              <div className="border-t border-zinc-700 my-5" />

              {/* ESTIMATED TOTAL */}

              <div className="flex justify-between items-center mb-2 gap-3">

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

                <p className="text-emerald-400 text-sm font-semibold">
                  🚚 Delivery Information
                </p>

                <p className="text-zinc-400 text-xs leading-relaxed mt-2">
                  Actual shipping charges and estimated
                  delivery dates will be calculated
                  based on your delivery PIN code
                  during checkout.
                </p>

              </div>

              {/* MULTI-ITEM SHIPPING NOTICE */}

              {totalQuantity > 1 && (

                <div className="bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 mb-5">

                  <p className="text-amber-400 text-sm font-semibold">
                    Multi-item Delivery
                  </p>

                  <p className="text-zinc-400 text-xs leading-relaxed mt-2">
                    Automatic shipping quotations are
                    currently available for one product
                    per order. Contact Prakash Traders
                    for multi-item delivery.
                  </p>

                </div>

              )}

              {/* CHECKOUT BUTTON */}

              <button
                type="button"
                onClick={handleCheckout}
                disabled={totalQuantity !== 1}
                className="w-full bg-emerald-500 hover:bg-emerald-400 text-black font-bold py-4 rounded-xl transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Proceed to Checkout →
              </button>

              {/* SECURE PAYMENT */}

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
