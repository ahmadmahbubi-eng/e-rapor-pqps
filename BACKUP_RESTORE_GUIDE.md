# Panduan Backup & Restore — E-RAPOR PQPS v1.2.0

Menjaga cadangan data secara rutin adalah kewajiban penting untuk melindungi arsip nilai dan rapor santri **Pondok Qur'an Para Sahabat** lintas tahun ajaran.

---

## 1. Jadwal Backup yang Disarankan

- **Mingguan** selama masa pengisian nilai aktif.
- **Wajib sebelum dan sesudah Finalisasi Rapor** Semester 1 dan Semester 2.
- **Wajib sebelum Promosi Kenaikan Kelas** ke tahun ajaran baru.
- Simpan file backup di minimal **2 lokasi terpisah** (misal: komputer kantor pondok + Google Drive resmi pondok / flashdisk arsip).

---

## 2. Cara Mengunduh Backup (JSON + SHA-256)

1. Login sebagai **Admin Pondok**.
2. Buka menu **Pengaturan** → klik **Pengaturan Lanjutan** → pilih **Backup, Sesi & PWA**.
3. Klik tombol **Unduh Backup JSON (SHA-256)**.
4. Sistem akan mengunduh file `Backup_ERAPOR_PQPS_YYYY-MM-DD.json` yang mencakup:
   - Tahun ajaran, semester, kelas, data santri (termasuk `nis`), riwayat kelas.
   - Data guru, mata pelajaran, mapel kelas, penugasan.
   - Seluruh nilai, capaian kompetensi, catatan wali kelas, ranking, kenaikan kelas, rapor & arsip versi snapshot.
   - Pengaturan lembaga, predikat, template capaian, dan direktori peran akun (**tanpa mengekspor hash kata sandi/PIN mentah**).
   - Checksum kriptografis **SHA-256** untuk verifikasi keutuhan file.

---

## 3. Cara Validasi & Memulihkan (Restore) Backup

> **Perhatian**: Restore akan menimpa data akademik saat ini dengan isi file backup (akun Admin aktif Anda tetap aman).

1. Buka **Pengaturan → Pengaturan Lanjutan → Backup, Sesi & PWA**.
2. Klik **Validasi & Pulihkan Backup** dan pilih file `.json` backup.
3. Periksa kotak **Pratinjau Pemulihan**:
   - Pastikan status **Checksum SHA-256: Terverifikasi Valid**.
   - Periksa jumlah santri, nilai, dan rapor pada pratinjau.
4. Masukkan **Kata Sandi Admin Anda** dan ketik persis **`PULIHKAN_DATA`**.
5. Klik **Verifikasi Sandi & Jalankan Restore**.
6. Seluruh aktivitas backup dan restore tercatat permanen pada **Riwayat Backup** dan **Audit Log**.

---

## 4. Cadangan Tambahan Tingkat Database (Supabase)

Selain backup JSON dari dalam aplikasi, pengurus juga dapat mengaktifkan **Daily Automated Backups** di Supabase Dashboard atau mengekspor dump PostgreSQL (`pg_dump`) secara berkala pada akhir tahun ajaran.
