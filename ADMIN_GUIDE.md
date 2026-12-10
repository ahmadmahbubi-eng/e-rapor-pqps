# Panduan Operasional Admin Pondok — E-RAPOR PQPS v1.3.0

Panduan praktis bagi Admin / Operator **Pondok Qur'an Para Sahabat** dalam mengelola akun guru, data santri massal, impor Excel 3 mode, instalasi aplikasi (PWA), dan cetak rapor F4.

---

## 1. Login Administrator

1. Buka `https://erapor.pqparasahabat.my.id` di browser HP atau laptop.
2. Pilih tab **Masuk sebagai Admin**, masukkan email dan kata sandi Administrator, lalu klik **Masuk sebagai Admin**.
3. Ubah nama, email login, atau kata sandi kapan saja melalui **Pengaturan → Pengaturan Akun**.
4. Tambah Admin baru untuk regenerasi pengurus melalui **Pengaturan → Pengaturan Lanjutan → Kelola Admin** (Admin aktif terakhir selalu dilindungi agar tidak dapat dihapus).

---

## 2. Login Guru Langsung Tanpa Kode Aktivasi (Baru di v1.3.0)

Guru tidak lagi memerlukan email maupun kode aktivasi WhatsApp:
1. Pastikan **Masa Pembuatan PIN Guru** dalam keadaan **SEDANG DIBUKA** di menu **Data Guru** (kotak hijau di bagian atas).
2. Guru membuka aplikasi → pilih tab **Masuk sebagai Guru** → pilih namanya dari daftar.
3. Jika guru belum memiliki PIN, aplikasi langsung menampilkan form **Buat PIN 6 Angka Pribadi** (6 digit angka) + konfirmasi PIN.
4. Centang **Ingat Perangkat Saya** (aktif otomatis) agar guru tidak perlu memasukkan PIN berulang kali di HP/laptop pribadinya.
5. Setelah seluruh ustadz/ustadzah selesai membuat PIN, Admin disarankan menekan tombol **Tutup Masa Pembuatan PIN** di menu **Data Guru** demi keamanan tambahan.
6. Bila ada 1 guru baru menyusul saat masa pembuatan PIN sedang ditutup, Admin cukup klik tombol **Buka Izin PIN** khusus pada baris guru tersebut.
7. Bila guru **Lupa PIN**, Admin klik tombol **Reset PIN** pada baris guru → PIN lama dihapus, semua sesi perangkat lama dikeluarkan seketika, dan guru bisa langsung membuat PIN 6 digit baru tanpa kode WhatsApp.

---

## 3. Impor Excel 3 Mode & Uploader Modern

Tersedia pada menu **Data Santri** dan **Data Guru**:
1. Klik **Impor Excel** → unduh template resmi (`.xlsx`) bila belum punya.
2. Unggah file dengan menekan tombol hijau besar **`PILIH FILE EXCEL`** (HP/laptop) atau seret file langsung ke kotak unggah (laptop).
3. Pilih salah satu dari **3 Mode Impor**:
   - **Tambahkan Data Baru**: hanya menambah baris baru; NIS/kode lama dilewati.
   - **Perbarui Data Lama**: memperbarui data yang cocok berdasarkan NIS/kode sekaligus menambah data baru. PIN guru lama dan nilai santri tidak berubah.
   - **Ganti Daftar Aktif**: memperbarui daftar sesuai file Excel baru; santri/guru aktif yang tidak tercantum di Excel otomatis **diarsipkan** dengan aman. Sistem otomatis membuat **Snapshot Cadangan Database** terlebih dahulu, serta menjaga nilai, rapor final, PIN guru, dan akun Administrator tetap utuh.
4. Periksa kotak **Pratinjau Dampak Sebelum Impor** (jumlah ditambah, diperbarui, dilewati, diarsipkan), lalu klik **Proses Impor**.

---

## 4. Pengelolaan Data Massal (Arsip & Hapus Aman)

Pada menu **Data Santri** dan **Data Guru**:
- Gunakan kotak centang (*checkbox*) per baris atau centang di judul tabel untuk memilih seluruh halaman aktif.
- Jika data lebih dari 1 halaman, klik tautan **Pilih seluruh ... sesuai filter** pada bilah hijau di atas tabel bila ingin memilih seluruh hasil filter.
- Pilih **Arsipkan Terpilih** (paling disarankan — menyembunyikan dari daftar aktif tanpa menghapus apa pun) atau **Hapus Terpilih**.
- Gunakan tombol **Hapus Semua...** untuk menghapus berdasarkan filter aktif, kelas tertentu, seluruh santri laki-laki, seluruh santri perempuan, atau seluruh data.
- **Lapisan Keamanan Hapus Massal**:
  1. Pratinjau jumlah data terdampak tampil terlebih dahulu.
  2. Admin wajib mengetik persis `HAPUS DATA` dan memasukkan **Kata Sandi Admin**.
  3. Sistem otomatis membuat **Snapshot Cadangan JSON** sebelum menghapus (jika cadangan gagal, penghapusan dibatalkan).
  4. Santri yang memiliki nilai/rapor dan guru yang memiliki penugasan/riwayat nilai **otomatis diarsipkan**, tidak dihapus permanen.
  5. Akun **Administrator Pondok** tidak akan pernah tersentuh oleh penghapusan guru.
- Snapshot cadangan otomatis dapat diunduh atau dipulihkan kapan saja melalui **Pengaturan → Pengaturan Lanjutan → Backup, Sesi & PWA**.

---

## 5. Instalasi Aplikasi di HP & Laptop (PWA)

Tombol **Instal Aplikasi** tersedia langsung di halaman **Login**, **Beranda Guru**, **Beranda Admin**, dan **Menu Samping** (otomatis hilang bila sudah terinstal):
- **Android (Chrome)**: klik **Instal Aplikasi** → konfirmasi **Instal**.
- **iPhone / iPad (Safari)**: klik tombol **Bagikan (Share)** → **Tambahkan ke Layar Utama (Add to Home Screen)**.
- **Laptop Windows / MacBook (Chrome / Edge)**: klik **Instal Aplikasi** atau ikon instal di bilah alamat browser.
- Ketika ada pembaruan aplikasi, muncul spanduk hijau **Pembaruan E-RAPOR PQPS tersedia** — klik **Perbarui Sekarang** untuk memuat versi terbaru.
