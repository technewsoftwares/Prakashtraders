
import {
  useState,
  useContext,
  useRef,
} from "react";

import { useNavigate } from "react-router-dom";

import { ShopContext } from "../../Context/Context";

import {
  motion,
  AnimatePresence,
} from "framer-motion";

import {
  AiOutlineLoading3Quarters,
} from "react-icons/ai";

import { publicAxios } from "../../auth/apiClients";

import { readSession } from "../../auth/sessionStorage";

const AdminLogin = () => {

  // ==========================================
  // ADMIN LOGIN STATE
  // ==========================================

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const [
    isRedirecting,
    setIsRedirecting,
  ] = useState(false);

  const requestInProgress = useRef(false);

  const { adminLogin } = useContext(ShopContext);

  const navigate = useNavigate();

  // ==========================================
  // ADMINISTRATOR LOGIN
  // ==========================================

  const handleLogin = async (e) => {

    e.preventDefault();

    if (
      requestInProgress.current ||
      isLoading ||
      isRedirecting
    ) {
      return;
    }

    setError("");

    const normalizedUsername = username.trim();

    // ========================================
    // VALIDATE CREDENTIALS
    // ========================================

    if (!normalizedUsername || !password) {

      setError(
        "Please enter your username and password."
      );

      return;
    }

    requestInProgress.current = true;
    setIsLoading(true);

    try {

      // ======================================
      // ADMIN LOGIN API
      // ======================================

      const response = await publicAxios.post(
        "/api/auth/admin-login/",
        {
          username: normalizedUsername,
          password,
        }
      );

      const data = response.data;

      // ======================================
      // VALIDATE SERVER RESPONSE
      // ======================================

      if (
        !data ||
        data.success === false ||
        data.is_staff === false ||
        data.user?.is_staff === false
      ) {

        setError(
          data?.message ||
          "Administrator access denied."
        );

        return;
      }

      // ======================================
      // VERIFY ADMINISTRATOR ROLE
      // ======================================

      if (
        typeof data.role === "string" &&
        data.role.toLowerCase() !== "admin"
      ) {

        setError(
          "This account does not have administrator access."
        );

        return;
      }

      // ======================================
      // VALIDATE AUTHENTICATION TOKENS
      // ======================================

      const accessToken =
        data.access || data.token;

      const refreshToken =
        data.refresh;

      if (
        typeof accessToken !== "string" ||
        !accessToken.trim() ||
        typeof refreshToken !== "string" ||
        !refreshToken.trim()
      ) {

        setError(
          "Valid administrator tokens were not received."
        );

        return;
      }

      // ======================================
      // CREATE INDEPENDENT ADMIN SESSION
      // ======================================

      // The Context verifies the administrator
      // identity with Django before saving tokens.
      //
      // Customer authentication is not modified.

      const loggedIn = await adminLogin(
        accessToken,
        refreshToken
      );

      if (loggedIn !== true) {

        setError(
          "Unable to establish a secure administrator session."
        );

        return;
      }

      // ======================================
      // CONFIRM ADMINISTRATOR SESSION
      // ======================================

      const session = readSession("admin");

      if (
        !session ||
        session.type !== "admin" ||
        !session.sessionId ||
        session.accessToken !== accessToken ||
        session.refreshToken !== refreshToken
      ) {

        setError(
          "Administrator session could not be retained."
        );

        return;
      }

      // ======================================
      // SUCCESSFUL ADMIN LOGIN
      // ======================================

      setPassword("");

      setIsRedirecting(true);

      navigate("/dashboard", {
        replace: true,
      });

    } catch (err) {

      setIsRedirecting(false);

      if (err.response?.status === 429) {

        setError(
          "Too many login attempts. Please try again later."
        );

      } else if (
        err.code === "ECONNABORTED" ||
        err.code === "ERR_NETWORK"
      ) {

        setError(
          "Connection failed. Please check your internet connection."
        );

      } else {

        const message =
          err.response?.data?.error ||
          err.response?.data?.message ||
          err.response?.data?.detail;

        setError(
          typeof message === "string"
            ? message
            : "Invalid administrator credentials."
        );

      }

    } finally {

      requestInProgress.current = false;
      setIsLoading(false);

    }

  };

  // ==========================================
  // ADMIN LOGIN INTERFACE
  // ==========================================

  return (

    <div className="min-h-screen flex items-center justify-center bg-[#0a0a0a] relative overflow-hidden px-4">

      {/* FULL SCREEN LOADER */}

      <AnimatePresence>

        {isRedirecting && (

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black flex flex-col items-center justify-center"
          >

            <AiOutlineLoading3Quarters
              className="text-emerald-500 animate-spin text-6xl mb-6"
            />

            <h2 className="text-white text-2xl font-bold tracking-widest uppercase">
              Preparing Dashboard
            </h2>

            <p className="text-gray-500 mt-2">
              Securing your session...
            </p>

          </motion.div>

        )}

      </AnimatePresence>

      {/* LOGIN CARD */}

      <div className="relative bg-[#111] border border-gray-800 p-8 rounded-2xl shadow-2xl w-full max-w-md z-10">

        <h2 className="text-3xl font-bold text-white text-center mb-6">

          Admin{" "}

          <span className="text-emerald-500">
            Portal
          </span>

        </h2>

        <form
          onSubmit={handleLogin}
          className="space-y-5"
        >

          {/* USERNAME */}

          <input
            type="text"
            required
            placeholder="Admin Username"
            value={username}
            onChange={(e) =>
              setUsername(e.target.value)
            }
            disabled={isLoading || isRedirecting}
            autoComplete="username"
            className="w-full px-4 py-3 bg-[#1a1a1a] border border-gray-800 rounded-xl text-white outline-none focus:border-emerald-500 disabled:opacity-50"
          />

          {/* PASSWORD */}

          <input
            type="password"
            required
            placeholder="Password"
            value={password}
            onChange={(e) =>
              setPassword(e.target.value)
            }
            disabled={isLoading || isRedirecting}
            autoComplete="current-password"
            className="w-full px-4 py-3 bg-[#1a1a1a] border border-gray-800 rounded-xl text-white outline-none focus:border-emerald-500 disabled:opacity-50"
          />

          {/* ERROR MESSAGE */}

          {error && (

            <p
              role="alert"
              className="text-red-400 text-sm text-center font-medium"
            >
              {error}
            </p>

          )}

          {/* LOGIN BUTTON */}

          <button
            type="submit"
            disabled={isLoading || isRedirecting}
            className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-900 disabled:cursor-not-allowed text-white py-3 rounded-xl flex items-center justify-center gap-2"
          >

            {isLoading ? (

              <>

                <AiOutlineLoading3Quarters
                  className="animate-spin h-5 w-5"
                />

                <span>Signing In...</span>

              </>

            ) : (

              "Sign In"

            )}

          </button>

        </form>

      </div>

    </div>

  );

};

export default AdminLogin;
