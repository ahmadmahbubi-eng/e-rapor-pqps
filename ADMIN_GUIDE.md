# Panduan Operasional Admin Pondok — E-RAPOR PQPS v1.2.0

Panduan langkah demi langkah bagi Admin / Operator **Pondok Qur'an Para Sahabat** dalam menjalankan E-RAPOR PQPS dari awal hingga cetak rapor.

---

## 1. Login Admin

1. Buka alamat aplikasi E-RAPOR PQPS di browser HP atau laptop.
2. Pada halaman awal, klik tombol **Masuk sebagai Admin**.
3. Masukkan **Email Resmi** (atau username) dan **Kata Sandi** Administrator Pondok, lalu klik **Masuk sebagai Admin**.
4. Demi keamanan, Anda dapat mengganti email login atau kata sandi kapan saja melalui menu **Pengaturan → Pengaturan Akun**.
5. Setelah akun Administrator awal aktif, hapus variabel lingkungan `INITIAL_ADMIN_PASSWORD` dari pengaturan server/Vercel jika sudah tidak dibutuhkan.

---

## 2. Langkah Awal (Saat Database Masih Baru)

Di menu **Beranda**, tersedia panduan **Mulai Cepat 7 Langkah**. Urutan yang disarankan:

1. **Siapkan Tahun Ajaran & Semester Aktif**  
   Buka menu **Kelas & Mapel** → tab **Tahun Ajaran & Semester** → buat Tahun Ajaran (misal `2025/2026`), lalu aktifkan Semester 1 (Ganjil) atau Semester 2 (Genap) dan atur tanggal rapor.
2. **Unduh Template & Impor Data Santri**  
   Buka menu **Data Santri** → klik **Unduh Template Excel** (`TEMPLATE_DATA_SANTRI_PQPS.xlsx`).
   - Isi kolom wajib: **NIS**, **Nama Lengkap**, **Jenis Kelamin** (`L` untuk Laki-laki, `P` untuk Perempuan), dan **Kelas**.
   - Kolom **NIS** otomatis berformat Teks agar angka nol di depan (misal `00125`) atau NIS panjang tidak berubah.
   - Klik **Impor Excel** → pilih file → periksa pratinjau & pilih mode duplikat (`Lewati` atau `Perbarui`).
   - **Kelas otomatis terbentuk** terpisah antara **SANTRI LAKI-LAKI** dan **SANTRI PEREMPUAN**, dan seluruh mata pelajaran aktif otomatis terpasang ke kelas tersebut.
3. **Unduh Template & Impor Data Guru**  
   Buka menu **Data Guru** → klik **Unduh Template Guru** (`TEMPLATE_DATA_GURU_PQPS.xlsx`) → isi nama, jenis kelamin, dan WhatsApp (opsional) → klik **Impor Excel Guru**.
   - **Guru tidak perlu email maupun password** saat diimpor.
   - Impor ulang data guru **tidak akan mereset PIN** guru yang sudah aktif.
4. **Atur Penugasan Mengajar & Wali Kelas**  
   Di menu **Data Guru** (atau menu **Kelas & Mapel**):
   - Anda dapat mengunduh `TEMPLATE_PENUGASAN_GURU_PQPS.xlsx` dan mengimpornya, atau mengatur langsung Wali Kelas dan Guru Mapel pada masing-masing kelas.
   - Guru yang ditetapkan sebagai Wali Kelas akan otomatis mendapat akses ranking, catatan wali kelas, kenaikan kelas, finalisasi, dan cetak rapor di kelas perwaliannya.
5. **Buat & Bagikan Kode Aktivasi Guru**  
   Buka menu **Data Guru**:
   - Klik **Buat Kode Aktivasi Massal** (untuk semua guru yang belum aktif) atau klik **Kode Aktivasi** pada masing-masing guru.
   - Klik tombol **Salin Pesan WA** dan kirim ke ustadz/ustadzah terkait agar mereka dapat langsung membuat PIN pribadi sendiri.

---

## 3. Mengelola Akun & PIN Guru

Di menu **Data Guru**, setiap ustadz/ustadzah memiliki status akun:
- **Belum Aktivasi**: belum membuat PIN. Berikan Kode Aktivasi sekali pakai.
- **Aktif**: sudah membuat PIN pribadi dan dapat langsung login.
- **Perlu Ganti PIN**: sedang menggunakan PIN Sementara dari Admin.
- **Nonaktif**: akun dibekukan dan langsung diblokir dari sistem.

Tindakan cepat Admin untuk Guru:
- **Lupa PIN → Buat PIN Sementara**: buat PIN sementara yang langsung memaksa guru membuat PIN pribadi baru saat masuk.
- **Reset PIN**: menghapus PIN lama dan menghasilkan kode aktivasi baru.
- **Cabut Sesi Perangkat**: mengeluarkan akun guru seketika dari HP/laptop yang hilang atau berganti perangkat.

---

## 4. Pemantauan Nilai, Finalisasi & Unduh Rapor

1. Pantau progres pengisian nilai pada **Beranda** atau menu **Input Nilai** (gunakan tab **SANTRI LAKI-LAKI** dan **SANTRI PEREMPUAN**).
2. Di menu **Rapor Santri**:
   - **Rekap Nilai**: cek kelengkapan mapel, rata-rata, dan status rapor.
   - **Ranking**: hitung ranking otomatis, lakukan koreksi manual bila diperlukan, atau kembalikan ke otomatis.
   - **Catatan Wali Kelas**: isi nasehat & motivasi (ideal < 380 karakter agar rapi 1 halaman F4).
   - **Kenaikan Kelas** *(khusus Semester 2)*: tetapkan Naik Kelas / Tidak Naik / Lulus, sahkan, lalu jalankan promosi ke tahun ajaran baru jika sudah siap.
   - **Finalisasi**: kunci rapor agar data terkunci aman sebagai arsip resmi (Admin dapat membuka kunci dengan alasan wajib yang tercatat di Audit Log).
   - **Unduh & Cetak Rapor**:
     - Unduh satuan atau massal (per kelas, santri terpilih, semua Laki-laki, atau semua Perempuan).
     - Pilih format: **PDF (.pdf)**, **Word Gabungan (.docx)**, **Word Per Santri (.zip)**, **Excel Multi-Sheet (.xlsx)**, **Excel Per Santri (.zip)**, atau **Cetak Rapor** langsung (kertas F4 210 × 330 mm, Portrait, Skala 100%, matikan Headers & Footers).

---

## 5. Pengaturan & Pengaturan Lanjutan

Menu **Pengaturan** dibagi menjadi dua bagian:
- **Pengaturan Utama**: Identitas & Tema (Logo, TTD Pimpinan, Stempel), Aturan Akademik (Predikat & Template Capaian), Format Rapor (Pratinjau langsung & versioning), dan **Pengaturan Akun** (ubah nama, email login, serta kata sandi Administrator).
- **Pengaturan Lanjutan**:
  - **Backup, Sesi & PWA**: atur durasi "Ingat Saya di Perangkat Ini" (default 30 hari), unduh/pulihkan Backup JSON SHA-256, dan panduan instalasi PWA.
  - **Kelola Admin**: tambah akun Administrator baru untuk regenerasi pengurus atau nonaktifkan Administrator lama (Administrator aktif terakhir dilindungi agar tidak dapat dihapus atau dinonaktifkan).
  - **Audit Log**: riwayat lengkap perubahan nilai, ranking, PIN, finalisasi, dan pengaturan.
  - **Kesehatan Sistem**: pantau koneksi database, versi aplikasi (`v1.2.0`), dan unduh diagnostik tersanitasi.
