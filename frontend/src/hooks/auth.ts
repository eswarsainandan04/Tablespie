"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

import { parseBackendErrorMessage } from "@/hooks/getresults";

export const ACCESS_TOKEN_STORAGE_KEY = "tablespie_access_token";
export const REFRESH_TOKEN_STORAGE_KEY = "tablespie_refresh_token";
export const USER_STORAGE_KEY = "tablespie_auth_user";

const AUTH_STATE_EVENT = "tablespie-auth-state-changed";
const TOKEN_REFRESH_SKEW_SECONDS = 30;

export interface AuthUser {
  user_id: string;
  name: string;
  email: string;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface AuthTokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: AuthUser;
}

export interface RefreshTokenResponse {
  access_token: string;
  token_type: string;
  expires_in: number;
  user?: AuthUser;
}

interface AuthSnapshot {
  isAuthenticated: boolean;
  user: AuthUser | null;
  isExpiredRefresh: boolean;
}

const SERVER_SNAPSHOT: AuthSnapshot = {
  isAuthenticated: false,
  user: null,
  isExpiredRefresh: false,
};

let cachedRawSnapshotKey: string | null = null;
let cachedSnapshotValue: AuthSnapshot = SERVER_SNAPSHOT;

let inflightRefreshPromise: Promise<string | null> | null = null;
let inflightProfilePromise: Promise<AuthUser | null> | null = null;

function getBackendBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_BACKEND_BASE_URL?.trim() ?? "";
  if (!raw) {
    throw new Error(
      "Missing NEXT_PUBLIC_BACKEND_BASE_URL in frontend/.env.local"
    );
  }
  return raw.replace(/\/+$/, "");
}

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof localStorage !== "undefined";
}

function emitAuthStateChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(AUTH_STATE_EVENT));
  }
}

export function getStoredAccessToken(): string | null {
  if (!isBrowser()) {
    return null;
  }
  return localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY);
}

export function getStoredRefreshToken(): string | null {
  if (!isBrowser()) {
    return null;
  }
  return localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
}

export function getStoredAuthUser(): AuthUser | null {
  if (!isBrowser()) {
    return null;
  }
  const raw = localStorage.getItem(USER_STORAGE_KEY);
  if (!raw) {
    return null;
  }
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function saveAuthSession(payload: AuthTokenResponse): void {
  if (!isBrowser()) {
    return;
  }
  localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, payload.access_token);
  localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, payload.refresh_token);
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(payload.user));
  emitAuthStateChanged();
}

export function saveAccessToken(accessToken: string, user?: AuthUser): void {
  if (!isBrowser()) {
    return;
  }
  localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, accessToken);
  if (user) {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  }
  emitAuthStateChanged();
}

export function saveAuthUser(user: AuthUser): void {
  if (!isBrowser()) {
    return;
  }
  localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  emitAuthStateChanged();
}

export function clearAuthSession(): void {
  if (!isBrowser()) {
    return;
  }
  localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
  localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
  localStorage.removeItem(USER_STORAGE_KEY);
  emitAuthStateChanged();
}

function decodeJwtPayload(
  token: string
): { user_id?: string; exp?: number } | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) {
      return null;
    }
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, "+").replace(/_/g, "/");
    const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
    return JSON.parse(atob(padded)) as { user_id?: string; exp?: number };
  } catch {
    return null;
  }
}

/**
 * Decode JWT exp claim client-side without verifying signature (for expiry checks only).
 */
export function getJwtExpirationMs(token: string): number | null {
  const decoded = decodeJwtPayload(token);
  if (!decoded || typeof decoded.exp !== "number") {
    return null;
  }
  return decoded.exp * 1000;
}

export function getJwtUserId(token: string | null): string | null {
  if (!token) {
    return null;
  }
  const decoded = decodeJwtPayload(token);
  return decoded?.user_id ? String(decoded.user_id) : null;
}

export function isTokenExpiredOrExpiring(
  token: string | null,
  skewSeconds = TOKEN_REFRESH_SKEW_SECONDS
): boolean {
  if (!token) {
    return true;
  }
  const expMs = getJwtExpirationMs(token);
  if (expMs === null) {
    return true;
  }
  return Date.now() + skewSeconds * 1000 >= expMs;
}

function getClientAuthSnapshot(): AuthSnapshot {
  if (!isBrowser()) {
    return SERVER_SNAPSHOT;
  }

  const refreshToken = localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
  const rawUser = localStorage.getItem(USER_STORAGE_KEY);
  const key = `${refreshToken ?? ""}\u0000${rawUser ?? ""}`;
  if (key === cachedRawSnapshotKey) {
    return cachedSnapshotValue;
  }

  const hasRefresh = Boolean(refreshToken);
  const isExpiredRefresh =
    hasRefresh && isTokenExpiredOrExpiring(refreshToken, 0);
  const validRefresh = hasRefresh && !isExpiredRefresh;

  let parsedUser: AuthUser | null = null;
  if (validRefresh && rawUser) {
    try {
      parsedUser = JSON.parse(rawUser) as AuthUser;
    } catch {
      parsedUser = null;
    }
  }

  cachedRawSnapshotKey = key;
  cachedSnapshotValue = {
    isAuthenticated: validRefresh,
    user: parsedUser,
    isExpiredRefresh,
  };
  return cachedSnapshotValue;
}

function getServerAuthSnapshot(): AuthSnapshot {
  return SERVER_SNAPSHOT;
}

function subscribeAuthStore(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handleVisibility = () => {
    if (typeof document === "undefined" || document.visibilityState === "visible") {
      callback();
    }
  };
  window.addEventListener(AUTH_STATE_EVENT, callback);
  window.addEventListener("storage", callback);
  window.addEventListener("pageshow", callback);
  window.addEventListener("focus", callback);
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibility);
    document.addEventListener("prerenderingchange", callback);
  }
  return () => {
    window.removeEventListener(AUTH_STATE_EVENT, callback);
    window.removeEventListener("storage", callback);
    window.removeEventListener("pageshow", callback);
    window.removeEventListener("focus", callback);
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibility);
      document.removeEventListener("prerenderingchange", callback);
    }
  };
}

/**
 * Use refresh_token from browser storage to regenerate access_token and refresh profile.
 */
export async function regenerateAccessToken(): Promise<string | null> {
  if (inflightRefreshPromise) {
    return inflightRefreshPromise;
  }

  inflightRefreshPromise = (async () => {
    const refreshToken = getStoredRefreshToken();
    if (!refreshToken) {
      return null;
    }

    if (isTokenExpiredOrExpiring(refreshToken, 0)) {
      clearAuthSession();
      return null;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10000);

    try {
      const baseUrl = getBackendBaseUrl();
      const res = await fetch(`${baseUrl}/api/v1/refresh`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ refresh_token: refreshToken }),
        signal: controller.signal,
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          clearAuthSession();
        }
        return null;
      }

      const data = (await res.json()) as RefreshTokenResponse;
      if (!data.access_token) {
        return null;
      }
      saveAccessToken(data.access_token, data.user);
      return data.access_token;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timeoutId);
    }
  })().finally(() => {
    // Runs for every outcome, including the early returns above.
    inflightRefreshPromise = null;
  });

  return inflightRefreshPromise;
}

/**
 * Fetch user profile via /api/v1/profile using user_id inside refresh_token.
 */
export async function loadProfileFromRefreshToken(): Promise<AuthUser | null> {
  if (inflightProfilePromise) {
    return inflightProfilePromise;
  }

  inflightProfilePromise = (async () => {
    const refreshToken = getStoredRefreshToken();
    if (!refreshToken || isTokenExpiredOrExpiring(refreshToken, 0)) {
      return null;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 10000);

    try {
      const baseUrl = getBackendBaseUrl();
      const res = await fetch(`${baseUrl}/api/v1/profile`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ refresh_token: refreshToken }),
        signal: controller.signal,
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          clearAuthSession();
        }
        return null;
      }

      const data = (await res.json()) as { user?: AuthUser };
      if (!data.user) {
        return null;
      }
      saveAuthUser(data.user);
      return data.user;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timeoutId);
    }
  })().finally(() => {
    // Runs for every outcome, including the early returns above.
    inflightProfilePromise = null;
  });

  return inflightProfilePromise;
}

/**
 * Return a usable access token, refreshing automatically from browser refresh_token if expired.
 */
export async function ensureValidAccessToken(): Promise<string | null> {
  const refreshToken = getStoredRefreshToken();
  if (!refreshToken) {
    return null;
  }

  const accessToken = getStoredAccessToken();
  if (accessToken && !isTokenExpiredOrExpiring(accessToken)) {
    return accessToken;
  }

  return regenerateAccessToken();
}

function missingAccessTokenError(): Error {
  // A refresh token that is still stored means the refresh failed temporarily.
  return new Error(
    getStoredRefreshToken()
      ? "Couldn't reach the server. Please try again."
      : "Please login to continue."
  );
}

/**
 * Perform a protected API fetch with Bearer access_token and automatic refresh-retry on 401.
 */
export async function authorizedFetch(
  input: string,
  init: RequestInit = {}
): Promise<Response> {
  let accessToken = await ensureValidAccessToken();
  if (!accessToken) {
    throw missingAccessTokenError();
  }

  const buildInit = (token: string): RequestInit => {
    const headers = new Headers(init.headers ?? {});
    headers.set("Authorization", `Bearer ${token}`);
    return {
      ...init,
      headers,
    };
  };

  let response = await fetch(input, buildInit(accessToken));
  if (response.status === 401) {
    const refreshed = await regenerateAccessToken();
    if (refreshed) {
      accessToken = refreshed;
      response = await fetch(input, buildInit(accessToken));
    } else if (getStoredRefreshToken()) {
      throw missingAccessTokenError();
    }
  }

  return response;
}

export async function userLogin(
  email: string,
  password: string
): Promise<AuthTokenResponse> {
  const baseUrl = getBackendBaseUrl();
  const res = await fetch(`${baseUrl}/api/v1/login`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: email.trim(),
      password,
    }),
  });

  if (!res.ok) {
    throw new Error(await parseBackendErrorMessage(res));
  }

  const payload = (await res.json()) as AuthTokenResponse;
  saveAuthSession(payload);
  return payload;
}

export async function userSignup(
  name: string,
  email: string,
  password: string
): Promise<AuthTokenResponse> {
  const baseUrl = getBackendBaseUrl();
  const res = await fetch(`${baseUrl}/api/v1/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      name: name.trim(),
      email: email.trim(),
      password,
    }),
  });

  if (!res.ok) {
    throw new Error(await parseBackendErrorMessage(res));
  }

  const payload = (await res.json()) as AuthTokenResponse;
  saveAuthSession(payload);
  return payload;
}

export function useAuth() {
  const snapshot = useSyncExternalStore(
    subscribeAuthStore,
    getClientAuthSnapshot,
    getServerAuthSnapshot
  );

  useEffect(() => {
    if (snapshot.isExpiredRefresh) {
      clearAuthSession();
      return;
    }

    if (!snapshot.isAuthenticated) {
      return;
    }

    const accessToken = getStoredAccessToken();
    const needsAccessRefresh =
      !accessToken || isTokenExpiredOrExpiring(accessToken);

    if (needsAccessRefresh) {
      void regenerateAccessToken();
    } else if (!snapshot.user) {
      void loadProfileFromRefreshToken();
    }
  }, [snapshot.isAuthenticated, snapshot.isExpiredRefresh, snapshot.user]);

  useEffect(() => {
    const refreshIfStale = () => {
      if (document.visibilityState === "visible") {
        void ensureValidAccessToken();
      }
    };
    window.addEventListener("focus", refreshIfStale);
    document.addEventListener("visibilitychange", refreshIfStale);
    return () => {
      window.removeEventListener("focus", refreshIfStale);
      document.removeEventListener("visibilitychange", refreshIfStale);
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    return userLogin(email, password);
  }, []);

  const signup = useCallback(
    async (name: string, email: string, password: string) => {
      return userSignup(name, email, password);
    },
    []
  );

  const logout = useCallback(() => {
    clearAuthSession();
  }, []);

  return {
    user: snapshot.user,
    isAuthenticated: snapshot.isAuthenticated,
    login,
    signup,
    logout,
    refreshAccessToken: regenerateAccessToken,
  };
}