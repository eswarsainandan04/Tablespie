"use client";

import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Braces,
  Brain,
  Code2,
  FileImage,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  Sparkles,
  Table2,
  Terminal,
  UploadCloud,
  X,
  Zap,
} from "lucide-react";

import AuthenticationModal, {
  type AuthModalMode,
} from "@/components/authentication";
import Navbar from "@/components/navbar";
import ResultView from "@/components/resultview";
import { useAuth } from "@/hooks/auth";
import {
  ALLOWED_EXTENSIONS,
  type QueueItemStatus,
  useTableExtraction,
} from "@/hooks/extraction";

interface OutputFormatSlide {
  id: "csv" | "json" | "html";
  format: string;
  title: string;
  imageSrc: string;
  imageAlt: string;
  summary: string;
  icon: typeof FileSpreadsheet;
}

const OUTPUT_FORMAT_SLIDES: OutputFormatSlide[] = [
  {
    id: "csv",
    format: "CSV",
    title: "Spreadsheets & Excel",
    imageSrc: "/pdf_to_csv.png",
    imageAlt: "Scanned PDF and image table extraction to CSV format",
    summary: "Clean rows & columns ready to open in Excel or Google Sheets.",
    icon: FileSpreadsheet,
  },
  {
    id: "json",
    format: "JSON",
    title: "Structured Data",
    imageSrc: "/pdf_to_json.png",
    imageAlt: "Scanned PDF and image table extraction to JSON format",
    summary: "Key-value records ready for APIs, databases, and automation.",
    icon: Braces,
  },
  {
    id: "html",
    format: "HTML",
    title: "Web & Reports",
    imageSrc: "/pdf_to_html.png",
    imageAlt: "Scanned PDF and image table extraction to HTML format",
    summary: "Semantic <table> markup keeping merged headers and layout intact.",
    icon: Code2,
  },
];

const FEATURES = [
  {
    icon: Brain,
    iconBg: "bg-sky-500",
    title: "AI-Powered Extraction",
    detail:
      "Hybrid ONNX layout detection and VLM extraction convert complex document tables into structured data.",
  },
  {
    icon: Table2,
    iconBg: "bg-emerald-500",
    title: "Complex & Merged Tables",
    detail:
      "Accurately extracts multi-level headers, rowspan/colspan merged cells, and borderless table layouts.",
  },
  {
    icon: FileImage,
    iconBg: "bg-violet-600",
    title: "Handwritten & Scanned Tables",
    detail:
      "Reads scanned PDFs, camera captures, and handwritten ledger or form tables with ONNX + VLM vision.",
  },
  {
    icon: FileText,
    iconBg: "bg-blue-600",
    title: "Invoices, Bank Statements & Docs",
    detail:
      "Built for real-world invoices, bank statements, financial reports, and multi-page documents.",
  },
  {
    icon: Zap,
    iconBg: "bg-fuchsia-500",
    title: "Real-Time Streaming",
    detail:
      "Stream live page-by-page NDJSON progress updates as each document page is detected and extracted.",
  },
  {
    icon: Layers,
    iconBg: "bg-orange-500",
    title: "Batch Queue Processing",
    detail:
      "Upload multiple PDFs and images together and process them seamlessly with live per-file progress tracking.",
  },
  {
    icon: FileSpreadsheet,
    iconBg: "bg-rose-500",
    title: "HTML, CSV & JSON Export",
    detail:
      "Inspect tables in an interactive spreadsheet preview and export cleanly to CSV, JSON, or semantic HTML.",
  },
  {
    icon: Terminal,
    iconBg: "bg-teal-600",
    title: "Developer REST API",
    detail:
      "Create scoped sk_ API keys and integrate extraction into Python, Java, C++, or Shell workflows.",
  },
  {
    icon: BarChart3,
    iconBg: "bg-amber-500",
    title: "Usage & Latency Analytics",
    detail:
      "Track tables extracted, pages processed, success rate, average latency, and daily task trends.",
  },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function StatusPill({ status }: { status: QueueItemStatus }) {
  const map: Record<QueueItemStatus, { label: string; cls: string }> = {
    queued: { label: "Queued", cls: "bg-slate-100 text-slate-700" },
    ready: { label: "Ready", cls: "bg-yellow-200 text-slate-900" },
    extracting: { label: "Extracting...", cls: "bg-amber-200 text-amber-950" },
    completed: {
      label: "Completed",
      cls: "bg-emerald-100 text-emerald-800",
    },
    error: { label: "Failed", cls: "bg-rose-100 text-rose-700" },
  };
  const info = map[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${info.cls}`}
    >
      {status === "extracting" && (
        <Loader2 className="h-3 w-3 animate-spin" />
      )}
      {info.label}
    </span>
  );
}

export default function Dashboard() {
  const {
    user,
    isAuthenticated,
    logout,
  } = useAuth();

  const {
    queue,
    isProcessing,
    globalError,
    addFiles,
    removeFile,
    clearAll,
    extractAll,
  } = useTableExtraction();

  const [isDragActive, setIsDragActive] = useState(false);
  const [showResultView, setShowResultView] = useState(false);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [isSlidePaused, setIsSlidePaused] = useState(false);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>("login");
  const [authReason, setAuthReason] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSlide = OUTPUT_FORMAT_SLIDES[activeSlideIndex];

  useEffect(() => {
    if (showResultView || isSlidePaused) {
      return;
    }
    const timer = window.setInterval(() => {
      setActiveSlideIndex((idx) =>
        idx === OUTPUT_FORMAT_SLIDES.length - 1 ? 0 : idx + 1
      );
    }, 4500);
    return () => window.clearInterval(timer);
  }, [showResultView, isSlidePaused]);
  useEffect(() => {
  if (isAuthenticated) {
    setIsAuthModalOpen(false);
  }
}, [isAuthenticated]);

  const openLoginModal = (reason: string | null = null) => {
    setAuthModalMode("login");
    setAuthReason(reason);
    setIsAuthModalOpen(true);
  };

  const handleLogout = () => {
    clearAll();
    logout();
    setShowResultView(false);
  };

  const handleDropzoneTrigger = () => {
    if (!isAuthenticated) {
      openLoginModal("Please login or sign up before uploading files.");
      return;
    }
    fileInputRef.current?.click();
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragActive(false);
    if (!isAuthenticated) {
      openLoginModal("Please login or sign up before uploading files.");
      return;
    }
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      addFiles(event.dataTransfer.files);
    }
  };

  const handleExtractClick = () => {
    if (!isAuthenticated) {
      openLoginModal("Please login or sign up to run table extraction.");
      return;
    }
    setShowResultView(true);
    void extractAll();
  };

  const handleBackToUpload = () => {
    setShowResultView(false);
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <Navbar
        onLogoClick={handleBackToUpload}
        onLoginClick={() => openLoginModal(null)}
        isAuthenticated={isAuthenticated}
        user={user}
        onLogout={handleLogout}
      />

      {isAuthModalOpen && (
        <AuthenticationModal
          isOpen={isAuthModalOpen}
          initialMode={authModalMode}
          reasonMessage={authReason}
          onClose={() => setIsAuthModalOpen(false)}
        />
      )}

      {showResultView ? (
        <main className="bg-plus-grid min-h-[calc(100vh-4rem)]">
          <ResultView
            queue={queue}
            isProcessing={isProcessing}
            onBack={handleBackToUpload}
          />
        </main>
      ) : (
        <main>
          {/* Hero + Upload Canvas with small '+' n8n-style background */}
          <section className="bg-plus-grid border-b border-yellow-200/70">
            <div className="mx-auto max-w-5xl px-4 pb-20 pt-14 text-center sm:px-6 sm:pt-20">
              <div className="inline-flex items-center gap-2 rounded-full border border-yellow-300 bg-yellow-50 px-3.5 py-1 text-xs font-semibold text-yellow-900">
                <Sparkles className="h-3.5 w-3.5 text-yellow-600" />
                Smart Layout Detection &amp; Structured Extraction
              </div>

              <h1 className="mx-auto mt-5 max-w-4xl text-3xl font-extrabold tracking-tight text-slate-950 sm:text-5xl sm:leading-tight">
                AI Powered Tables Extraction from{" "}
                <span className="relative inline-block">
                  <span className="relative z-10">Images &amp; Scanned PDFs</span>
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 left-0 right-0 z-0 h-3 rounded-sm bg-yellow-300/80"
                  />
                </span>
              </h1>

              <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-600 sm:text-base">
                Drop scanned documents, multi-page PDFs, or table snapshots. We
                locate exact table borders with deep layout vision, extract
                clean HTML &amp; CSV grids, and wipe temporary files right after.
              </p>

              {globalError && (
                <div className="mx-auto mt-6 flex max-w-2xl items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{globalError}</span>
                </div>
              )}

              {/* Large Dropzone Box */}
              <div className="mx-auto mt-10 max-w-3xl">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragActive(true);
                  }}
                  onDragLeave={() => setIsDragActive(false)}
                  onDrop={handleDrop}
                  onClick={handleDropzoneTrigger}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      handleDropzoneTrigger();
                    }
                  }}
                  className={`group cursor-pointer rounded-3xl border-2 border-dashed bg-white px-6 py-14 shadow-sm transition-all sm:px-10 sm:py-16 ${isDragActive
                    ? "scale-[1.01] border-yellow-500 bg-yellow-50/70 shadow-md"
                    : "border-yellow-400 hover:border-yellow-500 hover:bg-yellow-50/30 hover:shadow-md"
                    }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={ALLOWED_EXTENSIONS.join(",")}
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files) {
                        addFiles(e.target.files);
                        e.target.value = "";
                      }
                    }}
                  />

                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-yellow-400 text-slate-950 shadow-xs transition group-hover:scale-105">
                    <UploadCloud className="h-8 w-8" />
                  </div>

                  <p className="mt-5 text-lg font-bold text-slate-950 sm:text-xl">
                    Drag &amp; drop PDF or image files here
                  </p>
                  <p className="mt-1.5 text-sm text-slate-500">
                    or{" "}
                    <span className="font-semibold text-slate-900 underline decoration-yellow-400 decoration-2 underline-offset-4">
                      browse from your device
                    </span>
                  </p>

                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500">
                    {ALLOWED_EXTENSIONS.map((ext) => (
                      <span
                        key={ext}
                        className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono uppercase"
                      >
                        {ext.replace(".", "")}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Selected Files List + Extract Button */}
                {queue.length > 0 && (
                  <div className="mt-5 rounded-3xl border border-yellow-300 bg-white p-5 text-left shadow-sm">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Selected Files ({queue.length})
                      </span>
                      <button
                        type="button"
                        onClick={clearAll}
                        disabled={isProcessing}
                        className="text-xs font-medium text-slate-500 transition hover:text-slate-900 disabled:opacity-40"
                      >
                        Clear all
                      </button>
                    </div>

                    <ul className="divide-y divide-slate-100">
                      {queue.map((item) => (
                        <li
                          key={item.id}
                          className="flex items-center justify-between gap-3 py-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-yellow-100 text-slate-900">
                              {item.fileType === "pdf" ? (
                                <FileText className="h-4 w-4" />
                              ) : (
                                <FileImage className="h-4 w-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-900">
                                {item.name}
                              </p>
                              <p className="text-xs text-slate-500">
                                {formatBytes(item.size)}
                                {item.error && (
                                  <span className="ml-2 text-rose-600">
                                    &mdash; {item.error}
                                  </span>
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <StatusPill status={item.status} />
                            <button
                              type="button"
                              onClick={() => removeFile(item.id)}
                              disabled={item.status === "extracting"}
                              className="rounded-lg p-1 text-slate-400 transition hover:bg-yellow-50 hover:text-slate-900 disabled:opacity-40"
                              title="Remove file"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>

                    <div className="mt-5 flex justify-end">
                      <button
                        type="button"
                        onClick={handleExtractClick}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-yellow-400 px-6 py-3.5 text-base font-bold text-slate-950 shadow-sm transition hover:bg-yellow-300 sm:w-auto"
                      >
                        <Table2 className="h-5 w-5" />
                        Extract
                        <ArrowRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Scroll Section 1: Plain Auto Slideshow (Left) + Data Cards Info (Right) */}
          <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <div className="grid items-stretch gap-10 lg:grid-cols-12">
              {/* Left Side: Plain & Simple Auto Slideshow */}
              <div
                className="flex flex-col justify-between lg:col-span-6"
                onMouseEnter={() => setIsSlidePaused(true)}
                onMouseLeave={() => setIsSlidePaused(false)}
              >
                <div className="flex flex-1 items-center justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={activeSlide.imageSrc}
                    alt={activeSlide.imageAlt}
                    className="h-full max-h-[430px] w-full object-contain transition-opacity duration-300"
                  />
                </div>

                <div className="mt-4 flex items-center justify-center gap-2.5">
                  {OUTPUT_FORMAT_SLIDES.map((slide, idx) => (
                    <button
                      key={slide.id}
                      type="button"
                      onClick={() => setActiveSlideIndex(idx)}
                      aria-label={`Show ${slide.format} slide`}
                      className={`h-2.5 w-2.5 rounded-full transition-colors ${idx === activeSlideIndex
                        ? "bg-yellow-400"
                        : "bg-slate-200 hover:bg-slate-300"
                        }`}
                    />
                  ))}
                </div>
              </div>

              {/* Right Side: Information Panel + Format Data Cards (matched height) */}
              <div className="flex flex-col justify-between lg:col-span-6">
                <div>
                  <h2 className="text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                    What we get from scanned PDFs &amp; images?
                  </h2>
                  <p className="mt-2 text-sm text-slate-600">
                    Tables are extracted cleanly into three ready-to-use formats:
                  </p>
                </div>

                <div className="mt-5 flex flex-1 flex-col justify-between gap-3">
                  {OUTPUT_FORMAT_SLIDES.map((card, idx) => {
                    const Icon = card.icon;
                    const isActive = idx === activeSlideIndex;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        onClick={() => setActiveSlideIndex(idx)}
                        className={`flex flex-1 items-center rounded-2xl border p-4 text-left transition ${isActive
                          ? "border-yellow-400 bg-yellow-50/70 shadow-xs"
                          : "border-slate-200 bg-white hover:border-yellow-300 hover:bg-yellow-50/30"
                          }`}
                      >
                        <div className="flex w-full items-center gap-3.5">
                          <div
                            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition ${isActive
                              ? "bg-yellow-400 text-slate-950"
                              : "bg-slate-100 text-slate-700"
                              }`}
                          >
                            <Icon className="h-5 w-5" />
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                                {card.format}
                              </span>
                              <h3 className="text-sm font-bold text-slate-950">
                                {card.title}
                              </h3>
                            </div>

                            <p className="mt-1 text-xs text-slate-600">
                              {card.summary}
                            </p>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* Scroll Section 2: Demo Video */}
          <section className="border-y border-yellow-200/70 bg-yellow-50/40 py-20">
            <div className="mx-auto max-w-5xl px-4 text-center sm:px-6">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-yellow-300 bg-white px-3 py-1 text-xs font-semibold text-yellow-900">
                Product Walkthrough
              </span>
              <h2 className="mt-3 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
                See Table Extraction in Action
              </h2>
              <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600">
                Watch how pages are detected, cropped to tight table bounds, and
                converted into clean structured tables.
              </p>

              <div className="mt-8 overflow-hidden rounded-3xl border-2 border-yellow-300 bg-white p-2 shadow-md">
                <video
                  src="/table_extraction_blog_video_10_secs.mp4"
                  autoPlay
                  loop
                  muted
                  playsInline
                  disablePictureInPicture
                  className="pointer-events-none aspect-video w-full rounded-2xl bg-slate-950 object-cover"
                />
              </div>
            </div>
          </section>

          {/* Scroll Section 3: Real-Time Feature Showcase */}
          <section className="mx-auto max-w-6xl px-4 py-20 sm:px-6">
            <div className="text-center">
              <h2 className="text-2xl font-extrabold tracking-tight text-slate-950 sm:text-3xl">
                Why Choose TablesPie?
              </h2>
              <p className="mt-2 text-sm text-slate-600">
                Everything You Need for Real-Time Table Extraction
              </p>
            </div>

            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => {
                const Icon = feature.icon;
                return (
                  <div
                    key={feature.title}
                    className="flex flex-col items-center rounded-2xl border border-slate-200/80 bg-white px-6 py-7 text-center shadow-xs transition hover:border-yellow-300 hover:shadow-sm"
                  >
                    <div
                      className={`flex h-11 w-11 items-center justify-center rounded-xl text-white shadow-xs ${feature.iconBg}`}
                    >
                      <Icon className="h-5 w-5" />
                    </div>
                    <h3 className="mt-4 text-base font-bold text-slate-950">
                      {feature.title}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed text-slate-500">
                      {feature.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Footer */}
          <footer className="border-t border-yellow-200 bg-yellow-50/50">
            <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 sm:flex-row sm:px-6">
              <div className="flex flex-col items-center gap-2 sm:flex-row sm:gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/Logo.png"
                  alt="Tablespie Logo"
                  className="h-8 w-auto object-contain"
                />
                <span className="text-xs text-slate-600">
                  &copy; 2026 Tablespie All rights reserved.
                </span>
              </div>

              <div className="flex flex-col items-center gap-3 sm:flex-row sm:gap-5">
                <div className="text-center text-xs text-slate-600 sm:text-right">
                  <p className="font-semibold text-slate-900">
                    Developed by T. Eswar Sai Nandan
                  </p>
                  <a
                    href="mailto:eswarsainandan04@gmail.com"
                    className="text-slate-600 transition hover:text-slate-950 hover:underline"
                  >
                    eswarsainandan04@gmail.com
                  </a>
                </div>

                <div className="flex items-center gap-2.5">
                  <a
                    href="https://www.linkedin.com/in/tummapala-eswar-sai-nandan"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="LinkedIn"
                    title="LinkedIn"
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xs transition hover:border-yellow-400 hover:bg-yellow-50 hover:text-[#0A66C2]"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-4 w-4 fill-current"
                      aria-hidden="true"
                    >
                      <path d="M19 3a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14m-.5 15.5v-5.3a3.26 3.26 0 0 0-3.26-3.26c-.85 0-1.84.52-2.28 1.3v-1.11h-2.79v8.37h2.79v-4.93c0-.77.62-1.4 1.39-1.4a1.4 1.4 0 0 1 1.4 1.4v4.93h2.75M6.88 8.56a1.68 1.68 0 0 0 1.68-1.68c0-.93-.75-1.69-1.68-1.69a1.69 1.69 0 0 0-1.69 1.69c0 .93.76 1.68 1.69 1.68m1.39 9.94v-8.37H5.5v8.37h2.77z" />
                    </svg>
                  </a>
                  <a
                    href="https://github.com/eswarsainandan04/Tablespie"
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label="GitHub"
                    title="GitHub"
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 shadow-xs transition hover:border-yellow-400 hover:bg-yellow-50 hover:text-slate-950"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-4 w-4 fill-current"
                      aria-hidden="true"
                    >
                      <path d="M12 2A10 10 0 0 0 2 12c0 4.42 2.87 8.17 6.84 9.5.5.08.66-.23.66-.5v-1.69c-2.77.6-3.36-1.34-3.36-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.87 1.52 2.34 1.07 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.55-1.11-4.55-4.92 0-1.11.38-2 1.03-2.71-.1-.25-.45-1.29.1-2.64 0 0 .84-.27 2.75 1.02.79-.22 1.65-.33 2.5-.33.85 0 1.71.11 2.5.33 1.91-1.29 2.75-1.02 2.75-1.02.55 1.35.2 2.39.1 2.64.65.71 1.03 1.6 1.03 2.71 0 3.82-2.34 4.66-4.57 4.91.36.31.69.92.69 1.85V21c0 .27.16.59.67.5C19.14 20.16 22 16.42 22 12A10 10 0 0 0 12 2z" />
                    </svg>
                  </a>
                </div>
              </div>
            </div>
          </footer>
        </main>
      )}
    </div>
  );
}
