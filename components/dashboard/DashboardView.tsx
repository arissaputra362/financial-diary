"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeftRight, Camera, RefreshCw, Scale, Upload } from "lucide-react";
import { apiRequest } from "@/lib/api-client";
import { FinnyMascot, type FinnyAngle, type FinnyMood } from "@/components/brand/FinnyMascot";
import { Skeleton } from "@/components/ui/Skeleton";
import { currentMonthKey } from "@/lib/dates";
import { formatIDR } from "@/lib/format";
import type { DashboardDTO } from "@/types/api";
import { BalanceHero } from "./BalanceHero";
import { FinnyTipCard } from "./FinnyTipCard";
import { MonthlySummaryCard } from "./MonthlySummaryCard";
import { UpcomingBillsCard } from "./UpcomingBillsCard";
import { UndoToast } from "@/components/transactions/UndoToast";
import type { UpcomingBillDTO } from "@/types/api";
import { RecentActivityCard } from "./RecentActivityCard";
import { AvatarPreview } from "@/components/profile/AvatarPreview";

const dateFormatter = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Asia/Jakarta",
});

const hourFormatter = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Jakarta",
});

const subscribeNoop = () => () => undefined;

function greetingForNow(): string {
  const hour = Number(hourFormatter.format(new Date()));
  if (hour < 11) return "Selamat pagi";
  if (hour < 15) return "Selamat siang";
  if (hour < 19) return "Selamat sore";
  return "Selamat malam";
}

const FINNY_POSES: Array<{ angle: FinnyAngle; mood: FinnyMood }> = [
  { angle: "threeQuarterLeft", mood: "cheerful" },
  { angle: "threeQuarterRight", mood: "cheerful" },
  { angle: "front", mood: "celebrate" },
];

function buildFinnyWhispers(data: DashboardDTO): string[] {
  const sharedBudget = data.monthlyBudget;
  const isSet =
    sharedBudget.isSet &&
    sharedBudget.budgetMinor !== null &&
    sharedBudget.budgetMinor > 0;
  const remaining = sharedBudget.remainingMinor ?? 0;
  const percent = isSet
    ? Math.round((sharedBudget.spentMinor / (sharedBudget.budgetMinor ?? 1)) * 100)
    : 0;
  const weekTotal = data.spending.byDay
    .slice(-7)
    .reduce((sum, day) => sum + day.amountMinor, 0);

  const daily = data.monthlyBudget.dailyGuidance;
  const dailyRemaining = daily.isSet ? daily.todayRemainingMinor ?? 0 : null;
  const personalDaily = data.personalMonthlyBudget.dailyGuidance;
  const personalRemaining = personalDaily.isSet ? personalDaily.todayRemainingMinor ?? 0 : null;
  if (!isSet && personalDaily.isSet && personalRemaining !== null) {
    return [
      `Sisa aman pribadi hari ini ${formatIDR(personalRemaining)}`,
      `Pengeluaran 7 hari: ${formatIDR(weekTotal)}`,
      "Ketuk + untuk mencatat transaksi",
    ];
  }
  if (!isSet) {
    return [
      "Atur budget agar progres terpantau",
      `Pengeluaran 7 hari: ${formatIDR(weekTotal)}`,
      "Ketuk + untuk mencatat transaksi",
    ];
  }
  if (dailyRemaining !== null && dailyRemaining < 0) {
    return [
      `Batas belanja hari ini lewat ${formatIDR(Math.abs(dailyRemaining))}`,
      `Budget bersama lewat ${formatIDR(Math.max(0, -remaining))}`,
      "Besok batasnya menyesuaikan sisa budget",
    ];
  }
  if (remaining < 0) {
    return [
      `Budget bersama lewat ${formatIDR(Math.abs(remaining))}`,
      `Pengeluaran 7 hari: ${formatIDR(weekTotal)}`,
      "Cek detail di halaman Budget",
    ];
  }
  if (dailyRemaining !== null && dailyRemaining <= (daily.dailyStartLimitMinor ?? 0) * 0.15) {
    return [
      `Sisa aman hari ini ${formatIDR(dailyRemaining)}`,
      "Hampir mencapai batas harian",
      `Pengeluaran 7 hari: ${formatIDR(weekTotal)}`,
    ];
  }
  if (percent >= 80) {
    return [
      "Budget bersama hampir habis",
      `Sisa aman hari ini ${formatIDR(dailyRemaining ?? remaining)}`,
      `Pengeluaran 7 hari: ${formatIDR(weekTotal)}`,
    ];
  }
  return [
    dailyRemaining !== null
      ? `Sisa aman hari ini ${formatIDR(dailyRemaining)}`
      : "Budget bersama masih aman",
    `Sisa budget bersama ${formatIDR(remaining)}`,
    `Pengeluaran 7 hari: ${formatIDR(weekTotal)}`,
  ];
}

/**
 * Dashboard orchestrator (AC-F2-*; T-009 AC-F6-7; T-010 R-9 order). One
 * `GET /api/dashboard` call is the single source of truth. Wallet lifecycle
 * actions are handled on the dedicated wallet screen.
 */
export function DashboardView({ initialData }: { initialData?: DashboardDTO }) {
  const router = useRouter();
  const [data, setData] = useState<DashboardDTO | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [balanceVisible, setBalanceVisible] = useState(true);
  const [poseIndex, setPoseIndex] = useState(0);
  const [whisper, setWhisper] = useState<string | null>(null);
  const [lookOffset, setLookOffset] = useState({ x: 0, y: 0 });
  const [undoBill, setUndoBill] = useState<UpcomingBillDTO | null>(null);
  const whisperTimerRef = useRef<number | null>(null);
  /* Defer wall-clock greeting/date past static SSR prerender to avoid hydration mismatch #418. */
  const mounted = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );

  useEffect(() => {
    return () => {
      if (whisperTimerRef.current !== null) window.clearTimeout(whisperTimerRef.current);
    };
  }, []);

  const flashWhisper = useCallback((text: string) => {
    setWhisper(text);
    if (whisperTimerRef.current !== null) window.clearTimeout(whisperTimerRef.current);
    whisperTimerRef.current = window.setTimeout(() => {
      setWhisper(null);
      whisperTimerRef.current = null;
    }, 2600);
  }, []);

  const handleToggleBalance = useCallback(() => {
    setBalanceVisible((current) => {
      const next = !current;
      if (next) {
        setWhisper(null);
        if (whisperTimerRef.current !== null) {
          window.clearTimeout(whisperTimerRef.current);
          whisperTimerRef.current = null;
        }
      }
      return next;
    });
  }, []);

  const handleFinnyTap = useCallback(() => {
    if (!data) return;
    setBalanceVisible(true);
    const nextIndex = (poseIndex + 1) % FINNY_POSES.length;
    setPoseIndex(nextIndex);
    const messages = buildFinnyWhispers(data);
    flashWhisper(messages[nextIndex % messages.length] ?? messages[0]);
  }, [data, flashWhisper, poseIndex]);

  const handleChartInteract = useCallback(
    (message: string, lookX: number) => {
      setLookOffset({ x: lookX, y: 1.5 });
      if (balanceVisible) flashWhisper(message);
    },
    [balanceVisible, flashWhisper],
  );

  useEffect(() => {
    let active = true;
    apiRequest<{ user?: { displayName?: string; avatarUrl?: string | null } }>("/api/auth/me")
      .then((response) => {
        if (active && response.ok) {
          setDisplayName(response.data?.user?.displayName?.trim() || null);
          setAvatarUrl(response.data?.user?.avatarUrl ?? null);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (initialData && reloadToken === 0) return;
    let active = true;
    apiRequest<DashboardDTO>("/api/dashboard?period=7D")
      .then((response) => {
        if (!active) return;
        if (response.status === 401) {
          router.push("/login");
          return;
        }
        if (response.status === 403) {
          router.push("/waiting-for-approval");
          return;
        }
        if (!response.ok || !isDashboardPayload(response.data)) {
          setError("Ringkasan keuangan belum bisa dimuat.");
          return;
        }
        setData(response.data);
        setError(null);
      })
      .catch(() => {
        if (active) setError("Ringkasan keuangan belum bisa dimuat.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [initialData, reloadToken, router]);

  const handleUndoBill = useCallback(async () => {
    if (!undoBill) return;
    const target = undoBill;
    setUndoBill(null);
    try {
      const response = await apiRequest(`/api/bills/${target.id}/undo-pay`, { method: "POST" });
      if (response.ok) setReloadToken((token) => token + 1);
    } catch {
      /* The bill stays paid; the user can undo it again from /budget. */
    }
  }, [undoBill]);

  const retry = useCallback(() => {
    setLoading(true);
    setReloadToken((token) => token + 1);
  }, []);

  const firstName = displayName?.split(/\s+/u)[0] ?? null;
  const month = currentMonthKey();
  const sharedWarning = Boolean(
    data &&
      data.monthlyBudget.isSet &&
      data.monthlyBudget.budgetMinor &&
      data.monthlyBudget.spentMinor / data.monthlyBudget.budgetMinor >= 0.8,
  );
  const currentPose = FINNY_POSES[poseIndex % FINNY_POSES.length];
  const finnyAngle: FinnyAngle = !balanceVisible ? "front" : currentPose.angle;
  const finnyMood: FinnyMood = !balanceVisible
    ? "secret"
    : sharedWarning
      ? "mindful"
      : currentPose.mood;
  const activeWhisper = !balanceVisible ? "Saldo disembunyikan" : whisper;
  const mascot = (
    <div className="relative -mb-3 -mr-2.5 -mt-4 h-[132px] w-[132px] shrink-0 sm:h-[148px] sm:w-[148px]">
      {activeWhisper ? (
        <span
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute -top-7 right-1 z-20 whitespace-nowrap rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0e2a1c] shadow-floating-nav"
        >
          {activeWhisper}
        </span>
      ) : null}
      <FinnyMascot
        angle={finnyAngle}
        mood={finnyMood}
        lookOffset={lookOffset}
        interactive
        onTap={handleFinnyTap}
        label="Sapa Finny"
        className="h-full w-full cursor-pointer drop-shadow-[0_8px_14px_rgba(5,24,15,0.28)]"
      />
    </div>
  );

  return (
    <div className={data && !error ? "space-y-4 sm:space-y-5" : "space-y-5 sm:space-y-6"}>
      <header className="flex items-start justify-between gap-4 px-1">
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-wide text-green">FinDiary</p>
          <h1 className="mt-1 truncate text-xl font-bold tracking-tight text-ink sm:text-2xl">
            {mounted ? greetingForNow() : "Halo"}
            {firstName ? `, ${firstName}` : ""}
          </h1>
          <p className="mt-1 text-xs text-ink-3 sm:text-sm">
            {mounted ? dateFormatter.format(new Date()) : "\u00A0"}
          </p>
        </div>
        <Link
          href="/profile"
          aria-label="Buka profil"
          className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring md:hidden"
        >
          <AvatarPreview
            name={displayName ?? "Pengguna"}
            src={avatarUrl}
            className="rounded-full"
            interactive={false}
          />
        </Link>
      </header>

      {loading ? (
        <DashboardSkeleton />
      ) : error ? (
        <div className="rounded-feature border border-danger-border bg-danger-bg p-6 text-center">
          <p className="text-[15px] font-semibold text-danger">{error}</p>
          <p className="mt-1 text-sm text-ink-2">Periksa koneksimu lalu coba lagi.</p>
          <button
            type="button"
            onClick={retry}
            className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-full bg-brand-green px-5 text-sm font-semibold text-white hover:bg-brand-green-hover"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Coba lagi
          </button>
        </div>
      ) : data ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start lg:gap-5">
          <div className="order-1 flex flex-col gap-4 lg:col-span-8 lg:self-stretch">
            <div className="flex-1">
              <BalanceHero
                sharedBalanceMinor={data.sharedBalanceMinor}
                personalBalanceMinor={data.personalBalanceMinor}
                wallets={data.wallets}
                visible={balanceVisible}
                onToggleVisible={handleToggleBalance}
                mascot={mascot}
              />
            </div>

            {data.daysSinceLastTransaction !== null && data.daysSinceLastTransaction >= 7 ? (
              <section
                aria-label="Pengingat mencatat"
                className="flex flex-col gap-3 rounded-card border border-success-border bg-mint p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">
                    Sudah {data.daysSinceLastTransaction} hari belum mencatat
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-ink-2">
                    Samakan saldo beberapa dompet sekaligus tanpa input satu per satu.
                  </p>
                </div>
                <Link
                  href="/wallet/adjust"
                  className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-xl bg-brand-green px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-green-hover"
                >
                  Sesuaikan saldo
                </Link>
              </section>
            ) : null}

            <section aria-label="Aksi cepat">
              <div className="grid grid-cols-4 gap-2">
                <QuickAction href="/transactions?add=1&scan=1" label="Scan struk" icon={Camera} />
                <QuickAction href="/transactions?add=1&type=TRANSFER" label="Transfer" icon={ArrowLeftRight} />
                <QuickAction href="/wallet/adjust" label="Sesuaikan saldo" icon={Scale} highlighted />
                <QuickAction href="/transactions?import=1" label="Impor mutasi" icon={Upload} />
              </div>
            </section>

            {data.upcomingBills.length > 0 ? (
              <UpcomingBillsCard
                bills={data.upcomingBills}
                onPaid={(bill) => {
                  setData((current) =>
                    current
                      ? {
                          ...current,
                          upcomingBills: current.upcomingBills.filter((item) => item.id !== bill.id),
                        }
                      : current,
                  );
                  setUndoBill(bill);
                }}
                onChanged={() => setReloadToken((token) => token + 1)}
              />
            ) : null}
          </div>

          <div className="order-3 lg:order-2 lg:col-span-4 lg:self-stretch">
            <FinnyTipCard
              sharedBudget={data.monthlyBudget}
              personalBudget={data.personalMonthlyBudget}
            />
          </div>

          <div className="order-2 lg:order-3 lg:col-span-7">
            <MonthlySummaryCard
              month={month}
              spending={data.spending}
              personalSpending={data.personalSpending}
              refreshToken={reloadToken}
              onInteract={handleChartInteract}
            />
          </div>

          <div className="order-4 lg:col-span-5">
            <RecentActivityCard initialRows={data.recentActivity} />
          </div>
        </div>
      ) : null}

      {undoBill ? (
        <UndoToast
          message={`${undoBill.name} ditandai lunas`}
          undoLabel="Batalkan"
          onUndo={() => void handleUndoBill()}
          onExpire={() => setUndoBill(null)}
          onDismiss={() => setUndoBill(null)}
        />
      ) : null}
    </div>
  );
}

function QuickAction({
  href,
  label,
  icon: Icon,
  highlighted = false,
}: {
  href: string;
  label: string;
  icon: typeof Camera;
  highlighted?: boolean;
}) {
  return (
    <Link
      href={href}
      className={
        highlighted
          ? "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-2xl border border-success-border bg-mint px-1.5 py-2 text-center text-green transition-colors hover:bg-success-bg"
          : "flex min-h-16 flex-col items-center justify-center gap-1.5 rounded-2xl border border-card-border bg-card px-1.5 py-2 text-center text-ink-2 transition-colors hover:bg-surface-subtle"
      }
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
      <span className="text-[11px] font-semibold leading-tight">{label}</span>
    </Link>
  );
}

/*
  Presentation guard for stale or malformed dashboard payloads. The live route
  always returns the current DTO, but rendering `undefined` as money produces
  `RpNaN`; failing to the existing error state is honest and keeps the user in
  the retry path instead of showing fabricated zeros.
*/
function isDashboardPayload(value: DashboardDTO | null): value is DashboardDTO {
  return Boolean(
    value &&
      Number.isFinite(value.sharedBalanceMinor) &&
      Number.isFinite(value.personalBalanceMinor) &&
      Array.isArray(value.wallets) &&
      Number.isFinite(value.monthlyBudget?.spentMinor) &&
      Number.isFinite(value.personalMonthlyBudget?.spentMinor) &&
      Array.isArray(value.spending?.byDay) &&
      Array.isArray(value.personalSpending?.byDay) &&
      Array.isArray(value.goals) &&
      Array.isArray(value.recentActivity) &&
      Array.isArray(value.upcomingBills),
  );
}

function DashboardSkeleton() {
  return (
    <div
      className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-5"
      aria-busy="true"
      aria-label="Memuat ringkasan"
    >
      <Skeleton className="h-52 rounded-feature lg:col-span-8" />
      <Skeleton className="h-52 rounded-feature lg:col-span-4" />
      <Skeleton className="h-72 rounded-feature lg:col-span-7" />
      <Skeleton className="h-72 rounded-feature lg:col-span-5" />
    </div>
  );
}
