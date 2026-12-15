
import {
  createContext,
  useEffect,
  useState,
} from "react";

import axiosInstance from "../axiosInstance";
import { API_BASE } from "../Config";
import toast from "react-hot-toast";

export const ShopContext = createContext();

// ==========================================
// AUTHENTICATION STORAGE
// ==========================================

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

// ==========================================
// SAFE STORAGE READER
// ==========================================

const readStoredArray = (key) => {
  try {
    const saved = localStorage.getItem(key);
    const parsed = saved ? JSON.parse(saved) : [];

    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

// ==========================================
// SESSION ID
// ==========================================

const createSessionId = () => {
  return crypto.randomUUID();
};

// ==========================================
// DECODE JWT PAYLOAD
// ==========================================

const decodeToken = (token) => {
  try {
    if (typeof token !== "string") {
      return null;
    }

    const parts = token.split(".");

    if (parts.length !== 3) {
      return null;
    }

    const base64 = parts[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const padded = base64.padEnd(
      Math.ceil(base64.length / 4) * 4,
      "="
    );

    return JSON.parse(atob(padded));
  } catch {
    return null;
  }
};

// ==========================================
// VALIDATE TOKEN IDENTITY
// ==========================================

const validateTokenPair = (
  accessToken,
  refreshToken
) => {
  const access = decodeToken(accessToken);
  const refresh = decodeToken(refreshToken);

  if (!access || !refresh) {
    return false;
  }

  const accessUser =
    access.user_id ?? access.sub;

  const refreshUser =
    refresh.user_id ?? refresh.sub;

  return (
    accessUser != null &&
    refreshUser != null &&
    String(accessUser) === String(refreshUser) &&
    access.token_type === "access" &&
    refresh.token_type === "refresh"
  );
};

// ==========================================
// READ CURRENT AUTHENTICATION SESSION
// ==========================================

const readAuthSession = () => {
  const accessToken =
    localStorage.getItem("access_token");

  const refreshToken =
    localStorage.getItem("refresh_token");

  const adminToken =
    localStorage.getItem("adminToken");

  const role =
    localStorage.getItem("role");

  const sessionId =
    localStorage.getItem("auth_session_id");

  // IMPORTANT:
  // This function only reads storage.
  // It must never remove authentication keys.

  if (
    !accessToken ||
    !refreshToken ||
    !sessionId ||
    !["user", "admin"].includes(role)
  ) {
    return null;
  }

  if (
    !validateTokenPair(
      accessToken,
      refreshToken
    )
  ) {
    return null;
  }

  if (
    role === "admin" &&
    adminToken !== accessToken
  ) {
    return null;
  }

  if (
    role === "user" &&
    adminToken
  ) {
    return null;
  }

  return {
    accessToken,
    refreshToken,
    role,
    sessionId,
  };
};

// ==========================================
// CONTEXT PROVIDER
// ==========================================

const ShopContextProvider = ({ children }) => {

  // ========================================
  // AUTHENTICATION STATE
  // ========================================

  const [authSession, setAuthSession] =
    useState(() => readAuthSession());

  const isAuth = Boolean(authSession);

  const token =
    authSession?.accessToken || null;

  const role =
    authSession?.role || null;

  // ========================================
  // CART AND WISHLIST
  // ========================================

  const [cartItems, setCartItems] =
    useState(() => readStoredArray("cartItems"));

  const [wishlistItems, setWishlistItems] =
    useState(() =>
      readStoredArray("wishlistItems")
    );

  // ========================================
  // RESTORE AND SYNCHRONIZE SESSION
  // ========================================

  useEffect(() => {
    let syncTimer = null;

    const restoreSession = () => {
      const session = readAuthSession();

      // Update React state only.
      // Never delete localStorage here.

      setAuthSession(session);
    };

    restoreSession();

    // ======================================
    // CROSS-TAB SYNCHRONIZATION
    // ======================================

    const handleStorageChange = (event) => {
      if (
        event.storageArea !== localStorage
      ) {
        return;
      }

      if (
        event.key !== null &&
        !AUTH_KEYS.includes(event.key)
      ) {
        return;
      }

      // Wait briefly for related authentication
      // storage updates to finish.

      if (syncTimer !== null) {
        window.clearTimeout(syncTimer);
      }

      syncTimer = window.setTimeout(() => {
        restoreSession();
        syncTimer = null;
      }, 100);
    };

    // ======================================
    // CURRENT-TAB SYNCHRONIZATION
    // ======================================

    const handleAuthChange = () => {
      if (syncTimer !== null) {
        window.clearTimeout(syncTimer);
        syncTimer = null;
      }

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
      if (syncTimer !== null) {
        window.clearTimeout(syncTimer);
      }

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

  // ========================================
  // SAVE CART
  // ========================================

  useEffect(() => {
    localStorage.setItem(
      "cartItems",
      JSON.stringify(cartItems)
    );
  }, [cartItems]);

  // ========================================
  // SAVE WISHLIST
  // ========================================

  useEffect(() => {
    localStorage.setItem(
      "wishlistItems",
      JSON.stringify(wishlistItems)
    );
  }, [wishlistItems]);

  // ========================================
  // CENTRALIZED LOGIN
  // ========================================

  const login = (
    accessToken,
    refreshToken,
    userRole
  ) => {

    // Validate credentials BEFORE clearing
    // the existing authentication session.

    if (
      typeof accessToken !== "string" ||
      !accessToken.trim() ||
      typeof refreshToken !== "string" ||
      !refreshToken.trim() ||
      typeof userRole !== "string"
    ) {
      toast.error(
        "Invalid login session. Please login again."
      );

      return false;
    }

    const normalizedRole =
      userRole.trim().toLowerCase();

    if (
      !["user", "admin"].includes(normalizedRole)
    ) {
      toast.error("Invalid account role.");
      return false;
    }

    // Verify that both JWT tokens belong
    // to the same account.

    if (
      !validateTokenPair(
        accessToken,
        refreshToken
      )
    ) {
      toast.error(
        "Authentication token mismatch. Please login again."
      );

      return false;
    }

    const newSessionId = createSessionId();

    const previousSession = readAuthSession();

    const previousUser = decodeToken(
      previousSession?.accessToken
    );

    const nextUser = decodeToken(accessToken);

    const previousUserId =
      previousUser?.user_id ?? previousUser?.sub;

    const nextUserId =
      nextUser?.user_id ?? nextUser?.sub;

    // ======================================
    // CLEAR OLD AUTHENTICATION
    // ======================================

    clearAuthStorage();

    // Prevent cart and wishlist data from
    // carrying over between known accounts.

    if (
      previousSession &&
      (
        String(previousUserId) !==
          String(nextUserId) ||
        previousSession.role !== normalizedRole
      )
    ) {
      setCartItems([]);
      setWishlistItems([]);

      localStorage.removeItem("cartItems");
      localStorage.removeItem("wishlistItems");
    }

    // ======================================
    // SAVE NEW AUTHENTICATION
    // ======================================

    try {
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

      if (normalizedRole === "admin") {
        localStorage.setItem(
          "adminToken",
          accessToken
        );
      } else {
        localStorage.removeItem("adminToken");
      }

      // Save session ID after other credentials.

      localStorage.setItem(
        "auth_session_id",
        newSessionId
      );

      const session = readAuthSession();

      if (
        !session ||
        session.sessionId !== newSessionId
      ) {
        setAuthSession(null);

        window.dispatchEvent(
          new Event("auth:changed")
        );

        toast.error(
          "Unable to establish login session."
        );

        return false;
      }

      // Update React Context.

      setAuthSession(session);

      // Notify Axios and other listeners.

      window.dispatchEvent(
        new Event("auth:changed")
      );

      return true;

    } catch {
      if (
        localStorage.getItem("auth_session_id") ===
        newSessionId
      ) {
        clearAuthStorage();
      }

      setAuthSession(null);

      window.dispatchEvent(
        new Event("auth:changed")
      );

      toast.error(
        "Unable to save authentication session."
      );

      return false;
    }
  };

  // ========================================
  // LOGOUT
  // ========================================

  const logout = () => {
    clearAuthStorage();

    localStorage.removeItem("cartItems");
    localStorage.removeItem("wishlistItems");

    setAuthSession(null);

    setCartItems([]);
    setWishlistItems([]);

    window.dispatchEvent(
      new Event("auth:changed")
    );
  };

  // ========================================
  // IMAGE NORMALIZER
  // ========================================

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

  // ========================================
  // ADD TO CART
  // ========================================

  const addToCart = (product) => {
    const normalized =
      normalizeProduct(product);

    const exists = cartItems.some(
      (item) => item.id === normalized.id
    );

    if (exists) {
      return false;
    }

    setCartItems((previous) => {
      if (
        previous.some(
          (item) => item.id === normalized.id
        )
      ) {
        return previous;
      }

      return [
        ...previous,
        {
          ...normalized,
          qty: 1,
        },
      ];
    });

    return true;
  };

  // ========================================
  // REMOVE FROM CART
  // ========================================

  const removeFromCart = (id) => {
    setCartItems((previous) =>
      previous.filter(
        (item) => item.id !== id
      )
    );
  };

  // ========================================
  // ADD TO WISHLIST
  // ========================================

  const addToWishlist = async (product) => {
    const session = readAuthSession();

    if (
      !session ||
      session.role !== "user"
    ) {
      toast.error(
        "Please login as a customer to add items to wishlist"
      );

      return false;
    }

    const normalized =
      normalizeProduct(product);

    const exists = wishlistItems.some(
      (item) => item.id === normalized.id
    );

    if (exists) {
      toast("Already in wishlist");
      return false;
    }

    const sessionId = session.sessionId;

    setWishlistItems((previous) => {
      if (
        previous.some(
          (item) => item.id === normalized.id
        )
      ) {
        return previous;
      }

      return [
        ...previous,
        normalized,
      ];
    });

    try {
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

    } catch {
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

  // ========================================
  // REMOVE FROM WISHLIST
  // ========================================

  const removeFromWishlist = (id) => {
    setWishlistItems((previous) =>
      previous.filter(
        (item) => item.id !== id
      )
    );
  };

  // ========================================
  // CONTEXT PROVIDER
  // ========================================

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
