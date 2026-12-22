import { describe, expect, it } from "vitest";
import {
  detectCashWithdrawal,
  evaluateSlipCandidate,
  isKnownInstitutionDomain,
  normalizeInstitutionKey,
} from "./email-filter";

describe("evaluateSlipCandidate", () => {
  it.each([
    ["BCA", "Bukti Transfer BCA", "bca@bca.co.id", "bca"],
    ["Mandiri", "Notifikasi Transaksi Livin'", "no-reply@bankmandiri.co.id", "mandiri"],
    ["BRI", "Transaksi Berhasil BRImo", "noreply@bri.co.id", "bri"],
    ["GoPay", "Pembayaran Berhasil", "noreply@gojek.com", "gopay"],
    ["OVO", "Bukti Transfer OVO", "noreply@ovo.id", "ovo"],
    ["QRIS", "Pembayaran QRIS berhasil", "receipt@merchant.example", "qris"],
  ])("accepts %s slips", (_label, subject, sender, expectedKey) => {
    const result = evaluateSlipCandidate({ sender, subject, snippet: "Pembayaran berhasil" });
    expect(result.isCandidate).toBe(true);
    expect(result.guessedInstitutionKey).toBe(expectedKey);
  });

  it.each([
    ["OTP", "Kode OTP kamu 123456", "426"],
    ["verification code", "Your verification code is 998877", "552"],
    ["reset password", "Reset password akun kamu", "111"],
    ["login alert", "Peringatan login perangkat baru", "222"],
    ["newsletter", "Newsletter bulanan, unsubscribe di sini", "333"],
    ["promo", "Promo spesial diskon hingga 50%", "444"],
  ])("rejects %s emails", (_label, subject, snippet) => {
    const result = evaluateSlipCandidate({
      sender: "BCA <promo@bca.co.id>",
      subject,
      snippet,
    });
    expect(result.isCandidate).toBe(false);
    expect(result.reason).toMatch(/^BLACKLIST_/);
  });

  it("rejects OTP/verification codes hidden in the email body even when subject looks like a transaction", () => {
    const result = evaluateSlipCandidate({
      sender: "BCA <notifikasi@bca.co.id>",
      subject: "Notifikasi Transaksi BCA",
      snippet: "Transaksi berhasil Rp50.000",
      bodyText:
        "Transaksi berhasil Rp50.000. Demi keamanan, jangan bagikan kode OTP berikut: 482913. Kode berlaku 5 menit.",
    });
    expect(result.isCandidate).toBe(false);
    expect(result.reason).toBe("BLACKLIST_OTP");
  });

  it.each([
    ["TAC", "Kode TAC Anda: 123456"],
    ["mPIN", "Masukkan mPIN Anda untuk melanjutkan"],
    ["PIN Anda", "PIN Anda adalah 654321, jangan dibagikan"],
  ])("rejects %s verification secrets", (_label, bodyText) => {
    const result = evaluateSlipCandidate({
      sender: "Bank Mandiri <no-reply@bankmandiri.co.id>",
      subject: "Notifikasi Transaksi",
      snippet: "Transaksi berhasil",
      bodyText,
    });
    expect(result.isCandidate).toBe(false);
    expect(result.reason).toBe("BLACKLIST_OTP");
  });

  it("recognizes trusted institution domains for auto-save gating", () => {
    expect(isKnownInstitutionDomain("bca.co.id")).toBe(true);
    expect(isKnownInstitutionDomain("email.bankjago.com")).toBe(true);
    expect(isKnownInstitutionDomain("bca.co.id.evil.example")).toBe(false);
    expect(isKnownInstitutionDomain("lookalike-bca.example")).toBe(false);
    expect(isKnownInstitutionDomain(null)).toBe(false);
  });

  it("accepts cash withdrawal emails from banks outside the known catalog", () => {
    const result = evaluateSlipCandidate({
      sender: "notifikasi@bank-lain.example",
      subject: "Tarik Tunai Berhasil",
      snippet: "Penarikan tunai Rp500.000 berhasil",
    });
    expect(result.isCandidate).toBe(true);
    expect(result.reason).toBe("TRANSACTION_KEYWORD");
    expect(result.guessedInstitutionKey).toBeNull();
  });

  it("rejects unrelated email without bank or transaction keywords", () => {
    const result = evaluateSlipCandidate({
      sender: "teman@example.com",
      subject: "Ngobrol yuk",
      snippet: "Nanti sore jadi ketemu?",
    });
    expect(result.isCandidate).toBe(false);
    expect(result.reason).toBe("NO_MATCH");
  });

  it("normalizes common institution aliases and names", () => {
    expect(normalizeInstitutionKey("Bank Jago")).toBe("jago");
    expect(normalizeInstitutionKey("BCA Pribadi")).toBe("bca");
    expect(normalizeInstitutionKey("GoPay")).toBe("gopay");
    expect(normalizeInstitutionKey("Bank Syariah Indonesia")).toBe("bsi");
  });
});

describe("detectCashWithdrawal", () => {
  it.each([
    "BCA - Tarik Tunai Berhasil",
    "Tarikan ATM sebesar Rp500.000",
    "Penarikan tunai berhasil",
    "Cash Withdrawal IDR 500,000",
    "ATM Withdrawal successful",
  ])("detects %s", (text) => {
    expect(detectCashWithdrawal(text)).toBe(true);
  });

  it.each([
    "Bukti Transfer BCA Rp50.000",
    "Pembayaran berhasil di Kopi Kenangan",
    "Pembayaran QRIS berhasil",
    "Transaksi debit kartu",
  ])("does not flag %s", (text) => {
    expect(detectCashWithdrawal(text)).toBe(false);
  });
});
