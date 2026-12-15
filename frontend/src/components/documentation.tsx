"use client";

import { useState } from "react";
import Link from "next/link";
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  KeyRound,
  Terminal,
} from "lucide-react";

import AuthenticationModal from "@/components/authentication";
import Navbar from "@/components/navbar";
import { useAuth } from "@/hooks/auth";

type EndpointSectionId =
  | "authentication"
  | "extract-json"
  | "extract-stream"
  | "errors";

type SnippetLanguage = "curl" | "python" | "java" | "cpp" | "shell";

const LANGUAGE_OPTIONS: Array<{ id: SnippetLanguage; label: string }> = [
  { id: "curl", label: "curl" },
  { id: "python", label: "Python" },
  { id: "java", label: "Java" },
  { id: "cpp", label: "C++" },
  { id: "shell", label: "Shell (PowerShell)" },
];

const SIDEBAR_ITEMS: Array<{
  id: EndpointSectionId;
  group: string;
  label: string;
  method?: "POST" | "GET";
}> = [
  {
    id: "authentication",
    group: "GETTING STARTED",
    label: "Authentication",
  },
  {
    id: "extract-json",
    group: "ENDPOINTS",
    label: "Extract Tables",
    method: "POST",
  },
  {
    id: "extract-stream",
    group: "ENDPOINTS",
    label: "Extract Stream (NDJSON)",
    method: "POST",
  },
  {
    id: "errors",
    group: "REFERENCE",
    label: "File Types & Errors",
  },
];

function resolveDisplayBaseUrl(): string {
  const envUrl = process.env.NEXT_PUBLIC_BACKEND_BASE_URL?.trim() ?? "";
  if (!envUrl) {
    throw new Error(
      "Missing NEXT_PUBLIC_BACKEND_BASE_URL in frontend/.env.local"
    );
  }
  return envUrl.replace(/\/+$/, "");
}

function getSnippets(
  section: EndpointSectionId,
  baseUrl: string
): Record<SnippetLanguage, string> {
  if (section === "extract-stream") {
    return {
      curl: `curl -N -X POST "${baseUrl}/api/v1/extract?streaming_response=true" \\
  -H "X-API-Key: sk_YOUR_API_KEY" \\
  -F "files=@/path/to/document.pdf"`,
      python: `import json
import requests

url = "${baseUrl}/api/v1/extract"
headers = {"X-API-Key": "sk_YOUR_API_KEY"}
params = {"streaming_response": "true"}

with open("document.pdf", "rb") as f:
    with requests.post(
        url,
        headers=headers,
        params=params,
        files={"files": ("document.pdf", f, "application/pdf")},
        stream=True,
        timeout=180,
    ) as res:
        res.raise_for_status()
        for line in res.iter_lines(decode_unicode=True):
            if line:
                chunk = json.loads(line)
                print(chunk["status"], chunk.get("progress_percent"))`,
      java: `import java.io.*;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.util.UUID;

public class ExtractStreamExample {
    public static void main(String[] args) throws Exception {
        String boundary = "----TablesPie" + UUID.randomUUID();
        byte[] fileBytes = Files.readAllBytes(Path.of("document.pdf"));

        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(("--" + boundary + "\\r\\n"
            + "Content-Disposition: form-data; name=\\"files\\"; filename=\\"document.pdf\\"\\r\\n"
            + "Content-Type: application/pdf\\r\\n\\r\\n").getBytes());
        body.write(fileBytes);
        body.write(("\\r\\n--" + boundary + "--\\r\\n").getBytes());

        HttpRequest req = HttpRequest.newBuilder()
            .uri(URI.create("${baseUrl}/api/v1/extract?streaming_response=true"))
            .header("X-API-Key", "sk_YOUR_API_KEY")
            .header("Content-Type", "multipart/form-data; boundary=" + boundary)
            .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()))
            .build();

        HttpClient.newHttpClient().send(req, HttpResponse.BodyHandlers.ofLines())
            .body().forEach(System.out::println);
    }
}`,
      cpp: `#include <curl/curl.h>
#include <iostream>

int main() {
    CURL* curl = curl_easy_init();
    if (!curl) return 1;

    struct curl_slist* headers = nullptr;
    headers = curl_slist_append(headers, "X-API-Key: sk_YOUR_API_KEY");

    curl_mime* form = curl_mime_init(curl);
    curl_mimepart* field = curl_mime_addpart(form);
    curl_mime_name(field, "files");
    curl_mime_filedata(field, "document.pdf");

    curl_easy_setopt(curl, CURLOPT_URL, "${baseUrl}/api/v1/extract?streaming_response=true");
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(curl, CURLOPT_MIMEPOST, form);

    CURLcode res = curl_easy_perform(curl);
    if (res != CURLE_OK) {
        std::cerr << curl_easy_strerror(res) << std::endl;
    }

    curl_mime_free(form);
    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);
    return 0;
}`,
      shell: `curl.exe -N -X POST "${baseUrl}/api/v1/extract?streaming_response=true" \`
  -H "X-API-Key: sk_YOUR_API_KEY" \`
  -F "files=@C:\\path\\to\\document.pdf"`,
    };
  }

  return {
    curl: `curl -X POST "${baseUrl}/api/v1/extract" \\
  -H "X-API-Key: sk_YOUR_API_KEY" \\
  -F "files=@/path/to/document.pdf"`,
    python: `import requests

url = "${baseUrl}/api/v1/extract"
headers = {"X-API-Key": "sk_YOUR_API_KEY"}

with open("document.pdf", "rb") as f:
    res = requests.post(
        url,
        headers=headers,
        files={"files": ("document.pdf", f, "application/pdf")},
        timeout=180,
    )

res.raise_for_status()
data = res.json()
print(data["status"], data["summary"])`,
    java: `import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;

public class ExtractTablesExample {
    public static void main(String[] args) throws Exception {
        String boundary = "----TablesPie" + UUID.randomUUID();
        byte[] fileBytes = Files.readAllBytes(Path.of("document.pdf"));

        ByteArrayOutputStream body = new ByteArrayOutputStream();
        body.write(("--" + boundary + "\\r\\n"
            + "Content-Disposition: form-data; name=\\"files\\"; filename=\\"document.pdf\\"\\r\\n"
            + "Content-Type: application/pdf\\r\\n\\r\\n").getBytes());
        body.write(fileBytes);
        body.write(("\\r\\n--" + boundary + "--\\r\\n").getBytes());

        HttpRequest request = HttpRequest.newBuilder()
            .uri(URI.create("${baseUrl}/api/v1/extract"))
            .header("X-API-Key", "sk_YOUR_API_KEY")
            .header("Content-Type", "multipart/form-data; boundary=" + boundary)
            .POST(HttpRequest.BodyPublishers.ofByteArray(body.toByteArray()))
            .build();

        HttpResponse<String> response = HttpClient.newHttpClient()
            .send(request, HttpResponse.BodyHandlers.ofString());
        System.out.println(response.body());
    }
}`,
    cpp: `#include <curl/curl.h>
#include <iostream>

int main() {
    CURL* curl = curl_easy_init();
    if (!curl) return 1;

    struct curl_slist* headers = nullptr;
    headers = curl_slist_append(headers, "X-API-Key: sk_YOUR_API_KEY");

    curl_mime* form = curl_mime_init(curl);
    curl_mimepart* field = curl_mime_addpart(form);
    curl_mime_name(field, "files");
    curl_mime_filedata(field, "document.pdf");

    curl_easy_setopt(curl, CURLOPT_URL, "${baseUrl}/api/v1/extract");
    curl_easy_setopt(curl, CURLOPT_HTTPHEADER, headers);
    curl_easy_setopt(curl, CURLOPT_MIMEPOST, form);

    CURLcode res = curl_easy_perform(curl);
    if (res != CURLE_OK) {
        std::cerr << curl_easy_strerror(res) << std::endl;
    }

    curl_mime_free(form);
    curl_slist_free_all(headers);
    curl_easy_cleanup(curl);
    return 0;
}`,
    shell: `curl.exe -X POST "${baseUrl}/api/v1/extract" \`
  -H "X-API-Key: sk_YOUR_API_KEY" \`
  -F "files=@C:\\path\\to\\document.pdf"`,
  };
}

function getExampleResponse(section: EndpointSectionId): string {
  if (section === "extract-stream") {
    return `{"status": "processing", "total_files": 1, "total_pages": 3, "completed_pages": 1, "progress_percent": 33.3, "files": [...]}
{"status": "processing", "total_files": 1, "total_pages": 3, "completed_pages": 2, "progress_percent": 66.7, "files": [...]}
{"status": "processing", "total_files": 1, "total_pages": 3, "completed_pages": 3, "progress_percent": 100.0, "files": [...]}
{"status": "successful", "summary": {"total_files": 1, "total_pages": 3, "completed_pages": 3, "pages_with_tables": 2, "pages_skipped": 1, "total_tables_extracted": 2, "processing_time_seconds": 18.42}, "result": [...]}`;
  }

  if (section === "errors") {
    return `{
  "detail": "Invalid or expired API key."
}`;
  }

  return `{
  "status": "successful",
  "summary": {
    "total_files": 1,
    "total_pages": 3,
    "completed_pages": 3,
    "pages_with_tables": 2,
    "pages_skipped": 1,
    "total_tables_extracted": 2,
    "processing_time_seconds": 18.42,
    "files": [
      {
        "file_name": "scan.pdf",
        "file_size": 377350,
        "file_type": "pdf",
        "no_pages": 3,
        "completed_pages": 3,
        "is_completed": true
      }
    ]
  },
  "result": [
    {
      "file_name": "scan.pdf",
      "pages": [
        {
          "page_number": 1,
          "bbox": [141.39, 803.1, 1022.98, 1035.67],
          "html_table": "<table><tr><th>Quarter</th><th>Visits</th></tr><tr><td>Q1</td><td>9,620</td></tr></table>"
        }
      ]
    }
  ]
}`;
}

export default function Documentation() {
  const { user, isAuthenticated, logout } = useAuth();
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  const [activeSection, setActiveSection] =
    useState<EndpointSectionId>("extract-json");
  const [selectedLang, setSelectedLang] = useState<SnippetLanguage>("curl");
  const [showResultProps, setShowResultProps] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedResponse, setCopiedResponse] = useState(false);

  const baseUrl = resolveDisplayBaseUrl();
  const snippets = getSnippets(activeSection, baseUrl);
  const activeSnippet = snippets[selectedLang];
  const exampleResponse = getExampleResponse(activeSection);

  const handleCopy = async (text: string, target: "code" | "response") => {
    try {
      await navigator.clipboard.writeText(text);
      if (target === "code") {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedResponse(true);
        window.setTimeout(() => setCopiedResponse(false), 1800);
      }
    } catch {
      // Clipboard API may be unavailable in insecure contexts.
    }
  };

  const groups = Array.from(new Set(SIDEBAR_ITEMS.map((item) => item.group)));

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <Navbar
        activeTab="docs"
        onLoginClick={() => setIsAuthModalOpen(true)}
        isAuthenticated={isAuthenticated}
        user={user}
        onLogout={logout}
      />

      {isAuthModalOpen && (
        <AuthenticationModal
          isOpen={isAuthModalOpen}
          initialMode="login"
          onClose={() => setIsAuthModalOpen(false)}
          onSuccess={() => setIsAuthModalOpen(false)}
        />
      )}

      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:py-10">
        <div className="grid gap-8 lg:grid-cols-12">
          {/* Left Navigation Sidebar */}
          <aside className="lg:col-span-2">
            <div className="sticky top-24 space-y-6">
              {groups.map((group) => (
                <div key={group}>
                  <p className="mb-2 px-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    {group}
                  </p>
                  <ul className="space-y-1">
                    {SIDEBAR_ITEMS.filter((item) => item.group === group).map(
                      (item) => {
                        const isActive = activeSection === item.id;
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => setActiveSection(item.id)}
                              className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                                isActive
                                  ? "bg-yellow-50 font-semibold text-amber-700 ring-1 ring-yellow-200"
                                  : "font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-950"
                              }`}
                            >
                              <span className="truncate">{item.label}</span>
                              {item.method && (
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                    item.method === "POST"
                                      ? "bg-emerald-100 text-emerald-800"
                                      : "bg-sky-100 text-sky-800"
                                  }`}
                                >
                                  {item.method}
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      }
                    )}
                  </ul>
                </div>
              ))}
            </div>
          </aside>

          {/* Center Reference Documentation */}
          <section className="min-w-0 lg:col-span-5">
            {activeSection === "authentication" && (
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-yellow-300 bg-yellow-50 px-3 py-1 text-xs font-semibold text-amber-800">
                  <KeyRound className="h-3.5 w-3.5" />
                  API Authentication
                </div>
                <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-950">
                  Authenticate Your Requests
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">
                  Generate a secret API key from the{" "}
                  <Link
                    href="/api-keys"
                    className="font-semibold text-amber-700 underline decoration-yellow-400 underline-offset-4"
                  >
                    API Keys
                  </Link>{" "}
                  dashboard and send it with every request to{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-900">
                    /api/v1/extract
                  </code>
                  .
                </p>

                <div className="mt-6 space-y-5 border-t border-slate-200 pt-6">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-950">
                        X-API-Key
                      </span>
                      <span className="text-xs text-slate-500">header</span>
                      <span className="text-xs font-semibold text-emerald-700">
                        Recommended
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      Pass your <code className="font-mono text-xs">sk_...</code>{" "}
                      key directly:{" "}
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">
                        X-API-Key: sk_XXXXXX_...
                      </code>
                    </p>
                  </div>

                  <div className="border-t border-slate-100 pt-5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-slate-950">
                        Authorization
                      </span>
                      <span className="text-xs text-slate-500">header</span>
                      <span className="text-xs text-slate-500">Alternative</span>
                    </div>
                    <p className="mt-1 text-sm text-slate-600">
                      Supports Bearer API keys (
                      <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs">
                        Bearer sk_...
                      </code>
                      ) as well as login JWT access tokens.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-xs leading-relaxed text-amber-950">
                    <strong>Security note:</strong> Keep your{" "}
                    <code className="font-mono">sk_...</code> key on your server
                    only — never embed it in public frontend JavaScript or commit
                    it to Git.
                  </div>
                </div>
              </div>
            )}

            {(activeSection === "extract-json" ||
              activeSection === "extract-stream") && (
              <div>
                <h1 className="text-2xl font-bold tracking-tight text-slate-950">
                  {activeSection === "extract-stream"
                    ? "Extract Tables (Streaming)"
                    : "Extract Tables"}
                </h1>

                <div className="mt-3 flex items-center gap-2 overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 font-mono text-xs text-slate-800">
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-800">
                    POST
                  </span>
                  <span className="truncate">
                    {baseUrl}/api/v1/extract
                    {activeSection === "extract-stream"
                      ? "?streaming_response=true"
                      : ""}
                  </span>
                </div>

                <p className="mt-3 text-sm leading-relaxed text-slate-600">
                  {activeSection === "extract-stream"
                    ? "Streams real-time page-by-page NDJSON progress updates followed by the final summary and extracted HTML tables."
                    : "Detects table bounding boxes locally with ONNX, crops each table region, and returns structured HTML tables with summary metrics."}
                </p>

                {/* Headers */}
                <h2 className="mt-7 text-sm font-bold uppercase tracking-wider text-slate-900">
                  Headers
                </h2>
                <div className="mt-3 divide-y divide-slate-100 border-t border-slate-200">
                  <div className="py-3.5">
                    <div className="flex items-center gap-2 text-sm">
                      <code className="font-mono font-semibold text-slate-950">
                        X-API-Key
                      </code>
                      <span className="text-xs text-slate-500">string</span>
                      <span className="text-xs font-semibold text-rose-600">
                        Required
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Your secret API key (<code className="font-mono">sk_...</code>
                      ). Alternatively pass{" "}
                      <code className="font-mono">
                        Authorization: Bearer sk_...
                      </code>
                      .
                    </p>
                  </div>
                </div>

                {/* Query Params */}
                <h2 className="mt-6 text-sm font-bold uppercase tracking-wider text-slate-900">
                  Query Parameters
                </h2>
                <div className="mt-3 divide-y divide-slate-100 border-t border-slate-200">
                  <div className="py-3.5">
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <code className="font-mono font-semibold text-slate-950">
                        streaming_response
                      </code>
                      <span className="text-xs text-slate-500">boolean</span>
                      <span className="text-xs text-slate-500">
                        Optional &middot; Defaults to{" "}
                        {activeSection === "extract-stream" ? "true" : "false"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      When <code className="font-mono">false</code>, returns one
                      JSON response on completion. When{" "}
                      <code className="font-mono">true</code>, streams{" "}
                      <code className="font-mono">application/x-ndjson</code>{" "}
                      chunks as each page finishes.
                    </p>
                  </div>
                </div>

                {/* Request Body */}
                <h2 className="mt-6 text-sm font-bold uppercase tracking-wider text-slate-900">
                  Request Body (multipart/form-data)
                </h2>
                <div className="mt-3 divide-y divide-slate-100 border-t border-slate-200">
                  <div className="py-3.5">
                    <div className="flex items-center gap-2 text-sm">
                      <code className="font-mono font-semibold text-slate-950">
                        files
                      </code>
                      <span className="text-xs text-slate-500">
                        file[] (multipart)
                      </span>
                      <span className="text-xs font-semibold text-rose-600">
                        Required
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      One or more PDF or image files (
                      <code className="font-mono">
                        .pdf, .png, .jpg, .jpeg, .webp, .bmp, .tif, .tiff
                      </code>
                      ). Files are processed ephemerally and deleted immediately
                      after the request.
                    </p>
                  </div>
                </div>

                {/* Response Schema */}
                <h2 className="mt-6 text-sm font-bold uppercase tracking-wider text-slate-900">
                  Response Fields
                </h2>
                <div className="mt-3 divide-y divide-slate-100 border-t border-slate-200">
                  <div className="py-3.5">
                    <div className="flex items-center gap-2 text-sm">
                      <code className="font-mono font-semibold text-slate-950">
                        status
                      </code>
                      <span className="text-xs text-slate-500">string</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      <code className="font-mono">successful</code>,{" "}
                      <code className="font-mono">Partially Successful</code>,
                      or <code className="font-mono">failed</code> (plus{" "}
                      <code className="font-mono">processing</code> in stream
                      progress chunks).
                    </p>
                  </div>

                  <div className="py-3.5">
                    <div className="flex items-center gap-2 text-sm">
                      <code className="font-mono font-semibold text-slate-950">
                        summary
                      </code>
                      <span className="text-xs text-slate-500">object</span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      Counts for <code className="font-mono">total_files</code>,{" "}
                      <code className="font-mono">total_pages</code>,{" "}
                      <code className="font-mono">pages_with_tables</code>,{" "}
                      <code className="font-mono">pages_skipped</code>,{" "}
                      <code className="font-mono">total_tables_extracted</code>,
                      and <code className="font-mono">processing_time_seconds</code>
                      .
                    </p>
                  </div>

                  <div className="py-3.5">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-sm">
                        <code className="font-mono font-semibold text-slate-950">
                          result
                        </code>
                        <span className="text-xs text-slate-500">array</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowResultProps((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
                      >
                        {showResultProps ? (
                          <>
                            Hide properties
                            <ChevronDown className="h-3.5 w-3.5" />
                          </>
                        ) : (
                          <>
                            Show properties
                            <ChevronRight className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-1 text-xs text-slate-600">
                      List of processed files with extracted tables per page.
                    </p>

                    {showResultProps && (
                      <div className="mt-3 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                        <div>
                          <code className="font-mono font-semibold text-slate-900">
                            file_name
                          </code>{" "}
                          <span className="text-slate-500">string</span>
                          <p className="text-slate-600">
                            Original uploaded filename.
                          </p>
                        </div>
                        <div className="border-t border-slate-200/70 pt-2">
                          <code className="font-mono font-semibold text-slate-900">
                            pages[].page_number
                          </code>{" "}
                          <span className="text-slate-500">integer</span>
                          <p className="text-slate-600">
                            1-based page number where the table was found.
                          </p>
                        </div>
                        <div className="border-t border-slate-200/70 pt-2">
                          <code className="font-mono font-semibold text-slate-900">
                            pages[].bbox
                          </code>{" "}
                          <span className="text-slate-500">number[4]</span>
                          <p className="text-slate-600">
                            Bounding box coordinates{" "}
                            <code className="font-mono">[x0, y0, x1, y1]</code>.
                          </p>
                        </div>
                        <div className="border-t border-slate-200/70 pt-2">
                          <code className="font-mono font-semibold text-slate-900">
                            pages[].html_table
                          </code>{" "}
                          <span className="text-slate-500">string</span>
                          <p className="text-slate-600">
                            Clean <code className="font-mono">&lt;table&gt;...&lt;/table&gt;</code>{" "}
                            HTML preserving headers,{" "}
                            <code className="font-mono">rowspan</code>, and{" "}
                            <code className="font-mono">colspan</code>.
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeSection === "errors" && (
              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-semibold text-slate-700">
                  <BookOpen className="h-3.5 w-3.5" />
                  Reference
                </div>
                <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-950">
                  Supported Formats &amp; Status Codes
                </h1>
                <p className="mt-2 text-sm text-slate-600">
                  Validation rules and standard HTTP status codes returned by
                  the API.
                </p>

                <h2 className="mt-7 text-sm font-bold uppercase tracking-wider text-slate-900">
                  Allowed File Extensions
                </h2>
                <div className="mt-3 flex flex-wrap gap-2">
                  {[
                    ".pdf",
                    ".png",
                    ".jpg",
                    ".jpeg",
                    ".webp",
                    ".bmp",
                    ".tif",
                    ".tiff",
                  ].map((ext) => (
                    <span
                      key={ext}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-semibold text-slate-800"
                    >
                      {ext}
                    </span>
                  ))}
                </div>

                <h2 className="mt-7 text-sm font-bold uppercase tracking-wider text-slate-900">
                  HTTP Status Codes
                </h2>
                <div className="mt-3 divide-y divide-slate-100 border-t border-slate-200 text-xs">
                  <div className="flex items-start gap-4 py-3">
                    <code className="w-12 shrink-0 font-mono font-bold text-emerald-700">
                      200
                    </code>
                    <span className="text-slate-600">
                      Request succeeded (or NDJSON stream opened).
                    </span>
                  </div>
                  <div className="flex items-start gap-4 py-3">
                    <code className="w-12 shrink-0 font-mono font-bold text-amber-700">
                      400
                    </code>
                    <span className="text-slate-600">
                      Unsupported file extension, empty file, or unreadable PDF.
                    </span>
                  </div>
                  <div className="flex items-start gap-4 py-3">
                    <code className="w-12 shrink-0 font-mono font-bold text-rose-700">
                      401
                    </code>
                    <span className="text-slate-600">
                      Missing, expired, or invalid{" "}
                      <code className="font-mono">X-API-Key</code> / Bearer
                      token.
                    </span>
                  </div>
                  <div className="flex items-start gap-4 py-3">
                    <code className="w-12 shrink-0 font-mono font-bold text-rose-700">
                      422
                    </code>
                    <span className="text-slate-600">
                      Missing required <code className="font-mono">files</code>{" "}
                      multipart field or invalid query parameter type.
                    </span>
                  </div>
                  <div className="flex items-start gap-4 py-3">
                    <code className="w-12 shrink-0 font-mono font-bold text-rose-700">
                      500
                    </code>
                    <span className="text-slate-600">
                      Unexpected internal error during task initialization.
                    </span>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Right Sticky Code Snippets & Example Response */}
          <aside className="lg:col-span-5">
            <div className="sticky top-24 space-y-5">
              {/* Language Code Card */}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
                  <div className="flex items-center gap-2">
                    <Terminal className="h-3.5 w-3.5 text-slate-500" />
                    <select
                      aria-label="Select code language"
                      value={selectedLang}
                      onChange={(e) =>
                        setSelectedLang(e.target.value as SnippetLanguage)
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-800 outline-none transition focus:border-yellow-400"
                    >
                      {LANGUAGE_OPTIONS.map((lang) => (
                        <option key={lang.id} value={lang.id}>
                          {lang.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopy(activeSnippet, "code")}
                    aria-label="Copy code snippet"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-yellow-400 hover:bg-yellow-50"
                  >
                    {copiedCode ? (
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
                </div>

                <pre className="max-h-80 overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                  <code>{activeSnippet}</code>
                </pre>
              </div>

              {/* Example Response Card */}
              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5">
                  <span className="text-xs font-semibold text-slate-700">
                    Example Response
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopy(exampleResponse, "response")}
                    aria-label="Copy example response"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-yellow-400 hover:bg-yellow-50"
                  >
                    {copiedResponse ? (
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
                </div>

                <pre className="max-h-80 overflow-auto bg-slate-950 p-4 font-mono text-xs leading-relaxed text-emerald-300">
                  <code>{exampleResponse}</code>
                </pre>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
