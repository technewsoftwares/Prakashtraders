
import axios from "axios";
import { API_BASE } from "./Config";

// ==========================================
// AXIOS INSTANCE
// ==========================================

const axiosInstance = axios.create({
  baseURL: API_BASE,
  headers: {
    "Content-Type": "application/json",
  },
  timeout: 30000,
});

// ==========================================
// AUTHENTICATION STORAGE
// ==========================================

const AUTH_KEYS = [
  "access_token",
  "refresh_token",
  "adminToken",
  "role",
  "auth_session_id",
];

// Separate refresh requests by login session

const refreshRequests = new Map();

// ==========================================
// GET CURRENT SESSION
// ==========================================

const getSession = () => ({
  accessToken: localStorage.getItem("access_token"),
  refreshToken: localStorage.getItem("refresh_token"),
  adminToken: localStorage.getItem("adminToken"),
  role: localStorage.getItem("role"),
  sessionId: localStorage.getItem("auth_session_id"),
});

// ==========================================
// DECODE JWT PAYLOAD
// ==========================================

const decodeToken = (token) => {
  try {
    const parts = token.split(".");

    if (parts.length !== 3) {
      return null;
    }

    const base64 = parts[1]
      .replace(/-/g, "+")
      .replace(/_/g, "/");

    const padded = base64.padEnd(
      Math.ceil(base64.length / 4) * 4,
      "="
    );

    return JSON.parse(atob(padded));

  } catch {
    return null;
  }
};

// ==========================================
// GET TOKEN USER ID
// ==========================================

const getTokenUserId = (token) => {

  const payload = decodeToken(token);

  const userId = payload?.user_id ?? payload?.sub;

  return userId == null
    ? null
    : String(userId);

};

// ==========================================
// SESSION VALIDATION
// ==========================================

const isValidSession = (session) => {

  if (
    !session.accessToken ||
    !session.refreshToken ||
    !session.role ||
    !session.sessionId
  ) {
    return false;
  }

  const accessUserId = getTokenUserId(
    session.accessToken
  );

  const refreshUserId = getTokenUserId(
    session.refreshToken
  );

  // Access and refresh tokens must belong
  // to the same user

  if (
    !accessUserId ||
    !refreshUserId ||
    accessUserId !== refreshUserId
  ) {
    return false;
  }

  // Validate admin token consistency

  if (
    session.role === "admin" &&
    session.adminToken !== session.accessToken
  ) {
    return false;
  }

  // Customers must never retain admin tokens

  if (
    session.role !== "admin" &&
    session.adminToken
  ) {
    return false;
  }

  return true;

};

// ==========================================
// CHECK WHETHER SESSION HAS CHANGED
// ==========================================

const isSameSession = (sessionId) => {

  return (
    Boolean(sessionId) &&
    localStorage.getItem("auth_session_id") ===
      sessionId
  );

};

// ==========================================
// CLEAR AUTHENTICATION
// ==========================================

const clearAuthSession = (sessionId) => {

  // Never clear a newly logged-in account
  // because an older request failed

  if (
    sessionId &&
    !isSameSession(sessionId)
  ) {
    return false;
  }

  AUTH_KEYS.forEach((key) => {
    localStorage.removeItem(key);
  });

  window.dispatchEvent(
    new Event("auth:changed")
  );

  return true;

};

// ==========================================
// IDENTIFY PUBLIC AUTH ENDPOINTS
// ==========================================

const isPublicAuthRequest = (url = "") => {

  const path = url
    .split("?")[0]
    .replace(/\/+$/, "");

  const publicEndpoints = [
    "/api/auth/login",
    "/api/auth/admin-login",
    "/api/auth/register",
    "/api/auth/signup",
    "/api/auth/token",
    "/api/auth/token/refresh",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
    "/api/auth/verify-otp",
    "/api/auth/send-otp",
  ];

  return publicEndpoints.some(
    (endpoint) => path.endsWith(endpoint)
  );

};

// ==========================================
// REFRESH ACCESS TOKEN
// ==========================================

const refreshAccessToken = async (sessionId) => {

  const session = getSession();

  if (
    !isSameSession(sessionId) ||
    !isValidSession(session)
  ) {
    throw new Error(
      "Invalid or changed authentication session"
    );
  }

  // Reuse refresh only for the same session

  if (refreshRequests.has(sessionId)) {
    return refreshRequests.get(sessionId);
  }

  const originalRefreshToken =
    session.refreshToken;

  const originalUserId = getTokenUserId(
    session.accessToken
  );

  const refreshPromise = axios
    .post(
      `${API_BASE}/api/auth/token/refresh/`,
      {
        refresh: originalRefreshToken,
      },
      {
        timeout: 30000,
        headers: {
          "Content-Type": "application/json",
        },
      }
    )
    .then((response) => {

      const newAccessToken =
        response.data?.access;

      const newRefreshToken =
        response.data?.refresh ||
        originalRefreshToken;

      if (
        typeof newAccessToken !== "string" ||
        !newAccessToken
      ) {
        throw new Error(
          "No access token returned"
        );
      }

      // Prevent an old refresh request
      // from overwriting a new account

      if (!isSameSession(sessionId)) {
        throw new Error(
          "Account changed during token refresh"
        );
      }

      const currentSession = getSession();

      if (
        currentSession.refreshToken !==
          originalRefreshToken ||
        currentSession.role !== session.role
      ) {
        throw new Error(
          "Authentication credentials changed"
        );
      }

      // Confirm the refreshed token belongs
      // to the original account

      const newAccessUserId = getTokenUserId(
        newAccessToken
      );

      const newRefreshUserId = getTokenUserId(
        newRefreshToken
      );

      if (
        !originalUserId ||
        newAccessUserId !== originalUserId ||
        newRefreshUserId !== originalUserId
      ) {
        throw new Error(
          "Token identity mismatch detected"
        );
      }

      // Save refreshed credentials

      localStorage.setItem(
        "access_token",
        newAccessToken
      );

      localStorage.setItem(
        "refresh_token",
        newRefreshToken
      );

      // Synchronize admin token only
      // for an existing admin session

      if (session.role === "admin") {

        localStorage.setItem(
          "adminToken",
          newAccessToken
        );

      } else {

        localStorage.removeItem(
          "adminToken"
        );

      }

      // Synchronize React Context

      window.dispatchEvent(
        new Event("auth:changed")
      );

      return newAccessToken;

    })
    .finally(() => {

      refreshRequests.delete(sessionId);

    });

  refreshRequests.set(
    sessionId,
    refreshPromise
  );

  return refreshPromise;

};

// ==========================================
// REQUEST INTERCEPTOR
// ==========================================

axiosInstance.interceptors.request.use(

  (config) => {

    config.headers = config.headers || {};

    // Login and registration must not
    // receive credentials from an old account

    if (isPublicAuthRequest(config.url)) {

      delete config.headers.Authorization;
      delete config.headers.authorization;

      config._authSessionId = null;

      return config;

    }

    // Never retry a request using a
    // different account's credentials

    if (
      config._authSessionId &&
      !isSameSession(config._authSessionId)
    ) {
      return Promise.reject(
        new Error(
          "Request cancelled because account changed"
        )
      );
    }

    const session = getSession();

    // No authenticated session

    if (!session.accessToken) {

      delete config.headers.Authorization;
      delete config.headers.authorization;

      config._authSessionId = null;

      return config;

    }

    // Reject inconsistent credentials

    if (!isValidSession(session)) {

      clearAuthSession(session.sessionId);

      return Promise.reject(
        new Error(
          "Invalid session. Please login again."
        )
      );

    }

    // Attach the current account's token

    config.headers.Authorization =
      `Bearer ${session.accessToken}`;

    // Remember the identity of this request

    config._authSessionId =
      session.sessionId;

    config._authAccessToken =
      session.accessToken;

    return config;

  },

  (error) => Promise.reject(error)

);

// ==========================================
// RESPONSE INTERCEPTOR
// ==========================================

axiosInstance.interceptors.response.use(

  (response) => {

    const sessionId =
      response.config?._authSessionId;

    // Do not return old account data
    // after switching accounts

    if (
      sessionId &&
      !isSameSession(sessionId)
    ) {
      return Promise.reject(
        new Error(
          "Response ignored because account changed"
        )
      );
    }

    return response;

  },

  async (error) => {

    const originalRequest = error.config;

    if (
      !error.response ||
      !originalRequest
    ) {
      return Promise.reject(error);
    }

    // Only handle expired or invalid
    // authentication responses

    if (error.response.status !== 401) {
      return Promise.reject(error);
    }

    // Never refresh during login or signup

    if (
      isPublicAuthRequest(
        originalRequest.url
      )
    ) {
      return Promise.reject(error);
    }

    // Never retry the same request twice

    if (originalRequest._retry) {
      return Promise.reject(error);
    }

    const sessionId =
      originalRequest._authSessionId;

    // Anonymous requests must not
    // trigger an authenticated refresh

    if (!sessionId) {
      return Promise.reject(error);
    }

    // Ignore errors from previous accounts

    if (!isSameSession(sessionId)) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {

      const session = getSession();

      if (!isValidSession(session)) {
        throw new Error(
          "Invalid authentication session"
        );
      }

      let newAccessToken;

      // Another request may have already
      // refreshed the current access token

      if (
        session.accessToken !==
        originalRequest._authAccessToken
      ) {

        newAccessToken =
          session.accessToken;

      } else {

        newAccessToken =
          await refreshAccessToken(
            sessionId
          );

      }

      // Final account-switch protection

      if (!isSameSession(sessionId)) {
        throw new Error(
          "Account changed before request retry"
        );
      }

      originalRequest.headers =
        originalRequest.headers || {};

      originalRequest.headers.Authorization =
        `Bearer ${newAccessToken}`;

      originalRequest._authSessionId =
        sessionId;

      return axiosInstance(
        originalRequest
      );

    } catch (refreshError) {

      console.error(
        "Authentication refresh failed:",
        refreshError.message
      );

      // An older request must never log
      // out a newly authenticated account

      if (!isSameSession(sessionId)) {
        return Promise.reject(refreshError);
      }

      // Preserve the session during temporary
      // network or server failures

      const status =
        refreshError.response?.status;

      if (
        refreshError.code === "ECONNABORTED" ||
        refreshError.code === "ERR_NETWORK" ||
        status >= 500
      ) {
        return Promise.reject(refreshError);
      }

      const currentRole =
        localStorage.getItem("role");

      const cleared =
        clearAuthSession(sessionId);

      if (cleared) {

        const loginPath =
          currentRole === "admin"
            ? "/admin-login"
            : "/login";

        window.location.replace(
          loginPath
        );

      }

      return Promise.reject(
        refreshError
      );

    }

  }

);

export default axiosInstance;
