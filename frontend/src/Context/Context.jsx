
import {
  createContext,
  useEffect,
  useState,
  useRef,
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
// READ AUTHENTICATION SESSION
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

  // Read-only validation.
  // Never delete authentication credentials here.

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
// IMAGE NORMALIZATION
// ==========================================

const toFullImageUrl = (img) => {

  if (!img || typeof img !== "string") {
    return "/image.jpeg";
  }

  if (img.startsWith("http")) {
    return img;
  }

  try {
    return new URL(
      img,
      `${API_BASE.replace(/\/+$/, "")}/`
    ).href;
  } catch {
    return "/image.jpeg";
  }
};

const normalizeProduct = (product) => ({
  ...product,

  image: toFullImageUrl(
    product?.image ||
    product?.image_1 ||
    product?.image_2 ||
    product?.image_3 ||
    product?.image_4 ||
    product?.image_5
  ),
});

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

  const sessionId =
    authSession?.sessionId || null;

  // ========================================
  // CART STATE
  // ========================================

  const [cartItems, setCartItems] =
    useState(() =>
      readStoredArray("cartItems")
    );

  // ========================================
  // WISHLIST STATE
  // ========================================

  const [wishlistState, setWishlistState] =
    useState({
      sessionId: null,
      items: [],
      loading: false,
      error: null,
    });

  const wishlistRequests = useRef(new Set());

  const wishlistItems =
    role === "user" &&
    sessionId &&
    wishlistState.sessionId === sessionId
      ? wishlistState.items
      : [];

  const wishlistLoading = Boolean(
    role === "user" &&
    sessionId &&
    (
      wishlistState.sessionId !== sessionId ||
      wishlistState.loading
    )
  );

  const wishlistError =
    wishlistState.sessionId === sessionId
      ? wishlistState.error
      : null;

  // ========================================
  // RESTORE AND SYNCHRONIZE SESSION
  // ========================================

  useEffect(() => {

    let syncTimer = null;

    const restoreSession = () => {

      const session = readAuthSession();

      // Never delete localStorage here.

      setAuthSession(session);

    };

    restoreSession();

    // CROSS-TAB SYNCHRONIZATION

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

      if (syncTimer !== null) {
        window.clearTimeout(syncTimer);
      }

      syncTimer = window.setTimeout(() => {

        restoreSession();

        syncTimer = null;

      }, 100);

    };

    // CURRENT-TAB SYNCHRONIZATION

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
  // LOAD WISHLIST FROM DATABASE
  // ========================================

  useEffect(() => {

    let active = true;

    const controller = new AbortController();

    // Remove obsolete browser-only wishlist data.

    localStorage.removeItem("wishlistItems");

    if (
      !sessionId ||
      role !== "user"
    ) {

      setWishlistState({
        sessionId: null,
        items: [],
        loading: false,
        error: null,
      });

      return () => {
        active = false;
        controller.abort();
      };

    }

    setWishlistState({
      sessionId,
      items: [],
      loading: true,
      error: null,
    });

    const loadWishlist = async () => {

      try {

        const response = await axiosInstance.get(
          "/api/auth/wishlist/",
          {
            signal: controller.signal,
          }
        );

        if (
          !active ||
          localStorage.getItem("auth_session_id") !==
            sessionId
        ) {
          return;
        }

        if (
          response.data?.success !== true ||
          !Array.isArray(response.data?.wishlist)
        ) {
          throw new Error(
            "Invalid wishlist response"
          );
        }

        setWishlistState({
          sessionId,
          items: response.data.wishlist.map(
            normalizeProduct
          ),
          loading: false,
          error: null,
        });

      } catch {

        if (
          !active ||
          controller.signal.aborted ||
          localStorage.getItem("auth_session_id") !==
            sessionId
        ) {
          return;
        }

        setWishlistState({
          sessionId,
          items: [],
          loading: false,
          error: "Unable to load wishlist",
        });

        toast.error(
          "Unable to load wishlist",
          { id: "wishlist-load-error" }
        );

      }

    };

    loadWishlist();

    return () => {

      active = false;

      controller.abort();

    };

  }, [sessionId, role]);

  // ========================================
  // CENTRALIZED LOGIN
  // ========================================

  const login = (
    accessToken,
    refreshToken,
    userRole
  ) => {

    // Validate before clearing existing credentials.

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

    // CLEAR OLD AUTHENTICATION

    clearAuthStorage();

    // Reset wishlist when establishing a new session.

    setWishlistState({
      sessionId: null,
      items: [],
      loading: false,
      error: null,
    });

    localStorage.removeItem("wishlistItems");

    // Prevent cart data from carrying over
    // between known accounts.

    if (
      previousSession &&
      (
        String(previousUserId) !==
          String(nextUserId) ||
        previousSession.role !== normalizedRole
      )
    ) {

      setCartItems([]);

      localStorage.removeItem("cartItems");

    }

    // SAVE NEW AUTHENTICATION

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

      // Save session ID last.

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

      setAuthSession(session);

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

    setWishlistState({
      sessionId: null,
      items: [],
      loading: false,
      error: null,
    });

    window.dispatchEvent(
      new Event("auth:changed")
    );

  };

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

    const productId = Number(product?.id);

    if (
      !Number.isSafeInteger(productId) ||
      productId <= 0
    ) {

      toast.error("Invalid product");

      return false;

    }

    if (
      wishlistLoading ||
      wishlistState.sessionId !== session.sessionId
    ) {

      toast(
        "Wishlist is loading. Please wait."
      );

      return false;

    }

    const currentSessionId = session.sessionId;

    const requestKey =
      `${currentSessionId}:${productId}`;

    // Prevent simultaneous operations
    // on the same wishlist product.

    if (wishlistRequests.current.has(requestKey)) {
      return false;
    }

    wishlistRequests.current.add(requestKey);

    try {

      const response = await axiosInstance.post(
        "/api/auth/wishlist/",
        {
          product_id: productId,
        }
      );

      if (
        localStorage.getItem("auth_session_id") !==
          currentSessionId
      ) {
        return false;
      }

      if (
        response.data?.success !== true ||
        !response.data?.product
      ) {
        throw new Error(
          "Invalid wishlist response"
        );
      }

      const normalized = normalizeProduct(
        response.data.product
      );

      setWishlistState((previous) => {

        if (
          previous.sessionId !== currentSessionId
        ) {
          return previous;
        }

        return {
          ...previous,

          items: [
            normalized,
            ...previous.items.filter(
              (item) =>
                String(item.id) !==
                String(normalized.id)
            ),
          ],
        };

      });

      if (response.data.created === true) {

        toast.success(
          "Added to Wishlist ❤️",
          {
            id: `wish-${productId}`,
          }
        );

        return true;

      }

      toast(
        "Item already in Wishlist!",
        {
          id: `wish-exist-${productId}`,
        }
      );

      return false;

    } catch {

      if (
        localStorage.getItem("auth_session_id") ===
          currentSessionId
      ) {

        toast.error(
          "Unable to save item to wishlist"
        );

      }

      return false;

    } finally {

      wishlistRequests.current.delete(
        requestKey
      );

    }

  };

  // ========================================
  // REMOVE FROM WISHLIST
  // ========================================

  const removeFromWishlist = async (id) => {

    const session = readAuthSession();

    if (
      !session ||
      session.role !== "user"
    ) {

      toast.error(
        "Please login as a customer"
      );

      return false;

    }

    const productId = Number(id);

    if (
      !Number.isSafeInteger(productId) ||
      productId <= 0
    ) {
      return false;
    }

    if (
      wishlistLoading ||
      wishlistState.sessionId !== session.sessionId
    ) {
      return false;
    }

    const currentSessionId = session.sessionId;

    const requestKey =
      `${currentSessionId}:${productId}`;

    if (wishlistRequests.current.has(requestKey)) {
      return false;
    }

    wishlistRequests.current.add(requestKey);

    try {

      const response = await axiosInstance.delete(
        `/api/auth/wishlist/${productId}/`
      );

      if (
        localStorage.getItem("auth_session_id") !==
          currentSessionId
      ) {
        return false;
      }

      if (response.data?.success !== true) {
        throw new Error(
          "Unable to remove wishlist item"
        );
      }

      setWishlistState((previous) => {

        if (
          previous.sessionId !== currentSessionId
        ) {
          return previous;
        }

        return {
          ...previous,

          items: previous.items.filter(
            (item) =>
              String(item.id) !== String(productId)
          ),
        };

      });

      toast.success(
        "Removed from Wishlist",
        {
          id: `wish-remove-${productId}`,
        }
      );

      return true;

    } catch {

      if (
        localStorage.getItem("auth_session_id") ===
          currentSessionId
      ) {

        toast.error(
          "Unable to remove item from wishlist"
        );

      }

      return false;

    } finally {

      wishlistRequests.current.delete(
        requestKey
      );

    }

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
        wishlistLoading,
        wishlistError,
        addToWishlist,
        removeFromWishlist,
      }}
    >

      {children}

    </ShopContext.Provider>

  );

};

export default ShopContextProvider;
