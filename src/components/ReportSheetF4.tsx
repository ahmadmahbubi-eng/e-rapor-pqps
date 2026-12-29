import React from 'react';
import {
  formatDecimalID,
  getDisplayOfficialRank,
  getReportLegendCategories,
  getStudentNis,
} from '../shared/academic.ts';
import type { FullReportCardDTO } from '../shared/types.ts';

interface ReportSheetF4Props {
  report: FullReportCardDTO;
  compactScale?: boolean;
}

export const ReportSheetF4: React.FC<ReportSheetF4Props> = ({ report }) => {
  const isSemester2 = report.semester.number === 2;
  const isA4 = report.settings.paperSize === 'A4';
  const isCompact = report.subjects.length > 16 || isSemester2;
  const canShowDigitalSign =
    !report.settings.requireApprovalForDigitalSign ||
    report.reportStatus === 'sudah_difinalisasi';
  const displayRank = getDisplayOfficialRank(report.ranking?.officialRank, report.settings, {
    isLockedArchive: report.isLocked,
  });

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
    report.promotion?.status === 'naik_kelas'
      ? interpolatePromo(pw.naik || 'NAIK KE KELAS {target_kelas}')
      : report.promotion?.status === 'tidak_naik'
      ? interpolatePromo(pw.tidakNaik || 'TIDAK NAIK KELAS')
      : report.promotion?.status === 'lulus'
      ? interpolatePromo(pw.lulus || 'LULUS')
      : 'BELUM DIPUTUSKAN';

  const noteText =
    report.homeroomNote?.trim() ||
    "Ananda perbanyaklah Muroja'ah, tingkatkan ibadah sehari-hari, dan teruslah memperbaiki diri terutama Akhlak dan Adab.";

  const srf = report.settings.studentReportFields || {
    showNis: true,
    showPesantrenClass: true,
    showClass: true,
    showAddress: true,
  };
  const studentNis = getStudentNis(report.student) || '-';
  const showAdvice = report.settings.showAdviceOnReport !== false;
  const sortedCats = getReportLegendCategories(report.gradeCategories);
  const col1Cats = sortedCats.slice(0, 2);
  const col2Cats = sortedCats.slice(2, 4);

  return (
    <div
      className="f4-sheet bg-white text-[#111815] mx-auto border border-[#CBD5D0] shadow-sm print:shadow-none print:border-0"
      style={{
        width: '210mm',
        minHeight: isA4 ? '297mm' : '330mm',
        padding: '10mm 13mm 10mm 13mm',
        boxSizing: 'border-box',
        fontFamily: 'Georgia, "Times New Roman", serif',
      }}
    >
      {/* 1. KOP & LOGO */}
      <div className="relative flex items-center justify-center pb-2.5 border-b-2 border-[#0B4F35]">
        {report.settings.logoUrl && (
          <img
            src={report.settings.logoUrl}
            alt={report.settings.institutionName}
            className="w-[24mm] h-[15mm] object-contain absolute left-0 top-0"
          />
        )}
        <div className="text-center pl-[14mm]">
          <p className="text-[12pt] font-bold tracking-wide text-[#111815] leading-tight">
            {report.settings.reportTitle || 'RAPOR DAN PROFIL SANTRI'}
          </p>
          <p className="text-[11pt] font-bold text-[#0B4F35] uppercase leading-tight mt-0.5">
            {report.settings.institutionName || "PONDOK QUR'AN PARA SAHABAT"}
          </p>
          <p className="text-[7.5pt] italic text-[#55665F] mt-0.5">
            &ldquo;{report.settings.motto}&rdquo;
            {report.settings.reportHeaderNote?.trim()
              ? ` — ${report.settings.reportHeaderNote.trim()}`
              : ''}
          </p>
        </div>
      </div>

      {/* 2. IDENTITAS SANTRI (NIS TUNGGAL) */}
      <div className="grid grid-cols-12 gap-x-4 text-[8.5pt] leading-[1.45] mt-3 mb-2.5">
        <div className="col-span-7 space-y-0.5">
          <div className="grid grid-cols-[29mm_3mm_1fr] items-start">
            <span>Nama Santri</span>
            <span className="font-normal text-center">:</span>
            <span className="font-bold uppercase">{report.student.fullName}</span>
          </div>
          {srf.showNis !== false && (
            <div className="grid grid-cols-[29mm_3mm_1fr] items-start">
              <span>NIS</span>
              <span className="font-normal text-center">:</span>
              <span className="font-mono-num">{studentNis}</span>
            </div>
          )}
          <div className="grid grid-cols-[29mm_3mm_1fr] items-start">
            <span>Nama Pesantren</span>
            <span className="font-normal text-center">:</span>
            <span>{report.settings.institutionName}</span>
          </div>
          {srf.showAddress !== false && (
            <div className="grid grid-cols-[29mm_3mm_1fr] items-start">
              <span>Alamat Pesantren</span>
              <span className="font-normal text-center">:</span>
              <span>{report.settings.address}</span>
            </div>
          )}
        </div>

        <div className="col-span-5 space-y-0.5">
          {srf.showPesantrenClass !== false && (
            <div className="grid grid-cols-[27mm_3mm_1fr] items-start">
              <span>Kelas Pesantren</span>
              <span className="font-normal text-center">:</span>
              <span>{report.student.pesantrenClass || report.classInfo.pesantrenLevel}</span>
            </div>
          )}
          {srf.showClass !== false && (
            <div className="grid grid-cols-[27mm_3mm_1fr] items-start">
              <span>Kelas Umum</span>
              <span className="font-normal text-center">:</span>
              <span>{report.student.generalClass?.trim() || '-'}</span>
            </div>
          )}
          <div className="grid grid-cols-[27mm_3mm_1fr] items-start">
            <span>Semester</span>
            <span className="font-normal text-center">:</span>
            <span>{report.semester.name}</span>
          </div>
          <div className="grid grid-cols-[27mm_3mm_1fr] items-start">
            <span>Tahun Pelajaran</span>
            <span className="font-normal text-center">:</span>
            <span className="font-mono-num">{report.academicYear.name}</span>
          </div>
        </div>
      </div>

      {/* 3. TABEL NILAI & CAPAIAN KOMPETENSI */}
      <table
        className="w-full border-collapse border border-[#1E2923]"
        style={{ fontSize: isCompact ? '7.8pt' : '8.3pt' }}
      >
        <thead>
          <tr className="bg-[#ECF4F0] text-[#0B4F35] font-bold text-center">
            <th className="border border-[#1E2923] py-1 px-1 w-[9mm]">No</th>
            <th className="border border-[#1E2923] py-1 px-2 w-[45mm]">Muatan Pelajaran</th>
            <th className="border border-[#1E2923] py-1 px-1 w-[16mm]">Nilai</th>
            <th className="border border-[#1E2923] py-1 px-2">Capaian Kompetensi</th>
          </tr>
        </thead>
        <tbody>
          {report.subjects.map((row) => {
            const scoreDisplay = row.isNotApplicable
              ? '-'
              : row.score !== null
              ? String(row.score)
              : '-';
            return (
              <tr key={row.subjectId}>
                <td className="border border-[#1E2923] text-center font-mono-num py-[1.2mm] px-1">
                  {row.no}
                </td>
                <td className="border border-[#1E2923] py-[1.2mm] px-2">{row.subjectName}</td>
                <td className="border border-[#1E2923] text-center font-bold font-mono-num py-[1.2mm] px-1">
                  {scoreDisplay}
                </td>
                <td className="border border-[#1E2923] py-[1.2mm] px-2 leading-[1.28]">
                  {!row.isNotApplicable && row.competencyText}
                  {showAdvice && !row.isNotApplicable && row.advice
                    ? ` Nasihat: ${row.advice}`
                    : ''}
                </td>
              </tr>
            );
          })}
          <tr className="bg-[#F4F8F6] font-bold">
            <td colSpan={2} className="border border-[#1E2923] text-center py-[1.5mm] px-2">
              Rata-rata
            </td>
            <td className="border border-[#1E2923] text-center font-mono-num py-[1.5mm] px-1">
              {formatDecimalID(report.averageScore, 2)}
            </td>
            <td className="border border-[#1E2923] py-[1.5mm] px-2 text-[#0B4F35]">
              {displayRank !== null && report.ranking
                ? `Peringkat: ${displayRank} dari ${report.ranking.totalParticipants} santri`
                : ''}
            </td>
          </tr>
        </tbody>
      </table>

      {/* 4. PERKEMBANGAN RANKING (OPSIONAL — HANYA JIKA SANTRI MEMILIKI PERINGKAT) */}
      {displayRank !== null &&
        report.settings.showRankProgressOnReport &&
        report.ranking?.progressText && (
          <div className="mt-2 px-2.5 py-1.5 border border-[#B4C4BC] bg-[#F8FBF9] text-[7.8pt]">
            <strong className="text-[#0B4F35]">Perkembangan Peringkat:</strong>{' '}
            {report.ranking.progressText}
          </div>
        )}

      {/* 5. NASEHAT DAN MOTIVASI */}
      {report.settings.showHomeroomNoteOnReport !== false && (
        <div className="mt-2.5">
          <p className="text-[8.2pt] font-bold mb-1">Nasehat dan Motivasi</p>
          <div className="border border-[#1E2923] px-2.5 py-2 text-[8pt] font-bold italic leading-[1.35]">
            {noteText}
          </div>
        </div>
      )}

      {/* 6. KEPUTUSAN KENAIKAN KELAS (KHUSUS SEMESTER 2) */}
      {isSemester2 &&
        report.settings.showPromotionOnSem2 !== false &&
        report.promotion && (
          <div className="mt-2.5 border border-[#1E2923] px-2.5 py-2">
            <p className="text-[8pt]">
              Keputusan: Berdasarkan hasil evaluasi pendidikan selama satu tahun ajaran, Ananda
              dinyatakan:
            </p>
            <p className="text-[9.5pt] font-bold text-[#0B4F35] uppercase mt-0.5">
              {decisionLabel}
            </p>
            {report.promotion.reportNote && (
              <p className="text-[7.6pt] italic mt-0.5">
                Catatan: {report.promotion.reportNote}
              </p>
            )}
          </div>
        )}

      {/* 7. KETERANGAN NILAI */}
      <div className="mt-2.5 text-[7.7pt]">
        <p className="font-bold mb-1">Keterangan Nilai :</p>
        <div className="grid grid-cols-2 max-w-[115mm] gap-y-0.5 pl-1">
          {col1Cats.map((c, idx) => (
            <React.Fragment key={c.id}>
              <span className="font-mono-num">
                {c.minScore} – {c.maxScore} = {c.label}
              </span>
              <span className="font-mono-num">
                {col2Cats[idx]
                  ? `${col2Cats[idx].minScore} – ${col2Cats[idx].maxScore} = ${col2Cats[idx].label}`
                  : ''}
              </span>
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* 8. TANDA TANGAN (ORANG TUA, GURU KELAS, PIMPINAN PONDOK) */}
      <div className="mt-4 text-[8.5pt]">
        <div className="grid grid-cols-2 items-start">
          <div className="text-center pt-4">
            <p>{report.settings.parentSignLabel || 'Orang Tua/ Wali'}</p>
            <div className="h-[14mm]" />
            <p>...........................................</p>
          </div>
          <div className="text-center">
            <p>
              {report.semester.reportPlace || report.settings.institutionName},{' '}
              {report.semester.reportDate || ''}
            </p>
            <p>{report.settings.homeroomSignLabel || 'Guru Kelas'}</p>
            <div className="h-[14mm]" />
            <p className="font-bold uppercase">{report.classInfo.homeroomTeacherName}</p>
          </div>
        </div>

        <div className="text-center mt-2">
          <p>Mengetahui,</p>
          <p>{report.settings.leaderTitle || 'Pimpinan Pondok Pesantren'}</p>
          <div className="relative h-[16mm] flex items-center justify-center">
            {canShowDigitalSign && report.settings.stampUrl && (
              <img
                src={report.settings.stampUrl}
                alt="Stempel Pondok"
                className="w-[16mm] h-[16mm] object-contain absolute -ml-[20mm] opacity-85"
              />
            )}
            {canShowDigitalSign && report.settings.leaderSignatureUrl && (
              <img
                src={report.settings.leaderSignatureUrl}
                alt="Tanda Tangan Pimpinan"
                className="h-[14mm] object-contain"
              />
            )}
          </div>
          <p className="font-bold uppercase">
            {report.settings.leaderName || 'AHMAD MAHBUBI ANSORI, S.H, M.Pd.'}
          </p>
        </div>
      </div>
    </div>
  );
};
