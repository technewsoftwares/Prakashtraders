
const SESSION_KEYS = {
  customer: "pt_customer_session_v2",
  admin: "pt_admin_session_v2",
};

const LEGACY_KEYS = [
  "access_token",
  "refresh_token",
  "adminToken",
  "role",
  "auth_session_id",
];

export const AUTH_EVENT = "pt:auth-changed";

const getKey = (type) => {
  if (!Object.hasOwn(SESSION_KEYS, type)) {
    throw new Error("Invalid authentication type");
  }

  return SESSION_KEYS[type];
};

export const decodeToken = (token) => {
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

export const validateTokenPair = (
  accessToken,
  refreshToken
) => {
  const access = decodeToken(accessToken);
  const refresh = decodeToken(refreshToken);

  if (!access || !refresh) {
    return false;
  }

  const accessUser =
    access.user_id ?? access.sub;

  const refreshUser =
    refresh.user_id ?? refresh.sub;

  return (
    accessUser != null &&
    refreshUser != null &&
    String(accessUser) === String(refreshUser) &&
    access.token_type === "access" &&
    refresh.token_type === "refresh"
  );
};

const notify = (type) => {
  window.dispatchEvent(
    new CustomEvent(AUTH_EVENT, {
      detail: { type },
    })
  );
};

// READ A SPECIFIC SESSION

export const readSession = (type) => {
  try {
    const raw = localStorage.getItem(
      getKey(type)
    );

    if (!raw) return null;

    const session = JSON.parse(raw);

    if (
      !session ||
      session.type !== type ||
      typeof session.sessionId !== "string" ||
      !session.sessionId ||
      !validateTokenPair(
        session.accessToken,
        session.refreshToken
      )
    ) {
      return null;
    }

    return session;
  } catch {
    return null;
  }
};

// CREATE A NEW SESSION

export const saveSession = (
  type,
  accessToken,
  refreshToken
) => {
  const key = getKey(type);

  if (
    !validateTokenPair(
      accessToken,
      refreshToken
    )
  ) {
    throw new Error(
      "Invalid authentication token pair"
    );
  }

  const session = {
    type,
    sessionId: crypto.randomUUID(),
    accessToken,
    refreshToken,
  };

  localStorage.setItem(
    key,
    JSON.stringify(session)
  );

  notify(type);

  return session;
};

// CHECK WHETHER A SESSION IS STILL CURRENT

export const isCurrentSession = (
  type,
  sessionId
) => {
  const current = readSession(type);

  return Boolean(
    current &&
    current.sessionId === sessionId
  );
};

// UPDATE ONLY THE MATCHING SESSION

export const updateSessionTokens = (
  type,
  expectedSession,
  accessToken,
  refreshToken
) => {
  const current = readSession(type);

  if (
    !current ||
    !expectedSession ||
    current.sessionId !== expectedSession.sessionId ||
    current.accessToken !== expectedSession.accessToken ||
    current.refreshToken !== expectedSession.refreshToken
  ) {
    return null;
  }

  if (
    !validateTokenPair(
      accessToken,
      refreshToken
    )
  ) {
    return null;
  }

  const oldToken = decodeToken(
    current.accessToken
  );

  const newToken = decodeToken(accessToken);

  const oldUser =
    oldToken?.user_id ?? oldToken?.sub;

  const newUser =
    newToken?.user_id ?? newToken?.sub;

  if (
    oldUser == null ||
    newUser == null ||
    String(oldUser) !== String(newUser)
  ) {
    return null;
  }

  const updated = {
    ...current,
    accessToken,
    refreshToken,
  };

  localStorage.setItem(
    getKey(type),
    JSON.stringify(updated)
  );

  notify(type);

  return updated;
};

// LOGOUT ONLY THE REQUESTED ACCOUNT TYPE

export const clearSession = (
  type,
  expectedSessionId = null
) => {
  const current = readSession(type);

  if (
    expectedSessionId !== null &&
    current?.sessionId !== expectedSessionId
  ) {
    return false;
  }

  localStorage.removeItem(getKey(type));

  notify(type);

  return true;
};

// REMOVE OBSOLETE SHARED CREDENTIALS

export const clearLegacyAuthentication = () => {
  LEGACY_KEYS.forEach((key) => {
    localStorage.removeItem(key);
  });
};

// IDENTIFY AUTHENTICATION STORAGE EVENTS

export const isAuthStorageKey = (key) => {
  return (
    key === null ||
    Object.values(SESSION_KEYS).includes(key)
  );
};

// CUSTOMER SESSION HELPERS

export const getCustomerSession = () =>
  readSession("customer");

export const getCustomerToken = () =>
  getCustomerSession()?.accessToken || null;

// ADMIN SESSION HELPERS

export const getAdminSession = () =>
  readSession("admin");

export const getAdminToken = () =>
  getAdminSession()?.accessToken || null;
