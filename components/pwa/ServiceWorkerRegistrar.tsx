"use client";

import { useEffect } from "react";

/** Registers the minimal push service worker once per browser (ADR-010). */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
    void navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .catch(() => {
        /* Registration failure is surfaced in the notification settings sheet. */
      });
  }, []);

  return null;
}
