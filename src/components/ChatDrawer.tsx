import { useEffect, useMemo, useRef, useState } from "react";
import { animate, spring } from "animejs";
import {
  ArrowUp,
  FolderOpen,
  LayoutGrid,
  Loader2,
  MessageSquareText,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { api, mediaUrl } from "../lib/api";
import type { ChatMessage, Collection, Item } from "../types";

interface ChatDrawerProps {
  activeCollection: Collection | null;
  allItems: Item[];
  modelReady: boolean;
  onOpenItem: (itemId: string) => void;
  onOpenSettings: () => void;
}

export function ChatDrawer({
  activeCollection,
  allItems,
  modelReady,
  onOpenItem,
  onOpenSettings,
}: ChatDrawerProps) {
  const [open, setOpen] = useState(false);
  // Allow user to toggle between active collection and whole library when inside a collection
  const [forceLibraryScope, setForceLibraryScope] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Reset scope override when switching collections
  useEffect(() => {
    setForceLibraryScope(false);
  }, [activeCollection?.id]);

  const useCollectionScope = Boolean(activeCollection) && !forceLibraryScope;
  const scopeType: "collection" | "library" = useCollectionScope ? "collection" : "library";
  const scopeKey =
    useCollectionScope && activeCollection
      ? `collection:${activeCollection.id}`
      : "library";

  const scopeLabel =
    useCollectionScope && activeCollection
      ? activeCollection.name
      : "Entire Library";

  const scopeCount =
    useCollectionScope && activeCollection
      ? activeCollection.itemCount
      : allItems.filter((i) => !i.isTrashed).length;

  const itemsById = useMemo(() => {
    const map = new Map<string, Item>();
    for (const it of allItems) {
      map.set(it.id, it);
    }
    return map;
  }, [allItems]);

  // Load persisted chat history for active scope
  useEffect(() => {
    if (!open) return;
    api
      .listChatMessages(scopeKey)
      .then(setMessages)
      .catch(console.error);
  }, [open, scopeKey]);

  // Spring animate panel open
  useEffect(() => {
    if (open && panelRef.current) {
      animate(panelRef.current, {
        opacity: [0, 1],
        translateY: [16, 0],
        scale: [0.95, 1],
        ease: spring({ bounce: 0.18, duration: 360 }),
      });
    }
  }, [open]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages.length, sending]);

  const sendPrompt = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setError(null);
    setInput("");
    setSending(true);

    // Optimistic user bubble
    const tempId = `temp-${Date.now()}`;
    const optimistic: ChatMessage = {
      id: tempId,
      scopeKey,
      role: "user",
      content: trimmed,
      referencedItemIds: [],
      createdAt: Date.now(),
    };
    setMessages((prev) => [...prev, optimistic]);

    try {
      const reply = await api.sendChatMessage({
        scopeType,
        collectionId: useCollectionScope && activeCollection ? activeCollection.id : null,
        message: trimmed,
      });
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== tempId),
        reply.userMessage,
        reply.assistantMessage,
      ]);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      setError(String(err));
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    sendPrompt(input);
  };

  const handleClear = async () => {
    await api.clearChatMessages(scopeKey);
    setMessages([]);
    setError(null);
  };

  const starterPrompts = useCollectionScope
    ? [
        "What ties this collection's visual taste together?",
        "Which references have the strongest typography?",
        "Suggest a cohesive palette & UI direction from these.",
      ]
    : [
        "Which saves stand out for bold editorial type?",
        "What recurring colors show up across my library?",
        "Find my cleanest minimal UI references.",
      ];

  return (
    <div className="fixed bottom-6 right-6 z-40 flex flex-col items-end gap-3">
      {open && (
        <div
          ref={panelRef}
          className="flex h-[540px] w-[410px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-[22px] border border-neutral-200/90 bg-white/98 shadow-[0_28px_80px_-16px_rgba(0,0,0,0.28)] backdrop-blur-xl dark:border-neutral-800 dark:bg-[#15151A]/98 dark:shadow-[0_32px_90px_-16px_rgba(0,0,0,0.75)]"
        >
          {/* Header */}
          <div className="border-b border-neutral-100 px-4 py-3.5 dark:border-neutral-800/90">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#111113] text-white dark:bg-white dark:text-[#111113]">
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
                <div>
                  <div className="text-[13.5px] font-semibold tracking-[-0.01em] text-neutral-900 dark:text-white">
                    Gemma 4 Taste Chat
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClear}
                    title="Clear conversation"
                    className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-800 dark:hover:bg-neutral-800 dark:hover:text-white"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  title="Close chat"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-neutral-400 transition hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Explicit Context Indicator Pill */}
            <div className="mt-2.5 flex items-center justify-between gap-2 rounded-[11px] border border-neutral-200/80 bg-neutral-50/90 px-2.5 py-1.5 dark:border-neutral-800 dark:bg-neutral-900/80">
              <div className="flex min-w-0 items-center gap-1.5 text-[11.5px] font-medium text-neutral-700 dark:text-neutral-200">
                <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                {useCollectionScope ? (
                  <FolderOpen className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                ) : (
                  <LayoutGrid className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
                )}
                <span className="truncate">
                  Context: <strong>{scopeLabel}</strong> ({scopeCount}{" "}
                  {scopeCount === 1 ? "save" : "saves"})
                </span>
              </div>

              {activeCollection && (
                <button
                  type="button"
                  onClick={() => setForceLibraryScope((v) => !v)}
                  className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10.5px] font-medium text-neutral-500 ring-1 ring-neutral-200 transition hover:text-neutral-900 dark:bg-neutral-800 dark:text-neutral-300 dark:ring-neutral-700"
                >
                  {useCollectionScope ? "All Library" : activeCollection.name}
                </button>
              )}
            </div>
          </div>

          {/* Messages Body */}
          <div
            ref={scrollRef}
            className="nifty-scroll flex-1 space-y-4 overflow-y-auto px-4 py-4"
          >
            {!modelReady ? (
              <div className="rounded-[14px] border border-amber-200/80 bg-amber-50/80 p-4 text-center dark:border-amber-900/50 dark:bg-amber-950/30">
                <p className="text-[12.5px] text-amber-900 dark:text-amber-200">
                  Configure your local Gemma 4 model path in Settings to chat with
                  your saves on-device.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onOpenSettings();
                  }}
                  className="mt-2.5 rounded-full bg-[#111113] px-3.5 py-1.5 text-[12px] font-medium text-white dark:bg-white dark:text-[#111113]"
                >
                  Open Settings
                </button>
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-full flex-col justify-center space-y-4 py-4">
                <div className="text-center">
                  <p className="text-[13.5px] font-medium text-neutral-800 dark:text-neutral-200">
                    Ask about {scopeLabel}
                  </p>
                  <p className="mt-1 text-[12px] text-neutral-400 dark:text-neutral-500">
                    Gemma 4 reads your AI descriptions, observed colors, personal
                    notes, and visual highlights — and links directly to matching shots.
                  </p>
                </div>

                <div className="space-y-1.5">
                  {starterPrompts.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => sendPrompt(q)}
                      className="block w-full rounded-[12px] border border-neutral-200/80 bg-neutral-50/80 px-3 py-2 text-left text-[12.5px] text-neutral-700 transition hover:border-neutral-300 hover:bg-neutral-100/80 dark:border-neutral-800 dark:bg-neutral-900/60 dark:text-neutral-300 dark:hover:border-neutral-700"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === "user";
                const refItems = msg.referencedItemIds
                  .map((id) => itemsById.get(id))
                  .filter((it): it is Item => Boolean(it));

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
                  >
                    <div
                      className={`max-w-[88%] whitespace-pre-wrap rounded-[16px] px-3.5 py-2.5 text-[13px] leading-[1.55] ${
                        isUser
                          ? "bg-[#111113] text-white dark:bg-white dark:text-[#111113]"
                          : "border border-neutral-200/80 bg-[#FAFAFB] text-neutral-800 dark:border-neutral-800 dark:bg-[#1C1C22] dark:text-neutral-200"
                      }`}
                    >
                      {msg.content}
                    </div>

                    {/* Clickable Visual Reference Cards cited by Gemma 4 */}
                    {!isUser && refItems.length > 0 && (
                      <div className="mt-2 flex max-w-full flex-wrap gap-2">
                        {refItems.map((refItem) => (
                          <button
                            key={refItem.id}
                            type="button"
                            onClick={() => onOpenItem(refItem.id)}
                            className="group flex items-center gap-2 rounded-[11px] border border-neutral-200/90 bg-white p-1.5 pr-2.5 text-left shadow-xs transition hover:-translate-y-0.5 hover:border-neutral-400 hover:shadow-md dark:border-neutral-800 dark:bg-[#1A1A20] dark:hover:border-neutral-600"
                          >
                            <img
                              src={mediaUrl(refItem.thumbPath)}
                              alt={refItem.title}
                              className="h-10 w-10 rounded-[7px] object-cover ring-1 ring-black/10"
                            />
                            <div className="min-w-0">
                              <div className="font-mono text-[11px] font-semibold text-neutral-800 group-hover:text-black dark:text-neutral-200 dark:group-hover:text-white">
                                #{refItem.id.slice(0, 8)}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1">
                                {refItem.colors.slice(0, 3).map((c, idx) => (
                                  <span
                                    key={idx}
                                    className="h-2 w-2 rounded-full ring-1 ring-black/10"
                                    style={{ backgroundColor: c.hex }}
                                  />
                                ))}
                                <span className="ml-0.5 text-[10px] text-neutral-400">
                                  Open →
                                </span>
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {sending && (
              <div className="flex items-center gap-2 rounded-[14px] border border-neutral-200/80 bg-[#FAFAFB] px-3.5 py-2.5 text-[12.5px] text-neutral-500 dark:border-neutral-800 dark:bg-[#1C1C22] dark:text-neutral-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Gemma 4 is thinking with {scopeLabel}…</span>
              </div>
            )}

            {error && (
              <div className="rounded-[12px] border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
                {error}
              </div>
            )}
          </div>

          {/* Input Bar */}
          <form
            onSubmit={handleSubmit}
            className="border-t border-neutral-100 p-3 dark:border-neutral-800/90"
          >
            <div className="flex items-center gap-2 rounded-full border border-neutral-200/90 bg-neutral-50/80 py-1.5 pl-4 pr-1.5 focus-within:border-neutral-900 focus-within:bg-white dark:border-neutral-800 dark:bg-neutral-900 dark:focus-within:border-neutral-500">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                disabled={sending || !modelReady}
                placeholder={`Ask Gemma 4 about ${scopeLabel}…`}
                className="flex-1 bg-transparent text-[13px] text-neutral-900 placeholder-neutral-400 outline-none dark:text-neutral-100 dark:placeholder-neutral-500"
              />
              <button
                type="submit"
                disabled={!input.trim() || sending || !modelReady}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#111113] text-white transition hover:opacity-90 disabled:opacity-35 dark:bg-white dark:text-[#111113]"
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Floating Bottom-Right Chat Trigger Orb */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        title={`Chat with local Gemma 4 (${scopeLabel})`}
        className="group relative flex h-12 items-center gap-2 rounded-full border border-neutral-200/80 bg-[#111113] px-4 text-white shadow-[0_12px_34px_-6px_rgba(0,0,0,0.28)] transition hover:scale-[1.03] active:scale-95 dark:border-neutral-700/80 dark:bg-white dark:text-[#111113]"
      >
        <MessageSquareText className="h-[17px] w-[17px]" />
        <span className="text-[13px] font-medium">
          {open ? "Close" : activeCollection ? `Ask ${activeCollection.name}` : "Ask Nifty"}
        </span>
        {sending && (
          <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
        )}
      </button>
    </div>
  );
}
