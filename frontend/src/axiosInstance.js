
import axios from "axios";
import { API_BASE } from "./Config";

// ==========================================
// AXIOS INSTANCE
// ==========================================

const axiosInstance = axios.create({
  baseURL: API_BASE,
  timeout: 30000,
});

const API_ORIGIN = new URL(API_BASE).origin;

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
    if (typeof token !== "string") {
      return null;
    }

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

  const userId =
    payload?.user_id ?? payload?.sub;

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
    !session.sessionId ||
    !["user", "admin"].includes(session.role)
  ) {
    return false;
  }

  const accessPayload =
    decodeToken(session.accessToken);

  const refreshPayload =
    decodeToken(session.refreshToken);

  const accessUserId =
    getTokenUserId(session.accessToken);

  const refreshUserId =
    getTokenUserId(session.refreshToken);

  // Both tokens must belong to the same account

  if (
    !accessUserId ||
    !refreshUserId ||
    accessUserId !== refreshUserId
  ) {
    return false;
  }

  // Validate JWT token types

  if (
    accessPayload?.token_type !== "access" ||
    refreshPayload?.token_type !== "refresh"
  ) {
    return false;
  }

  // Validate administrator token consistency

  if (
    session.role === "admin" &&
    session.adminToken !== session.accessToken
  ) {
    return false;
  }

  // Customer sessions must not contain admin tokens

  if (
    session.role === "user" &&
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
// CHECK EXACT SESSION CREDENTIALS
// ==========================================

const hasSameCredentials = (session) => {
  const current = getSession();

  return (
    Boolean(session.sessionId) &&
    current.sessionId === session.sessionId &&
    current.accessToken === session.accessToken &&
    current.refreshToken === session.refreshToken &&
    current.role === session.role &&
    current.adminToken === session.adminToken
  );
};

// ==========================================
// CLEAR CONFIRMED INVALID SESSION
// ==========================================

const clearAuthSession = (session) => {

  // Never clear missing, changed or newer sessions

  if (!hasSameCredentials(session)) {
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

  const path = String(url)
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
// REMOVE AUTHORIZATION HEADER
// ==========================================

const removeAuthorization = (config) => {

  if (!config.headers) {
    return;
  }

  if (typeof config.headers.delete === "function") {

    config.headers.delete("Authorization");

  } else {

    delete config.headers.Authorization;
    delete config.headers.authorization;

  }
};

// ==========================================
// REFRESH ACCESS TOKEN
// ==========================================

const refreshAccessToken = (sessionId) => {

  const session = getSession();

  // Validate without deleting credentials

  if (
    !isSameSession(sessionId) ||
    !isValidSession(session)
  ) {
    return Promise.reject(
      new Error(
        "Invalid or changed authentication session"
      )
    );
  }

  // Reuse an existing refresh request for this session

  if (refreshRequests.has(sessionId)) {
    return refreshRequests.get(sessionId);
  }

  const originalRefreshToken =
    session.refreshToken;

  const originalUserId =
    getTokenUserId(session.accessToken);

  // Use raw Axios to avoid interceptor recursion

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

      // Validate refresh response

      if (
        typeof newAccessToken !== "string" ||
        !newAccessToken.trim() ||
        typeof newRefreshToken !== "string" ||
        !newRefreshToken.trim()
      ) {
        throw new Error(
          "Invalid token refresh response"
        );
      }

      // Prevent an old refresh request from
      // overwriting a newly logged-in account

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

      // Confirm refreshed token identity

      const newAccessUserId =
        getTokenUserId(newAccessToken);

      const newRefreshUserId =
        getTokenUserId(newRefreshToken);

      if (
        !originalUserId ||
        newAccessUserId !== originalUserId ||
        newRefreshUserId !== originalUserId
      ) {
        throw new Error(
          "Token identity mismatch detected"
        );
      }

      // Confirm token types

      if (
        decodeToken(newAccessToken)?.token_type !==
          "access" ||
        decodeToken(newRefreshToken)?.token_type !==
          "refresh"
      ) {
        throw new Error(
          "Invalid refreshed token types"
        );
      }

      // Another request or tab may have already
      // refreshed the same authentication session

      if (
        currentSession.accessToken !==
          session.accessToken &&
        isValidSession(currentSession)
      ) {
        return currentSession.accessToken;
      }

      // Final session validation before saving

      if (!hasSameCredentials(session)) {
        throw new Error(
          "Authentication session changed before saving"
        );
      }

      // ======================================
      // SAVE REFRESHED CREDENTIALS
      // ======================================

      localStorage.setItem(
        "access_token",
        newAccessToken
      );

      localStorage.setItem(
        "refresh_token",
        newRefreshToken
      );

      // Synchronize administrator token only
      // for an existing administrator session

      if (session.role === "admin") {

        localStorage.setItem(
          "adminToken",
          newAccessToken
        );

      } else {

        localStorage.removeItem("adminToken");

      }

      // Synchronize React Context

      window.dispatchEvent(
        new Event("auth:changed")
      );

      return newAccessToken;

    })

    .catch((error) => {

      const status =
        error.response?.status;

      const errorCode =
        error.response?.data?.code;

      // Clear credentials only when the backend
      // explicitly rejects this exact refresh token.
      //
      // Do not clear credentials for:
      // - Network failures
      // - Request timeouts
      // - Server errors
      // - Session validation errors
      // - Account switching
      // - Unexpected response formats

      if (
        status === 401 &&
        errorCode === "token_not_valid"
      ) {

        const cleared =
          clearAuthSession(session);

        if (cleared) {

          const loginPath =
            session.role === "admin"
              ? "/admin-login"
              : "/login";

          window.location.replace(loginPath);

        }
      }

      return Promise.reject(error);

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

    // Identify the destination of this request

    const target = new URL(
      config.url || "",
      config.baseURL || API_BASE
    );

    // Never send authentication credentials
    // to an external website or API

    if (target.origin !== API_ORIGIN) {

      removeAuthorization(config);

      config._authSessionId = null;
      config._authAccessToken = null;

      return config;

    }

    // Login and registration must not receive
    // credentials from an old account

    if (isPublicAuthRequest(target.pathname)) {

      removeAuthorization(config);

      config._authSessionId = null;
      config._authAccessToken = null;

      return config;

    }

    // Never retry a request using a different
    // account's authentication credentials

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

    // ======================================
    // ANONYMOUS REQUEST
    // ======================================

    if (!session.accessToken) {

      removeAuthorization(config);

      config._authSessionId = null;
      config._authAccessToken = null;

      return config;

    }

    // ======================================
    // VALIDATE AUTHENTICATION SESSION
    // ======================================

    if (!isValidSession(session)) {

      removeAuthorization(config);

      // IMPORTANT FIX:
      // Never delete authentication credentials
      // merely because validation fails.

      return Promise.reject(
        new Error(
          "Authentication session is inconsistent"
        )
      );

    }

    // ======================================
    // ATTACH CURRENT ACCOUNT TOKEN
    // ======================================

    config.headers.Authorization =
      `Bearer ${session.accessToken}`;

    // Remember the session associated with
    // this specific request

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

  // ========================================
  // SUCCESSFUL RESPONSE
  // ========================================

  (response) => {

    const sessionId =
      response.config?._authSessionId;

    // Do not return data belonging to
    // a previously authenticated account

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

  // ========================================
  // FAILED RESPONSE
  // ========================================

  async (error) => {

    const originalRequest = error.config;

    if (
      !error.response ||
      !originalRequest
    ) {
      return Promise.reject(error);
    }

    // Only handle authentication failures.
    // Do not refresh on HTTP 403, 404 or 500.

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

    // Anonymous requests must not trigger
    // authenticated token refresh

    if (!sessionId) {
      return Promise.reject(error);
    }

    // Ignore authentication errors from
    // previously logged-in accounts

    if (!isSameSession(sessionId)) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {

      const session = getSession();

      if (!isValidSession(session)) {

        // IMPORTANT:
        // Reject the request without clearing storage.

        return Promise.reject(
          new Error(
            "Authentication session is inconsistent"
          )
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
          await refreshAccessToken(sessionId);

      }

      // Final account-switch protection

      if (!isSameSession(sessionId)) {
        throw new Error(
          "Account changed before request retry"
        );
      }

      const currentSession = getSession();

      if (!isValidSession(currentSession)) {
        throw new Error(
          "Authentication session changed before retry"
        );
      }

      // ======================================
      // RETRY ORIGINAL REQUEST
      // ======================================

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

      // IMPORTANT FIX:
      // Do not automatically clear authentication
      // credentials when a refresh operation fails.

      console.warn(
        "Authentication refresh unsuccessful:",
        refreshError.response?.status ||
        refreshError.code ||
        "Session validation failed"
      );

      return Promise.reject(refreshError);

    }

  }

);

// ==========================================
// EXPORT AXIOS INSTANCE
// ==========================================

export default axiosInstance;
