import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import {
  downloadAssignmentTemplateXlsx,
  downloadTeacherTemplateXlsx,
} from '../lib/excelTemplates.ts';
import {
  exportTeachersToExcel,
  parseExcelForImport,
  type ParsedExcelImportResult,
} from '../lib/excelUtils.ts';
import type {
  AcademicYearDTO,
  ClassDTO,
  GenderGroup,
  SubjectDTO,
  TeacherAccountStatus,
  TeacherDTO,
} from '../shared/types.ts';
import {
  BookOpenCheck,
  Check,
  Copy,
  Download,
  Edit2,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';

interface TeachersViewProps {
  classes: ClassDTO[];
  subjects: SubjectDTO[];
  activeYear: AcademicYearDTO | null;
  isAdmin: boolean;
  onDataMutated: () => void;
}

const STATUS_BADGE: Record<TeacherAccountStatus, { label: string; cls: string }> = {
  belum_aktivasi: {
    label: 'Belum Aktivasi',
    cls: 'bg-slate-100 text-slate-700 border border-slate-200',
  },
  belum_membuat_pin: {
    label: 'Belum Membuat PIN',
    cls: 'bg-amber-50 text-amber-800 border border-amber-200',
  },
  aktif: {
    label: 'Aktif',
    cls: 'bg-[#EBF4F0] text-[#0B4F35] border border-[#0B4F35]/20',
  },
  dinonaktifkan: {
    label: 'Dinonaktifkan',
    cls: 'bg-red-50 text-red-700 border border-red-200',
  },
};

interface IssuedCodeItem {
  teacherId: number;
  teacherName: string;
  teacherCode: string;
  code: string;
  expiresAt: string;
}

export const TeachersView: React.FC<TeachersViewProps> = ({
  classes,
  subjects,
  activeYear,
  isAdmin,
  onDataMutated,
}) => {
  const [teachers, setTeachers] = useState<TeacherDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('active');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Add / Edit Teacher modal (No email/password required!)
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TeacherDTO | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    title: '',
    teacherCode: '',
    gender: 'L' as GenderGroup,
    phone: '',
    isActive: true,
  });

  // Assignments modal
  const [assignTeacher, setAssignTeacher] = useState<TeacherDTO | null>(null);
  const [selectedPairs, setSelectedPairs] = useState<Set<string>>(new Set());
  const [selectedHomeroomClassId, setSelectedHomeroomClassId] = useState<string>('');
  const [savingAssign, setSavingAssign] = useState(false);

  // Activation codes / Temp PIN modal
  const [codeModalItems, setCodeModalItems] = useState<IssuedCodeItem[]>([]);
  const [codeModalTitle, setCodeModalTitle] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Temp PIN modal
  const [tempPinTeacher, setTempPinTeacher] = useState<TeacherDTO | null>(null);
  const [tempPinInput, setTempPinInput] = useState('');
  const [tempPinResult, setTempPinResult] = useState<string | null>(null);

  // Excel import modal (teachers or assignments)
  const [importMode, setImportMode] = useState<'teachers' | 'assignments' | null>(null);
  const [parsedExcel, setParsedExcel] = useState<ParsedExcelImportResult | null>(null);
  const [colMap, setColMap] = useState<Record<string, string>>({});
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'update'>('update');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    imported: number;
    updated?: number;
    skipped?: number;
    failed: number;
    homeroomsSet?: number;
    errors: Array<{ row: number; message: string }>;
  } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  };

  const loadTeachers = async () => {
    setLoading(true);
    try {
      const data = await apiRequest<TeacherDTO[]>('/teachers');
      setTeachers(data);
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal memuat data guru.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTeachers();
  }, []);

  const activeYearClasses = useMemo(() => {
    if (!activeYear) return classes.filter((c) => c.isActive);
    const filtered = classes.filter((c) => c.academicYearId === activeYear.id && c.isActive);
    return filtered.length > 0 ? filtered : classes.filter((c) => c.isActive);
  }, [classes, activeYear]);

  const activeSubjects = useMemo(
    () => subjects.filter((s) => s.isActive).sort((a, b) => a.displayOrder - b.displayOrder),
    [subjects]
  );

  const filteredTeachers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return teachers.filter((t) => {
      if (statusFilter === 'active' && !t.isActive) return false;
      if (statusFilter === 'inactive' && t.isActive) return false;
      if (!q) return true;
      return (
        t.fullName.toLowerCase().includes(q) ||
        (t.teacherCode || '').toLowerCase().includes(q) ||
        t.assignments.some((a) => a.subjectName.toLowerCase().includes(q))
      );
    });
  }, [teachers, search, statusFilter]);

  const copyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      showToast('error', 'Gagal menyalin otomatis. Silakan salin manual.');
    }
  };

  const openCreateModal = () => {
    setEditing(null);
    setForm({
      fullName: '',
      title: '',
      teacherCode: '',
      gender: 'L',
      phone: '',
      isActive: true,
    });
    setFormOpen(true);
  };

  const openEditModal = (t: TeacherDTO) => {
    setEditing(t);
    setForm({
      fullName: t.fullName,
      title: t.title || '',
      teacherCode: t.teacherCode || '',
      gender: (t.gender || 'L') as GenderGroup,
      phone: t.phone || '',
      isActive: t.isActive,
    });
    setFormOpen(true);
  };

  const handleSaveTeacher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fullName.trim()) {
      showToast('error', 'Nama lengkap guru wajib diisi.');
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await apiRequest(`/teachers/${editing.id}`, {
          method: 'PUT',
          body: {
            fullName: form.fullName,
            title: form.title,
            teacherCode: form.teacherCode,
            gender: form.gender,
            phone: form.phone,
            isActive: form.isActive,
          },
        });
        showToast('success', 'Data guru berhasil diperbarui.');
      } else {
        await apiRequest('/teachers', {
          method: 'POST',
          body: {
            fullName: form.fullName,
            title: form.title,
            teacherCode: form.teacherCode,
            gender: form.gender,
            phone: form.phone,
            isActive: form.isActive,
          },
        });
        showToast(
          'success',
          'Guru baru ditambahkan. Buat Kode Aktivasi agar guru dapat membuat PIN sendiri.'
        );
      }
      setFormOpen(false);
      await loadTeachers();
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan data guru.');
    } finally {
      setSaving(false);
    }
  };

  // --- ACTIVATION CODES, RESET PIN, TEMP PIN, REVOKE SESSIONS ---
  const handleGenerateSingleCode = async (t: TeacherDTO) => {
    try {
      const res = await apiRequest<{ code: string; expiresAt: string }>(
        `/teachers/${t.id}/activation-code`,
        { method: 'POST', body: { expiresInHours: 168 } }
      );
      setCodeModalTitle(`Kode Aktivasi — ${t.fullName}`);
      setCodeModalItems([
        {
          teacherId: t.id,
          teacherName: t.fullName,
          teacherCode: t.teacherCode || '-',
          code: res.code,
          expiresAt: res.expiresAt,
        },
      ]);
      await loadTeachers();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal membuat kode aktivasi.');
    }
  };

  const handleGenerateBulkCodes = async () => {
    try {
      const res = await apiRequest<{ count: number; items: IssuedCodeItem[] }>(
        '/teachers/activation-codes/bulk',
        { method: 'POST', body: { onlyWithoutPin: true, expiresInHours: 168 } }
      );
      if (res.count === 0) {
        showToast('success', 'Semua guru aktif sudah memiliki PIN pribadi.');
        return;
      }
      setCodeModalTitle(`Kode Aktivasi Massal (${res.count} Guru)`);
      setCodeModalItems(res.items);
      await loadTeachers();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal membuat kode aktivasi massal.');
    }
  };

  const handleResetPin = async (t: TeacherDTO) => {
    try {
      const res = await apiRequest<{ code?: string; expiresAt?: string }>(
        `/teachers/${t.id}/reset-pin`,
        { method: 'POST', body: { generateActivationCode: true } }
      );
      showToast(
        'success',
        `PIN ${t.fullName} telah direset dan semua sesi perangkat dikeluarkan.`
      );
      if (res.code) {
        setCodeModalTitle(`Reset PIN & Kode Aktivasi Baru — ${t.fullName}`);
        setCodeModalItems([
          {
            teacherId: t.id,
            teacherName: t.fullName,
            teacherCode: t.teacherCode || '-',
            code: res.code,
            expiresAt: res.expiresAt || '',
          },
        ]);
      }
      await loadTeachers();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal mereset PIN guru.');
    }
  };

  const handleSetTempPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tempPinTeacher) return;
    try {
      const res = await apiRequest<{ tempPin: string }>(
        `/teachers/${tempPinTeacher.id}/temp-pin`,
        { method: 'POST', body: { tempPin: tempPinInput.trim() || undefined } }
      );
      setTempPinResult(res.tempPin);
      showToast(
        'success',
        `PIN Sementara untuk ${tempPinTeacher.fullName} aktif. Guru wajib menggantinya saat login.`
      );
      await loadTeachers();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal membuat PIN sementara.');
    }
  };

  const handleRevokeSessions = async (t: TeacherDTO) => {
    try {
      await apiRequest(`/teachers/${t.id}/revoke-sessions`, { method: 'POST' });
      showToast('success', `Semua sesi perangkat ${t.fullName} berhasil dikeluarkan.`);
      await loadTeachers();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal mengeluarkan sesi perangkat.');
    }
  };

  // --- ASSIGNMENTS ---
  const openAssignmentModal = (t: TeacherDTO) => {
    setAssignTeacher(t);
    const pairs = new Set<string>();
    for (const a of t.assignments) pairs.add(`${a.classId}:${a.subjectId}`);
    setSelectedPairs(pairs);
    const hr = t.homeroomClasses.find((h) => activeYearClasses.some((c) => c.id === h.classId));
    setSelectedHomeroomClassId(hr ? String(hr.classId) : '');
  };

  const togglePair = (classId: number, subjectId: number) => {
    const key = `${classId}:${subjectId}`;
    setSelectedPairs((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAllSubjectsForClass = (classId: number) => {
    const allKeys = activeSubjects.map((s) => `${classId}:${s.id}`);
    const allSelected = allKeys.every((k) => selectedPairs.has(k));
    setSelectedPairs((prev) => {
      const next = new Set(prev);
      for (const k of allKeys) {
        if (allSelected) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  };

  const handleSaveAssignments = async () => {
    if (!assignTeacher) return;
    setSavingAssign(true);
    try {
      const assignments = Array.from(selectedPairs).map((k) => {
        const [classId, subjectId] = k.split(':').map(Number);
        return { classId, subjectId };
      });
      await apiRequest(`/teachers/${assignTeacher.id}/assignments`, {
        method: 'PUT',
        body: {
          academicYearId: activeYear?.id,
          assignments,
          homeroomClassId: selectedHomeroomClassId ? Number(selectedHomeroomClassId) : null,
        },
      });
      showToast('success', `Penugasan ${assignTeacher.fullName} berhasil disimpan.`);
      setAssignTeacher(null);
      await loadTeachers();
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan penugasan guru.');
    } finally {
      setSavingAssign(false);
    }
  };

  // --- EXCEL IMPORT (TEACHERS OR ASSIGNMENTS) ---
  const handleExcelPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !importMode) return;
    try {
      const parsed = await parseExcelForImport(file, importMode);
      setParsedExcel(parsed);
      setColMap(parsed.suggestedMapping);
      setImportResult(null);
    } catch (err) {
      setParsedExcel(null);
      setImportResult(null);
      showToast(
        'error',
        err instanceof Error ? err.message : 'File Excel tidak dapat dibaca.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleRunImport = async () => {
    if (!parsedExcel || parsedExcel.rows.length === 0 || !importMode) return;
    setImporting(true);
    try {
      if (importMode === 'teachers') {
        const rows = parsedExcel.rows.map((r) => ({
          fullName: colMap.fullName ? r[colMap.fullName] : '',
          teacherCode: colMap.teacherCode ? r[colMap.teacherCode] : '',
          gender: colMap.gender ? r[colMap.gender] : 'L',
          phone: colMap.phone ? r[colMap.phone] : '',
          isActive: colMap.isActive ? r[colMap.isActive] : 'Aktif',
          title: colMap.title ? r[colMap.title] : '',
        }));
        const res = await apiRequest<{
          imported: number;
          updated: number;
          skipped: number;
          failed: number;
          errors: Array<{ row: number; message: string }>;
        }>('/teachers/import', {
          method: 'POST',
          body: { rows, duplicateMode },
        });
        setImportResult(res);
        showToast(
          'success',
          `Impor Guru selesai: ${res.imported} baru, ${res.updated} diperbarui (PIN guru lama tetap aman).`
        );
      } else {
        const rows = parsedExcel.rows.map((r) => ({
          teacherCode: colMap.teacherCode ? r[colMap.teacherCode] : '',
          teacherName: colMap.teacherName ? r[colMap.teacherName] : '',
          subjectName: colMap.subjectName ? r[colMap.subjectName] : '',
          className: colMap.className ? r[colMap.className] : '',
          genderGroup: colMap.genderGroup ? r[colMap.genderGroup] : 'L',
          isHomeroom: colMap.isHomeroom ? r[colMap.isHomeroom] : '',
        }));
        const res = await apiRequest<{
          imported: number;
          homeroomsSet: number;
          failed: number;
          errors: Array<{ row: number; message: string }>;
        }>('/teachers/assignments/import', {
          method: 'POST',
          body: { rows, academicYearId: activeYear?.id },
        });
        setImportResult(res);
        showToast(
          'success',
          `Penugasan selesai: ${res.imported} mapel kelas + ${res.homeroomsSet} wali kelas diterapkan.`
        );
      }
      await loadTeachers();
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal mengimpor Excel.');
    } finally {
      setImporting(false);
    }
  };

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

      {/* Header & Actions */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold font-display text-[#111815]">
              Data Ustadz & Ustadzah
            </h2>
            <p className="text-xs text-[#55665F] mt-0.5">
              Guru tidak perlu email atau password dari Admin. Buat Kode Aktivasi agar guru membuat PIN sendiri.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="h-10 px-3.5 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825] flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Guru
                </button>
                <button
                  type="button"
                  onClick={handleGenerateBulkCodes}
                  className="h-10 px-3.5 rounded-xl bg-[#FBF6E8] border border-[#B88B22]/40 text-[#7D5B0B] text-xs font-semibold hover:bg-[#F5EBD0] flex items-center gap-1.5"
                >
                  <KeyRound className="w-4 h-4" />
                  Kode Aktivasi Massal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setParsedExcel(null);
                    setImportResult(null);
                    setImportMode('teachers');
                  }}
                  className="h-10 px-3.5 rounded-xl border border-[#0B4F35] text-[#0B4F35] text-xs font-semibold hover:bg-[#EBF4F0] flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4" />
                  Impor Guru
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setParsedExcel(null);
                    setImportResult(null);
                    setImportMode('assignments');
                  }}
                  className="h-10 px-3.5 rounded-xl border border-[#CBD5D0] text-[#111815] text-xs font-semibold hover:bg-[#F6F8F7] flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4 text-[#0B4F35]" />
                  Impor Penugasan
                </button>
              </>
            )}
          </div>
        </div>

        {/* Templates + Export + Search */}
        <div className="pt-3 border-t border-[#EEF2F0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadTeacherTemplateXlsx()}
              className="h-9 px-3 rounded-lg border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#B88B22]" />
              Template Guru (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => downloadAssignmentTemplateXlsx()}
              className="h-9 px-3 rounded-lg border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#0B4F35]" />
              Template Penugasan (.xlsx)
            </button>
            <button
              type="button"
              onClick={() => exportTeachersToExcel(filteredTeachers)}
              className="h-9 px-3 rounded-lg border border-[#CBD5D0] text-xs font-semibold text-[#55665F] hover:bg-[#F6F8F7] flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor Daftar Guru
            </button>
          </div>

          <div className="flex items-center gap-2 flex-1 sm:flex-initial">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-4 h-4 text-[#55665F] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama guru atau kode..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#CBD5D0] bg-[#FAFBF9] text-xs focus:outline-none focus:border-[#0B4F35]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')}
              className="h-9 px-2.5 rounded-lg border border-[#CBD5D0] bg-white text-xs"
            >
              <option value="active">Aktif</option>
              <option value="inactive">Nonaktif</option>
              <option value="all">Semua</option>
            </select>
          </div>
        </div>
      </div>

      {/* Teachers Table */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#55665F]">Memuat data guru...</div>
        ) : filteredTeachers.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-[#111815]">Belum ada data guru.</p>
            <p className="text-xs text-[#55665F]">
              Unduh Template Guru (.xlsx) lalu impor melalui tombol Impor Guru di atas.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E5] bg-[#F7FAF8] text-xs font-semibold text-[#55665F]">
                  <th className="py-3.5 px-4">Nama Guru & Kode</th>
                  <th className="py-3.5 px-4">Status Akun & PIN</th>
                  <th className="py-3.5 px-4">Wali Kelas</th>
                  <th className="py-3.5 px-4">Mapel Diampu</th>
                  <th className="py-3.5 px-4 text-right">Kelola Akses & Penugasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {filteredTeachers.map((t) => {
                  const uniqueSubjs = Array.from(new Set(t.assignments.map((a) => a.subjectName)));
                  const badge = STATUS_BADGE[t.accountStatus || 'belum_aktivasi'];
                  return (
                    <tr key={t.id} className="hover:bg-[#FAFBF9]">
                      <td className="py-3.5 px-4 align-top">
                        <p className="font-semibold text-[#111815]">
                          {t.fullName}
                          {t.title ? `, ${t.title}` : ''}
                        </p>
                        <p className="text-xs text-[#55665F] mt-0.5 font-mono-num">
                          {t.teacherCode || '-'} · {t.gender === 'P' ? 'Perempuan' : 'Laki-laki'}
                          {t.phone ? ` · ${t.phone}` : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 align-top space-y-1">
                        <span
                          className={`inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-md ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                        {t.mustChangePin && (
                          <p className="text-[11px] text-amber-800 font-medium">
                            Wajib ganti PIN sementara
                          </p>
                        )}
                        <p className="text-[11px] text-[#55665F]">
                          {t.activeSessionCount > 0
                            ? `${t.activeSessionCount} perangkat aktif`
                            : 'Belum ada perangkat aktif'}
                          {t.lastLoginAt
                            ? ` · Login ${new Date(t.lastLoginAt).toLocaleDateString('id-ID')}`
                            : ''}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 align-top text-xs text-[#111815]">
                        {t.homeroomClasses.length > 0 ? (
                          <span className="font-semibold text-[#0B4F35]">
                            {t.homeroomClasses.map((h) => h.className).join(', ')}
                          </span>
                        ) : (
                          <span className="text-[#55665F]">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top">
                        {t.assignments.length === 0 ? (
                          <span className="text-xs text-[#55665F]">Belum ditugaskan</span>
                        ) : (
                          <div>
                            <p className="text-xs font-medium text-[#111815]">
                              {uniqueSubjs.slice(0, 3).join(', ')}
                              {uniqueSubjs.length > 3 ? ` (+${uniqueSubjs.length - 3})` : ''}
                            </p>
                            <p className="text-[11px] font-mono-num text-[#55665F] mt-0.5">
                              {t.assignments.length} slot kelas × mapel
                            </p>
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 align-top text-right">
                        {isAdmin && (
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleGenerateSingleCode(t)}
                              title="Buat Kode Aktivasi Sekali Pakai"
                              className="h-8 px-2.5 rounded-lg bg-[#FBF6E8] border border-[#B88B22]/40 text-[#7D5B0B] text-xs font-semibold hover:bg-[#F5EBD0] inline-flex items-center gap-1"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                              Aktivasi
                            </button>
                            <button
                              type="button"
                              onClick={() => openAssignmentModal(t)}
                              className="h-8 px-2.5 rounded-lg border border-[#0B4F35]/30 bg-[#EBF4F0] text-[#0B4F35] text-xs font-semibold hover:bg-[#DCECE5] inline-flex items-center gap-1"
                            >
                              <BookOpenCheck className="w-3.5 h-3.5" />
                              Tugas
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setTempPinTeacher(t);
                                setTempPinInput('');
                                setTempPinResult(null);
                              }}
                              title="Buat PIN Sementara (wajib diganti guru)"
                              className="h-8 px-2.5 rounded-lg border border-[#CBD5D0] bg-white text-[#111815] text-xs font-semibold hover:bg-[#F6F8F7] inline-flex items-center gap-1"
                            >
                              <ShieldAlert className="w-3.5 h-3.5 text-[#55665F]" />
                              PIN Sem.
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResetPin(t)}
                              title="Reset PIN & Keluarkan Semua Perangkat"
                              className="h-8 px-2 rounded-lg border border-[#CBD5D0] bg-white text-[#55665F] hover:text-red-700 hover:border-red-200 inline-flex items-center"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                            </button>
                            {t.activeSessionCount > 0 && (
                              <button
                                type="button"
                                onClick={() => handleRevokeSessions(t)}
                                title="Keluarkan semua perangkat guru ini"
                                className="h-8 px-2 rounded-lg border border-red-200 bg-red-50 text-red-700 inline-flex items-center"
                              >
                                <LogOut className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(t)}
                              title="Edit Profil Guru"
                              className="h-8 px-2 rounded-lg border border-[#CBD5D0] bg-white text-[#111815] inline-flex items-center"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Add/Edit Teacher (Simplified — no email/password needed!) */}
      {formOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-lg">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                {editing ? 'Edit Data Guru' : 'Tambah Ustadz / Ustadzah Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveTeacher} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Nama Guru *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    placeholder="Contoh: Ust. Abdullah Rahman"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">Gelar</label>
                  <input
                    type="text"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    placeholder="Lc. / S.Pd."
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Kode Guru
                  </label>
                  <input
                    type="text"
                    value={form.teacherCode}
                    onChange={(e) => setForm({ ...form, teacherCode: e.target.value })}
                    placeholder="GR-001"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Jenis Kelamin
                  </label>
                  <select
                    value={form.gender}
                    onChange={(e) => setForm({ ...form, gender: e.target.value as GenderGroup })}
                    className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm bg-white"
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Nomor HP
                  </label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="08..."
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="w-4 h-4 accent-[#0B4F35]"
                />
                <span className="text-sm text-[#111815]">Status guru aktif (dapat masuk & mengisi nilai)</span>
              </label>

              <div className="pt-3 border-t border-[#EEF2F0] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="h-11 px-4 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-11 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold disabled:opacity-50"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Guru'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Activation Codes Display (Copy for WhatsApp) */}
      {codeModalItems.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">{codeModalTitle}</h3>
                <p className="text-xs text-[#55665F]">
                  Kode hanya tampil sekali ini saja dan berlaku 7 hari. Bagikan ke guru lewat WhatsApp.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCodeModalItems([])}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-2.5 flex-1">
              {codeModalItems.map((item) => {
                const waText = `Assalamu'alaikum ${item.teacherName}.\nSilakan buka aplikasi E-RAPOR PQPS, pilih "Masuk sebagai Guru", pilih nama Anda, lalu masukkan Kode Aktivasi: ${item.code} untuk membuat PIN pribadi Anda.`;
                return (
                  <div
                    key={item.teacherId}
                    className="p-3.5 rounded-xl bg-[#FAFBF9] border border-[#E2E8E5] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#111815] truncate">{item.teacherName}</p>
                      <p className="text-base font-mono-num font-bold text-[#0B4F35] tracking-wider mt-0.5">
                        {item.code}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(waText, `wa-${item.teacherId}`)}
                      className="h-9 px-3 rounded-lg bg-[#0B4F35] text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                    >
                      {copiedId === `wa-${item.teacherId}` ? (
                        <>
                          <Check className="w-3.5 h-3.5" /> Tersalin
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" /> Salin Pesan WA
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="px-6 py-4 border-t border-[#E2E8E5] flex items-center justify-between gap-2">
              {codeModalItems.length > 1 ? (
                <button
                  type="button"
                  onClick={() => {
                    const all = codeModalItems
                      .map((it) => `${it.teacherName} (${it.teacherCode}): ${it.code}`)
                      .join('\n');
                    copyText(all, 'all-codes');
                  }}
                  className="h-10 px-4 rounded-xl border border-[#0B4F35] text-[#0B4F35] text-xs font-semibold flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedId === 'all-codes' ? 'Semua Tersalin!' : 'Salin Semua Daftar'}
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setCodeModalItems([])}
                className="h-10 px-5 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Temporary PIN */}
      {tempPinTeacher && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-sm">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                PIN Sementara — {tempPinTeacher.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setTempPinTeacher(null)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {tempPinResult ? (
                <div className="space-y-3 text-center">
                  <p className="text-xs text-[#55665F]">
                    Berikan PIN Sementara berikut kepada guru. Saat masuk pertama kali, aplikasi akan
                    mewajibkan guru menggantinya dengan PIN pribadi:
                  </p>
                  <div className="p-4 rounded-xl bg-[#EBF4F0] font-mono-num text-2xl font-bold text-[#0B4F35] tracking-widest">
                    {tempPinResult}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        `Assalamu'alaikum ${tempPinTeacher.fullName}. PIN Sementara E-RAPOR PQPS Anda adalah: ${tempPinResult}. Setelah masuk, silakan langsung ganti dengan PIN pribadi Anda.`,
                        'temp-pin'
                      )
                    }
                    className="w-full h-10 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold"
                  >
                    {copiedId === 'temp-pin' ? 'Pesan Tersalin!' : 'Salin Pesan WhatsApp'}
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSetTempPin} className="space-y-3.5">
                  <p className="text-xs text-[#55665F]">
                    Kosongkan kolom untuk membuat 6 digit acak otomatis, atau isi PIN sementara minimal
                    6 karakter.
                  </p>
                  <input
                    type="text"
                    placeholder="Kosongkan = 6 angka acak otomatis"
                    value={tempPinInput}
                    onChange={(e) => setTempPinInput(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setTempPinTeacher(null)}
                      className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-xs font-semibold"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold"
                    >
                      Buat PIN Sementara
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Teacher Assignment Modal */}
      {assignTeacher && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-3xl max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">
                  Penugasan Mengajar & Wali Kelas
                </h3>
                <p className="text-xs text-[#55665F] mt-0.5">
                  {assignTeacher.fullName} · Tahun Ajaran {activeYear?.name || '-'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignTeacher(null)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 flex-1">
              <div className="p-4 rounded-xl bg-[#F7FAF8] border border-[#E2E8E5]">
                <label className="block text-xs font-semibold text-[#111815] mb-1.5 flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-[#0B4F35]" />
                  Wali Kelas (akses ranking, catatan, kenaikan kelas & finalisasi otomatis aktif)
                </label>
                <select
                  value={selectedHomeroomClassId}
                  onChange={(e) => setSelectedHomeroomClassId(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] bg-white text-sm"
                >
                  <option value="">Bukan Wali Kelas</option>
                  {activeYearClasses.map((c) => (
                    <option key={c.id} value={String(c.id)}>
                      Wali Kelas {c.name} ({c.genderGroup === 'P' ? 'Perempuan' : 'Laki-laki'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <p className="text-xs font-semibold text-[#111815] mb-3">
                  Mata Pelajaran per Kelas ({selectedPairs.size} slot dipilih)
                </p>
                {activeYearClasses.length === 0 ? (
                  <p className="text-xs text-[#55665F]">
                    Belum ada kelas aktif. Impor Data Santri terlebih dahulu agar kelas terbentuk otomatis.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {activeYearClasses.map((cls) => (
                      <div key={cls.id} className="border border-[#E2E8E5] rounded-xl p-4">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-sm font-bold text-[#111815]">
                            {cls.name} ·{' '}
                            <span className="text-[#0B4F35]">
                              {cls.genderGroup === 'P' ? 'Perempuan' : 'Laki-laki'}
                            </span>
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleAllSubjectsForClass(cls.id)}
                            className="text-xs font-semibold text-[#0B4F35] hover:underline"
                          >
                            Pilih / Batal Semua Mapel
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                          {activeSubjects.map((s) => {
                            const checked = selectedPairs.has(`${cls.id}:${s.id}`);
                            return (
                              <label
                                key={s.id}
                                className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                                  checked
                                    ? 'bg-[#EBF4F0] border-[#0B4F35] text-[#0B4F35] font-semibold'
                                    : 'bg-white border-[#E2E8E5] text-[#111815]'
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => togglePair(cls.id, s.id)}
                                  className="w-4 h-4 accent-[#0B4F35]"
                                />
                                <span className="truncate">{s.name}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#E2E8E5] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAssignTeacher(null)}
                className="h-11 px-4 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={savingAssign}
                onClick={handleSaveAssignments}
                className="h-11 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold disabled:opacity-50"
              >
                {savingAssign ? 'Menyimpan...' : 'Simpan Penugasan'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Excel Import Modal (Teachers or Assignments) */}
      {importMode && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                {importMode === 'teachers'
                  ? 'Impor Data Guru dari Excel'
                  : 'Impor Penugasan Guru & Wali Kelas dari Excel'}
              </h3>
              <button
                type="button"
                onClick={() => setImportMode(null)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[#F7FAF8] border border-[#E2E8E5]">
                <p className="text-xs text-[#55665F]">
                  {importMode === 'teachers'
                    ? 'Tanpa kolom email atau password. Impor ulang guru tidak menghapus PIN guru yang sudah aktif.'
                    : 'Pastikan Data Guru & Kelas sudah tersedia sebelum mengimpor penugasan.'}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    importMode === 'teachers'
                      ? downloadTeacherTemplateXlsx()
                      : downloadAssignmentTemplateXlsx()
                  }
                  className="h-9 px-3 rounded-lg bg-white border border-[#0B4F35] text-[#0B4F35] text-xs font-semibold flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Unduh Template
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Pilih File Excel (.xlsx / .xls)
                  </label>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleExcelPick}
                    className="w-full text-xs"
                  />
                </div>
                {importMode === 'teachers' && (
                  <div>
                    <label className="block text-xs font-semibold text-[#111815] mb-1">
                      Jika Kode/Nama Guru Sudah Ada
                    </label>
                    <select
                      value={duplicateMode}
                      onChange={(e) => setDuplicateMode(e.target.value as 'skip' | 'update')}
                      className="w-full h-10 px-3 rounded-xl border border-[#CBD5D0] text-xs bg-white"
                    >
                      <option value="update">Perbarui Data (PIN tetap aman)</option>
                      <option value="skip">Lewati Duplikat</option>
                    </select>
                  </div>
                )}
              </div>

              {parsedExcel && (
                <>
                  <p className="text-xs text-[#55665F]">
                    Sheet dibaca: <strong className="text-[#111815]">{parsedExcel.sheetName}</strong>{' '}
                    ({parsedExcel.rows.length} baris data)
                  </p>
                  <div className="max-h-48 overflow-auto border border-[#E2E8E5] rounded-xl">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#F7FAF8] border-b border-[#E2E8E5]">
                        <tr>
                          {parsedExcel.headers.slice(0, 6).map((h) => (
                            <th key={h} className="py-2 px-3 font-semibold text-[#55665F]">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEF2F0]">
                        {parsedExcel.rows.slice(0, 6).map((row, i) => (
                          <tr key={i}>
                            {parsedExcel.headers.slice(0, 6).map((h) => (
                              <td key={h} className="py-2 px-3 text-[#111815]">
                                {row[h]}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {importResult && (
                <div className="p-4 rounded-xl bg-[#EBF4F0] border border-[#0B4F35]/30 text-xs text-[#0B4F35] space-y-1">
                  <p className="font-bold">
                    Hasil Impor: {importResult.imported} berhasil
                    {importResult.updated !== undefined ? ` · ${importResult.updated} diperbarui` : ''}
                    {importResult.skipped !== undefined ? ` · ${importResult.skipped} dilewati` : ''}
                    {importResult.homeroomsSet !== undefined
                      ? ` · ${importResult.homeroomsSet} wali kelas`
                      : ''}
                    {' · '}
                    {importResult.failed} gagal
                  </p>
                  {importResult.errors.slice(0, 8).map((er, i) => (
                    <p key={i} className="text-red-700">
                      Baris {er.row}: {er.message}
                    </p>
                  ))}
                </div>
              )}

              <div className="pt-3 border-t border-[#EEF2F0] flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setImportMode(null)}
                  className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-xs font-semibold"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={importing || !parsedExcel || parsedExcel.rows.length === 0}
                  onClick={handleRunImport}
                  className="h-10 px-5 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold disabled:opacity-50"
                >
                  {importing
                    ? 'Mengimpor...'
                    : `Proses Impor (${parsedExcel?.rows.length || 0})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
