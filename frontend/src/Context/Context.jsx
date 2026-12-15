
import { createContext, useEffect, useState } from "react";
import axiosInstance from "../axiosInstance";
import { API_BASE } from "../Config";
import toast from "react-hot-toast";

export const ShopContext = createContext();

// ================= AUTH STORAGE =================

const AUTH_KEYS = [
  "access_token",
  "refresh_token",
  "adminToken",
  "role",
  "auth_session_id",
];

const clearAuthStorage = () => {
  AUTH_KEYS.forEach((key) => {
    localStorage.removeItem(key);
  });
};

// ================= SAFE STORAGE READER =================

const readStoredArray = (key) => {
  try {
    const saved = localStorage.getItem(key);
    const parsed = saved ? JSON.parse(saved) : [];

    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

// ================= SESSION ID =================

const createSessionId = () => {
  return crypto.randomUUID();
};

// ================= CONTEXT PROVIDER =================

const ShopContextProvider = ({ children }) => {

  // ================= AUTH STATE =================

  const [isAuth, setIsAuth] = useState(false);
  const [token, setToken] = useState(null);
  const [role, setRole] = useState(null);

  // ================= CART & WISHLIST =================

  const [cartItems, setCartItems] = useState(() =>
    readStoredArray("cartItems")
  );

  const [wishlistItems, setWishlistItems] = useState(() =>
    readStoredArray("wishlistItems")
  );

  // ================= RESET AUTH STATE =================

  const resetAuthState = () => {
    setIsAuth(false);
    setToken(null);
    setRole(null);
  };

  // ================= RESTORE LOGIN =================

  useEffect(() => {

    const restoreSession = () => {

      const accessToken =
        localStorage.getItem("access_token");

      const adminToken =
        localStorage.getItem("adminToken");

      const refreshToken =
        localStorage.getItem("refresh_token");

      const savedRole =
        localStorage.getItem("role");

      const sessionId =
        localStorage.getItem("auth_session_id");

      // Reject old or incomplete sessions

      if (
        !accessToken ||
        !refreshToken ||
        !savedRole ||
        !sessionId
      ) {
        clearAuthStorage();
        resetAuthState();
        return;
      }

      // Prevent mismatched admin sessions

      if (
        savedRole === "admin" &&
        adminToken !== accessToken
      ) {
        clearAuthStorage();
        resetAuthState();
        return;
      }

      // Customer sessions must not have admin tokens

      if (savedRole !== "admin" && adminToken) {
        clearAuthStorage();
        resetAuthState();
        return;
      }

      setIsAuth(true);
      setToken(accessToken);
      setRole(savedRole);

    };

    restoreSession();

    // Synchronize login/logout between browser tabs

    const handleStorageChange = (event) => {

      if (
        event.key === null ||
        AUTH_KEYS.includes(event.key)
      ) {
        restoreSession();
      }

    };

    // Synchronize token updates in the current tab

    const handleAuthChange = () => {
      restoreSession();
    };

    window.addEventListener(
      "storage",
      handleStorageChange
    );

    window.addEventListener(
      "auth:changed",
      handleAuthChange
    );

    return () => {

      window.removeEventListener(
        "storage",
        handleStorageChange
      );

      window.removeEventListener(
        "auth:changed",
        handleAuthChange
      );

    };

  }, []);

  // ================= SAVE WISHLIST =================

  useEffect(() => {

    localStorage.setItem(
      "wishlistItems",
      JSON.stringify(wishlistItems)
    );

  }, [wishlistItems]);

  // ================= SAVE CART =================

  useEffect(() => {

    localStorage.setItem(
      "cartItems",
      JSON.stringify(cartItems)
    );

  }, [cartItems]);

  // ================= LOGIN =================

  const login = (
    accessToken,
    refreshToken,
    userRole
  ) => {

    // Remove all previous authentication credentials

    clearAuthStorage();

    resetAuthState();

    // Validate new login credentials

    if (
      typeof accessToken !== "string" ||
      !accessToken.trim() ||
      typeof refreshToken !== "string" ||
      !refreshToken.trim() ||
      typeof userRole !== "string" ||
      !userRole.trim()
    ) {

      toast.error(
        "Invalid login session. Please login again."
      );

      return false;

    }

    const normalizedRole =
      userRole.trim().toLowerCase();

    // Use a single access token for API requests

    localStorage.setItem(
      "access_token",
      accessToken
    );

    localStorage.setItem(
      "refresh_token",
      refreshToken
    );

    localStorage.setItem(
      "role",
      normalizedRole
    );

    // Maintain compatibility with existing admin routes

    if (normalizedRole === "admin") {

      localStorage.setItem(
        "adminToken",
        accessToken
      );

    }

    // Identify this specific login session

    localStorage.setItem(
      "auth_session_id",
      createSessionId()
    );

    // Update React authentication state

    setIsAuth(true);
    setToken(accessToken);
    setRole(normalizedRole);

    window.dispatchEvent(
      new Event("auth:changed")
    );

    return true;

  };

  // ================= LOGOUT =================

  const logout = () => {

    clearAuthStorage();

    localStorage.removeItem("cartItems");
    localStorage.removeItem("wishlistItems");

    resetAuthState();

    setCartItems([]);
    setWishlistItems([]);

    window.dispatchEvent(
      new Event("auth:changed")
    );

  };

  // ================= IMAGE NORMALIZER =================

  const toFullImageUrl = (img) => {

    if (!img || typeof img !== "string") {
      return "/image.jpeg";
    }

    if (img.startsWith("http")) {
      return img;
    }

    return `${API_BASE}${img}`;

  };

  const normalizeProduct = (product) => ({

    ...product,

    image: toFullImageUrl(
      product?.image || product?.image_1
    ),

  });

  // ================= CART FUNCTIONS =================

  const addToCart = (product) => {

    const normalized =
      normalizeProduct(product);

    const exist = cartItems.find(
      (item) => item.id === normalized.id
    );

    if (exist) {
      return false;
    }

    setCartItems((previous) => [

      ...previous,

      {
        ...normalized,
        qty: 1,
      },

    ]);

    return true;

  };

  const removeFromCart = (id) => {

    setCartItems((previous) =>
      previous.filter((item) => item.id !== id)
    );

  };

  // ================= WISHLIST FUNCTIONS =================

  const addToWishlist = async (product) => {

    const accessToken =
      localStorage.getItem("access_token");

    const currentRole =
      localStorage.getItem("role");

    if (!accessToken || currentRole === "admin") {

      toast.error(
        "Please login as a customer to add items to wishlist"
      );

      return false;

    }

    const normalized =
      normalizeProduct(product);

    const exist = wishlistItems.find(
      (item) => item.id === normalized.id
    );

    if (exist) {

      toast("Already in wishlist");

      return false;

    }

    const sessionId =
      localStorage.getItem("auth_session_id");

    // Update wishlist immediately

    setWishlistItems((previous) => [
      ...previous,
      normalized,
    ]);

    try {

      // Axios interceptor supplies the current access token

      await axiosInstance.post(
        "/api/auth/wishlist/",
        {
          product_id: product.id,
        }
      );

      return (
        localStorage.getItem("auth_session_id") ===
        sessionId
      );

    } catch (error) {

      console.error(
        "Wishlist Error:",
        error
      );

      // Do not modify another user's session

      if (
        localStorage.getItem("auth_session_id") ===
        sessionId
      ) {

        setWishlistItems((previous) =>
          previous.filter(
            (item) => item.id !== normalized.id
          )
        );

        toast.error(
          "Unable to save item to wishlist"
        );

      }

      return false;

    }

  };

  const removeFromWishlist = (id) => {

    setWishlistItems((previous) =>
      previous.filter((item) => item.id !== id)
    );

  };

  // ================= CONTEXT PROVIDER =================

  return (

    <ShopContext.Provider
      value={{
        isAuth,
        token,
        role,
        login,
        logout,
        cartItems,
        addToCart,
        removeFromCart,
        wishlistItems,
        addToWishlist,
        removeFromWishlist,
      }}
    >

      {children}

    </ShopContext.Provider>

  );

};

export default ShopContextProvider;
