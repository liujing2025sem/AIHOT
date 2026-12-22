// A tiny toast stack for admin command results (one instance in the admin layout).
import { AlertCircle, CheckCircle2, Info } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";
import { MOTION_DURATION_MS, MOTION_EASE, useReducedMotionFlag } from "../../lib/motion";

type Tone = "ok" | "error" | "info";
interface Item {
  id: number;
  text: string;
  tone: Tone;
}

const MAX_TOASTS = 3;

let listeners: Array<(items: Item[]) => void> = [];
let items: Item[] = [];
let seq = 0;
const evictedIds = new Set<number>();

function emit() {
  for (const l of listeners) l(items);
}

export function toast(text: string, tone: Tone = "info") {
  if (items.some(item => item.text === text && item.tone === tone)) return;
  const id = ++seq;
  const next = [...items, { id, text, tone }];
  if (next.length > MAX_TOASTS) {
    for (const dropped of next.slice(0, next.length - MAX_TOASTS)) {
      evictedIds.add(dropped.id);
    }
  }
  items = next.slice(-MAX_TOASTS);
  emit();
  setTimeout(() => {
    evictedIds.delete(id);
    items = items.filter((i) => i.id !== id);
    emit();
  }, tone === "error" ? 6500 : 3200);
}

const TONE_META: Record<Tone, { surface: string; iconClass: string; Icon: typeof CheckCircle2 }> = {
  ok: { surface: "bg-raised text-ink ring-ok/40", iconClass: "text-ok", Icon: CheckCircle2 },
  error: { surface: "bg-raised text-ink ring-hot/50", iconClass: "text-hot", Icon: AlertCircle },
  info: { surface: "bg-raised text-ink ring-line-strong", iconClass: "text-accent", Icon: Info },
};

export function Toaster() {
  const [list, setList] = useState<Item[]>([]);
  const noMotion = useReducedMotionFlag();
  useEffect(() => {
    listeners.push(setList);
    return () => {
      listeners = listeners.filter((l) => l !== setList);
    };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[80] flex flex-col items-center gap-2 px-4" role="status" aria-live="polite">
      <AnimatePresence initial={false}>
        {list.map((t) => {
          const { surface, iconClass, Icon } = TONE_META[t.tone];
          return (
            <motion.div
              key={t.id}
              data-toast-item="true"
              data-tone={t.tone}
              layout={!noMotion}
              initial={noMotion ? false : { opacity: 0, y: 10, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={noMotion || evictedIds.has(t.id) ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: 6, scale: 0.985, transition: { duration: MOTION_DURATION_MS.micro / 1000, ease: MOTION_EASE.exit } }}
              transition={noMotion ? { duration: 0 } : { duration: MOTION_DURATION_MS.control / 1000, ease: MOTION_EASE.control }}
              className={`pointer-events-auto flex max-w-md items-start gap-2 rounded-card px-3.5 py-2.5 text-[13.5px] leading-snug shadow-[var(--shadow-pop)] ring-1 ${surface}`}
            >
              <Icon className={`mt-0.5 size-4 shrink-0 ${iconClass}`} aria-hidden="true" />
              <span className="min-w-0 break-words">{t.text}</span>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
