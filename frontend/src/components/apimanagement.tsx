"use client";

import { useEffect, useState } from "react";
import {
  CategoryScale,
  Chart as ChartJS,
  type ChartData,
  type ChartOptions,
  Filler,
  LinearScale,
  LineElement,
  PointElement,
  Tooltip,
} from "chart.js";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  KeyRound,
  Layers,
  LayoutDashboard,
  Loader2,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import { Line } from "react-chartjs-2";

import AuthenticationModal, {
  type AuthModalMode,
} from "@/components/authentication";
import Navbar from "@/components/navbar";
import { useAuth } from "@/hooks/auth";
import {
  METRICS_PERIOD_OPTIONS,
  type MetricsChartPoint,
  type MetricsPeriod,
  useUsageMetrics,
} from "@/hooks/getmetrics";
import {
  type ApiKeyItem,
  type CreatedApiKeyResponse,
  EXPIRATION_OPTIONS,
  type ExpirationOption,
  useApiKeys,
} from "@/hooks/keymanager";

function formatDisplayDate(rawTs: string | null): string {
  if (!rawTs) {
    return "Never";
  }
  const isoCandidate = rawTs.includes("T")
    ? rawTs
    : `${rawTs.replace(" ", "T")}Z`;
  const parsed = new Date(isoCandidate);
  if (Number.isNaN(parsed.getTime())) {
    return rawTs;
  }
  const day = String(parsed.getDate()).padStart(2, "0");
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  const year = parsed.getFullYear();
  const hours24 = parsed.getHours();
  const ampm = hours24 >= 12 ? "PM" : "AM";
  const hours12 = String(hours24 % 12 || 12).padStart(2, "0");
  const minutes = String(parsed.getMinutes()).padStart(2, "0");
  const seconds = String(parsed.getSeconds()).padStart(2, "0");
  return `${day}/${month}/${year}, ${hours12}:${minutes}:${seconds} ${ampm}`;
}

type ManagementTab = "keys" | "usage";

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Filler
);

function TasksLineChart({ points }: { points: MetricsChartPoint[] }) {
  if (points.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center text-sm text-slate-500">
        No task activity recorded for this period yet.
      </div>
    );
  }

  const chartData: ChartData<"line"> = {
    labels: points.map((p) => p.label),
    datasets: [
      {
        label: "Tasks",
        data: points.map((p) => p.count),
        borderColor: "#eab308",
        backgroundColor: "rgba(250, 204, 21, 0.22)",
        fill: true,
        tension: 0.4,
        cubicInterpolationMode: "monotone",
        borderWidth: 2.5,
        pointRadius: 4,
        pointHoverRadius: 6,
        pointBackgroundColor: "#facc15",
        pointHoverBackgroundColor: "#ca8a04",
        pointBorderColor: "#ffffff",
        pointBorderWidth: 1.5,
      },
    ],
  };

  const options: ChartOptions<"line"> = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      mode: "index",
      intersect: false,
    },
    plugins: {
      legend: {
        display: false,
      },
      tooltip: {
        enabled: true,
        backgroundColor: "rgba(15, 23, 42, 0.95)",
        titleColor: "#e2e8f0",
        bodyColor: "#ffffff",
        padding: 10,
        cornerRadius: 10,
        displayColors: true,
        callbacks: {
          label: (ctx) => ` Tasks: ${ctx.parsed.y ?? 0}`,
        },
      },
    },
    scales: {
      x: {
        grid: {
          display: false,
        },
        ticks: {
          color: "#64748b",
          maxTicksLimit: 8,
          font: {
            size: 11,
          },
        },
      },
      y: {
        beginAtZero: true,
        suggestedMax: 4,
        border: {
          display: false,
        },
        grid: {
          color: "#f1f5f9",
        },
        ticks: {
          precision: 0,
          color: "#64748b",
          font: {
            size: 11,
          },
        },
      },
    },
  };

  return (
    <div className="h-64 w-full sm:h-72">
      <Line data={chartData} options={options} />
    </div>
  );
}

export default function ApiManagement() {
  const { user, isAuthenticated, logout } = useAuth();
  const [activeTab, setActiveTab] = useState<ManagementTab>("keys");
  const [metricsPeriod, setMetricsPeriod] = useState<MetricsPeriod>("weeks");

  const {
    keys,
    isLoading,
    error: fetchError,
    createKey,
    updateKeyName,
    deleteKey,
    clearKeys,
  } = useApiKeys(isAuthenticated);

  const {
    data: metricsData,
    isLoading: metricsLoading,
    error: metricsError,
    refreshMetrics,
    clearMetrics,
  } = useUsageMetrics(isAuthenticated && activeTab === "usage", metricsPeriod);

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<AuthModalMode>("login");

  // Create modal state
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [createName, setCreateName] = useState("");
  const [createExpiration, setCreateExpiration] =
    useState<ExpirationOption>("never");
  const [createSubmitting, setCreateSubmitting] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Secret reveal modal state (shown once after creation)
  const [revealedKey, setRevealedKey] = useState<CreatedApiKeyResponse | null>(
    null
  );
  const [copiedSecret, setCopiedSecret] = useState(false);

  // Update name modal state
  const [editingKey, setEditingKey] = useState<ApiKeyItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Delete confirmation modal state
  const [deletingKey, setDeletingKey] = useState<ApiKeyItem | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (isCreateOpen && !createSubmitting) {
        setIsCreateOpen(false);
      } else if (revealedKey) {
        setRevealedKey(null);
      } else if (editingKey && !editSubmitting) {
        setEditingKey(null);
      } else if (deletingKey && !deleteSubmitting) {
        setDeletingKey(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [
    isCreateOpen,
    createSubmitting,
    revealedKey,
    editingKey,
    editSubmitting,
    deletingKey,
    deleteSubmitting,
  ]);

  const openLoginModal = (mode: AuthModalMode = "login") => {
    setAuthModalMode(mode);
    setIsAuthModalOpen(true);
  };

  const handleLogout = () => {
    clearKeys();
    clearMetrics();
    logout();
  };

  const openCreateModal = () => {
    setCreateName("");
    setCreateExpiration("never");
    setCreateError(null);
    setIsCreateOpen(true);
  };

  const handleCreateSubmit = async (
    event: React.FormEvent<HTMLFormElement>
  ) => {
    event.preventDefault();
    if (createSubmitting) {
      return;
    }
    const trimmed = createName.trim();
    if (!trimmed) {
      setCreateError("Please enter a name for the API key.");
      return;
    }

    setCreateSubmitting(true);
    setCreateError(null);
    try {
      const created = await createKey(trimmed, createExpiration);
      setIsCreateOpen(false);
      setCopiedSecret(false);
      setRevealedKey(created);
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : "Failed to create API key."
      );
    } finally {
      setCreateSubmitting(false);
    }
  };

  const handleCopyRevealedKey = async () => {
    if (!revealedKey) {
      return;
    }
    try {
      await navigator.clipboard.writeText(revealedKey.api_key);
      setCopiedSecret(true);
    } catch {
      setCopiedSecret(false);
    }
  };

  const openEditModal = (item: ApiKeyItem) => {
    setEditingKey(item);
    setEditName(item.name);
    setEditError(null);
  };

  const handleEditSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingKey || editSubmitting) {
      return;
    }
    const trimmed = editName.trim();
    if (!trimmed) {
      setEditError("API key name cannot be empty.");
      return;
    }

    setEditSubmitting(true);
    setEditError(null);
    try {
      await updateKeyName(editingKey.key_id, trimmed);
      setEditingKey(null);
    } catch (err) {
      setEditError(
        err instanceof Error ? err.message : "Failed to update API key."
      );
    } finally {
      setEditSubmitting(false);
    }
  };

  const openDeleteModal = (item: ApiKeyItem) => {
    setDeletingKey(item);
    setDeleteError(null);
  };

  const handleConfirmDelete = async () => {
    if (!deletingKey || deleteSubmitting) {
      return;
    }
    setDeleteSubmitting(true);
    setDeleteError(null);
    try {
      await deleteKey(deletingKey.key_id);
      setDeletingKey(null);
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : "Failed to delete API key."
      );
    } finally {
      setDeleteSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-white text-slate-900">
      <Navbar
        activeTab="api"
        onLoginClick={() => openLoginModal("login")}
        isAuthenticated={isAuthenticated}
        user={user}
        onLogout={handleLogout}
      />

      {isAuthModalOpen && (
        <AuthenticationModal
          isOpen={isAuthModalOpen}
          initialMode={authModalMode}
          reasonMessage="Sign in to create and manage your API keys."
          onClose={() => setIsAuthModalOpen(false)}
          onSuccess={() => setIsAuthModalOpen(false)}
        />
      )}

      <main className="mx-auto max-w-5xl px-4 py-12 sm:px-6">
        {!isAuthenticated ? (
          <div className="mx-auto max-w-lg rounded-3xl border border-yellow-200 bg-yellow-50/40 p-8 text-center shadow-xs">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-yellow-400 text-slate-950">
              <KeyRound className="h-6 w-6" />
            </div>
            <h1 className="mt-4 text-2xl font-bold text-slate-950">
              API Keys
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Sign in to generate, manage, and revoke your personal API keys.
            </p>
            <button
              type="button"
              onClick={() => openLoginModal("login")}
              className="mt-6 inline-flex items-center justify-center rounded-xl bg-yellow-400 px-5 py-2.5 text-sm font-semibold text-slate-950 shadow-xs transition hover:bg-yellow-300"
            >
              Login to Continue
            </button>
          </div>
        ) : (
          <>
            {/* Tab Switcher: [ (Settings) API Keys | (Dashboard) Usage ] */}
            <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div
                role="tablist"
                aria-label="API Management Sections"
                className="inline-flex items-center rounded-2xl border border-slate-200 bg-slate-50 p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "keys"}
                  onClick={() => setActiveTab("keys")}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                    activeTab === "keys"
                      ? "bg-white text-slate-950 shadow-xs"
                      : "text-slate-600 hover:text-slate-950"
                  }`}
                >
                  <Settings className="h-4 w-4 text-amber-600" />
                  API Keys
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "usage"}
                  onClick={() => setActiveTab("usage")}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                    activeTab === "usage"
                      ? "bg-white text-slate-950 shadow-xs"
                      : "text-slate-600 hover:text-slate-950"
                  }`}
                >
                  <LayoutDashboard className="h-4 w-4 text-amber-600" />
                  Usage
                </button>
              </div>
            </div>

            {activeTab === "keys" ? (
              <>
                {/* Header Row */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-950">
                      API Keys
                    </h1>
                    <p className="mt-1 text-sm text-slate-600">
                      Manage your project API keys. Remember to keep your API
                      keys safe to prevent unauthorized access.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 shadow-xs transition hover:border-yellow-400 hover:bg-yellow-50"
                  >
                    <Plus className="h-4 w-4" />
                    Create API Key
                  </button>
                </div>

                {fetchError && (
                  <div className="mt-6 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{fetchError}</span>
                  </div>
                )}

                {/* API Keys Table */}
                <div className="mt-8 overflow-x-auto">
                  <table className="w-full min-w-[680px] border-collapse text-left">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                        <th className="py-3 pr-4">Name</th>
                        <th className="px-4 py-3">Secret Key</th>
                        <th className="px-4 py-3">Created</th>
                        <th className="px-4 py-3">Last Used</th>
                        <th className="px-4 py-3">Expires</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="py-3 pl-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {isLoading && keys.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="py-12 text-center text-slate-500"
                          >
                            <span className="inline-flex items-center gap-2">
                              <Loader2 className="h-4 w-4 animate-spin text-yellow-500" />
                              Loading API keys...
                            </span>
                          </td>
                        </tr>
                      ) : keys.length === 0 ? (
                        <tr>
                          <td
                            colSpan={7}
                            className="py-12 text-center text-slate-500"
                          >
                            No API keys created yet. Click{" "}
                            <span className="font-semibold text-slate-900">
                              + Create API Key
                            </span>{" "}
                            to generate your first key.
                          </td>
                        </tr>
                      ) : (
                        keys.map((item) => (
                          <tr
                            key={item.key_id}
                            className="transition hover:bg-yellow-50/30"
                          >
                            <td className="py-4 pr-4 font-medium text-slate-950">
                              {item.name}
                            </td>
                            <td className="px-4 py-4 font-mono text-xs text-slate-700">
                              {item.key_prefix}...
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-slate-700">
                              {formatDisplayDate(item.created_at)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-slate-700">
                              {formatDisplayDate(item.last_used_at)}
                            </td>
                            <td className="whitespace-nowrap px-4 py-4 text-slate-700">
                              {item.expires_at
                                ? formatDisplayDate(item.expires_at)
                                : "Never"}
                            </td>
                            <td className="px-4 py-4">
                              <span
                                className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                  item.is_active
                                    ? "bg-emerald-100 text-emerald-800"
                                    : "bg-rose-100 text-rose-700"
                                }`}
                              >
                                {item.is_active ? "Active" : "Inactive"}
                              </span>
                            </td>
                            <td className="py-4 pl-4 text-right">
                              <div className="inline-flex items-center justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => openEditModal(item)}
                                  aria-label={`Edit ${item.name}`}
                                  title="Rename API key"
                                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:border-yellow-400 hover:bg-yellow-50 hover:text-slate-950"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openDeleteModal(item)}
                                  aria-label={`Delete ${item.name}`}
                                  title="Delete API key"
                                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-100 bg-rose-50/70 text-rose-600 transition hover:border-rose-300 hover:bg-rose-100"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <>
                {/* Usage Metrics Header + Period Filter */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h1 className="text-2xl font-bold tracking-tight text-slate-950">
                      Usage Metrics
                    </h1>
                    <p className="mt-1 text-sm text-slate-600">
                      Track extracted tables, processed pages, latency, and
                      daily task activity.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1">
                      {METRICS_PERIOD_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setMetricsPeriod(opt.value)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            metricsPeriod === opt.value
                              ? "bg-yellow-400 text-slate-950 shadow-xs"
                              : "text-slate-600 hover:text-slate-950"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <button
                      type="button"
                      onClick={() => void refreshMetrics()}
                      disabled={metricsLoading}
                      aria-label="Refresh metrics"
                      title="Refresh metrics"
                      className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:border-yellow-400 hover:bg-yellow-50 hover:text-slate-950 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-4 w-4 ${
                          metricsLoading ? "animate-spin" : ""
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {metricsError && (
                  <div className="mt-6 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{metricsError}</span>
                  </div>
                )}

                {metricsLoading && !metricsData ? (
                  <div className="mt-10 flex items-center justify-center rounded-3xl border border-slate-200 bg-white py-20 text-sm text-slate-500">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="h-4 w-4 animate-spin text-yellow-500" />
                      Loading usage metrics...
                    </span>
                  </div>
                ) : (
                  <>
                    {/* KPI Cards */}
                    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                        <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                          <span>Tables Extracted</span>
                          <Table2 className="h-4 w-4 text-amber-600" />
                        </div>
                        <p className="mt-3 text-2xl font-extrabold text-slate-950">
                          {(metricsData?.kpis.tables_extracted ?? 0).toLocaleString()}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                        <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                          <span>Pages Processed</span>
                          <Layers className="h-4 w-4 text-amber-600" />
                        </div>
                        <p className="mt-3 text-2xl font-extrabold text-slate-950">
                          {(metricsData?.kpis.pages_processed ?? 0).toLocaleString()}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                        <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                          <span>Files Processed</span>
                          <FileText className="h-4 w-4 text-amber-600" />
                        </div>
                        <p className="mt-3 text-2xl font-extrabold text-slate-950">
                          {(metricsData?.kpis.files_processed ?? 0).toLocaleString()}
                        </p>
                      </div>

                      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                        <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                          <span>Success Rate</span>
                          <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                        </div>
                        <p className="mt-3 text-2xl font-extrabold text-slate-950">
                          {metricsData?.kpis.success_rate ?? 0}%
                        </p>
                      </div>

                      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
                        <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-500">
                          <span>Avg Latency</span>
                          <Clock className="h-4 w-4 text-amber-600" />
                        </div>
                        <p className="mt-3 text-2xl font-extrabold text-slate-950">
                          {metricsData?.kpis.avg_processing_latency ?? 0}s
                        </p>
                      </div>
                    </div>

                    {/* Line Chart */}
                    <div className="mt-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-xs">
                      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h2 className="text-base font-bold text-slate-950">
                            {metricsPeriod === "years"
                              ? "Tasks per Month"
                              : "Tasks per Day"}
                          </h2>
                          <p className="text-xs text-slate-500">
                            Total tasks in selected period:{" "}
                            <span className="font-semibold text-slate-800">
                              {metricsData?.kpis.total_tasks ?? 0}
                            </span>
                          </p>
                        </div>
                        {metricsLoading && (
                          <Loader2 className="h-4 w-4 animate-spin text-yellow-500" />
                        )}
                      </div>

                      <TasksLineChart points={metricsData?.chart ?? []} />
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
      </main>

      {/* Create API Key Modal */}
      {isCreateOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-key-title"
          onClick={() => !createSubmitting && setIsCreateOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-yellow-200 bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="create-key-title"
                  className="text-lg font-bold text-slate-950"
                >
                  Create API Key
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Give your key a name and choose when it expires.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !createSubmitting && setIsCreateOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="api-key-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Key Name
                </label>
                <input
                  id="api-key-name"
                  type="text"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  maxLength={120}
                  placeholder="e.g. Production Backend"
                  autoFocus
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-yellow-400 focus:ring-2 focus:ring-yellow-200"
                />
              </div>

              <div>
                <label
                  htmlFor="api-key-expiration"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Expiration
                </label>
                <select
                  id="api-key-expiration"
                  value={createExpiration}
                  onChange={(e) =>
                    setCreateExpiration(e.target.value as ExpirationOption)
                  }
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-yellow-400 focus:ring-2 focus:ring-yellow-200"
                >
                  {EXPIRATION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {createError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{createError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  disabled={createSubmitting}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createSubmitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-4 py-2 text-sm font-semibold text-slate-950 shadow-xs transition hover:bg-yellow-300 disabled:opacity-50"
                >
                  {createSubmitting && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Create Key
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Secret Key Reveal & Copy Modal */}
      {revealedKey && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reveal-key-title"
          onClick={() => setRevealedKey(null)}
        >
          <div
            className="w-full max-w-lg rounded-3xl border border-yellow-300 bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="reveal-key-title"
                  className="text-lg font-bold text-slate-950"
                >
                  Save Your Secret Key
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Key created for{" "}
                  <span className="font-semibold text-slate-800">
                    {revealedKey.name}
                  </span>
                  .
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRevealedKey(null)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                Please copy and store this API key securely now. For security,
                you will not be able to view it again after closing this popup.
              </span>
            </div>

            <div className="mt-4 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap px-1 font-mono text-xs text-slate-900">
                {revealedKey.api_key}
              </code>
              <button
                type="button"
                onClick={handleCopyRevealedKey}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-yellow-400 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-yellow-300"
              >
                {copiedSecret ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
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

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setRevealedKey(null)}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Update Key Name Modal */}
      {editingKey && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="update-key-title"
          onClick={() => !editSubmitting && setEditingKey(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-yellow-200 bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="update-key-title"
                  className="text-lg font-bold text-slate-950"
                >
                  Update API Key Name
                </h2>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  {editingKey.key_prefix}...
                </p>
              </div>
              <button
                type="button"
                onClick={() => !editSubmitting && setEditingKey(null)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="edit-api-key-name"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Name
                </label>
                <input
                  id="edit-api-key-name"
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  maxLength={120}
                  autoFocus
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-yellow-400 focus:ring-2 focus:ring-yellow-200"
                />
              </div>

              {editError && (
                <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{editError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingKey(null)}
                  disabled={editSubmitting}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editSubmitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-yellow-400 px-4 py-2 text-sm font-semibold text-slate-950 shadow-xs transition hover:bg-yellow-300 disabled:opacity-50"
                >
                  {editSubmitting && (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  )}
                  Save Name
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Key Confirmation Modal */}
      {deletingKey && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-key-title"
          onClick={() => !deleteSubmitting && setDeletingKey(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl border border-rose-200 bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="delete-key-title"
                  className="text-lg font-bold text-slate-950"
                >
                  Delete API Key
                </h2>
                <p className="mt-1 text-xs text-slate-600">
                  Are you sure you want to delete{" "}
                  <span className="font-semibold text-slate-900">
                    {deletingKey.name}
                  </span>{" "}
                  (<span className="font-mono">{deletingKey.key_prefix}...</span>
                  )? Any application using this key will stop working
                  immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !deleteSubmitting && setDeletingKey(null)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {deleteError && (
              <div className="mt-4 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{deleteError}</span>
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeletingKey(null)}
                disabled={deleteSubmitting}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleteSubmitting}
                className="inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-rose-500 disabled:opacity-50"
              >
                {deleteSubmitting && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Delete Key
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
