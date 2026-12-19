"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, LogOut, ShieldCheck, Sun, User } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { ConfirmActionDialog } from "@/components/ui/ConfirmActionDialog";
import {
  ThemeControl,
  THEME_LABELS,
  useThemePreference,
} from "@/components/profile/ThemeControl";
import { AvatarPreview } from "@/components/profile/AvatarPreview";
import { ProfileSheet } from "@/components/profile/ProfileSheet";
import { ProfileSection, SettingsRow } from "@/components/profile/ProfileSection";
import { ProfileToast, type ProfileToastTone } from "@/components/profile/ProfileToast";
import { EditNameSheet } from "@/components/profile/EditNameSheet";
import { EditAvatarSheet } from "@/components/profile/EditAvatarSheet";
import { ChangePasswordSheet } from "@/components/profile/ChangePasswordSheet";
import {
  invalidateClientProfile,
  patchClientProfileAvatar,
  patchClientProfileDisplayName,
} from "@/lib/client-profile";

type MeState = {
  user: { id: string; email: string; displayName: string; avatarUrl: string | null };
  household: { id: string; name: string } | null;
  role: string;
  status: string;
};

type ToastState = { tone: ProfileToastTone; message: string };

const PAGE_WRAP = "mx-auto w-full max-w-3xl space-y-5";

export default function ProfilePage() {
  const router = useRouter();
  const themePreference = useThemePreference();
  const [me, setMe] = useState<MeState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [nameOpen, setNameOpen] = useState(false);
  const [avatarOpen, setAvatarOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const loadMe = useCallback(async () => {
    try {
      const response = await fetch("/api/auth/me");
      if (response.status === 401) {
        invalidateClientProfile();
        router.push("/login");
        return;
      }
      if (!response.ok) {
        setLoadError("Profil belum bisa dimuat.");
        return;
      }
      const data = (await response.json()) as MeState;
      setMe(data);
    } catch {
      setLoadError("Koneksi bermasalah. Periksa jaringan lalu coba lagi.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    /* Initial profile fetch; loadMe owns its loading and error state. */
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadMe();
  }, [loadMe]);

  const retry = () => {
    setLoadError(null);
    setLoading(true);
    void loadMe();
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) {
        setLogoutOpen(false);
        setToast({ tone: "error", message: "Belum bisa keluar. Coba lagi." });
        return;
      }
      invalidateClientProfile();
      router.push("/login");
    } catch {
      setLogoutOpen(false);
      setToast({ tone: "error", message: "Koneksi bermasalah. Belum bisa keluar." });
    } finally {
      setLoggingOut(false);
    }
  };

  if (loading) {
    return (
      <AppShell>
        <div className={PAGE_WRAP} aria-busy="true" aria-label="Memuat profil">
          <div className="space-y-2 px-1">
            <Skeleton className="h-3 w-16" />
            <Skeleton className="h-8 w-32" />
            <Skeleton className="h-4 w-64 max-w-full" />
          </div>
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-44 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </AppShell>
    );
  }

  if (loadError) {
    return (
      <AppShell>
        <div className={PAGE_WRAP}>
          <PageHeader
            eyebrow="Akun"
            title="Profil"
            description="Kelola identitas, keamanan, dan tampilan aplikasimu."
          />
          <Card variant="danger">
            <h2 className="text-base font-semibold text-ink">
              Profil belum bisa dimuat.
            </h2>
            <p className="mt-1 text-sm text-ink-2">
              Data akun tidak tersedia saat ini. Periksa koneksi lalu coba lagi.
            </p>
            <Button className="mt-4" onClick={retry}>
              Coba lagi
            </Button>
          </Card>
        </div>
      </AppShell>
    );
  }

  const displayName = me?.user?.displayName || "Pengguna";
  const avatarUrl = me?.user?.avatarUrl ?? null;
  const avatarSrc = withVersion(avatarUrl, avatarVersion);
  const roleLabel =
    me?.role === "OWNER"
      ? "Pemilik keluarga"
      : me?.role === "MEMBER"
        ? "Anggota"
        : me?.role;
  const statusLabel =
    me?.status === "APPROVED"
      ? "Aktif"
      : me?.status === "PENDING"
        ? "Menunggu persetujuan"
        : me?.status;

  return (
    <AppShell>
      <div className={PAGE_WRAP}>
        <PageHeader
          eyebrow="Akun"
          title="Profil"
          description="Kelola identitas, keamanan, dan tampilan aplikasimu."
        />

        <Card>
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <AvatarPreview name={displayName} src={avatarSrc} size="xl" interactive={false} />
              <button
                type="button"
                onClick={() => setAvatarOpen(true)}
                aria-label="Ganti foto profil"
                className="absolute -bottom-2 -right-2 flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-full bg-green text-white shadow-pill">
                  <Camera className="h-4 w-4" aria-hidden="true" />
                </span>
              </button>
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-xl font-bold text-ink">{displayName}</h2>
              <p className="mt-0.5 break-words text-sm text-ink-2">{me?.user?.email}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {roleLabel ? (
                  <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-mint px-3 text-xs font-semibold text-green">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    {roleLabel}
                  </span>
                ) : null}
                {statusLabel ? (
                  <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-surface-subtle px-3 text-xs font-semibold text-ink-2">
                    <span className="h-2 w-2 rounded-full bg-green" aria-hidden="true" />
                    {statusLabel}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
        </Card>

        <ProfileSection title="Informasi pribadi" icon={User}>
          <SettingsRow
            label="Nama"
            value={displayName}
            action={
              <Button size="sm" variant="secondary" onClick={() => setNameOpen(true)}>
                Ubah
              </Button>
            }
          />
          <SettingsRow
            label="Email"
            value={me?.user?.email}
            hint="Tidak dapat diubah"
          />
          <SettingsRow
            label="Keluarga"
            value={me?.household?.name ?? "Belum ada keluarga"}
            href="/family"
            actionLabel="Buka"
          />
        </ProfileSection>

        <ProfileSection title="Keamanan" icon={ShieldCheck}>
          <SettingsRow
            label="Kata sandi"
            value="••••••••"
            action={
              <Button size="sm" variant="secondary" onClick={() => setPasswordOpen(true)}>
                Ganti
              </Button>
            }
          />
          <SettingsRow
            label="Keluar"
            icon={LogOut}
            tone="danger"
            value="Perlu masuk lagi untuk memakai aplikasi."
            action={
              <Button
                size="sm"
                variant="danger"
                onClick={() => setLogoutOpen(true)}
              >
                Keluar
              </Button>
            }
          />
        </ProfileSection>

        <ProfileSection title="Tampilan" icon={Sun}>
          <SettingsRow
            label="Tema"
            value={THEME_LABELS[themePreference]}
            action={
              <Button size="sm" variant="secondary" onClick={() => setThemeOpen(true)}>
                Ubah
              </Button>
            }
          />
        </ProfileSection>
      </div>

      {nameOpen ? (
        <EditNameSheet
          open
          initialName={displayName}
          onClose={() => setNameOpen(false)}
          onSaved={(nextName) => {
            setMe((current) =>
              current
                ? { ...current, user: { ...current.user, displayName: nextName } }
                : current,
            );
            patchClientProfileDisplayName(nextName);
            window.dispatchEvent(
              new CustomEvent("profile-updated", { detail: { displayName: nextName } }),
            );
            setNameOpen(false);
            setToast({ tone: "success", message: "Nama berhasil diperbarui." });
          }}
        />
      ) : null}

      {avatarOpen ? (
        <EditAvatarSheet
          open
          name={displayName}
          avatarUrl={avatarSrc}
          onClose={() => setAvatarOpen(false)}
          onSaved={(nextAvatarUrl) => {
            setMe((current) =>
              current
                ? { ...current, user: { ...current.user, avatarUrl: nextAvatarUrl } }
                : current,
            );
            patchClientProfileAvatar(nextAvatarUrl);
            window.dispatchEvent(
              new CustomEvent("profile-avatar-updated", { detail: { avatarUrl: nextAvatarUrl } }),
            );
            setAvatarVersion((version) => version + 1);
            setAvatarOpen(false);
            setToast({ tone: "success", message: "Foto profil diperbarui." });
          }}
        />
      ) : null}

      {passwordOpen ? (
        <ChangePasswordSheet
          open
          onClose={() => setPasswordOpen(false)}
          onSaved={() => {
            setPasswordOpen(false);
            setToast({
              tone: "success",
              message: "Kata sandi diperbarui. Perangkat lain perlu masuk kembali.",
            });
          }}
        />
      ) : null}

      {themeOpen ? (
        <ProfileSheet
          open
          title="Pilihan tema"
          description="Berlaku untuk semua halaman aplikasi. Perubahan langsung tersimpan."
          onClose={() => setThemeOpen(false)}
          footer={(close) => (
            <Button variant="secondary" className="w-full" onClick={close}>
              Tutup
            </Button>
          )}
        >
          <ThemeControl />
        </ProfileSheet>
      ) : null}

      <ConfirmActionDialog
        open={logoutOpen}
        title="Keluar dari akun ini?"
        description="Kamu perlu masuk lagi untuk membuka data keuangan keluarga."
        confirmLabel="Keluar"
        tone="danger"
        busy={loggingOut}
        onCancel={() => setLogoutOpen(false)}
        onConfirm={handleLogout}
      />

      {toast ? (
        <ProfileToast
          key={`${toast.tone}-${toast.message}`}
          message={toast.message}
          tone={toast.tone}
          onDismiss={() => setToast(null)}
        />
      ) : null}
    </AppShell>
  );
}

function withVersion(url: string | null, version: number): string | null {
  if (!url) return null;
  if (version === 0) return url;
  return `${url}${url.includes("?") ? "&" : "?"}v=${version}`;
}
