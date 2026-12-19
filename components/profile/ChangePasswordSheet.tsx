"use client";

import { useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff } from "lucide-react";
import { ProfileSheet } from "@/components/profile/ProfileSheet";
import { Button } from "@/components/ui/Button";
import { Field, controlClasses } from "@/components/ui/Field";
import { apiRequest } from "@/lib/api-client";
import { cn } from "@/lib/utils";

type ChangePasswordSheetProps = {
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
};

type PasswordErrors = {
  currentPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
};

const MIN_PASSWORD_LENGTH = 8;

export function ChangePasswordSheet({
  open,
  onClose,
  onSaved,
}: ChangePasswordSheetProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const currentRef = useRef<HTMLInputElement>(null);
  const newRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError("");

    const nextErrors: PasswordErrors = {};
    if (!currentPassword) {
      nextErrors.currentPassword = "Masukkan kata sandi saat ini.";
    }
    if (!newPassword) {
      nextErrors.newPassword = "Masukkan kata sandi baru.";
    } else if (newPassword.length < MIN_PASSWORD_LENGTH) {
      nextErrors.newPassword = `Kata sandi baru minimal ${MIN_PASSWORD_LENGTH} karakter.`;
    }
    if (!confirmPassword) {
      nextErrors.confirmPassword = "Ulangi kata sandi baru.";
    } else if (newPassword && confirmPassword !== newPassword) {
      nextErrors.confirmPassword = "Konfirmasi kata sandi belum sama.";
    } else if (!newPassword && confirmPassword) {
      nextErrors.confirmPassword = "Isi kata sandi baru terlebih dahulu.";
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      if (nextErrors.currentPassword) currentRef.current?.focus();
      else if (nextErrors.newPassword) newRef.current?.focus();
      else confirmRef.current?.focus();
      return;
    }

    setSaving(true);
    try {
      const result = await apiRequest<{ updated: boolean }>("/api/profile/password", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      if (!result.ok) {
        const code = result.data?.error?.code;
        const message = result.data?.error?.message;

        if (code === "CURRENT_PASSWORD_INVALID") {
          setErrors({ currentPassword: message ?? "Kata sandi saat ini salah." });
          currentRef.current?.focus();
          return;
        }
        if (code === "PASSWORD_UNCHANGED") {
          setErrors({ newPassword: message ?? "Gunakan kata sandi baru yang berbeda." });
          newRef.current?.focus();
          return;
        }

        const fieldErrors = result.data?.error?.fieldErrors;
        const mapped: PasswordErrors = {
          currentPassword: fieldErrors?.currentPassword?.[0],
          newPassword: fieldErrors?.newPassword?.[0],
        };
        if (mapped.currentPassword || mapped.newPassword) {
          setErrors(mapped);
          if (mapped.currentPassword) currentRef.current?.focus();
          else newRef.current?.focus();
        } else {
          setFormError(
            result.data?.error?.message ?? "Kata sandi belum berhasil diperbarui.",
          );
        }
        return;
      }
      onSaved();
    } catch {
      setFormError("Koneksi bermasalah. Coba lagi.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <ProfileSheet
      open={open}
      title="Ganti kata sandi"
      description="Gunakan kata sandi baru yang belum pernah dipakai."
      onClose={onClose}
      initialFocusRef={currentRef}
      dirty={Boolean(currentPassword || newPassword || confirmPassword)}
      busy={saving}
      footer={(close) => (
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={close} disabled={saving}>
            Batal
          </Button>
          <Button
            type="submit"
            form="profile-password-form"
            isLoading={saving}
            loadingLabel="Menyimpan kata sandi"
          >
            Simpan kata sandi
          </Button>
        </div>
      )}
    >
      <form
        id="profile-password-form"
        onSubmit={onSubmit}
        className="space-y-4"
        aria-busy={saving || undefined}
      >
        <PasswordField
          id="profile-current-password"
          label="Kata sandi saat ini"
          autoComplete="current-password"
          value={currentPassword}
          onChange={setCurrentPassword}
          show={showCurrent}
          onToggle={() => setShowCurrent((value) => !value)}
          error={errors.currentPassword}
          inputRef={currentRef}
          disabled={saving}
        />
        <PasswordField
          id="profile-new-password"
          label="Kata sandi baru"
          autoComplete="new-password"
          value={newPassword}
          onChange={setNewPassword}
          show={showNew}
          onToggle={() => setShowNew((value) => !value)}
          error={errors.newPassword}
          inputRef={newRef}
          disabled={saving}
        />
        <PasswordField
          id="profile-confirm-password"
          label="Ulangi kata sandi baru"
          autoComplete="new-password"
          value={confirmPassword}
          onChange={setConfirmPassword}
          show={showConfirm}
          onToggle={() => setShowConfirm((value) => !value)}
          error={errors.confirmPassword}
          inputRef={confirmRef}
          disabled={saving}
        />
        <p className="text-xs text-placeholder">
          Minimal {MIN_PASSWORD_LENGTH} karakter. Perangkat lain akan diminta masuk kembali.
        </p>
        {formError ? (
          <p
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-bg px-4 py-3 text-sm font-medium text-danger"
          >
            {formError}
          </p>
        ) : null}
      </form>
    </ProfileSheet>
  );
}

type PasswordFieldProps = {
  id: string;
  label: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
  show: boolean;
  onToggle: () => void;
  error?: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
  disabled: boolean;
};

function PasswordField({
  id,
  label,
  autoComplete,
  value,
  onChange,
  show,
  onToggle,
  error,
  inputRef,
  disabled,
}: PasswordFieldProps) {
  return (
    <Field id={id} label={label} error={error}>
      <input
        ref={inputRef}
        id={id}
        type={show ? "text" : "password"}
        autoComplete={autoComplete}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={cn(controlClasses(Boolean(error)), "pr-12")}
      />
      <button
        type="button"
        onClick={onToggle}
        disabled={disabled}
        aria-label={show ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
        className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-ink-3 hover:bg-blue-wash hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
      >
        {show ? (
          <EyeOff className="h-4 w-4" aria-hidden="true" />
        ) : (
          <Eye className="h-4 w-4" aria-hidden="true" />
        )}
      </button>
    </Field>
  );
}
