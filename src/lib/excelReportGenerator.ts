/**
 * E-RAPOR PQPS v1.2.0 — Native Excel (.xlsx) Print-Ready Report Generator
 * Menggunakan ExcelJS untuk menghasilkan rapor siap cetak F4 (1 halaman per santri)
 * dengan NIS berformat Teks (@), border rapi, wrap text, dan print setup F4 portrait.
 */
import {
  buildBulkReportFileName,
  buildSingleReportFileName,
  formatDecimalID,
  getDisplayOfficialRank,
  getReportLegendCategories,
  getStudentNis,
} from '../shared/academic.ts';
import type { FullReportCardDTO } from '../shared/types.ts';

function sanitizeSheetName(name: string, used: Set<string>): string {
  const cleaned = name
    .replace(/[\\/?*[\]:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 28) || 'Rapor';
  let candidate = cleaned;
  let n = 2;
  while (used.has(candidate.toLowerCase())) {
    const suffix = `_${n++}`;
    candidate = `${cleaned.slice(0, 31 - suffix.length)}${suffix}`;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const THIN_BORDER: Partial<import('exceljs').Borders> = {
  top: { style: 'thin', color: { argb: 'FF1E2923' } },
  bottom: { style: 'thin', color: { argb: 'FF1E2923' } },
  left: { style: 'thin', color: { argb: 'FF1E2923' } },
  right: { style: 'thin', color: { argb: 'FF1E2923' } },
};

function addReportWorksheet(
  wb: import('exceljs').Workbook,
  report: FullReportCardDTO,
  sheetName: string
) {
  const isA4 = report.settings.paperSize === 'A4';
  const ws = wb.addWorksheet(sheetName, {
    views: [{ showGridLines: false }],
    pageSetup: {
      // 14 = Folio (8.5 x 13 in / F4), 9 = A4
      paperSize: (isA4 ? 9 : 14) as unknown as import('exceljs').PaperSize,
      orientation: 'portrait',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 1,
      margins: {
        left: 0.45,
        right: 0.45,
        top: 0.35,
        bottom: 0.35,
        header: 0.15,
        footer: 0.15,
      },
    },
  });

  // 7-column grid layout for clean 2-column identity & 4-column table mapping
  // A: No (5) | B: Mapel left (18) | C: Mapel right (18) | D: Nilai (9) | E: Comp left (18) | F: Comp mid (16) | G: Comp right (24)
  ws.columns = [
    { width: 5.5 },
    { width: 17 },
    { width: 20 },
    { width: 9.5 },
    { width: 17 },
    { width: 16 },
    { width: 24 },
  ];

  // 1. KOP RAPOR
  ws.mergeCells('A1:G1');
  const r1 = ws.getCell('A1');
  r1.value = report.settings.reportTitle || 'RAPOR DAN PROFIL SANTRI';
  r1.font = { name: 'Georgia', size: 13, bold: true, color: { argb: 'FF111815' } };
  r1.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 20;

  ws.mergeCells('A2:G2');
  const r2 = ws.getCell('A2');
  r2.value = (report.settings.institutionName || "PONDOK QUR'AN PARA SAHABAT").toUpperCase();
  r2.font = { name: 'Georgia', size: 12, bold: true, color: { argb: 'FF0B4F35' } };
  r2.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 19;

  ws.mergeCells('A3:G3');
  const r3 = ws.getCell('A3');
  r3.value = `"${report.settings.motto}"`;
  r3.font = { name: 'Georgia', size: 9, italic: true, color: { argb: 'FF55665F' } };
  r3.alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(3).height = 16;
  for (let c = 1; c <= 7; c++) {
    ws.getCell(3, c).border = {
      bottom: { style: 'double', color: { argb: 'FF0B4F35' } },
    };
  }

  ws.getRow(4).height = 8;

  // 2. IDENTITAS SANTRI (NIS TUNGGAL berformat teks @)
  const studentNis = getStudentNis(report.student) || '-';
  const infoRows: Array<[string, string, string, string, boolean?]> = [
    [
      'Nama Santri',
      report.student.fullName.toUpperCase(),
      'Kelas Pesantren',
      report.student.pesantrenClass || report.classInfo.pesantrenLevel || '-',
      true,
    ],
    ['NIS', studentNis, 'Kelas Umum', report.student.generalClass?.trim() || '-', false],
    ['Nama Pesantren', report.settings.institutionName, 'Semester', report.semester.name, false],
    ['Alamat Pesantren', report.settings.address, 'Tahun Pelajaran', report.academicYear.name, false],
  ];

  let rowIdx = 5;
  infoRows.forEach(([lKey, lVal, rKey, rVal, boldLeft]) => {
    ws.mergeCells(`A${rowIdx}:B${rowIdx}`);
    ws.mergeCells(`C${rowIdx}:D${rowIdx}`);
    ws.mergeCells(`F${rowIdx}:G${rowIdx}`);

    const cLKey = ws.getCell(`A${rowIdx}`);
    cLKey.value = lKey;
    cLKey.font = { name: 'Georgia', size: 9.5 };
    cLKey.alignment = { vertical: 'middle' };

    const cLVal = ws.getCell(`C${rowIdx}`);
    if (boldLeft) {
      cLVal.value = {
        richText: [
          { text: ': ', font: { name: 'Georgia', size: 9.5, bold: false } },
          { text: String(lVal), font: { name: 'Georgia', size: 9.5, bold: true } },
        ],
      };
    } else {
      cLVal.value = `: ${String(lVal)}`;
      cLVal.font = { name: 'Georgia', size: 9.5, bold: false };
    }
    if (lKey === 'NIS') cLVal.numFmt = '@';
    cLVal.alignment = { vertical: 'middle', wrapText: true };

    const cRKey = ws.getCell(`E${rowIdx}`);
    cRKey.value = rKey;
    cRKey.font = { name: 'Georgia', size: 9.5 };
    cRKey.alignment = { vertical: 'middle' };

    const cRVal = ws.getCell(`F${rowIdx}`);
    cRVal.value = `: ${rVal}`;
    cRVal.font = { name: 'Georgia', size: 9.5 };
    cRVal.alignment = { vertical: 'middle', wrapText: true };

    ws.getRow(rowIdx).height = lKey === 'Alamat Pesantren' && lVal.length > 36 ? 24 : 16.5;
    rowIdx++;
  });

  // Also store clean NIS cell metadata note or direct string guaranteed safe
  ws.getRow(rowIdx).height = 8;
  rowIdx++;

  // 3. HEADER TABEL NILAI
  ws.mergeCells(`B${rowIdx}:C${rowIdx}`);
  ws.mergeCells(`E${rowIdx}:G${rowIdx}`);
  ws.getCell(`A${rowIdx}`).value = 'No';
  ws.getCell(`B${rowIdx}`).value = 'Muatan Pelajaran';
  ws.getCell(`D${rowIdx}`).value = 'Nilai';
  ws.getCell(`E${rowIdx}`).value = 'Capaian Kompetensi';
  ws.getRow(rowIdx).height = 22;
  for (let c = 1; c <= 7; c++) {
    const cell = ws.getCell(rowIdx, c);
    cell.font = { name: 'Georgia', size: 9.5, bold: true, color: { argb: 'FF0B4F35' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFECF4F0' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = THIN_BORDER;
  }
  rowIdx++;

  // 4. BARIS MATA PELAJARAN
  const showAdvice = report.settings.showAdviceOnReport !== false;
  for (const s of report.subjects) {
    ws.mergeCells(`B${rowIdx}:C${rowIdx}`);
    ws.mergeCells(`E${rowIdx}:G${rowIdx}`);

    const scoreDisplay = s.isNotApplicable ? '-' : s.score !== null ? s.score : '-';
    const compParts: string[] = [];
    if (!s.isNotApplicable && s.competencyText) compParts.push(s.competencyText);
    if (showAdvice && !s.isNotApplicable && s.advice) compParts.push(`Nasihat: ${s.advice}`);
    const compStr = compParts.join(' ');

    ws.getCell(`A${rowIdx}`).value = s.no;
    ws.getCell(`B${rowIdx}`).value = s.subjectName;
    ws.getCell(`D${rowIdx}`).value = scoreDisplay;
    ws.getCell(`E${rowIdx}`).value = compStr;

    ws.getCell(`A${rowIdx}`).alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell(`B${rowIdx}`).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    ws.getCell(`D${rowIdx}`).alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell(`E${rowIdx}`).alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };

    for (let c = 1; c <= 7; c++) {
      const cell = ws.getCell(rowIdx, c);
      cell.font = { name: 'Georgia', size: 9, bold: c === 4 };
      cell.border = THIN_BORDER;
    }

    const estLines = Math.max(1, Math.ceil(compStr.length / 60));
    ws.getRow(rowIdx).height = Math.max(18, estLines * 13.5 + 4);
    rowIdx++;
  }

  // 5. RATA-RATA & RANKING RESMI
  const displayRank = getDisplayOfficialRank(report.ranking?.officialRank, report.settings, {
    isLockedArchive: report.isLocked,
  });
  ws.mergeCells(`A${rowIdx}:C${rowIdx}`);
  ws.mergeCells(`E${rowIdx}:G${rowIdx}`);
  ws.getCell(`A${rowIdx}`).value = 'Rata-rata';
  ws.getCell(`D${rowIdx}`).value = formatDecimalID(report.averageScore, 2);
  ws.getCell(`E${rowIdx}`).value =
    displayRank !== null && report.ranking
      ? `Peringkat: ${displayRank} dari ${report.ranking.totalParticipants} santri`
      : '';

  ws.getCell(`A${rowIdx}`).alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell(`D${rowIdx}`).alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getCell(`E${rowIdx}`).alignment = { horizontal: 'left', vertical: 'middle' };
  for (let c = 1; c <= 7; c++) {
    const cell = ws.getCell(rowIdx, c);
    cell.font = {
      name: 'Georgia',
      size: 9.5,
      bold: true,
      color: { argb: c >= 5 ? 'FF0B4F35' : 'FF111815' },
    };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF4F8F6' } };
    cell.border = THIN_BORDER;
  }
  ws.getRow(rowIdx).height = 21;
  rowIdx++;

  // 6. PERKEMBANGAN RANKING (OPSIONAL — HANYA JIKA SANTRI MEMILIKI PERINGKAT)
  if (
    displayRank !== null &&
    report.settings.showRankProgressOnReport &&
    report.ranking?.progressText
  ) {
    ws.getRow(rowIdx).height = 6;
    rowIdx++;
    ws.mergeCells(`A${rowIdx}:G${rowIdx}`);
    const pCell = ws.getCell(`A${rowIdx}`);
    pCell.value = `Perkembangan Peringkat: ${report.ranking.progressText}`;
    pCell.font = { name: 'Georgia', size: 9, bold: true, color: { argb: 'FF0B4F35' } };
    pCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8FBF9' } };
    pCell.alignment = { vertical: 'middle', wrapText: true };
    for (let c = 1; c <= 7; c++) ws.getCell(rowIdx, c).border = THIN_BORDER;
    ws.getRow(rowIdx).height = 20;
    rowIdx++;
  }

  // 7. NASEHAT DAN MOTIVASI
  if (report.settings.showHomeroomNoteOnReport !== false) {
    ws.getRow(rowIdx).height = 7;
    rowIdx++;
    ws.mergeCells(`A${rowIdx}:G${rowIdx}`);
    ws.getCell(`A${rowIdx}`).value = 'Nasehat dan Motivasi';
    ws.getCell(`A${rowIdx}`).font = { name: 'Georgia', size: 9.5, bold: true };
    ws.getRow(rowIdx).height = 16;
    rowIdx++;

    const noteText =
      report.homeroomNote?.trim() ||
      "Ananda perbanyaklah Muroja'ah, tingkatkan ibadah sehari-hari, dan teruslah memperbaiki diri terutama Akhlak dan Adab.";
    ws.mergeCells(`A${rowIdx}:G${rowIdx}`);
    const noteCell = ws.getCell(`A${rowIdx}`);
    noteCell.value = noteText;
    noteCell.font = { name: 'Georgia', size: 9, bold: true, italic: true };
    noteCell.alignment = { vertical: 'middle', wrapText: true };
    for (let c = 1; c <= 7; c++) ws.getCell(rowIdx, c).border = THIN_BORDER;
    ws.getRow(rowIdx).height = Math.max(30, Math.ceil(noteText.length / 95) * 14 + 10);
    rowIdx++;
  }

  // 8. KEPUTUSAN KENAIKAN KELAS (SEMESTER 2)
  if (
    report.semester.number === 2 &&
    report.settings.showPromotionOnSem2 !== false &&
    report.promotion
  ) {
    const pw = report.settings.promotionWording || {
      naik: 'NAIK KE KELAS {target_kelas}',
      tidakNaik: 'TIDAK NAIK KELAS',
      lulus: 'LULUS',
    };
    const interp = (tpl: string) =>
      tpl
        .replace(/\{target_kelas\}/g, report.promotion?.targetClassName || '-')
        .replace(/\{kelas_asal\}/g, report.classInfo.name || '-');
    const decisionLabel =
      report.promotion.status === 'naik_kelas'
        ? interp(pw.naik || 'NAIK KE KELAS {target_kelas}')
        : report.promotion.status === 'tidak_naik'
        ? interp(pw.tidakNaik || 'TIDAK NAIK KELAS')
        : report.promotion.status === 'lulus'
        ? interp(pw.lulus || 'LULUS')
        : 'BELUM DIPUTUSKAN';

    ws.getRow(rowIdx).height = 7;
    rowIdx++;
    ws.mergeCells(`A${rowIdx}:G${rowIdx}`);
    const prCell = ws.getCell(`A${rowIdx}`);
    const extra = report.promotion.reportNote ? `\nCatatan: ${report.promotion.reportNote}` : '';
    prCell.value = `Keputusan: Berdasarkan hasil evaluasi pendidikan selama satu tahun ajaran, Ananda dinyatakan: ${decisionLabel.toUpperCase()}${extra}`;
    prCell.font = { name: 'Georgia', size: 9.5, bold: true, color: { argb: 'FF0B4F35' } };
    prCell.alignment = { vertical: 'middle', wrapText: true };
    for (let c = 1; c <= 7; c++) ws.getCell(rowIdx, c).border = THIN_BORDER;
    ws.getRow(rowIdx).height = extra ? 38 : 28;
    rowIdx++;
  }

  // 9. KETERANGAN NILAI
  ws.getRow(rowIdx).height = 7;
  rowIdx++;
  ws.mergeCells(`A${rowIdx}:G${rowIdx}`);
  ws.getCell(`A${rowIdx}`).value = 'Keterangan Nilai :';
  ws.getCell(`A${rowIdx}`).font = { name: 'Georgia', size: 8.5, bold: true };
  ws.getRow(rowIdx).height = 15;
  rowIdx++;
  const sortedCats = getReportLegendCategories(report.gradeCategories);
  const col1Cats = sortedCats.slice(0, 2);
  const col2Cats = sortedCats.slice(2, 4);
  for (let i = 0; i < Math.max(col1Cats.length, col2Cats.length); i++) {
    ws.mergeCells(`A${rowIdx}:C${rowIdx}`);
    ws.mergeCells(`D${rowIdx}:G${rowIdx}`);
    if (col1Cats[i]) {
      ws.getCell(`A${rowIdx}`).value = `${col1Cats[i].minScore} – ${col1Cats[i].maxScore} = ${col1Cats[i].label}`;
      ws.getCell(`A${rowIdx}`).font = { name: 'Georgia', size: 8.5 };
    }
    if (col2Cats[i]) {
      ws.getCell(`D${rowIdx}`).value = `${col2Cats[i].minScore} – ${col2Cats[i].maxScore} = ${col2Cats[i].label}`;
      ws.getCell(`D${rowIdx}`).font = { name: 'Georgia', size: 8.5 };
    }
    ws.getRow(rowIdx).height = 14;
    rowIdx++;
  }

  // 10. TANDA TANGAN
  ws.getRow(rowIdx).height = 10;
  rowIdx++;
  const placeDate = `${report.semester.reportPlace || report.settings.institutionName}, ${report.semester.reportDate || ''}`;

  ws.mergeCells(`E${rowIdx}:G${rowIdx}`);
  ws.getCell(`E${rowIdx}`).value = placeDate;
  ws.getCell(`E${rowIdx}`).font = { name: 'Georgia', size: 9.5 };
  ws.getCell(`E${rowIdx}`).alignment = { horizontal: 'center' };
  ws.getRow(rowIdx).height = 16;
  rowIdx++;

  ws.mergeCells(`A${rowIdx}:C${rowIdx}`);
  ws.mergeCells(`E${rowIdx}:G${rowIdx}`);
  ws.getCell(`A${rowIdx}`).value = report.settings.parentSignLabel || 'Orang Tua/ Wali';
  ws.getCell(`A${rowIdx}`).font = { name: 'Georgia', size: 9.5 };
  ws.getCell(`A${rowIdx}`).alignment = { horizontal: 'center' };
  ws.getCell(`E${rowIdx}`).value = report.settings.homeroomSignLabel || 'Guru Kelas';
  ws.getCell(`E${rowIdx}`).font = { name: 'Georgia', size: 9.5 };
  ws.getCell(`E${rowIdx}`).alignment = { horizontal: 'center' };
  ws.getRow(rowIdx).height = 16;
  rowIdx++;

  // Space for signatures
  ws.getRow(rowIdx).height = 38;
  rowIdx++;

  ws.mergeCells(`A${rowIdx}:C${rowIdx}`);
  ws.mergeCells(`E${rowIdx}:G${rowIdx}`);
  ws.getCell(`A${rowIdx}`).value = '...........................................';
  ws.getCell(`A${rowIdx}`).font = { name: 'Georgia', size: 9.5 };
  ws.getCell(`A${rowIdx}`).alignment = { horizontal: 'center' };
  ws.getCell(`E${rowIdx}`).value = report.classInfo.homeroomTeacherName.toUpperCase();
  ws.getCell(`E${rowIdx}`).font = { name: 'Georgia', size: 9.5, bold: true };
  ws.getCell(`E${rowIdx}`).alignment = { horizontal: 'center' };
  ws.getRow(rowIdx).height = 16;
  rowIdx++;

  // Pimpinan Pondok
  ws.getRow(rowIdx).height = 8;
  rowIdx++;
  ws.mergeCells(`A${rowIdx}:G${rowIdx}`);
  ws.getCell(`A${rowIdx}`).value = 'Mengetahui,';
  ws.getCell(`A${rowIdx}`).font = { name: 'Georgia', size: 9.5 };
  ws.getCell(`A${rowIdx}`).alignment = { horizontal: 'center' };
  ws.getRow(rowIdx).height = 15;
  rowIdx++;

  ws.mergeCells(`A${rowIdx}:G${rowIdx}`);
  ws.getCell(`A${rowIdx}`).value = report.settings.leaderTitle || 'Pimpinan Pondok Pesantren';
  ws.getCell(`A${rowIdx}`).font = { name: 'Georgia', size: 9.5 };
  ws.getCell(`A${rowIdx}`).alignment = { horizontal: 'center' };
  ws.getRow(rowIdx).height = 15;
  rowIdx++;

  ws.getRow(rowIdx).height = 38;
  rowIdx++;

  ws.mergeCells(`A${rowIdx}:G${rowIdx}`);
  ws.getCell(`A${rowIdx}`).value = (
    report.settings.leaderName || 'AHMAD MAHBUBI ANSORI, S.H, M.Pd.'
  ).toUpperCase();
  ws.getCell(`A${rowIdx}`).font = { name: 'Georgia', size: 9.5, bold: true };
  ws.getCell(`A${rowIdx}`).alignment = { horizontal: 'center' };
  ws.getRow(rowIdx).height = 17;

  ws.pageSetup.printArea = `A1:G${rowIdx}`;
}

export async function buildReportExcelBuffer(
  reports: FullReportCardDTO[]
): Promise<Uint8Array> {
  const mod = await import('exceljs');
  const ExcelJS = (mod as unknown as { default?: typeof mod }).default ?? mod;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'E-RAPOR PQPS v1.2.0';
  wb.created = new Date();

  const usedNames = new Set<string>();
  for (const rep of reports) {
    const sheetName = sanitizeSheetName(rep.student.fullName, usedNames);
    addReportWorksheet(wb, rep, sheetName);
  }

  const raw = await wb.xlsx.writeBuffer();
  return new Uint8Array(raw as ArrayBuffer);
}

export async function downloadReportExcelSingle(report: FullReportCardDTO) {
  const bytes = await buildReportExcelBuffer([report]);
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const fileName = buildSingleReportFileName(
    report.student.fullName,
    report.classInfo.name,
    report.semester.number,
    report.academicYear.name,
    'xlsx'
  );
  triggerDownload(blob, fileName);
}

export async function downloadReportExcelBulkWorkbook(
  reports: FullReportCardDTO[],
  classLabel: string,
  genderGroupLabel: string
) {
  if (reports.length === 0) return;
  const bytes = await buildReportExcelBuffer(reports);
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const first = reports[0];
  const fileName = buildBulkReportFileName(
    classLabel || first.classInfo.name,
    genderGroupLabel,
    first.semester.number,
    first.academicYear.name,
    'xlsx'
  );
  triggerDownload(blob, fileName);
}

export async function buildReportExcelBulkZipBuffer(
  reports: FullReportCardDTO[],
  onProgress?: (current: number, total: number) => void
): Promise<Uint8Array> {
  const zipMod = await import('jszip');
  const JSZip = (zipMod as unknown as { default?: typeof zipMod.default }).default ?? (zipMod as unknown as typeof zipMod.default);
  const zip = new JSZip();
  for (let i = 0; i < reports.length; i++) {
    const rep = reports[i];
    const bytes = await buildReportExcelBuffer([rep]);
    const fileName = buildSingleReportFileName(
      rep.student.fullName,
      rep.classInfo.name,
      rep.semester.number,
      rep.academicYear.name,
      'xlsx'
    );
    zip.file(fileName, bytes);
    onProgress?.(i + 1, reports.length);
  }
  return await zip.generateAsync({ type: 'uint8array' });
}

export async function downloadReportExcelBulkZip(
  reports: FullReportCardDTO[],
  classLabel: string,
  genderGroupLabel: string,
  onProgress?: (current: number, total: number) => void
) {
  if (reports.length === 0) return;
  const zipBytes = await buildReportExcelBulkZipBuffer(reports, onProgress);
  const blob = new Blob([zipBytes as unknown as BlobPart], { type: 'application/zip' });
  const first = reports[0];
  const fileName = buildBulkReportFileName(
    `${classLabel || first.classInfo.name}_Excel`,
    genderGroupLabel,
    first.semester.number,
    first.academicYear.name,
    'zip'
  );
  triggerDownload(blob, fileName);
}
