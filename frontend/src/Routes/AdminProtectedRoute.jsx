import { useContext, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { ShopContext } from "../Context/Context";
import axiosInstance from "../axiosInstance";

const AdminProtectedRoute = ({ children }) => {
  const { isAuth, role, token } = useContext(ShopContext);

  const [verifiedToken, setVerifiedToken] = useState(null);
  const [error, setError] = useState(null);
  const [retry, setRetry] = useState(0);

  const sessionId = localStorage.getItem("auth_session_id");

  useEffect(() => {
    let active = true;

    setError(null);
    setVerifiedToken(null);

    if (!isAuth || role !== "admin" || !sessionId || !token) {
      return;
    }

    const verifyAdmin = async () => {
      try {
        const response = await axiosInstance.get(
          "/api/auth/session/"
        );

        if (
          !active ||
          localStorage.getItem("auth_session_id") !== sessionId
        ) {
          return;
        }

        if (
          response.data.authenticated === true &&
          response.data.is_staff === true &&
          response.data.role === "admin"
        ) {
          setVerifiedToken(token);
        } else {
          setError("denied");
        }
      } catch (err) {
        if (!active) return;

        const status = err.response?.status;

        setError(
          status === 401 || status === 403
            ? "denied"
            : "network"
        );
      }
    };

    verifyAdmin();

    return () => {
      active = false;
    };
  }, [isAuth, role, token, sessionId, retry]);

  if (!sessionId) {
    return <Navigate to="/admin-login" replace />;
  }

  if (!isAuth) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center text-white">
        Restoring session...
      </div>
    );
  }

  if (role !== "admin" || error === "denied") {
    return <Navigate to="/" replace />;
  }

  if (error === "network") {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center text-white gap-4">
        <p>Unable to verify administrator session.</p>

        <button
          type="button"
          onClick={() => setRetry((prev) => prev + 1)}
          className="bg-emerald-600 px-6 py-3 rounded-xl"
        >
          Try Again
        </button>
      </div>
    );
  }

  if (!token || verifiedToken !== token) {
    return (
      <div className="min-h-screen bg-black flex flex-col items-center justify-center text-white">
        <div className="w-12 h-12 border-4 border-gray-700 border-t-emerald-500 rounded-full animate-spin mb-5" />

        <p>Verifying administrator session...</p>
      </div>
    );
  }

  return children;
};

export default AdminProtectedRoute;
