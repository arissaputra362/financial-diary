"use client";

import { useRef, useState, type ChangeEvent } from "react";
import Image from "next/image";
import { Check, ImagePlus, Loader2 } from "lucide-react";
import { ProfileSheet } from "@/components/profile/ProfileSheet";
import { AvatarPreview } from "@/components/profile/AvatarPreview";
import { Button } from "@/components/ui/Button";
import { apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type EditAvatarSheetProps = {
  open: boolean;
  name: string;
  /** Current avatar URL, already cache-busted by the parent. */
  avatarUrl: string | null;
  onClose: () => void;
  onSaved: (avatarUrl: string) => void;
};

type AvatarPreset = { id: string; label: string };

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_AVATAR_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/* The emoji field that used to live here was never rendered; presets are SVGs. */
const AVATAR_PRESETS: AvatarPreset[] = [
  { id: "leaf", label: "Daun" },
  { id: "finny", label: "Finny" },
  { id: "ocean", label: "Ombak" },
  { id: "sun", label: "Matahari" },
  { id: "woman", label: "Wanita" },
  { id: "man", label: "Pria" },
  { id: "boy", label: "Anak laki-laki" },
  { id: "girl", label: "Anak perempuan" },
];

const PRESET_IDS = new Set(AVATAR_PRESETS.map((preset) => preset.id));

/** Reads the exact `preset:<id>` segment out of the avatar version query. */
function activePresetId(avatarUrl: string | null): string | null {
  if (!avatarUrl) return null;
  try {
    const version = new URL(avatarUrl, "http://localhost").searchParams.get("version") ?? "";
    const match = /(?:^|-)preset:([a-z0-9_-]+)/i.exec(version);
    const id = match?.[1];
    return id && PRESET_IDS.has(id) ? id : null;
  } catch {
    return null;
  }
}

export function EditAvatarSheet({
  open,
  name,
  avatarUrl,
  onClose,
  onSaved,
}: EditAvatarSheetProps) {
  const [saving, setSaving] = useState<"upload" | string | null>(null);
  const [error, setError] = useState("");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadButtonRef = useRef<HTMLButtonElement>(null);
  const activePreset = activePresetId(avatarUrl);

  const saveFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError("");

    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      setError("Gunakan foto JPG, PNG, atau WebP.");
      uploadButtonRef.current?.focus();
      return;
    }
    if (file.size === 0) {
      setError("Berkas foto kosong. Pilih foto lain.");
      uploadButtonRef.current?.focus();
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setError("Ukuran foto maksimal 2 MB.");
      uploadButtonRef.current?.focus();
      return;
    }

    setSaving("upload");
    try {
      const body = new FormData();
      body.append("photo", file);
      const result = await apiRequest<{ avatarUrl: string }>("/api/profile/avatar", {
        method: "PUT",
        body,
      });
      if (!result.ok || !result.data) {
        setError(result.data?.error?.message ?? "Foto profil belum berhasil diperbarui.");
        uploadButtonRef.current?.focus();
        return;
      }
      onSaved(result.data.avatarUrl);
    } catch {
      setError("Koneksi bermasalah. Coba lagi.");
      uploadButtonRef.current?.focus();
    } finally {
      setSaving(null);
    }
  };

  const choosePreset = async (preset: AvatarPreset) => {
    setError("");
    setSaving(preset.id);
    try {
      const body = new FormData();
      body.append("preset", preset.id);
      const result = await apiRequest<{ avatarUrl: string }>("/api/profile/avatar", {
        method: "PUT",
        body,
      });
      if (!result.ok || !result.data) {
        setError(result.data?.error?.message ?? "Avatar belum berhasil dipilih.");
        return;
      }
      onSaved(result.data.avatarUrl);
    } catch {
      setError("Koneksi bermasalah. Coba lagi.");
    } finally {
      setSaving(null);
    }
  };

  const busy = saving !== null;

  return (
    <ProfileSheet
      open={open}
      title="Ganti foto"
      description="Unggah foto sendiri atau pilih salah satu avatar."
      onClose={onClose}
      initialFocusRef={uploadButtonRef}
      busy={busy}
      footer={(close) => (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={close} disabled={busy}>
            Selesai
          </Button>
        </div>
      )}
    >
      <div className="flex justify-center">
        <AvatarPreview name={name} src={avatarUrl} size="xl" interactive={false} />
      </div>

      <div className="mt-5">
        <Button
          ref={uploadButtonRef}
          variant="secondary"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          isLoading={saving === "upload"}
          loadingLabel="Mengunggah foto"
          className="w-full sm:w-auto"
        >
          <ImagePlus className="h-4 w-4" aria-hidden="true" />
          Unggah foto
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          tabIndex={-1}
          disabled={busy}
          onChange={(event) => void saveFile(event)}
        />
        <p className="mt-2 text-xs text-placeholder">
          JPG, PNG, atau WebP. Maksimal 2 MB.
        </p>
      </div>

      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-2xl border border-danger-border bg-danger-bg px-4 py-3 text-sm font-medium text-danger"
        >
          {error}
        </p>
      ) : null}

      <div className="mt-5">
        <p className="mb-3 text-sm font-medium text-ink-2">Pilih avatar</p>
        <div className="grid grid-cols-4 gap-3">
          {AVATAR_PRESETS.map((preset) => {
            const selected = activePreset === preset.id;
            const itemSaving = saving === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => void choosePreset(preset)}
                disabled={busy}
                aria-pressed={selected}
                aria-label={`Pilih avatar ${preset.label}`}
                className={cn(
                  "group relative rounded-2xl p-1 outline-none transition-transform hover:scale-105",
                  "disabled:cursor-not-allowed disabled:opacity-60",
                  "focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                  selected ? "ring-2 ring-green ring-offset-2 ring-offset-card" : "",
                )}
              >
                <Image
                  src={`/api/profile/avatar?preset=${encodeURIComponent(preset.id)}`}
                  alt=""
                  width={72}
                  height={72}
                  unoptimized
                  loading="lazy"
                  className="aspect-square w-full rounded-full"
                />
                {itemSaving ? (
                  <span className="absolute inset-1 flex items-center justify-center rounded-full bg-navy/50">
                    <Loader2 className="h-5 w-5 animate-spin text-white" aria-hidden="true" />
                  </span>
                ) : null}
                {selected ? (
                  <span className="absolute -right-0.5 -top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-green text-white">
                    <Check className="h-3 w-3" aria-hidden="true" />
                  </span>
                ) : null}
                <span className="mt-1 block text-[11px] font-medium leading-tight text-ink-2">
                  {preset.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </ProfileSheet>
  );
}
