import { useEffect, useRef, useState } from "react";
import { animate, spring } from "animejs";
import { Globe, Loader2, X } from "lucide-react";

interface ImportUrlModalProps {
  collectionName?: string | null;
  onClose: () => void;
  onImport: (url: string) => Promise<void>;
}

export function ImportUrlModal({
  collectionName,
  onClose,
  onImport,
}: ImportUrlModalProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cardRef.current) {
      animate(cardRef.current, {
        opacity: [0, 1],
        scale: [0.95, 1],
        translateY: [8, 0],
        ease: spring({ bounce: 0.18, duration: 340 }),
      });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !loading) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, loading]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      await onImport(trimmed);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      onClick={() => {
        if (!loading) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm"
    >
      <div
        ref={cardRef}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[460px] rounded-[20px] border border-neutral-200/80 bg-white p-6 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.3)] dark:border-neutral-800 dark:bg-[#16161A]"
      >
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-neutral-500" />
            <h2 className="text-[15px] font-semibold text-neutral-900 dark:text-white">
              Import from Link
            </h2>
          </div>
          <button
            type="button"
            disabled={loading}
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mb-4 text-[12.5px] leading-relaxed text-neutral-500 dark:text-neutral-400">
          Paste any public link from <strong>X</strong> (photos or video),{" "}
          <strong>YouTube</strong>, <strong>Vimeo</strong>, Dribbble, or a direct
          image/video URL. Tip: you can also just copy a link and press{" "}
          <kbd className="rounded bg-neutral-100 px-1.5 py-0.5 text-[11px] dark:bg-neutral-800">
            ⌘V
          </kbd>{" "}
          anywhere in Nifty.
        </p>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <input
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            disabled={loading}
            placeholder="https://x.com/designer/status/…"
            autoFocus
            className="h-10 w-full rounded-[11px] border border-neutral-200 bg-neutral-50/70 px-3.5 text-[13px] text-neutral-900 placeholder-neutral-400 outline-none focus:border-neutral-900 focus:bg-white dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:border-neutral-400"
          />

          {error && (
            <div className="rounded-[10px] bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between pt-1">
            <span className="text-[11.5px] text-neutral-400">
              {collectionName ? `Saving into "${collectionName}"` : "Saving to Library"}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={onClose}
                className="h-9 rounded-full px-4 text-[13px] font-medium text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!url.trim() || loading}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#111113] px-5 text-[13px] font-medium text-white transition hover:opacity-90 disabled:opacity-40 dark:bg-white dark:text-[#111113]"
              >
                {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>{loading ? "Fetching…" : "Import"}</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
