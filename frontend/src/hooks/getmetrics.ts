"use client";

import { useCallback, useEffect, useState } from "react";

import { authorizedFetch } from "@/hooks/auth";
import { parseBackendErrorMessage } from "@/hooks/getresults";

export type MetricsPeriod = "weeks" | "months" | "years";

export const METRICS_PERIOD_OPTIONS: Array<{
  value: MetricsPeriod;
  label: string;
}> = [
  { value: "weeks", label: "Weeks" },
  { value: "months", label: "Months" },
  { value: "years", label: "Years" },
];

export interface MetricsKpis {
  total_tasks: number;
  tables_extracted: number;
  pages_processed: number;
  files_processed: number;
  success_rate: number;
  avg_processing_latency: number;
}

export interface MetricsChartPoint {
  date: string;
  label: string;
  count: number;
}

export interface UsageMetricsResponse {
  period: MetricsPeriod;
  kpis: MetricsKpis;
  chart: MetricsChartPoint[];
}

function getBackendBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_BACKEND_BASE_URL?.trim() ?? "";
  if (!raw) {
    throw new Error(
      "Missing NEXT_PUBLIC_BACKEND_BASE_URL in frontend/.env.local"
    );
  }
  return raw.replace(/\/+$/, "");
}

async function fetchUserMetrics(
  period: MetricsPeriod
): Promise<UsageMetricsResponse> {
  const baseUrl = getBackendBaseUrl();
  const url = new URL(`${baseUrl}/api/v1/metrics`);
  url.searchParams.set("period", period);
  url.searchParams.set(
    "tz_offset_minutes",
    String(new Date().getTimezoneOffset())
  );

  const res = await authorizedFetch(url.toString(), {
    method: "GET",
  });
  if (!res.ok) {
    throw new Error(await parseBackendErrorMessage(res));
  }
  return (await res.json()) as UsageMetricsResponse;
}

export function useUsageMetrics(
  isAuthenticated: boolean,
  period: MetricsPeriod
) {
  const [data, setData] = useState<UsageMetricsResponse | null>(null);
  const [loadedPeriod, setLoadedPeriod] = useState<MetricsPeriod | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshMetrics = useCallback(async () => {
    if (!isAuthenticated) {
      setData(null);
      setLoadedPeriod(null);
      setError(null);
      return;
    }
    setIsRefreshing(true);
    setError(null);
    try {
      const payload = await fetchUserMetrics(period);
      setData(payload);
      setLoadedPeriod(period);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load usage metrics."
      );
    } finally {
      setIsRefreshing(false);
    }
  }, [isAuthenticated, period]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }
    let active = true;
    void fetchUserMetrics(period)
      .then((payload) => {
        if (active) {
          setData(payload);
          setLoadedPeriod(period);
          setError(null);
        }
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : "Failed to load usage metrics."
          );
          setLoadedPeriod(period);
        }
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, period]);

  const clearMetrics = useCallback(() => {
    setData(null);
    setLoadedPeriod(null);
    setError(null);
  }, []);

  return {
    data: isAuthenticated ? data : null,
    isLoading:
      isAuthenticated && (isRefreshing || (loadedPeriod !== period && !error)),
    error: isAuthenticated ? error : null,
    refreshMetrics,
    clearMetrics,
  };
}
