import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { mediaUrl } from "../lib/api";
import type { Item } from "../types";

interface ConfirmDeleteModalProps {
  items: Item[];
  onCancel: () => void;
  onConfirm: () => Promise<void>;
}

export function ConfirmDeleteModal({
  items,
  onCancel,
  onConfirm,
}: ConfirmDeleteModalProps) {
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (!deleting) onCancel();
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        if (!deleting) {
          setDeleting(true);
          onConfirm().finally(() => setDeleting(false));
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [deleting, onCancel, onConfirm]);

  const handleConfirm = async () => {
    if (deleting) return;
    setDeleting(true);
    try {
      await onConfirm();
    } finally {
      setDeleting(false);
    }
  };

  const count = items.length;
  const previews = items.slice(0, 3);

  return (
    <div
      onClick={() => {
        if (!deleting) onCancel();
      }}
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-title"
        className="w-full max-w-[380px] overflow-hidden rounded-[20px] border border-neutral-200/85 bg-white p-5 shadow-2xl dark:border-neutral-800 dark:bg-[#17171B]"
      >
        <div className="flex items-start gap-3.5">
          {previews.length === 1 && previews[0].thumbPath ? (
            <img
              src={mediaUrl(previews[0].thumbPath)}
              alt=""
              className="h-12 w-12 shrink-0 rounded-[10px] object-cover ring-1 ring-black/10 dark:ring-white/10"
            />
          ) : previews.length > 1 ? (
            <div className="relative h-12 w-14 shrink-0">
              {previews.map((it, idx) => (
                <img
                  key={it.id}
                  src={mediaUrl(it.thumbPath)}
                  alt=""
                  style={{
                    left: idx * 7,
                    top: idx * 2,
                    zIndex: 3 - idx,
                    transform: `rotate(${(idx - 1) * 4}deg)`,
                  }}
                  className="absolute h-10 w-10 rounded-[8px] object-cover shadow-sm ring-1 ring-white dark:ring-[#17171B]"
                />
              ))}
            </div>
          ) : (
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[10px] bg-red-50 text-red-500 dark:bg-red-950/50 dark:text-red-400">
              <Trash2 className="h-5 w-5" />
            </div>
          )}

          <div className="min-w-0">
            <h2
              id="confirm-delete-title"
              className="text-[15px] font-semibold tracking-[-0.01em] text-neutral-950 dark:text-white"
            >
              {count === 1 ? "Delete forever?" : `Delete ${count} items forever?`}
            </h2>
            <p className="mt-1 text-[13px] leading-relaxed text-neutral-500 dark:text-neutral-400">
              {count === 1
                ? "Are you sure you want to delete this item? This permanently removes the file and any highlights."
                : `Are you sure you want to delete all ${count} selected items? This permanently removes their files and highlights.`}
            </p>
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            className="h-9 rounded-full border border-neutral-200 bg-white px-4 text-[13px] font-medium text-neutral-700 transition hover:bg-neutral-50 disabled:opacity-50 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={handleConfirm}
            className="h-9 rounded-full bg-red-600 px-4 text-[13px] font-medium text-white transition hover:bg-red-700 disabled:opacity-60"
          >
            {deleting ? "Deleting…" : count === 1 ? "Delete" : `Delete ${count}`}
          </button>
        </div>
      </div>
    </div>
  );
}
