import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import type { ParsedExcelImportResult } from '../lib/excelUtils.ts';
import { getGenderGroupShort } from '../shared/academic.ts';
import type {
  AcademicYearDTO,
  BulkDeletePreviewDTO,
  ClassDTO,
  GenderGroup,
  ImportPreviewDTO,
  SubjectDTO,
  TeacherAccountStatus,
  TeacherDTO,
} from '../shared/types.ts';
import { BulkActionModal } from './BulkActionModal.tsx';
import { ExcelDropzone } from './ExcelDropzone.tsx';
import {
  Archive,
  BookOpenCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit2,
  FileSpreadsheet,
  KeyRound,
  Lock,
  LockOpen,
  LogOut,
  Plus,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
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

interface BulkScopePayload {
  scope: 'selected' | 'filtered' | 'all';
  ids?: number[];
  statusFilter?: string;
  gender?: 'L' | 'P' | 'all';
  q?: string;
}

const STATUS_BADGE: Record<TeacherAccountStatus, { label: string; cls: string }> = {
  belum_aktivasi: {
    label: 'Belum Membuat PIN',
    cls: 'bg-amber-50 text-amber-800 border border-amber-200',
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
    label: 'Nonaktif',
    cls: 'bg-red-50 text-red-700 border border-red-200',
  },
};

export const TeachersView: React.FC<TeachersViewProps> = ({
  classes,
  subjects,
  activeYear,
  isAdmin,
  onDataMutated,
}) => {
  const [teachers, setTeachers] = useState<TeacherDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<
    'all' | 'aktif' | 'belum_membuat_pin' | 'dinonaktifkan'
  >('all');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Global Teacher PIN Activation Window
  const [activationOpen, setActivationOpen] = useState(true);
  const [togglingWindow, setTogglingWindow] = useState(false);

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Bulk selection state
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [selectAllFiltered, setSelectAllFiltered] = useState(false);

  // Bulk Action Modal
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkModalMode, setBulkModalMode] = useState<'delete' | 'archive'>('delete');
  const [bulkModalTitle, setBulkModalTitle] = useState('');
  const [bulkScopePayload, setBulkScopePayload] = useState<BulkScopePayload | null>(null);
  const [bulkPreview, setBulkPreview] = useState<BulkDeletePreviewDTO | null>(null);
  const [bulkLoadingPreview, setBulkLoadingPreview] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkError, setBulkError] = useState('');
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);

  // Reset PIN Confirm Modal (replaces any browser confirm dialog)
  const [resetPinTarget, setResetPinTarget] = useState<TeacherDTO | null>(null);
  const [resettingPin, setResettingPin] = useState(false);

  // Add / Edit Teacher modal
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

  // Excel import modal (teachers 3-mode OR assignments)
  const [importKind, setImportKind] = useState<'teachers' | 'assignments' | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [parsedExcel, setParsedExcel] = useState<ParsedExcelImportResult | null>(null);
  const [colMap, setColMap] = useState<Record<string, string>>({});
  const [teacherImportMode, setTeacherImportMode] = useState<'add' | 'update' | 'replace_active'>(
    'update'
  );
  const [importPreview, setImportPreview] = useState<ImportPreviewDTO | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    imported: number;
    updated?: number;
    skipped?: number;
    archived?: number;
    failed: number;
    homeroomsSet?: number;
    backupSnapshotId?: number | null;
    errors: Array<{ row: number; message: string }>;
  } | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 5000);
  };

  const loadTeachers = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [data, winRes] = await Promise.all([
        apiRequest<TeacherDTO[]>('/teachers'),
        isAdmin
          ? apiRequest<{ activationOpen: boolean }>('/teachers/activation-window').catch(() => ({
              activationOpen: true,
            }))
          : Promise.resolve({ activationOpen: true }),
      ]);
      setTeachers(data);
      setActivationOpen(winRes.activationOpen !== false);
      setSelectedIds(new Set());
      setSelectAllFiltered(false);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memuat data guru dari server.';
      setLoadError(msg);
      showToast('error', msg);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadTeachers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // Status counters
  const stats = useMemo(() => {
    let aktif = 0;
    let belumPin = 0;
    let nonaktif = 0;
    for (const t of teachers) {
      if (t.accountStatus === 'aktif') aktif++;
      else if (t.accountStatus === 'dinonaktifkan' || !t.isActive) nonaktif++;
      else belumPin++;
    }
    return { total: teachers.length, aktif, belumPin, nonaktif };
  }, [teachers]);

  const recentActivations = useMemo(() => {
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    return teachers
      .filter((t) => t.activatedAt && new Date(t.activatedAt).getTime() >= cutoff)
      .sort((a, b) => new Date(b.activatedAt!).getTime() - new Date(a.activatedAt!).getTime())
      .slice(0, 4);
  }, [teachers]);

  const filteredTeachers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return teachers.filter((t) => {
      const normalizedStatus =
        t.accountStatus === 'belum_aktivasi' ? 'belum_membuat_pin' : t.accountStatus;
      if (statusFilter !== 'all' && normalizedStatus !== statusFilter) return false;
      if (!q) return true;
      return (
        t.fullName.toLowerCase().includes(q) ||
        (t.teacherCode || '').toLowerCase().includes(q) ||
        (t.phone || '').toLowerCase().includes(q) ||
        t.assignments.some((a) => a.subjectName.toLowerCase().includes(q))
      );
    });
  }, [teachers, search, statusFilter]);

  useEffect(() => {
    setPage(1);
    setSelectedIds(new Set());
    setSelectAllFiltered(false);
  }, [search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredTeachers.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageTeachers = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredTeachers.slice(start, start + pageSize);
  }, [filteredTeachers, safePage, pageSize]);

  const allOnPageSelected =
    pageTeachers.length > 0 && pageTeachers.every((t) => selectAllFiltered || selectedIds.has(t.id));
  const effectiveSelectedCount = selectAllFiltered ? filteredTeachers.length : selectedIds.size;

  const toggleSelectRow = (id: number) => {
    if (selectAllFiltered) {
      const next = new Set(filteredTeachers.map((t) => t.id));
      next.delete(id);
      setSelectAllFiltered(false);
      setSelectedIds(next);
      return;
    }
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectPage = () => {
    if (allOnPageSelected) {
      if (selectAllFiltered) {
        setSelectAllFiltered(false);
        setSelectedIds(new Set());
      } else {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          for (const t of pageTeachers) next.delete(t.id);
          return next;
        });
      }
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const t of pageTeachers) next.add(t.id);
        return next;
      });
    }
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setSelectAllFiltered(false);
  };

  // --- GLOBAL & PER-TEACHER PIN ACTIVATION CONTROLS ---
  const handleToggleActivationWindow = async () => {
    setTogglingWindow(true);
    try {
      const nextOpen = !activationOpen;
      const res = await apiRequest<{ activationOpen: boolean; message: string }>(
        '/teachers/activation-window',
        { method: 'PUT', body: { activationOpen: nextOpen } }
      );
      setActivationOpen(res.activationOpen);
      showToast('success', res.message);
      onDataMutated();
    } catch (err) {
      showToast(
        'error',
        err instanceof ApiError ? err.message : 'Gagal mengubah status masa pembuatan PIN.'
      );
    } finally {
      setTogglingWindow(false);
    }
  };

  const handleToggleTeacherAllowPin = async (t: TeacherDTO) => {
    try {
      const nextAllow = !t.allowPinSetup;
      const res = await apiRequest<{ allowPinSetup: boolean; message: string }>(
        `/teachers/${t.id}/allow-pin-setup`,
        { method: 'POST', body: { allowPinSetup: nextAllow } }
      );
      showToast('success', res.message);
      await loadTeachers();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal mengubah izin buat PIN.');
    }
  };

  const handleConfirmResetPin = async () => {
    if (!resetPinTarget) return;
    setResettingPin(true);
    try {
      const res = await apiRequest<{ message: string }>(`/teachers/${resetPinTarget.id}/reset-pin`, {
        method: 'POST',
        body: {},
      });
      showToast(
        'success',
        res.message ||
          `PIN ${resetPinTarget.fullName} direset dan seluruh perangkat dikeluarkan. Guru dapat langsung membuat PIN baru.`
      );
      setResetPinTarget(null);
      await loadTeachers();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal mereset PIN guru.');
    } finally {
      setResettingPin(false);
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

  // --- BULK ARCHIVE & DELETE ---
  const openBulkAction = async (
    mode: 'delete' | 'archive',
    title: string,
    payload: BulkScopePayload
  ) => {
    setBulkMenuOpen(false);
    setBulkModalMode(mode);
    setBulkModalTitle(title);
    setBulkScopePayload(payload);
    setBulkPreview(null);
    setBulkError('');
    setBulkLoadingPreview(true);
    setBulkModalOpen(true);
    try {
      const preview = await apiRequest<BulkDeletePreviewDTO>('/teachers/bulk-preview', {
        method: 'POST',
        body: payload,
      });
      setBulkPreview(preview);
    } catch (err) {
      setBulkError(err instanceof ApiError ? err.message : 'Gagal menghitung dampak data guru.');
    } finally {
      setBulkLoadingPreview(false);
    }
  };

  const buildCurrentSelectionPayload = (): BulkScopePayload => {
    if (selectAllFiltered) {
      return {
        scope: 'filtered',
        statusFilter,
        q: search.trim() || undefined,
      };
    }
    return {
      scope: 'selected',
      ids: Array.from(selectedIds),
    };
  };

  const handleConfirmBulkArchive = async () => {
    if (!bulkScopePayload) return;
    setBulkSubmitting(true);
    setBulkError('');
    try {
      const res = await apiRequest<{ message: string }>('/teachers/bulk-archive', {
        method: 'POST',
        body: bulkScopePayload,
      });
      setBulkModalOpen(false);
      clearSelection();
      showToast('success', res.message);
      await loadTeachers();
      onDataMutated();
    } catch (err) {
      setBulkError(err instanceof ApiError ? err.message : 'Gagal mengarsipkan data guru.');
    } finally {
      setBulkSubmitting(false);
    }
  };

  const handleConfirmBulkDelete = async ({
    confirmPhrase,
    currentPassword,
  }: {
    confirmPhrase: string;
    currentPassword: string;
  }) => {
    if (!bulkScopePayload) return;
    setBulkSubmitting(true);
    setBulkError('');
    try {
      const res = await apiRequest<{ message: string }>('/teachers/bulk-delete', {
        method: 'POST',
        body: {
          ...bulkScopePayload,
          confirmPhrase,
          currentPassword,
        },
      });
      setBulkModalOpen(false);
      clearSelection();
      showToast('success', res.message);
      await loadTeachers();
      onDataMutated();
    } catch (err) {
      setBulkError(err instanceof ApiError ? err.message : 'Gagal menghapus data guru.');
    } finally {
      setBulkSubmitting(false);
    }
  };

  // --- ADD / EDIT TEACHER ---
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
          body: form,
        });
        showToast('success', 'Data guru berhasil diperbarui.');
      } else {
        await apiRequest('/teachers', {
          method: 'POST',
          body: form,
        });
        showToast(
          'success',
          'Guru baru ditambahkan. Guru dapat langsung memilih namanya di halaman login dan membuat PIN 6 digit sendiri.'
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

  // --- EXCEL IMPORT (TEACHERS 3-MODE OR ASSIGNMENTS) ---
  const buildMappedTeacherRows = (parsed: ParsedExcelImportResult, map: Record<string, string>) =>
    parsed.rows.map((r, idx) => ({
      rowNumber: idx + 2,
      fullName: map.fullName ? r[map.fullName] : '',
      teacherCode: map.teacherCode ? r[map.teacherCode] : '',
      gender: map.gender ? r[map.gender] : 'L',
      phone: map.phone ? r[map.phone] : '',
      isActive: map.isActive ? r[map.isActive] : 'Aktif',
      title: map.title ? r[map.title] : '',
    }));

  const handleFileFromDropzone = async (file: File) => {
    if (!importKind) return;
    try {
      setImportFile(file);
      const { parseExcelForImport } = await import('../lib/excelUtils.ts');
      const parsed = await parseExcelForImport(file, importKind);
      setParsedExcel(parsed);
      setColMap(parsed.suggestedMapping);
      setImportResult(null);
    } catch (err) {
      setParsedExcel(null);
      setImportPreview(null);
      setImportResult(null);
      showToast('error', err instanceof Error ? err.message : 'File Excel tidak dapat dibaca.');
    }
  };

  useEffect(() => {
    if (
      importKind !== 'teachers' ||
      !parsedExcel ||
      parsedExcel.rows.length === 0 ||
      !colMap.fullName
    ) {
      setImportPreview(null);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    const timer = setTimeout(async () => {
      try {
        const rows = buildMappedTeacherRows(parsedExcel, colMap);
        const res = await apiRequest<ImportPreviewDTO>('/teachers/import/preview', {
          method: 'POST',
          body: { rows, mode: teacherImportMode },
        });
        if (!cancelled) setImportPreview(res);
      } catch {
        if (!cancelled) setImportPreview(null);
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importKind, parsedExcel, colMap, teacherImportMode]);

  const handleRunImport = async () => {
    if (!parsedExcel || parsedExcel.rows.length === 0 || !importKind) return;
    setImporting(true);
    try {
      if (importKind === 'teachers') {
        const rows = buildMappedTeacherRows(parsedExcel, colMap);
        const res = await apiRequest<{
          imported: number;
          updated: number;
          skipped: number;
          archived: number;
          failed: number;
          backupSnapshotId?: number | null;
          errors: Array<{ row: number; message: string }>;
        }>('/teachers/import/execute', {
          method: 'POST',
          body: { rows, mode: teacherImportMode },
        });
        setImportResult(res);
        showToast(
          'success',
          `Impor Guru selesai: ${res.imported} baru, ${res.updated} diperbarui${
            res.archived ? `, ${res.archived} diarsipkan` : ''
          } (PIN guru lama & akun Admin tetap aman).`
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
    <div className="space-y-4 sm:space-y-5">
      {toast && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs sm:text-sm font-medium ${
            toast.type === 'success'
              ? 'bg-[#EBF4F0] border-[#0B4F35]/30 text-[#0B4F35]'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Admin Control Panel: Masa Pembuatan PIN Guru (Direct 6-Digit PIN, No WA Codes!) */}
      {isAdmin && (
        <div
          className={`rounded-2xl border p-4 sm:p-5 space-y-3 ${
            activationOpen
              ? 'bg-[#F3FAF6] border-[#0B4F35]/30'
              : 'bg-amber-50/70 border-amber-300'
          }`}
        >
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                  activationOpen
                    ? 'bg-[#0B4F35] text-white'
                    : 'bg-amber-700 text-white'
                }`}
              >
                {activationOpen ? <LockOpen className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#111815]">
                  Masa Pembuatan PIN Guru:{' '}
                  <span className={activationOpen ? 'text-[#0B4F35]' : 'text-amber-800'}>
                    {activationOpen ? 'SEDANG DIBUKA' : 'DITUTUP'}
                  </span>
                </h3>
                <p className="text-xs text-[#55665F] mt-0.5">
                  {activationOpen
                    ? 'Guru yang belum memiliki PIN dapat langsung memilih nama di halaman login dan membuat PIN 6 angka sendiri tanpa kode aktivasi.'
                    : 'Pembuatan PIN massal sedang ditutup. Guru yang sudah punya PIN tetap bisa masuk, atau buka izin khusus per guru di tabel.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={togglingWindow}
              onClick={handleToggleActivationWindow}
              className={`h-10 px-4 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 shrink-0 transition-colors disabled:opacity-50 ${
                activationOpen
                  ? 'bg-amber-700 hover:bg-amber-800 text-white'
                  : 'bg-[#0B4F35] hover:bg-[#073825] text-white'
              }`}
            >
              {activationOpen ? (
                <>
                  <Lock className="w-4 h-4" />
                  {togglingWindow ? 'Menyimpan...' : 'Tutup Masa Pembuatan PIN'}
                </>
              ) : (
                <>
                  <LockOpen className="w-4 h-4" />
                  {togglingWindow ? 'Menyimpan...' : 'Buka Masa Pembuatan PIN'}
                </>
              )}
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 pt-1">
            <button
              type="button"
              onClick={() => setStatusFilter('aktif')}
              className={`p-2.5 rounded-xl border text-left transition-colors ${
                statusFilter === 'aktif'
                  ? 'bg-white border-[#0B4F35] ring-1 ring-[#0B4F35]'
                  : 'bg-white/80 border-[#E2E8E5] hover:bg-white'
              }`}
            >
              <p className="text-[11px] text-[#55665F]">Sudah Punya PIN</p>
              <p className="text-lg font-bold text-[#0B4F35]">{stats.aktif}</p>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('belum_membuat_pin')}
              className={`p-2.5 rounded-xl border text-left transition-colors ${
                statusFilter === 'belum_membuat_pin'
                  ? 'bg-white border-amber-600 ring-1 ring-amber-600'
                  : 'bg-white/80 border-[#E2E8E5] hover:bg-white'
              }`}
            >
              <p className="text-[11px] text-amber-800">Belum Membuat PIN</p>
              <p className="text-lg font-bold text-amber-900">{stats.belumPin}</p>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('dinonaktifkan')}
              className={`p-2.5 rounded-xl border text-left transition-colors ${
                statusFilter === 'dinonaktifkan'
                  ? 'bg-white border-red-500 ring-1 ring-red-500'
                  : 'bg-white/80 border-[#E2E8E5] hover:bg-white'
              }`}
            >
              <p className="text-[11px] text-[#55665F]">Nonaktif / Arsip</p>
              <p className="text-lg font-bold text-[#111815]">{stats.nonaktif}</p>
            </button>
          </div>

          {recentActivations.length > 0 && (
            <div className="pt-2 border-t border-[#0B4F35]/15 flex flex-wrap items-center gap-2 text-[11px] text-[#0B4F35]">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span className="font-bold">Aktivasi PIN terbaru:</span>
              {recentActivations.map((r) => (
                <span
                  key={r.id}
                  className="px-2 py-0.5 rounded-md bg-white border border-[#0B4F35]/20 text-[#111815]"
                >
                  {r.fullName} ({new Date(r.activatedAt!).toLocaleDateString('id-ID')})
                </span>
              ))}
            </div>
          )}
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
              Guru cukup memilih nama dan membuat PIN 6 angka sendiri tanpa email. Mendukung impor 3 mode & hapus massal aman.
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
                  onClick={() => {
                    setImportFile(null);
                    setParsedExcel(null);
                    setImportPreview(null);
                    setImportResult(null);
                    setTeacherImportMode('update');
                    setImportKind('teachers');
                  }}
                  className="h-10 px-3.5 rounded-xl border border-[#0B4F35] text-[#0B4F35] text-xs font-semibold hover:bg-[#EBF4F0] flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4" />
                  Impor Guru
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportFile(null);
                    setParsedExcel(null);
                    setImportPreview(null);
                    setImportResult(null);
                    setImportKind('assignments');
                  }}
                  className="h-10 px-3.5 rounded-xl border border-[#CBD5D0] text-[#111815] text-xs font-semibold hover:bg-[#F6F8F7] flex items-center gap-1.5"
                >
                  <Upload className="w-4 h-4 text-[#0B4F35]" />
                  Impor Penugasan
                </button>
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setBulkMenuOpen((v) => !v)}
                    className="h-10 px-3.5 rounded-xl border border-red-200 bg-red-50/70 text-red-700 text-xs font-semibold hover:bg-red-100 flex items-center gap-1.5"
                  >
                    <Trash2 className="w-4 h-4" />
                    Hapus Semua...
                  </button>
                  {bulkMenuOpen && (
                    <div className="absolute right-0 mt-1.5 w-64 bg-white border border-[#E2E8E5] rounded-xl shadow-lg py-1.5 z-30 text-xs">
                      <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#55665F] border-b border-[#EEF2F0]">
                        Hapus Massal Guru (Admin Aman)
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          openBulkAction('delete', 'Hapus Semua Guru di Filter Saat Ini', {
                            scope: 'filtered',
                            statusFilter,
                            q: search.trim() || undefined,
                          })
                        }
                        className="w-full text-left px-3 py-2 hover:bg-red-50 text-[#111815] font-medium"
                      >
                        Hapus Hasil Filter Saat Ini ({filteredTeachers.length})
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          openBulkAction('delete', 'Hapus Seluruh Data Guru (Kecuali Admin)', {
                            scope: 'all',
                          })
                        }
                        className="w-full text-left px-3 py-2 hover:bg-red-50 text-red-700 font-bold"
                      >
                        Hapus Seluruh Guru ({teachers.length})
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Templates + Export + Search */}
        <div className="pt-3 border-t border-[#EEF2F0] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                const { downloadTeacherTemplateXlsx } = await import('../lib/excelTemplates.ts');
                await downloadTeacherTemplateXlsx();
              }}
              className="h-9 px-3 rounded-lg border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#B88B22]" />
              Template Guru (.xlsx)
            </button>
            <button
              type="button"
              onClick={async () => {
                const { downloadAssignmentTemplateXlsx } = await import('../lib/excelTemplates.ts');
                await downloadAssignmentTemplateXlsx();
              }}
              className="h-9 px-3 rounded-lg border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#0B4F35]" />
              Template Penugasan (.xlsx)
            </button>
            <button
              type="button"
              onClick={async () => {
                const { exportTeachersToExcel } = await import('../lib/excelUtils.ts');
                exportTeachersToExcel(filteredTeachers);
              }}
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
                placeholder="Cari nama guru, kode, atau mapel..."
                className="w-full h-9 pl-9 pr-3 rounded-lg border border-[#CBD5D0] bg-[#FAFBF9] text-xs focus:outline-none focus:border-[#0B4F35]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(
                  e.target.value as 'all' | 'aktif' | 'belum_membuat_pin' | 'dinonaktifkan'
                )
              }
              className="h-9 px-2.5 rounded-lg border border-[#CBD5D0] bg-white text-xs"
            >
              <option value="all">Semua Status ({stats.total})</option>
              <option value="aktif">Aktif / Punya PIN ({stats.aktif})</option>
              <option value="belum_membuat_pin">Belum Membuat PIN ({stats.belumPin})</option>
              <option value="dinonaktifkan">Nonaktif / Arsip ({stats.nonaktif})</option>
            </select>
          </div>
        </div>
      </div>

      {/* Bulk Selection Action Bar */}
      {isAdmin && effectiveSelectedCount > 0 && (
        <div className="bg-[#0B4F35] text-white rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="space-y-1">
            <p className="text-xs sm:text-sm font-bold">
              {selectAllFiltered
                ? `Seluruh ${filteredTeachers.length} guru sesuai filter terpilih`
                : `${effectiveSelectedCount} guru terpilih`}
            </p>
            {!selectAllFiltered &&
              allOnPageSelected &&
              filteredTeachers.length > pageTeachers.length && (
                <button
                  type="button"
                  onClick={() => setSelectAllFiltered(true)}
                  className="text-xs underline text-emerald-100 hover:text-white font-semibold"
                >
                  Pilih seluruh {filteredTeachers.length} guru sesuai filter (bukan hanya halaman ini)
                </button>
              )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                openBulkAction(
                  'archive',
                  `Arsipkan ${effectiveSelectedCount} Guru Terpilih`,
                  buildCurrentSelectionPayload()
                )
              }
              className="h-9 px-3.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Archive className="w-3.5 h-3.5" />
              Arsipkan Terpilih
            </button>
            <button
              type="button"
              onClick={() =>
                openBulkAction(
                  'delete',
                  `Hapus ${effectiveSelectedCount} Guru Terpilih`,
                  buildCurrentSelectionPayload()
                )
              }
              className="h-9 px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Hapus Terpilih
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="h-9 px-3 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold"
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {/* Teachers Table */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-[#55665F]">Memuat data guru...</div>
        ) : loadError ? (
          <div className="p-10 text-center space-y-2.5">
            <p className="text-sm font-bold text-red-700">Gagal memuat data guru</p>
            <p className="text-xs text-red-600 max-w-md mx-auto">{loadError}</p>
            <button
              type="button"
              onClick={() => loadTeachers()}
              className="h-9 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825]"
            >
              Coba Muat Ulang
            </button>
          </div>
        ) : pageTeachers.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-[#111815]">
              Tidak ada data guru pada filter ini.
            </p>
            <p className="text-xs text-[#55665F]">
              Unduh Template Guru (.xlsx) lalu impor melalui tombol Impor Guru di atas.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E5] bg-[#F7FAF8] text-xs font-semibold text-[#55665F]">
                  {isAdmin && (
                    <th className="py-3.5 pl-4 pr-2 w-10">
                      <input
                        type="checkbox"
                        aria-label="Pilih semua guru di halaman ini"
                        checked={allOnPageSelected}
                        onChange={toggleSelectPage}
                        className="w-4 h-4 accent-[#0B4F35] cursor-pointer"
                      />
                    </th>
                  )}
                  <th className="py-3.5 px-4">Nama Guru & Kode</th>
                  <th className="py-3.5 px-4">Status PIN & Login</th>
                  <th className="py-3.5 px-4">Wali Kelas</th>
                  <th className="py-3.5 px-4">Mapel Diampu</th>
                  <th className="py-3.5 px-4 text-right">Kelola Akses & Penugasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {pageTeachers.map((t) => {
                  const uniqueSubjs = Array.from(new Set(t.assignments.map((a) => a.subjectName)));
                  const badge = STATUS_BADGE[t.accountStatus || 'belum_membuat_pin'];
                  const isChecked = selectAllFiltered || selectedIds.has(t.id);
                  return (
                    <tr
                      key={t.id}
                      className={`hover:bg-[#FAFBF9] ${isChecked ? 'bg-[#F3FAF6]' : ''}`}
                    >
                      {isAdmin && (
                        <td className="py-3.5 pl-4 pr-2 align-top">
                          <input
                            type="checkbox"
                            aria-label={`Pilih ${t.fullName}`}
                            checked={isChecked}
                            onChange={() => toggleSelectRow(t.id)}
                            className="w-4 h-4 accent-[#0B4F35] cursor-pointer mt-0.5"
                          />
                        </td>
                      )}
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-block text-[11px] font-semibold px-2.5 py-0.5 rounded-md ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          {!t.hasPin && t.isActive && !activationOpen && t.allowPinSetup && (
                            <span className="inline-block text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200">
                              Izin PIN Khusus Aktif
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[#55665F]">
                          {t.activatedAt
                            ? `Aktif ${new Date(t.activatedAt).toLocaleDateString('id-ID')}`
                            : 'Belum aktivasi PIN'}
                          {t.lastLoginAt
                            ? ` · Login ${new Date(t.lastLoginAt).toLocaleDateString('id-ID')}`
                            : ''}
                          {t.activeSessionCount > 0
                            ? ` · ${t.activeSessionCount} perangkat`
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
                              onClick={() => openAssignmentModal(t)}
                              className="h-8 px-2.5 rounded-lg border border-[#0B4F35]/30 bg-[#EBF4F0] text-[#0B4F35] text-xs font-semibold hover:bg-[#DCECE5] inline-flex items-center gap-1"
                            >
                              <BookOpenCheck className="w-3.5 h-3.5" />
                              Tugas
                            </button>
                            {t.hasPin ? (
                              <button
                                type="button"
                                onClick={() => setResetPinTarget(t)}
                                title="Reset PIN agar guru dapat membuat PIN baru sendiri"
                                className="h-8 px-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold hover:bg-amber-100 inline-flex items-center gap-1"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Reset PIN
                              </button>
                            ) : (
                              t.isActive && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleTeacherAllowPin(t)}
                                  title="Buka atau tutup izin pembuatan PIN khusus guru ini"
                                  className={`h-8 px-2.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1 ${
                                    t.allowPinSetup
                                      ? 'border-[#0B4F35]/30 bg-white text-[#0B4F35] hover:bg-[#EBF4F0]'
                                      : 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                                  }`}
                                >
                                  <KeyRound className="w-3.5 h-3.5" />
                                  {t.allowPinSetup ? 'Izin PIN: Ya' : 'Buka Izin PIN'}
                                </button>
                              )
                            )}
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
                            <button
                              type="button"
                              onClick={() =>
                                openBulkAction('delete', `Hapus Guru: ${t.fullName}`, {
                                  scope: 'selected',
                                  ids: [t.id],
                                })
                              }
                              title="Hapus / Arsipkan Guru"
                              className="h-8 px-2 rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50 inline-flex items-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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

        {/* Pagination Bar */}
        {filteredTeachers.length > 0 && (
          <div className="px-4 py-3 border-t border-[#E2E8E5] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-3 text-xs text-[#55665F]">
            <div className="flex items-center gap-2">
              <span>
                Menampilkan{' '}
                <strong className="text-[#111815]">
                  {(safePage - 1) * pageSize + 1}–
                  {Math.min(safePage * pageSize, filteredTeachers.length)}
                </strong>{' '}
                dari <strong className="text-[#111815]">{filteredTeachers.length}</strong> guru
              </span>
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="h-8 px-2 rounded-lg border border-[#CBD5D0] bg-white text-xs text-[#111815]"
              >
                <option value={25}>25 / hal</option>
                <option value={50}>50 / hal</option>
                <option value={100}>100 / hal</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="h-8 px-2.5 rounded-lg border border-[#CBD5D0] bg-white text-[#111815] disabled:opacity-40 inline-flex items-center gap-1"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                Sebelumnya
              </button>
              <span className="px-2 font-mono-num font-semibold text-[#111815]">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="h-8 px-2.5 rounded-lg border border-[#CBD5D0] bg-white text-[#111815] disabled:opacity-40 inline-flex items-center gap-1"
              >
                Berikutnya
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bulk Action Safety Modal */}
      <BulkActionModal
        open={bulkModalOpen}
        mode={bulkModalMode}
        title={bulkModalTitle}
        preview={bulkPreview}
        loadingPreview={bulkLoadingPreview}
        submitting={bulkSubmitting}
        error={bulkError}
        onClose={() => setBulkModalOpen(false)}
        onConfirmArchive={handleConfirmBulkArchive}
        onConfirmDelete={handleConfirmBulkDelete}
      />

      {/* Reset PIN Confirmation Modal */}
      {resetPinTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-amber-200 bg-amber-50 flex items-center justify-between">
              <h3 className="text-sm font-bold text-amber-950">
                Reset PIN Guru: {resetPinTarget.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setResetPinTarget(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-amber-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs text-[#37413D]">
              <p>Tindakan ini akan langsung melakukan hal berikut:</p>
              <ul className="list-disc pl-4 space-y-1">
                <li>Menghapus PIN lama guru ini secara aman.</li>
                <li>Mengeluarkan seluruh sesi perangkat yang sedang masuk.</li>
                <li>
                  Membuka kembali pembuatan PIN 6 digit langsung saat guru memilih namanya di
                  halaman login (tanpa perlu kode aktivasi WhatsApp).
                </li>
              </ul>
              <div className="pt-3 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={resettingPin}
                  onClick={() => setResetPinTarget(null)}
                  className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={resettingPin}
                  onClick={handleConfirmResetPin}
                  className="h-10 px-4 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {resettingPin ? 'Mereset PIN...' : 'Ya, Reset PIN Sekarang'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Add/Edit Teacher */}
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
                <span className="text-sm text-[#111815]">
                  Status guru aktif (dapat masuk & mengisi nilai)
                </span>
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
                      Wali Kelas {c.name} ({getGenderGroupShort(c.genderGroup)})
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
                            <span
                              className={
                                cls.genderGroup === 'LP' ? 'text-indigo-700' : 'text-[#0B4F35]'
                              }
                            >
                              {getGenderGroupShort(cls.genderGroup)}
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

      {/* Excel Import Modal (Teachers 3-Mode OR Assignments) */}
      {importKind && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">
                  {importKind === 'teachers'
                    ? 'Impor Data Guru dari Excel (3 Mode Aman)'
                    : 'Impor Penugasan Guru & Wali Kelas dari Excel'}
                </h3>
                <p className="text-xs text-[#55665F]">
                  {importKind === 'teachers'
                    ? 'Tanpa kolom email/password. PIN guru lama dan akun Admin tidak pernah terhapus.'
                    : 'Pastikan Data Guru & Kelas sudah tersedia sebelum mengimpor penugasan.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportKind(null)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#111815]">
                    1. Pilih File Excel (.xlsx / .xls)
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      const tpl = await import('../lib/excelTemplates.ts');
                      if (importKind === 'teachers') await tpl.downloadTeacherTemplateXlsx();
                      else await tpl.downloadAssignmentTemplateXlsx();
                    }}
                    className="text-xs font-semibold text-[#0B4F35] hover:underline inline-flex items-center gap-1"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Unduh Template Excel
                  </button>
                </div>
                <ExcelDropzone
                  selectedFileName={importFile?.name || ''}
                  selectedFileSize={importFile?.size}
                  rowCount={parsedExcel?.rows.length}
                  disabled={importing}
                  onFileSelected={handleFileFromDropzone}
                  onClear={() => {
                    setImportFile(null);
                    setParsedExcel(null);
                    setImportPreview(null);
                    setImportResult(null);
                  }}
                />
              </div>

              {importKind === 'teachers' && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-[#111815]">2. Pilih Mode Impor Data Guru</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setTeacherImportMode('add')}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        teacherImportMode === 'add'
                          ? 'border-[#0B4F35] bg-[#EBF4F0]'
                          : 'border-[#E2E8E5] bg-white hover:bg-[#FAFBF9]'
                      }`}
                    >
                      <p className="text-xs font-bold text-[#111815]">Tambahkan Data Baru</p>
                      <p className="text-[11px] text-[#55665F] mt-0.5">
                        Hanya tambah guru baru; kode/nama lama dilewati.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeacherImportMode('update')}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        teacherImportMode === 'update'
                          ? 'border-[#0B4F35] bg-[#EBF4F0]'
                          : 'border-[#E2E8E5] bg-white hover:bg-[#FAFBF9]'
                      }`}
                    >
                      <p className="text-xs font-bold text-[#111815]">Perbarui Data Lama</p>
                      <p className="text-[11px] text-[#55665F] mt-0.5">
                        Perbarui nama/HP/kode & tambah guru baru. PIN lama tetap aman.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeacherImportMode('replace_active')}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        teacherImportMode === 'replace_active'
                          ? 'border-amber-600 bg-amber-50'
                          : 'border-[#E2E8E5] bg-white hover:bg-[#FAFBF9]'
                      }`}
                    >
                      <p className="text-xs font-bold text-amber-950">Ganti Daftar Aktif</p>
                      <p className="text-[11px] text-amber-900/80 mt-0.5">
                        Guru aktif di luar Excel dinonaktifkan/diarsipkan (+ auto-backup). Admin aman.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {parsedExcel && importKind === 'teachers' && importPreview && (
                <div className="p-4 rounded-xl bg-[#FAFBF9] border border-[#E2E8E5] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#111815]">
                      Pratinjau Dampak Sebelum Impor
                    </p>
                    {previewLoading && (
                      <span className="text-[11px] text-[#55665F]">Menghitung...</span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <div className="p-2.5 rounded-xl bg-[#EBF4F0] border border-[#0B4F35]/20">
                      <p className="text-[11px] text-[#0B4F35]">Ditambahkan</p>
                      <p className="text-lg font-bold text-[#0B4F35]">{importPreview.toAddCount}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200">
                      <p className="text-[11px] text-blue-700">Diperbarui</p>
                      <p className="text-lg font-bold text-blue-800">{importPreview.toUpdateCount}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-100 border border-slate-200">
                      <p className="text-[11px] text-slate-600">Dilewati</p>
                      <p className="text-lg font-bold text-slate-800">{importPreview.toSkipCount}</p>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                      <p className="text-[11px] text-amber-800">Diarsipkan</p>
                      <p className="text-lg font-bold text-amber-900">{importPreview.toArchiveCount}</p>
                    </div>
                  </div>
                  {teacherImportMode === 'replace_active' && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                      <span>
                        Cadangan otomatis dibuat sebelum mengganti daftar guru aktif. Guru lama yang
                        tidak ada di Excel akan dinonaktifkan; PIN guru yang tetap ada dan akun
                        Administrator tidak akan terganggu.
                      </span>
                    </div>
                  )}
                </div>
              )}

              {parsedExcel && (
                <>
                  <p className="text-xs text-[#55665F]">
                    Sheet dibaca: <strong className="text-[#111815]">{parsedExcel.sheetName}</strong>{' '}
                    ({parsedExcel.rows.length} baris data — tampil 6 baris awal)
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
                    Hasil Impor: {importResult.imported} baru
                    {importResult.updated !== undefined ? ` · ${importResult.updated} diperbarui` : ''}
                    {importResult.skipped !== undefined ? ` · ${importResult.skipped} dilewati` : ''}
                    {importResult.archived !== undefined && importResult.archived > 0
                      ? ` · ${importResult.archived} diarsipkan`
                      : ''}
                    {importResult.homeroomsSet !== undefined
                      ? ` · ${importResult.homeroomsSet} wali kelas`
                      : ''}
                    {' · '}
                    {importResult.failed} gagal
                    {importResult.backupSnapshotId
                      ? ` · Cadangan #${importResult.backupSnapshotId}`
                      : ''}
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
                  onClick={() => setImportKind(null)}
                  className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-xs font-semibold"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={importing || !parsedExcel || parsedExcel.rows.length === 0}
                  onClick={handleRunImport}
                  className="h-10 px-5 rounded-xl bg-[#0B4F35] hover:bg-[#073825] text-white text-xs font-bold disabled:opacity-50"
                >
                  {importing
                    ? 'Memproses Impor...'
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
