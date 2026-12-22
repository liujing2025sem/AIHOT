// Moving the page for the reader: shared Apple motion tokens, the single reduced-motion preference
// reader, jumps to anchors, and which section of the page they are reading.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

/** Shared Apple-grade easing curves mirrored from --ease-* CSS tokens in app.css. */
export const MOTION_EASE = {
  press: [0.2, 0, 0, 1] as const,
  control: [0.32, 0.72, 0, 1] as const,
  exit: [0.4, 0, 1, 1] as const,
  outQuart: [0.25, 1, 0.5, 1] as const,
} as const;

/** Shared motion durations in ms mirrored from --dur-* CSS tokens in app.css. */
export const MOTION_DURATION_MS = {
  micro: 120,
  control: 200,
  surface: 260,
  route: 180,
} as const;

function reducedMotionMediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined") return null;
  const matcher = typeof window.matchMedia === "function"
    ? window.matchMedia.bind(window)
    : typeof matchMedia === "function"
      ? matchMedia
      : null;
  if (!matcher) return null;
  try {
    return matcher(REDUCED_MOTION_QUERY);
  } catch {
    return null;
  }
}

/** Whether the reader asked for reduced motion: still drawings, no animations, instant jumps. */
export function prefersReducedMotion(): boolean {
  return reducedMotionMediaQuery()?.matches ?? false;
}

/** Alias kept for existing callers across the web app. */
export const reducedMotion = prefersReducedMotion;

/** Subscribes to live reduced-motion media changes; safe during SSR and restricted runtimes. */
export function subscribeReducedMotion(cb: () => void): () => void {
  const query = reducedMotionMediaQuery();
  if (!query) return () => {};
  if (typeof query.addEventListener === "function") {
    query.addEventListener("change", cb);
    return () => query.removeEventListener("change", cb);
  }
  if (typeof query.addListener === "function") {
    query.addListener(cb);
    return () => query.removeListener(cb);
  }
  return () => {};
}

/** Reactive reduced-motion flag with an SSR-safe false snapshot to avoid hydration mismatches. */
export function useReducedMotionFlag(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => false);
}

/** Resolves a transition duration in ms to 0 under reduced motion. */
export function motionDurationMs(ms: number): number {
  return prefersReducedMotion() ? 0 : Math.max(0, ms);
}

/** Read the initial position and at most one subsequent position per animation frame. */
export function subscribeScrollFrame(read: (y: number) => void) {
  let frame = 0;
  const update = () => {
    frame = 0;
    read(window.scrollY);
  };
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  update();
  window.addEventListener("scroll", schedule, { passive: true });
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("scroll", schedule);
  };
}

/** How the page scrolls for the reader: smoothly, or at once under reduced motion. */
export const scrollBehavior = (): ScrollBehavior => (prefersReducedMotion() ? "auto" : "smooth");

/** Where an anchor stops after a jump: its scroll margin below the window's top. */
const landing = (el: Element) => parseFloat(getComputedStyle(el).scrollMarginTop) || 0;

/**
 * Scrolls an anchor to the top (its scroll margin keeps it clear of the bar) and puts it in the address
 * without a new history entry: back still leaves the page for the one it came from, at its position.
 */
export function scrollToAnchor(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  target.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
  history.replaceState(history.state, "", `${location.pathname}${location.search}#${id}`);
}

/**
 * The section being read, followed while `watch` is on: the last of `ids` whose start has reached its
 * landing, so a jump to a section marks it. Several short sections can share the bottom of the page: there
 * the one just jumped to is marked (scrolling away forgets it), or else the last. `go` jumps to a section.
 */
export function useCurrentSection(ids: string[], watch = true): [string | null, (id: string) => void] {
  const [current, setCurrent] = useState<string | null>(null);
  const jumped = useRef<{ id: string; landed: boolean } | null>(null);
  const key = ids.join(" ");
  useEffect(() => {
    if (!watch) return;
    const sections = key.split(" ");
    const update = () => {
      let at: string | null = null;
      for (const id of sections) {
        const el = document.getElementById(id);
        // Fractional positions need one pixel of tolerance.
        if (el && el.getBoundingClientRect().top <= landing(el) + 1) at = id;
      }
      const bottom = window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (bottom) {
        at = jumped.current?.id ?? sections.at(-1)!;
        if (jumped.current) jumped.current.landed = true;
      } else if (jumped.current?.landed) jumped.current = null;
      setCurrent(at);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    const resized = new ResizeObserver(update);
    resized.observe(document.body);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      resized.disconnect();
    };
  }, [key, watch]);
  const go = (id: string) => {
    const el = document.getElementById(id);
    if (!el) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const destination = window.scrollY + el.getBoundingClientRect().top - landing(el);
    jumped.current = destination >= max - 1 ? { id, landed: false } : null;
    setCurrent(id);
    scrollToAnchor(id);
  };
  return [current, go];
}
