# Riwayat Perubahan (CHANGELOG) — E-RAPOR PQPS

## v1.2.0 — Production Ready (Operasional Pondok)

### Keamanan & Autentikasi
- Mengganti alur login guru menjadi **Pilih Nama + Kode Aktivasi Sekali Pakai + PIN Pribadi (min. 6 karakter)** tanpa membutuhkan email guru.
- Menambahkan tabel `user_sessions` (sesi tersimpan di server dengan hash token, durasi default 30 hari, dapat dicabut per perangkat atau semua perangkat) dan `teacher_activation_codes`.
- Menambahkan fitur Admin: buat kode aktivasi satuan/massal, salin pesan WhatsApp, Reset PIN, buat PIN Sementara (`mustChangePin=true` wajib ganti saat login), dan Cabut Sesi Perangkat.
- Menambahkan proteksi brute-force rate limit PIN/login dan pemblokiran otomatis guru nonaktif.
- Menghapus seluruh endpoint dan UI mode demo (`/api/demo/*`, tombol buat/hapus data demo, banner demo) serta membersihkan seluruh data dummy operasional.

### Identitas Santri, Pemisahan Gender & Impor Excel
- Menyeragamkan identitas santri menjadi satu kolom **`NIS`** (`students.nis TEXT`) yang menjaga angka nol di depan, kode alfanumerik, dan nomor panjang (kolom lama `nism`/`nisn` dipertahankan hanya di database untuk arsip).
- Menambahkan pemisahan tegas **SANTRI LAKI-LAKI** (`L`) dan **SANTRI PEREMPUAN** (`P`) melalui kolom `classes.gender_group` dan dua tab besar di Data Santri, Kelas, Input Nilai, Ranking, Catatan Wali Kelas, Kenaikan Kelas, dan Rapor Santri.
- Impor Excel santri otomatis membentuk kelas terpisah untuk Laki-laki dan Perempuan serta otomatis memetakan mata pelajaran aktif.
- Menambahkan 3 generator template Excel resmi berbasis `exceljs` (`TEMPLATE_DATA_SANTRI_PQPS.xlsx`, `TEMPLATE_DATA_GURU_PQPS.xlsx`, `TEMPLATE_PENUGASAN_GURU_PQPS.xlsx`) lengkap dengan sheet `PETUNJUK PENGISIAN`, dropdown validasi, format teks `@`, dan 0 baris dummy.
- Menambahkan parser Excel fleksibel (melewati sheet petunjuk otomatis, pemetaan kolom otomatis, pilihan saat file lama memiliki NISM & NISN sekaligus, serta peringatan bila NIS terpotong notasi ilmiah).

### Rapor Multi-Format & Antarmuka Ringkas
- Menambahkan generator **Word (`.docx`)** asli berbasis `docx` ukuran F4 (11906 × 18709 twips) yang dapat diedit, tersedia satuan, gabungan massal, dan paket `.zip` per santri.
- Menambahkan generator **Excel (`.xlsx`)** siap cetak F4 portrait (`fitToPage 1x1`) berbasis `exceljs`, tersedia satuan, workbook multi-sheet, dan paket `.zip` per santri.
- Mempertahankan generator **PDF F4 (`.pdf`)** dan memperbarui `@media print` agar pencetakan langsung dari browser hanya mencetak lembar rapor F4 tanpa menu aplikasi.
- Menyeragamkan nama file unduhan rapor satuan dan massal sesuai nama santri/kelas, kelompok gender, semester, dan tahun ajaran.
- Menyederhanakan navigasi menjadi 7 menu Admin (dengan sub-bagian **Pengaturan Lanjutan**) dan maksimal 3 menu Guru dengan aktivasi otomatis fitur Wali Kelas.

---

## v1.1.0 — Kemandirian & Tata Kelola Lintas Generasi
- Penguatan independensi dari Google AI Studio, panel Kesehatan Sistem, versioning format rapor, backup JSON dengan checksum SHA-256, dan dokumentasi estafet pengurus.

## v1.0.0 — Rilis Awal E-RAPOR PQPS
- Input nilai, capaian kompetensi otomatis & manual, ranking otomatis & manual, catatan wali kelas, kenaikan kelas Semester 2, finalisasi terkunci, cetak PDF F4 1 halaman, impor/ekspor Excel dasar, dan PWA.
