import { useLayoutEffect, useRef, useSyncExternalStore } from "react";

const motionQuery = "(prefers-reduced-motion: reduce)";

function subscribeMotion(update: () => void) {
  const preference = matchMedia(motionQuery);
  preference.addEventListener("change", update);
  return () => preference.removeEventListener("change", update);
}

export function useReducedMotion() {
  return useSyncExternalStore(subscribeMotion, () => matchMedia(motionQuery).matches);
}

export function useSlidingSelection<T extends HTMLElement>(selection: string, selected: string) {
  const track = useRef<T>(null);
  const marker = useRef<HTMLSpanElement>(null);
  const movement = useRef<Animation | null>(null);
  const lastSelection = useRef(selection);
  const reduced = useReducedMotion();

  useLayoutEffect(() => {
    const rail = track.current;
    const indicator = marker.current;
    const changed = lastSelection.current !== selection;
    lastSelection.current = selection;
    if (!rail || !indicator) return;
    if (reduced) movement.current?.cancel();

    const place = (animate: boolean) => {
      const option = rail.querySelector<HTMLElement>(selected);
      if (!option || !option.offsetWidth || !option.offsetHeight) return;
      const left = `${option.offsetLeft}px`;
      const top = `${option.offsetTop}px`;
      const width = `${option.offsetWidth}px`;
      const height = `${option.offsetHeight}px`;
      const style = indicator.style;
      if (style.left === left && style.top === top && style.width === width && style.height === height) return;

      // Sample the in-flight position so another selection can redirect the indicator smoothly.
      const previous = indicator.dataset.ready && animate ? indicator.getBoundingClientRect() : null;
      movement.current?.cancel();
      Object.assign(style, { left, top, width, height });
      indicator.dataset.ready = "true";

      if (previous?.width && previous.height && typeof indicator.animate === "function") {
        const next = indicator.getBoundingClientRect();
        const timing = getComputedStyle(rail);
        const duration = Number.parseFloat(timing.getPropertyValue("--motion-selection"));
        const easing = timing.getPropertyValue("--motion-arrive").trim();
        movement.current = indicator.animate([
          { transform: `translate(${previous.left - next.left}px, ${previous.top - next.top}px) scale(${previous.width / next.width}, ${previous.height / next.height})` },
          { transform: "translate(0, 0) scale(1)" },
        ], { duration, easing });
      }
    };

    place(changed && !reduced);
    const observer = new ResizeObserver(() => place(false));
    observer.observe(rail);
    for (const child of rail.children) {
      if (child !== indicator) observer.observe(child);
    }
    return () => observer.disconnect();
  }, [selection, selected, reduced]);

  useLayoutEffect(() => () => movement.current?.cancel(), []);

  return { track, marker };
}
