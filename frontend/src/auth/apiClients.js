
import axios from "axios";

import { API_BASE } from "../Config";

import {
  readSession,
  clearSession,
  updateSessionTokens,
  validateTokenPair,
} from "./sessionStorage";

// ==========================================
// API CONFIGURATION
// ==========================================

const API_ORIGIN = new URL(API_BASE).origin;

const refreshRequests = new Map();

const publicEndpoints = [
  "/api/auth/login/",
  "/api/auth/admin-login/",
  "/api/auth/send-otp/",
  "/api/auth/verify-otp/",
  "/api/auth/token/refresh/",
];

// ==========================================
// REQUEST URL VALIDATION
// ==========================================

const getRequestUrl = (config) => {
  return new URL(
    config.url || "",
    config.baseURL || API_BASE
  );
};

const isPublicEndpoint = (config) => {
  const pathname = getRequestUrl(config)
    .pathname.replace(/\/+$/, "");

  return publicEndpoints.some(
    (endpoint) =>
      pathname === endpoint.replace(/\/+$/, "")
  );
};

// ==========================================
// REMOVE AUTHORIZATION HEADER
// ==========================================

const removeAuthorization = (config) => {
  config.headers = axios.AxiosHeaders.from(
    config.headers || {}
  );

  config.headers.delete("Authorization");
};

// ==========================================
// VERIFY SESSION IDENTITY
// ==========================================

const sameCredentials = (first, second) => {
  return Boolean(
    first &&
    second &&
    first.sessionId === second.sessionId &&
    first.accessToken === second.accessToken &&
    first.refreshToken === second.refreshToken
  );
};

// ==========================================
// INDEPENDENT TOKEN REFRESH
// ==========================================

const refreshAccessToken = async (
  type,
  sessionId
) => {
  const originalSession = readSession(type);

  if (
    !originalSession ||
    originalSession.sessionId !== sessionId
  ) {
    throw new Error(
      "Authentication session has changed"
    );
  }

  const requestKey = `${type}:${sessionId}`;

  if (refreshRequests.has(requestKey)) {
    return refreshRequests.get(requestKey);
  }

  const refreshPromise = (async () => {
    try {
      // Use raw Axios to prevent interceptor loops.

      const response = await axios.post(
        `${API_BASE.replace(/\/+$/, "")}/api/auth/token/refresh/`,
        {
          refresh: originalSession.refreshToken,
        },
        {
          timeout: 30000,
          headers: {
            "Content-Type": "application/json",
          },
        }
      );

      const accessToken = response.data?.access;

      const refreshToken =
        response.data?.refresh ||
        originalSession.refreshToken;

      if (
        !validateTokenPair(
          accessToken,
          refreshToken
        )
      ) {
        throw new Error(
          "Invalid refreshed authentication tokens"
        );
      }

      const currentSession = readSession(type);

      if (
        !currentSession ||
        currentSession.sessionId !== sessionId
      ) {
        throw new Error(
          "Account changed during token refresh"
        );
      }

      // Another tab may have refreshed this session.

      if (
        !sameCredentials(
          currentSession,
          originalSession
        )
      ) {
        return currentSession.accessToken;
      }

      // Update only the original account type.

      const updatedSession = updateSessionTokens(
        type,
        originalSession,
        accessToken,
        refreshToken
      );

      if (!updatedSession) {
        throw new Error(
          "Unable to update authentication session"
        );
      }

      return updatedSession.accessToken;

    } catch (error) {
      const currentSession = readSession(type);

      // Clear only the exact rejected session.

      if (
        error.response?.status === 401 &&
        error.response?.data?.code ===
          "token_not_valid" &&
        sameCredentials(
          currentSession,
          originalSession
        )
      ) {
        clearSession(type, sessionId);
      }

      // Never switch to the other account.
      // Never redirect a customer to admin login.

      throw error;

    } finally {
      refreshRequests.delete(requestKey);
    }
  })();

  refreshRequests.set(
    requestKey,
    refreshPromise
  );

  return refreshPromise;
};

// ==========================================
// CREATE INDEPENDENT AUTHENTICATED CLIENT
// ==========================================

const createAuthenticatedClient = (type) => {
  const client = axios.create({
    baseURL: API_BASE,
    timeout: 30000,
  });

  // ========================================
  // REQUEST INTERCEPTOR
  // ========================================

  client.interceptors.request.use(
    (config) => {
      const requestUrl = getRequestUrl(config);

      removeAuthorization(config);

      // Never send credentials to external websites.

      if (requestUrl.origin !== API_ORIGIN) {
        throw new Error(
          "External API request blocked"
        );
      }

      // Login and OTP requests do not need tokens.

      if (isPublicEndpoint(config)) {
        return config;
      }

      const session = readSession(type);

      // Prevent an old request from being retried
      // using a newly logged-in account.

      if (
        config._authSessionId &&
        session?.sessionId !== config._authSessionId
      ) {
        throw new Error(
          "Authentication session has changed"
        );
      }

      if (!session) {
        // Customer client also supports public
        // product browsing without authentication.

        if (type === "admin") {
          throw new Error(
            "Administrator login required"
          );
        }

        return config;
      }

      config.headers.set(
        "Authorization",
        `Bearer ${session.accessToken}`
      );

      config._authType = type;

      config._authSessionId =
        session.sessionId;

      config._authAccessToken =
        session.accessToken;

      return config;
    },

    (error) => Promise.reject(error)
  );

  // ========================================
  // RESPONSE INTERCEPTOR
  // ========================================

  client.interceptors.response.use(
    (response) => {
      const sessionId =
        response.config?._authSessionId;

      if (
        sessionId &&
        readSession(type)?.sessionId !== sessionId
      ) {
        return Promise.reject(
          new Error(
            "Response belongs to an expired session"
          )
        );
      }

      return response;
    },

    async (error) => {
      const originalRequest = error.config;

      if (
        !originalRequest ||
        error.response?.status !== 401 ||
        originalRequest._retry ||
        isPublicEndpoint(originalRequest)
      ) {
        return Promise.reject(error);
      }

      if (
        originalRequest._authType !== type ||
        !originalRequest._authSessionId
      ) {
        return Promise.reject(error);
      }

      const currentSession = readSession(type);

      if (
        !currentSession ||
        currentSession.sessionId !==
          originalRequest._authSessionId
      ) {
        return Promise.reject(error);
      }

      originalRequest._retry = true;

      try {
        let accessToken;

        // Reuse a token already refreshed by
        // another request or browser tab.

        if (
          currentSession.accessToken !==
          originalRequest._authAccessToken
        ) {
          accessToken =
            currentSession.accessToken;

        } else {
          accessToken =
            await refreshAccessToken(
              type,
              currentSession.sessionId
            );
        }

        const latestSession = readSession(type);

        if (
          !latestSession ||
          latestSession.sessionId !==
            originalRequest._authSessionId
        ) {
          throw new Error(
            "Account changed before request retry"
          );
        }

        originalRequest.headers =
          axios.AxiosHeaders.from(
            originalRequest.headers || {}
          );

        originalRequest.headers.set(
          "Authorization",
          `Bearer ${accessToken}`
        );

        return client(originalRequest);

      } catch (refreshError) {
        console.warn(
          `${type} authentication refresh failed`,
          refreshError.response?.status ||
            refreshError.code ||
            refreshError.message
        );

        return Promise.reject(refreshError);
      }
    }
  );

  return client;
};

// ==========================================
// CUSTOMER API CLIENT
// ==========================================

export const customerAxios =
  createAuthenticatedClient("customer");

// ==========================================
// ADMINISTRATOR API CLIENT
// ==========================================

export const adminAxios =
  createAuthenticatedClient("admin");

// ==========================================
// PUBLIC API CLIENT
// ==========================================

export const publicAxios = axios.create({
  baseURL: API_BASE,
  timeout: 30000,
});

publicAxios.interceptors.request.use(
  (config) => {
    removeAuthorization(config);

    if (
      getRequestUrl(config).origin !== API_ORIGIN
    ) {
      throw new Error(
        "External API request blocked"
      );
    }

    return config;
  }
);

export default customerAxios;
