# Panduan Pemecahan Masalah (Troubleshooting) — E-RAPOR PQPS v1.2.0

Solusi cepat untuk kendala umum saat operasional harian di Pondok Qur'an Para Sahabat.

---

## 1. Kendala Login & PIN Guru

- **Nama guru tidak muncul di daftar login**:
  - Pastikan guru sudah diimpor/ditambahkan di menu **Data Guru** dan statusnya **Aktif** (bukan Nonaktif).
- **Guru lupa PIN pribadi**:
  - Admin buka menu **Data Guru** → klik **PIN Sementara** (guru masuk lalu otomatis diminta membuat PIN baru) atau klik **Reset PIN** lalu kirimkan Kode Aktivasi baru via WhatsApp.
- **Muncul pesan “Terlalu banyak percobaan PIN salah”**:
  - Proteksi brute-force otomatis mengunci sementara selama beberapa menit. Tunggu sebentar atau minta Admin membantu mereset PIN.
- **HP guru hilang / ingin keluar dari semua perangkat**:
  - Admin buka **Data Guru** → klik **Cabut Sesi** pada guru terkait. Sesi HP lama langsung terputus (`401`).
- **Sesi “Ingat Saya” tidak bertahan**:
  - Pastikan browser tidak dalam mode *Incognito/Private* dan tidak diatur menghapus cookie otomatis saat ditutup. Cek durasi sesi di **Pengaturan → Pengaturan Lanjutan → Backup, Sesi & PWA**.

---

## 2. Kendala Impor Excel Santri & Guru

- **NIS berubah jadi `5,12E+17` atau angka nol di depan hilang di Excel**:
  - Selalu gunakan template resmi dari tombol **Unduh Template Excel** (kolom NIS sudah berformat Teks `@`).
  - Jika mengetik manual di Excel, awali NIS dengan tanda kutip tunggal (misal `'00125`) atau ubah format kolom ke **Text** sebelum mengetik. Aplikasi juga akan memberi peringatan otomatis bila mendeteksi NIS terpotong notasi ilmiah.
- **File Excel lama memiliki kolom NISM sekaligus NISN**:
  - Pada jendela pratinjau impor, aplikasi otomatis menampilkan pilihan untuk memakai kolom **NISM** atau **NISN** sebagai **NIS**.
- **Santri Laki-laki dan Perempuan tercampur di satu kelas**:
  - Pastikan kolom **Jenis Kelamin** di Excel diisi `L` (Laki-laki) atau `P` (Perempuan). Sistem otomatis memisahkan kelas berdasarkan nama kelas + jenis kelamin.

---

## 3. Kendala Cetak F4, PDF, Word & Excel

- **Hasil cetak langsung dari browser terpotong jadi 2 halaman atau muncul URL di atas/bawah**:
  - Pada dialog Print browser, pilih:
    - Paper Size: **F4 / Folio (210 × 330 mm)** (atau *Legal/Folio* sesuai driver printer)
    - Orientation: **Portrait**
    - Scale: **100% (Actual Size)**
    - **Matikan** opsi *Headers and footers*
  - Alternatif paling akurat: klik **Download PDF (.pdf)** lalu cetak file PDF tersebut dengan opsi *Actual Size*.
- **Catatan Wali Kelas terlalu panjang sehingga melebihi 1 halaman F4**:
  - Jaga panjang Catatan Wali Kelas di bawah **380 karakter** sesuai indikator penghitung karakter di tab Catatan Wali Kelas.
- **Rapor sudah dikunci tapi ada nilai yang perlu diperbaiki**:
  - Hanya **Admin Pondok** yang dapat membuka kunci di tab **Finalisasi → Buka Kunci** dengan mengisi alasan resmi (tercatat di Audit Log). Setelah nilai diperbaiki, finalisasi ulang rapor tersebut.

---

## 4. Kendala Koneksi / Server

- Periksa **Pengaturan → Pengaturan Lanjutan → Kesehatan Sistem** dan klik **Periksa Sistem**.
- Jika database terputus di Vercel, pastikan `DATABASE_URL` menggunakan **Supabase Transaction Pooler (port 6543)** dengan `?sslmode=require` dan project Supabase tidak dalam kondisi *paused* (proyek free-tier Supabase yang tidak diakses >7 hari perlu di-*Resume* dari Supabase Dashboard).
- Unduh **Laporan Diagnostik (Tersanitasi)** untuk dibagikan kepada tim IT tanpa membocorkan kata sandi atau data santri.
