import React, { useState } from 'react';
import { getEffectiveRankingMode, getReportLegendCategories } from '../shared/academic.ts';
import type { AppSettings, FullReportCardDTO, GradeCategoryDTO, SubjectDTO } from '../shared/types.ts';
import { Eye, FileDown } from 'lucide-react';

interface SettingsReportPreviewProps {
  draftSettings: AppSettings;
  gradeCategories: GradeCategoryDTO[];
  subjects: SubjectDTO[];
}

export const SettingsReportPreview: React.FC<SettingsReportPreviewProps> = ({
  draftSettings,
  gradeCategories,
  subjects,
}) => {
  const [previewSem, setPreviewSem] = useState<1 | 2>(2);
  const [downloading, setDownloading] = useState(false);

  const sampleSubjects = (subjects.length > 0 ? subjects.filter((s) => s.isActive).slice(0, 6) : [
    { id: 1, name: 'Bahasa Arab' },
    { id: 2, name: 'Fiqih' },
    { id: 3, name: 'Ilmu Tajwid' },
    { id: 4, name: "Hafalan al-Qur'an" },
  ]).map((s, idx) => ({
    no: idx + 1,
    subjectId: s.id,
    subjectName: s.name,
    score: 84 + (idx % 4) * 3,
    isNotApplicable: false,
    predicate: idx % 2 === 0 ? 'Baik' : 'Sangat Baik',
    competencyText: `Alhamdulillah, nilai ${s.name} Ananda Semester ini sudah ${idx % 2 === 0 ? 'Baik' : 'Sangat Baik'}`,
    advice: idx === 0 ? 'Pertahankan semangat belajar dan murojaah setiap hari.' : '',
  }));

  const buildSampleReport = (): FullReportCardDTO => ({
    student: {
      id: 0,
      fullName: 'CONTOH SANTRI PRATINJAU',
      nis: '202500101',
      nism: '',
      nisn: '',
      gender: 'L',
      birthPlace: 'Muara Tembesi',
      birthDate: '2012-05-10',
      currentClassId: 1,
      currentClassName: 'VII (Tujuh)',
      pesantrenClass: 'IV (Empat)',
      generalClass: 'VII SMP',
      parentName: 'Bapak Wali Santri',
      parentWhatsapp: '',
      address: draftSettings.address,
      photoUrl: '',
      status: 'active',
      entryYear: 2024,
      isDemo: false,
    },
    classInfo: {
      id: 1,
      name: 'VII (Tujuh)',
      pesantrenLevel: 'IV (Empat)',
      genderGroup: 'L',
      homeroomTeacherName: 'UST. CONTOH WALI KELAS',
    },
    semester: {
      id: previewSem,
      academicYearId: 1,
      academicYearName: '2025/2026',
      number: previewSem,
      name: previewSem === 1 ? 'Ganjil (Satu)' : 'Genap (Dua)',
      isActive: true,
      isGradingOpen: true,
      reportDate: previewSem === 1 ? '29 Desember 2025' : '20 Juni 2026',
      reportPlace: draftSettings.institutionName,
      isDemo: false,
    },
    academicYear: {
      id: 1,
      name: '2025/2026',
      isActive: true,
      startDate: '2025-07-01',
      endDate: '2026-06-30',
      isDemo: false,
    },
    subjects: sampleSubjects,
    averageScore: 87.5,
    ranking: {
      officialRank: 2,
      autoRank: 2,
      totalParticipants: 18,
      prevSemesterRank: previewSem === 2 ? 4 : null,
      prevTotalParticipants: previewSem === 2 ? 18 : null,
      rankDelta: previewSem === 2 ? 2 : null,
      progressText:
        previewSem === 2
          ? 'Naik 2 peringkat dibanding Semester 1 (dari peringkat 4 menjadi peringkat 2 dari 18 santri).'
          : 'Peringkat 2 dari 18 santri pada Semester 1.',
      method: 'auto',
    },
    homeroomNote:
      draftSettings.defaultNoteTemplates[0] ||
      "Ananda perbanyaklah Muroja'ah, tingkatkan ibadah sehari-hari, dan teruslah memperbaiki diri.",
    promotion:
      previewSem === 2
        ? {
            status: 'naik_kelas',
            targetClassName: 'VIII (Delapan)',
            reportNote: 'Pertahankan kedisiplinan dan hafalan pada jenjang berikutnya.',
            isApproved: true,
          }
        : null,
    reportStatus: 'sudah_difinalisasi',
    isLocked: false,
    finalizedAt: new Date().toISOString(),
    gradeCategories,
    settings: draftSettings,
  });

  const handleTestPdf = async () => {
    setDownloading(true);
    try {
      const { downloadSingleReportPDF } = await import('../lib/pdfGenerator.ts');
      await downloadSingleReportPDF(buildSampleReport());
    } finally {
      setDownloading(false);
    }
  };

  const srf = draftSettings.studentReportFields || {
    showNis: true,
    showNism: true,
    showNisn: false,
    showPesantrenClass: true,
    showClass: true,
    showAddress: true,
  };
  const showNis = srf.showNis ?? (srf.showNism || srf.showNisn || true);
  const promoText = (draftSettings.promotionWording?.naik || 'NAIK KE KELAS {target_kelas}')
    .replace(/\{target_kelas\}/g, 'VIII (Delapan)')
    .replace(/\{kelas_asal\}/g, 'VII (Tujuh)');

  return (
    <div className="border border-[#CBD5D0] rounded-2xl bg-[#F6F8F7] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Eye className="w-4 h-4 text-[#0B4F35]" />
          <p className="text-xs font-bold text-[#111815]">
            Pratinjau Rapor Langsung (Sebelum Disimpan)
          </p>
          <span className="text-[11px] font-mono-num text-[#55665F]">
            · {draftSettings.paperSize === 'A4' ? 'A4 (210 × 297 mm)' : 'F4 (210 × 330 mm)'} ·
            Margin {draftSettings.paperMarginMm} mm · Min Font {draftSettings.minReadableFontPt} pt
          </span>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-[#CBD5D0] bg-white overflow-hidden">
            <button
              type="button"
              onClick={() => setPreviewSem(1)}
              className={`px-2.5 py-1 text-[11px] font-semibold ${
                previewSem === 1 ? 'bg-[#0B4F35] text-white' : 'text-[#55665F]'
              }`}
            >
              Sem 1
            </button>
            <button
              type="button"
              onClick={() => setPreviewSem(2)}
              className={`px-2.5 py-1 text-[11px] font-semibold ${
                previewSem === 2 ? 'bg-[#0B4F35] text-white' : 'text-[#55665F]'
              }`}
            >
              Sem 2
            </button>
          </div>
          <button
            type="button"
            disabled={downloading}
            onClick={handleTestPdf}
            className="h-8 px-3 rounded-lg bg-[#0B4F35] text-white text-[11px] font-semibold flex items-center gap-1.5 disabled:opacity-60"
          >
            <FileDown className="w-3.5 h-3.5" />
            {downloading ? 'Menyiapkan...' : 'Uji Unduh PDF Pratinjau'}
          </button>
        </div>
      </div>

      {/* Paper Sheet Live Preview */}
      <div className="bg-white border border-[#CBD5D0] rounded-xl p-5 shadow-xs text-[#111815] text-[11px] leading-snug max-w-2xl mx-auto">
        <div className="flex items-center gap-3 pb-2.5 border-b-2 border-[#0B4F35]">
          {draftSettings.logoUrl && (
            <img
              src={draftSettings.logoUrl}
              alt="Logo"
              className="w-12 h-9 object-contain shrink-0"
            />
          )}
          <div className="flex-1 text-center">
            <p className="font-bold text-xs tracking-wide">
              {draftSettings.reportTitle || 'RAPOR DAN PROFIL SANTRI'}
            </p>
            <p className="font-bold text-xs text-[#0B4F35] uppercase">
              {draftSettings.institutionName}
            </p>
            <p className="italic text-[10px] text-[#55665F]">
              “{draftSettings.motto}”
              {draftSettings.reportHeaderNote ? ` — ${draftSettings.reportHeaderNote}` : ''}
            </p>
          </div>
        </div>

        {/* Identity Grid */}
        <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 py-2.5 text-[10px]">
          <div className="space-y-0.5">
            <div className="grid grid-cols-[88px_8px_1fr] items-start">
              <span className="text-[#55665F]">Nama Santri</span>
              <span className="text-center font-normal">:</span>
              <strong>CONTOH SANTRI</strong>
            </div>
            {showNis && (
              <div className="grid grid-cols-[88px_8px_1fr] items-start">
                <span className="text-[#55665F]">NIS</span>
                <span className="text-center font-normal">:</span>
                <span className="font-mono-num">202500101</span>
              </div>
            )}
            <div className="grid grid-cols-[88px_8px_1fr] items-start">
              <span className="text-[#55665F]">Pesantren</span>
              <span className="text-center font-normal">:</span>
              <span>{draftSettings.institutionName}</span>
            </div>
            {srf.showAddress && (
              <div className="grid grid-cols-[88px_8px_1fr] items-start">
                <span className="text-[#55665F]">Alamat</span>
                <span className="text-center font-normal">:</span>
                <span className="truncate">{draftSettings.address}</span>
              </div>
            )}
          </div>
          <div className="space-y-0.5">
            {srf.showPesantrenClass && (
              <div className="grid grid-cols-[84px_8px_1fr] items-start">
                <span className="text-[#55665F]">Kelas Pesantren</span>
                <span className="text-center font-normal">:</span>
                <span>IV (Empat)</span>
              </div>
            )}
            {srf.showClass && (
              <div className="grid grid-cols-[84px_8px_1fr] items-start">
                <span className="text-[#55665F]">Kelas Umum</span>
                <span className="text-center font-normal">:</span>
                <span>VII SMP</span>
              </div>
            )}
            <div className="grid grid-cols-[84px_8px_1fr] items-start">
              <span className="text-[#55665F]">Semester</span>
              <span className="text-center font-normal">:</span>
              <span>{previewSem === 1 ? 'Ganjil (Satu)' : 'Genap (Dua)'}</span>
            </div>
            <div className="grid grid-cols-[84px_8px_1fr] items-start">
              <span className="text-[#55665F]">Tahun Pelajaran</span>
              <span className="text-center font-normal">:</span>
              <span className="font-mono-num">2025/2026</span>
            </div>
          </div>
        </div>

        {/* Compact Sample Table */}
        <table className="w-full border-collapse border border-[#111815] text-[10px]">
          <thead>
            <tr className="bg-[#EBF4F0] text-[#0B4F35]">
              <th className="border border-[#111815] px-1.5 py-1 w-7">No</th>
              <th className="border border-[#111815] px-1.5 py-1 text-left w-32">Muatan Pelajaran</th>
              <th className="border border-[#111815] px-1.5 py-1 w-10">Nilai</th>
              <th className="border border-[#111815] px-1.5 py-1 text-left">Capaian Kompetensi</th>
            </tr>
          </thead>
          <tbody>
            {sampleSubjects.slice(0, 3).map((s) => (
              <tr key={s.no}>
                <td className="border border-[#111815] px-1.5 py-1 text-center">{s.no}</td>
                <td className="border border-[#111815] px-1.5 py-1">{s.subjectName}</td>
                <td className="border border-[#111815] px-1.5 py-1 text-center font-bold">{s.score}</td>
                <td className="border border-[#111815] px-1.5 py-1">
                  {s.competencyText}
                  {draftSettings.showAdviceOnReport !== false && s.advice ? ` Nasihat: ${s.advice}` : ''}
                </td>
              </tr>
            ))}
            <tr className="bg-[#F4F8F6] font-bold">
              <td colSpan={2} className="border border-[#111815] px-1.5 py-1 text-center">
                Rata-rata ({draftSettings.averageMethod === 'weighted' ? 'Berbobot' : 'Setara'})
              </td>
              <td className="border border-[#111815] px-1.5 py-1 text-center">87,50</td>
              <td className="border border-[#111815] px-1.5 py-1">
                {getEffectiveRankingMode(draftSettings) !== 'disabled'
                  ? 'Peringkat: 2 dari 18 santri'
                  : ''}
              </td>
            </tr>
          </tbody>
        </table>

        {getEffectiveRankingMode(draftSettings) !== 'disabled' &&
          draftSettings.showRankProgressOnReport &&
          previewSem === 2 && (
            <div className="mt-2 px-2 py-1 border border-[#CBD5D0] bg-[#F8FBF9] text-[10px]">
              Perkembangan Peringkat: Naik 2 peringkat dibanding Semester 1.
            </div>
          )}

        {draftSettings.showHomeroomNoteOnReport !== false && (
          <div className="mt-2">
            <p className="font-bold text-[10px]">Nasehat dan Motivasi</p>
            <div className="border border-[#111815] p-1.5 italic text-[10px] mt-0.5">
              {draftSettings.defaultNoteTemplates[0] || "Ananda perbanyaklah Muroja'ah dan tingkatkan ibadah."}
            </div>
          </div>
        )}

        {previewSem === 2 && draftSettings.showPromotionOnSem2 !== false && (
          <div className="mt-2 border border-[#111815] p-1.5 text-[10px]">
            <p>Keputusan: Berdasarkan hasil evaluasi pendidikan, Ananda dinyatakan:</p>
            <p className="font-bold text-[#0B4F35] uppercase mt-0.5">{promoText}</p>
          </div>
        )}

        {/* Keterangan Nilai */}
        <div className="mt-2 text-[9.5px]">
          <p className="font-bold mb-0.5">Keterangan Nilai :</p>
          <div className="grid grid-cols-2 max-w-[260px] gap-y-0.5 pl-0.5 font-mono-num">
            {(() => {
              const sorted = getReportLegendCategories(gradeCategories);
              const c1 = sorted.slice(0, 2);
              const c2 = sorted.slice(2, 4);
              return c1.map((cat, idx) => (
                <React.Fragment key={cat.id || idx}>
                  <span>
                    {cat.minScore} – {cat.maxScore} = {cat.label}
                  </span>
                  <span>
                    {c2[idx] ? `${c2[idx].minScore} – ${c2[idx].maxScore} = ${c2[idx].label}` : ''}
                  </span>
                </React.Fragment>
              ));
            })()}
          </div>
        </div>

        {/* Signatories Preview */}
        <div className="mt-3 grid grid-cols-3 text-center text-[10px] pt-1">
          <div>
            <p>{draftSettings.parentSignLabel || 'Orang Tua/ Wali'}</p>
            <p className="mt-5">........................</p>
          </div>
          <div>
            <p>Mengetahui,</p>
            <p>{draftSettings.leaderTitle || 'Pimpinan Pondok Pesantren'}</p>
            <p className="mt-4 font-bold uppercase">{draftSettings.leaderName}</p>
          </div>
          <div>
            <p>{draftSettings.homeroomSignLabel || 'Guru Kelas'}</p>
            <p className="mt-5 font-bold">UST. WALI KELAS</p>
          </div>
        </div>
      </div>
    </div>
  );
};
