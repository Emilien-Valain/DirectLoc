"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function CalendarFigure({ children }: { children: ReactNode }) {
  const figure = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = figure.current;
    if (!element || !window.IntersectionObserver) return;

    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (motion.matches) return;
    element.dataset.reveal = "pending";

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || entry.intersectionRatio < 0.2) return;
      observer.disconnect();
      element.dataset.reveal = motion.matches ? "done" : "revealed";
    }, { threshold: 0.2 });

    observer.observe(element);
    return () => {
      observer.disconnect();
      delete element.dataset.reveal;
    };
  }, []);

  return (
    <figure ref={figure} className="alm-leaf" aria-labelledby="alm-leaf-cap">
      {children}
    </figure>
  );
}
