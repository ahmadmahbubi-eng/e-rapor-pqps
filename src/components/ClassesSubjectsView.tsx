import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import { getGenderGroupShort } from '../shared/academic.ts';
import type {
  AcademicYearDTO,
  ClassDTO,
  ClassGenderGroup,
  SemesterDTO,
  SubjectDTO,
  TeacherDTO,
  UserSession,
} from '../shared/types.ts';
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CalendarDays,
  Check,
  Edit2,
  GraduationCap,
  Lock,
  Plus,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';

interface ClassesSubjectsViewProps {
  academicYears: AcademicYearDTO[];
  semesters: SemesterDTO[];
  classes: ClassDTO[];
  subjects: SubjectDTO[];
  isAdmin: boolean;
  session?: UserSession;
  onDataMutated: () => void;
}

export const ClassesSubjectsView: React.FC<ClassesSubjectsViewProps> = ({
  academicYears,
  semesters,
  classes,
  subjects,
  isAdmin,
  session,
  onDataMutated,
}) => {
  const [tab, setTab] = useState<'classes' | 'subjects' | 'years'>('classes');
  const [genderFilter, setGenderFilter] = useState<'all' | 'L' | 'P' | 'LP'>('all');
  const [teachers, setTeachers] = useState<TeacherDTO[]>([]);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Class modal
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<ClassDTO | null>(null);
  const [classForm, setClassForm] = useState({
    name: '',
    genderGroup: 'L' as ClassGenderGroup,
    pesantrenLevel: 'IV (Empat)',
    levelOrder: 1,
    academicYearId: 0,
    homeroomTeacherId: '',
    isActive: true,
    subjectIds: [] as number[],
  });

  // Subject modal
  const [subjectModalOpen, setSubjectModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<SubjectDTO | null>(null);
  const [subjectForm, setSubjectForm] = useState({
    code: '',
    name: '',
    displayOrder: 1,
    isActive: true,
  });

  // Year modal
  const [yearModalOpen, setYearModalOpen] = useState(false);
  const [yearForm, setYearForm] = useState({
    name: '',
    isActive: false,
  });

  // Semester inline editor
  const [editingSemester, setEditingSemester] = useState<SemesterDTO | null>(null);
  const [semDateForm, setSemDateForm] = useState({ reportDate: '', reportPlace: '' });

  const [saving, setSaving] = useState(false);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    if (!isAdmin) return;
    apiRequest<TeacherDTO[]>('/teachers')
      .then((rows) => setTeachers(rows.filter((t) => t.isActive)))
      .catch(() => {});
  }, [isAdmin]);

  const visibleClasses = useMemo(() => {
    if (isAdmin) return classes;
    if (!session) return [];
    const allowedIds = new Set<number>([
      ...session.homeroomClassIds,
      ...session.teacherAssignments.map((a) => a.classId),
    ]);
    return classes.filter((c) => allowedIds.has(c.id));
  }, [classes, isAdmin, session]);

  const activeYear = academicYears.find((y) => y.isActive) || academicYears[0] || null;
  const sortedSubjects = [...subjects].sort((a, b) => a.displayOrder - b.displayOrder);

  // --- CLASS HANDLERS ---
  const openAddClass = () => {
    setEditingClass(null);
    setClassForm({
      name: '',
      genderGroup: genderFilter === 'P' ? 'P' : genderFilter === 'LP' ? 'LP' : 'L',
      pesantrenLevel: 'IV (Empat)',
      levelOrder: classes.length + 1,
      academicYearId: activeYear?.id || 0,
      homeroomTeacherId: '',
      isActive: true,
      subjectIds: sortedSubjects.filter((s) => s.isActive).map((s) => s.id),
    });
    setClassModalOpen(true);
  };

  const openEditClass = (c: ClassDTO) => {
    setEditingClass(c);
    setClassForm({
      name: c.name,
      genderGroup: (c.genderGroup || 'L') as ClassGenderGroup,
      pesantrenLevel: c.pesantrenLevel || 'IV (Empat)',
      levelOrder: c.levelOrder,
      academicYearId: c.academicYearId,
      homeroomTeacherId: c.homeroomTeacherId ? String(c.homeroomTeacherId) : '',
      isActive: c.isActive,
      subjectIds:
        c.subjectIds && c.subjectIds.length > 0
          ? [...c.subjectIds]
          : sortedSubjects.filter((s) => s.isActive).map((s) => s.id),
    });
    setClassModalOpen(true);
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classForm.name.trim()) return;
    setSaving(true);
    try {
      if (editingClass) {
        const updatePayload: Record<string, unknown> = {
          name: classForm.name,
          genderGroup: classForm.genderGroup,
          pesantrenLevel: classForm.pesantrenLevel,
          subjectIds: classForm.subjectIds,
        };
        if (isAdmin) {
          updatePayload.levelOrder = Number(classForm.levelOrder);
          updatePayload.homeroomTeacherId = classForm.homeroomTeacherId
            ? Number(classForm.homeroomTeacherId)
            : null;
          updatePayload.isActive = classForm.isActive;
        }
        await apiRequest(`/classes/${editingClass.id}`, {
          method: 'PUT',
          body: updatePayload,
        });
        showToast('success', 'Data kelas & mata pelajaran berhasil diperbarui.');
      } else {
        await apiRequest('/classes', {
          method: 'POST',
          body: {
            name: classForm.name,
            genderGroup: classForm.genderGroup,
            pesantrenLevel: classForm.pesantrenLevel,
            levelOrder: Number(classForm.levelOrder),
            academicYearId: Number(classForm.academicYearId || activeYear?.id),
            homeroomTeacherId: classForm.homeroomTeacherId
              ? Number(classForm.homeroomTeacherId)
              : null,
            subjectIds: classForm.subjectIds,
          },
        });
        showToast('success', 'Kelas baru berhasil ditambahkan.');
      }
      setClassModalOpen(false);
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan kelas.');
    } finally {
      setSaving(false);
    }
  };

  // --- SUBJECT HANDLERS ---
  const openAddSubject = () => {
    setEditingSubject(null);
    setSubjectForm({
      code: '',
      name: '',
      displayOrder: sortedSubjects.length + 1,
      isActive: true,
    });
    setSubjectModalOpen(true);
  };

  const openEditSubject = (s: SubjectDTO) => {
    setEditingSubject(s);
    setSubjectForm({
      code: s.code,
      name: s.name,
      displayOrder: s.displayOrder,
      isActive: s.isActive,
    });
    setSubjectModalOpen(true);
  };

  const handleSaveSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subjectForm.name.trim()) return;
    setSaving(true);
    try {
      if (editingSubject) {
        await apiRequest(`/subjects/${editingSubject.id}`, {
          method: 'PUT',
          body: {
            name: subjectForm.name,
            code: subjectForm.code,
            displayOrder: Number(subjectForm.displayOrder),
            isActive: subjectForm.isActive,
          },
        });
        showToast('success', 'Mata pelajaran diperbarui.');
      } else {
        await apiRequest('/subjects', {
          method: 'POST',
          body: {
            name: subjectForm.name,
            code: subjectForm.code,
            displayOrder: Number(subjectForm.displayOrder),
          },
        });
        showToast('success', 'Mata pelajaran baru ditambahkan.');
      }
      setSubjectModalOpen(false);
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan mata pelajaran.');
    } finally {
      setSaving(false);
    }
  };

  const handleMoveSubject = async (idx: number, direction: -1 | 1) => {
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= sortedSubjects.length) return;
    const current = sortedSubjects[idx];
    const swapWith = sortedSubjects[targetIdx];
    try {
      await Promise.all([
        apiRequest(`/subjects/${current.id}`, {
          method: 'PUT',
          body: { displayOrder: swapWith.displayOrder },
        }),
        apiRequest(`/subjects/${swapWith.id}`, {
          method: 'PUT',
          body: { displayOrder: current.displayOrder },
        }),
      ]);
      onDataMutated();
    } catch {
      showToast('error', 'Gagal mengubah urutan mata pelajaran.');
    }
  };

  const handleDeleteSubject = async (s: SubjectDTO) => {
    try {
      await apiRequest(`/subjects/${s.id}`, { method: 'DELETE' });
      showToast('success', `Mata pelajaran "${s.name}" dihapus.`);
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menghapus mata pelajaran.');
    }
  };

  // --- ACADEMIC YEAR & SEMESTER HANDLERS ---
  const handleCreateYear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!yearForm.name.trim()) return;
    setSaving(true);
    try {
      await apiRequest('/academic-years', {
        method: 'POST',
        body: yearForm,
      });
      showToast('success', `Tahun ajaran ${yearForm.name} beserta Semester 1 & 2 berhasil dibuat.`);
      setYearModalOpen(false);
      setYearForm({ name: '', isActive: false });
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menambah tahun ajaran.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSemester = async (sem: SemesterDTO, patch: Record<string, unknown>) => {
    try {
      await apiRequest(`/semesters/${sem.id}`, { method: 'PUT', body: patch });
      showToast('success', 'Pengaturan semester diperbarui.');
      setEditingSemester(null);
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal memperbarui semester.');
    }
  };

  const yearNameMap = new Map(academicYears.map((y) => [y.id, y.name]));

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`px-4 py-3 rounded-xl border text-sm font-medium ${
            toast.type === 'success'
              ? 'bg-[#EBF4F0] border-[#0B4F35]/30 text-[#0B4F35]'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Sub-navigation Tabs */}
      {isAdmin && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setTab('classes')}
            className={`h-11 px-4 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors ${
              tab === 'classes'
                ? 'bg-[#0B4F35] text-white'
                : 'text-[#55665F] hover:bg-[#F6F8F7] hover:text-[#111815]'
            }`}
          >
            <GraduationCap className="w-4 h-4" />
            Daftar Kelas ({visibleClasses.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('subjects')}
            className={`h-11 px-4 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors ${
              tab === 'subjects'
                ? 'bg-[#0B4F35] text-white'
                : 'text-[#55665F] hover:bg-[#F6F8F7] hover:text-[#111815]'
            }`}
          >
            <BookOpen className="w-4 h-4" />
            Mata Pelajaran ({subjects.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('years')}
            className={`h-11 px-4 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors ${
              tab === 'years'
                ? 'bg-[#0B4F35] text-white'
                : 'text-[#55665F] hover:bg-[#F6F8F7] hover:text-[#111815]'
            }`}
          >
            <CalendarDays className="w-4 h-4" />
            Tahun Ajaran & Semester
          </button>
        </div>
      )}

      {/* TAB 1: CLASSES */}
      {(tab === 'classes' || !isAdmin) && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold font-display text-[#111815]">
                {isAdmin ? 'Manajemen Kelas & Wali Kelas' : 'Kelas & Mata Pelajaran Saya'}
              </h3>
              <p className="text-xs text-[#55665F] mt-0.5">
                {isAdmin
                  ? 'Atur kelas aktif, tingkat pesantren, wali kelas, dan daftar mata pelajaran tiap kelas'
                  : 'Anda dapat langsung mengubah nama kelas, tingkat pesantren, dan daftar mata pelajaran pada kelas yang Anda ampu tanpa menunggu Admin'}
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={openAddClass}
                className="h-11 px-4 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Tambah Kelas
              </button>
            )}
          </div>

          {/* Gender Filter Tabs */}
          {visibleClasses.length > 1 && (
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'all', label: `Semua Kelas (${visibleClasses.length})` },
                  {
                    id: 'L',
                    label: `Santri Laki-laki (${visibleClasses.filter((c) => (c.genderGroup || 'L') === 'L').length})`,
                  },
                  {
                    id: 'P',
                    label: `Santri Perempuan (${visibleClasses.filter((c) => c.genderGroup === 'P').length})`,
                  },
                  {
                    id: 'LP',
                    label: `Ikhwan & Akhwat (${visibleClasses.filter((c) => c.genderGroup === 'LP').length})`,
                  },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setGenderFilter(f.id)}
                  className={`h-9 px-3.5 rounded-xl text-xs font-semibold border transition-colors ${
                    genderFilter === f.id
                      ? 'bg-[#0B4F35] text-white border-[#0B4F35]'
                      : 'bg-white text-[#55665F] border-[#CBD5D0] hover:bg-[#F6F8F7]'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {visibleClasses.filter(
            (c) => genderFilter === 'all' || (c.genderGroup || 'L') === genderFilter
          ).length === 0 ? (
            <div className="py-10 text-center text-xs text-[#55665F]">
              {isAdmin
                ? 'Belum ada kelas pada kelompok ini. Kelas akan terbentuk otomatis saat Anda mengimpor Data Santri dari Excel, atau klik Tambah Kelas.'
                : 'Belum ada kelas yang ditugaskan kepada akun Anda. Hubungi Admin bila kelas Anda belum terhubung.'}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {visibleClasses
                .filter((c) => genderFilter === 'all' || (c.genderGroup || 'L') === genderFilter)
                .map((c) => (
                  <div
                    key={c.id}
                    className="border border-[#E2E8E5] rounded-xl p-4 flex flex-col justify-between gap-3 bg-[#FAFBF9]"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-base font-bold text-[#111815]">{c.name}</p>
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                                c.genderGroup === 'LP'
                                  ? 'bg-indigo-50 text-indigo-800 border border-indigo-200'
                                  : c.genderGroup === 'P'
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                                  : 'bg-[#EBF4F0] text-[#0B4F35]'
                              }`}
                            >
                              {getGenderGroupShort(c.genderGroup)}
                            </span>
                          </div>
                          <p className="text-xs text-[#55665F] mt-0.5">
                            Tahun {yearNameMap.get(c.academicYearId) || '-'} · Kelas Pesantren:{' '}
                            {c.pesantrenLevel}
                          </p>
                        </div>
                        <span
                          className={`text-xs font-semibold ${
                            c.isActive ? 'text-[#0B4F35]' : 'text-red-600'
                          }`}
                        >
                          {c.isActive ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>

                      <div className="mt-3 pt-3 border-t border-[#E2E8E5] space-y-1 text-xs">
                        <p className="text-[#55665F]">
                          Wali Kelas:{' '}
                          <span className="font-semibold text-[#111815]">
                            {c.homeroomTeacherName || 'Belum ditentukan'}
                          </span>
                        </p>
                        <p className="text-[#55665F] font-mono-num">
                          Santri aktif: <strong className="text-[#111815]">{c.studentCount || 0}</strong>{' '}
                          · Mapel: <strong className="text-[#111815]">{c.subjectIds?.length || 0}</strong>
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openEditClass(c)}
                      className="h-10 w-full rounded-xl border border-[#CBD5D0] bg-white text-xs font-semibold text-[#111815] hover:bg-[#F2F6F4] flex items-center justify-center gap-1.5"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                      Edit Kelas & Mapel
                    </button>
                  </div>
                ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: SUBJECTS */}
      {tab === 'subjects' && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-[#E2E8E5] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold font-display text-[#111815]">
                Mata Pelajaran Muatan Pondok
              </h3>
              <p className="text-xs text-[#55665F] mt-0.5">
                Urutan di bawah ini menentukan urutan baris mata pelajaran pada cetak rapor F4
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={openAddSubject}
                className="h-11 px-4 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Tambah Mata Pelajaran
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E5] bg-[#F7FAF8] text-xs font-semibold text-[#55665F]">
                  <th className="py-3 px-4 w-16">No</th>
                  <th className="py-3 px-4 w-24">Kode</th>
                  <th className="py-3 px-4">Nama Mata Pelajaran</th>
                  <th className="py-3 px-4">Status</th>
                  {isAdmin && <th className="py-3 px-4 text-right">Urutan & Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {sortedSubjects.map((s, idx) => (
                  <tr key={s.id} className="hover:bg-[#FAFBF9]">
                    <td className="py-3 px-4 font-mono-num font-semibold text-[#55665F]">
                      {s.displayOrder}
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs text-[#55665F]">{s.code}</td>
                    <td className="py-3 px-4 font-semibold text-[#111815]">{s.name}</td>
                    <td className="py-3 px-4 text-xs">
                      <span className={s.isActive ? 'text-[#0B4F35] font-semibold' : 'text-red-600'}>
                        {s.isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                      {s.hasGrades && (
                        <span className="text-[#55665F] ml-1.5">· Terpakai di nilai</span>
                      )}
                    </td>
                    {isAdmin && (
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveSubject(idx, -1)}
                            className="w-8 h-8 rounded-lg border border-[#CBD5D0] flex items-center justify-center text-[#55665F] hover:bg-[#F6F8F7] disabled:opacity-30"
                            title="Naikkan urutan"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === sortedSubjects.length - 1}
                            onClick={() => handleMoveSubject(idx, 1)}
                            className="w-8 h-8 rounded-lg border border-[#CBD5D0] flex items-center justify-center text-[#55665F] hover:bg-[#F6F8F7] disabled:opacity-30"
                            title="Turunkan urutan"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditSubject(s)}
                            className="h-8 px-2.5 rounded-lg border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7]"
                          >
                            Edit
                          </button>
                          {!s.hasGrades && (
                            <button
                              type="button"
                              onClick={() => handleDeleteSubject(s)}
                              className="w-8 h-8 rounded-lg border border-red-200 text-red-600 flex items-center justify-center hover:bg-red-50"
                              title="Hapus mapel"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: ACADEMIC YEARS & SEMESTERS */}
      {tab === 'years' && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold font-display text-[#111815]">
                Tahun Ajaran, Semester & Periode Penilaian
              </h3>
              <p className="text-xs text-[#55665F] mt-0.5">
                Aktifkan semester berjalan, buka/tutup periode input nilai, dan atur tanggal cetak
                rapor
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setYearModalOpen(true)}
                className="h-11 px-4 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] flex items-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Tambah Tahun Ajaran
              </button>
            )}
          </div>

          <div className="space-y-4">
            {academicYears.map((yr) => {
              const yrSems = semesters
                .filter((s) => s.academicYearId === yr.id)
                .sort((a, b) => a.number - b.number);
              return (
                <div key={yr.id} className="border border-[#E2E8E5] rounded-xl overflow-hidden">
                  <div className="px-4 py-3 bg-[#F7FAF8] border-b border-[#E2E8E5] flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#111815]">
                        Tahun Pelajaran {yr.name}
                      </span>
                      {yr.isActive && (
                        <span className="text-xs font-semibold text-[#0B4F35]">
                          · Tahun Aktif
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="divide-y divide-[#EEF2F0]">
                    {yrSems.map((sem) => (
                      <div
                        key={sem.id}
                        className="p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
                      >
                        <div>
                          <p className="text-sm font-semibold text-[#111815]">
                            Semester {sem.number} — {sem.name}
                            {sem.isActive && (
                              <span className="ml-2 text-xs font-bold text-[#0B4F35]">
                                · AKTIF SEKARANG
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-[#55665F] mt-0.5">
                            Tanggal Rapor: {sem.reportPlace}, {sem.reportDate || '-'} · Pengisian
                            Nilai:{' '}
                            <strong
                              className={sem.isGradingOpen ? 'text-[#0B4F35]' : 'text-red-600'}
                            >
                              {sem.isGradingOpen ? 'Terbuka' : 'Ditutup'}
                            </strong>
                          </p>
                        </div>

                        {isAdmin && (
                          <div className="flex flex-wrap items-center gap-2">
                            {!sem.isActive && (
                              <button
                                type="button"
                                onClick={() => handleToggleSemester(sem, { isActive: true })}
                                className="h-9 px-3 rounded-lg bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825] flex items-center gap-1"
                              >
                                <Check className="w-3.5 h-3.5" />
                                Aktifkan
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                handleToggleSemester(sem, { isGradingOpen: !sem.isGradingOpen })
                              }
                              className={`h-9 px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 ${
                                sem.isGradingOpen
                                  ? 'border-amber-300 bg-amber-50 text-amber-800'
                                  : 'border-[#0B4F35]/30 bg-[#EBF4F0] text-[#0B4F35]'
                              }`}
                            >
                              {sem.isGradingOpen ? (
                                <>
                                  <Lock className="w-3.5 h-3.5" /> Tutup Pengisian
                                </>
                              ) : (
                                <>
                                  <Unlock className="w-3.5 h-3.5" /> Buka Pengisian
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingSemester(sem);
                                setSemDateForm({
                                  reportDate: sem.reportDate || '',
                                  reportPlace: sem.reportPlace || '',
                                });
                              }}
                              className="h-9 px-3 rounded-lg border border-[#CBD5D0] bg-white text-xs font-semibold text-[#111815]"
                            >
                              Atur Tanggal Rapor
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Modal: Add/Edit Class */}
      {classModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                {editingClass ? `Edit Kelas ${editingClass.name}` : 'Tambah Kelas Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setClassModalOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveClass} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Nama Kelas *
                  </label>
                  <input
                    type="text"
                    required
                    value={classForm.name}
                    onChange={(e) => setClassForm({ ...classForm, name: e.target.value })}
                    placeholder="Contoh: VII A"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Kelompok Santri *
                  </label>
                  <select
                    value={classForm.genderGroup}
                    onChange={(e) =>
                      setClassForm({ ...classForm, genderGroup: e.target.value as ClassGenderGroup })
                    }
                    className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm bg-white"
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                    <option value="LP">Ikhwan &amp; Akhwat (Gabungan)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Kelas Pesantren
                  </label>
                  <input
                    type="text"
                    value={classForm.pesantrenLevel}
                    onChange={(e) => setClassForm({ ...classForm, pesantrenLevel: e.target.value })}
                    placeholder="IV (Empat)"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
              </div>

              {isAdmin && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#111815] mb-1">
                      Wali Kelas
                    </label>
                    <select
                      value={classForm.homeroomTeacherId}
                      onChange={(e) =>
                        setClassForm({ ...classForm, homeroomTeacherId: e.target.value })
                      }
                      className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm bg-white"
                    >
                      <option value="">Belum ditentukan</option>
                      {teachers.map((t) => (
                        <option key={t.id} value={String(t.id)}>
                          {t.fullName}
                          {t.title ? `, ${t.title}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#111815] mb-1">
                      Urutan Tingkat
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={classForm.levelOrder}
                      onChange={(e) =>
                        setClassForm({ ...classForm, levelOrder: Number(e.target.value) })
                      }
                      className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                    />
                  </div>
                </div>
              )}

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <label className="text-xs font-semibold text-[#111815]">
                    Mata Pelajaran pada Kelas Ini ({classForm.subjectIds.length} mapel)
                  </label>
                  <div className="flex flex-wrap items-center gap-2">
                    {classes.filter((c) => !editingClass || c.id !== editingClass.id).length > 0 && (
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const srcId = Number(e.target.value);
                          if (!srcId) return;
                          const srcClass = classes.find((c) => c.id === srcId);
                          if (srcClass?.subjectIds && srcClass.subjectIds.length > 0) {
                            setClassForm((prev) => ({
                              ...prev,
                              subjectIds: [...srcClass.subjectIds!],
                            }));
                            showToast(
                              'success',
                              `Daftar mapel disalin dari ${srcClass.name} (${getGenderGroupShort(srcClass.genderGroup)}) — ${srcClass.subjectIds.length} mapel. Klik Simpan Kelas.`
                            );
                          }
                          e.target.value = '';
                        }}
                        className="h-8 px-2.5 rounded-lg border border-[#CBD5D0] bg-white text-[11px] font-medium text-[#111815]"
                      >
                        <option value="">Salin Mapel dari Kelas...</option>
                        {classes
                          .filter((c) => !editingClass || c.id !== editingClass.id)
                          .map((c) => (
                            <option key={c.id} value={String(c.id)}>
                              {c.name} ({getGenderGroupShort(c.genderGroup)} · {c.subjectIds?.length || 0} mapel)
                            </option>
                          ))}
                      </select>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setClassForm((prev) => ({
                          ...prev,
                          subjectIds: sortedSubjects.filter((s) => s.isActive).map((s) => s.id),
                        }))
                      }
                      className="text-[11px] font-semibold text-[#0B4F35] hover:underline"
                    >
                      Pilih Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => setClassForm((prev) => ({ ...prev, subjectIds: [] }))}
                      className="text-[11px] font-semibold text-[#55665F] hover:underline"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>
                {classForm.subjectIds.length === 0 && (
                  <p className="text-[11px] text-amber-700 mb-2">
                    Pilih minimal 1 mata pelajaran agar daftar mapel pada rapor kelas ini sesuai.
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto border border-[#E2E8E5] rounded-xl p-3">
                  {sortedSubjects.map((s) => {
                    const checked = classForm.subjectIds.includes(s.id);
                    return (
                      <label
                        key={s.id}
                        className="flex items-center gap-2 text-xs text-[#111815] cursor-pointer py-1"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            setClassForm((prev) => ({
                              ...prev,
                              subjectIds: checked
                                ? prev.subjectIds.filter((id) => id !== s.id)
                                : [...prev.subjectIds, s.id],
                            }));
                          }}
                          className="w-4 h-4 accent-[#0B4F35]"
                        />
                        <span>
                          {s.displayOrder}. {s.name}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-[#EEF2F0] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setClassModalOpen(false)}
                  className="h-11 px-4 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-11 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Kelas'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add/Edit Subject */}
      {subjectModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-md">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                {editingSubject ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran'}
              </h3>
              <button
                type="button"
                onClick={() => setSubjectModalOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveSubject} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Nama Mata Pelajaran *
                </label>
                <input
                  type="text"
                  required
                  value={subjectForm.name}
                  onChange={(e) => setSubjectForm({ ...subjectForm, name: e.target.value })}
                  placeholder="Contoh: Sirah An-Nabawiyah"
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">Kode</label>
                  <input
                    type="text"
                    value={subjectForm.code}
                    onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value })}
                    placeholder="SRH"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    No. Urut di Rapor
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={subjectForm.displayOrder}
                    onChange={(e) =>
                      setSubjectForm({ ...subjectForm, displayOrder: Number(e.target.value) })
                    }
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                  />
                </div>
              </div>
              {editingSubject && (
                <label className="flex items-center gap-2 text-sm text-[#111815] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={subjectForm.isActive}
                    onChange={(e) => setSubjectForm({ ...subjectForm, isActive: e.target.checked })}
                    className="w-4 h-4 accent-[#0B4F35]"
                  />
                  Mata pelajaran aktif
                </label>
              )}
              <div className="pt-3 border-t border-[#EEF2F0] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSubjectModalOpen(false)}
                  className="h-11 px-4 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-11 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Academic Year */}
      {yearModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-md">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                Tambah Tahun Ajaran Baru
              </h3>
              <button
                type="button"
                onClick={() => setYearModalOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateYear} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Tahun Pelajaran *
                </label>
                <input
                  type="text"
                  required
                  value={yearForm.name}
                  onChange={(e) => setYearForm({ ...yearForm, name: e.target.value })}
                  placeholder="Contoh: 2026/2027"
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                />
                <p className="text-[11px] text-[#55665F] mt-1">
                  Semester 1 (Ganjil) dan Semester 2 (Genap) akan otomatis dibuatkan.
                </p>
              </div>
              <label className="flex items-center gap-2 text-sm text-[#111815] cursor-pointer">
                <input
                  type="checkbox"
                  checked={yearForm.isActive}
                  onChange={(e) => setYearForm({ ...yearForm, isActive: e.target.checked })}
                  className="w-4 h-4 accent-[#0B4F35]"
                />
                Langsung aktifkan tahun ajaran ini sekarang
              </label>
              <div className="pt-3 border-t border-[#EEF2F0] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setYearModalOpen(false)}
                  className="h-11 px-4 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-11 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold"
                >
                  {saving ? 'Menyimpan...' : 'Buat Tahun Ajaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Edit Semester Report Date & Place */}
      {editingSemester && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-md">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                Tempat & Tanggal Rapor — {editingSemester.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingSemester(null)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Tempat Penerbitan Rapor
                </label>
                <input
                  type="text"
                  value={semDateForm.reportPlace}
                  onChange={(e) => setSemDateForm({ ...semDateForm, reportPlace: e.target.value })}
                  placeholder="Pondok Qur'an Para Sahabat"
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Tanggal Rapor
                </label>
                <input
                  type="text"
                  value={semDateForm.reportDate}
                  onChange={(e) => setSemDateForm({ ...semDateForm, reportDate: e.target.value })}
                  placeholder="29 Desember 2025"
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
              <div className="pt-3 border-t border-[#EEF2F0] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingSemester(null)}
                  className="h-11 px-4 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => handleToggleSemester(editingSemester, semDateForm)}
                  className="h-11 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold"
                >
                  Simpan Tanggal
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
