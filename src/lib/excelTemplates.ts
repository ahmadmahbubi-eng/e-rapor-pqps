/**
 * E-RAPOR PQPS v1.2.0 — Generator Template Excel (.xlsx) Resmi dengan ExcelJS
 * Semua template siap diunduh meskipun database masih kosong 100%,
 * tanpa menyisipkan baris data dummy ke dalam sheet data utama.
 */

function triggerBrowserDownload(bytes: Uint8Array, fileName: string) {
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function createStyledWorkbook() {
  const mod = await import('exceljs');
  const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'E-RAPOR PQPS v1.2.0';
  wb.created = new Date();
  return wb;
}

function styleHeaderRow(
  row: import('exceljs').Row,
  colCount: number,
  bgArgb = 'FF0B4F35'
) {
  row.height = 28;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bgArgb } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FF093B28' } },
      bottom: { style: 'medium', color: { argb: 'FF093B28' } },
      left: { style: 'thin', color: { argb: 'FF1F6E4F' } },
      right: { style: 'thin', color: { argb: 'FF1F6E4F' } },
    };
  }
}

function addInstructionSheet(
  wb: import('exceljs').Workbook,
  title: string,
  sections: Array<{ heading: string; lines: string[] }>
) {
  const ws = wb.addWorksheet('PETUNJUK PENGISIAN', {
    views: [{ showGridLines: true }],
  });
  ws.columns = [
    { width: 6 },
    { width: 32 },
    { width: 80 },
  ];

  ws.mergeCells('A1:C1');
  const titleCell = ws.getCell('A1');
  titleCell.value = title;
  titleCell.font = { name: 'Calibri', size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B4F35' } };
  titleCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(1).height = 32;

  ws.mergeCells('A2:C2');
  const subCell = ws.getCell('A2');
  subCell.value =
    'Pondok Qur’an Para Sahabat — “Mencintai Allah dan Rasul Sekokoh Para Sahabat” | Sheet ini otomatis diabaikan saat impor.';
  subCell.font = { name: 'Calibri', size: 10, italic: true, color: { argb: 'FF1F4E3B' } };
  subCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECF4F0' } };
  subCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
  ws.getRow(2).height = 22;

  let rowIdx = 4;
  sections.forEach((sec, secIdx) => {
    ws.mergeCells(`A${rowIdx}:C${rowIdx}`);
    const hCell = ws.getCell(`A${rowIdx}`);
    hCell.value = `${secIdx + 1}. ${sec.heading}`;
    hCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FF0B4F35' } };
    hCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F7F5' } };
    hCell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    ws.getRow(rowIdx).height = 24;
    rowIdx++;

    sec.lines.forEach((line) => {
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0 && colonIdx < 34) {
        const key = line.slice(0, colonIdx).trim();
        const desc = line.slice(colonIdx + 1).trim();
        ws.getCell(`A${rowIdx}`).value = '•';
        ws.getCell(`A${rowIdx}`).alignment = { horizontal: 'center', vertical: 'top' };
        ws.getCell(`B${rowIdx}`).value = key;
        ws.getCell(`B${rowIdx}`).font = { name: 'Calibri', size: 10, bold: true };
        ws.getCell(`B${rowIdx}`).alignment = { vertical: 'top', wrapText: true };
        ws.getCell(`C${rowIdx}`).value = desc;
        ws.getCell(`C${rowIdx}`).font = { name: 'Calibri', size: 10 };
        ws.getCell(`C${rowIdx}`).alignment = { vertical: 'top', wrapText: true };
      } else {
        ws.getCell(`A${rowIdx}`).value = '•';
        ws.getCell(`A${rowIdx}`).alignment = { horizontal: 'center', vertical: 'top' };
        ws.mergeCells(`B${rowIdx}:C${rowIdx}`);
        ws.getCell(`B${rowIdx}`).value = line;
        ws.getCell(`B${rowIdx}`).font = { name: 'Calibri', size: 10 };
        ws.getCell(`B${rowIdx}`).alignment = { vertical: 'top', wrapText: true };
      }
      ws.getRow(rowIdx).height = 20;
      rowIdx++;
    });
    rowIdx++;
  });
}

/**
 * 1. TEMPLATE DATA SANTRI (TEMPLATE_DATA_SANTRI_PQPS.xlsx)
 * - Sheet 1: DATA SANTRI (0 baris dummy)
 * - Sheet 2: PETUNJUK PENGISIAN
 */
export async function buildStudentTemplateBuffer(): Promise<Uint8Array> {
  const wb = await createStyledWorkbook();
  const ws = wb.addWorksheet('DATA SANTRI', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  ws.columns = [
    { header: 'No', key: 'no', width: 7 },
    { header: 'Nama Santri', key: 'nama', width: 32 },
    { header: 'NIS', key: 'nis', width: 24, style: { numFmt: '@' } },
    { header: 'Jenis Kelamin', key: 'gender', width: 17 },
    { header: 'Kelas', key: 'kelas', width: 20 },
    { header: 'Tempat Lahir', key: 'tempatLahir', width: 20 },
    { header: 'Tanggal Lahir', key: 'tanggalLahir', width: 16, style: { numFmt: '@' } },
    { header: 'Nama Orang Tua', key: 'orangTua', width: 26 },
    { header: 'Nomor WhatsApp Orang Tua', key: 'wa', width: 24, style: { numFmt: '@' } },
    { header: 'Alamat', key: 'alamat', width: 38 },
  ];

  styleHeaderRow(ws.getRow(1), 10);
  ws.autoFilter = 'A1:J1';

  // Apply text format (@) and dropdown validation for rows 2..501 without adding dummy rows
  const maxRows = 501;
  for (let r = 2; r <= maxRows; r++) {
    ws.getCell(r, 3).numFmt = '@'; // NIS
    ws.getCell(r, 7).numFmt = '@'; // Tanggal Lahir
    ws.getCell(r, 9).numFmt = '@'; // WA Orang Tua
    ws.getCell(r, 4).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Laki-laki,Perempuan"'],
      showErrorMessage: true,
      errorTitle: 'Jenis Kelamin Tidak Valid',
      error: 'Pilih "Laki-laki" atau "Perempuan" (bisa juga menulis L atau P).',
    };
  }

  addInstructionSheet(wb, 'PETUNJUK PENGISIAN TEMPLATE DATA SANTRI — E-RAPOR PQPS', [
    {
      heading: 'Aturan Umum',
      lines: [
        'Isi data santri mulai baris ke-2 pada sheet "DATA SANTRI". Jangan mengubah judul kolom pada baris ke-1.',
        'Sheet "DATA SANTRI" sengaja dikosongkan tanpa data contoh agar tidak tercampur data dummy.',
        'Sheet "PETUNJUK PENGISIAN" ini akan diabaikan secara otomatis oleh sistem saat impor.',
      ],
    },
    {
      heading: 'Penjelasan Kolom',
      lines: [
        'No: Nomor urut (opsional, contoh: 1, 2, 3).',
        'Nama Santri (Wajib): Nama lengkap santri sesuai dokumen resmi.',
        'NIS (Wajib & Unik): Nomor Induk Santri tunggal. Kolom sudah diformat Teks (@) sehingga angka nol di depan (misal 00125), kode huruf-angka (misal PQPS-2027-001), atau nomor panjang tetap utuh.',
        'Jenis Kelamin (Wajib): Pilih Laki-laki atau Perempuan (juga menerima L / P / Putra / Putri). Santri laki-laki dan perempuan otomatis dipisahkan di sistem.',
        'Kelas (Wajib): Nama kelas santri (misal: VII A, VIII B, atau VII (Tujuh)). Kelas yang belum ada akan dibuat otomatis sesuai kelompok laki-laki/perempuan.',
        'Tempat Lahir (Opsional): Kota/kabupaten kelahiran santri.',
        'Tanggal Lahir (Opsional): Gunakan format YYYY-MM-DD (misal 2012-05-14).',
        'Nama Orang Tua (Opsional): Nama ayah/ibu/wali santri.',
        'Nomor WhatsApp Orang Tua (Opsional): Awali dengan 08... (sudah diformat Teks @ agar nol di depan tidak hilang).',
        'Alamat (Opsional): Alamat lengkap rumah/desa santri.',
      ],
    },
    {
      heading: 'Tips Menghindari Kesalahan Excel',
      lines: [
        'Jika menyalin (copy-paste) NIS dari file lain, gunakan Paste Special > Values agar format Teks (@) tidak tertimpa.',
        'Hindari NIS berubah menjadi notasi ilmiah (seperti 5.12E+17). Jika muncul peringatan saat pratinjau impor, perbaiki di Excel terlebih dahulu.',
        'Jika santri dengan NIS yang sama diimpor ulang, Admin dapat memilih mode Lewati Duplikat atau Perbarui Data.',
      ],
    },
  ]);

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export async function downloadStudentTemplateXlsx() {
  const bytes = await buildStudentTemplateBuffer();
  triggerBrowserDownload(bytes, 'TEMPLATE_DATA_SANTRI_PQPS.xlsx');
}

/**
 * 2. TEMPLATE DATA GURU (TEMPLATE_DATA_GURU_PQPS.xlsx)
 * - Sheet 1: DATA GURU (tanpa kolom email/PIN/password, 0 baris dummy)
 * - Sheet 2: PENUGASAN GURU (opsional, 0 baris dummy)
 * - Sheet 3: PETUNJUK PENGISIAN
 */
export async function buildTeacherTemplateBuffer(): Promise<Uint8Array> {
  const wb = await createStyledWorkbook();

  // Sheet 1: DATA GURU
  const wsGuru = wb.addWorksheet('DATA GURU', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  wsGuru.columns = [
    { header: 'No', key: 'no', width: 7 },
    { header: 'Nama Guru', key: 'nama', width: 34 },
    { header: 'Kode Guru', key: 'kode', width: 16, style: { numFmt: '@' } },
    { header: 'Jenis Kelamin', key: 'gender', width: 17 },
    { header: 'Nomor HP', key: 'hp', width: 22, style: { numFmt: '@' } },
    { header: 'Status Aktif', key: 'status', width: 16 },
  ];
  styleHeaderRow(wsGuru.getRow(1), 6);
  wsGuru.autoFilter = 'A1:F1';

  for (let r = 2; r <= 301; r++) {
    wsGuru.getCell(r, 3).numFmt = '@';
    wsGuru.getCell(r, 5).numFmt = '@';
    wsGuru.getCell(r, 4).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Laki-laki,Perempuan"'],
    };
    wsGuru.getCell(r, 6).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Aktif,Nonaktif"'],
    };
  }

  // Sheet 2: PENUGASAN GURU (opsional di file yang sama)
  const wsAssign = wb.addWorksheet('PENUGASAN GURU', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  wsAssign.columns = [
    { header: 'Kode Guru', key: 'kodeGuru', width: 16, style: { numFmt: '@' } },
    { header: 'Nama Guru', key: 'namaGuru', width: 30 },
    { header: 'Mata Pelajaran', key: 'mapel', width: 28 },
    { header: 'Kelas', key: 'kelas', width: 20 },
    { header: 'Kelompok Santri', key: 'kelompok', width: 18 },
    { header: 'Wali Kelas', key: 'wali', width: 14 },
  ];
  styleHeaderRow(wsAssign.getRow(1), 6, 'FF1A5E44');
  wsAssign.autoFilter = 'A1:F1';

  for (let r = 2; r <= 501; r++) {
    wsAssign.getCell(r, 1).numFmt = '@';
    wsAssign.getCell(r, 5).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Laki-laki,Perempuan"'],
    };
    wsAssign.getCell(r, 6).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Ya,Tidak"'],
    };
  }

  addInstructionSheet(wb, 'PETUNJUK PENGISIAN TEMPLATE DATA GURU — E-RAPOR PQPS', [
    {
      heading: 'Aturan Umum',
      lines: [
        'Guru TIDAK perlu mengisi email, username, atau password di Excel.',
        'Setelah guru diimpor oleh Admin, Admin membuat Kode Aktivasi sekali pakai agar guru memilih namanya sendiri dan membuat PIN pribadi.',
        'Mengimpor ulang Data Guru TIDAK akan menghapus PIN atau sesi login guru yang sudah aktif.',
      ],
    },
    {
      heading: 'Penjelasan Kolom Sheet "DATA GURU"',
      lines: [
        'No: Nomor urut (opsional).',
        'Nama Guru (Wajib): Nama lengkap ustadz/ustadzah beserta gelar bila diinginkan.',
        'Kode Guru (Disarankan Unik): Contoh GR-001, GR-002. Jika kosong akan dibuat otomatis.',
        'Jenis Kelamin: Pilih Laki-laki atau Perempuan (atau L / P).',
        'Nomor HP (Opsional): Nomor HP/WhatsApp guru (sudah diformat Teks @).',
        'Status Aktif: Pilih Aktif atau Nonaktif (default: Aktif).',
      ],
    },
    {
      heading: 'Penjelasan Sheet "PENUGASAN GURU" (Opsional)',
      lines: [
        'Anda dapat langsung mengisi penugasan mengajar & wali kelas di sheet ini atau menggunakan TEMPLATE_PENUGASAN_GURU_PQPS.xlsx.',
        'Wali Kelas: Isi "Ya" jika guru tersebut menjadi wali kelas pada kelas & kelompok santri tersebut, atau "Tidak".',
      ],
    },
  ]);

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export async function downloadTeacherTemplateXlsx() {
  const bytes = await buildTeacherTemplateBuffer();
  triggerBrowserDownload(bytes, 'TEMPLATE_DATA_GURU_PQPS.xlsx');
}

/**
 * 3. TEMPLATE PENUGASAN GURU (TEMPLATE_PENUGASAN_GURU_PQPS.xlsx)
 * - Sheet 1: PENUGASAN GURU (0 baris dummy)
 * - Sheet 2: PETUNJUK PENGISIAN
 */
export async function buildAssignmentTemplateBuffer(): Promise<Uint8Array> {
  const wb = await createStyledWorkbook();
  const ws = wb.addWorksheet('PENUGASAN GURU', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  ws.columns = [
    { header: 'Kode Guru', key: 'kodeGuru', width: 16, style: { numFmt: '@' } },
    { header: 'Nama Guru', key: 'namaGuru', width: 32 },
    { header: 'Mata Pelajaran', key: 'mapel', width: 30 },
    { header: 'Kelas', key: 'kelas', width: 22 },
    { header: 'Kelompok Santri', key: 'kelompok', width: 18 },
    { header: 'Wali Kelas', key: 'wali', width: 14 },
  ];

  styleHeaderRow(ws.getRow(1), 6);
  ws.autoFilter = 'A1:F1';

  for (let r = 2; r <= 501; r++) {
    ws.getCell(r, 1).numFmt = '@';
    ws.getCell(r, 5).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Laki-laki,Perempuan"'],
      showErrorMessage: true,
      errorTitle: 'Kelompok Santri Tidak Valid',
      error: 'Pilih "Laki-laki" atau "Perempuan".',
    };
    ws.getCell(r, 6).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Ya,Tidak"'],
      showErrorMessage: true,
      errorTitle: 'Status Wali Kelas Tidak Valid',
      error: 'Pilih "Ya" atau "Tidak".',
    };
  }

  addInstructionSheet(wb, 'PETUNJUK PENGISIAN TEMPLATE PENUGASAN GURU — E-RAPOR PQPS', [
    {
      heading: 'Aturan Umum',
      lines: [
        'Pastikan Data Guru dan Data Santri (atau Kelas) sudah ada di sistem sebelum mengimpor penugasan.',
        'Satu guru boleh memiliki banyak baris untuk beberapa mata pelajaran atau beberapa kelas.',
        'Jika suatu baris hanya untuk menunjuk Wali Kelas tanpa mapel tertentu, kolom Mata Pelajaran boleh dikosongkan dan kolom Wali Kelas diisi "Ya".',
      ],
    },
    {
      heading: 'Penjelasan Kolom',
      lines: [
        'Kode Guru: Cocokkan dengan Kode Guru pada Data Guru (lebih akurat jika diisi).',
        'Nama Guru: Nama lengkap guru (digunakan untuk pencocokan bila Kode Guru kosong).',
        'Mata Pelajaran: Nama mata pelajaran sesuai daftar mapel (misal: Bahasa Arab, Fiqih, Ilmu Tajwid, Hafalan al-Qur’an).',
        'Kelas: Nama kelas (misal: VII A atau VII (Tujuh)).',
        'Kelompok Santri: Pilih Laki-laki atau Perempuan agar penugasan mengarah ke kelas putra atau putri yang tepat.',
        'Wali Kelas: Isi "Ya" untuk menetapkan guru sebagai Wali Kelas pada kelas tersebut (akses ranking, catatan, kenaikan kelas & finalisasi otomatis aktif).',
      ],
    },
  ]);

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export async function downloadAssignmentTemplateXlsx() {
  const bytes = await buildAssignmentTemplateBuffer();
  triggerBrowserDownload(bytes, 'TEMPLATE_PENUGASAN_GURU_PQPS.xlsx');
}
