"use client";

import { useRef, useState, type FormEvent } from "react";
import { ProfileSheet } from "@/components/profile/ProfileSheet";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { apiRequest } from "@/lib/api-client";

type EditNameSheetProps = {
  open: boolean;
  initialName: string;
  onClose: () => void;
  /** Receives the saved display name; the parent updates its cache and toast. */
  onSaved: (displayName: string) => void;
};

const MAX_NAME_LENGTH = 60;

export function EditNameSheet({
  open,
  initialName,
  onClose,
  onSaved,
}: EditNameSheetProps) {
  const [name, setName] = useState(initialName);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmed = name.trim();
  const unchanged = trimmed === initialName.trim();
  const canSave = trimmed.length > 0 && !unchanged && !saving;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setFormError("");

    if (!trimmed) {
      setError("Nama tidak boleh kosong.");
      inputRef.current?.focus();
      return;
    }
    if (trimmed.length > MAX_NAME_LENGTH) {
      setError(`Nama maksimal ${MAX_NAME_LENGTH} karakter.`);
      inputRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      const result = await apiRequest<{ displayName: string }>("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ displayName: trimmed }),
      });
      if (!result.ok || !result.data) {
        const fieldMessage = result.data?.error?.fieldErrors?.displayName?.[0];
        if (fieldMessage) {
          setError(fieldMessage);
          inputRef.current?.focus();
        } else {
          /* Server-wide failures stay general, never attached to one field. */
          setFormError(
            result.data?.error?.message ?? "Nama belum berhasil diperbarui.",
          );
        }
        return;
      }
      onSaved(result.data.displayName);
    } catch {
      setFormError("Koneksi bermasalah. Coba lagi.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ProfileSheet
      open={open}
      title="Ubah nama"
      description="Nama yang tampil di beranda dan daftar anggota keluarga."
      onClose={onClose}
      initialFocusRef={inputRef}
      dirty={name !== initialName}
      busy={saving}
      footer={(close) => (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={close} disabled={saving}>
            Batal
          </Button>
          <Button
            type="submit"
            form="profile-name-form"
            disabled={!canSave}
            isLoading={saving}
            loadingLabel="Menyimpan nama"
          >
            Simpan nama
          </Button>
        </div>
      )}
    >
      <form
        id="profile-name-form"
        onSubmit={onSubmit}
        aria-busy={saving || undefined}
      >
        <Input
          ref={inputRef}
          id="profile-name"
          label="Nama yang ditampilkan"
          autoComplete="name"
          maxLength={MAX_NAME_LENGTH}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (error) setError("");
            if (formError) setFormError("");
          }}
          error={error || undefined}
          helperText={`Nama ini tampil di beranda dan daftar anggota keluarga. Maksimal ${MAX_NAME_LENGTH} karakter.`}
        />
        {formError ? (
          <p
            role="alert"
            className="mt-4 rounded-2xl border border-danger-border bg-danger-bg px-4 py-3 text-sm font-medium text-danger"
          >
            {formError}
          </p>
        ) : null}
      </form>
    </ProfileSheet>
  );
}
