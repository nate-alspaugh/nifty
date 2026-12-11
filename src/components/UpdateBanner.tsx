import { useEffect, useRef, useState } from "react";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { animate, spring } from "animejs";
import { ArrowDownToLine, Loader2, Sparkles, X } from "lucide-react";

export function UpdateBanner() {
  const [update, setUpdate] = useState<Update | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [progressPct, setProgressPct] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bannerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const found = await check();
        if (active && found) {
          setUpdate(found);
        }
      } catch {
        // Silent background check: ignore when offline or before first release exists
      }
    }, 2500);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (update && !dismissed && bannerRef.current) {
      animate(bannerRef.current, {
        opacity: [0, 1],
        translateY: [14, 0],
        scale: [0.96, 1],
        ease: spring({ bounce: 0.18, duration: 360 }),
      });
    }
  }, [update, dismissed]);

  if (!update || dismissed) return null;

  const handleInstall = async () => {
    if (installing) return;
    setInstalling(true);
    setError(null);
    setProgressPct(0);

    try {
      let totalBytes = 0;
      let downloadedBytes = 0;

      await update.downloadAndInstall((event) => {
        if (event.event === "Started") {
          totalBytes = event.data.contentLength ?? 0;
        } else if (event.event === "Progress") {
          downloadedBytes += event.data.chunkLength;
          if (totalBytes > 0) {
            setProgressPct(Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)));
          }
        } else if (event.event === "Finished") {
          setProgressPct(100);
        }
      });

      await relaunch();
    } catch (err) {
      setInstalling(false);
      setError(String(err));
    }
  };

  return (
    <div
      ref={bannerRef}
      className="fixed bottom-6 left-6 z-40 flex max-w-[380px] flex-col gap-2 rounded-[16px] border border-neutral-200/90 bg-white/95 px-4 py-3 text-neutral-900 shadow-[0_18px_48px_-12px_rgba(0,0,0,0.22)] backdrop-blur-xl dark:border-neutral-800 dark:bg-[#19191F]/95 dark:text-white"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EE2E13] text-white">
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-[12.5px] font-semibold leading-tight">
              Nifty v{update.version} is available
            </div>
            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {installing
                ? progressPct !== null
                  ? `Downloading update… ${progressPct}%`
                  : "Installing update…"
                : "Ready to install in place"}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={installing}
            onClick={handleInstall}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#111113] px-3 text-[11.5px] font-semibold text-white transition hover:opacity-90 disabled:opacity-50 dark:bg-white dark:text-[#111113]"
          >
            {installing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ArrowDownToLine className="h-3.5 w-3.5" />
            )}
            <span>{installing ? "Updating…" : "Update"}</span>
          </button>

          {!installing && (
            <button
              type="button"
              onClick={() => setDismissed(true)}
              title="Dismiss"
              className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-neutral-800 dark:hover:bg-neutral-800 dark:hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {installing && progressPct !== null && (
        <div className="h-1 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
          <div
            className="h-full rounded-full bg-[#EE2E13] transition-all duration-150"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {error && (
        <p className="text-[11px] text-red-600 dark:text-red-400">{error}</p>
      )}
    </div>
  );
}
