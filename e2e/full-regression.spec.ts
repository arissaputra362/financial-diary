import { expect, test, type Page } from "@playwright/test";
import { createWallet, signUpOwner } from "./helpers";

/*
  Master end-to-end regression suite for Financial Diary.
  Covers happy paths, negative validation cases, edge cases, and key UX fixes
  across Auth, Home/Nav, Wallet & Bank Search, Transactions & Reports, Budget,
  Savings Goals (including live GoalDetailSheet sync & inert focus lock), Gold,
  Family, and Profile (including navbar cache sync).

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

    // Happy: valid login succeeds.
    await page.getByRole("textbox", { name: /Kata sandi/i }).fill("password123");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(/\/transactions/);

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
    await expect(page.getByRole("heading", { name: /Status budget/i })).toBeVisible();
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
    await archiveDialog.getByRole("button", { name: "Tutup" }).click();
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
    const walletBtn = addDialog.getByRole("button", { name: /Pilih dompet/i });
    if (await walletBtn.isVisible().catch(() => false)) {
      await walletBtn.click();
      await page.getByRole("dialog", { name: "Pilih dompet" }).getByRole("option").first().click();
    }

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
    await restoreBtn.click();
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
    const incomeWalletBtn = incomeDialog.getByRole("button", { name: /Pilih dompet/i });
    if (await incomeWalletBtn.isVisible().catch(() => false)) {
      await incomeWalletBtn.click();
      await page.getByRole("dialog", { name: "Pilih dompet" }).getByRole("option").first().click();
    }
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
    await page.getByRole("button", { name: /Kembali ke transaksi/i }).click();
    await expect(page.getByText("Warung Regression")).toBeVisible();

    // Search no-match shows Finny empty state.
    await page.getByLabel("Cari transaksi").fill("tidakadayangcocok999");
    await expect(page.getByRole("heading", { name: "Belum ada transaksi" })).toBeVisible();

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

    // Profile name edit updates cache/UI
    await page.goto("/profile");
    await page.getByRole("button", { name: "Ubah" }).first().click();
    const nameDialog = page.getByRole("dialog", { name: "Ubah nama" });
    await nameDialog.getByLabel(/Nama yang ditampilkan/i).fill("Owner Regression");
    await nameDialog.getByRole("button", { name: "Simpan nama" }).click();
    await expect(page.getByRole("heading", { name: "Owner Regression" })).toBeVisible();

    expect(errors, `console errors: ${errors.join("\n")}`).toEqual([]);
  });
});
