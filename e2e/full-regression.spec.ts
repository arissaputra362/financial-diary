import { expect, test, type Locator, type Page } from "@playwright/test";
import { createWallet, signUpOwner } from "./helpers";

/*
  Master end-to-end regression suite for Financial Diary.
  Covers happy paths, negative validation cases, edge cases, and key UX fixes
  across Auth, Home/Nav, Wallet & Bank Search, Transactions & Reports,
  Statement Import (Kejar Catatan), Gmail Auto-Sync & PWA Push Notifications,
  Budget, Savings Goals (including live GoalDetailSheet sync & inert focus lock),
  Gold, Family, and Profile (including navbar cache sync).

  Run:
    bun run test:regression        (unit tests + this spec)
    bun run test:regression:all    (unit tests + all e2e specs)
*/

function trackConsoleErrors(page: Page, ignorePatterns: RegExp[] = []): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const text = msg.text();
      if (ignorePatterns.some((pattern) => pattern.test(text))) return;
      errors.push(text);
    }
  });
  return errors;
}

// Last-used wallet auto-selection can swap the picker button mid-click, so a miss means a wallet is already chosen.
async function chooseWalletIfNeeded(page: Page, dialog: Locator) {
  const picker = dialog.getByRole("button", { name: /Pilih dompet/i });
  try {
    await picker.click({ timeout: 3000 });
    await page.getByRole("dialog", { name: "Pilih dompet" }).getByRole("option").first().click();
  } catch {
    // Picker was replaced by an auto-selected wallet; continue.
  }
  await expect(picker).toHaveCount(0);
}

test.describe("Financial Diary — Full Regression", () => {
  test.beforeEach(() => {
    // Multi-step flows against remote Neon PostgreSQL need headroom under parallel load.
    test.setTimeout(90_000);
  });

  test("Auth & responsive login/signup validation, invite param, and route guard", async ({
    page,
  }) => {
    const errors = trackConsoleErrors(page, [/status of 401/i]);
    const email = await signUpOwner(page);

    // Clear session cookies to test unauthenticated flows.
    await page.context().clearCookies();

    // Protected route redirects to /login.
    await page.goto("/home");
    await expect(page).toHaveURL(/\/login/);

    // Invalid invite code param stays safe and pre-fills signup invite field.
    await page.goto("/login?invite=KODE-SALAH-123");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    const width = page.viewportSize()?.width ?? 1280;
    if (width >= 1024) {
      await expect(page.getByRole("heading", { level: 1, name: /Selamat datang kembali/i })).toBeVisible();
    } else if (width >= 768) {
      await expect(page.getByRole("heading", { level: 1, name: /Selamat datang kembali/i })).toBeVisible();
    } else {
      await expect(page.getByRole("heading", { level: 1, name: /Financial Diary/i })).toBeVisible();
    }

    // Switch radiogroup to Buat akun and verify invite field.
    await page.getByRole("radio", { name: "Buat akun" }).click();
    await expect(page.getByLabel(/Kode undangan/i)).toHaveValue("KODE-SALAH-123");
    await page.getByRole("radio", { name: "Masuk" }).click();

    // Negative: wrong password shows alert.
    await page.getByRole("textbox", { name: /Email/i }).fill(email);
    await page.getByRole("textbox", { name: /Kata sandi/i }).fill("SalahPassword123!");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page.getByText(/Email atau kata sandi salah/i)).toBeVisible();

    // Happy: valid login succeeds and lands on Beranda (/home).
    await page.getByRole("textbox", { name: /Kata sandi/i }).fill("password123");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(/\/home/);

    expect(errors, `console errors: ${errors.join("\n")}`).toEqual([]);
  });

  test("Home dashboard privacy toggle, Finny tap, and responsive navigation", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await signUpOwner(page);
    await createWallet(page, {
      name: "Dompet Bersama E2E",
      scope: "SHARING",
      openingBalanceMinor: 1_500_000,
    });

    await page.goto("/home");
    await expect(page.getByRole("heading", { name: /Batas belanja hari ini/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sapa Finny" }).first()).toBeVisible();

    // Interactive Finny tap does not throw errors.
    await page.getByRole("button", { name: "Sapa Finny" }).first().click();

    // Hide/show balance privacy toggle.
    const hideBtn = page.getByRole("button", { name: /Sembunyikan nominal saldo/i });
    await hideBtn.click();
    await expect(page.getByRole("button", { name: /Tampilkan nominal saldo/i })).toBeVisible();
    await page.getByRole("button", { name: /Tampilkan nominal saldo/i }).click();
    await expect(hideBtn).toBeVisible();

    // Mobile BottomNav "Lainnya" menu opens and closes on Escape.
    const width = page.viewportSize()?.width ?? 1280;
    if (width < 768) {
      const moreBtn = page.getByRole("button", { name: "Lainnya", exact: true });
      await moreBtn.click();
      await expect(moreBtn).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Escape");
      await expect(moreBtn).toHaveAttribute("aria-expanded", "false");
    }

    expect(errors, `console errors: ${errors.join("\n")}`).toEqual([]);
  });

  test("Wallet CRUD, empty validation, bank abbreviation search (BCA/BRI), monogram, and archive/restore", async ({
    page,
  }) => {
    const errors = trackConsoleErrors(page);
    await signUpOwner(page);

    await page.goto("/wallet");
    await expect(page.getByText(/Belum ada dompet/i)).toBeVisible();

    await page.getByRole("button", { name: "Buat wallet" }).click();
    const formDialog = page.getByRole("dialog", { name: "Buat dompet" });

    // Negative: submit empty name.
    await formDialog.getByRole("button", { name: "Buat dompet" }).click();
    await expect(formDialog.getByRole("alert")).toContainText(/Nama dompet belum diisi/i);

    // Open BankPickerSheet and test abbreviation search + ranking + no-match.
    await formDialog.getByRole("button", { name: /Pilih bank atau penyedia/i }).click();
    const bankDialog = page.getByRole("dialog", { name: "Pilih bank atau penyedia" });
    const searchInput = bankDialog.getByLabel(/Cari bank atau penyedia/i);

    await searchInput.fill("Bank Fiktif XYZ");
    await expect(bankDialog.getByText(/Tidak ada yang cocok/i)).toBeVisible();

    await searchInput.fill("BRI");
    await expect(
      bankDialog.getByRole("option").first(),
    ).toContainText("PT BANK RAKYAT INDONESIA (PERSERO) Tbk");

    await searchInput.fill("BCA");
    const firstBca = bankDialog.getByRole("option").first();
    await expect(firstBca).toContainText("PT BANK CENTRAL ASIA Tbk");
    await firstBca.click();

    // Create personal wallet with opening balance.
    await formDialog.getByLabel("Nama").fill("BCA Regression");
    await formDialog.getByRole("button", { name: "Pribadi" }).click();
    await formDialog.getByLabel(/Saldo awal/i).fill("1000000");
    await formDialog.getByRole("button", { name: "Buat dompet" }).click();

    // Wallet card appears with BCA monogram (not PB).
    const walletRegion = page.getByRole("region", { name: "Daftar wallet" });
    await expect(walletRegion).toContainText("BCA Regression");
    await expect(walletRegion).toContainText("BCA");

    // Archive and restore via Kelola sheet.
    await walletRegion.getByRole("button", { name: "Kelola" }).first().click();
    const manageDialog = page.getByRole("dialog", { name: "Kelola dompet" });
    await manageDialog.getByRole("button", { name: "Arsipkan" }).first().click();
    const confirmDialog = page.getByRole("alertdialog", { name: /Arsipkan dompet/i });
    await confirmDialog.getByRole("button", { name: "Arsipkan dompet" }).click();
    await expect(page.getByText(/diarsipkan/i)).toBeVisible();

    await page.getByRole("button", { name: "Lihat dompet arsip" }).click();
    const archiveDialog = page.getByRole("dialog", { name: "Kelola dompet" });
    await archiveDialog.getByRole("button", { name: "Pulihkan" }).first().click();
    await expect(archiveDialog).toBeHidden();
    await expect(page.getByRole("region", { name: "Daftar wallet" })).toContainText("BCA Regression");

    expect(errors, `console errors: ${errors.join("\n")}`).toEqual([]);
  });

  test("Transactions (expense, income, transfer), validation, soft delete/Trash restore, and monthly report", async ({
    page,
  }) => {
    const errors = trackConsoleErrors(page);
    await signUpOwner(page);
    await createWallet(page, {
      name: "BCA Sumber",
      scope: "SHARING",
      openingBalanceMinor: 2_000_000,
    });
    await createWallet(page, {
      name: "Mandiri Tujuan",
      scope: "PERSONAL",
      openingBalanceMinor: 500_000,
    });

    await page.goto("/transactions");
    // Mobile renders "Tambah"; tablet/desktop renders "Tambah transaksi".
    await page.locator("main").getByRole("button", { name: /^Tambah/i }).first().click();
    const addDialog = page.getByRole("dialog", { name: "Tambah transaksi" });

    // Negative: empty amount.
    await addDialog.getByRole("button", { name: "Simpan transaksi" }).click();
    await expect(addDialog.getByText(/Jumlah harus lebih dari 0/i)).toBeVisible();

    // Ensure a wallet is selected (first wallet in picker if not preselected).
    await chooseWalletIfNeeded(page, addDialog);

    // Add expense.
    await addDialog.getByLabel("Jumlah").fill("150000");
    await addDialog.getByRole("button", { name: "Makanan" }).click();
    await addDialog.getByRole("button", { name: /Toko dan catatan/i }).click();
    await addDialog.getByLabel(/Nama toko/i).fill("Warung Regression");
    await addDialog.getByRole("button", { name: "Simpan transaksi" }).click();
    await expect(page.getByText("Warung Regression")).toBeVisible();

    // Soft delete -> UndoToast -> Trash -> Restore.
    await page.getByRole("button", { name: /Hapus transaksi Warung Regression/i }).click();
    await page
      .getByRole("alertdialog", { name: /Hapus transaksi/i })
      .getByRole("button", { name: "Hapus transaksi" })
      .click();
    await expect(page.getByRole("button", { name: /Undo \(/i })).toBeVisible();

    await page.getByRole("tab", { name: "Trash" }).click();
    const restoreBtn = page.getByRole("button", { name: /Pulihkan transaksi Warung Regression/i });
    const restored = page.waitForResponse(
      (res) => res.url().includes("/restore") && res.request().method() === "POST" && res.status() === 200,
    );
    await restoreBtn.click();
    await restored;
    await expect(restoreBtn).toBeHidden();
    await page.getByRole("tab", { name: "Transaksi" }).click();
    await expect(page.getByText("Warung Regression")).toBeVisible();

    // Add income (wait for active wallets to load so auto-selection or picker is ready).
    const walletsLoaded = page.waitForResponse(
      (res) => res.url().includes("/api/wallets") && res.status() === 200,
    );
    await page.goto("/transactions?add=1&type=MONEY_IN");
    await walletsLoaded;
    const incomeDialog = page.getByRole("dialog", { name: "Tambah transaksi" });
    await incomeDialog.getByLabel("Jumlah").fill("500000");
    await chooseWalletIfNeeded(page, incomeDialog);
    await incomeDialog.getByRole("button", { name: "Pendapatan" }).click();
    await incomeDialog.getByRole("button", { name: "Simpan transaksi" }).click();
    await expect(page.getByText("+Rp500.000")).toBeVisible();

    // Transfer between wallets (BCA Sumber -> Mandiri Tujuan).
    const transferWalletsLoaded = page.waitForResponse(
      (res) => res.url().includes("/api/wallets") && res.status() === 200,
    );
    await page.goto("/transactions?add=1&type=TRANSFER");
    await transferWalletsLoaded;
    const transferDialog = page.getByRole("dialog", { name: "Tambah transaksi" });
    await transferDialog.getByLabel("Jumlah").fill("200000");
    await transferDialog.locator("#from-wallet-picker").click();
    await page
      .getByRole("dialog", { name: "Pilih dompet" })
      .getByRole("option", { name: /BCA Sumber/i })
      .first()
      .click();
    await transferDialog.locator("#to-wallet-picker").click();
    await page
      .getByRole("dialog", { name: "Pilih dompet" })
      .getByRole("option", { name: /Mandiri Tujuan/i })
      .first()
      .click();
    await transferDialog.getByRole("button", { name: "Simpan transaksi" }).click();
    await expect(page.getByText("Rp200.000").first()).toBeVisible();

    // Open monthly report and return.
    await page.getByRole("button", { name: "Laporan" }).click();
    await expect(page).toHaveURL(/view=ringkasan/);
    await expect(page.getByRole("region", { name: /Batas aman/i })).toBeVisible();
    const backToList = page.waitForResponse(
      (res) => res.url().includes("/api/transactions?") && res.request().method() === "GET" && res.status() === 200,
    );
    await page.getByRole("button", { name: /Kembali ke transaksi/i }).click();
    await backToList;
    await expect(page.getByText("Warung Regression")).toBeVisible();

    // Search no-match shows Finny empty state; dev Fast Refresh can reset the box right after typing.
    const search = page.getByLabel("Cari transaksi");
    await expect(async () => {
      if ((await search.inputValue()) !== "tidakadayangcocok999") {
        await search.fill("tidakadayangcocok999");
      }
      await expect(page.getByRole("heading", { name: "Belum ada transaksi" })).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15_000 });

    expect(errors, `console errors: ${errors.join("\n")}`).toEqual([]);
  });

  test("Budget scope isolation, Goals live detail update & inert lock, Gold, Family, and Profile sync", async ({
    page,
  }) => {
    // Intentional negative test submits a goal correction exceeding saved amount (HTTP 422).
    const errors = trackConsoleErrors(page, [/status of 422/i]);
    await signUpOwner(page);

    // Budget
    await page.goto("/budget");
    await expect(page.getByRole("button", { name: "Simpan budget" })).toBeDisabled();
    await page.getByLabel(/Budget bersama periode ini/i).fill("3000000");
    await page.getByRole("button", { name: "Simpan budget" }).click();
    await expect(page.getByText(/Budget bersama tersimpan/i)).toBeVisible();

    await page.getByRole("tab", { name: "Pribadi" }).click();
    await expect(page.getByText(/Belum ada budget pribadi/i)).toBeVisible();

    // Goals: create, open detail, record progress, verify live update & inert, reject negative
    await page.goto("/goals");
    await page.getByRole("button", { name: "Buat target baru" }).click();
    await page.getByLabel(/Nama target/i).fill("Dana Darurat Regression");
    await page.getByLabel(/Nominal target/i).fill("5000000");
    await page.getByRole("button", { name: "Simpan target" }).click();
    await expect(page.getByText("Dana Darurat Regression")).toBeVisible();

    await page.getByRole("button", { name: /Detail Dana Darurat Regression/i }).click();
    const detailDialog = page.getByRole("dialog", { name: "Dana Darurat Regression" });
    await detailDialog.getByRole("button", { name: "Catat progres" }).click();

    // Nested adjust dialog should make detail sheet inert (excluded from ARIA role queries).
    const detailPanel = page.locator('[aria-labelledby="goal-detail-title"]');
    await expect(detailPanel).toHaveAttribute("inert", "");
    const adjustDialog = page.getByTestId("adjust-dialog");
    await adjustDialog.getByLabel(/Jumlah progres/i).fill("1000000");
    await adjustDialog.getByRole("button", { name: "Simpan progres" }).click();

    // GoalDetailSheet updates immediately without reopening.
    await expect(detailDialog).toContainText("Terkumpul Rp1.000.000 dari Rp5.000.000");
    await expect(detailDialog).toContainText("20%");

    // Negative: correction larger than saved amount is rejected.
    await detailDialog.getByRole("button", { name: "Koreksi progres" }).click();
    await adjustDialog.getByLabel(/Jumlah progres/i).fill("2000000");
    await adjustDialog.getByRole("button", { name: "Simpan progres" }).click();
    await expect(adjustDialog.getByRole("alert")).toContainText(/tidak boleh minus/i);
    await adjustDialog.getByRole("button", { name: "Batal" }).click();
    await detailDialog.getByRole("button", { name: "Tutup detail" }).click();

    // Gold page: verify empty state then add a 1g Antam gold asset.
    await page.goto("/assets?tab=emas");
    await expect(page.getByRole("heading", { name: "Belum ada catatan emas" })).toBeVisible();
    await page.getByRole("button", { name: "Tambah Emas" }).click();
    const goldDialog = page.getByRole("dialog", { name: "Catat Tabungan Emas" });
    await goldDialog.getByPlaceholder(/Antam Certicard/i).fill("Antam Regression 1g");
    await goldDialog.getByPlaceholder(/Misal: 5\.0/i).fill("1");
    await goldDialog.getByLabel(/MODAL BELI/i).fill("2100000");
    await goldDialog.getByRole("button", { name: "Simpan Aset Emas" }).click();
    await expect(page.getByText("Antam Regression 1g")).toBeVisible();

    // Family page & empty state
    await page.goto("/family");
    await expect(page.getByText(/Belum ada aktivitas bersama/i).first()).toBeVisible();

    // Profile name edit updates cache/UI (scoped to the Nama SettingsRow so it does not hit Aturan dompet Gmail).
    await page.goto("/profile");
    await page
      .locator("div.min-h-14", { has: page.getByText("Nama", { exact: true }) })
      .getByRole("button", { name: "Ubah" })
      .click();
    const nameDialog = page.getByRole("dialog", { name: "Ubah nama" });
    await nameDialog.getByLabel(/Nama yang ditampilkan/i).fill("Owner Regression");
    await nameDialog.getByRole("button", { name: "Simpan nama" }).click();
    await expect(page.getByRole("heading", { name: "Owner Regression" })).toBeVisible();

    expect(errors, `console errors: ${errors.join("\n")}`).toEqual([]);
  });

  test("Kejar Catatan statement import: CSV review edit persistence, transfer flow, confirm/undo, and duplicate recovery", async ({
    page,
  }) => {
    // Intentional duplicate upload check triggers HTTP 409 (IMPORT_DUPLICATE_FILE).
    const errors = trackConsoleErrors(page, [/status of 409/i]);
    await signUpOwner(page);
    await createWallet(page, {
      name: "BCA Mutasi",
      scope: "SHARING",
      openingBalanceMinor: 2_000_000,
    });
    await createWallet(page, {
      name: "Mandiri Pasangan",
      scope: "PERSONAL",
      openingBalanceMinor: 500_000,
    });

    const now = new Date();
    const dd = String(now.getDate()).padStart(2, "0");
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const yyyy = String(now.getFullYear());
    const dateCell = `${dd}/${mm}/${yyyy}`;
    const csvBuffer = Buffer.from(
      [
        "Tanggal,Keterangan,Debit,Kredit",
        `${dateCell},TRANSFER BI-FAST KE REKENING UJI,25000,`,
        `${dateCell},TRANSFER BI-FAST DARI REKENING UJI,,40000`,
        `${dateCell},PEMBELIAN MAKAN SIANG,18000,`,
        `${dateCell},GAJI UJI,,500000`,
      ].join("\n"),
      "utf-8",
    );

    await page.goto("/transactions");
    await page.locator("[data-import-statement-trigger]").click();
    const importDialog = page.getByRole("dialog", { name: /Impor mutasi/i });
    await expect(importDialog).toBeVisible();

    // Ensure BCA Mutasi is selected as upload wallet.
    const walletSelector = importDialog.getByRole("button", { name: /Ganti|Pilih dompet tujuan/i });
    const walletSelectorText = await walletSelector.textContent();
    if (!walletSelectorText?.includes("BCA Mutasi")) {
      await walletSelector.click();
      await page
        .getByRole("dialog", { name: "Pilih dompet" })
        .getByRole("option", { name: /BCA Mutasi/i })
        .first()
        .click();
    }

    // IMP-01: Upload CSV statement and verify review screen loads parsed rows.
    await importDialog.locator('input[aria-label="Pilih berkas mutasi"]').setInputFiles({
      name: "kejar-catatan-regression.csv",
      mimeType: "text/csv",
      buffer: csvBuffer,
    });

    const reviewDialog = page.getByRole("dialog", { name: /Tinjau draft impor mutasi/i });
    // First upload compiles the import route and parses the file; allow extra headroom.
    await expect(reviewDialog).toBeVisible({ timeout: 45_000 });
    await expect(reviewDialog.getByText("PEMBELIAN MAKAN SIANG")).toBeVisible();
    await expect(reviewDialog.getByText("GAJI UJI")).toBeVisible();

    const ensureRowExpanded = async (row: Locator) => {
      const toggle = row.locator("button[aria-expanded]");
      if ((await toggle.getAttribute("aria-expanded")) !== "true") {
        await toggle.click();
      }
    };

    // IMP-02: Edit category on ready row and verify server save feedback.
    const mealRow = reviewDialog.locator("li", { hasText: "PEMBELIAN MAKAN SIANG" });
    await ensureRowExpanded(mealRow);
    await mealRow.getByLabel("Kategori").selectOption("transport");
    await expect(mealRow.getByText("Perubahan tersimpan.")).toBeVisible();

    // IMP-03: Incoming transfer stays NEEDS_REVIEW with Transfer button disabled;
    // debit transfer requires partner wallet and does not auto-include on wallet pick.
    const incomingTransferRow = reviewDialog.locator("li", {
      hasText: "TRANSFER BI-FAST DARI REKENING UJI",
    });
    await expect(incomingTransferRow).toContainText(/Kemungkinan transfer masuk/i);
    await ensureRowExpanded(incomingTransferRow);
    await expect(
      incomingTransferRow.getByRole("button", { name: "Transfer", exact: true }),
    ).toBeDisabled();

    const outgoingTransferRow = reviewDialog.locator("li", {
      hasText: "TRANSFER BI-FAST KE REKENING UJI",
    });
    await ensureRowExpanded(outgoingTransferRow);
    await outgoingTransferRow.getByRole("button", { name: /Pilih dompet pasangan/i }).click();
    await page
      .getByRole("dialog", { name: "Pilih dompet pasangan" })
      .getByRole("option", { name: /Mandiri Pasangan/i })
      .first()
      .click();
    await expect(outgoingTransferRow).toContainText("Mandiri Pasangan");

    // Picking a partner wallet must not auto-include the row until the user explicitly includes it.
    const includeTransferBtn = outgoingTransferRow.getByRole("button", {
      name: /Ikutkan TRANSFER BI-FAST KE REKENING UJI/i,
    });
    await expect(includeTransferBtn).toHaveAttribute("aria-pressed", "false");
    await includeTransferBtn.click();
    await expect(
      outgoingTransferRow.getByRole("button", {
        name: /Lewati TRANSFER BI-FAST KE REKENING UJI/i,
      }),
    ).toHaveAttribute("aria-pressed", "true");

    // IMP-04: Confirm 3 ready rows (meal, salary, debit transfer) -> Complete -> Undo back to review.
    await reviewDialog.getByRole("button", { name: "Simpan 3 transaksi" }).click();
    const completeDialog = page.getByRole("dialog", { name: /Ringkasan impor/i });
    await expect(completeDialog).toContainText("Impor selesai disimpan ke BCA Mutasi");
    await expect(completeDialog).toContainText("3 baris disimpan");

    await completeDialog.getByRole("button", { name: /Batalkan impor \(Undo\)/i }).click();
    await expect(reviewDialog).toBeVisible();
    await expect(reviewDialog.getByText(/Impor dibatalkan/i)).toBeVisible();
    await reviewDialog.getByRole("button", { name: /Tutup/i }).first().click();
    await expect(reviewDialog).toBeHidden();

    // IMP-05: Uploading the same CSV again surfaces duplicate recovery card.
    await page.locator("[data-import-statement-trigger]").click();
    const dupDialog = page.getByRole("dialog", { name: /Impor mutasi/i });
    await dupDialog.locator('input[aria-label="Pilih berkas mutasi"]').setInputFiles({
      name: "kejar-catatan-regression.csv",
      mimeType: "text/csv",
      buffer: csvBuffer,
    });
    await expect(dupDialog.getByRole("button", { name: "Buka batch sebelumnya" })).toBeVisible();
    await dupDialog.getByRole("button", { name: "Buka batch sebelumnya" }).click();
    await expect(reviewDialog).toBeVisible();
    // Category edit from IMP-02 persisted across close & reopen.
    const reopenedMealRow = reviewDialog.locator("li", { hasText: "PEMBELIAN MAKAN SIANG" });
    await expect(reopenedMealRow).toContainText("Transportasi");

    expect(errors, `console errors: ${errors.join("\n")}`).toEqual([]);
  });

  test("Gmail auto-sync settings, wallet rules CRUD, PWA notifications sheet, manifest/SW, and deep-link guard", async ({
    page,
    request,
  }) => {
    const errors = trackConsoleErrors(page);

    // GML-01: PWA manifest and service worker are served cleanly.
    const manifestRes = await request.get("/manifest.webmanifest");
    expect(manifestRes.status()).toBe(200);
    const manifestJson = (await manifestRes.json()) as { name?: string; icons?: unknown[] };
    expect(manifestJson.name).toBe("Financial Diary");
    expect(Array.isArray(manifestJson.icons) && manifestJson.icons.length > 0).toBe(true);

    const swRes = await request.get("/sw.js");
    expect(swRes.status()).toBe(200);
    expect(await swRes.text()).toContain("push");

    // GML-02: Unauthenticated Gmail & notification API routes fail closed with 401.
    expect((await request.get("/api/integrations/gmail")).status()).toBe(401);
    expect((await request.get("/api/notifications/subscriptions")).status()).toBe(401);

    await signUpOwner(page);
    await createWallet(page, {
      name: "BCA Gmail",
      scope: "PERSONAL",
      openingBalanceMinor: 1_000_000,
    });

    // GML-03: Profile displays automation summary rows and GmailSyncSheet wallet rule CRUD + validation.
    await page.goto("/profile");
    await expect(page.getByRole("heading", { name: "Catatan Otomatis & Notifikasi" })).toBeVisible();
    await expect(page.getByText("Belum aktif")).toBeVisible();
    await expect(page.getByText("Belum ada akun terhubung")).toBeVisible();
    await expect(page.getByText("Belum ada aturan")).toBeVisible();

    await page.getByRole("button", { name: "Kelola" }).click();
    const gmailDialog = page.getByRole("dialog", { name: /Sinkronisasi Gmail \(0\/3\)/i });
    await expect(gmailDialog).toBeVisible();
    await expect(gmailDialog.getByText("Belum ada akun Gmail terhubung")).toBeVisible();
    await expect(gmailDialog.getByRole("button", { name: "Hubungkan Gmail" })).toBeVisible();

    await gmailDialog.getByRole("button", { name: "Tambah aturan" }).click();
    // Negative: submit empty rule form.
    await gmailDialog.getByRole("button", { name: "Simpan Aturan" }).click();
    await expect(gmailDialog.getByRole("alert")).toBeVisible();

    await gmailDialog.getByLabel(/Bank atau dompet digital/i).fill("BCA");
    await gmailDialog.getByLabel(/4 digit terakhir rekening/i).fill("8821");
    await gmailDialog.getByLabel(/Dompet tujuan/i).selectOption({ label: "BCA Gmail (Pribadi)" });
    await gmailDialog.getByRole("button", { name: "Simpan Aturan" }).click();
    await expect(gmailDialog.getByText("BCA (*8821)")).toBeVisible();
    await expect(gmailDialog.getByText("BCA Gmail")).toBeVisible();

    // Delete created rule and confirm empty state returns.
    await gmailDialog.getByRole("button", { name: /Hapus aturan bca 8821/i }).click();
    await expect(gmailDialog.getByText(/Belum ada aturan bank/i)).toBeVisible();

    // GML-04: Cross-sheet navigation to NotificationSettingsSheet and guard on test push.
    await gmailDialog.getByRole("button", { name: "Lihat Notifikasi" }).click();
    const notifDialog = page.getByRole("dialog", { name: "Notifikasi HP" });
    await expect(notifDialog).toBeVisible();
    await expect(notifDialog.getByRole("switch", { name: /Nyalakan notifikasi di HP ini/i })).toBeVisible();
    await expect(notifDialog.getByRole("switch", { name: /Kabar slip tercatat otomatis/i })).toBeDisabled();
    await expect(notifDialog.getByRole("switch", { name: /Kabar slip perlu dicek/i })).toBeDisabled();

    await notifDialog.getByRole("button", { name: "Kirim Uji Coba" }).click();
    await expect(
      notifDialog.getByText(/Nyalakan notifikasi di HP ini dulu sebelum mengirim uji coba/i),
    ).toBeVisible();
    await notifDialog.getByRole("button", { name: /Tutup notifikasi hp/i }).click();
    await expect(notifDialog).toBeHidden();

    // GML-05: Stale/missing ?gmailItem= deep link shows graceful notice and cleans URL.
    await page.goto("/transactions?gmailItem=00000000-0000-4000-8000-000000000000");
    await expect(page.getByText("Slip Gmail ini sudah tidak menunggu konfirmasi.")).toBeVisible();
    await expect(page).not.toHaveURL(/gmailItem=/);

    expect(errors, `console errors: ${errors.join("\n")}`).toEqual([]);
  });
});
