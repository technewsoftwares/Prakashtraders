
import {
  useContext,
  useState,
  useRef,
} from "react";

import { readSession, isCurrentSession } from "../auth/sessionStorage";
import { ShopContext } from "../Context/Context";

import { Link } from "react-router-dom";

import {
  FaShoppingCart,
  FaHeartBroken,
} from "react-icons/fa";

import { IoClose } from "react-icons/io5";

import toast from "react-hot-toast";


const Wishlist = () => {

  const {
    isAuth,
    role,
    addToCart,
    cartItems,
    wishlistItems,
    wishlistLoading,
    wishlistError,
    removeFromWishlist,
  } = useContext(ShopContext);

  const [busyIds, setBusyIds] = useState([]);

  const activeRequests = useRef(new Set());

  // ========================================
  // START PRODUCT OPERATION
  // ========================================

  const startOperation = (id) => {

    if (activeRequests.current.has(id)) {
      return false;
    }

    activeRequests.current.add(id);

    setBusyIds((previous) => [
      ...previous,
      id,
    ]);

    return true;

  };

  // ========================================
  // FINISH PRODUCT OPERATION
  // ========================================

  const finishOperation = (id) => {

    activeRequests.current.delete(id);

    setBusyIds((previous) =>
      previous.filter(
        (itemId) => itemId !== id
      )
    );

  };

  // ========================================
  // REMOVE PRODUCT
  // ========================================

  const handleRemove = async (id) => {

    if (!startOperation(id)) return;

    try {

      await removeFromWishlist(id);

    } finally {

      finishOperation(id);

    }

  };

  // ========================================
  // MOVE PRODUCT TO CART
  // ========================================

 
const handleMoveToCart = async (item) => {

  if (!startOperation(item.id)) {
    return;
  }

  const sessionId =
    readSession("customer")?.sessionId;

  try {

    if (
      item.is_active === false ||
      Number(item.stock || 0) <= 0
    ) {

      toast.error(
        "This product is currently out of stock"
      );

      return;

    }

    // Save product in the database cart.

    const added = await addToCart(item);

    if (!added) {
      return;
    }

    // Do not remove another account's wishlist item.

    if (
      !sessionId ||
      readSession("customer")?.sessionId !==
        sessionId
    ) {
      return;
    }

    // Remove from wishlist only after cart save succeeds.

    const removed =
      await removeFromWishlist(item.id);

    if (!removed && isCurrentSession("customer", sessionId)) {

      toast(
        "Product is in your cart but could not be removed from wishlist"
      );

    }

  } finally {

    finishOperation(item.id);

  }

};

  // ========================================
  // CUSTOMER LOGIN REQUIRED
  // ========================================

  if (!isAuth || role !== "user") {

    return (

      <div className="min-h-screen bg-[#0a0a0a] flex flex-col items-center justify-center text-white px-4">

        <FaHeartBroken className="w-16 h-16 text-gray-600 mb-5" />

        <h2 className="text-2xl font-bold mb-3 text-center">
          Login to View Your Wishlist
        </h2>

        <p className="text-gray-400 mb-6 text-center">
          Sign in to access your saved products.
        </p>

        <Link
          to="/login"
          className="bg-emerald-500 hover:bg-emerald-400 text-black px-6 py-3 rounded-lg font-semibold"
        >
          Customer Login
        </Link>

      </div>

    );

  }

  // ========================================
  // LOADING STATE
  // ========================================

  if (wishlistLoading) {

    return (

      <div className="min-h-screen bg-[#0a0a0a] flex flex-col items-center justify-center text-white">

        <div className="w-10 h-10 border-4 border-white/20 border-t-emerald-500 rounded-full animate-spin mb-4" />

        <p className="text-gray-400">
          Loading your wishlist...
        </p>

      </div>

    );

  }

  // ========================================
  // API ERROR STATE
  // ========================================

  if (wishlistError) {

    return (

      <div className="min-h-screen bg-[#0a0a0a] flex flex-col items-center justify-center text-white px-4">

        <h2 className="text-2xl font-bold mb-3">
          Unable to Load Wishlist
        </h2>

        <p className="text-gray-400 mb-6 text-center">
          Please check your connection and try again.
        </p>

        <button
          type="button"
          onClick={() => window.location.reload()}
          className="bg-emerald-500 text-black px-6 py-3 rounded-lg font-semibold"
        >
          Try Again
        </button>

      </div>

    );

  }

  // ========================================
  // EMPTY WISHLIST
  // ========================================

  if (!wishlistItems || wishlistItems.length === 0) {

    return (

      <div className="min-h-screen bg-[#0a0a0a] flex flex-col items-center justify-center text-white px-4">

        <FaHeartBroken className="w-20 h-20 text-gray-600 mb-4" />

        <h2 className="text-3xl font-bold mb-4 text-center">
          Your Wishlist is Empty 💔
        </h2>

        <Link
          to="/"
          className="text-emerald-400 underline text-lg"
        >
          Explore Products
        </Link>

      </div>

    );

  }

  // ========================================
  // WISHLIST PRODUCTS
  // ========================================

  return (

    <div className="min-h-screen bg-[#0a0a0a] py-10 px-4">

      <div className="container mx-auto">

        {/* PAGE HEADER */}

        <div className="flex items-center justify-between mb-6">

          <h2 className="text-2xl font-bold text-white">
            My Wishlist
          </h2>

          <span className="text-gray-400 text-sm">
            {wishlistItems.length} Items
          </span>

        </div>

        {/* PRODUCT GRID */}

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">

          {wishlistItems.map((item) => {

            const busy = busyIds.includes(item.id);

            const outOfStock =
              Number(item.stock) <= 0;

            return (

              <div
                key={item.id}
                className="relative bg-[#121212] border border-white/10 p-4 rounded-xl"
              >

                {/* REMOVE BUTTON */}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleRemove(item.id)}
                  aria-label="Remove from wishlist"
                  className="absolute top-2 right-2 z-10 text-gray-500 hover:text-red-500 disabled:opacity-50"
                >

                  <IoClose size={20} />

                </button>

                {/* PRODUCT DETAILS */}

                <Link to={`/product/${item.id}`}>

                  <div className="h-40 flex items-center justify-center mb-4 bg-black rounded-lg p-2">

                    <img
                      src={item.image || "/image.jpeg"}
                      alt={item.name}
                      loading="lazy"
                      className="max-h-full max-w-full object-contain"
                      onError={(event) => {

                        event.currentTarget.onerror = null;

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

                  </div>

                  <h3 className="text-white text-sm font-medium line-clamp-2">

                    {item.name}

                  </h3>

                  <p className="text-emerald-400 font-bold mt-2">

                    ₹{Number(item.price).toLocaleString(
                      "en-IN"
                    )}

                  </p>

                  {outOfStock && (

                    <p className="text-red-400 text-xs mt-2">
                      Out of stock
                    </p>

                  )}

                </Link>

                {/* MOVE TO CART BUTTON */}

                <button
                  type="button"
                  disabled={busy || outOfStock}
                  onClick={() => handleMoveToCart(item)}
                  className="mt-4 w-full flex items-center justify-center gap-2 bg-white/10 hover:bg-emerald-500 hover:text-black text-white py-2 rounded-md text-sm transition-all font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
                >

                  <FaShoppingCart />

                  {
                    busy
                      ? "Please wait..."
                      : outOfStock
                        ? "Out of Stock"
                        : "Move to Cart"
                  }

                </button>

              </div>

            );

          })}

        </div>

      </div>

    </div>

  );

};

export default Wishlist;
