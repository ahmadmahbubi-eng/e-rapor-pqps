import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  buildBulkReportFileName,
  buildSingleReportFileName,
  formatDecimalID,
  getDisplayOfficialRank,
  getGenderGroupShort,
  getReportLegendCategories,
  getStudentNis,
} from '../shared/academic.ts';
import type { FullReportCardDTO } from '../shared/types.ts';

async function loadImageAsDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  if (url.startsWith('data:image/')) return url;
  if (typeof fetch === 'undefined' || typeof FileReader === 'undefined') return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}


/**
 * Computes adaptive typography & vertical spacing so even long competency descriptions,
 * long student/teacher names, and Semester 2 promotion boxes ALWAYS fit cleanly on
 * exactly 1 F4 page (210 x 330 mm) without text truncation or signature overlap.
 */
export function computeLayoutProfile(report: FullReportCardDTO) {
  const totalCompChars = report.subjects.reduce((acc, s) => {
    if (s.isNotApplicable) return acc;
    return acc + (s.competencyText?.length || 0) + (s.advice ? s.advice.length + 10 : 0);
  }, 0);
  const noteChars = (report.homeroomNote || '').length;
  const hasPromo = report.semester.number === 2 && Boolean(report.promotion);
  const displayRank = getDisplayOfficialRank(report.ranking?.officialRank, report.settings, {
    isLockedArchive: report.isLocked,
  });
  const hasRankProgress = Boolean(
    displayRank !== null &&
      report.settings.showRankProgressOnReport &&
      report.ranking?.progressText
  );

  // Column 3 (Capaian Kompetensi) is ~121mm wide (~68 chars per line at 7.4pt)
  const estLinesPerRow = report.subjects.reduce((sum, s) => {
    if (s.isNotApplicable) return sum + 1;
    const len = (s.competencyText?.length || 0) + (s.advice ? s.advice.length + 10 : 0);
    return sum + Math.max(1, Math.ceil(len / 66));
  }, 0);

  const pressureScore =
    estLinesPerRow +
    (hasPromo ? 6 : 0) +
    (hasRankProgress ? 2 : 0) +
    Math.ceil(noteChars / 95) +
    Math.max(0, report.subjects.length - 16) * 2;

  const minFloor = Math.max(7.2, Math.min(9.5, Number(report.settings.minReadableFontPt || 7.2)));

  // Hard readability floor: cellFontSize >= minFloor (>= 7.2pt), noteFontSize >= max(7.5, minFloor)
  if (pressureScore >= 46) {
    return {
      tier: 'compact-max' as const,
      cellFontSize: Math.max(7.2, minFloor),
      cellPadV: 0.72,
      noteFontSize: Math.max(7.5, minFloor),
      noteLineStep: 3.15,
      sectionGap: 1.7,
      sigBlockHeight: 43,
      sigGap: 14,
      leadOffset: 17.5,
    };
  }
  if (pressureScore >= 36) {
    return {
      tier: 'compact' as const,
      cellFontSize: Math.max(7.5, minFloor),
      cellPadV: 1.0,
      noteFontSize: Math.max(7.7, minFloor),
      noteLineStep: 3.4,
      sectionGap: 2.2,
      sigBlockHeight: 47,
      sigGap: 16.5,
      leadOffset: 20,
    };
  }
  if (report.subjects.length > 16 || hasPromo || totalCompChars > 1300) {
    return {
      tier: 'balanced' as const,
      cellFontSize: Math.max(7.8, minFloor),
      cellPadV: 1.25,
      noteFontSize: Math.max(7.9, minFloor),
      noteLineStep: 3.6,
      sectionGap: 2.5,
      sigBlockHeight: 49,
      sigGap: 18,
      leadOffset: 22,
    };
  }
  return {
    tier: 'standard' as const,
    cellFontSize: Math.max(8.3, minFloor),
    cellPadV: 1.65,
    noteFontSize: Math.max(8.1, minFloor),
    noteLineStep: 3.8,
    sectionGap: 3.0,
    sigBlockHeight: 52,
    sigGap: 20,
    leadOffset: 24,
  };
}

/**
 * Fits a single line of text within maxWidth by reducing font size if necessary,
 * preventing any character truncation for very long names.
 */
function drawFittedSingleLine(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  baseFontSize: number,
  minFontSize: number,
  align: 'left' | 'center' | 'right' = 'left'
) {
  let size = baseFontSize;
  doc.setFontSize(size);
  while (size > minFontSize && doc.getTextWidth(text) > maxWidth) {
    size -= 0.4;
    doc.setFontSize(size);
  }
  doc.text(text, x, y, { align });
  doc.setFontSize(baseFontSize);
}

function drawSingleReportPage(
  doc: jsPDF,
  report: FullReportCardDTO,
  assets: {
    logoDataUrl: string | null;
    sigDataUrl: string | null;
    stampDataUrl: string | null;
  }
) {
  const isA4 = report.settings.paperSize === 'A4';
  const pageWidth = 210; // Exact F4 / A4 width in mm
  const pageHeight = isA4 ? 297 : 330; // Default F4 = 330mm, A4 = 297mm
  const marginX = Math.max(8, Math.min(18, Number(report.settings.paperMarginMm || 13)));
  const contentWidth = pageWidth - marginX * 2;
  const layout = computeLayoutProfile(report);
  let y = 9.5;

  // --- 1. KOP & LOGO ---
  if (assets.logoDataUrl) {
    try {
      doc.addImage(assets.logoDataUrl, 'JPEG', marginX, y, 24, 15, undefined, 'FAST');
    } catch {
      // ignore invalid image format
    }
  }

  doc.setFont('helvetica', 'bold');
  doc.setTextColor(17, 24, 21);
  drawFittedSingleLine(
    doc,
    report.settings.reportTitle || 'RAPOR DAN PROFIL SANTRI',
    pageWidth / 2 + 4,
    y + 4.3,
    contentWidth - 32,
    12,
    9.5,
    'center'
  );

  doc.setTextColor(11, 79, 53);
  drawFittedSingleLine(
    doc,
    (report.settings.institutionName || "PONDOK QUR'AN PARA SAHABAT").toUpperCase(),
    pageWidth / 2 + 4,
    y + 9.2,
    contentWidth - 32,
    11,
    8.5,
    'center'
  );

  doc.setFont('helvetica', 'italic');
  doc.setTextColor(80, 92, 86);
  const subHeaderText = report.settings.reportHeaderNote?.trim()
    ? `"${report.settings.motto}" — ${report.settings.reportHeaderNote.trim()}`
    : `"${report.settings.motto}"`;
  drawFittedSingleLine(
    doc,
    subHeaderText,
    pageWidth / 2 + 4,
    y + 13.4,
    contentWidth - 32,
    7.5,
    6.5,
    'center'
  );

  y += 16.2;
  doc.setDrawColor(11, 79, 53);
  doc.setLineWidth(0.7);
  doc.line(marginX, y, pageWidth - marginX, y);
  doc.setLineWidth(0.2);
  doc.line(marginX, y + 0.9, pageWidth - marginX, y + 0.9);
  y += 4.2;

  // --- 2. IDENTITAS SANTRI (2 KOLOM SESUAI FORMAT ASLI EXCEL, ANTI-TERPOTONG) ---
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(17, 24, 21);

  const leftLabelX = marginX;
  const leftColonX = marginX + 27;
  const leftValX = marginX + 30;
  const rightLabelX = marginX + 114;
  const rightColonX = marginX + 141;
  const rightValX = marginX + 144;

  const srf = report.settings.studentReportFields || {
    showNis: true,
    showPesantrenClass: true,
    showClass: true,
    showAddress: true,
  };
  const showNis = srf.showNis !== false;
  const studentNis = getStudentNis(report.student) || '-';

  const leftRows: Array<[string, string, 'name' | 'addr' | 'normal']> = [
    ['Nama Santri', report.student.fullName.toUpperCase(), 'name'],
  ];
  if (showNis) {
    leftRows.push(['NIS', studentNis, 'normal']);
  }
  leftRows.push(['Nama Pesantren', report.settings.institutionName, 'normal']);
  if (srf.showAddress) {
    leftRows.push(['Alamat Pesantren', report.settings.address, 'addr']);
  }

  const rightRows: Array<[string, string]> = [];
  if (srf.showPesantrenClass) {
    rightRows.push([
      'Kelas Pesantren',
      report.student.pesantrenClass || report.classInfo.pesantrenLevel,
    ]);
  }
  if (srf.showClass) {
    rightRows.push(['Kelas Umum', report.student.generalClass?.trim() || '-']);
  }
  rightRows.push(['Semester', report.semester.name]);
  rightRows.push(['Tahun Pelajaran', report.academicYear.name]);

  let leftY = y;
  let rightY = y;
  const baseRowStep = 4.4;
  const maxRows = Math.max(leftRows.length, rightRows.length);

  for (let i = 0; i < maxRows; i++) {
    if (leftRows[i]) {
      const [lbl, val, kind] = leftRows[i];
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.4);
      doc.text(lbl, leftLabelX, leftY);
      doc.text(':', leftColonX, leftY);

      if (kind === 'name') {
        doc.setFont('helvetica', 'bold');
        let nameSize = 8.4;
        doc.setFontSize(nameSize);
        let wrappedName = doc.splitTextToSize(val, 81);
        while (wrappedName.length > 2 && nameSize > 7.5) {
          nameSize -= 0.3;
          doc.setFontSize(nameSize);
          wrappedName = doc.splitTextToSize(val, 81);
        }
        doc.text(wrappedName, leftValX, leftY);
        leftY += Math.max(baseRowStep, wrappedName.length * 3.6 + 0.8);
      } else if (kind === 'addr') {
        doc.setFont('helvetica', 'normal');
        const wrappedAddr = doc.splitTextToSize(val, 81).slice(0, 2);
        doc.text(wrappedAddr, leftValX, leftY);
        leftY += Math.max(baseRowStep, wrappedAddr.length * 3.5 + 0.8);
      } else {
        doc.setFont('helvetica', 'normal');
        drawFittedSingleLine(doc, val, leftValX, leftY, 81, 8.4, 7.5, 'left');
        leftY += baseRowStep;
      }
    }

    if (rightRows[i]) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.4);
      doc.text(rightRows[i][0], rightLabelX, rightY);
      doc.text(':', rightColonX, rightY);
      drawFittedSingleLine(
        doc,
        rightRows[i][1],
        rightValX,
        rightY,
        Math.max(33, contentWidth - 144),
        8.4,
        7.5,
        'left'
      );
      rightY += baseRowStep;
    }
  }

  y = Math.max(leftY, rightY) + 1.5;

  // --- 3. TABEL NILAI & CAPAIAN KOMPETENSI ---
  const showAdvice = report.settings.showAdviceOnReport !== false;
  const tableBody: Array<
    Array<string | { content: string; colSpan?: number; styles?: Record<string, unknown> }>
  > = report.subjects.map((s) => {
    const scoreDisplay = s.isNotApplicable ? '-' : s.score !== null ? String(s.score) : '-';
    const compParts: string[] = [];
    if (!s.isNotApplicable && s.competencyText) compParts.push(s.competencyText);
    if (showAdvice && !s.isNotApplicable && s.advice) compParts.push(`Nasihat: ${s.advice}`);
    return [String(s.no), s.subjectName, scoreDisplay, compParts.join(' ')];
  });

  const displayRank = getDisplayOfficialRank(report.ranking?.officialRank, report.settings, {
    isLockedArchive: report.isLocked,
  });

  // Rata-rata + Peringkat resmi row
  tableBody.push([
    {
      content: 'Rata-rata',
      colSpan: 2,
      styles: { halign: 'center', fontStyle: 'bold', fillColor: [244, 248, 246] },
    },
    {
      content: formatDecimalID(report.averageScore, 2),
      styles: { halign: 'center', fontStyle: 'bold', fillColor: [244, 248, 246] },
    },
    {
      content:
        displayRank !== null && report.ranking
          ? `Peringkat: ${displayRank} dari ${report.ranking.totalParticipants} santri`
          : '',
      styles: { halign: 'left', fontStyle: 'bold', fillColor: [244, 248, 246] },
    },
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: marginX, right: marginX, bottom: 8 },
    pageBreak: 'avoid',
    rowPageBreak: 'avoid',
    head: [['No', 'Muatan Pelajaran', 'Nilai', 'Capaian Kompetensi']],
    body: tableBody,
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: layout.cellFontSize,
      textColor: [17, 24, 21],
      lineColor: [30, 41, 35],
      lineWidth: 0.26,
      cellPadding: { top: layout.cellPadV, bottom: layout.cellPadV, left: 1.8, right: 1.8 },
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [236, 244, 240],
      textColor: [11, 79, 53],
      fontStyle: 'bold',
      halign: 'center',
      lineColor: [30, 41, 35],
      lineWidth: 0.35,
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 41, halign: 'left' },
      2: { cellWidth: 13.5, halign: 'center', fontStyle: 'bold' },
      3: { cellWidth: contentWidth - 62.5, halign: 'left' },
    },
  });

  const finalY =
    (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY || y + 120;
  y = finalY + layout.sectionGap;

  // --- 4. PERKEMBANGAN RANKING (JIKA DIAKTIFKAN & SANTRI MEMILIKI PERINGKAT) ---
  if (
    displayRank !== null &&
    report.settings.showRankProgressOnReport &&
    report.ranking?.progressText
  ) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(layout.noteFontSize - 0.2);
    const progLines = doc.splitTextToSize(
      `Perkembangan Peringkat: ${report.ranking.progressText}`,
      contentWidth - 4
    );
    const boxH = Math.max(5.8, progLines.length * (layout.noteLineStep - 0.2) + 2.2);
    doc.setDrawColor(180, 196, 188);
    doc.setFillColor(248, 251, 249);
    doc.rect(marginX, y, contentWidth, boxH, 'FD');
    doc.setTextColor(25, 36, 31);
    doc.text(progLines, marginX + 2, y + 3.7);
    y += boxH + layout.sectionGap * 0.85;
  }

  // --- 5. NASEHAT DAN MOTIVASI / CATATAN WALI KELAS ---
  if (report.settings.showHomeroomNoteOnReport !== false) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(layout.noteFontSize + 0.1);
    doc.setTextColor(17, 24, 21);
    doc.text('Nasehat dan Motivasi', marginX, y + 2.6);
    y += 3.6;

    const noteText =
      report.homeroomNote?.trim() ||
      "Ananda perbanyaklah Muroja'ah, tingkatkan ibadah sehari-hari, dan teruslah memperbaiki diri terutama Akhlak dan Adab.";
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(layout.noteFontSize);
    const noteLines = doc.splitTextToSize(noteText, contentWidth - 5);
    const noteBoxH = Math.max(10, noteLines.length * layout.noteLineStep + 3.2);
    doc.setDrawColor(30, 41, 35);
    doc.setLineWidth(0.3);
    doc.rect(marginX, y, contentWidth, noteBoxH);
    doc.text(noteLines, marginX + 2.5, y + 4.0);
    y += noteBoxH + layout.sectionGap;
  }

  // --- 6. KEPUTUSAN KENAIKAN KELAS (KHUSUS SEMESTER 2) ---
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
    const interpolatePromo = (tpl: string) =>
      tpl
        .replace(/\{target_kelas\}/g, report.promotion?.targetClassName || '-')
        .replace(/\{kelas_asal\}/g, report.classInfo.name || '-');

    const decisionLabel =
      report.promotion.status === 'naik_kelas'
        ? interpolatePromo(pw.naik || 'NAIK KE KELAS {target_kelas}')
        : report.promotion.status === 'tidak_naik'
        ? interpolatePromo(pw.tidakNaik || 'TIDAK NAIK KELAS')
        : report.promotion.status === 'lulus'
        ? interpolatePromo(pw.lulus || 'LULUS')
        : 'BELUM DIPUTUSKAN';

    const extraNote = report.promotion.reportNote ? `Catatan: ${report.promotion.reportNote}` : '';
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(layout.noteFontSize - 0.3);
    const extraLines = extraNote ? doc.splitTextToSize(extraNote, contentWidth - 5) : [];
    const promoBoxH = 11.2 + extraLines.length * (layout.noteLineStep - 0.2);

    doc.setDrawColor(30, 41, 35);
    doc.setLineWidth(0.3);
    doc.rect(marginX, y, contentWidth, promoBoxH);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(layout.noteFontSize - 0.1);
    doc.text(
      'Keputusan: Berdasarkan hasil evaluasi pendidikan selama satu tahun ajaran, Ananda dinyatakan:',
      marginX + 2.5,
      y + 4.0
    );
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(layout.noteFontSize + 1.2);
    doc.setTextColor(11, 79, 53);
    doc.text(decisionLabel.toUpperCase(), marginX + 2.5, y + 8.9);
    doc.setTextColor(17, 24, 21);

    if (extraLines.length > 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(layout.noteFontSize - 0.3);
      doc.text(extraLines, marginX + 2.5, y + 12.6);
    }
    y += promoBoxH + layout.sectionGap;
  }

  // --- 7. KETERANGAN NILAI ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.text('Keterangan Nilai :', marginX, y + 2.2);
  y += 3.6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.3);
  const cats = getReportLegendCategories(report.gradeCategories);
  const col1 = cats.slice(0, 2);
  const col2 = cats.slice(2, 4);
  for (let i = 0; i < Math.max(col1.length, col2.length); i++) {
    if (col1[i]) {
      doc.text(
        `${col1[i].minScore} – ${col1[i].maxScore} = ${col1[i].label}`,
        marginX + 2,
        y + i * 3.4 + 1.8
      );
    }
    if (col2[i]) {
      doc.text(
        `${col2[i].minScore} – ${col2[i].maxScore} = ${col2[i].label}`,
        marginX + 56,
        y + i * 3.4 + 1.8
      );
    }
  }
  y += Math.max(col1.length, col2.length) * 3.4 + 3.2;

  // --- 8. TANDA TANGAN (NEVER OVERLAPS CONTENT OR EXCEEDS 330mm) ---
  const remainingH = pageHeight - 8 - y;
  const compactSig = remainingH < layout.sigBlockHeight;
  const sigBaseY = Math.max(y, Math.min(y + 1, pageHeight - (compactSig ? 42 : layout.sigBlockHeight)));
  const sigGap = compactSig ? 13 : layout.sigGap;
  const leadOffset = compactSig ? 16.5 : layout.leadOffset;
  const leadNameOffset = compactSig ? 17.5 : 22;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(17, 24, 21);

  const placeDate = `${report.semester.reportPlace || report.settings.institutionName}, ${report.semester.reportDate || ''}`;
  drawFittedSingleLine(doc, placeDate, pageWidth - marginX - 38, sigBaseY, 76, 8.2, 7.5, 'center');

  doc.text(report.settings.parentSignLabel || 'Orang Tua/ Wali', marginX + 28, sigBaseY + 4.3, {
    align: 'center',
  });
  doc.text(
    report.settings.homeroomSignLabel || 'Guru Kelas',
    pageWidth - marginX - 38,
    sigBaseY + 4.3,
    { align: 'center' }
  );

  doc.text('.......................................', marginX + 28, sigBaseY + sigGap, {
    align: 'center',
  });
  doc.setFont('helvetica', 'bold');
  const hrName = report.classInfo.homeroomTeacherName.toUpperCase();
  doc.setFontSize(8.0);
  const wrappedHr = doc.splitTextToSize(hrName, 76);
  if (wrappedHr.length > 1) {
    doc.setFontSize(7.5);
    doc.text(wrappedHr.slice(0, 2), pageWidth - marginX - 38, sigBaseY + sigGap - 1.5, { align: 'center' });
  } else {
    drawFittedSingleLine(doc, hrName, pageWidth - marginX - 38, sigBaseY + sigGap, 76, 8.2, 7.5, 'center');
  }

  // Pimpinan Pondok (Center Bottom)
  const leadY = sigBaseY + leadOffset;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.text('Mengetahui,', pageWidth / 2, leadY, { align: 'center' });
  doc.text(
    report.settings.leaderTitle || 'Pimpinan Pondok Pesantren',
    pageWidth / 2,
    leadY + 3.8,
    { align: 'center' }
  );

  const canShowDigitalSign =
    !report.settings.requireApprovalForDigitalSign || report.reportStatus === 'sudah_difinalisasi';

  if (canShowDigitalSign && assets.stampDataUrl) {
    try {
      doc.addImage(assets.stampDataUrl, 'PNG', pageWidth / 2 - 24, leadY + 4.5, 16, 16, undefined, 'FAST');
    } catch {
      // ignore
    }
  }
  if (canShowDigitalSign && assets.sigDataUrl) {
    try {
      doc.addImage(assets.sigDataUrl, 'PNG', pageWidth / 2 - 14, leadY + 5.2, 28, 12.5, undefined, 'FAST');
    } catch {
      // ignore
    }
  }

  doc.setFont('helvetica', 'bold');
  drawFittedSingleLine(
    doc,
    (report.settings.leaderName || 'AHMAD MAHBUBI ANSORI, S.H, M.Pd.').toUpperCase(),
    pageWidth / 2,
    leadY + leadNameOffset,
    120,
    8.5,
    7.5,
    'center'
  );
}

/**
 * Generates an in-memory jsPDF instance (default 210 x 330 mm F4, or A4 210 x 297 mm; 1 page per student).
 * Exported so both browser downloads and automated QA audits use the exact same PDF engine.
 */
export async function createReportsPDFDocument(reports: FullReportCardDTO[]): Promise<jsPDF> {
  const firstPaperFormat: [number, number] =
    reports[0]?.settings?.paperSize === 'A4' ? [210, 297] : [210, 330];
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: firstPaperFormat,
    compress: true,
  });

  if (reports.length === 0) return doc;

  const first = reports[0];
  const [logoDataUrl, sigDataUrl, stampDataUrl] = await Promise.all([
    loadImageAsDataUrl(first.settings.logoUrl),
    loadImageAsDataUrl(first.settings.leaderSignatureUrl),
    loadImageAsDataUrl(first.settings.stampUrl),
  ]);

  reports.forEach((rep, idx) => {
    if (idx > 0) {
      const pageFormat: [number, number] =
        rep.settings.paperSize === 'A4' ? [210, 297] : [210, 330];
      doc.addPage(pageFormat, 'portrait');
    }
    drawSingleReportPage(doc, rep, { logoDataUrl, sigDataUrl, stampDataUrl });
  });

  return doc;
}

export async function downloadSingleReportPDF(report: FullReportCardDTO) {
  const doc = await createReportsPDFDocument([report]);
  const fileName = buildSingleReportFileName(
    report.student.fullName,
    report.classInfo.name,
    report.semester.number,
    report.academicYear.name,
    'pdf'
  );
  doc.save(fileName);
}

export async function downloadBatchReportsPDF(
  reports: FullReportCardDTO[],
  label: string,
  genderGroupLabel?: string
) {
  if (reports.length === 0) return;
  const doc = await createReportsPDFDocument(reports);
  const first = reports[0];
  const fileName = buildBulkReportFileName(
    label || first.classInfo.name,
    genderGroupLabel || getGenderGroupShort(first.classInfo.genderGroup),
    first.semester.number,
    first.academicYear.name,
    'pdf'
  );
  doc.save(fileName);
}
