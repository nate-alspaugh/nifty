import { useEffect, useState } from "react";
import { ClipboardPaste, Globe, Plus, Upload } from "lucide-react";

interface FloatingAddButtonProps {
  onPasteScreenshot: () => void;
  onUploadFiles: () => void;
  onImportFromUrl: () => void;
  activeCollectionName?: string | null;
}

export function FloatingAddButton({
  onPasteScreenshot,
  onUploadFiles,
  onImportFromUrl,
  activeCollectionName,
}: FloatingAddButtonProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      {open && (
        <div
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-30"
          aria-hidden="true"
        />
      )}

      <div className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 flex-col items-center">
        {/* Upward Frosted Popover Menu */}
        {open && (
          <div className="mb-3 w-[236px] overflow-hidden rounded-[18px] border border-neutral-200/90 bg-white/95 p-1.5 shadow-[0_22px_54px_-12px_rgba(0,0,0,0.24)] backdrop-blur-xl dark:border-neutral-800 dark:bg-[#18181D]/96 dark:shadow-[0_24px_64px_-12px_rgba(0,0,0,0.8)]">
            {activeCollectionName && (
              <div className="px-3 pb-1.5 pt-1 text-[10.5px] font-medium text-neutral-400 dark:text-neutral-500">
                Adding to <span className="text-neutral-700 dark:text-neutral-300">{activeCollectionName}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onPasteScreenshot();
              }}
              className="flex w-full items-center justify-between rounded-[12px] px-3 py-2.5 text-[13px] font-medium text-neutral-800 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800/90"
            >
              <span className="flex items-center gap-2.5">
                <ClipboardPaste className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
                <span>Paste Clipboard</span>
              </span>
              <kbd className="rounded bg-neutral-100 px-1.5 py-0.5 text-[10.5px] text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                ⌘V
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onUploadFiles();
              }}
              className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2.5 text-[13px] font-medium text-neutral-800 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800/90"
            >
              <Upload className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
              <span>Upload Images / Video…</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setOpen(false);
                onImportFromUrl();
              }}
              className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2.5 text-[13px] font-medium text-neutral-800 transition hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800/90"
            >
              <Globe className="h-4 w-4 text-neutral-500 dark:text-neutral-400" />
              <span>Import from Link…</span>
            </button>
          </div>
        )}

        {/* Centered Floating Circular + Button */}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          title={open ? "Close menu" : "Add inspiration (⌘V, upload, or link)"}
          aria-label="Add inspiration"
          aria-expanded={open}
          className="group flex h-12 w-12 items-center justify-center rounded-full border border-black/10 bg-[#111113]/95 text-white shadow-[0_14px_34px_-8px_rgba(0,0,0,0.42),inset_0_1px_0_rgba(255,255,255,0.18)] backdrop-blur-xl transition-all duration-200 hover:scale-[1.05] hover:shadow-[0_18px_40px_-8px_rgba(0,0,0,0.52)] active:scale-[0.97] dark:border-white/15 dark:bg-white/95 dark:text-[#111113] dark:shadow-[0_16px_38px_-8px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.9)]"
        >
          <Plus
            className={`h-5 w-5 stroke-[2.2] transition-transform duration-200 ${
              open ? "rotate-45" : "group-hover:scale-105"
            }`}
          />
        </button>
      </div>
    </>
  );
}
