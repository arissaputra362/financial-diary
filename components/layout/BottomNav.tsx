"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Coins, House, PiggyBank, Plus, Receipt, SquaresFour, User, Users, Wallet, type IconProps } from "@phosphor-icons/react";
import type { ComponentType } from "react";
import { AnimatePresence, LayoutGroup, m } from "motion/react";
import { requestTransactionAddIntent } from "@/lib/transaction-add-intent";
import {
  fetchClientProfileSummary,
  patchClientProfileAvatar,
  patchClientProfileDisplayName,
} from "@/lib/client-profile";
import { cn } from "@/lib/utils";
import { AvatarPreview } from "@/components/profile/AvatarPreview";
import { useDialogFocusTrap } from "@/hooks/useDialogFocusTrap";

const NAV_SPRING = { type: "spring" as const, stiffness: 460, damping: 44, mass: 0.85 };
const POPUP_SPRING = { duration: 0.18, ease: [0.22, 1, 0.36, 1] as const };
const FAB_SPRING = { type: "spring" as const, stiffness: 500, damping: 34, mass: 0.75 };

type NavItem = {
  href: string;
  label: string;
  icon: ComponentType<IconProps>;
  matchPrefix?: string;
};

function isNavItemActive(pathname: string, item: NavItem): boolean {
  const target = item.matchPrefix ?? item.href;
  return pathname === target || pathname.startsWith(`${target}/`);
}

const primaryItems: NavItem[] = [
  { href: "/home", label: "Beranda", icon: House },
  { href: "/wallet", label: "Wallet", icon: Wallet },
  { href: "/transactions?add=1", label: "Tambah", icon: Plus },
  { href: "/transactions", label: "Aktivitas", icon: Receipt, matchPrefix: "/transactions" },
];

const moreItems: NavItem[] = [
  { href: "/budget", label: "Budget", icon: PiggyBank },
  { href: "/assets", label: "Aset", icon: Coins },
  { href: "/family", label: "Keluarga", icon: Users },
  { href: "/profile", label: "Profil", icon: User },
];

export function BottomNav() {
  const pathname = usePathname();
  const router = useRouter();
  const [moreState, setMoreState] = useState<{ pathname: string; open: boolean }>({
    pathname,
    open: false,
  });
  const [profile, setProfile] = useState<{ displayName: string; avatarUrl: string | null } | null>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const moreOpen = moreState.pathname === pathname && moreState.open;
  const moreIsActive = moreItems.some((item) => isNavItemActive(pathname, item));

  /*
    The menu is scoped to the pathname it was opened on. A route change makes
    `moreOpen` false without an effect, so navigation never leaves a stale sheet
    over the new page.
  */
  const setMoreOpen = useCallback(
    (next: boolean | ((open: boolean) => boolean)) => {
      setMoreState((current) => {
        const currentOpen = current.pathname === pathname && current.open;
        const nextOpen = typeof next === "function" ? next(currentOpen) : next;
        return { pathname, open: nextOpen };
      });
    },
    [pathname],
  );

  const closeMore = useCallback(() => {
    setMoreOpen(false);
    moreButtonRef.current?.focus();
  }, [setMoreOpen]);

  useDialogFocusTrap(moreOpen, moreMenuRef, closeMore);

  useEffect(() => {
    let active = true;
    const loadProfile = (forceRefresh = false) => fetchClientProfileSummary(forceRefresh)
      .then((cached) => {
        if (!active || !cached) return;
        setProfile({ displayName: cached.displayName, avatarUrl: cached.avatarUrl });
      })
      .catch(() => undefined);
    const onProfileUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ displayName?: string; avatarUrl?: string | null }>)
        .detail;
      if (!detail) {
        void loadProfile(true);
        return;
      }
      let handled = false;
      if ("displayName" in detail && typeof detail.displayName === "string") {
        const nextName = detail.displayName.trim() || "Pengguna";
        patchClientProfileDisplayName(nextName);
        setProfile((current) => (current ? { ...current, displayName: nextName } : current));
        handled = true;
      }
      if ("avatarUrl" in detail) {
        const nextAvatar = detail.avatarUrl ?? null;
        patchClientProfileAvatar(nextAvatar);
        setProfile((current) => (current ? { ...current, avatarUrl: nextAvatar } : current));
        handled = true;
      }
      if (!handled) {
        void loadProfile(true);
      }
    };
    void loadProfile();
    window.addEventListener("profile-avatar-updated", onProfileUpdated);
    window.addEventListener("profile-updated", onProfileUpdated);
    return () => {
      active = false;
      window.removeEventListener("profile-avatar-updated", onProfileUpdated);
      window.removeEventListener("profile-updated", onProfileUpdated);
    };
  }, []);

  const openAddIntent = (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (pathname !== "/transactions") return;
    event.preventDefault();
    if (requestTransactionAddIntent()) return;
    const params = new URLSearchParams(window.location.search);
    params.set("add", "1");
    router.push(`/transactions?${params.toString()}`);
  };

  return (
    <>
      <AnimatePresence>
        {moreOpen ? (
          <m.button
            key="more-backdrop"
            type="button"
            aria-label="Tutup menu lainnya"
            onClick={closeMore}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="modal-overlay fixed inset-0 z-30 bg-black/10 md:hidden"
          />
        ) : null}
      </AnimatePresence>

      <nav
        aria-label="Navigasi utama"
        data-nav="bottom"
        className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] z-40 grid grid-cols-5 gap-1 rounded-[22px] border border-white/10 bg-navy p-2 text-white shadow-floating-nav md:hidden"
      >
        <LayoutGroup id="bottom-nav">
        {primaryItems.map((item) => {
          const isAdd = item.href.includes("add=1");
          const isActive = !isAdd && isNavItemActive(pathname, item);
          const Icon = item.icon;

          if (isAdd) {
            return (
              <m.div
                key={item.label}
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.88 }}
                transition={FAB_SPRING}
                className="-mt-6 flex h-14 w-14 justify-self-center"
              >
                <Link
                  href={item.href}
                  onClick={openAddIntent}
                  aria-label="Tambah transaksi"
                  className="flex h-full w-full flex-col items-center justify-center rounded-full bg-brand-green text-white shadow-lg ring-4 ring-navy hover:bg-brand-green-hover"
                >
                  <Icon weight="fill" size={28} aria-hidden="true" />
                </Link>
              </m.div>
            );
          }

          return (
            <Link
              key={item.label}
              href={item.href}
              aria-label={item.label}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "relative isolate flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-colors",
                isActive
                  ? "text-green"
                  : "text-white/70 hover:bg-white/10 hover:text-white",
              )}
            >
              {isActive ? (
                <m.span
                  layoutId="bottom-nav-active-pill"
                  aria-hidden="true"
                  transition={NAV_SPRING}
                  className="absolute inset-0 -z-10 rounded-xl bg-mint"
                />
              ) : null}
              <Icon weight="fill" size={22} aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}

        <button
          ref={moreButtonRef}
          type="button"
          aria-label="Lainnya"
          aria-expanded={moreOpen}
          aria-controls={moreOpen ? "mobile-more-menu" : undefined}
          onClick={() => setMoreOpen((open) => !open)}
          className={cn(
            "relative isolate flex min-h-12 flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-semibold transition-colors",
            moreIsActive || moreOpen
              ? "text-green"
              : "text-white/70 hover:bg-white/10 hover:text-white",
          )}
        >
          {moreIsActive || moreOpen ? (
            <m.span
              layoutId="bottom-nav-active-pill"
              aria-hidden="true"
              transition={NAV_SPRING}
              className="absolute inset-0 -z-10 rounded-xl bg-mint"
            />
          ) : null}
          <SquaresFour weight="fill" size={22} aria-hidden="true" />
          <span>Lainnya</span>
        </button>

        <AnimatePresence>
          {moreOpen ? (
            <m.div
              ref={moreMenuRef}
              key="mobile-more-menu"
              id="mobile-more-menu"
              aria-label="Menu lainnya"
              initial={{ opacity: 0, y: 10, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={POPUP_SPRING}
              className="modal-panel absolute bottom-full right-0 z-50 mb-3 w-52 origin-bottom-right rounded-2xl border border-white/10 bg-navy p-2 text-white shadow-xl"
            >
              {moreItems.map((item) => {
                const Icon = item.icon;
                const isActive = isNavItemActive(pathname, item);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium hover:bg-white/10",
                      isActive && "bg-mint font-semibold text-green",
                    )}
                  >
                    {item.href === "/profile" && profile ? (
                      <AvatarPreview
                        name={profile.displayName}
                        src={profile.avatarUrl}
                        className="rounded-full"
                        interactive={false}
                      />
                    ) : (
                      <Icon weight="fill" size={16} aria-hidden="true" />
                    )}
                    {item.label}
                  </Link>
                );
              })}
            </m.div>
          ) : null}
        </AnimatePresence>
        </LayoutGroup>
      </nav>
    </>
  );
}
