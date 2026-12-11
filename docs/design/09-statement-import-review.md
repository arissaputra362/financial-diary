# Desain: Preview Impor Mutasi (Kejar Catatan)

**Designer:** UI/UX · **Tanggal:** 2026-12-11 · **Status:** Design sign-off untuk amendment impor mutasi

## Tujuan

Membuat arah uang dan keputusan review terbaca sebelum transaksi masuk ke buku kas. Preview tetap memakai komponen dan token hijau FinDiary yang aktif.

## Struktur preview

1. **Identitas batch:** judul “Tinjau draft”, format sumber, jumlah baris, dan dompet yang dipilih.
2. **Pemeriksaan mutasi:** status checksum dan total debit/kredit tetap di atas daftar sebagai konteks untuk mencocokkan file.
3. **Pencarian dan filter status:** filter tetap terlihat sebelum daftar, dengan jumlah baris per status.
4. **Baris transaksi:** nama/keterangan, arah uang, kategori atau dompet tujuan, status teks, nominal, dan kontrol ikutkan/lewati. Detail edit tetap dibuka di dalam baris.
5. **Konfirmasi impor:** tetap merangkum baris yang dipilih sebelum aksi simpan; tidak ada auto-save.

## Perilaku arah transfer

- Debit transfer yang dikenali memakai label `Transfer keluar`; baris menunggu review dan pemilihan dompet tujuan sebelum dapat diikutkan.
- Kredit dengan tanda transfer memakai label `Kemungkinan transfer masuk · perlu dicek`, indikator `Perlu dicek`, dan alasan yang menjelaskan pilihan aman: lewati jika dana berasal dari dompet sendiri, atau konfirmasikan sebagai uang masuk jika berasal dari pihak lain.
- Baris bertipe transfer tanpa informasi debit/kredit memakai label `Arah transfer belum jelas · perlu dicek`, tidak diasumsikan keluar, dan tetap menunggu pilihan pengguna.
- Baris kandidat transfer masuk tidak menawarkan tipe Transfer keluar, karena pasangan transfer yang ada selalu mengurangi dompet sumber batch.
- Memilih dompet pasangan menyimpan dompet tujuan saja. Pengguna tetap menekan kontrol ikutkan secara terpisah agar perubahan jenis transaksi tidak langsung memilih baris untuk impor.
- Warna hanya memperkuat arah/status. Label dan keterangan teks tetap menjadi penjelasan utama.

## Perilaku filter setelah edit

- Mengubah kategori atau keterangan pada baris `Perlu dicek` tidak menghapus status review dan tidak mengikutkan baris secara otomatis.
- Perubahan baris menampilkan status simpan saat permintaan berlangsung dan setelah server mengonfirmasi. Hitungan filter diperbarui dari status server yang baru.
- Jika tindakan eksplisit mengubah status sehingga baris tidak cocok dengan filter aktif, filter tetap dipertahankan. Pesan status singkat menawarkan aksi `Tampilkan di [status baru]` dan membuka baris tersebut.
- Pesan perpindahan memakai `role="status"` dan diumumkan tanpa memindahkan fokus secara paksa.

## Responsif dan aksesibilitas

- Layout mobile-first memakai satu kolom; informasi baris boleh membungkus dan nominal tetap `tabular-nums` serta tidak terpotong.
- Kontrol interaktif memakai target minimum 44px dan tetap dapat dicapai lewat keyboard.
- Status dibedakan dengan label dan keterangan, bukan warna saja. Kontrol Transfer yang dinonaktifkan untuk kandidat kredit mengacu ke teks alasannya dengan `aria-describedby`.
- Tidak ada kontrol baru tanpa aksi; filter dan tautan status baru mempertahankan perilaku yang dapat diprediksi.
