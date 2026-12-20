"use client";

import { useEffect, useState } from "react";
import { FinnyMascot } from "@/components/brand/FinnyMascot";

export default function Loading() {
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    const timeout = window.setTimeout(() => setTimedOut(true), 12_000);
    return () => window.clearTimeout(timeout);
  }, []);

  if (timedOut) {
    return (
      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center justify-center px-4 pb-28 pt-6">
        <section className="max-w-md text-center" role="alert">
          <h1 className="text-lg font-semibold text-ink">Halaman belum merespons</h1>
          <p className="mt-2 text-sm text-ink-2">
            Koneksi ke server terlalu lama. Coba muat ulang halaman.
          </p>
          <button
            type="button"
            className="mt-5 rounded-xl bg-brand-green px-4 py-2 text-sm font-semibold text-white"
            onClick={() => window.location.reload()}
          >
            Muat ulang
          </button>
        </section>
      </main>
    );
  }

  return (
    <main className="flex min-h-[70vh] w-full flex-1 flex-col items-center justify-center px-4 pb-24 pt-6">
      <div className="flex flex-col items-center gap-3 text-center" role="status" aria-live="polite">
        <div className="finny-loading h-28 w-28">
          <FinnyMascot angle="front" mood="cheerful" className="h-full w-full" />
        </div>
        <p className="text-base font-bold tracking-tight text-green">Financial Diary</p>
        <div className="flex items-center gap-1.5" aria-hidden="true">
          <span className="finny-loading-dot h-2 w-2 rounded-full bg-brand-green" />
          <span
            className="finny-loading-dot h-2 w-2 rounded-full bg-brand-green"
            style={{ animationDelay: "160ms" }}
          />
          <span
            className="finny-loading-dot h-2 w-2 rounded-full bg-brand-green"
            style={{ animationDelay: "320ms" }}
          />
        </div>
        <p className="text-xs font-medium text-ink-3">Menyiapkan catatanmu...</p>
      </div>
    </main>
  );
}
