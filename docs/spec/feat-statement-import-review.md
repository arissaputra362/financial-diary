# Spec: Review Impor Mutasi (Kejar Catatan)

**Penulis:** PM / System Analyst · **Tanggal:** 2026-12-11 · **Status:** Amendment disetujui pemilik produk melalui permintaan perbaikan 2026-12-11

## Tujuan

Membantu pengguna meninjau hasil impor mutasi rekening dengan aman, terutama arah transfer dan perubahan status baris ketika daftar sedang difilter.

## Perilaku

- Baris debit yang dikenali sebagai transfer keluar tetap berstatus `NEEDS_REVIEW` dan tidak dipilih otomatis. Pengguna harus memeriksa keterangan dan memilih dompet tujuan sebelum mengikutkannya.
- Baris kredit PDF, CSV, atau XLSX dengan kolom debit/kredit atau keterangan yang mengindikasikan transfer masuk (misalnya TRSF, transfer, BI-FAST, atau pemindahan dana) ditandai `NEEDS_REVIEW`, tidak diikutkan otomatis, serta menampilkan alasan agar tidak keliru dianggap sebagai pemasukan.
- Baris bertipe transfer tanpa penanda arah debit/kredit atau tanda nominal ditandai sebagai arah belum jelas dan tidak diikutkan otomatis.
- Kredit biasa tetap mengikuti perilaku MONEY_IN yang ada.
- Baris hanya dapat disimpan sebagai transfer keluar dari dompet batch. Transfer masuk tidak boleh diubah menjadi transfer keluar secara keliru; pengguna dapat mengonfirmasi sebagai pemasukan setelah meninjau, atau melewatinya.
- Saat pengguna mengedit baris di filter status dan perubahan memindahkan baris keluar dari filter aktif, preview menjelaskan status baru dan menyediakan aksi untuk membuka baris itu pada filter status barunya.
- Perubahan kategori yang valid pada transaksi siap tidak mengubah status `READY`.
- Kategori tersimpan ke draft sebelum UI mengonfirmasi perubahan; saat filter berpindah, nilai kategori tetap tampil dan hitungan status mengikuti status baris terbaru.
- Mengubah jenis transaksi dari uang masuk ke transfer meminta dompet pasangan, tetap belum dipilih sampai pengguna menekan ikutkan, lalu dapat dikembalikan ke uang masuk dengan kategori uang masuk yang valid.
- Tidak ada transaksi yang disimpan tanpa konfirmasi impor eksplisit.

## Acceptance Criteria

- [ ] PDF, CSV, dan XLSX mengidentifikasi kredit transfer sebagai kandidat transfer masuk yang perlu diperiksa dan tidak terpilih.
- [ ] Baris bertipe transfer tanpa bukti arah ditampilkan sebagai arah belum jelas, bukan diasumsikan transfer keluar.
- [ ] Debit transfer tetap perlu tinjauan dan memerlukan dompet pasangan sebelum dapat disimpan.
- [ ] Kredit non-transfer tetap dapat diimpor sebagai MONEY_IN setelah kategori dan detail lain lolos validasi.
- [x] Mengedit kategori pada baris READY mempertahankan status READY.
- [x] Kategori yang diubah tetap sama setelah batch dibuka ulang dan berpindah filter tidak mengubah status READY.
- [x] Mengubah uang masuk menjadi transfer mengharuskan dompet pasangan dan konfirmasi ikutkan terpisah; mengubahnya kembali ke uang masuk menghapus dompet pasangan dan memakai kategori uang masuk yang valid.
- [x] Bila perubahan status membuat baris tak lagi cocok dengan filter aktif, pengguna mendapat pesan dengan status baru dan aksi untuk melihat baris itu.
- [ ] Tampilan tinjauan berfungsi pada keyboard dan layar sempit, dengan status tidak hanya dibedakan melalui warna.
