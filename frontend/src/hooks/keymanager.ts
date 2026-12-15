"use client";

import { useCallback, useEffect, useState } from "react";

import { authorizedFetch } from "@/hooks/auth";
import { parseBackendErrorMessage } from "@/hooks/getresults";

export interface ApiKeyItem {
  key_id: string;
  user_id: string;
  name: string;
  key_prefix: string;
  is_active: boolean;
  expires_at: string | null;
  last_used_at: string | null;
  created_at: string | null;
  updated_at: string | null;
}

export interface CreatedApiKeyResponse extends ApiKeyItem {
  api_key: string;
}

export type ExpirationOption = "never" | "7" | "30" | "60" | "90";

export const EXPIRATION_OPTIONS: Array<{
  value: ExpirationOption;
  label: string;
}> = [
  { value: "never", label: "No Expiration" },
  { value: "7", label: "7 days" },
  { value: "30", label: "30 days" },
  { value: "60", label: "60 days" },
  { value: "90", label: "90 days" },
];

function getBackendBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_BACKEND_BASE_URL?.trim() ?? "";
  if (!raw) {
    throw new Error(
      "Missing NEXT_PUBLIC_BACKEND_BASE_URL in frontend/.env.local"
    );
  }
  return raw.replace(/\/+$/, "");
}

function buildExpirationPayload(option: ExpirationOption): {
  expires_at: string | null;
  no_expiration: boolean;
} {
  if (option === "never") {
    return { expires_at: null, no_expiration: true };
  }
  const days = Number(option);
  const target = new Date(Date.now() + days * 86_400_000);
  return {
    expires_at: target.toISOString().slice(0, 10),
    no_expiration: false,
  };
}

async function fetchUserApiKeys(): Promise<ApiKeyItem[]> {
  const baseUrl = getBackendBaseUrl();
  const res = await authorizedFetch(`${baseUrl}/api/v1/keys`, {
    method: "GET",
  });
  if (!res.ok) {
    throw new Error(await parseBackendErrorMessage(res));
  }
  const payload = (await res.json()) as { keys?: ApiKeyItem[] };
  return Array.isArray(payload.keys) ? payload.keys : [];
}

export function useApiKeys(isAuthenticated: boolean) {
  const [keys, setKeys] = useState<ApiKeyItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [hasLoaded, setHasLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshKeys = useCallback(async () => {
    if (!isAuthenticated) {
      setKeys([]);
      setError(null);
      setHasLoaded(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      const items = await fetchUserApiKeys();
      setKeys(items);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load API keys."
      );
    } finally {
      setIsLoading(false);
      setHasLoaded(true);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }
    let active = true;
    void fetchUserApiKeys()
      .then((items) => {
        if (active) {
          setKeys(items);
          setError(null);
          setHasLoaded(true);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load API keys."
          );
          setHasLoaded(true);
        }
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const createKey = useCallback(
    async (
      name: string,
      expiration: ExpirationOption
    ): Promise<CreatedApiKeyResponse> => {
      const baseUrl = getBackendBaseUrl();
      const { expires_at, no_expiration } = buildExpirationPayload(expiration);
      const res = await authorizedFetch(`${baseUrl}/api/v1/create_key`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: name.trim(),
          expires_at,
          no_expiration,
        }),
      });
      if (!res.ok) {
        throw new Error(await parseBackendErrorMessage(res));
      }
      const created = (await res.json()) as CreatedApiKeyResponse;
      const { api_key: _secret, ...keyRecord } = created;
      void _secret;
      setKeys((prev) => [keyRecord, ...prev]);
      return created;
    },
    []
  );

  const updateKeyName = useCallback(
    async (keyId: string, name: string): Promise<ApiKeyItem> => {
      const baseUrl = getBackendBaseUrl();
      const res = await authorizedFetch(`${baseUrl}/api/v1/update_key`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          key_id: keyId,
          name: name.trim(),
        }),
      });
      if (!res.ok) {
        throw new Error(await parseBackendErrorMessage(res));
      }
      const updated = (await res.json()) as ApiKeyItem;
      setKeys((prev) =>
        prev.map((item) => (item.key_id === updated.key_id ? updated : item))
      );
      return updated;
    },
    []
  );

  const deleteKey = useCallback(async (keyId: string): Promise<void> => {
    const baseUrl = getBackendBaseUrl();
    const res = await authorizedFetch(
      `${baseUrl}/api/v1/delete_key?key_id=${encodeURIComponent(keyId)}`,
      {
        method: "DELETE",
      }
    );
    if (!res.ok) {
      throw new Error(await parseBackendErrorMessage(res));
    }
    setKeys((prev) => prev.filter((item) => item.key_id !== keyId));
  }, []);

  const clearKeys = useCallback(() => {
    setKeys([]);
    setError(null);
    setHasLoaded(false);
  }, []);

  return {
    keys: isAuthenticated ? keys : [],
    isLoading: isAuthenticated && (isLoading || !hasLoaded),
    error: isAuthenticated ? error : null,
    refreshKeys,
    createKey,
    updateKeyName,
    deleteKey,
    clearKeys,
  };
}
