import { useEffect, useRef, useState } from "react";
import { animate, spring } from "animejs";
import { FolderPlus, X } from "lucide-react";

interface CreateCollectionModalProps {
  onClose: () => void;
  onCreate: (name: string) => Promise<void>;
}

export function CreateCollectionModal({ onClose, onCreate }: CreateCollectionModalProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (cardRef.current) {
      animate(cardRef.current, {
        opacity: [0, 1],
        scale: [0.95, 1],
        translateY: [8, 0],
        ease: spring({ bounce: 0.2, duration: 340 }),
      });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      await onCreate(trimmed);
      onClose();
    } finally {
      setSubmitting(false);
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
        className="w-full max-w-[390px] rounded-[20px] border border-neutral-200/80 bg-white p-6 shadow-[0_24px_60px_-14px_rgba(0,0,0,0.3)] dark:border-neutral-800 dark:bg-[#16161A]"
      >
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FolderPlus className="h-4 w-4 text-neutral-500" />
            <h2 className="text-[15px] font-semibold text-neutral-900 dark:text-white">
              New Collection
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Branding, Typography, Dark UI…"
            autoFocus
            className="h-10 w-full rounded-[11px] border border-neutral-200 bg-neutral-50/70 px-3.5 text-[13.5px] text-neutral-900 placeholder-neutral-400 outline-none focus:border-neutral-900 focus:bg-white dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-100 dark:focus:border-neutral-400"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-full px-4 text-[13px] font-medium text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim() || submitting}
              className="h-9 rounded-full bg-[#111113] px-5 text-[13px] font-medium text-white transition hover:opacity-90 disabled:opacity-40 dark:bg-white dark:text-[#111113]"
            >
              Create
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
