"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { authorizedFetch } from "@/hooks/auth";
import {
  type ExtractionResponse,
  type ExtractionSummary,
  type ExtractedFileResult,
  type ExtractedPageTable,
  type FileSummaryItem,
  type StreamProgressChunk,
  consumeExtractStream,
  parseBackendErrorMessage,
} from "@/hooks/getresults";
import { htmlToCsv } from "@/utils/html_to_csv";

export type {
  ExtractionResponse,
  ExtractionSummary,
  ExtractedFileResult,
  ExtractedPageTable,
  FileSummaryItem,
  StreamProgressChunk,
};
export { htmlToCsv as htmlTableToCsv };

export const ALLOWED_EXTENSIONS = [
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".bmp",
  ".tif",
  ".tiff",
] as const;

export type QueueItemStatus =
  | "queued"
  | "ready"
  | "extracting"
  | "completed"
  | "error";

export interface QueuedFileItem {
  id: string;
  file: File;
  name: string;
  size: number;
  fileType: "pdf" | "image";
  status: QueueItemStatus;
  completedPages: number;
  totalPages: number;
  progressPercent: number;
  error: string | null;
  response: ExtractionResponse | null;
}

export type BackendStatus = "checking" | "online" | "offline";

function getBackendBaseUrl(): string {
  const raw = process.env.NEXT_PUBLIC_BACKEND_BASE_URL?.trim() ?? "";
  if (!raw) {
    throw new Error(
      "Missing NEXT_PUBLIC_BACKEND_BASE_URL in frontend/.env.local"
    );
  }
  return raw.replace(/\/+$/, "");
}

function getFileExtension(fileName: string): string {
  const dotIdx = fileName.lastIndexOf(".");
  return dotIdx >= 0 ? fileName.slice(dotIdx).toLowerCase() : "";
}

function detectFileType(fileName: string): "pdf" | "image" {
  return getFileExtension(fileName) === ".pdf" ? "pdf" : "image";
}

export function sanitizeTableHtml(rawHtml: string): string {
  if (typeof window === "undefined") {
    return rawHtml;
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, "text/html");
  doc.querySelectorAll("script, style, iframe, object").forEach((el) => {
    el.remove();
  });
  doc.querySelectorAll("*").forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().startsWith("on")) {
        el.removeAttribute(attr.name);
      }
    }
  });
  const table = doc.querySelector("table");
  return table ? table.outerHTML : doc.body.innerHTML;
}

async function fetchBackendHealthStatus(): Promise<BackendStatus> {
  try {
    const baseUrl = getBackendBaseUrl();
    const res = await fetch(`${baseUrl}/health`);
    return res.ok ? "online" : "offline";
  } catch {
    return "offline";
  }
}

export function useTableExtraction() {
  const [queue, setQueue] = useState<QueuedFileItem[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [backendStatus, setBackendStatus] = useState<BackendStatus>("checking");

  const queueRef = useRef<QueuedFileItem[]>([]);
  const removedIdsRef = useRef<Set<string>>(new Set());
  const ramLoadPromisesRef = useRef<Map<string, Promise<File | null>>>(
    new Map()
  );

  const syncQueue = useCallback(
    (updater: (prev: QueuedFileItem[]) => QueuedFileItem[]) => {
      setQueue((prev) => {
        const next = updater(prev);
        queueRef.current = next;
        return next;
      });
    },
    []
  );

  const updateItem = useCallback(
    (id: string, patch: Partial<QueuedFileItem>) => {
      syncQueue((prev) =>
        prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
      );
    },
    [syncQueue]
  );

  const checkHealth = useCallback(async () => {
    setBackendStatus("checking");
    const status = await fetchBackendHealthStatus();
    setBackendStatus(status);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchBackendHealthStatus().then((status) => {
      if (active) {
        setBackendStatus(status);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const bufferFileInMemory = useCallback(
    async (id: string, sourceFile: File): Promise<File | null> => {
      const task = (async () => {
        try {
          const buffer = await sourceFile.arrayBuffer();
          if (removedIdsRef.current.has(id)) {
            return null;
          }

          const ramFile = new File([buffer], sourceFile.name, {
            type: sourceFile.type || "application/octet-stream",
            lastModified: sourceFile.lastModified,
          });

          updateItem(id, {
            file: ramFile,
            status: "ready",
            error: null,
          });
          return ramFile;
        } catch (err) {
          const message =
            err instanceof Error
              ? err.message
              : "Failed to read file into browser memory.";
          if (!removedIdsRef.current.has(id)) {
            updateItem(id, { status: "error", error: message });
          }
          return null;
        } finally {
          ramLoadPromisesRef.current.delete(id);
        }
      })();

      ramLoadPromisesRef.current.set(id, task);
      return task;
    },
    [updateItem]
  );

  const addFiles = useCallback(
    (fileList: FileList | File[]) => {
      setGlobalError(null);
      const incoming = Array.from(fileList);
      if (incoming.length === 0) {
        return;
      }

      const rejectedNames: string[] = [];
      const acceptedItems: QueuedFileItem[] = [];

      for (const file of incoming) {
        const ext = getFileExtension(file.name);
        if (
          !ALLOWED_EXTENSIONS.includes(
            ext as (typeof ALLOWED_EXTENSIONS)[number]
          )
        ) {
          rejectedNames.push(`${file.name} (unsupported type)`);
          continue;
        }
        if (file.size === 0) {
          rejectedNames.push(`${file.name} (empty file)`);
          continue;
        }

        const id =
          typeof crypto !== "undefined" && crypto.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

        acceptedItems.push({
          id,
          file,
          name: file.name,
          size: file.size,
          fileType: detectFileType(file.name),
          status: "queued",
          completedPages: 0,
          totalPages: 0,
          progressPercent: 0,
          error: null,
          response: null,
        });
      }

      if (rejectedNames.length > 0) {
        setGlobalError(`Skipped: ${rejectedNames.join(", ")}`);
      }

      if (acceptedItems.length === 0) {
        return;
      }

      syncQueue((prev) => [...prev, ...acceptedItems]);

      // Hold file bytes in the browser's temporary RAM instead of pre-uploading to backend storage.
      for (const item of acceptedItems) {
        void bufferFileInMemory(item.id, item.file);
      }
    },
    [bufferFileInMemory, syncQueue]
  );

  const removeFile = useCallback(
    (id: string) => {
      removedIdsRef.current.add(id);
      ramLoadPromisesRef.current.delete(id);
      syncQueue((prev) => prev.filter((item) => item.id !== id));
    },
    [syncQueue]
  );

  const clearAll = useCallback(() => {
    for (const item of queueRef.current) {
      removedIdsRef.current.add(item.id);
    }
    ramLoadPromisesRef.current.clear();
    syncQueue(() => []);
    setGlobalError(null);
  }, [syncQueue]);

  const extractItem = useCallback(
    async (itemId: string) => {
      const current = queueRef.current.find((entry) => entry.id === itemId);
      if (!current || removedIdsRef.current.has(itemId)) {
        return;
      }

      const pendingRamLoad = ramLoadPromisesRef.current.get(itemId);
      if (pendingRamLoad) {
        await pendingRamLoad;
      }

      const refreshed = queueRef.current.find((entry) => entry.id === itemId);
      if (!refreshed || removedIdsRef.current.has(itemId)) {
        return;
      }

      updateItem(itemId, {
        status: "extracting",
        completedPages: 0,
        progressPercent: 0,
        error: null,
      });

      try {
        const baseUrl = getBackendBaseUrl();
        const formData = new FormData();
        formData.append("files", refreshed.file);
        const url = new URL(`${baseUrl}/api/v1/extract`);
        url.searchParams.set("streaming_response", "true");
        const res = await authorizedFetch(url.toString(), {
          method: "POST",
          body: formData,
        });

        if (!res.ok) {
          throw new Error(await parseBackendErrorMessage(res));
        }

        updateItem(itemId, {
          status: "extracting",
        });
        setBackendStatus("online");

        const completed = await consumeExtractStream(res, {
          shouldStop: () => removedIdsRef.current.has(itemId),
          onProgress: (progress, roundedPct) => {
            updateItem(itemId, {
              status: "extracting",
              completedPages: Number(progress.completed_pages ?? 0),
              totalPages: Number(progress.total_pages ?? 0),
              progressPercent: roundedPct,
            });
          },
        });

        if (!completed || removedIdsRef.current.has(itemId)) {
          return;
        }

        const totalPages = completed.summary.total_pages;
        const completedPages = completed.summary.completed_pages;
        const finalPct =
          totalPages > 0
            ? Math.round(Math.min((completedPages / totalPages) * 100, 100))
            : 100;

        updateItem(itemId, {
          status: "completed",
          completedPages,
          totalPages,
          progressPercent: finalPct,
          error: completed.error ?? null,
          response: completed,
        });
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "Extraction failed.";
        if (!removedIdsRef.current.has(itemId)) {
          updateItem(itemId, {
            status: "error",
            error: message,
          });
        }
      }
    },
    [updateItem]
  );

  const extractAll = useCallback(async () => {
    if (isProcessing) {
      return;
    }

    const targets = queueRef.current.filter(
      (item) =>
        item.status === "queued" ||
        item.status === "ready" ||
        item.status === "error"
    );
    if (targets.length === 0) {
      return;
    }

    setGlobalError(null);
    setIsProcessing(true);
    try {
      // Process files sequentially 1-by-1 so backend RAM & disk stay minimal.
      for (const item of targets) {
        await extractItem(item.id);
      }
    } finally {
      setIsProcessing(false);
    }
  }, [extractItem, isProcessing]);

  const aggregateSummary = useMemo(() => {
    const completed = queue.filter((item) => item.response !== null);
    return completed.reduce(
      (acc, item) => {
        const s = item.response!.summary;
        acc.totalFiles += s.total_files;
        acc.totalPages += s.total_pages;
        acc.pagesWithTables += s.pages_with_tables;
        acc.pagesSkipped += s.pages_skipped;
        acc.totalTables += s.total_tables_extracted;
        acc.processingSeconds += s.processing_time_seconds;
        return acc;
      },
      {
        totalFiles: 0,
        totalPages: 0,
        pagesWithTables: 0,
        pagesSkipped: 0,
        totalTables: 0,
        processingSeconds: 0,
      }
    );
  }, [queue]);

  return {
    queue,
    isProcessing,
    globalError,
    backendStatus,
    aggregateSummary,
    checkHealth,
    addFiles,
    removeFile,
    clearAll,
    extractAll,
    retryFile: extractItem,
  };
}
