# Riwayat Perubahan (CHANGELOG) — E-RAPOR PQPS

## v1.3.2 — Perbaikan Draf Manual Terhapus Otomatis, Keselarasan Mapel Tahsin & Keterangan Nilai Rapor

### Perbaikan Capaian Kompetensi & Pesan Manual
- Memperbaiki akar masalah teks **Capaian Kompetensi**, **Nasihat Guru Mapel**, baris **Input Nilai Massal**, serta **Nasehat & Motivasi (Catatan Wali Kelas)** yang terhapus sendiri saat sedang mengetik: sebelumnya polling/sinkronisasi realtime (`realtimeTick`) setiap 25 detik mereset state formulir ke nilai database kosong.
- Kini `GradeInputView` dan `ReportsCenterView` melacak status draf (`dirty`) dan hanya memuat ulang data saat berpindah santri/mapel/kelas/semester atau setelah tombol **Simpan** ditekan.
- Tombol **Tulis Manual** tidak lagi mengosongkan teks yang sedang diketik, dan indikator *"Draf belum disimpan"* ditampilkan dengan jelas.
- Perlindungan serupa ditambahkan pada tab **Ranking Manual** dan **Kenaikan Kelas** di `ReportsCenterView`, serta pencegahan reset otomatis form di `SettingsView`.

### Keselarasan Mata Pelajaran Kelas Tahsin (Ikhwan & Akhwat)
- Memperbaiki `POST /api/classes` dan `ClassesSubjectsView` yang sebelumnya mengabaikan pilihan mapel saat menambah kelas baru (checkbox bahkan tersembunyi).
- Menambahkan fitur **Salin Mapel dari Kelas...**, **Pilih Semua**, dan **Kosongkan** langsung di modal tambah/edit kelas agar Admin dapat menyamakan mapel Tahsin Ikhwan dengan Tahsin Akhwat (8 mapel) dalam beberapa klik.
- Memperbarui pembuatan kelas otomatis pada impor Excel santri/penugasan agar kelas bernama **Tahsin** mewarisi pemetaan mapel kelas Tahsin Akhwat yang sudah ada (bukan otomatis memasukkan seluruh 16 mapel).
- Menyediakan migrasi SQL idempoten `supabase/migrations/004_v1_3_2_tahsin_and_predikat.sql` untuk menyelaraskan database produksi Neon tanpa menghapus nilai historis.

### Penyesuaian Keterangan Nilai & Bug Batas Predikat
- Menyelaraskan **Keterangan Nilai** sesuai format resmi rapor pondok:
  - `50 – 60 = Tidak Lulus` | `76 – 85 = Baik`
  - `61 – 75 = Cukup` | `86 – 99 = Sangat Baik`
- Menyeragamkan tata letak 2 kolom × 2 baris pada **Pratinjau Web F4**, **PDF F4**, **Word (.docx)**, **Excel (.xlsx)**, serta **Pratinjau Pengaturan Rapor**.
- Memperbaiki bug batas pada `getGradeCategory()`: sebelumnya nilai di bawah `minScore` kategori terendah (mis. `0–49` saat batas bawah `50`) salah masuk ke predikat tertinggi (`Sangat Baik`). Kini nilai `< 50` selalu dipetakan ke **Tidak Lulus**, dan nilai `100` tetap dipetakan ke **Sangat Baik**.

---

## v1.3.1 — Perbaikan Bug Produksi Vercel + Neon PostgreSQL, Batch Impor Cepat & Pengamanan Probe

### Perbaikan Bug Kritis Transaksi & Timeout Serverless
- Menghapus seluruh pemanggilan query paralel (`Promise.all`) pada satu transaction client (`tx`) di `POST /api/students/import/execute`, `POST /api/students/bulk-delete`, dan `POST /api/teachers/bulk-delete` sehingga peringatan `DeprecationWarning: Calling client.query() when the client is already executing a query` hilang 100%.
- Mengganti pola loop N+1 per baris dengan operasi **batch insert, batch upsert, dan batch update (`UPDATE ... FROM VALUES`)** pada impor santri, impor guru, impor penugasan guru, simpan nilai massal (`/api/grades/batch`), serta pemulihan cadangan (`restore`).
- Mengurangi jumlah round-trip database untuk impor 70 santri dari ~150–320 query menjadi hanya ~5–7 query (selesai < 1 detik pada database aktif; impor 500 santri selesai ~1,7 detik).
- Mengoptimalkan pembacaan snapshot cadangan (`backupService.ts`) dalam gelombang kecil agar pool koneksi Vercel Serverless + Neon tidak pernah kehabisan slot, serta menambahkan `statement_timeout` (25 detik) dan batch session revocation (`revokeAllProfileSessionsBulk`).

### Keamanan TLS Neon, Proteksi Probe `.env`, & Kejelasan Error Frontend
- Memperbaiki konfigurasi SSL PostgreSQL di `src/db/index.ts`: mengaktifkan verifikasi sertifikat TLS penuh (`rejectUnauthorized: true`) untuk Neon/Supabase dan menghapus parameter `sslmode=require` lama dari URL sebelum masuk ke `pg` agar tidak memicu peringatan SSL.
- Menambahkan middleware pemblokir cepat di `src/server/app.ts` serta aturan rewrite `vercel.json` dan `dotfiles: 'deny'` di `server.ts` agar probe `.env`, `.env.bak`, `.env.local`, `/api/.env`, `/api/src/.env`, dan `.git` selalu dibalas `404` tanpa menyentuh database atau membocorkan rahasia.
- Memperbaiki tampilan `StudentsView`, `TeachersView`, `ReportsCenterView`, dan `GradeInputView` agar kegagalan memuat data menampilkan pesan error jelas + tombol **Coba Muat Ulang**, bukan menyaru sebagai daftar kosong.
- Tidak memerlukan migrasi SQL tambahan dari v1.3.0.

---

## v1.3.0 — Pengelolaan Massal Aman, Login PIN Guru Langsung & PWA Sempurna

### Login Guru Langsung Tanpa Kode Aktivasi
- Menyederhanakan login guru pertama kali: cukup **pilih nama → buat PIN 6 angka sendiri → langsung masuk ke dashboard** tanpa perlu kode aktivasi WhatsApp.
- Perlindungan transaksi atomik (`SELECT ... FOR UPDATE` + `WHERE password_hash IS NULL`) mencegah pembuatan PIN ganda secara bersamaan dan melindungi guru yang sudah memiliki PIN.
- Menyediakan tombol satu klik bagi Admin: **Buka / Tutup Masa Pembuatan PIN Guru** secara global maupun izin khusus per guru (`allow_pin_setup`), filter status (`Aktif`, `Belum Membuat PIN`, `Nonaktif`), tanggal aktivasi & login terakhir, serta **Reset PIN** langsung yang otomatis mencabut seluruh sesi perangkat lama.
- Dukungan penuh autofill pengelola kata sandi bawaan HP/laptop, opsi **Ingat Perangkat Saya** aktif otomatis, tombol **Ganti Akun**, serta penyimpanan sesi `HttpOnly` yang dapat dicabut kapan saja (tanpa pernah menyimpan PIN plaintext).

### Pengelolaan Massal Aman & Snapshot Cadangan Otomatis
- Menambahkan checkbox per baris, pilih semua halaman aktif vs **pilih seluruh hasil filter**, **Arsipkan Terpilih**, **Hapus Terpilih**, serta **Hapus Semua** (per kelas, per jenis kelamin L/P, hasil filter, atau seluruh data) pada **Data Santri** dan **Data Guru**.
- Setiap penghapusan massal wajib melalui pratinjau dampak, konfirmasi frasa `HAPUS DATA`, verifikasi kata sandi Admin, pembuatan **Snapshot Cadangan Otomatis JSON SHA-256** (`system_backups`) sebelum eksekusi (batal otomatis bila cadangan gagal), transaksi PostgreSQL penuh, dan pencatatan Audit Log.
- Data santri yang memiliki nilai/rapor (termasuk rapor final) dan guru yang memiliki penugasan/riwayat nilai **otomatis diarsipkan** agar tidak merusak arsip akademik; akun Administrator tidak pernah terpengaruh penghapusan guru.
- Menambahkan daftar **Snapshot Cadangan Otomatis** di **Pengaturan → Backup & Restore** dengan tombol **Unduh JSON** dan **Pulihkan**.

### Impor Excel 3 Mode & Uploader Modern
- Mengganti input file bawaan dengan komponen `ExcelDropzone` bertombol hijau besar **`PILIH FILE EXCEL`**, drag-and-drop laptop, pemilihan file ramah HP, serta pratinjau file terpilih.
- Mendukung 3 mode impor Excel untuk Santri dan Guru: **Tambahkan Data Baru**, **Perbarui Data Lama**, dan **Ganti Daftar Aktif** (dengan pratinjau jumlah tambah/perbarui/arsip dan cadangan otomatis sebelum mengganti).

### Penyempurnaan PWA, Performa & Migrasi Neon Aman
- Memperbarui Service Worker (`erapor-pqps-v1.3.0`) dengan pembaruan otomatis (`SKIP_WAITING` + notifikasi muat ulang), pengecualian ketat `/api/*`, indikator offline yang jelas, serta tombol **Instal Aplikasi** di halaman Login, Beranda Guru, Beranda Admin, dan Sidebar (otomatis tersembunyi saat sudah terinstal).
- Menambahkan pagination (25/50/100 per halaman) pada Data Santri dan Data Guru serta indeks database baru untuk akses cepat di HP spesifikasi rendah.
- Menyediakan migrasi SQL aditif aman 100% kompatibel **Neon PostgreSQL**: `supabase/migrations/003_v1_3_0_neon_upgrade.sql` tanpa menghapus atau mereset data produksi yang sudah berjalan.

---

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
