"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeft,
  Braces,
  Check,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  Table2,
} from "lucide-react";

import {
  type ConvertedTableItem,
  useExtractedResults,
} from "@/hooks/getresults";
import type { QueuedFileItem } from "@/hooks/extraction";
import { downloadTextFile } from "@/utils/html_to_csv";

export interface ResultViewProps {
  queue: QueuedFileItem[];
  isProcessing: boolean;
  onBack: () => void;
}

type TableViewMode = "excel" | "json" | "html";

function getExcelColumnLabel(colIndex: number): string {
  let index = colIndex;
  let label = "";
  while (index >= 0) {
    label = String.fromCharCode((index % 26) + 65) + label;
    index = Math.floor(index / 26) - 1;
  }
  return label;
}

function renderJsonLineTokens(line: string) {
  // Match key-value pairs cleanly for VS Code-style Dark+ highlighting.
  const keyValueMatch = line.match(/^(\s*)("(?:[^"\\]|\\.)*")(\s*:\s*)(.*)$/);
  if (keyValueMatch) {
    const [, indent, keyToken, colon, rest] = keyValueMatch;
    return (
      <>
        <span>{indent}</span>
        <span className="text-[#9cdcfe]">{keyToken}</span>
        <span className="text-[#d4d4d4]">{colon}</span>
        {renderJsonValueFragment(rest)}
      </>
    );
  }

  // Standalone array string/primitive line.
  return renderJsonValueFragment(line);
}

function renderJsonValueFragment(fragment: string) {
  const stringMatch = fragment.match(/^(\s*)("(?:[^"\\]|\\.)*")(,?)$/);
  if (stringMatch) {
    const [, lead, strVal, comma] = stringMatch;
    return (
      <>
        <span>{lead}</span>
        <span className="text-[#ce9178]">{strVal}</span>
        <span className="text-[#d4d4d4]">{comma}</span>
      </>
    );
  }

  const numberMatch = fragment.match(/^(\s*)(-?\d+(?:\.\d+)?)(,?)$/);
  if (numberMatch) {
    const [, lead, numVal, comma] = numberMatch;
    return (
      <>
        <span>{lead}</span>
        <span className="text-[#b5cea8]">{numVal}</span>
        <span className="text-[#d4d4d4]">{comma}</span>
      </>
    );
  }

  const literalMatch = fragment.match(/^(\s*)(true|false|null)(,?)$/);
  if (literalMatch) {
    const [, lead, lit, comma] = literalMatch;
    return (
      <>
        <span>{lead}</span>
        <span className="text-[#569cd6]">{lit}</span>
        <span className="text-[#d4d4d4]">{comma}</span>
      </>
    );
  }

  return <span className="text-[#d4d4d4]">{fragment}</span>;
}

function ExcelGrid({ table }: { table: ConvertedTableItem }) {
  const {
    matrix,
    hasExplicitHeader,
    hasSpans,
    cellGrid,
    headerRowCount,
  } = table.parsed;
  const [selectedCell, setSelectedCell] = useState<{
    row: number;
    col: number;
  } | null>(null);

  const colCount = table.colCount;

  if (matrix.length === 0 || colCount === 0) {
    return (
      <div className="px-4 py-8 text-center text-xs text-slate-500">
        Empty table structure.
      </div>
    );
  }

  return (
    <div className="overflow-hidden border-t border-[#d1d5db] bg-white">
      {/* Spreadsheet Grid */}
      <div className="max-h-[420px] overflow-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10">
            <tr>
              <th className="w-10 min-w-10 border border-[#cbd5e1] bg-[#e5e7eb] px-2 py-1 text-center font-mono text-[11px] font-medium text-slate-500">
                #
              </th>
              {Array.from({ length: colCount }, (_, colIdx) => {
                const isActiveCol = selectedCell?.col === colIdx;
                return (
                  <th
                    key={colIdx}
                    className={`min-w-[110px] border border-[#cbd5e1] px-2.5 py-1 text-center font-mono text-[11px] font-semibold ${
                      isActiveCol
                        ? "bg-[#dcfce7] text-[#14532d]"
                        : "bg-[#f3f4f6] text-slate-600"
                    }`}
                  >
                    {getExcelColumnLabel(colIdx)}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {hasSpans
              ? cellGrid.map((row, rowIdx) => {
                  const isActiveRow = selectedCell?.row === rowIdx;

                  return (
                    <tr key={rowIdx}>
                      <td
                        className={`sticky left-0 border border-[#cbd5e1] px-2 py-1.5 text-center font-mono text-[11px] ${
                          isActiveRow
                            ? "bg-[#dcfce7] font-semibold text-[#14532d]"
                            : "bg-[#f3f4f6] text-slate-500"
                        }`}
                      >
                        {rowIdx + 1}
                      </td>

                      {row.map((cell, colIdx) => {
                        if (cell.skipped) {
                          return null;
                        }

                        const isHeaderCell =
                          hasExplicitHeader && rowIdx < headerRowCount;
                        const isBodyRowHeader =
                          !isHeaderCell && cell.isHeader;
                        const isSelected =
                          selectedCell?.row === rowIdx &&
                          selectedCell?.col === colIdx;
                        const isMerged = cell.rowSpan > 1 || cell.colSpan > 1;

                        return (
                          <td
                            key={colIdx}
                            rowSpan={cell.rowSpan > 1 ? cell.rowSpan : undefined}
                            colSpan={cell.colSpan > 1 ? cell.colSpan : undefined}
                            onClick={() =>
                              setSelectedCell({ row: rowIdx, col: colIdx })
                            }
                            className={`cursor-cell border px-2.5 py-1.5 transition-colors ${
                              cell.rowSpan > 1 ? "align-middle" : "align-top"
                            } ${
                              cell.colSpan > 1 && isHeaderCell
                                ? "text-center"
                                : ""
                            } ${
                              isSelected
                                ? "border-[#217346] bg-[#e6f4ea] text-slate-950 ring-1 ring-inset ring-[#217346]"
                                : isHeaderCell
                                  ? "border-[#b7dfc5] bg-[#ecfdf3] font-semibold text-[#14532d]"
                                  : cell.isSectionRow
                                    ? "border-[#cbd5e1] bg-[#f1f5f9] font-semibold text-slate-900"
                                    : isBodyRowHeader
                                      ? "border-[#e2e8f0] bg-white font-semibold text-slate-900 hover:bg-[#f0fdf4]"
                                      : isMerged
                                        ? "border-[#e2e8f0] bg-[#f8fafc] font-medium text-slate-800 hover:bg-[#f0fdf4]"
                                        : rowIdx % 2 === 1
                                          ? "border-[#e2e8f0] bg-[#f9fafb] text-slate-800 hover:bg-[#f0fdf4]"
                                          : "border-[#e2e8f0] bg-white text-slate-800 hover:bg-[#f0fdf4]"
                            }`}
                          >
                            {cell.text}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              : matrix.map((row, rowIdx) => {
                  const isHeaderRow = hasExplicitHeader && rowIdx === 0;
                  const isActiveRow = selectedCell?.row === rowIdx;

                  return (
                    <tr key={rowIdx}>
                      <td
                        className={`sticky left-0 border border-[#cbd5e1] px-2 py-1.5 text-center font-mono text-[11px] ${
                          isActiveRow
                            ? "bg-[#dcfce7] font-semibold text-[#14532d]"
                            : "bg-[#f3f4f6] text-slate-500"
                        }`}
                      >
                        {rowIdx + 1}
                      </td>

                      {row.map((cell, colIdx) => {
                        const isSelected =
                          selectedCell?.row === rowIdx &&
                          selectedCell?.col === colIdx;

                        return (
                          <td
                            key={colIdx}
                            onClick={() =>
                              setSelectedCell({ row: rowIdx, col: colIdx })
                            }
                            className={`cursor-cell border px-2.5 py-1.5 align-top transition-colors ${
                              isSelected
                                ? "border-[#217346] bg-[#e6f4ea] text-slate-950 ring-1 ring-inset ring-[#217346]"
                                : isHeaderRow
                                  ? "border-[#b7dfc5] bg-[#ecfdf3] font-semibold text-[#14532d]"
                                  : rowIdx % 2 === 1
                                    ? "border-[#e2e8f0] bg-[#f9fafb] text-slate-800 hover:bg-[#f0fdf4]"
                                    : "border-[#e2e8f0] bg-white text-slate-800 hover:bg-[#f0fdf4]"
                            }`}
                          >
                            {cell}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function VsCodeJsonEditor({ table }: { table: ConvertedTableItem }) {
  const lines = useMemo(() => table.jsonText.split("\n"), [table.jsonText]);
  const tabName = `${table.fileName.replace(/\.[^.]+$/, "")}_p${
    table.pageNumber
  }_t${table.tableNumberOnPage}.json`;

  return (
    <div className="overflow-hidden border-t border-[#2d2d2d] bg-[#1e1e1e] text-[#d4d4d4]">
      {/* VS Code Tab Bar */}
      <div className="flex items-center justify-between border-b border-[#252526] bg-[#252526] pr-3 text-xs">
        <div className="flex items-center gap-2 border-t-2 border-t-[#facc15] bg-[#1e1e1e] px-3.5 py-2 font-mono text-[#cccccc]">
          <Braces className="h-3.5 w-3.5 text-[#facc15]" />
          <span>{tabName}</span>
        </div>
        <span className="font-mono text-[11px] text-[#858585]">
          JSON &middot; {lines.length} lines &middot; UTF-8
        </span>
      </div>

      {/* VS Code Code Area with Gutter */}
      <div className="max-h-[420px] overflow-auto py-2.5 font-mono text-[12px] leading-5">
        <table className="w-full border-collapse">
          <tbody>
            {lines.map((line, idx) => (
              <tr key={idx} className="hover:bg-[#2a2d2e]">
                <td className="w-12 select-none pr-4 text-right text-[11px] text-[#858585]">
                  {idx + 1}
                </td>
                <td className="whitespace-pre pr-4">
                  {renderJsonLineTokens(line)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TableWorkspaceCard({ table }: { table: ConvertedTableItem }) {
  const [mode, setMode] = useState<TableViewMode>("excel");
  const [copied, setCopied] = useState(false);

  const activeText =
    mode === "excel"
      ? table.csvText
      : mode === "json"
        ? table.jsonText
        : table.rawHtml;

  const baseStem = table.fileName.replace(/\.[^.]+$/, "");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  };

  const handleDownload = () => {
    if (mode === "json") {
      downloadTextFile(
        `${baseStem}_p${table.pageNumber}_t${table.tableNumberOnPage}.json`,
        table.jsonText,
        "application/json;charset=utf-8;"
      );
      return;
    }
    if (mode === "html") {
      downloadTextFile(
        `${baseStem}_p${table.pageNumber}_t${table.tableNumberOnPage}.html`,
        table.rawHtml,
        "text/html;charset=utf-8;"
      );
      return;
    }
    downloadTextFile(
      `${baseStem}_p${table.pageNumber}_t${table.tableNumberOnPage}.csv`,
      table.csvText,
      "text/csv;charset=utf-8;"
    );
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-md bg-slate-900 px-2 py-0.5 font-semibold text-white">
            Page {table.pageNumber}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Format Switcher */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode("excel")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                mode === "excel"
                  ? "bg-[#217346] text-white"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              CSV Sheet
            </button>
            <button
              type="button"
              onClick={() => setMode("json")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                mode === "json"
                  ? "bg-[#1e1e1e] text-[#facc15]"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Braces className="h-3.5 w-3.5" />
              JSON
            </button>
            <button
              type="button"
              onClick={() => setMode("html")}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                mode === "html"
                  ? "bg-yellow-400 text-slate-950"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Code2 className="h-3.5 w-3.5" />
              HTML
            </button>
          </div>

          <button
            type="button"
            onClick={() => void handleCopy()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-lg bg-yellow-400 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-yellow-300"
          >
            <Download className="h-3.5 w-3.5" />
            {mode === "json" ? ".json" : mode === "html" ? ".html" : ".csv"}
          </button>
        </div>
      </div>

      {mode === "excel" && <ExcelGrid table={table} />}
      {mode === "json" && <VsCodeJsonEditor table={table} />}
      {mode === "html" && (
        <pre className="max-h-[420px] overflow-auto border-t border-slate-200 bg-slate-950 p-4 font-mono text-xs text-slate-100">
          <code>{table.rawHtml}</code>
        </pre>
      )}
    </div>
  );
}

export default function ResultView({
  queue,
  isProcessing,
  onBack,
}: ResultViewProps) {
  const { bundles, totalTables } = useExtractedResults(queue);
  const [showDetails, setShowDetails] = useState(true);
  const [selectedBundleId, setSelectedBundleId] = useState<string | null>(null);

  const completedCount = queue.filter(
    (item) => item.status === "completed"
  ).length;
  const failedCount = queue.filter((item) => item.status === "error").length;

  const overallPercent = useMemo(() => {
    if (queue.length === 0) {
      return 0;
    }
    const totalPct = queue.reduce((sum, item) => {
      if (item.status === "completed") {
        return sum + 100;
      }
      if (item.status === "extracting") {
        return sum + Math.min(Math.max(item.progressPercent, 0), 100);
      }
      return sum;
    }, 0);
    return Math.round(totalPct / queue.length);
  }, [queue]);

  const activeBundle =
    bundles.find((b) => b.itemId === selectedBundleId) ?? bundles[0] ?? null;

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6">
      {/* Top Status + Overall Progress Bar + Details Toggle */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:border-yellow-400 hover:bg-yellow-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>

            <div>
              <h2 className="text-lg font-bold text-slate-950">
                Extraction Workspace
              </h2>
              <p className="text-xs text-slate-500">
                {isProcessing ? (
                  <span className="inline-flex items-center gap-1.5 text-amber-700">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    Processing {completedCount} of {queue.length} file
                    {queue.length === 1 ? "" : "s"}
                  </span>
                ) : (
                  <span>
                    {completedCount}/{queue.length} completed
                    {failedCount > 0 ? ` · ${failedCount} failed` : ""} &middot;{" "}
                    {totalTables} table{totalTables === 1 ? "" : "s"} extracted
                  </span>
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowDetails((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:border-yellow-400 hover:bg-yellow-50"
          >
            <span>Details ({queue.length})</span>
            {showDetails ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Overall Bunch Progress Bar (hidden once 100% completed) */}
        {isProcessing || overallPercent < 100 ? (
          <div className="mt-4 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-600">
              <span>Overall Progress</span>
              <span className="font-mono font-semibold text-slate-900">
                {overallPercent}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-yellow-400 transition-all duration-300"
                style={{ width: `${overallPercent}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#ecfdf3] px-3 py-1.5 text-xs font-semibold text-[#14532d]">
            <Check className="h-3.5 w-3.5 text-[#217346]" />
            Completed
          </div>
        )}

        {/* Collapsible Individual File Progress List */}
        {showDetails && (
          <div className="mt-5 divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/60">
            {queue.map((item) => {
              const isItemCompleted = item.status === "completed";
              const filePct = isItemCompleted
                ? 100
                : item.status === "extracting" || item.status === "error"
                  ? Math.round(item.progressPercent)
                  : 0;

              return (
                <div key={item.id} className="space-y-1.5 px-4 py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      {item.fileType === "pdf" ? (
                        <FileText className="h-4 w-4 shrink-0 text-slate-700" />
                      ) : (
                        <FileImage className="h-4 w-4 shrink-0 text-slate-700" />
                      )}
                      <span className="truncate font-semibold text-slate-900">
                        {item.name}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 font-mono text-[11px] text-slate-600">
                      {item.totalPages > 0 && (
                        <span>
                          Page {item.completedPages}/{item.totalPages}
                        </span>
                      )}
                      {isItemCompleted ? (
                        <span className="inline-flex items-center gap-1 rounded-md border border-[#b7dfc5] bg-[#ecfdf3] px-2 py-0.5 font-sans font-semibold text-[#14532d]">
                          <Check className="h-3 w-3 text-[#217346]" />
                          Completed
                        </span>
                      ) : (
                        <>
                          <span className="font-semibold text-slate-800">
                            {filePct}%
                          </span>
                          <span className="rounded-md border border-slate-200 bg-white px-2 py-0.5 font-sans capitalize text-slate-700">
                            {item.status}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {!isItemCompleted && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          item.status === "error"
                            ? "bg-rose-500"
                            : "bg-yellow-400"
                        }`}
                        style={{ width: `${filePct}%` }}
                      />
                    </div>
                  )}

                  {item.error && (
                    <p className="flex items-center gap-1.5 pt-0.5 text-xs text-rose-600">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      {item.error}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Results Area */}
      {bundles.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-xs">
          {isProcessing ? (
            <>
              <Loader2 className="mx-auto h-7 w-7 animate-spin text-yellow-500" />
              <p className="mt-3 text-sm font-semibold text-slate-900">
                Extracting tables...
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Converted CSV sheets and JSON output will appear here as each
                file completes.
              </p>
            </>
          ) : (
            <>
              <Table2 className="mx-auto h-7 w-7 text-slate-400" />
              <p className="mt-3 text-sm font-semibold text-slate-900">
                No completed results yet
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Upload PDF or image files and run Extract to view tables.
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* File Switcher Tabs */}
          {bundles.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {bundles.map((bundle) => {
                const isActive = activeBundle?.itemId === bundle.itemId;
                return (
                  <button
                    key={bundle.itemId}
                    type="button"
                    onClick={() => setSelectedBundleId(bundle.itemId)}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                      isActive
                        ? "border-yellow-400 bg-yellow-400 text-slate-950 shadow-xs hover:bg-yellow-300"
                        : "border-slate-200 bg-white text-slate-700 hover:border-yellow-400 hover:bg-yellow-50"
                    }`}
                  >
                    <span className="max-w-[200px] truncate">
                      {bundle.fileName}
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] ${
                        isActive
                          ? "bg-white/80 text-slate-950"
                          : "bg-slate-100 text-slate-700"
                      }`}
                    >
                      {bundle.tables.length}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {activeBundle && (
            <div className="space-y-5">
              {/* Compact Summary Bar for Selected File */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-xs">
                <div className="flex flex-wrap items-center gap-2.5">
                  <h3 className="text-sm font-bold text-slate-950">
                    {activeBundle.fileName}
                  </h3>
                  {activeBundle.status === "Partially Successful" && (
                    <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                      Partially Successful
                      {activeBundle.error ? `: ${activeBundle.error}` : ""}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
                  <span>
                    Pages:{" "}
                    <strong className="text-slate-900">
                      {activeBundle.summary.completed_pages}/
                      {activeBundle.summary.total_pages}
                    </strong>
                  </span>
                  <span>
                    Tables:{" "}
                    <strong className="text-[#217346]">
                      {activeBundle.tables.length}
                    </strong>
                  </span>
                  <span>
                    Time:{" "}
                    <strong className="text-slate-900">
                      {activeBundle.summary.processing_time_seconds}s
                    </strong>
                  </span>
                </div>
              </div>

              {activeBundle.tables.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-6 py-10 text-center text-sm text-slate-500">
                  No tables were detected in {activeBundle.fileName}.
                </div>
              ) : (
                <div className="space-y-5">
                  {activeBundle.tables.map((table) => (
                    <TableWorkspaceCard key={table.id} table={table} />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
