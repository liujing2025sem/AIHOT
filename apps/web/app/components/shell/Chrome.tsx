import { useEffect, useRef, useState } from "react";
import { IconArrowUp } from "../icons";
import { MOTION_DURATION_MS, scrollBehavior, useReducedMotionFlag } from "../../lib/motion";

/** A thin accent line while a navigation is in flight (delayed >150ms so instant navigations never flicker). */
export function NavigationProgress({ active }: { active: boolean }) {
  const noMotion = useReducedMotionFlag();
  const [phase, setPhase] = useState<"idle" | "loading" | "finishing">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (active) {
      if (phaseRef.current === "finishing") setPhase("idle");
      timer.current = setTimeout(() => setPhase("loading"), MOTION_DURATION_MS.route);
    } else if (phaseRef.current === "loading") {
      if (noMotion) {
        setPhase("idle");
      } else {
        setPhase("finishing");
        timer.current = setTimeout(
          () => setPhase("idle"),
          MOTION_DURATION_MS.control + MOTION_DURATION_MS.micro,
        );
      }
    } else if (phaseRef.current === "finishing") {
      setPhase("idle");
    }
    return () => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [active, noMotion]);

  const scale = phase === "loading" ? 0.85 : phase === "finishing" ? 1 : 0;
  const opacity = phase === "loading" ? 1 : 0;
  const transition = noMotion || phase === "idle"
    ? "none"
    : phase === "loading"
      ? "transform 2.4s var(--ease-control), opacity var(--dur-micro) var(--ease-control)"
      : "transform var(--dur-control) var(--ease-control), opacity var(--dur-micro) var(--ease-exit) var(--dur-micro)";

  return (
    <div
      className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[2px] overflow-hidden"
      aria-hidden="true"
      data-nav-progress={phase}
    >
      <div
        className="h-full origin-left bg-accent"
        style={{ transform: `scaleX(${scale})`, opacity, transition }}
      />
    </div>
  );
}

/** Round "back to top" button once the reader has scrolled a screen or so (desktop; on phones the tab bar does it). */
export function BackToTop() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const onScroll = () => setShown(window.scrollY > window.innerHeight * 1.2);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  return (
    <button
      type="button"
      aria-label="回到顶部"
      onClick={() => window.scrollTo({ top: 0, behavior: scrollBehavior() })}
      className={`fixed bottom-6 right-6 z-30 hidden size-11 touch-manipulation items-center justify-center rounded-full border border-line bg-surface text-ink-2 shadow-[var(--shadow-soft)] transition-[opacity,transform,color] duration-[var(--dur-control)] ease-[var(--ease-control)] hover:text-ink lg:flex ${
        shown ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0"
      }`}
    >
      <IconArrowUp size={18} />
    </button>
  );
}
