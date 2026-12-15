
import PropTypes from "prop-types";
import axios from "axios";
import { useContext, useState, useRef } from "react";
import { IoCloseOutline } from "react-icons/io5";
import { ShopContext } from "../../Context/Context";
import Loading from "../Loading";
import { API_BASE } from "../../Config";

const API = API_BASE;

const Account = ({ onClose, onSuccess }) => {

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

  const { login } = useContext(ShopContext);

  // ==========================================
  // HANDLE CUSTOMER LOGIN
  // ==========================================

  const handleLogin = async (e) => {

    e.preventDefault();

    // Prevent duplicate login requests

    if (requestInProgress.current) {
      return;
    }

    setError("");
    setSuccess("");

    const normalizedEmail =
      email.trim().toLowerCase();

    // ========================================
    // VALIDATE EMAIL
    // ========================================

    if (
      !normalizedEmail ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        normalizedEmail
      )
    ) {
      setError("Please enter a valid email address.");
      return;
    }

    // Validate OTP before submitting

    if (
      stage === "otp" &&
      !/^\d{6}$/.test(otp.trim())
    ) {
      setError("Please enter a valid 6-digit OTP.");
      return;
    }

    requestInProgress.current = true;

    setIsLoading(true);

    try {

      // ======================================
      // SEND OTP
      // ======================================

      if (stage === "email") {

        const response = await axios.post(

          `${API}/api/auth/send-otp/`,

          {
            email: normalizedEmail,
          },

          {
            timeout: 30000,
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

        return;

      }

      // ======================================
      // VERIFY OTP
      // ======================================

      if (stage === "otp") {

        const response = await axios.post(

          `${API}/api/auth/verify-otp/`,

          {
            email: normalizedEmail,
            otp: otp.trim(),
          },

          {
            timeout: 30000,
          }

        );

        const data = response.data;

        // ====================================
        // CHECK OTP VERIFICATION
        // ====================================

        if (data?.success !== true) {

          setError(
            data?.message ||
            "Invalid or expired OTP."
          );

          return;
        }

        // ====================================
        // VALIDATE AUTHENTICATION TOKENS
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
            "Authentication tokens were not received correctly."
          );

          return;
        }

        // ====================================
        // CUSTOMER ROLE VERIFICATION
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
        // VERIFY ACTUAL BACKEND SESSION
        // ====================================

        const sessionResponse = await axios.get(

          `${API}/api/auth/session/`,

          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },

            timeout: 30000,
          }

        );

        const sessionData = sessionResponse.data;

        if (
          sessionData?.authenticated !== true ||
          sessionData?.role !== "user" ||
          sessionData?.is_staff !== false ||
          sessionData?.is_superuser === true ||
          sessionData?.user_id == null ||
          data.user?.id == null ||
          String(sessionData.user_id) !==
            String(data.user.id)
        ) {

          setError(
            "Unable to verify customer account."
          );

          return;
        }

        // ====================================
        // CENTRALIZED LOGIN
        // ====================================

        const loggedIn = login(

          accessToken,

          refreshToken,

          "user"

        );

        // IMPORTANT:
        // Never show success when Context login fails.

        if (loggedIn !== true) {

          setError(
            "Unable to establish login session. Please request a new OTP."
          );

          return;
        }

        // ====================================
        // CONFIRM SESSION STORAGE
        // ====================================

        const sessionId =
          localStorage.getItem("auth_session_id");

        const savedAccess =
          localStorage.getItem("access_token");

        const savedRefresh =
          localStorage.getItem("refresh_token");

        const savedRole =
          localStorage.getItem("role");

        const adminToken =
          localStorage.getItem("adminToken");

        if (
          !sessionId ||
          savedAccess !== accessToken ||
          savedRefresh !== refreshToken ||
          savedRole !== "user" ||
          adminToken
        ) {

          setError(
            "Login session could not be retained. Please try again."
          );

          return;
        }

        // ====================================
        // SUCCESSFUL CUSTOMER LOGIN
        // ====================================

        setSuccess("Login successful");

        setEmail("");
        setOtp("");
        setStage("email");

        // Close modal or execute parent callback
        // only after successful session creation.

        if (typeof onSuccess === "function") {

          onSuccess();

        } else {

          onClose();

        }

      }

    } catch (err) {

      const responseData =
        err.response?.data;

      const status =
        err.response?.status;

      if (status === 429) {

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
          responseData?.message ||
          responseData?.detail ||
          responseData?.error;

        setError(

          typeof message === "string"

            ? message

            : stage === "email"

              ? "Error sending OTP. Please try again."

              : "Error verifying OTP. Please request a new OTP."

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

    if (requestInProgress.current) {
      return;
    }

    setStage("email");
    setOtp("");
    setError("");
    setSuccess("");

  };

  // ==========================================
  // REQUEST NEW OTP
  // ==========================================

  const handleResendOTP = async () => {

    if (requestInProgress.current) {
      return;
    }

    requestInProgress.current = true;

    setIsLoading(true);
    setError("");
    setSuccess("");
    setOtp("");

    try {

      const response = await axios.post(

        `${API}/api/auth/send-otp/`,

        {
          email: email.trim().toLowerCase(),
        },

        {
          timeout: 30000,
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
  // CLOSE ACCOUNT MODAL
  // ==========================================

  const handleClose = () => {

    if (requestInProgress.current) {
      return;
    }

    onClose();

  };

  // ==========================================
  // ACCOUNT LOGIN INTERFACE
  // ==========================================

  return (

    <div className="bg-black p-8 sm:p-12 w-full max-w-[500px] shadow-lg rounded-md text-white relative">

      {/* CLOSE BUTTON */}

      <button
        type="button"
        className="absolute top-4 right-4 disabled:opacity-50"
        onClick={handleClose}
        disabled={isLoading}
        aria-label="Close login"
      >

        <IoCloseOutline className="w-6 h-6 hover:text-red-400" />

      </button>

      {/* LOGIN TITLE */}

      <p className="m-4 text-center text-sm font-semibold">

        {stage === "email"

          ? "Please enter your Email ID"

          : "Please verify OTP"}

      </p>

      {/* EMAIL INFORMATION */}

      {stage === "otp" && (

        <p className="text-gray-400 text-sm text-center mb-4 break-all">

          Check your email for an OTP at

          <span className="block text-white mt-1">

            {email}

          </span>

        </p>

      )}

      {/* LOGIN FORM */}

      <form
        className="text-center"
        onSubmit={handleLogin}
      >

        {stage === "email" ? (

          <>

            {/* EMAIL INPUT */}

            <input
              type="email"
              placeholder="Enter your Email ID"
              className="border border-gray-800 bg-black w-full h-14 text-center rounded-md mb-2 outline-none focus:border-teal-500 disabled:opacity-50"
              value={email}
              onChange={(e) =>
                setEmail(e.target.value)
              }
              autoComplete="email"
              disabled={isLoading}
              required
            />

            {/* SEND OTP BUTTON */}

            <button
              type="submit"
              disabled={isLoading}
              className="bg-teal-500 hover:bg-teal-600 w-full h-14 rounded-md font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >

              {isLoading

                ? <Loading text="Sending OTP..." />

                : "Continue"}

            </button>

          </>

        ) : (

          <>

            {/* OTP INPUT */}

            <input
              type="text"
              placeholder="Enter 6-digit OTP"
              className="border border-gray-800 bg-black w-full h-14 text-center rounded-md outline-none focus:border-teal-500 tracking-widest disabled:opacity-50"
              value={otp}
              onChange={(e) => {

                setOtp(
                  e.target.value
                    .replace(/\D/g, "")
                    .slice(0, 6)
                );

              }}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              disabled={isLoading}
              required
            />

            {/* VERIFY OTP BUTTON */}

            <button
              type="submit"
              disabled={isLoading || otp.length !== 6}
              className="bg-teal-500 hover:bg-teal-600 w-full h-14 rounded-md mt-4 font-semibold disabled:opacity-50 disabled:cursor-not-allowed"
            >

              {isLoading

                ? <Loading text="Processing..." />

                : "Verify OTP"}

            </button>

            {/* ADDITIONAL OTP ACTIONS */}

            <div className="flex justify-between items-center mt-4 gap-3">

              <button
                type="button"
                disabled={isLoading}
                onClick={handleChangeEmail}
                className="text-gray-400 hover:text-white text-xs disabled:opacity-50"
              >

                Change Email

              </button>

              <button
                type="button"
                disabled={isLoading}
                onClick={handleResendOTP}
                className="text-teal-400 hover:text-teal-300 text-xs disabled:opacity-50"
              >

                Resend OTP

              </button>

            </div>

            <p className="text-gray-500 text-xs mt-4">

              OTP is valid for 5 minutes and one verification attempt.

            </p>

          </>

        )}

        {/* ERROR MESSAGE */}

        {error && (

          <p
            role="alert"
            className="text-red-500 text-xs mt-3"
          >

            {error}

          </p>

        )}

        {/* SUCCESS MESSAGE */}

        {success && (

          <p
            role="status"
            className="text-green-500 text-sm mt-3"
          >

            {success}

          </p>

        )}

      </form>

    </div>

  );

};

// ==========================================
// PROP VALIDATION
// ==========================================

Account.propTypes = {

  onClose: PropTypes.func.isRequired,

  onSuccess: PropTypes.func,

};

export default Account;
