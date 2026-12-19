"use client";

import { LazyMotion, MotionConfig } from "motion/react";

const loadMotionFeatures = () =>
  import("@/lib/motion-features").then((mod) => mod.default);

/**
 * Root motion boundary (ADR-011).
 * `strict` guarantees synchronous bundles only carry the lightweight `m` shell,
 * while `domMax` gesture/layout features load asynchronously after first paint.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <LazyMotion features={loadMotionFeatures} strict>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}
