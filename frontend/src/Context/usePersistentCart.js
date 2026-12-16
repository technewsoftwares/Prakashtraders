
import {
  useEffect,
  useRef,
  useState,
} from "react";

import toast from "react-hot-toast";

import { customerAxios } from "../auth/apiClients";

import {
  readSession,
  isCurrentSession,
} from "../auth/sessionStorage";

const emptyState = () => ({
  sessionId: null,
  items: [],
  loading: false,
  error: null,
});

const usePersistentCart = (
  sessionId,
  role,
  normalizeProduct
) => {

  const [state, setState] =
    useState(emptyState);

  const requests = useRef(new Set());

  const [reloadKey, setReloadKey] =
    useState(0);

  const isCustomer =
    Boolean(sessionId) &&
    role === "user";

  const cartItems =
    isCustomer &&
    state.sessionId === sessionId
      ? state.items
      : [];

  const cartLoading = Boolean(
    isCustomer &&
    (
      state.sessionId !== sessionId ||
      state.loading
    )
  );

  const cartError =
    isCustomer &&
    state.sessionId === sessionId
      ? state.error
      : null;

  const reloadCart = () => {
    setReloadKey(previous => previous + 1);
  };

  const resetCart = () => {
    setState(emptyState());
  };

  // ========================================
  // LOAD CUSTOMER CART
  // ========================================

  useEffect(() => {

    let active = true;

    const controller = new AbortController();

    if (!isCustomer) {

      setState(emptyState());

      return () => {
        active = false;
        controller.abort();
      };

    }

    setState({
      sessionId,
      items: [],
      loading: true,
      error: null,
    });

    const loadCart = async () => {

      try {

        const response = await customerAxios.get(
          "/api/auth/cart/",
          {
            signal: controller.signal,
            _authSessionId: sessionId,
          }
        );

        if (
          !active ||
          !isCurrentSession("customer", sessionId)
        ) {
          return;
        }

        if (
          response.data?.success !== true ||
          !Array.isArray(response.data?.cart)
        ) {
          throw new Error("Invalid cart response");
        }

        setState({
          sessionId,

          items: response.data.cart.map(
            normalizeProduct
          ),

          loading: false,
          error: null,
        });

      } catch {

        if (
          !active ||
          controller.signal.aborted ||
          !isCurrentSession("customer", sessionId)
        ) {
          return;
        }

        setState({
          sessionId,
          items: [],
          loading: false,
          error: "Unable to load cart",
        });

        toast.error(
          "Unable to load cart",
          { id: "cart-load-error" }
        );

      }

    };

    loadCart();

    return () => {

      active = false;
      controller.abort();

    };

  }, [
    sessionId,
    isCustomer,
    reloadKey,
    normalizeProduct,
  ]);

  // ========================================
  // CART OPERATIONS
  // ========================================

  const performOperation = async (
    method,
    id,
    quantity = 1
  ) => {

    const currentSession =
      readSession("customer");

    const currentSessionId =
      currentSession?.sessionId;

    if (
      !isCustomer ||
      !currentSessionId ||
      currentSessionId !== sessionId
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

      toast.error("Invalid product");

      return false;

    }

    if (
      cartLoading ||
      cartError ||
      state.sessionId !== sessionId
    ) {

      toast.error(
        "Cart is unavailable. Please try again."
      );

      return false;

    }

    const requestKey =
      `${currentSessionId}:${productId}`;

    if (requests.current.has(requestKey)) {
      return false;
    }

    requests.current.add(requestKey);

    const config = {
      _authSessionId: currentSessionId,
    };

    try {

      let response;

      // ADD PRODUCT

      if (method === "POST") {

        response = await customerAxios.post(
          "/api/auth/cart/",
          {
            product_id: productId,
            quantity,
          },
          config
        );

      // UPDATE PRODUCT QUANTITY

      } else if (method === "PATCH") {

        response = await customerAxios.patch(
          `/api/auth/cart/${productId}/`,
          {
            quantity,
          },
          config
        );

      // REMOVE PRODUCT

      } else if (method === "DELETE") {

        response = await customerAxios.delete(
          `/api/auth/cart/${productId}/`,
          config
        );

      } else {

        return false;

      }

      // IGNORE RESPONSES FROM OLD SESSIONS

      if (
        !isCurrentSession(
          "customer",
          currentSessionId
        )
      ) {
        return false;
      }

      if (response.data?.success !== true) {

        throw new Error(
          "Cart operation unsuccessful"
        );

      }

      // ====================================
      // REMOVE PRODUCT FROM DISPLAY
      // ====================================

      if (method === "DELETE") {

        setState(previous => {

          if (
            previous.sessionId !== currentSessionId
          ) {
            return previous;
          }

          return {
            ...previous,

            items: previous.items.filter(
              item =>
                String(item.id) !==
                String(productId)
            ),
          };

        });

        toast.success(
          "Removed from Cart",
          { id: `cart-remove-${productId}` }
        );

        return true;

      }

      // ====================================
      // ADD OR UPDATE PRODUCT
      // ====================================

      const product = response.data?.product;

      if (
        !product ||
        String(product.id) !== String(productId)
      ) {

        throw new Error(
          "Invalid cart product response"
        );

      }

      const normalized =
        normalizeProduct(product);

      setState(previous => {

        if (
          previous.sessionId !== currentSessionId
        ) {
          return previous;
        }

        const exists = previous.items.some(
          item =>
            String(item.id) ===
            String(productId)
        );

        return {
          ...previous,

          items: exists

            ? previous.items.map(
                item =>
                  String(item.id) ===
                  String(productId)
                    ? normalized
                    : item
              )

            : [
                normalized,
                ...previous.items,
              ],
        };

      });

      if (method === "POST") {

        if (response.data.created === true) {

          toast.success(
            "Added to Cart 🛒",
            { id: `cart-add-${productId}` }
          );

        } else {

          toast(
            "Product already in Cart",
            { id: `cart-exist-${productId}` }
          );

        }

      }

      return true;

    } catch (error) {

      if (
        isCurrentSession(
          "customer",
          currentSessionId
        )
      ) {

        const message =
          error.response?.data?.message ||
          error.response?.data?.error;

        toast.error(
          typeof message === "string"
            ? message
            : "Unable to update cart"
        );

      }

      return false;

    } finally {

      requests.current.delete(requestKey);

    }

  };

  // ========================================
  // ADD TO CART
  // ========================================

  const addToCart = async product => {

    return performOperation(
      "POST",
      product?.id,
      1
    );

  };

  // ========================================
  // REMOVE FROM CART
  // ========================================

  const removeFromCart = async id => {

    return performOperation(
      "DELETE",
      id
    );

  };

  // ========================================
  // UPDATE CART QUANTITY
  // ========================================

  const updateCartQuantity = async (
    id,
    quantity
  ) => {

    const value = Number(quantity);

    if (
      !Number.isSafeInteger(value) ||
      value < 1 ||
      value > 100
    ) {

      toast.error("Invalid quantity");

      return false;

    }

    return performOperation(
      "PATCH",
      id,
      value
    );

  };

  return {
    cartItems,
    cartLoading,
    cartError,
    addToCart,
    removeFromCart,
    updateCartQuantity,
    resetCart,
    reloadCart,
  };

};

export default usePersistentCart;
