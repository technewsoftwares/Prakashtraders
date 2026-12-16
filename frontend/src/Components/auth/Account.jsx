
import PropTypes from "prop-types";
import { useContext, useState, useRef } from "react";
import { IoCloseOutline } from "react-icons/io5";
import { ShopContext } from "../../Context/Context";
import Loading from "../Loading";

import { publicAxios } from "../../auth/apiClients";
import { readSession } from "../../auth/sessionStorage";

const Account = ({ onClose, onSuccess }) => {

  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [stage, setStage] = useState("email");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const requestInProgress = useRef(false);

  const { customerLogin } = useContext(ShopContext);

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

    if (
      !normalizedEmail ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)
    ) {
      setError("Please enter a valid email address.");
      return;
    }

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
            otp: otp.trim(),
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
        // VERIFY CUSTOMER ROLE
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
        // INDEPENDENT CUSTOMER SESSION
        // ====================================

        const loggedIn = await customerLogin(
          accessToken,
          refreshToken
        );

        if (loggedIn !== true) {
          setError(
            "Unable to establish login session. Please request a new OTP."
          );
          return;
        }

        // ====================================
        // CONFIRM CUSTOMER SESSION
        // ====================================

        const savedSession = readSession("customer");

        if (
          !savedSession ||
          savedSession.type !== "customer" ||
          !savedSession.sessionId ||
          savedSession.accessToken !== accessToken ||
          savedSession.refreshToken !== refreshToken
        ) {
          setError(
            "Customer session could not be retained."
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

        if (typeof onSuccess === "function") {
          onSuccess();
        } else {
          onClose();
        }

      }

    } catch (err) {

      const responseData = err.response?.data;
      const status = err.response?.status;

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
  // CLOSE MODAL
  // ==========================================

  const handleClose = () => {

    if (requestInProgress.current) return;

    onClose();

  };

  // ==========================================
  // ACCOUNT LOGIN INTERFACE
  // ==========================================

  return (

    <div className="bg-black p-8 sm:p-12 w-full max-w-[500px] shadow-lg rounded-md text-white relative">

      <button
        type="button"
        className="absolute top-4 right-4 disabled:opacity-50"
        onClick={handleClose}
        disabled={isLoading}
        aria-label="Close login"
      >
        <IoCloseOutline className="w-6 h-6 hover:text-red-400" />
      </button>

      <div className="text-center mb-8">

        <h2 className="text-2xl font-bold mb-3">
          Login / Register
        </h2>

        <p className="text-gray-400 text-sm">

          {stage === "email"
            ? "Enter your email address to continue"
            : `Enter the OTP sent to ${email}`}

        </p>

      </div>

      <form onSubmit={handleLogin}>

        {stage === "email" ? (

          <input
            type="email"
            placeholder="Enter your Email ID"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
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
            className="text-red-500 text-sm mt-3 text-center"
          >
            {error}
          </p>

        )}

        {success && (

          <p
            role="status"
            className="text-green-500 text-sm mt-3 text-center"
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

  );

};

Account.propTypes = {
  onClose: PropTypes.func.isRequired,
  onSuccess: PropTypes.func,
};

export default Account;
