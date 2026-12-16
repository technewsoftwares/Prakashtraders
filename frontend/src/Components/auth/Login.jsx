
import {
  useContext,
  useState,
  useRef,
} from "react";

import { useNavigate } from "react-router-dom";

import { ShopContext } from "../../Context/Context";

import Loading from "../Loading";

import { publicAxios } from "../../auth/apiClients";

import { readSession } from "../../auth/sessionStorage";

const Login = () => {

  // ==========================================
  // LOGIN STATE
  // ==========================================

  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [stage, setStage] = useState("email");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const requestInProgress = useRef(false);

  const { customerLogin } = useContext(ShopContext);

  const navigate = useNavigate();

  // ==========================================
  // CUSTOMER LOGIN
  // ==========================================

  const handleLogin = async (e) => {

    e.preventDefault();

    if (requestInProgress.current) return;

    setError("");
    setSuccess("");

    const normalizedEmail =
      email.trim().toLowerCase();

    const enteredOtp = otp.trim();

    // ========================================
    // VALIDATE EMAIL
    // ========================================

    if (
      !normalizedEmail ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      setError(
        "Please enter a valid email address."
      );
      return;
    }

    // ========================================
    // VALIDATE OTP
    // ========================================

    if (
      stage === "otp" &&
      !/^\d{6}$/.test(enteredOtp)
    ) {
      setError(
        "Please enter a valid 6-digit OTP."
      );
      return;
    }

    requestInProgress.current = true;
    setIsLoading(true);

    try {

      // ======================================
      // SEND OTP
      // ======================================

      if (stage === "email") {

        const response = await publicAxios.post(
          "/api/auth/send-otp/",
          {
            email: normalizedEmail,
          }
        );

        if (response.data?.success !== true) {

          setError(
            response.data?.message ||
            "Unable to send OTP."
          );

          return;
        }

        setEmail(normalizedEmail);
        setOtp("");
        setStage("otp");

        setSuccess(
          "OTP sent successfully. Please check your email."
        );

        return;

      }

      // ======================================
      // VERIFY OTP
      // ======================================

      if (stage === "otp") {

        const response = await publicAxios.post(
          "/api/auth/verify-otp/",
          {
            email: normalizedEmail,
            otp: enteredOtp,
          }
        );

        const data = response.data;

        if (data?.success !== true) {

          setError(
            data?.message ||
            "Invalid or expired OTP."
          );

          return;
        }

        // ====================================
        // REJECT ADMINISTRATOR ACCOUNTS
        // ====================================

        if (
          data.role !== "user" ||
          data.is_staff !== false ||
          data.is_superuser === true ||
          data.user?.is_staff === true ||
          data.user?.is_superuser === true
        ) {

          setError(
            "Customer account verification failed."
          );

          return;
        }

        // ====================================
        // VALIDATE TOKENS
        // ====================================

        const accessToken = data.access;
        const refreshToken = data.refresh;

        if (
          typeof accessToken !== "string" ||
          !accessToken.trim() ||
          typeof refreshToken !== "string" ||
          !refreshToken.trim()
        ) {

          setError(
            "Valid authentication tokens were not received."
          );

          return;
        }

        // ====================================
        // CREATE CUSTOMER SESSION
        // ====================================

        const loggedIn = await customerLogin(
          accessToken,
          refreshToken
        );

        if (loggedIn !== true) {

          setError(
            "Unable to establish a secure customer session. Please request a new OTP."
          );

          return;
        }

        // ====================================
        // VERIFY CUSTOMER SESSION
        // ====================================

        const session = readSession("customer");

        if (
          !session ||
          session.type !== "customer" ||
          !session.sessionId ||
          session.accessToken !== accessToken ||
          session.refreshToken !== refreshToken
        ) {

          setError(
            "Customer session could not be retained."
          );

          return;
        }

        // ====================================
        // LOGIN SUCCESS
        // ====================================

        setOtp("");

        navigate("/", {
          replace: true,
        });

      }

    } catch (err) {

      if (err.response?.status === 429) {

        setError(
          "Too many attempts. Please wait and try again."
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
          err.response?.data?.message ||
          err.response?.data?.error ||
          err.response?.data?.detail;

        setError(
          typeof message === "string"
            ? message
            : stage === "email"
              ? "Unable to send OTP."
              : "Unable to verify OTP."
        );

      }

    } finally {

      requestInProgress.current = false;
      setIsLoading(false);

    }

  };

  // ==========================================
  // CHANGE EMAIL
  // ==========================================

  const handleChangeEmail = () => {

    if (requestInProgress.current) return;

    setStage("email");
    setOtp("");
    setError("");
    setSuccess("");

  };

  // ==========================================
  // RESEND OTP
  // ==========================================

  const handleResendOTP = async () => {

    if (requestInProgress.current) return;

    requestInProgress.current = true;

    setIsLoading(true);
    setError("");
    setSuccess("");
    setOtp("");

    try {

      const response = await publicAxios.post(
        "/api/auth/send-otp/",
        {
          email: email.trim().toLowerCase(),
        }
      );

      if (response.data?.success !== true) {

        setError(
          response.data?.message ||
          "Unable to request a new OTP."
        );

        return;
      }

      setSuccess(
        "OTP requested. Please check your email."
      );

    } catch (err) {

      setError(
        err.response?.status === 429
          ? "Too many OTP requests. Please wait."
          : "Unable to resend OTP. Please try again."
      );

    } finally {

      requestInProgress.current = false;
      setIsLoading(false);

    }

  };

  // ==========================================
  // LOGIN INTERFACE
  // ==========================================

  return (

    <div className="min-h-screen bg-black flex items-center justify-center px-4 py-12">

      <div className="bg-black border border-gray-800 p-8 sm:p-12 w-full max-w-[500px] shadow-lg rounded-md text-white">

        <div className="text-center mb-8">

          <h2 className="text-2xl font-bold mb-3">
            Login / Register
          </h2>

          {stage === "email" ? (

            <p className="text-gray-400 text-sm">
              Enter your email address to continue
            </p>

          ) : (

            <p className="text-gray-400 text-sm">
              OTP sent to {email}
            </p>

          )}

        </div>

        <form onSubmit={handleLogin}>

          {stage === "email" ? (

            <input
              type="email"
              placeholder="Enter your Email ID"
              value={email}
              onChange={(e) =>
                setEmail(e.target.value)
              }
              disabled={isLoading}
              autoComplete="email"
              required
              className="w-full h-14 text-center text-white bg-black border border-gray-800 outline-none focus:border-teal-500"
            />

          ) : (

            <input
              type="text"
              placeholder="Enter 6-digit OTP"
              value={otp}
              onChange={(e) =>
                setOtp(
                  e.target.value
                    .replace(/\D/g, "")
                    .slice(0, 6)
                )
              }
              disabled={isLoading}
              autoComplete="one-time-code"
              inputMode="numeric"
              maxLength={6}
              required
              className="w-full h-14 text-center text-white bg-black border border-gray-800 outline-none focus:border-teal-500"
            />

          )}

          {error && (

            <p
              role="alert"
              className="text-red-500 text-sm mt-4 text-center"
            >
              {error}
            </p>

          )}

          {success && (

            <p
              role="status"
              className="text-green-500 text-sm mt-4 text-center"
            >
              {success}
            </p>

          )}

          <button
            type="submit"
            disabled={isLoading}
            className="bg-teal-500 hover:bg-teal-600 text-white w-full h-14 mt-4 disabled:opacity-50 disabled:cursor-not-allowed"
          >

            {isLoading ? (

              <Loading text="Processing" />

            ) : stage === "email" ? (

              "Continue"

            ) : (

              "Verify & Login"

            )}

          </button>

          {stage === "otp" && (

            <div className="flex flex-col gap-3 mt-4">

              <button
                type="button"
                disabled={isLoading}
                onClick={handleResendOTP}
                className="text-teal-400 text-sm hover:text-teal-300 disabled:opacity-50"
              >
                Resend OTP
              </button>

              <button
                type="button"
                disabled={isLoading}
                onClick={handleChangeEmail}
                className="text-gray-400 text-sm hover:text-white disabled:opacity-50"
              >
                Change Email Address
              </button>

            </div>

          )}

        </form>

      </div>

    </div>

  );

};

export default Login;
