import React, { useContext, useEffect, useState } from "react";
import PropTypes from "prop-types";
import { Navigate, useNavigationType } from "react-router-dom";
import { ShopContext } from "../Context/Context";
import { adminAxios } from "../auth/apiClients";
import {
  readSession,
  decodeToken,
  isCurrentSession,
} from "../auth/sessionStorage";

const AdminProtectedRoute = ({ children }) => {
  const { isAdminAuth, adminSessionId, adminToken } = useContext(ShopContext);
  const [verification, setVerification] = useState(null);
  const [retry, setRetry] = useState(0);

  // Direct loads, reloads and history traversal start as POP in BrowserRouter.
  // Successful login uses navigate("/dashboard", { replace: true }).
  const navigationType = useNavigationType();
  // Only a browser reload of the dashboard can reuse a session on POP.
  // Django must still verify the administrator before rendering children.
  const entry = globalThis.performance?.getEntriesByType?.("navigation")?.[0];
  const dashboardReload = entry?.type === "reload" &&
    new URL(entry.name).pathname.replace(/\/+$/, "") === "/dashboard";
  const needsLogin =
    (navigationType === "POP" && !dashboardReload) ||
    !isAdminAuth ||
    !adminSessionId ||
    !adminToken ||
    !isCurrentSession("admin", adminSessionId);

  useEffect(() => {
    if (needsLogin) return;

    let active = true;
    const controller = new AbortController();

    const finish = (status) => {
      if (!active || controller.signal.aborted) return;
      setVerification({
        sessionId: adminSessionId,
        token: adminToken,
        retry,
        status: isCurrentSession("admin", adminSessionId) ? status : "denied",
      });
    };

    const verifyAdmin = async () => {
      try {
        const { data } = await adminAxios.get("/api/auth/session/", {
          signal: controller.signal,
          _authSessionId: adminSessionId,
          timeout: 20000,
        });

        if (!active || controller.signal.aborted) return;
        const current = readSession("admin");
        if (!current || current.accessToken !== adminToken) {
          finish("denied");
          return;
        }

        const payload = decodeToken(current.accessToken);
        const tokenUserId = payload?.user_id ?? payload?.sub;
        const validAdmin =
          data?.authenticated === true &&
          data.role === "admin" &&
          (data.is_staff === true || data.is_superuser === true) &&
          tokenUserId != null &&
          data.user_id != null &&
          String(data.user_id) === String(tokenUserId);

        finish(validAdmin ? "verified" : "denied");
      } catch (error) {
        const status = error.response?.status;
        finish(status === 401 || status === 403 ? "denied" : "network");
      }
    };

    verifyAdmin();
    return () => {
      active = false;
      controller.abort();
    };
  }, [needsLogin, adminSessionId, adminToken, retry]);

  const status =
    verification?.sessionId === adminSessionId &&
    verification?.token === adminToken &&
    verification?.retry === retry
      ? verification.status
      : "loading";

  if (needsLogin || status === "denied") {
    return <Navigate to="/admin-login" replace state={{ requireAdminLogin: true }} />;
  }

  if (status === "network") {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center text-white gap-4 px-4">
        <p className="text-center" role="alert">Unable to verify administrator session.</p>
        <button
          type="button"
          onClick={() => setRetry((previous) => previous + 1)}
          className="bg-emerald-600 hover:bg-emerald-500 px-6 py-3 rounded-xl"
        >
          Try Again
        </button>
      </div>
    );
  }

  if (status !== "verified") {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center text-white">
        <div className="w-12 h-12 border-4 border-gray-700 border-t-emerald-500 rounded-full animate-spin mb-5" />
        <p role="status">Verifying administrator session...</p>
      </div>
    );
  }

  return children;
};

AdminProtectedRoute.propTypes = {
  children: PropTypes.node.isRequired,
};

export default AdminProtectedRoute;
