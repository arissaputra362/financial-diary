"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, ImageIcon, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { MotionSheet } from "@/components/ui/MotionSheet";
import { FinnyMascot } from "@/components/brand/FinnyMascot";
import { GoldAssetType, GoldBrand, JewelryType, WalletScope } from "@/lib/generated/prisma/enums";
import { apiRequest } from "@/lib/api-client";
import { formatIDR } from "@/lib/format";
import { compressCameraImage } from "@/lib/compress-image";
import { normalizeMoneyValue, parseMoneyInputValue } from "@/lib/money-input";
import { parsePurityPermille } from "@/lib/gold";
import { GoldAssetIcon } from "./GoldAssetIcon";
import { JEWELRY_TYPE_OPTIONS } from "./goldAssetIcons";
import { MoneyInput } from "@/components/ui/MoneyInput";
import type { CreateGoldAssetInput, GoldAssetDTO, GoldScanResultDTO } from "@/types/gold";

const MAX_SCAN_FILE_BYTES = 4_194_304;
const ALLOWED_SCAN_MIME = ["image/jpeg", "image/png", "image/webp"];
const PURITY_OPTIONS = ["24K", "22K", "18K", "17K", "16K", "10K", "9K"] as const;

function purityInputFromPermille(value: number): string {
  return [...PURITY_OPTIONS].sort(
    (left, right) => Math.abs(parsePurityPermille(left) - value) - Math.abs(parsePurityPermille(right) - value),
  )[0] ?? "24K";
}

function todayDate(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function messageFrom(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

interface GoldAssetModalProps {
  open: boolean;
  initialAsset?: GoldAssetDTO | null;
  onClose: () => void;
  onSuccess: () => void;
}

export function GoldAssetModal({ open, initialAsset = null, onClose, onSuccess }: GoldAssetModalProps) {
  const [activeTab, setActiveTab] = useState<"manual" | "scan">("manual");
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reviewingScan, setReviewingScan] = useState(false);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  // Form State
  const [type, setType] = useState<GoldAssetType>(GoldAssetType.BULLION);
  const [jewelryType, setJewelryType] = useState<JewelryType>(JewelryType.OTHER);
  const [brand, setBrand] = useState<GoldBrand>(GoldBrand.ANTAM);
  const [brandCustomName, setBrandCustomName] = useState("");
  const [name, setName] = useState("");
  const [weightGrams, setWeightGrams] = useState<string>("");
  const [purityInput, setPurityInput] = useState<string>("24K");
  const [buyPriceMinor, setBuyPriceMinor] = useState<string>("");
  const [purchaseDate, setPurchaseDate] = useState<string>(todayDate());
  const [scope, setScope] = useState<WalletScope>(WalletScope.PERSONAL);
  const [serialNumber, setSerialNumber] = useState("");
  const [notes, setNotes] = useState("");
  const [receiptId, setReceiptId] = useState<string | undefined>(undefined);

  const resetForm = useCallback((asset: GoldAssetDTO | null) => {
    setActiveTab("manual");
    setLoading(false);
    setScanning(false);
    setDragActive(false);
    setError(null);
    setReviewingScan(false);
    setType(asset?.type ?? GoldAssetType.BULLION);
    setJewelryType(asset?.jewelryType ?? JewelryType.OTHER);
    setBrand(asset?.brand ?? GoldBrand.ANTAM);
    setBrandCustomName(asset?.brandCustomName ?? "");
    setName(asset?.name ?? "");
    setWeightGrams(asset ? String(asset.weightGrams) : "");
    setPurityInput(asset ? purityInputFromPermille(asset.purityPermille) : "24K");
    setBuyPriceMinor(asset ? normalizeMoneyValue(String(asset.buyPriceMinor)) : "");
    setPurchaseDate(asset?.purchaseDate ?? todayDate());
    setScope(asset?.scope ?? WalletScope.PERSONAL);
    setSerialNumber(asset?.serialNumber ?? "");
    setNotes(asset?.notes ?? "");
    setReceiptId(asset?.receiptId ?? undefined);
  }, []);

  useEffect(() => {
    /* Reset only when the dialog opens or the edited asset changes. */
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (open) resetForm(initialAsset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialAsset?.id, resetForm]);

  const dirty =
    activeTab === "scan"
      ? reviewingScan
      : type !== (initialAsset?.type ?? GoldAssetType.BULLION) ||
        jewelryType !== (initialAsset?.jewelryType ?? JewelryType.OTHER) ||
        brand !== (initialAsset?.brand ?? GoldBrand.ANTAM) ||
        brandCustomName !== (initialAsset?.brandCustomName ?? "") ||
        name !== (initialAsset?.name ?? "") ||
        weightGrams !== (initialAsset ? String(initialAsset.weightGrams) : "") ||
        purityInput !== (initialAsset ? purityInputFromPermille(initialAsset.purityPermille) : "24K") ||
        buyPriceMinor !== (initialAsset ? normalizeMoneyValue(String(initialAsset.buyPriceMinor)) : "") ||
        purchaseDate !== (initialAsset?.purchaseDate ?? todayDate()) ||
        scope !== (initialAsset?.scope ?? WalletScope.PERSONAL) ||
        serialNumber !== (initialAsset?.serialNumber ?? "") ||
        notes !== (initialAsset?.notes ?? "") ||
        receiptId !== (initialAsset?.receiptId ?? undefined);

  async function handleScanUpload(file: File, fromCamera = false) {
    setError(null);
    if (!ALLOWED_SCAN_MIME.includes(file.type)) {
      setError("Format foto harus JPG, PNG, atau WebP.");
      return;
    }

    let uploadFile = file;
    if (fromCamera && file.size > MAX_SCAN_FILE_BYTES) {
      try {
        uploadFile = await compressCameraImage(file);
      } catch {
        setError("Foto dari kamera tidak dapat diperkecil. Coba ambil ulang atau pilih dari galeri.");
        return;
      }
    }

    if (uploadFile.size > MAX_SCAN_FILE_BYTES) {
      setError("Ukuran foto maksimal 4 MB.");
      return;
    }
    setScanning(true);

    try {
      const formData = new FormData();
      formData.append("file", uploadFile);

      const res = await fetch("/api/gold/scan", {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        throw new Error("Gagal memindai foto.");
      }

      const data: GoldScanResultDTO = await res.json();

      // For a new asset, use the extracted fields as a review draft. When
      // attaching a scan to an existing asset, preserve its saved information.
      if (!initialAsset) {
        if (data.scanType === "JEWELRY_RECEIPT") {
          setType(GoldAssetType.JEWELRY);
        } else {
          setType(GoldAssetType.BULLION);
        }
        setBrand(data.brand || GoldBrand.ANTAM);
        setBrandCustomName(data.brandCustomName || "");
        setName(data.name || "");
        setWeightGrams(data.weightGrams ? String(data.weightGrams) : "");
        setPurityInput(purityInputFromPermille(data.purityPermille));
        setBuyPriceMinor(data.buyPriceMinor != null ? normalizeMoneyValue(String(data.buyPriceMinor)) : "");
        setPurchaseDate(data.purchaseDate || todayDate());
        setSerialNumber(data.serialNumber || "");
        setNotes("");
      }
      setReceiptId(data.receiptId);
      setReviewingScan(true);

      // Switch to manual tab for review
      setActiveTab("manual");
    } catch (e) {
      setError(messageFrom(e, "Gagal memindai gambar emas."));
    } finally {
      setScanning(false);
    }
  }

  function openPicker(source: "camera" | "gallery") {
    const input = source === "camera" ? cameraInputRef.current : galleryInputRef.current;
    if (!input) return;
    input.value = "";
    input.click();
  }

  function handleDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (!Array.from(event.dataTransfer.types).includes("Files")) return;
    event.preventDefault();
    if (scanning) {
      event.dataTransfer.dropEffect = "none";
      return;
    }
    event.dataTransfer.dropEffect = "copy";
    setDragActive(true);
  }

  function handleDragLeave(event: React.DragEvent<HTMLDivElement>) {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDragActive(false);
  }

  function handleDrop(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    if (scanning) return;
    const file = event.dataTransfer.files[0];
    if (!file) return;
    void handleScanUpload(file);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    const grams = parseFloat(weightGrams);
    if (isNaN(grams) || grams <= 0) {
      setError("Berat emas harus berupa angka lebih besar dari 0");
      return;
    }

    const price = parseMoneyInputValue(buyPriceMinor);
    if (isNaN(price) || price < 0) {
      setError("Harga beli tidak valid");
      return;
    }

    if (!name.trim()) {
      setError("Nama aset emas wajib diisi");
      return;
    }

    setLoading(true);

    try {
      const payload: CreateGoldAssetInput = {
        name: name.trim(),
        type,
        jewelryType: type === GoldAssetType.JEWELRY ? jewelryType : undefined,
        brand,
        brandCustomName: brandCustomName.trim() || undefined,
        scope,
        weightGrams: grams,
        purityPermille: parsePurityPermille(purityInput),
        buyPriceMinor: price,
        purchaseDate,
        serialNumber: serialNumber.trim() || undefined,
        notes: notes.trim() || undefined,
        receiptId,
      };

      const res = await apiRequest(initialAsset ? `/api/gold/assets/${initialAsset.id}` : "/api/gold/assets", {
        method: initialAsset ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        throw new Error(res.data?.error?.message || "Gagal menyimpan aset emas.");
      }

      onSuccess();
      onClose();
    } catch (err) {
      setError(messageFrom(err, "Terjadi kesalahan saat menyimpan aset."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <MotionSheet
      open={open}
      onClose={onClose}
      dirty={dirty}
      busy={loading || scanning}
      ariaLabelledBy="gold-modal-title"
      zIndexClassName="z-50"
      panelClassName="relative max-w-lg p-6"
    >
      {({ requestClose }) => (
        <>
        <button
          type="button"
          onClick={requestClose}
          aria-label="Tutup modal"
          className="absolute top-5 right-5 inline-flex h-9 w-9 items-center justify-center rounded-full text-ink-3 hover:bg-canvas hover:text-ink"
        >
          <X className="h-5 w-5" />
        </button>

        <h2 id="gold-modal-title" className="text-xl font-bold text-ink">
          {initialAsset ? "Edit Tabungan Emas" : "Catat Tabungan Emas"}
        </h2>
        <p className="mt-1 text-sm text-ink-2">
          Simpan catatan logam mulia batangan atau emas perhiasan keluargamu.
        </p>

        {/* Tab switch */}
        <div className="mt-5 grid grid-cols-2 rounded-2xl bg-canvas p-1">
          <button
            type="button"
            onClick={() => setActiveTab("manual")}
            className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition ${
              activeTab === "manual"
                ? "bg-card text-green shadow-xs"
                : "text-ink-3 hover:text-ink"
            }`}
          >
            <GoldAssetIcon type={GoldAssetType.BULLION} size="sm" className="h-7 w-7 rounded-lg bg-transparent shadow-none" />
            {initialAsset ? "Edit Manual" : "Input Manual"}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("scan")}
            className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition ${
              activeTab === "scan"
                ? "bg-card text-green shadow-xs"
                : "text-ink-3 hover:text-ink"
            }`}
          >
            <Sparkles className="h-4 w-4 text-green" />
            {initialAsset ? (initialAsset.receiptId ? "Ganti foto" : "Tambah foto") : "Pindai AI"}
          </button>
        </div>

        {error ? (
          <div className="mt-4 rounded-2xl bg-danger-bg p-3 text-sm font-medium text-danger">
            {error}
          </div>
        ) : null}

        {activeTab === "scan" ? (
          <div
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={`mt-6 flex flex-col items-center justify-center rounded-3xl border-2 border-dashed p-8 text-center transition-colors ${
              dragActive
                ? "border-green bg-mint ring-4 ring-green/10"
                : "border-card-border bg-surface-subtle"
            }`}
          >
            {scanning ? (
              <div className="flex items-center justify-center gap-3">
                <div className="relative flex h-20 w-16 items-center justify-center overflow-hidden rounded-2xl bg-card text-green">
                  <Camera className="h-7 w-7" aria-hidden="true" />
                  <span
                    aria-hidden="true"
                    className="scan-beam pointer-events-none absolute inset-x-0 top-0 h-1.5 bg-emerald-400 shadow-[0_0_14px_rgba(52,211,153,0.85)]"
                  />
                </div>
                <FinnyMascot angle="side" mood="scanning" className="h-20 w-20 shrink-0" />
              </div>
            ) : (
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-mint text-green">
                <Camera className="h-8 w-8" />
              </div>
            )}
            <h3 className="mt-4 font-bold text-ink">
              {scanning ? "Memindai dengan Gemini Vision..." : "Unggah Foto Certicard / Nota Emas"}
            </h3>
            <p className="mt-1 text-xs text-ink-3">
              Foto kemasan certicard (Antam/UBS) atau nota pembelian toko perhiasan fisik.
            </p>
            <p className="mt-1 text-xs text-ink-3">Seret dan lepaskan foto ke area ini, atau pilih sumber foto.</p>

            <div className="mt-5 grid w-full gap-2 sm:grid-cols-2">
              <Button
                type="button"
                onClick={() => openPicker("camera")}
                className="w-full"
                disabled={scanning}
              >
                <Camera className="h-4 w-4" aria-hidden="true" />
                Ambil foto dengan kamera
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => openPicker("gallery")}
                className="w-full"
                disabled={scanning}
              >
                <ImageIcon className="h-4 w-4" aria-hidden="true" />
                Pilih dari galeri
              </Button>
            </div>
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              className="sr-only"
              aria-label="Ambil foto certicard atau nota dengan kamera"
              disabled={scanning}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleScanUpload(file, true);
              }}
            />
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              aria-label="Pilih foto certicard atau nota dari galeri"
              disabled={scanning}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleScanUpload(file);
              }}
            />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className={`mt-5 space-y-4${reviewingScan ? " stagger-reveal" : ""}`}>
            {reviewingScan ? (
              <p role="status" className="rounded-2xl bg-mint px-4 py-3 text-sm font-medium text-green">
                {initialAsset
                  ? "Foto hasil scan siap ditambahkan. Simpan perubahan untuk menautkannya ke catatan emas."
                  : "Periksa kembali data hasil pindai sebelum disimpan."}
              </p>
            ) : null}
            {/* Tipe Emas */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-ink-2">
                Tipe Emas <span className="text-danger" aria-hidden="true">*</span>
              </label>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setType(GoldAssetType.BULLION)}
                  className={`flex items-center justify-center gap-2 rounded-2xl border p-3 text-sm font-semibold transition ${
                    type === GoldAssetType.BULLION
                      ? "border-green bg-mint text-green"
                      : "border-card-border bg-card text-ink-2"
                  }`}
                >
                  <GoldAssetIcon type={GoldAssetType.BULLION} size="sm" className="h-7 w-7 rounded-lg bg-transparent shadow-none" />
                  Logam Mulia (Batangan)
                </button>
                <button
                  type="button"
                  onClick={() => setType(GoldAssetType.JEWELRY)}
                  className={`flex items-center justify-center gap-2 rounded-2xl border p-3 text-sm font-semibold transition ${
                    type === GoldAssetType.JEWELRY
                      ? "border-green bg-mint text-green"
                      : "border-card-border bg-card text-ink-2"
                  }`}
                >
                  <GoldAssetIcon type={GoldAssetType.JEWELRY} size="sm" className="h-7 w-7 rounded-lg bg-transparent shadow-none" />
                  Perhiasan
                </button>
              </div>
            </div>

            {type === GoldAssetType.JEWELRY ? (
              <div>
                <p id="gold-jewelry-type-label" className="block text-xs font-semibold uppercase tracking-wider text-ink-2">
                  Jenis Perhiasan <span className="text-danger" aria-hidden="true">*</span>
                </p>
                <div
                  role="group"
                  aria-labelledby="gold-jewelry-type-label"
                  className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-3"
                >
                  {JEWELRY_TYPE_OPTIONS.map((option) => {
                    const selected = jewelryType === option.value;
                    return (
                      <button
                        key={option.value}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setJewelryType(option.value)}
                        className={`inline-flex min-h-11 items-center justify-center gap-1.5 rounded-2xl border px-3 text-sm font-semibold transition-colors ${
                          selected
                            ? "border-green bg-mint text-green"
                            : "border-card-border bg-card text-ink-2 hover:bg-surface-subtle"
                        }`}
                      >
                        <GoldAssetIcon
                          type={GoldAssetType.JEWELRY}
                          jewelryType={option.value}
                          size="sm"
                          className="h-7 w-7 rounded-lg bg-transparent shadow-none"
                        />
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            {/* Brand (jika Bullion) */}
            {type === GoldAssetType.BULLION ? (
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-ink-2">
                  Brand / Produsen <span className="text-danger" aria-hidden="true">*</span>
                </label>
                <select
                  value={brand}
                  onChange={(e) => setBrand(e.target.value as GoldBrand)}
                  className="mt-1.5 w-full rounded-2xl border border-input-border bg-card p-3 text-sm font-medium text-ink focus:border-green focus:outline-hidden"
                >
                  <option value={GoldBrand.ANTAM}>Antam (Logam Mulia)</option>
                  <option value={GoldBrand.UBS}>UBS Gold</option>
                  <option value={GoldBrand.GALERI_24}>Galeri 24 (Pegadaian)</option>
                  <option value={GoldBrand.LOTUS_ARCHI}>Lotus Archi</option>
                  <option value={GoldBrand.OTHER}>Brand Lainnya</option>
                </select>
              </div>
            ) : null}

            {type === GoldAssetType.BULLION && brand === GoldBrand.OTHER ? (
              <div>
                <label htmlFor="gold-custom-brand" className="block text-xs font-semibold uppercase tracking-wider text-ink-2">
                  Nama merek
                </label>
                <input
                  id="gold-custom-brand"
                  type="text"
                  maxLength={100}
                  value={brandCustomName}
                  onChange={(event) => setBrandCustomName(event.target.value)}
                  className="mt-1.5 w-full rounded-2xl border border-input-border bg-card p-3 text-sm font-medium text-ink focus:border-green focus:outline-hidden"
                />
              </div>
            ) : null}

            {/* Nama Aset */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-ink-2">
                Nama Barang <span className="text-danger" aria-hidden="true">*</span>
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={type === GoldAssetType.BULLION ? "Contoh: Antam Certicard 10g" : "Contoh: Cincin Berlian 18K"}
                className="mt-1.5 w-full rounded-2xl border border-input-border bg-card p-3 text-sm font-medium text-ink focus:border-green focus:outline-hidden"
                required
              />
            </div>

            {/* Berat & Kadar */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-ink-2">
                  Berat (Gram) <span className="text-danger" aria-hidden="true">*</span>
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0.001"
                  value={weightGrams}
                  onChange={(e) => setWeightGrams(e.target.value)}
                  placeholder="Misal: 5.0"
                  className="mt-1.5 w-full rounded-2xl border border-input-border bg-card p-3 text-sm font-medium text-ink focus:border-green focus:outline-hidden"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-ink-2">
                  Kadar Kemurnian <span className="text-danger" aria-hidden="true">*</span>
                </label>
                <select
                  value={purityInput}
                  onChange={(e) => setPurityInput(e.target.value)}
                  className="mt-1.5 w-full rounded-2xl border border-input-border bg-card p-3 text-sm font-medium text-ink focus:border-green focus:outline-hidden"
                >
                  <option value="24K">24K (99.9% - Murni)</option>
                  <option value="22K">22K (91.6%)</option>
                  <option value="18K">18K (75% / Cap 750)</option>
                  <option value="17K">17K (70% / Cap 700)</option>
                  <option value="16K">16K (65%)</option>
                  <option value="10K">10K (42%)</option>
                  <option value="9K">9K (37.5% / Cap 375)</option>
                </select>
              </div>
            </div>

            {/* Harga Beli & Tanggal */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="gold-buy-price"
                  className="block text-xs font-semibold uppercase tracking-wider text-ink-2"
                >
                  Modal Beli (Rp) <span className="text-danger" aria-hidden="true">*</span>
                </label>
                <div className="mt-1.5 flex items-center gap-1.5 rounded-2xl border border-input-border bg-card px-3 py-3 focus-within:border-green">
                  <span className="text-sm font-semibold text-ink-2">Rp</span>
                  <MoneyInput
                    id="gold-buy-price"
                    value={buyPriceMinor}
                    onValueChange={setBuyPriceMinor}
                    placeholder="7.500.000"
                    className="w-full min-w-0 bg-transparent text-sm font-medium tabular-nums text-ink outline-none placeholder:text-placeholder"
                  />
                </div>
                {buyPriceMinor ? (
                  <p className="mt-1 text-xs text-ink-3">{formatIDR(parseMoneyInputValue(buyPriceMinor))}</p>
                ) : null}
              </div>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-ink-2">
                  Tanggal Perolehan <span className="text-danger" aria-hidden="true">*</span>
                </label>
                <input
                  type="date"
                  value={purchaseDate}
                  onChange={(e) => setPurchaseDate(e.target.value)}
                  className="mt-1.5 w-full rounded-2xl border border-input-border bg-card p-3 text-sm font-medium text-ink focus:border-green focus:outline-hidden"
                  required
                />
              </div>
            </div>

            {/* Scope (Pribadi / Bersama) */}
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-ink-2">
                Cakupan Tabungan <span className="text-danger" aria-hidden="true">*</span>
              </label>
              <div className="mt-1.5 flex gap-3">
                <label className="flex items-center gap-2 text-sm font-medium text-ink">
                  <input
                    type="radio"
                    name="scope"
                    value={WalletScope.PERSONAL}
                    checked={scope === WalletScope.PERSONAL}
                    onChange={() => setScope(WalletScope.PERSONAL)}
                    className="accent-green"
                  />
                  Tabungan Pribadi
                </label>
                <label className="flex items-center gap-2 text-sm font-medium text-ink">
                  <input
                    type="radio"
                    name="scope"
                    value={WalletScope.SHARING}
                    checked={scope === WalletScope.SHARING}
                    onChange={() => setScope(WalletScope.SHARING)}
                    className="accent-green"
                  />
                  Tabungan Bersama (Keluarga)
                </label>
              </div>
            </div>

            {/* Nomor Seri & Catatan */}
            <div>
              <label htmlFor="gold-serial-number" className="block text-xs font-semibold uppercase tracking-wider text-ink-2">
                Nomor Seri (Opsional)
              </label>
              <input
                id="gold-serial-number"
                type="text"
                maxLength={100}
                value={serialNumber}
                onChange={(e) => setSerialNumber(e.target.value)}
                placeholder="Nomor pada certicard atau nota"
                className="mt-1.5 w-full rounded-2xl border border-input-border bg-card p-3 text-sm font-medium text-ink focus:border-green focus:outline-hidden"
              />
            </div>
            <div>
              <label htmlFor="gold-notes" className="block text-xs font-semibold uppercase tracking-wider text-ink-2">
                Catatan (Opsional)
              </label>
              <textarea
                id="gold-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: disimpan di brankas"
                className="mt-1.5 w-full resize-y rounded-2xl border border-input-border bg-card p-3 text-sm font-medium text-ink focus:border-green focus:outline-hidden"
              />
            </div>

            <div className="mt-6 flex justify-end gap-3 pt-3">
              <button
                type="button"
                onClick={requestClose}
                className="rounded-full px-5 py-2.5 text-sm font-semibold text-ink-3 hover:bg-canvas"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={loading}
                className="rounded-full bg-brand-green px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-green-hover disabled:opacity-50"
              >
                {loading ? "Menyimpan..." : initialAsset ? "Simpan Perubahan" : "Simpan Aset Emas"}
              </button>
            </div>
          </form>
        )}
        </>
      )}
    </MotionSheet>
  );
}
