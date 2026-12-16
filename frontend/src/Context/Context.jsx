
import {
  createContext,
  useEffect,
  useState,
  useRef,
} from "react";

import toast from "react-hot-toast";

import { API_BASE } from "../Config";

import usePersistentCart from "./usePersistentCart";

import {
  AUTH_EVENT,
  readSession,
  saveSession,
  clearSession,
  isCurrentSession,
  isAuthStorageKey,
  validateTokenPair,
  decodeToken,
} from "../auth/sessionStorage";

import {
  customerAxios,
  publicAxios,
} from "../auth/apiClients";

export const ShopContext = createContext();

// ==========================================
// EMPTY WISHLIST STATE
// ==========================================

const emptyWishlist = () => ({
  sessionId: null,
  items: [],
  loading: false,
  error: null,
});

// ==========================================
// PRODUCT IMAGE NORMALIZATION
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
// VERIFY ACCOUNT WITH BACKEND
// ==========================================

const verifyAccount = async (
  type,
  accessToken,
  refreshToken
) => {
  if (
    !validateTokenPair(
      accessToken,
      refreshToken
    )
  ) {
    throw new Error(
      "Invalid authentication token pair"
    );
  }

  // Use a dedicated request for login verification.
  // Do not use an existing customer or admin session.

  const response = await fetch(
    `${API_BASE.replace(/\/+$/, "")}/api/auth/session/`,
    {
      method: "GET",

      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },

      cache: "no-store",

      credentials: "omit",

      redirect: "error",
    }
  );

  if (!response.ok) {
    throw new Error(
      "Unable to verify account"
    );
  }

  const data = await response.json();

  const payload = decodeToken(accessToken);

  const tokenUserId =
    payload?.user_id ?? payload?.sub;

  if (
    data.authenticated !== true ||
    tokenUserId == null ||
    data.user_id == null ||
    String(data.user_id) !== String(tokenUserId)
  ) {
    throw new Error(
      "Account identity verification failed"
    );
  }

  if (type === "customer") {
    if (
      data.role !== "user" ||
      data.is_staff !== false ||
      data.is_superuser !== false
    ) {
      throw new Error(
        "This account is not a customer account"
      );
    }
  } else if (type === "admin") {
    if (
      data.role !== "admin" ||
      (
        data.is_staff !== true &&
        data.is_superuser !== true
      )
    ) {
      throw new Error(
        "Administrator access denied"
      );
    }
  } else {
    throw new Error(
      "Invalid authentication type"
    );
  }

  return data;
};

// ==========================================
// CONTEXT PROVIDER
// ==========================================

const ShopContextProvider = ({ children }) => {

  // ========================================
  // INDEPENDENT CUSTOMER SESSION
  // ========================================

  const [
    customerSession,
    setCustomerSession,
  ] = useState(
    () => readSession("customer")
  );

  // ========================================
  // INDEPENDENT ADMIN SESSION
  // ========================================

  const [
    adminSession,
    setAdminSession,
  ] = useState(
    () => readSession("admin")
  );

  const customerLoginAttempt = useRef(0);

  const adminLoginAttempt = useRef(0);

  // ========================================
  // CUSTOMER AUTHENTICATION VALUES
  // ========================================

  const isCustomerAuth =
    Boolean(customerSession);

  const customerToken =
    customerSession?.accessToken || null;

  const customerSessionId =
    customerSession?.sessionId || null;

  // ========================================
  // ADMIN AUTHENTICATION VALUES
  // ========================================

  const isAdminAuth =
    Boolean(adminSession);

  const adminToken =
    adminSession?.accessToken || null;

  const adminSessionId =
    adminSession?.sessionId || null;

  // ========================================
  // CUSTOMER-ONLY COMPATIBILITY VALUES
  // ========================================

  // These values are for customer pages only.
  // Never fall back to administrator credentials.

  const isAuth = isCustomerAuth;

  const token = customerToken;

  const role =
    isCustomerAuth ? "user" : null;

  const sessionId = customerSessionId;

  // ========================================
  // DATABASE-BACKED CUSTOMER CART
  // ========================================

  const {
    cartItems,
    cartLoading,
    cartError,
    addToCart,
    removeFromCart,
    updateCartQuantity,
    resetCart,
    reloadCart,
  } = usePersistentCart(
    customerSessionId,
    role,
    normalizeProduct
  );

  // ========================================
  // DATABASE-BACKED WISHLIST
  // ========================================

  const [
    wishlistState,
    setWishlistState,
  ] = useState(emptyWishlist);

  const wishlistRequests = useRef(
    new Set()
  );

  const [
    wishlistReloadKey,
    setWishlistReloadKey,
  ] = useState(0);

  const wishlistItems =
    isCustomerAuth &&
    wishlistState.sessionId === customerSessionId
      ? wishlistState.items
      : [];

  const wishlistLoading = Boolean(
    isCustomerAuth &&
    (
      wishlistState.sessionId !== customerSessionId ||
      wishlistState.loading
    )
  );

  const wishlistError =
    isCustomerAuth &&
    wishlistState.sessionId === customerSessionId
      ? wishlistState.error
      : null;

  const reloadWishlist = () => {
    setWishlistReloadKey(
      (previous) => previous + 1
    );
  };

  // ========================================
  // SYNCHRONIZE INDEPENDENT SESSIONS
  // ========================================

  useEffect(() => {

    const synchronizeSessions = () => {
      setCustomerSession(
        readSession("customer")
      );

      setAdminSession(
        readSession("admin")
      );
    };

    const handleStorageChange = (event) => {
      if (
        event.storageArea !== localStorage ||
        !isAuthStorageKey(event.key)
      ) {
        return;
      }

      synchronizeSessions();
    };

    const handleAuthChange = () => {
      synchronizeSessions();
    };

    window.addEventListener(
      "storage",
      handleStorageChange
    );

    window.addEventListener(
      AUTH_EVENT,
      handleAuthChange
    );

    synchronizeSessions();

    return () => {
      window.removeEventListener(
        "storage",
        handleStorageChange
      );

      window.removeEventListener(
        AUTH_EVENT,
        handleAuthChange
      );
    };

  }, []);

  // ========================================
  // CUSTOMER LOGIN
  // ========================================

  const customerLogin = async (
    accessToken,
    refreshToken
  ) => {

    const attempt =
      ++customerLoginAttempt.current;

    const previousSessionId =
      readSession("customer")?.sessionId || null;

    try {

      await verifyAccount(
        "customer",
        accessToken,
        refreshToken
      );

      if (
        attempt !== customerLoginAttempt.current ||
        (
          readSession("customer")?.sessionId || null
        ) !== previousSessionId
      ) {
        return false;
      }

      const session = saveSession(
        "customer",
        accessToken,
        refreshToken
      );

      // Clear displayed customer data only.
      // Never delete database cart or wishlist.

      resetCart();

      setWishlistState(
        emptyWishlist()
      );

      localStorage.removeItem("cartItems");

      localStorage.removeItem("wishlistItems");

      setCustomerSession(session);

      return true;

    } catch (error) {

      if (
        attempt === customerLoginAttempt.current
      ) {
        toast.error(
          error.message ||
          "Unable to establish customer session"
        );
      }

      return false;

    }

  };

  // ========================================
  // ADMINISTRATOR LOGIN
  // ========================================

  const adminLogin = async (
    accessToken,
    refreshToken
  ) => {

    const attempt =
      ++adminLoginAttempt.current;

    const previousSessionId =
      readSession("admin")?.sessionId || null;

    try {

      await verifyAccount(
        "admin",
        accessToken,
        refreshToken
      );

      if (
        attempt !== adminLoginAttempt.current ||
        (
          readSession("admin")?.sessionId || null
        ) !== previousSessionId
      ) {
        return false;
      }

      const session = saveSession(
        "admin",
        accessToken,
        refreshToken
      );

      setAdminSession(session);

      // Customer authentication remains unchanged.
      // Customer cart and wishlist remain unchanged.

      return true;

    } catch (error) {

      if (
        attempt === adminLoginAttempt.current
      ) {
        toast.error(
          error.message ||
          "Unable to establish administrator session"
        );
      }

      return false;

    }

  };

  // ========================================
  // CUSTOMER LOGOUT
  // ========================================

  const customerLogout = () => {

    customerLoginAttempt.current += 1;

    clearSession("customer");

    setCustomerSession(null);

    resetCart();

    setWishlistState(
      emptyWishlist()
    );

    localStorage.removeItem("cartItems");

    localStorage.removeItem("wishlistItems");

    // Never clear or activate admin session.

  };

  // ========================================
  // ADMINISTRATOR LOGOUT
  // ========================================

  const adminLogout = () => {

    adminLoginAttempt.current += 1;

    clearSession("admin");

    setAdminSession(null);

    // Never clear customer session.
    // Never clear customer cart or wishlist.

  };

  // ========================================
  // CUSTOMER COMPATIBILITY FUNCTIONS
  // ========================================

  const login = async (
    accessToken,
    refreshToken,
    userRole = "user"
  ) => {

    if (userRole !== "user") {
      toast.error(
        "Use the administrator login page"
      );

      return false;
    }

    return customerLogin(
      accessToken,
      refreshToken
    );

  };

  const logout = customerLogout;

  // ========================================
  // LOAD CUSTOMER WISHLIST
  // ========================================

  useEffect(() => {

    let active = true;

    const controller =
      new AbortController();

    if (!customerSessionId) {

      setWishlistState(
        emptyWishlist()
      );

      return () => {
        active = false;
        controller.abort();
      };

    }

    setWishlistState({
      sessionId: customerSessionId,
      items: [],
      loading: true,
      error: null,
    });

    const loadWishlist = async () => {

      try {

        const response =
          await customerAxios.get(
            "/api/auth/wishlist/",
            {
              signal: controller.signal,

              _authSessionId:
                customerSessionId,
            }
          );

        if (
          !active ||
          !isCurrentSession(
            "customer",
            customerSessionId
          )
        ) {
          return;
        }

        if (
          response.data?.success !== true ||
          !Array.isArray(
            response.data?.wishlist
          )
        ) {
          throw new Error(
            "Invalid wishlist response"
          );
        }

        setWishlistState({
          sessionId: customerSessionId,

          items:
            response.data.wishlist.map(
              normalizeProduct
            ),

          loading: false,

          error: null,
        });

      } catch {

        if (
          !active ||
          controller.signal.aborted ||
          !isCurrentSession(
            "customer",
            customerSessionId
          )
        ) {
          return;
        }

        setWishlistState({
          sessionId: customerSessionId,
          items: [],
          loading: false,
          error: "Unable to load wishlist",
        });

        toast.error(
          "Unable to load wishlist",
          {
            id: "wishlist-load-error",
          }
        );

      }

    };

    loadWishlist();

    return () => {

      active = false;

      controller.abort();

    };

  }, [
    customerSessionId,
    wishlistReloadKey,
  ]);

  // ========================================
  // ADD PRODUCT TO CUSTOMER WISHLIST
  // ========================================

  const addToWishlist = async (product) => {

    const session =
      readSession("customer");

    if (
      !session ||
      session.sessionId !== customerSessionId
    ) {

      toast.error(
        "Please login as a customer"
      );

      return false;

    }

    const productId =
      Number(product?.id);

    if (
      !Number.isSafeInteger(productId) ||
      productId <= 0
    ) {

      toast.error("Invalid product");

      return false;

    }

    if (
      wishlistLoading ||
      wishlistError ||
      wishlistState.sessionId !==
        session.sessionId
    ) {

      toast.error(
        "Wishlist unavailable. Please try again."
      );

      return false;

    }

    const currentSessionId =
      session.sessionId;

    const requestKey =
      `${currentSessionId}:${productId}`;

    if (
      wishlistRequests.current.has(
        requestKey
      )
    ) {
      return false;
    }

    wishlistRequests.current.add(
      requestKey
    );

    try {

      const response =
        await customerAxios.post(
          "/api/auth/wishlist/",
          {
            product_id: productId,
          },
          {
            _authSessionId:
              currentSessionId,
          }
        );

      if (
        !isCurrentSession(
          "customer",
          currentSessionId
        )
      ) {
        return false;
      }

      if (
        response.data?.success !== true ||
        !response.data?.product ||
        String(response.data.product.id) !==
          String(productId)
      ) {
        throw new Error(
          "Invalid wishlist response"
        );
      }

      const normalized =
        normalizeProduct(
          response.data.product
        );

      setWishlistState((previous) => {

        if (
          previous.sessionId !==
            currentSessionId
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
                String(productId)
            ),
          ],
        };

      });

      if (
        response.data.created === true
      ) {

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

    } catch (error) {

      if (
        isCurrentSession(
          "customer",
          currentSessionId
        )
      ) {

        toast.error(
          error.response?.data?.message ||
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
  // REMOVE PRODUCT FROM CUSTOMER WISHLIST
  // ========================================

  const removeFromWishlist = async (id) => {

    const session =
      readSession("customer");

    if (
      !session ||
      session.sessionId !== customerSessionId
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
      wishlistError ||
      wishlistState.sessionId !==
        session.sessionId
    ) {
      return false;
    }

    const currentSessionId =
      session.sessionId;

    const requestKey =
      `${currentSessionId}:${productId}`;

    if (
      wishlistRequests.current.has(
        requestKey
      )
    ) {
      return false;
    }

    wishlistRequests.current.add(
      requestKey
    );

    try {

      const response =
        await customerAxios.delete(
          `/api/auth/wishlist/${productId}/`,
          {
            _authSessionId:
              currentSessionId,
          }
        );

      if (
        !isCurrentSession(
          "customer",
          currentSessionId
        )
      ) {
        return false;
      }

      if (
        response.data?.success !== true
      ) {
        throw new Error(
          "Unable to remove wishlist item"
        );
      }

      setWishlistState((previous) => {

        if (
          previous.sessionId !==
            currentSessionId
        ) {
          return previous;
        }

        return {
          ...previous,

          items: previous.items.filter(
            (item) =>
              String(item.id) !==
              String(productId)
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
        isCurrentSession(
          "customer",
          currentSessionId
        )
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

        // CUSTOMER AUTHENTICATION

        customerSession,
        customerSessionId,
        customerToken,
        isCustomerAuth,
        customerLogin,
        customerLogout,

        // ADMIN AUTHENTICATION

        adminSession,
        adminSessionId,
        adminToken,
        isAdminAuth,
        adminLogin,
        adminLogout,

        // CUSTOMER-ONLY COMPATIBILITY

        isAuth,
        token,
        role,
        sessionId,
        login,
        logout,

        // DATABASE CART

        cartItems,
        cartLoading,
        cartError,
        addToCart,
        removeFromCart,
        updateCartQuantity,
        reloadCart,

        // DATABASE WISHLIST

        wishlistItems,
        wishlistLoading,
        wishlistError,
        addToWishlist,
        removeFromWishlist,
        reloadWishlist,

      }}
    >

      {children}

    </ShopContext.Provider>

  );

};

export default ShopContextProvider;
