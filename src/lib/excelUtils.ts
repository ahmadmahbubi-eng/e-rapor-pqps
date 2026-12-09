import * as XLSX from 'xlsx';
import type {
  PromotionDTO,
  RankingDTO,
  ReportCardSummaryDTO,
  StudentDTO,
  TeacherDTO,
} from '../shared/types.ts';
import {
  formatDecimalID,
  getGenderGroupShort,
  getStudentNis,
} from '../shared/academic.ts';

export const MAX_EXCEL_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_COLS = 50;
const ALLOWED_EXTENSIONS = new Set(['.xlsx', '.xls', '.csv']);
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export type ImportMode = 'students' | 'teachers' | 'assignments';

export interface ParsedExcelImportResult {
  sheetName: string;
  availableSheets: string[];
  headers: string[];
  rows: Array<Record<string, string>>;
  suggestedMapping: Record<string, string>;
  hasBothNisnAndNism: boolean;
  nisnHeader: string | null;
  nismHeader: string | null;
  nisWarnings: Array<{ rowNumber: number; value: string; reason: string }>;
}

/**
 * Prevents spreadsheet formula injection when exporting user-entered strings.
 */
function safeExportText(value: string | null | undefined): string {
  const s = String(value ?? '');
  if (!s) return '';
  if (/^[=+\-@\t\r]/.test(s)) {
    return `'${s}`;
  }
  return s;
}

export function validateExcelFile(file: File): void {
  const name = file.name.toLowerCase();
  const dotIdx = name.lastIndexOf('.');
  const ext = dotIdx >= 0 ? name.slice(dotIdx) : '';

  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      'Format file tidak didukung. Gunakan file Excel (.xlsx, .xls) atau CSV (.csv).'
    );
  }
  if (file.size === 0) {
    throw new Error('File Excel kosong. Pilih file yang berisi data.');
  }
  if (file.size > MAX_EXCEL_FILE_BYTES) {
    throw new Error('Ukuran file terlalu besar (maksimal 5 MB). Bagi file menjadi beberapa bagian.');
  }
}

function isInstructionSheetName(name: string): boolean {
  const n = name.trim().toLowerCase();
  return (
    n.includes('petunjuk') ||
    n.includes('panduan') ||
    n.includes('instruksi') ||
    n.includes('readme') ||
    n.includes('keterangan')
  );
}

function pickTargetSheetName(sheetNames: string[], mode?: ImportMode): string {
  const dataSheets = sheetNames.filter((s) => !isInstructionSheetName(s));
  const pool = dataSheets.length > 0 ? dataSheets : sheetNames;

  if (mode === 'students') {
    const exact = pool.find((s) => /santri|siswa|murid/i.test(s));
    if (exact) return exact;
  } else if (mode === 'teachers') {
    const exact = pool.find(
      (s) => /data\s*guru|guru|ustadz|pengajar/i.test(s) && !/penugasan|tugas/i.test(s)
    );
    if (exact) return exact;
  } else if (mode === 'assignments') {
    const exact = pool.find((s) => /penugasan|tugas|mapel|mengajar/i.test(s));
    if (exact) return exact;
  }

  return pool[0] || sheetNames[0];
}

function normalizeHeader(h: string): string {
  return h
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function detectNisWarning(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (/^\d+(\.\d+)?[eE][+-]?\d+$/.test(v)) {
    return 'Format notasi ilmiah Excel (misal 5.12E+17). Ubah kolom NIS menjadi Teks (@) di Excel.';
  }
  if (/^\d{16,}$/.test(v) && /0000$/.test(v)) {
    return 'Kemungkinan dibulatkan otomatis oleh Excel (angka di belakang jadi 0000). Pastikan kolom NIS berformat Teks (@).';
  }
  return null;
}

export function autoMapHeaders(headers: string[], mode: ImportMode): {
  mapping: Record<string, string>;
  hasBothNisnAndNism: boolean;
  nisnHeader: string | null;
  nismHeader: string | null;
} {
  const find = (patterns: RegExp[], exclude?: RegExp) =>
    headers.find((h) => {
      const norm = normalizeHeader(h);
      if (exclude && exclude.test(norm)) return false;
      return patterns.some((p) => p.test(norm));
    }) || '';

  if (mode === 'students') {
    const exactNis = find([/^nis$/, /^no induk$/, /^nomor induk$/, /^nomor induk santri$/, /^nis santri$/]);
    const nisnHeader = find([/\bnisn\b/]) || null;
    const nismHeader = find([/\bnism\b/]) || null;
    const hasBothNisnAndNism = Boolean(!exactNis && nisnHeader && nismHeader);

    const mapping: Record<string, string> = {
      fullName: find([/nama\s*santri/, /nama\s*lengkap/, /^nama$/, /santri/, /siswa/], /orang\s*tua|wali|ibu|ayah/),
      nis: exactNis || nismHeader || nisnHeader || find([/induk/, /\bnis\b/]),
      gender: find([/jenis\s*kelamin/, /^jk$/, /^kelamin$/, /^gender$/, /kelompok\s*santri/, /putra.*putri/]),
      className: find([/^kelas$/, /nama\s*kelas/, /rombel/, /^tingkat$/], /pesantren/),
      pesantrenClass: find([/kelas\s*pesantren/, /tingkat\s*pesantren/, /marhalah/]),
      birthPlace: find([/tempat\s*lahir/, /tmp\s*lahir/]),
      birthDate: find([/tanggal\s*lahir/, /tgl\s*lahir/, /ttl/]),
      parentName: find([/nama\s*orang\s*tua/, /orang\s*tua/, /nama\s*wali/, /^wali$/, /ayah/]),
      parentWhatsapp: find([/whatsapp/, /\bwa\b/, /no.*hp.*ortu/, /hp\s*orang\s*tua/, /telepon/, /no\s*hp/]),
      address: find([/alamat/, /domisili/]),
      entryYear: find([/tahun\s*masuk/, /angkatan/]),
    };

    return { mapping, hasBothNisnAndNism, nisnHeader, nismHeader };
  }

  if (mode === 'teachers') {
    const mapping: Record<string, string> = {
      fullName: find([/nama\s*guru/, /nama\s*lengkap/, /nama\s*ustadz/, /^nama$/]),
      teacherCode: find([/kode\s*guru/, /^kode$/, /nip/, /nik/]),
      gender: find([/jenis\s*kelamin/, /^jk$/, /^kelamin$/, /^gender$/]),
      phone: find([/nomor\s*hp/, /no\s*hp/, /whatsapp/, /\bwa\b/, /telepon/, /phone/]),
      isActive: find([/status\s*aktif/, /^status$/, /^aktif$/]),
      title: find([/^gelar$/, /pendidikan/]),
    };
    return { mapping, hasBothNisnAndNism: false, nisnHeader: null, nismHeader: null };
  }

  // assignments
  const mapping: Record<string, string> = {
    teacherCode: find([/kode\s*guru/, /^kode$/]),
    teacherName: find([/nama\s*guru/, /guru/, /ustadz/]),
    subjectName: find([/mata\s*pelajaran/, /mapel/, /pelajaran/, /muatan/]),
    className: find([/^kelas$/, /nama\s*kelas/, /rombel/], /wali/),
    genderGroup: find([/kelompok\s*santri/, /kelompok/, /jenis\s*kelamin/, /^jk$/, /gender/]),
    isHomeroom: find([/wali\s*kelas/, /^wali$/, /homeroom/]),
  };
  return { mapping, hasBothNisnAndNism: false, nisnHeader: null, nismHeader: null };
}

export function parseExcelBufferForImport(
  buffer: ArrayBuffer | Uint8Array,
  fileName = 'upload.xlsx',
  mode: ImportMode = 'students',
  preferredSheetName?: string
): ParsedExcelImportResult {
  const byteLength = buffer.byteLength;
  if (byteLength === 0) {
    throw new Error('File Excel kosong.');
  }
  if (byteLength > MAX_EXCEL_FILE_BYTES) {
    throw new Error('Ukuran file melebihi batas maksimal 5 MB.');
  }

  const lower = fileName.toLowerCase();
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (lower.endsWith('.xlsx')) {
    const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
    if (!isZip) {
      throw new Error(
        'File .xlsx tidak valid atau rusak. Pastikan file disimpan dengan format Excel (.xlsx) yang benar.'
      );
    }
  } else if (lower.endsWith('.xls')) {
    const isOle =
      bytes.length >= 4 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0;
    const isXmlOrHtml = bytes.length >= 1 && bytes[0] === 0x3c;
    if (!isOle && !isXmlOrHtml) {
      throw new Error('File .xls tidak valid atau rusak.');
    }
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(bytes, {
      type: 'array',
      raw: false,
      cellFormula: false,
      cellHTML: false,
      sheetRows: MAX_IMPORT_ROWS + 5,
    });
  } catch {
    throw new Error(
      'File tidak dapat dibaca sebagai dokumen Excel. Periksa kembali format atau kerusakan file.'
    );
  }

  const availableSheets = workbook.SheetNames.filter((s) => !isInstructionSheetName(s));
  const sheetName =
    preferredSheetName && workbook.Sheets[preferredSheetName]
      ? preferredSheetName
      : pickTargetSheetName(workbook.SheetNames, mode);

  if (!sheetName || !workbook.Sheets[sheetName]) {
    throw new Error('File Excel tidak memiliki lembar kerja (sheet) data yang valid.');
  }

  const sheet = workbook.Sheets[sheetName];
  // Extract header row explicitly even if there are 0 data rows
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });

  if (matrix.length === 0) {
    throw new Error(`Sheet "${sheetName}" kosong.`);
  }

  // Find first non-empty row as header
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(matrix.length, 10); i++) {
    const nonEmpty = (matrix[i] || []).filter((c) => String(c ?? '').trim().length > 0);
    if (nonEmpty.length >= 2) {
      headerRowIdx = i;
      break;
    }
  }

  const rawHeaderCells = (matrix[headerRowIdx] || []).map((c) => String(c ?? '').trim());
  const headerIndexMap: Array<{ idx: number; name: string }> = [];
  const usedHeaders = new Set<string>();
  for (let c = 0; c < Math.min(rawHeaderCells.length, MAX_IMPORT_COLS); c++) {
    const name = rawHeaderCells[c];
    if (!name || FORBIDDEN_KEYS.has(name)) continue;
    let uniqueName = name;
    let suffix = 2;
    while (usedHeaders.has(uniqueName)) {
      uniqueName = `${name} (${suffix++})`;
    }
    usedHeaders.add(uniqueName);
    headerIndexMap.push({ idx: c, name: uniqueName });
  }

  const headers = headerIndexMap.map((h) => h.name);
  if (headers.length === 0) {
    throw new Error(`Header kolom tidak ditemukan pada sheet "${sheetName}".`);
  }

  const rows: Array<Record<string, string>> = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const arr = matrix[r] || [];
    const clean: Record<string, string> = Object.create(null);
    let hasAnyValue = false;
    for (const h of headerIndexMap) {
      const val = String(arr[h.idx] ?? '').trim();
      if (val) hasAnyValue = true;
      clean[h.name] = val;
    }
    if (hasAnyValue) {
      rows.push({ ...clean });
      if (rows.length > MAX_IMPORT_ROWS) {
        throw new Error(`Jumlah baris melebihi batas maksimal ${MAX_IMPORT_ROWS} baris per impor.`);
      }
    }
  }

  const { mapping, hasBothNisnAndNism, nisnHeader, nismHeader } = autoMapHeaders(headers, mode);

  const nisWarnings: Array<{ rowNumber: number; value: string; reason: string }> = [];
  if (mode === 'students' && mapping.nis) {
    rows.forEach((row, idx) => {
      const v = String(row[mapping.nis] || '').trim();
      const warn = detectNisWarning(v);
      if (warn) {
        nisWarnings.push({ rowNumber: idx + 2, value: v, reason: warn });
      }
    });
  }

  return {
    sheetName,
    availableSheets,
    headers,
    rows,
    suggestedMapping: mapping,
    hasBothNisnAndNism,
    nisnHeader,
    nismHeader,
    nisWarnings,
  };
}

export async function parseExcelForImport(
  file: File,
  mode: ImportMode,
  preferredSheetName?: string
): Promise<ParsedExcelImportResult> {
  validateExcelFile(file);
  const buffer = await file.arrayBuffer();
  return parseExcelBufferForImport(buffer, file.name, mode, preferredSheetName);
}

// Backwards-compatible wrapper
export function parseExcelBuffer(
  buffer: ArrayBuffer | Uint8Array,
  fileName = 'upload.xlsx'
): {
  headers: string[];
  rows: Array<Record<string, string>>;
} {
  const res = parseExcelBufferForImport(buffer, fileName, 'students');
  return { headers: res.headers, rows: res.rows };
}

export async function parseExcelFile(file: File): Promise<{
  headers: string[];
  rows: Array<Record<string, string>>;
}> {
  validateExcelFile(file);
  const buffer = await file.arrayBuffer();
  return parseExcelBuffer(buffer, file.name);
}

export function buildStudentsWorkbook(students: StudentDTO[]): XLSX.WorkBook {
  const rows = students.map((s, idx) => ({
    No: idx + 1,
    'Nama Santri': safeExportText(s.fullName),
    NIS: getStudentNis(s),
    'Jenis Kelamin': getGenderGroupShort(s.gender),
    Kelas: safeExportText(s.currentClassName || '-'),
    'Tempat Lahir': safeExportText(s.birthPlace),
    'Tanggal Lahir': s.birthDate || '',
    'Nama Orang Tua': safeExportText(s.parentName),
    'Nomor WhatsApp Orang Tua': s.parentWhatsapp || '',
    Alamat: safeExportText(s.address),
    Status: s.status === 'active' ? 'Aktif' : s.status === 'alumni' ? 'Alumni' : 'Nonaktif',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  // Force NIS (col C) & WA (col I) to string cells with @ text format
  for (let i = 0; i < students.length; i++) {
    const r = i + 2;
    const nisVal = getStudentNis(students[i]);
    if (nisVal) ws[`C${r}`] = { t: 's', v: nisVal, z: '@' };
    if (students[i].parentWhatsapp) {
      ws[`I${r}`] = { t: 's', v: String(students[i].parentWhatsapp), z: '@' };
    }
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'DATA SANTRI');
  return wb;
}

export function exportStudentsToExcel(students: StudentDTO[], labelSuffix = '') {
  const wb = buildStudentsWorkbook(students);
  const suffix = labelSuffix ? `_${labelSuffix}` : '';
  XLSX.writeFile(wb, `Data_Santri_PQPS${suffix}_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportTeachersToExcel(teachers: TeacherDTO[]) {
  // Never export PINs, hashes, or activation codes!
  const rows = teachers.map((t, idx) => ({
    No: idx + 1,
    'Nama Guru': safeExportText(t.fullName),
    'Kode Guru': safeExportText(t.teacherCode || ''),
    'Jenis Kelamin': getGenderGroupShort(t.gender || 'L'),
    'Nomor HP': t.phone || '',
    'Wali Kelas': safeExportText(t.homeroomClasses.map((h) => h.className).join(', ') || '-'),
    'Mapel Diampu': safeExportText(
      Array.from(new Set(t.assignments.map((a) => a.subjectName))).join(', ') || '-'
    ),
    'Status Aktif': t.isActive ? 'Aktif' : 'Nonaktif',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  for (let i = 0; i < teachers.length; i++) {
    const r = i + 2;
    if (teachers[i].phone) ws[`E${r}`] = { t: 's', v: String(teachers[i].phone), z: '@' };
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'DATA GURU');
  XLSX.writeFile(wb, `Data_Guru_PQPS_${new Date().toISOString().slice(0, 10)}.xlsx`);
}

export function exportReportsRecapToExcel(reports: ReportCardSummaryDTO[], label: string) {
  const rows = reports.map((r, idx) => ({
    No: idx + 1,
    'Nama Santri': safeExportText(r.studentName),
    NIS: getStudentNis(r),
    'Kelompok Santri': getGenderGroupShort(r.gender || 'L'),
    Kelas: safeExportText(r.className),
    'Mapel Terisi': `${r.completedSubjects}/${r.totalSubjects}`,
    'Rata-rata': formatDecimalID(r.averageScore, 2),
    'Ranking Otomatis': r.autoRank ?? '-',
    'Ranking Resmi': r.officialRank ?? '-',
    'Metode Ranking': r.rankingMethod,
    'Status Rapor': r.status,
    'Kenaikan Kelas': r.promotionStatus || '-',
    'Kelas Tujuan': safeExportText(r.targetClassName || '-'),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  for (let i = 0; i < reports.length; i++) {
    const rowNum = i + 2;
    const nisVal = getStudentNis(reports[i]);
    if (nisVal) ws[`C${rowNum}`] = { t: 's', v: nisVal, z: '@' };
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Rapor');
  XLSX.writeFile(wb, `Rekap_Rapor_${label.replace(/\s+/g, '_')}.xlsx`);
}

export function exportRankingsToExcel(rankings: RankingDTO[], className: string) {
  const rows = rankings.map((r, idx) => ({
    No: idx + 1,
    'Nama Santri': safeExportText(r.studentName),
    NIS: getStudentNis(r),
    'Rata-rata': formatDecimalID(r.averageScore, 2),
    'Ranking Otomatis': r.autoRank ?? '-',
    'Ranking Manual': r.manualRank ?? '-',
    'Ranking Resmi': r.officialRank ?? '-',
    Metode: r.method,
    'Ranking Sem Sebelumnya': r.prevSemesterRank ?? '-',
    'Perkembangan Ranking': safeExportText(r.progressText || '-'),
    'Alasan Manual': safeExportText(r.manualReason || '-'),
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  for (let i = 0; i < rankings.length; i++) {
    const rowNum = i + 2;
    const nisVal = getStudentNis(rankings[i]);
    if (nisVal) ws[`C${rowNum}`] = { t: 's', v: nisVal, z: '@' };
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Ranking');
  XLSX.writeFile(wb, `Rekap_Ranking_${className.replace(/\s+/g, '_')}.xlsx`);
}

export function exportPromotionsToExcel(promotions: PromotionDTO[], className: string) {
  const rows = promotions.map((p, idx) => ({
    No: idx + 1,
    'Nama Santri': safeExportText(p.studentName),
    NIS: getStudentNis(p),
    'Kelas Asal': safeExportText(p.fromClassName || className),
    'Rata-rata': formatDecimalID(p.averageScore, 2),
    'Ranking Resmi': p.officialRank ?? '-',
    Keputusan: p.status,
    'Kelas Tujuan': safeExportText(p.targetClassName || '-'),
    'Catatan Rapor': safeExportText(p.reportNote || '-'),
    'Alasan Internal': safeExportText(p.internalReason || '-'),
    Disahkan: p.isApproved ? 'Ya' : 'Belum',
  }));
  const ws = XLSX.utils.json_to_sheet(rows);
  for (let i = 0; i < promotions.length; i++) {
    const rowNum = i + 2;
    const nisVal = getStudentNis(promotions[i]);
    if (nisVal) ws[`C${rowNum}`] = { t: 's', v: nisVal, z: '@' };
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Kenaikan Kelas');
  XLSX.writeFile(wb, `Rekap_Kenaikan_Kelas_${className.replace(/\s+/g, '_')}.xlsx`);
}
