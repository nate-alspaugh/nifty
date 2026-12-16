import { useEffect, useRef, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { relaunch } from "@tauri-apps/plugin-process";
import { check } from "@tauri-apps/plugin-updater";
import { animate, spring } from "animejs";
import {
  ArrowDownToLine,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  FolderSearch,
  Loader2,
  Plug,
  RefreshCw,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";
import { api } from "../lib/api";
import type { EmbedStatus, Settings } from "../types";

interface SettingsModalProps {
  settings: Settings;
  embedStatus: EmbedStatus | null;
  onReindexEmbeddings: (forceAll: boolean) => Promise<void>;
  onClose: () => void;
  onSaved: (next: Settings) => void;
}

export function SettingsModal({
  settings,
  embedStatus,
  onReindexEmbeddings,
  onClose,
  onSaved,
}: SettingsModalProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [modelPath, setModelPath] = useState(settings.modelPath);
  const [litertBin, setLitertBin] = useState(settings.litertBin);
  const [backend, setBackend] = useState(settings.backend || "gpu");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [copiedMcp, setCopiedMcp] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "err"; msg: string } | null>(null);
  const [appVersion, setAppVersion] = useState("0.1.0");
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateMsg, setUpdateMsg] = useState<string | null>(null);

  useEffect(() => {
    getVersion().then(setAppVersion).catch(() => {});
  }, []);

  const handleCheckUpdates = async () => {
    setCheckingUpdate(true);
    setUpdateMsg(null);
    try {
      const found = await check();
      if (!found) {
        setUpdateMsg(`Nifty v${appVersion} is up to date.`);
      } else {
        setUpdateMsg(`Downloading Nifty v${found.version}…`);
        await found.downloadAndInstall();
        await relaunch();
      }
    } catch {
      setUpdateMsg("No published updates found yet.");
    } finally {
      setCheckingUpdate(false);
    }
  };

  useEffect(() => {
    if (cardRef.current) {
      animate(cardRef.current, {
        opacity: [0, 1],
        scale: [0.95, 1],
        translateY: [8, 0],
        ease: spring({ bounce: 0.18, duration: 360 }),
      });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        nifty: {
          command: settings.mcpBinaryPath,
          args: [],
        },
      },
    },
    null,
    2,
  );

  const handleBrowseModel = async () => {
    const selected = await openFileDialog({
      multiple: false,
      filters: [{ name: "LiteRT-LM Model", extensions: ["litertlm"] }],
    });
    if (typeof selected === "string" && selected) {
      setModelPath(selected);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setStatus(null);
    try {
      const updated = await api.saveSettings({
        modelPath: modelPath.trim(),
        litertBin: litertBin.trim(),
        backend,
      });
      onSaved(updated);
      setStatus({ kind: "ok", msg: "Local Gemma 4 settings saved." });
    } catch (err) {
      setStatus({ kind: "err", msg: String(err) });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setStatus(null);
    try {
      const msg = await api.testLocalGemma({
        modelPathOverride: modelPath.trim(),
        litertBinOverride: litertBin.trim(),
        backendOverride: backend,
      });
      setStatus({ kind: "ok", msg });
    } catch (err) {
      setStatus({ kind: "err", msg: String(err) });
    } finally {
      setTesting(false);
    }
  };

  const handleCopyMcp = async () => {
    try {
      await navigator.clipboard.writeText(mcpSnippet);
      setCopiedMcp(true);
      setTimeout(() => setCopiedMcp(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
    >
      <div
        ref={cardRef}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[540px] overflow-hidden rounded-[20px] border border-neutral-200/80 bg-white shadow-[0_28px_70px_-16px_rgba(0,0,0,0.3)] dark:border-neutral-800 dark:bg-[#16161A]"
      >
        <div className="flex items-center justify-between border-b border-neutral-100 px-6 py-4 dark:border-neutral-800">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-neutral-500" />
            <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-neutral-900 dark:text-white">
              Nifty Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="nifty-scroll max-h-[80vh] space-y-5 overflow-y-auto p-6">
          {/* LOCAL GEMMA 4 SECTION */}
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4 text-neutral-500" />
                <h3 className="text-[13px] font-semibold text-neutral-900 dark:text-white">
                  Local Gemma 4 Vision
                </h3>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  settings.modelReady
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                    : "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    settings.modelReady ? "bg-emerald-500" : "bg-amber-500"
                  }`}
                />
                {settings.modelReady ? "On-device ready" : "Model not found"}
              </span>
            </div>

            <div>
              <label className="mb-1.5 block text-[12px] font-medium text-neutral-600 dark:text-neutral-400">
                Gemma 4 Model File (.litertlm)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={modelPath}
                  onChange={(e) => setModelPath(e.target.value)}
                  placeholder="/Users/you/models/gemma-4-E2B/gemma-4-E2B-it.litertlm"
                  className="h-9 flex-1 rounded-[10px] border border-neutral-200 bg-neutral-50/70 px-3 font-mono text-[12px] text-neutral-900 placeholder-neutral-400 outline-none focus:border-neutral-900 focus:bg-white dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:border-neutral-400"
                />
                <button
                  type="button"
                  onClick={handleBrowseModel}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-neutral-200 px-3 text-[12px] font-medium text-neutral-700 transition hover:bg-neutral-50 dark:border-neutral-800 dark:text-neutral-300 dark:hover:bg-neutral-800"
                >
                  <FolderSearch className="h-3.5 w-3.5" />
                  <span>Browse</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="mb-1.5 block text-[12px] font-medium text-neutral-600 dark:text-neutral-400">
                  litert-lm Binary
                </label>
                <input
                  type="text"
                  value={litertBin}
                  onChange={(e) => setLitertBin(e.target.value)}
                  className="h-9 w-full rounded-[10px] border border-neutral-200 bg-neutral-50/70 px-3 font-mono text-[12px] text-neutral-900 outline-none focus:border-neutral-900 focus:bg-white dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:border-neutral-400"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-neutral-600 dark:text-neutral-400">
                  Accelerator
                </label>
                <select
                  value={backend}
                  onChange={(e) => setBackend(e.target.value)}
                  className="h-9 w-full rounded-[10px] border border-neutral-200 bg-neutral-50/70 px-2.5 text-[12.5px] text-neutral-900 outline-none focus:border-neutral-900 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100"
                >
                  <option value="gpu">GPU (Metal)</option>
                  <option value="cpu">CPU</option>
                </select>
              </div>
            </div>

            {status && (
              <div
                className={`flex items-center gap-2 rounded-[11px] px-3.5 py-2.5 text-[12.5px] ${
                  status.kind === "ok"
                    ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"
                }`}
              >
                {status.kind === "ok" ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                ) : (
                  <XCircle className="h-4 w-4 shrink-0" />
                )}
                <span>{status.msg}</span>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                disabled={testing}
                onClick={handleTest}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-neutral-200 px-4 text-[12.5px] font-medium text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
              >
                {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>Test Gemma 4</span>
              </button>

              <button
                type="submit"
                disabled={saving}
                className="h-9 rounded-full bg-[#111113] px-5 text-[12.5px] font-medium text-white transition hover:opacity-90 disabled:opacity-50 dark:bg-white dark:text-[#111113]"
              >
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </div>

          {/* EMBEDDINGGEMMA 2 MULTIMODAL SEARCH SECTION */}
          <div className="border-t border-neutral-100 pt-5 dark:border-neutral-800">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-neutral-500" />
                <div>
                  <h3 className="text-[13px] font-semibold text-neutral-900 dark:text-white">
                    EmbeddingGemma 2 Visual Search
                  </h3>
                  <p className="text-[11.5px] text-neutral-400">
                    {embedStatus?.ready
                      ? `${embedStatus.indexedCount} / ${embedStatus.totalCount} indexed · ${
                          embedStatus.running
                            ? `${embedStatus.device.toUpperCase()} ${embedStatus.dtype}`
                            : "warm on demand"
                        }`
                      : "Python sidecar not installed (~/.nifty/embed-venv)"}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={!embedStatus?.ready || embedStatus?.indexing}
                onClick={() =>
                  onReindexEmbeddings(
                    Boolean(
                      embedStatus &&
                        embedStatus.indexedCount >= embedStatus.totalCount &&
                        embedStatus.totalCount > 0,
                    ),
                  )
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-neutral-200 px-3.5 text-[12px] font-medium text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${embedStatus?.indexing ? "animate-spin" : ""}`} />
                <span>
                  {embedStatus?.indexing
                    ? "Indexing…"
                    : embedStatus &&
                        embedStatus.indexedCount >= embedStatus.totalCount &&
                        embedStatus.totalCount > 0
                      ? "Re-index All"
                      : "Index Library"}
                </span>
              </button>
            </div>

            {embedStatus && embedStatus.totalCount > 0 && (
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-neutral-100 dark:bg-neutral-800">
                <div
                  className="h-full rounded-full bg-neutral-900 transition-all duration-300 dark:bg-white"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round((embedStatus.indexedCount / embedStatus.totalCount) * 100),
                    )}%`,
                  }}
                />
              </div>
            )}

            {embedStatus?.lastError && (
              <p className="mt-2 text-[11.5px] text-red-500">{embedStatus.lastError}</p>
            )}
          </div>

          {/* MCP INTEGRATION SECTION */}
          <div className="border-t border-neutral-100 pt-5 dark:border-neutral-800">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plug className="h-4 w-4 text-neutral-500" />
                <h3 className="text-[13px] font-semibold text-neutral-900 dark:text-white">
                  MCP Visual Taste Server
                </h3>
              </div>
              <button
                type="button"
                onClick={handleCopyMcp}
                className="inline-flex items-center gap-1 rounded-full border border-neutral-200 px-2.5 py-1 text-[11.5px] font-medium text-neutral-700 transition hover:bg-neutral-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
              >
                {copiedMcp ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-500" />
                    <span>Copied JSON</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Copy Config</span>
                  </>
                )}
              </button>
            </div>

            <p className="mb-2.5 text-[12px] leading-relaxed text-neutral-500 dark:text-neutral-400">
              Wired to Antigravity so you can say{" "}
              <span className="italic text-neutral-700 dark:text-neutral-300">
                &ldquo;use my Branding collection from Nifty for visual taste&rdquo;
              </span>{" "}
              or paste any{" "}
              <code className="rounded bg-neutral-100 px-1 py-0.5 text-[11px] dark:bg-neutral-800">
                nifty://item/…
              </code>{" "}
              ref.
            </p>

            <pre className="overflow-x-auto rounded-[11px] border border-neutral-200/80 bg-neutral-50 p-3 font-mono text-[11px] leading-relaxed text-neutral-700 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-300">
              {mcpSnippet}
            </pre>
          </div>

          {/* APP UPDATES SECTION */}
          <div className="border-t border-neutral-100 pt-5 dark:border-neutral-800">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ArrowDownToLine className="h-4 w-4 text-neutral-500" />
                <div>
                  <h3 className="text-[13px] font-semibold text-neutral-900 dark:text-white">
                    App Updates
                  </h3>
                  <p className="text-[11.5px] text-neutral-400">
                    Current version: v{appVersion} · checks automatically on launch
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={checkingUpdate}
                onClick={handleCheckUpdates}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-neutral-200 px-3.5 text-[12px] font-medium text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? "animate-spin" : ""}`} />
                <span>{checkingUpdate ? "Checking…" : "Check for Updates"}</span>
              </button>
            </div>

            {updateMsg && (
              <p className="mt-2 text-[12px] text-neutral-500 dark:text-neutral-400">
                {updateMsg}
              </p>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
