import { expect, test, type Page } from "@playwright/test";
import { createWallet, signUpOwner } from "./helpers";

function trackConsoleErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  page.on("pageerror", (error) => errors.push(String(error)));
  return errors;
}

function todayJakartaDay(): number {
  return Number(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Jakarta",
      day: "numeric",
    }).format(new Date()),
  );
}

test.describe("Retention Phase 1 E2E (Batas Belanja Hari Ini, Catat 1-Ketuk, Tagihan Rutin)", () => {
  test("login redirects to /home and Opsi B keeps 4 Aksi Cepat without favorite strip on Beranda", async ({
    page,
  }) => {
    const errors = trackConsoleErrors(page);
    const email = await signUpOwner(page);
    await page.request.post("/api/auth/logout");

    await page.goto("/login");
    await page.getByRole("textbox", { name: /Email/i }).fill(email);
    await page.getByRole("textbox", { name: /Kata sandi/i }).fill("password123");
    await page.getByRole("button", { name: "Masuk", exact: true }).click();
    await expect(page).toHaveURL(/\/home/);

    await expect(page.getByRole("heading", { name: /Batas belanja hari ini/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Scan struk/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Transfer/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Sesuaikan saldo/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Impor mutasi/i })).toBeVisible();
    // Opsi B: no Catat 1-ketuk block directly on Beranda
    await expect(page.getByRole("heading", { name: /Catat 1-ketuk/i })).toHaveCount(0);

    // On mobile, Batas belanja hari ini appears above Ringkasan bulan ini (Opsi B hierarchy)
    const width = page.viewportSize()?.width ?? 1280;
    if (width < 1024) {
      const guidanceBox = await page
        .getByRole("heading", { name: /Batas belanja hari ini/i })
        .boundingBox();
      const summaryBox = await page
        .getByRole("heading", { name: /Ringkasan bulan ini/i })
        .boundingBox();
      expect(guidanceBox).not.toBeNull();
      expect(summaryBox).not.toBeNull();
      expect(guidanceBox!.y).toBeLessThan(summaryBox!.y);
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });

  test("daily spending guidance, recurring bill reservation/pay/undo, and Cara hitung sheet work end-to-end", async ({
    page,
  }) => {
    const errors = trackConsoleErrors(page);
    await signUpOwner(page);
    const sharedWallet = await createWallet(page, {
      name: "BCA Bersama E2E",
      scope: "SHARING",
      openingBalanceMinor: 10_000_000,
    });
    await createWallet(page, {
      name: "GoPay Pribadi E2E",
      scope: "PERSONAL",
      openingBalanceMinor: 2_000_000,
    });

    // Set shared budget Rp 3.000.000 and personal budget Rp 1.000.000
    const sharedBudgetRes = await page.request.put("/api/budget", {
      data: { amountMinor: 3_000_000, scope: "shared" },
    });
    expect(sharedBudgetRes.status()).toBe(200);
    const personalBudgetRes = await page.request.put("/api/budget", {
      data: { amountMinor: 1_000_000, scope: "personal" },
    });
    expect(personalBudgetRes.status()).toBe(200);

    // Create a shared recurring bill via UI on /budget (validates SHARED scope mapping)
    await page.goto("/budget");
    await page.getByRole("tab", { name: "Bersama" }).click();
    await expect(page.getByText(/Batas belanja hari ini/i)).toBeVisible();

    const dueDay = Math.min(28, todayJakartaDay());
    await page.getByRole("button", { name: /^Tambah$/i }).click();
    const billDialog = page.getByRole("dialog", { name: /Tambah tagihan bersama/i });
    await expect(billDialog).toBeVisible();
    await billDialog.getByLabel(/Nama tagihan/i).fill("Wi-Fi Biznet E2E");
    await billDialog.getByLabel(/Jumlah/i).fill("300000");
    await billDialog.getByLabel(/Jatuh tempo/i).fill(String(dueDay));
    await billDialog.getByRole("button", { name: /Pilih dompet/i }).click();
    await page.getByRole("option", { name: new RegExp(sharedWallet.name) }).click();
    await billDialog.getByRole("button", { name: /Simpan tagihan/i }).click();

    await expect(page.getByText("Wi-Fi Biznet E2E")).toBeVisible();
    await expect(page.getByText(/Tagihan disisihkan/i)).toBeVisible();

    // Open Cara hitung sheet and close with Escape
    await page.getByRole("button", { name: /Cara hitung/i }).click();
    await expect(page.getByRole("heading", { name: /Cara hitung batas belanja hari ini/i })).toBeVisible();
    await expect(page.getByText(/Tagihan rutin belum lunas disisihkan/i)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("heading", { name: /Cara hitung batas belanja hari ini/i })).toHaveCount(0);

    // Verify UpcomingBillsCard appears on /home, pay bill, verify daily guidance stays stable and Undo works
    await page.goto("/home");
    await expect(page.getByRole("heading", { name: /Tagihan jatuh tempo dekat/i })).toBeVisible();
    await expect(page.getByText("Wi-Fi Biznet E2E")).toBeVisible();

    const dailyCard = page.locator("section", { has: page.getByRole("heading", { name: /Batas belanja hari ini/i }) });
    const amountBeforePay = await dailyCard.locator("p.text-\\[28px\\]").textContent();

    await page.getByRole("button", { name: /Sudah bayar/i }).first().click();
    // UndoToast MUST stay visible even after dashboard reloads and removes the last upcoming bill
    await expect(page.getByText(/Wi-Fi Biznet E2E ditandai lunas/i)).toBeVisible();
    const undoBtn = page.getByRole("button", { name: /Batalkan/i });
    await expect(undoBtn).toBeVisible();

    // Daily guidance amount must remain identical after paying a reserved bill
    await expect(dailyCard.locator("p.text-\\[28px\\]")).toHaveText(amountBeforePay ?? "");

    // Undo restores the upcoming bill
    await undoBtn.click();
    await expect(page.getByText("Wi-Fi Biznet E2E")).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("Catat 1-ketuk in AddTransactionSheet records in 1 tap, updates daily guidance, and supports Undo", async ({
    page,
  }) => {
    const errors = trackConsoleErrors(page);
    await signUpOwner(page);
    const wallet = await createWallet(page, {
      name: "Dompet Harian E2E",
      scope: "SHARING",
      openingBalanceMinor: 5_000_000,
    });
    await page.request.put("/api/budget", {
      data: { amountMinor: 3_000_000, scope: "shared" },
    });

    // Open /transactions with add sheet and create a favorite via Atur
    await page.goto("/transactions?add=1");
    await expect(page.getByRole("heading", { name: /Catat 1-ketuk/i })).toBeVisible();
    await page.getByRole("button", { name: /Atur/i }).click();
    const manageDialog = page.getByRole("dialog", { name: /Atur Catat 1-ketuk/i });
    await expect(manageDialog).toBeVisible();
    await manageDialog.getByRole("button", { name: /Tambah tombol favorit/i }).click();
    await manageDialog.getByLabel(/Nama tombol/i).fill("Kopi Susu E2E");
    await manageDialog.getByLabel(/^Jumlah$/i).fill("25000");
    await manageDialog.getByRole("button", { name: "Makanan" }).click();
    await manageDialog.getByRole("button", { name: /Pilih dompet/i }).click();
    await page.getByRole("option", { name: new RegExp(wallet.name) }).click();
    await manageDialog.getByRole("button", { name: /Simpan tombol/i }).click();
    await expect(manageDialog.getByText("Kopi Susu E2E")).toBeVisible();
    await manageDialog.getByRole("button", { name: /Selesai/i }).click();
    await expect(manageDialog).toBeHidden();

    // Tap the 1-ketuk favorite button -> creates transaction and shows UndoToast
    const addDialog = page.getByRole("dialog", { name: "Tambah transaksi" });
    await addDialog.getByRole("button", { name: /^Kopi Susu E2E/i }).click();
    await expect(page.getByText(/Kopi Susu E2E tercatat/i)).toBeVisible();
    await expect(page.getByText("Kopi Susu E2E").first()).toBeVisible();

    const afterRecordRes = await page.request.get("/api/budget?scope=shared");
    expect(afterRecordRes.status()).toBe(200);
    const afterRecordBudget = (await afterRecordRes.json()) as {
      dailyGuidance: { spentTodayMinor: number };
    };
    expect(afterRecordBudget.dailyGuidance.spentTodayMinor).toBe(25_000);

    // Undo reverts the transaction and restores daily guidance
    await page.getByRole("button", { name: /Batalkan/i }).click();
    await expect(page.getByText(/Kopi Susu E2E tercatat/i)).toHaveCount(0);
    await expect
      .poll(async () => {
        const res = await page.request.get("/api/budget?scope=shared");
        const body = (await res.json()) as { dailyGuidance: { spentTodayMinor: number } };
        return body.dailyGuidance.spentTodayMinor;
      })
      .toBe(0);

    expect(errors).toEqual([]);
  });
});
