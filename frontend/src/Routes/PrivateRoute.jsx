
import {
  useContext,
  useEffect,
  useState,
} from "react";

import PropTypes from "prop-types";

import {
  Navigate,
  useLocation,
} from "react-router-dom";

import { ShopContext } from "../Context/Context";

import { customerAxios } from "../auth/apiClients";

import {
  readSession,
  decodeToken,
  isCurrentSession,
} from "../auth/sessionStorage";

const PrivateRoute = ({ children }) => {

  const {
    isCustomerAuth,
    customerSessionId,
    customerToken,
  } = useContext(ShopContext);

  const location = useLocation();

  const [
    verification,
    setVerification,
  ] = useState(null);

  const [retry, setRetry] = useState(0);

  // ========================================
  // VERIFY CUSTOMER SESSION
  // ========================================

  useEffect(() => {

    if (
      !isCustomerAuth ||
      !customerSessionId ||
      !customerToken
    ) {
      return;
    }

    let active = true;

    const controller = new AbortController();

    const verifyCustomer = async () => {

      try {

        const response = await customerAxios.get(
          "/api/auth/session/",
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

        const current = readSession("customer");

        const payload = decodeToken(
          current?.accessToken
        );

        const tokenUserId =
          payload?.user_id ?? payload?.sub;

        const data = response.data;

        const validCustomer =

          data?.authenticated === true &&

          data.role === "user" &&

          data.is_staff === false &&

          data.is_superuser === false &&

          tokenUserId != null &&

          data.user_id != null &&

          String(data.user_id) ===
            String(tokenUserId);

        setVerification({

          sessionId: customerSessionId,

          token: customerToken,

          retry,

          status: validCustomer
            ? "verified"
            : "denied",

        });

      } catch (error) {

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

        const status = error.response?.status;

        setVerification({

          sessionId: customerSessionId,

          token: customerToken,

          retry,

          status:
            status === 401 || status === 403
              ? "denied"
              : "network",

        });

      }

    };

    verifyCustomer();

    return () => {

      active = false;

      controller.abort();

    };

  }, [
    isCustomerAuth,
    customerSessionId,
    customerToken,
    retry,
  ]);

  // ========================================
  // NO CUSTOMER SESSION
  // ========================================

  if (
    !isCustomerAuth ||
    !customerSessionId ||
    !customerToken
  ) {

    return (

      <Navigate
        to="/login"
        replace
        state={{
          from: location.pathname,
        }}
      />

    );

  }

  // ========================================
  // CURRENT VERIFICATION RESULT
  // ========================================

  const status =

    verification?.sessionId === customerSessionId &&

    verification?.token === customerToken &&

    verification?.retry === retry

      ? verification.status

      : "loading";

  // ========================================
  // ACCESS DENIED
  // ========================================

  if (status === "denied") {

    return (

      <Navigate
        to="/login"
        replace
      />

    );

  }

  // ========================================
  // NETWORK FAILURE
  // ========================================

  if (status === "network") {

    return (

      <div className="min-h-[60vh] bg-black flex flex-col items-center justify-center text-white gap-4 px-4">

        <p className="text-center">
          Unable to verify your customer session.
        </p>

        <button
          type="button"
          onClick={() =>
            setRetry((previous) => previous + 1)
          }
          className="bg-teal-600 hover:bg-teal-500 px-6 py-3 rounded-lg"
        >

          Try Again

        </button>

      </div>

    );

  }

  // ========================================
  // VERIFYING CUSTOMER
  // ========================================

  if (status !== "verified") {

    return (

      <div className="min-h-[60vh] bg-black flex flex-col items-center justify-center text-white">

        <div className="w-10 h-10 border-4 border-gray-700 border-t-teal-500 rounded-full animate-spin mb-4" />

        <p>
          Verifying your account...
        </p>

      </div>

    );

  }

  // ========================================
  // AUTHORIZED CUSTOMER
  // ========================================

  return children;

};

PrivateRoute.propTypes = {
  children: PropTypes.node.isRequired,
};

export default PrivateRoute;
