"use client";

import { useMemo } from "react";

import {
  htmlToCsv,
  parseHtmlTableToMatrix,
  type ParsedTableMatrix,
} from "@/utils/html_to_csv";
import { htmlToJsonString } from "@/utils/html_to_json";

export interface ExtractedPageTable {
  page_number: number;
  bbox: number[];
  html_table: string;
}

export interface ExtractedFileResult {
  file_name: string;
  pages: ExtractedPageTable[];
}

export interface FileSummaryItem {
  file_name: string;
  file_size: number;
  file_type: string;
  no_pages: number;
  completed_pages: number;
  is_completed: boolean;
}

export interface ExtractionSummary {
  total_files: number;
  total_pages: number;
  completed_pages: number;
  pages_with_tables: number;
  pages_skipped: number;
  total_tables_extracted: number;
  processing_time_seconds: number;
  files: FileSummaryItem[];
}

export interface ExtractionResponse {
  status: string;
  error?: string | null;
  summary: ExtractionSummary;
  result: ExtractedFileResult[];
}

export interface StreamProgressFile {
  file_name: string;
  file_type: string;
  total_pages: number;
  completed_pages: number;
}

export interface StreamProgressChunk {
  status: "processing" | "successful" | "Partially Successful" | "failed";
  total_files?: number;
  total_pages?: number;
  completed_pages?: number;
  progress_percent?: number;
  files?: StreamProgressFile[];
  error?: string | null;
  summary?: ExtractionSummary;
  result?: ExtractedFileResult[];
}

export interface ConvertedTableItem {
  id: string;
  fileName: string;
  pageNumber: number;
  tableNumberOnPage: number;
  bbox: number[];
  rawHtml: string;
  parsed: ParsedTableMatrix;
  csvText: string;
  jsonText: string;
  rowCount: number;
  colCount: number;
}

export interface ConvertedFileBundle {
  itemId: string;
  fileName: string;
  status: string;
  error: string | null;
  summary: ExtractionSummary;
  tables: ConvertedTableItem[];
}

export interface ResultSourceItem {
  id: string;
  name: string;
  response: ExtractionResponse | null;
}

export async function parseBackendErrorMessage(
  response: Response
): Promise<string> {
  try {
    const data = (await response.json()) as {
      detail?: string | Array<{ msg?: string }>;
    };
    if (typeof data.detail === "string") {
      return data.detail;
    }
    if (Array.isArray(data.detail) && data.detail.length > 0) {
      return data.detail
        .map((item) => item.msg || "Validation error")
        .join(", ");
    }
  } catch {
    // Fall back to HTTP status text if response is not JSON.
  }
  return `Request failed (${response.status} ${response.statusText})`;
}

function handleStreamChunk(
  chunk: StreamProgressChunk,
  onProgress?: (progress: StreamProgressChunk, percent: number) => void
): ExtractionResponse | null {
  if (chunk.status === "failed") {
    throw new Error(chunk.error || "Extraction failed.");
  }

  if (
    chunk.status === "successful" ||
    chunk.status === "Partially Successful"
  ) {
    if (!chunk.summary || !chunk.result) {
      throw new Error("Extraction finished without summary or result.");
    }
    return {
      status: chunk.status,
      error: chunk.error ?? null,
      summary: chunk.summary,
      result: chunk.result,
    };
  }

  const totalPages = Number(chunk.total_pages ?? 0);
  const completedPages = Number(chunk.completed_pages ?? 0);
  const rawPercent =
    totalPages > 0
      ? Math.min((completedPages / totalPages) * 100, 100)
      : Number(chunk.progress_percent ?? 0);
  onProgress?.(chunk, Math.round(rawPercent * 10) / 10);
  return null;
}

/**
 * Read NDJSON chunks from POST /api/v1/extract?streaming_response=true until final result arrives.
 */
export async function consumeExtractStream(
  response: Response,
  {
    shouldStop,
    onProgress,
  }: {
    shouldStop?: () => boolean;
    onProgress?: (progress: StreamProgressChunk, percent: number) => void;
  }
): Promise<ExtractionResponse | null> {
  if (!response.body) {
    const singlePayload = (await response.json()) as StreamProgressChunk;
    return handleStreamChunk(singlePayload, onProgress);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalResponse: ExtractionResponse | null = null;

  try {
    while (!shouldStop?.()) {
      const { value, done } = await reader.read();
      if (done) {
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const rawLine of lines) {
        const trimmed = rawLine.trim();
        if (!trimmed) {
          continue;
        }
        const chunk = JSON.parse(trimmed) as StreamProgressChunk;
        const resolved = handleStreamChunk(chunk, onProgress);
        if (resolved) {
          finalResponse = resolved;
        }
      }
    }

    const trailing = buffer.trim();
    if (trailing && !shouldStop?.()) {
      const chunk = JSON.parse(trailing) as StreamProgressChunk;
      const resolved = handleStreamChunk(chunk, onProgress);
      if (resolved) {
        finalResponse = resolved;
      }
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Stream may already be closed.
    }
  }

  return finalResponse;
}

/**
 * Convert raw HTML tables returned by the backend into CSV, JSON, and 2D spreadsheet matrices.
 */
export function convertExtractionResponse(
  itemId: string,
  response: ExtractionResponse
): ConvertedFileBundle {
  const tables: ConvertedTableItem[] = [];
  const pageTableCounters = new Map<string, number>();

  for (const fileEntry of response.result) {
    for (const pageTable of fileEntry.pages) {
      const counterKey = `${fileEntry.file_name}:${pageTable.page_number}`;
      const nextNum = (pageTableCounters.get(counterKey) ?? 0) + 1;
      pageTableCounters.set(counterKey, nextNum);

      const parsed = parseHtmlTableToMatrix(pageTable.html_table);
      const csvText = htmlToCsv(pageTable.html_table);
      const jsonText = htmlToJsonString(pageTable.html_table, 2);

      tables.push({
        id: `${itemId}-p${pageTable.page_number}-t${nextNum}`,
        fileName: fileEntry.file_name,
        pageNumber: pageTable.page_number,
        tableNumberOnPage: nextNum,
        bbox: pageTable.bbox,
        rawHtml: pageTable.html_table,
        parsed,
        csvText,
        jsonText,
        rowCount: parsed.matrix.length,
        colCount: parsed.headers.length,
      });
    }
  }

  return {
    itemId,
    fileName: response.result[0]?.file_name || "Extracted Document",
    status: response.status,
    error: response.error ?? null,
    summary: response.summary,
    tables,
  };
}

/**
 * React hook converting completed extraction items into ready-to-render Excel CSV & JSON tables.
 */
export function useExtractedResults(items: ResultSourceItem[]) {
  return useMemo(() => {
    const bundles: ConvertedFileBundle[] = [];
    for (const item of items) {
      if (item.response) {
        bundles.push(convertExtractionResponse(item.id, item.response));
      }
    }
    const totalTables = bundles.reduce(
      (sum, bundle) => sum + bundle.tables.length,
      0
    );
    return {
      bundles,
      totalTables,
    };
  }, [items]);
}
