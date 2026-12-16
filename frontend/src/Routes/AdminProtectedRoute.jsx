
import {
  useContext,
  useEffect,
  useState,
} from "react";

import PropTypes from "prop-types";

import { Navigate } from "react-router-dom";

import { ShopContext } from "../Context/Context";

import { adminAxios } from "../auth/apiClients";

import {
  readSession,
  decodeToken,
  isCurrentSession,
} from "../auth/sessionStorage";

const AdminProtectedRoute = ({ children }) => {

  // ========================================
  // ADMINISTRATOR AUTHENTICATION ONLY
  // ========================================

  const {
    isAdminAuth,
    adminSessionId,
    adminToken,
  } = useContext(ShopContext);

  const [
    verification,
    setVerification,
  ] = useState(null);

  const [retry, setRetry] = useState(0);

  // ========================================
  // SERVER-SIDE ADMIN VERIFICATION
  // ========================================

  useEffect(() => {

    if (
      !isAdminAuth ||
      !adminSessionId ||
      !adminToken
    ) {
      return;
    }

    let active = true;

    const controller = new AbortController();

    const verifyAdmin = async () => {

      try {

        const response = await adminAxios.get(
          "/api/auth/session/",
          {
            signal: controller.signal,

            _authSessionId:
              adminSessionId,
          }
        );

        if (
          !active ||
          !isCurrentSession(
            "admin",
            adminSessionId
          )
        ) {
          return;
        }

        const current = readSession("admin");

        const payload = decodeToken(
          current?.accessToken
        );

        const tokenUserId =
          payload?.user_id ?? payload?.sub;

        const data = response.data;

        const validAdmin =

          data?.authenticated === true &&

          data.role === "admin" &&

          (
            data.is_staff === true ||
            data.is_superuser === true
          ) &&

          tokenUserId != null &&

          data.user_id != null &&

          String(data.user_id) ===
            String(tokenUserId);

        setVerification({

          sessionId: adminSessionId,

          token: adminToken,

          retry,

          status: validAdmin
            ? "verified"
            : "denied",

        });

      } catch (error) {

        if (
          !active ||
          controller.signal.aborted ||
          !isCurrentSession(
            "admin",
            adminSessionId
          )
        ) {
          return;
        }

        const status = error.response?.status;

        setVerification({

          sessionId: adminSessionId,

          token: adminToken,

          retry,

          status:
            status === 401 || status === 403
              ? "denied"
              : "network",

        });

      }

    };

    verifyAdmin();

    return () => {

      active = false;

      controller.abort();

    };

  }, [
    isAdminAuth,
    adminSessionId,
    adminToken,
    retry,
  ]);

  // ========================================
  // ADMINISTRATOR LOGIN REQUIRED
  // ========================================

  if (
    !isAdminAuth ||
    !adminSessionId ||
    !adminToken
  ) {

    return (

      <Navigate
        to="/admin-login"
        replace
      />

    );

  }

  // ========================================
  // CURRENT VERIFICATION RESULT
  // ========================================

  const status =

    verification?.sessionId === adminSessionId &&

    verification?.token === adminToken &&

    verification?.retry === retry

      ? verification.status

      : "loading";

  // ========================================
  // ADMINISTRATOR ACCESS DENIED
  // ========================================

  if (status === "denied") {

    return (

      <Navigate
        to="/admin-login"
        replace
      />

    );

  }

  // ========================================
  // NETWORK FAILURE
  // ========================================

  if (status === "network") {

    return (

      <div className="min-h-screen bg-black flex flex-col items-center justify-center text-white gap-4 px-4">

        <p className="text-center">
          Unable to verify administrator session.
        </p>

        <button
          type="button"
          onClick={() =>
            setRetry((previous) => previous + 1)
          }
          className="bg-emerald-600 hover:bg-emerald-500 px-6 py-3 rounded-xl"
        >

          Try Again

        </button>

      </div>

    );

  }

  // ========================================
  // ADMIN VERIFICATION LOADER
  // ========================================

  if (status !== "verified") {

    return (

      <div className="min-h-screen bg-black flex flex-col items-center justify-center text-white">

        <div className="w-12 h-12 border-4 border-gray-700 border-t-emerald-500 rounded-full animate-spin mb-5" />

        <p>
          Verifying administrator session...
        </p>

      </div>

    );

  }

  // ========================================
  // AUTHORIZED ADMINISTRATOR
  // ========================================

  return children;

};

AdminProtectedRoute.propTypes = {
  children: PropTypes.node.isRequired,
};

export default AdminProtectedRoute;
