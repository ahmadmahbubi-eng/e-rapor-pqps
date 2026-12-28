import React, { useState } from 'react';
import { getGenderGroupShort } from '../shared/academic.ts';
import type { DashboardDataDTO, RoleType } from '../shared/types.ts';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  CheckCircle2,
  ClipboardEdit,
  Download,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  KeyRound,
  Printer,
  Smartphone,
  Upload,
  Users,
} from 'lucide-react';

interface DashboardViewProps {
  data: DashboardDataDTO | null;
  loading: boolean;
  activeRole: RoleType;
  isHomeroom?: boolean;
  userName: string;
  isInstalled?: boolean;
  onInstallApp?: () => void;
  onNavigate: (menu: string, params?: Record<string, unknown>) => void;
}

const GETTING_STARTED_STEPS = [
  'Unduh Template Excel Data Santri & Data Guru di tombol bawah ini.',
  'Isi data santri dengan satu kolom NIS dan jenis kelamin (Laki-laki / Perempuan).',
  'Impor Data Santri pada menu Data Santri — kelas putra & putri akan terbentuk otomatis.',
  'Impor Data Guru pada menu Data Guru (guru tidak perlu email atau password).',
  'Atur penugasan mengajar & wali kelas (bisa lewat Excel Penugasan atau klik langsung).',
  'Buka Masa Pembuatan PIN Guru di menu Data Guru — guru cukup memilih namanya lalu langsung membuat PIN 6 angka sendiri.',
  'Guru mengisi nilai dari HP/laptop, lalu cetak atau unduh rapor F4 (PDF, Word, Excel).',
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  data,
  loading,
  activeRole,
  isHomeroom,
  userName,
  isInstalled = false,
  onInstallApp,
  onNavigate,
}) => {
  const [downloadingTpl, setDownloadingTpl] = useState<string | null>(null);

  const handleDownloadTemplate = async (kind: 'students' | 'teachers' | 'assignments') => {
    setDownloadingTpl(kind);
    try {
      const tpl = await import('../lib/excelTemplates.ts');
      if (kind === 'students') await tpl.downloadStudentTemplateXlsx();
      else if (kind === 'teachers') await tpl.downloadTeacherTemplateXlsx();
      else await tpl.downloadAssignmentTemplateXlsx();
    } finally {
      setDownloadingTpl(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white border border-[#E2E8E5] rounded-2xl" />
          ))}
        </div>
        <div className="h-64 bg-white border border-[#E2E8E5] rounded-2xl" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-8 text-center">
        <p className="text-sm text-[#55665F]">Memuat data beranda...</p>
      </div>
    );
  }

  const s = data.summary;
  const isAdmin = activeRole === 'admin' || activeRole === 'super_admin';
  const roleLabel = isAdmin
    ? 'Admin Pondok'
    : isHomeroom || activeRole === 'homeroom'
    ? 'Guru & Wali Kelas'
    : 'Guru';

  const isEmptyOperationalDb =
    s.activeStudents === 0 && s.activeTeachers === 0 && s.activeClasses === 0;

  return (
    <div className="space-y-6">
      {/* Welcome & Primary CTA Header */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <p className="text-xs text-[#55665F]">
              Assalamu’alaikum, {roleLabel}
              {data.activeYear && data.activeSemester
                ? ` · Tahun Ajaran ${data.activeYear.name} · Semester ${data.activeSemester.name}`
                : ' · Belum ada semester aktif'}
            </p>
            <h2 className="mt-1 text-xl sm:text-2xl font-bold font-display text-[#111815]">
              {userName}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('students')}
                  className="h-11 px-4 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] transition-colors flex items-center gap-2 whitespace-nowrap"
                >
                  <Upload className="w-4 h-4" />
                  Import Data Santri
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('teachers')}
                  className="h-11 px-4 rounded-xl border border-[#CBD5D0] bg-white text-[#111815] text-sm font-semibold hover:bg-[#F6F8F7] transition-colors flex items-center gap-2 whitespace-nowrap"
                >
                  <GraduationCap className="w-4 h-4 text-[#0B4F35]" />
                  Import Data Guru
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('grades')}
                  className="h-11 px-4 rounded-xl border border-[#CBD5D0] bg-white text-[#111815] text-sm font-semibold hover:bg-[#F6F8F7] transition-colors flex items-center gap-2 whitespace-nowrap"
                >
                  <ClipboardEdit className="w-4 h-4 text-[#0B4F35]" />
                  Input Nilai
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="h-11 px-4 rounded-xl border border-[#B88B22]/40 bg-[#FBF6E8] text-[#7D5B0B] text-sm font-semibold hover:bg-[#F5EBD0] transition-colors flex items-center gap-2 whitespace-nowrap"
                >
                  <Printer className="w-4 h-4" />
                  Cetak Rapor
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate('grades')}
                  className="h-12 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] transition-colors flex items-center gap-2 whitespace-nowrap"
                >
                  <ClipboardEdit className="w-4 h-4" />
                  Mulai Mengisi Nilai
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('reports')}
                  className="h-12 px-4 rounded-xl border border-[#CBD5D0] bg-white text-[#111815] text-sm font-semibold hover:bg-[#F6F8F7] transition-colors flex items-center gap-2 whitespace-nowrap"
                >
                  <FileText className="w-4 h-4 text-[#0B4F35]" />
                  {isHomeroom ? 'Kelola & Cetak Rapor' : 'Lihat Rapor'}
                </button>
              </>
            )}
            {!isInstalled && onInstallApp && (
              <button
                type="button"
                onClick={onInstallApp}
                className="h-12 px-4 rounded-xl border-2 border-[#0B4F35]/30 bg-[#EBF4F0] text-[#0B4F35] text-sm font-bold hover:bg-[#DCECE5] transition-colors flex items-center gap-2 whitespace-nowrap"
              >
                <Smartphone className="w-4 h-4" />
                Instal Aplikasi
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Admin Notification: Teacher PIN Activation Status & Recent Activations */}
      {isAdmin && data.teacherPinStatus && data.teacherPinStatus.totalActiveTeachers > 0 && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Bell className="w-4 h-4 text-[#0B4F35]" />
              <span className="text-sm font-bold text-[#111815]">
                Status Aktivasi PIN Guru
              </span>
              <span
                className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                  data.teacherPinStatus.activationOpen
                    ? 'bg-[#EBF4F0] text-[#0B4F35]'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {data.teacherPinStatus.activationOpen
                  ? 'Masa Pembuatan PIN: DIBUKA'
                  : 'Masa Pembuatan PIN: DITUTUP'}
              </span>
            </div>
            <p className="text-xs text-[#55665F]">
              <strong>{data.teacherPinStatus.activatedTeachers}</strong> dari{' '}
              <strong>{data.teacherPinStatus.totalActiveTeachers}</strong> guru aktif sudah memiliki
              PIN
              {data.teacherPinStatus.pendingPinTeachers > 0
                ? ` · ${data.teacherPinStatus.pendingPinTeachers} guru belum membuat PIN.`
                : ' · Alhamdulillah, semua guru aktif sudah memiliki PIN.'}
            </p>
            {data.teacherPinStatus.recentActivations.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {data.teacherPinStatus.recentActivations.slice(0, 5).map((act) => (
                  <span
                    key={`${act.teacherId}-${act.activatedAt}`}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F4FAF7] border border-[#0B4F35]/20 text-[11px] text-[#0B4F35] font-medium"
                  >
                    <KeyRound className="w-3 h-3" />
                    {act.fullName} baru mengaktifkan PIN
                  </span>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('teachers')}
            className="h-10 px-4 rounded-xl border border-[#0B4F35]/30 bg-[#EBF4F0] text-[#0B4F35] text-xs font-bold hover:bg-[#DCECE5] flex items-center justify-center gap-1.5 shrink-0"
          >
            Kelola PIN Guru
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Metrics Grid */}
      {isAdmin ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
            <p className="text-xs font-medium text-[#55665F]">Santri Laki-laki</p>
            <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-[#0B4F35]">
              {s.maleStudents ?? 0}
            </p>
            <p className="mt-1 text-xs text-[#55665F]">Kelompok Santri Putra</p>
          </div>

          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
            <p className="text-xs font-medium text-[#55665F]">Santri Perempuan</p>
            <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-[#B88B22]">
              {s.femaleStudents ?? 0}
            </p>
            <p className="mt-1 text-xs text-[#55665F]">Kelompok Santri Putri</p>
          </div>

          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
            <p className="text-xs font-medium text-[#55665F]">Guru & Kelas</p>
            <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-[#111815]">
              {s.activeTeachers}
              <span className="text-sm font-normal text-[#55665F]"> guru</span>
            </p>
            <p className="mt-1 text-xs text-[#55665F]">
              {s.activeClasses} kelas · {s.activeSubjects} mapel aktif
            </p>
          </div>

          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
            <p className="text-xs font-medium text-[#55665F]">Status Rapor Semester Ini</p>
            <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-[#111815]">
              {s.reportsCompleted}
              <span className="text-sm font-normal text-[#55665F]"> selesai</span>
            </p>
            <p className="mt-1 text-xs text-[#55665F]">
              {s.reportsIncomplete} belum selesai · {s.reportsFinalized} difinalisasi
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
            <p className="text-xs font-medium text-[#55665F]">Santri Diampu</p>
            <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-[#111815]">
              {s.activeStudents}
            </p>
            <p className="mt-1 text-xs text-[#55665F]">{s.activeClasses} kelas</p>
          </div>
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
            <p className="text-xs font-medium text-[#55665F]">Progres Nilai Anda</p>
            <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-[#0B4F35]">
              {s.gradingPercentage}%
            </p>
            <p className="mt-1 text-xs font-mono-num text-[#55665F]">
              {s.filledGradeSlots} / {s.totalGradeSlots} terisi
            </p>
          </div>
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
            <p className="text-xs font-medium text-[#55665F]">Belum Lengkap</p>
            <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-[#B88B22]">
              {s.reportsIncomplete}
            </p>
            <p className="mt-1 text-xs text-[#55665F]">santri perlu diisi</p>
          </div>
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5">
            <p className="text-xs font-medium text-[#55665F]">Rapor Difinalisasi</p>
            <p className="mt-2 text-2xl sm:text-3xl font-bold font-mono-num text-[#0B4F35]">
              {s.reportsFinalized}
            </p>
            <p className="mt-1 text-xs text-[#55665F]">
              {data.activeSemester?.isGradingOpen ? 'Input nilai terbuka' : 'Input nilai ditutup'}
            </p>
          </div>
        </div>
      )}

      {/* Admin Empty State: Panduan Penggunaan Awal (7 Langkah) + Direct Excel Templates */}
      {isAdmin && isEmptyOperationalDb && (
        <div className="bg-white border-2 border-[#0B4F35]/20 rounded-2xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-[#0B4F35]">
                Aplikasi Siap Digunakan (Data Operasional Bersih)
              </p>
              <h3 className="mt-1 text-lg font-bold font-display text-[#111815]">
                Panduan Penggunaan Awal E-RAPOR PQPS (7 Langkah Mudah)
              </h3>
            </div>
            <FileSpreadsheet className="w-6 h-6 text-[#0B4F35] shrink-0 hidden sm:block" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {GETTING_STARTED_STEPS.map((step, idx) => (
              <div
                key={idx}
                className="flex items-start gap-3 p-3.5 rounded-xl bg-[#FAFBF9] border border-[#E2E8E5]"
              >
                <span className="w-6 h-6 rounded-full bg-[#0B4F35] text-white text-xs font-bold font-mono-num flex items-center justify-center shrink-0 mt-0.5">
                  {idx + 1}
                </span>
                <p className="text-xs sm:text-sm text-[#111815] leading-relaxed">{step}</p>
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[#EEF2F0]">
            <p className="text-xs font-semibold text-[#55665F] mb-3">
              Unduh Template Excel Resmi (siap diisi tanpa data contoh dummy):
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={downloadingTpl !== null}
                onClick={() => handleDownloadTemplate('students')}
                className="h-11 px-4 rounded-xl bg-[#0B4F35] text-white text-xs sm:text-sm font-semibold hover:bg-[#073825] flex items-center gap-2 disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                {downloadingTpl === 'students'
                  ? 'Menyiapkan...'
                  : 'Unduh Template Data Santri (.xlsx)'}
              </button>
              <button
                type="button"
                disabled={downloadingTpl !== null}
                onClick={() => handleDownloadTemplate('teachers')}
                className="h-11 px-4 rounded-xl bg-[#EBF4F0] border border-[#0B4F35]/30 text-[#0B4F35] text-xs sm:text-sm font-semibold hover:bg-[#DCECE5] flex items-center gap-2 disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                {downloadingTpl === 'teachers'
                  ? 'Menyiapkan...'
                  : 'Unduh Template Data Guru (.xlsx)'}
              </button>
              <button
                type="button"
                disabled={downloadingTpl !== null}
                onClick={() => handleDownloadTemplate('assignments')}
                className="h-11 px-4 rounded-xl border border-[#CBD5D0] bg-white text-[#111815] text-xs sm:text-sm font-semibold hover:bg-[#F6F8F7] flex items-center gap-2 disabled:opacity-60"
              >
                <Download className="w-4 h-4 text-[#0B4F35]" />
                {downloadingTpl === 'assignments'
                  ? 'Menyiapkan...'
                  : 'Unduh Template Penugasan Guru (.xlsx)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Teacher Empty State when no assignments yet */}
      {!isAdmin && data.classProgress.length === 0 && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-8 text-center space-y-2">
          <BookOpen className="w-8 h-8 text-[#55665F] mx-auto" />
          <p className="text-base font-bold text-[#111815]">
            Penugasan Anda belum tersedia.
          </p>
          <p className="text-sm text-[#55665F]">
            Silakan menghubungi Admin Pondok untuk mengatur mata pelajaran atau kelas yang Anda ampu.
          </p>
        </div>
      )}

      {/* Operational Progress Split (shown when classes exist) */}
      {data.classProgress.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Progress Per Kelas */}
          <div className="lg:col-span-7 bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6">
            <div className="flex items-center justify-between mb-5">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">
                  Progres Pengisian Nilai per Kelas
                </h3>
                <p className="text-xs text-[#55665F] mt-0.5">
                  Terpisah untuk kelompok Santri Laki-laki dan Santri Perempuan
                </p>
              </div>
              <Users className="w-4 h-4 text-[#55665F]" />
            </div>

            <div className="space-y-4">
              {data.classProgress.map((cls) => (
                <div
                  key={cls.classId}
                  className="pb-4 border-b border-[#EEF2F0] last:border-b-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#111815]">{cls.className}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                          cls.genderGroup === 'LP'
                            ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                            : cls.genderGroup === 'P'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-[#EBF4F0] text-[#0B4F35]'
                        }`}
                      >
                        {getGenderGroupShort(cls.genderGroup)}
                      </span>
                      <span className="text-xs text-[#55665F]">
                        · Wali: {cls.homeroomName} · {cls.studentCount} santri
                      </span>
                    </div>
                    <span className="text-sm font-bold font-mono-num text-[#0B4F35]">
                      {cls.percentage}%
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-[#EEF3F0] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#0B4F35] rounded-full transition-all duration-300"
                      style={{ width: `${cls.percentage}%` }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-xs text-[#55665F]">
                    <span className="font-mono-num">
                      {cls.filled} / {cls.total} nilai terisi
                    </span>
                    <span className="font-mono-num">
                      Difinalisasi: {cls.finalizedCount} / {cls.studentCount} santri
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Incomplete Students Quick Jump */}
          <div className="lg:col-span-5 bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">
                  Santri Nilai Belum Lengkap
                </h3>
                <p className="text-xs text-[#55665F] mt-0.5">
                  Klik nama santri untuk langsung mengisi nilai
                </p>
              </div>
              {data.incompleteStudents.length > 0 ? (
                <AlertTriangle className="w-4 h-4 text-[#B88B22]" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#0B4F35]" />
              )}
            </div>

            {data.incompleteStudents.length === 0 ? (
              <div className="py-10 text-center">
                <CheckCircle2 className="w-8 h-8 text-[#0B4F35] mx-auto mb-2" />
                <p className="text-sm font-semibold text-[#111815]">
                  Alhamdulillah, seluruh nilai santri sudah lengkap.
                </p>
                <p className="text-xs text-[#55665F] mt-1">
                  Lanjutkan ke menu Rapor Santri untuk finalisasi dan unduh rapor.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#EEF2F0] max-h-80 overflow-y-auto">
                {data.incompleteStudents.map((st) => (
                  <button
                    key={st.studentId}
                    type="button"
                    onClick={() => onNavigate('grades', { studentId: st.studentId })}
                    className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#F6F8F7] px-2 -mx-2 rounded-lg transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#111815] truncate">
                        {st.studentName}
                      </p>
                      <p className="text-xs text-[#55665F]">
                        {st.className} · NIS {st.nis || '-'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono-num font-semibold text-[#B88B22]">
                        {st.filled}/{st.total}
                      </span>
                      <ArrowRight className="w-4 h-4 text-[#55665F]" />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Admin Quick Excel Template Download Bar when DB already has data */}
      {isAdmin && !isEmptyOperationalDb && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-[#111815]">Template Excel Resmi PQPS</p>
            <p className="text-xs text-[#55665F]">
              Unduh template kosong kapan saja untuk menambah santri, guru, atau penugasan baru.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleDownloadTemplate('students')}
              className="h-9 px-3.5 rounded-xl border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#0B4F35]" />
              Template Santri
            </button>
            <button
              type="button"
              onClick={() => handleDownloadTemplate('teachers')}
              className="h-9 px-3.5 rounded-xl border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#0B4F35]" />
              Template Guru
            </button>
            <button
              type="button"
              onClick={() => handleDownloadTemplate('assignments')}
              className="h-9 px-3.5 rounded-xl border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 text-[#0B4F35]" />
              Template Penugasan
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
