
import axios from "axios";
import { useContext, useState } from "react";
import { IoCloseOutline } from "react-icons/io5";
import { ShopContext } from "../../Context/Context";
import { useNavigate } from "react-router-dom";
import Loading from "../Loading";
import { API_BASE } from "../../Config";

const API = API_BASE;

const Login = () => {

  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [stage, setStage] = useState("email");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const { login } = useContext(ShopContext);

  const navigate = useNavigate();

  // ==========================================
  // CUSTOMER LOGIN
  // ==========================================

  const handleLogin = async (e) => {

    e.preventDefault();

    if (isLoading) return;

    setError("");

    const normalizedEmail =
      email.trim().toLowerCase();

    // ==========================================
    // EMAIL VALIDATION
    // ==========================================

    if (
      !normalizedEmail ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        normalizedEmail
      )
    ) {

      setError("Please enter a valid email address.");

      return;

    }

    // ==========================================
    // ADMIN ACCOUNT PROTECTION
    // ==========================================

    if (normalizedEmail === "admin@example.com") {

      setError(
        "Please use the separate administrator login page."
      );

      return;

    }

    setIsLoading(true);

    try {

      // ==========================================
      // STEP 1: SEND OTP
      // ==========================================

      if (stage === "email") {

        await axios.post(
          `${API}/api/auth/send-otp/`,
          {
            email: normalizedEmail,
          },
          {
            timeout: 30000,
          }
        );

        setEmail(normalizedEmail);
        setStage("otp");
        setOtp("");

        return;

      }

      // ==========================================
      // STEP 2: VERIFY OTP
      // ==========================================

      if (stage === "otp") {

        const enteredOtp = otp.trim();

        if (!enteredOtp) {

          setError("Please enter the OTP.");

          return;

        }

        const response = await axios.post(
          `${API}/api/auth/verify-otp/`,
          {
            email: normalizedEmail,
            otp: enteredOtp,
          },
          {
            timeout: 30000,
          }
        );

        const data = response.data;

        // Validate OTP verification result

        if (data?.success !== true) {

          setError(
            data?.message ||
            "Invalid OTP. Please try again."
          );

          return;

        }

        // ==========================================
        // VALIDATE CUSTOMER TOKENS
        // ==========================================

        const access = data.access;
        const refresh = data.refresh;

        if (
          typeof access !== "string" ||
          !access.trim() ||
          typeof refresh !== "string" ||
          !refresh.trim()
        ) {

          setError(
            "Login session was not received correctly. Please try again."
          );

          return;

        }

        // Reject explicitly identified admin accounts

        if (
          data.role === "admin" ||
          data.is_staff === true ||
          data.is_superuser === true ||
          data.user?.is_staff === true ||
          data.user?.is_superuser === true
        ) {

          setError(
            "Administrator accounts must use the admin login page."
          );

          return;

        }

        // ==========================================
        // CENTRALIZED CUSTOMER SESSION
        // ==========================================

        const loggedIn = login(
          access,
          refresh,
          "user"
        );

        if (loggedIn !== true) {

          setError(
            "Unable to establish a secure login session."
          );

          return;

        }

        setOtp("");

        navigate("/", {
          replace: true,
        });

      }

    } catch (err) {

      setError(
        err.response?.data?.message ||
        err.response?.data?.error ||
        err.response?.data?.detail ||
        (
          stage === "email"
            ? "Unable to send OTP. Please try again."
            : "Unable to verify OTP. Please try again."
        )
      );

    } finally {

      setIsLoading(false);

    }

  };

  // ==========================================
  // CHANGE EMAIL
  // ==========================================

  const handleChangeEmail = () => {

    if (isLoading) return;

    setStage("email");
    setOtp("");
    setError("");

  };

  // ==========================================
  // CLOSE LOGIN
  // ==========================================

  const handleClose = () => {

    if (isLoading) return;

    navigate("/");

  };

  // ==========================================
  // LOGIN INTERFACE
  // ==========================================

  return (

    <div className="fixed inset-0 flex items-center justify-center bg-gray-900 bg-opacity-40 z-50 px-4">

      <div className="bg-black text-white p-8 sm:p-12 w-full max-w-[500px] shadow-lg">

        {/* CLOSE BUTTON */}

        <button
          type="button"
          disabled={isLoading}
          onClick={handleClose}
          className="float-right disabled:opacity-50"
          aria-label="Close login"
        >

          <IoCloseOutline className="w-6 h-6" />

        </button>

        {/* LOGIN TITLE */}

        <div className="text-center mb-6">

          <h2 className="text-xl font-semibold">

            {stage === "email"
              ? "Please enter your Email ID"
              : "Verify your Email ID"}

          </h2>

          {stage === "otp" && (

            <p className="text-sm text-gray-400 mt-3 break-all">

              OTP sent to {email}

            </p>

          )}

        </div>

        {/* LOGIN FORM */}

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
              placeholder="Enter OTP"
              value={otp}
              onChange={(e) =>
                setOtp(e.target.value)
              }
              disabled={isLoading}
              autoComplete="one-time-code"
              inputMode="numeric"
              required
              className="w-full h-14 text-center text-white bg-black border border-gray-800 outline-none focus:border-teal-500"
            />

          )}

          {/* CONTINUE BUTTON */}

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

          {/* CHANGE EMAIL BUTTON */}

          {stage === "otp" && (

            <button
              type="button"
              disabled={isLoading}
              onClick={handleChangeEmail}
              className="w-full text-center text-sm text-teal-400 mt-4 hover:text-teal-300"
            >

              Change Email Address

            </button>

          )}

          {/* ERROR MESSAGE */}

          {error && (

            <p
              role="alert"
              className="text-red-500 text-sm mt-4 text-center"
            >

              {error}

            </p>

          )}

        </form>

      </div>

    </div>

  );

};

export default Login;
