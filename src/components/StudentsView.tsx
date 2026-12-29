import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import type { ParsedExcelImportResult } from '../lib/excelUtils.ts';
import {
  classMatchesGenderTab,
  formatDecimalID,
  getGenderGroupShort,
  getStudentNis,
} from '../shared/academic.ts';
import type {
  BulkDeletePreviewDTO,
  ClassDTO,
  GenderGroup,
  ImportPreviewDTO,
  StudentDTO,
  UserSession,
} from '../shared/types.ts';
import { BulkActionModal } from './BulkActionModal.tsx';
import { ExcelDropzone } from './ExcelDropzone.tsx';
import {
  AlertTriangle,
  Archive,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit2,
  FileSpreadsheet,
  History,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  UserX,
  X,
} from 'lucide-react';

interface StudentsViewProps {
  classes: ClassDTO[];
  isAdmin: boolean;
  session?: UserSession;
  onDataMutated: () => void;
}

interface StudentHistoryResp {
  enrollments: Array<{
    id: number;
    className: string;
    academicYearName: string;
    pesantrenClass: string;
    status: string;
  }>;
  reports: Array<{
    id: number;
    className: string;
    semesterName: string;
    semesterNumber: number;
    academicYearName: string;
    averageScore: number | null;
    officialRank: number | null;
    totalParticipants: number;
    status: string;
  }>;
}

interface BulkScopePayload {
  scope: 'selected' | 'filtered' | 'all';
  ids?: number[];
  gender?: 'L' | 'P' | 'all';
  classId?: number;
  status?: string;
  q?: string;
}

const EMPTY_FORM = {
  fullName: '',
  nis: '',
  gender: 'L' as GenderGroup,
  birthPlace: '',
  birthDate: '',
  currentClassId: '',
  pesantrenClass: 'IV (Empat)',
  generalClass: '',
  parentName: '',
  parentWhatsapp: '',
  address: '',
  status: 'active' as 'active' | 'inactive' | 'alumni' | 'archived',
  entryYear: String(new Date().getFullYear()),
};

export const StudentsView: React.FC<StudentsViewProps> = ({
  classes,
  isAdmin,
  session,
  onDataMutated,
}) => {
  const [genderTab, setGenderTab] = useState<GenderGroup>('L');
  const [students, setStudents] = useState<StudentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('0');
  const [statusFilter, setStatusFilter] = useState('active');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Pagination for fast low-end phone rendering
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Bulk selection state (distinguishes current page vs all filter results)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [selectAllFiltered, setSelectAllFiltered] = useState(false);

  // Bulk action modal state
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkModalMode, setBulkModalMode] = useState<'delete' | 'archive'>('delete');
  const [bulkModalTitle, setBulkModalTitle] = useState('');
  const [bulkScopePayload, setBulkScopePayload] = useState<BulkScopePayload | null>(null);
  const [bulkPreview, setBulkPreview] = useState<BulkDeletePreviewDTO | null>(null);
  const [bulkLoadingPreview, setBulkLoadingPreview] = useState(false);
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [bulkError, setBulkError] = useState('');

  // Quick "Hapus Semua" panel toggle
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentDTO | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // History modal
  const [historyStudent, setHistoryStudent] = useState<StudentDTO | null>(null);
  const [historyData, setHistoryData] = useState<StudentHistoryResp | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  // 3-Mode Excel import modal
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [parsedExcel, setParsedExcel] = useState<ParsedExcelImportResult | null>(null);
  const [colMap, setColMap] = useState<Record<string, string>>({});
  const [importMode, setImportMode] = useState<'add' | 'update' | 'replace_active'>('update');
  const [importPreview, setImportPreview] = useState<ImportPreviewDTO | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    mode?: string;
    imported: number;
    updated: number;
    skipped: number;
    archived?: number;
    failed: number;
    backupSnapshotId?: number | null;
    createdClasses?: Array<{ id: number; name: string; genderGroup: string }>;
    errors: Array<{ row: number; message: string }>;
  } | null>(null);

  // Simple 1-click delete confirmation for teachers (mark & delete without complex steps)
  const [quickDeleteTargets, setQuickDeleteTargets] = useState<StudentDTO[] | null>(null);
  const [quickDeleting, setQuickDeleting] = useState(false);

  const scopedClasses = useMemo(() => {
    if (isAdmin) return classes;
    if (!session) return [];
    const allowedIds = new Set<number>([
      ...session.homeroomClassIds,
      ...session.teacherAssignments.map((a) => a.classId),
    ]);
    return classes.filter((c) => allowedIds.has(c.id));
  }, [classes, isAdmin, session]);

  const maleClassCount = useMemo(
    () => scopedClasses.filter((c) => classMatchesGenderTab(c.genderGroup, 'L')).length,
    [scopedClasses]
  );
  const femaleClassCount = useMemo(
    () => scopedClasses.filter((c) => classMatchesGenderTab(c.genderGroup, 'P')).length,
    [scopedClasses]
  );

  useEffect(() => {
    if (!isAdmin) {
      if (genderTab === 'L' && maleClassCount === 0 && femaleClassCount > 0) {
        setGenderTab('P');
      } else if (genderTab === 'P' && femaleClassCount === 0 && maleClassCount > 0) {
        setGenderTab('L');
      }
    }
  }, [isAdmin, genderTab, maleClassCount, femaleClassCount]);

  const genderClasses = useMemo(
    () => scopedClasses.filter((c) => classMatchesGenderTab(c.genderGroup, genderTab)),
    [scopedClasses, genderTab]
  );

  useEffect(() => {
    setClassFilter('0');
  }, [genderTab]);

  const loadStudents = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const qs = new URLSearchParams();
      qs.set('gender', genderTab);
      if (search.trim()) qs.set('q', search.trim());
      if (classFilter !== '0') qs.set('classId', classFilter);
      qs.set('status', statusFilter);
      const list = await apiRequest<StudentDTO[]>(`/students?${qs.toString()}`);
      setStudents(list);
      setSelectedIds(new Set());
      setSelectAllFiltered(false);
      setPage(1);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal memuat data santri dari server.';
      setLoadError(msg);
      setBanner({
        type: 'err',
        text: msg,
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(loadStudents, 160);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genderTab, search, classFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(students.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageStudents = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return students.slice(start, start + pageSize);
  }, [students, safePage, pageSize]);

  const allOnPageSelected =
    pageStudents.length > 0 && pageStudents.every((s) => selectAllFiltered || selectedIds.has(s.id));

  const effectiveSelectedCount = selectAllFiltered ? students.length : selectedIds.size;

  const toggleSelectRow = (id: number) => {
    if (selectAllFiltered) {
      const next = new Set(students.map((s) => s.id));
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
          for (const s of pageStudents) next.delete(s.id);
          return next;
        });
      }
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const s of pageStudents) next.add(s.id);
        return next;
      });
    }
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    setSelectAllFiltered(false);
  };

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
      const preview = await apiRequest<BulkDeletePreviewDTO>('/students/bulk-preview', {
        method: 'POST',
        body: payload,
      });
      setBulkPreview(preview);
    } catch (err) {
      setBulkError(err instanceof ApiError ? err.message : 'Gagal menghitung dampak data.');
    } finally {
      setBulkLoadingPreview(false);
    }
  };

  const buildCurrentSelectionPayload = (): BulkScopePayload => {
    if (selectAllFiltered) {
      return {
        scope: 'filtered',
        gender: genderTab,
        classId: classFilter !== '0' ? Number(classFilter) : undefined,
        status: statusFilter,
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
      const res = await apiRequest<{ message: string }>('/students/bulk-archive', {
        method: 'POST',
        body: bulkScopePayload,
      });
      setBulkModalOpen(false);
      clearSelection();
      setBanner({ type: 'ok', text: res.message });
      await loadStudents();
      onDataMutated();
    } catch (err) {
      setBulkError(err instanceof ApiError ? err.message : 'Gagal mengarsipkan data santri.');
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
      const res = await apiRequest<{ message: string }>('/students/bulk-delete', {
        method: 'POST',
        body: {
          ...bulkScopePayload,
          confirmPhrase,
          currentPassword,
        },
      });
      setBulkModalOpen(false);
      clearSelection();
      setBanner({ type: 'ok', text: res.message });
      await loadStudents();
      onDataMutated();
    } catch (err) {
      setBulkError(err instanceof ApiError ? err.message : 'Gagal menghapus data santri.');
    } finally {
      setBulkSubmitting(false);
    }
  };

  const openAdd = () => {
    setEditingStudent(null);
    setForm({
      ...EMPTY_FORM,
      gender: genderTab,
      currentClassId: genderClasses[0] ? String(genderClasses[0].id) : '',
    });
    setModalOpen(true);
  };

  const openEdit = (st: StudentDTO) => {
    setEditingStudent(st);
    setForm({
      fullName: st.fullName,
      nis: getStudentNis(st),
      gender: st.gender,
      birthPlace: st.birthPlace || '',
      birthDate: st.birthDate || '',
      currentClassId: st.currentClassId ? String(st.currentClassId) : '',
      pesantrenClass: st.pesantrenClass || 'IV (Empat)',
      generalClass: st.generalClass || '',
      parentName: st.parentName || '',
      parentWhatsapp: st.parentWhatsapp || '',
      address: st.address || '',
      status: st.status,
      entryYear: String(st.entryYear || new Date().getFullYear()),
    });
    setModalOpen(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      const payload = {
        ...form,
        currentClassId: form.currentClassId ? Number(form.currentClassId) : null,
        entryYear: Number(form.entryYear || new Date().getFullYear()),
      };
      if (editingStudent) {
        await apiRequest(`/students/${editingStudent.id}`, { method: 'PUT', body: payload });
        setBanner({ type: 'ok', text: `Data santri ${form.fullName} berhasil diperbarui.` });
      } else {
        await apiRequest('/students', { method: 'POST', body: payload });
        setBanner({ type: 'ok', text: `Santri baru ${form.fullName} berhasil ditambahkan.` });
      }
      setModalOpen(false);
      await loadStudents();
      onDataMutated();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan data santri.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async (st: StudentDTO) => {
    try {
      const nextStatus = st.status === 'active' ? 'archived' : 'active';
      await apiRequest(`/students/${st.id}`, { method: 'PUT', body: { status: nextStatus } });
      setBanner({
        type: 'ok',
        text: `Status santri ${st.fullName} diubah menjadi ${
          nextStatus === 'active' ? 'Aktif' : 'Diarsipkan'
        }.`,
      });
      await loadStudents();
      onDataMutated();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengubah status santri.',
      });
    }
  };

  const handleDelete = async (st: StudentDTO) => {
    if (!isAdmin) {
      setQuickDeleteTargets([st]);
      return;
    }
    openBulkAction('delete', `Hapus Santri: ${st.fullName}`, {
      scope: 'selected',
      ids: [st.id],
    });
  };

  const openTeacherQuickDeleteSelected = () => {
    const targets = selectAllFiltered
      ? students
      : students.filter((s) => selectedIds.has(s.id));
    if (targets.length === 0) return;
    setQuickDeleteTargets(targets);
  };

  const handleConfirmTeacherQuickDelete = async () => {
    if (!quickDeleteTargets || quickDeleteTargets.length === 0) return;
    setQuickDeleting(true);
    setBanner(null);
    try {
      const res = await apiRequest<{ message: string; deletedCount: number }>(
        '/students/teacher-delete',
        {
          method: 'POST',
          body: { ids: quickDeleteTargets.map((s) => s.id) },
        }
      );
      setQuickDeleteTargets(null);
      clearSelection();
      setBanner({ type: 'ok', text: res.message });
      await loadStudents();
      onDataMutated();
    } catch (err) {
      setQuickDeleteTargets(null);
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus data santri.',
      });
    } finally {
      setQuickDeleting(false);
    }
  };

  const openHistory = async (st: StudentDTO) => {
    setHistoryStudent(st);
    setHistoryLoading(true);
    try {
      const res = await apiRequest<StudentHistoryResp>(`/students/${st.id}/history`);
      setHistoryData(res);
    } catch {
      setHistoryData(null);
    } finally {
      setHistoryLoading(false);
    }
  };

  // --- 3-MODE EXCEL IMPORT ---
  const buildMappedRows = (parsed: ParsedExcelImportResult, map: Record<string, string>) =>
    parsed.rows.map((r, idx) => ({
      rowNumber: idx + 2,
      fullName: map.fullName ? r[map.fullName] : '',
      nis: map.nis ? r[map.nis] : '',
      gender: map.gender ? r[map.gender] : genderTab,
      birthPlace: map.birthPlace ? r[map.birthPlace] : '',
      birthDate: map.birthDate ? r[map.birthDate] : '',
      className: map.className ? r[map.className] : '',
      pesantrenClass: map.pesantrenClass ? r[map.pesantrenClass] : '',
      parentName: map.parentName ? r[map.parentName] : '',
      parentWhatsapp: map.parentWhatsapp ? r[map.parentWhatsapp] : '',
      address: map.address ? r[map.address] : '',
      entryYear: map.entryYear ? r[map.entryYear] : '',
    }));

  const parseChosenFile = async (file: File, preferredSheet?: string) => {
    const { parseExcelForImport } = await import('../lib/excelUtils.ts');
    const parsed = await parseExcelForImport(file, 'students', preferredSheet);
    setParsedExcel(parsed);
    setColMap(parsed.suggestedMapping);
    setImportResult(null);
  };

  const handleFileFromDropzone = async (file: File) => {
    try {
      setImportFile(file);
      await parseChosenFile(file);
      setBanner(null);
    } catch (err) {
      setParsedExcel(null);
      setImportPreview(null);
      setImportResult(null);
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'File Excel tidak valid atau tidak dapat dibaca.',
      });
    }
  };

  // Auto-refresh server import preview whenever parsed file, mapping, or mode changes
  useEffect(() => {
    if (!importOpen || !parsedExcel || parsedExcel.rows.length === 0 || !colMap.fullName) {
      setImportPreview(null);
      return;
    }
    let cancelled = false;
    setPreviewLoading(true);
    const timer = setTimeout(async () => {
      try {
        const mapped = buildMappedRows(parsedExcel, colMap);
        const res = await apiRequest<ImportPreviewDTO>('/students/import/preview', {
          method: 'POST',
          body: { rows: mapped, mode: importMode },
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
  }, [importOpen, parsedExcel, colMap, importMode, genderTab]);

  const handleRunImport = async () => {
    if (!parsedExcel || parsedExcel.rows.length === 0) return;
    setImporting(true);
    try {
      const mapped = buildMappedRows(parsedExcel, colMap);
      const res = await apiRequest<{
        mode: string;
        imported: number;
        updated: number;
        skipped: number;
        archived: number;
        failed: number;
        backupSnapshotId?: number | null;
        createdClasses?: Array<{ id: number; name: string; genderGroup: string }>;
        errors: Array<{ row: number; message: string }>;
      }>('/students/import/execute', {
        method: 'POST',
        body: { rows: mapped, mode: importMode },
      });
      setImportResult(res);
      await loadStudents();
      onDataMutated();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengimpor Excel.',
      });
    } finally {
      setImporting(false);
    }
  };

  const modalClasses = useMemo(
    () => classes.filter((c) => classMatchesGenderTab(c.genderGroup, form.gender)),
    [classes, form.gender]
  );

  const selectedClassName =
    classFilter !== '0' ? genderClasses.find((c) => String(c.id) === classFilter)?.name : null;

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header + Actions */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold font-display text-[#111815]">
            {isAdmin ? 'Data Santri' : 'Data Santri Kelas Saya'}
          </h2>
          <p className="text-xs text-[#55665F] mt-0.5">
            {isAdmin
              ? 'Santri laki-laki dan perempuan dipisahkan otomatis. Mendukung impor 3 mode & pengelolaan massal aman.'
              : 'Tandai santri yang sudah tidak aktif lagi di kelas Anda lalu klik Hapus untuk menghapusnya langsung dari aplikasi.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const { exportStudentsToExcel } = await import('../lib/excelUtils.ts');
              exportStudentsToExcel(students, genderTab === 'P' ? 'Perempuan' : 'Laki-laki');
            }}
            className="h-10 px-3.5 rounded-xl border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-[#0B4F35]" />
            Ekspor Excel
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={async () => {
                  const { downloadStudentTemplateXlsx } = await import('../lib/excelTemplates.ts');
                  await downloadStudentTemplateXlsx();
                }}
                className="h-10 px-3.5 rounded-xl border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#B88B22]" />
                Template (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportFile(null);
                  setParsedExcel(null);
                  setImportPreview(null);
                  setImportResult(null);
                  setImportMode('update');
                  setImportOpen(true);
                }}
                className="h-10 px-3.5 rounded-xl border border-[#0B4F35] text-xs font-semibold text-[#0B4F35] hover:bg-[#EBF4F0] flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                Impor Excel
              </button>
              <button
                type="button"
                onClick={openAdd}
                className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825] flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Tambah Santri
              </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setBulkMenuOpen((v) => !v)}
                  className="h-10 px-3.5 rounded-xl border border-red-200 bg-red-50/70 text-red-700 text-xs font-semibold hover:bg-red-100 flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  Hapus Semua...
                </button>
                {bulkMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-64 bg-white border border-[#E2E8E5] rounded-xl shadow-lg py-1.5 z-30 text-xs">
                    <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-[#55665F] border-b border-[#EEF2F0]">
                      Hapus Massal Aman (Auto-Backup)
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openBulkAction('delete', 'Hapus Semua Hasil Filter Saat Ini', {
                          scope: 'filtered',
                          gender: genderTab,
                          classId: classFilter !== '0' ? Number(classFilter) : undefined,
                          status: statusFilter,
                          q: search.trim() || undefined,
                        })
                      }
                      className="w-full text-left px-3 py-2 hover:bg-red-50 text-[#111815] font-medium"
                    >
                      Hapus Semua di Filter Saat Ini ({students.length})
                    </button>
                    {selectedClassName && (
                      <button
                        type="button"
                        onClick={() =>
                          openBulkAction('delete', `Hapus Semua Santri Kelas ${selectedClassName}`, {
                            scope: 'filtered',
                            gender: genderTab,
                            classId: Number(classFilter),
                            status: 'all',
                          })
                        }
                        className="w-full text-left px-3 py-2 hover:bg-red-50 text-[#111815] font-medium"
                      >
                        Hapus Kelas {selectedClassName}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        openBulkAction('delete', 'Hapus Seluruh Santri Laki-laki', {
                          scope: 'all',
                          gender: 'L',
                        })
                      }
                      className="w-full text-left px-3 py-2 hover:bg-red-50 text-[#111815] font-medium"
                    >
                      Hapus Seluruh Santri Laki-laki
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        openBulkAction('delete', 'Hapus Seluruh Santri Perempuan', {
                          scope: 'all',
                          gender: 'P',
                        })
                      }
                      className="w-full text-left px-3 py-2 hover:bg-red-50 text-[#111815] font-medium"
                    >
                      Hapus Seluruh Santri Perempuan
                    </button>
                    <div className="border-t border-[#EEF2F0] my-1" />
                    <button
                      type="button"
                      onClick={() =>
                        openBulkAction('delete', 'Hapus Seluruh Data Santri (L & P)', {
                          scope: 'all',
                          gender: 'all',
                        })
                      }
                      className="w-full text-left px-3 py-2 hover:bg-red-50 text-red-700 font-bold"
                    >
                      Hapus Seluruh Santri (Semua)
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Two Large Gender Group Tabs */}
      <div className="grid grid-cols-2 gap-2 p-1.5 bg-white border border-[#E2E8E5] rounded-2xl">
        <button
          type="button"
          onClick={() => setGenderTab('L')}
          className={`h-12 rounded-xl text-xs sm:text-sm font-bold tracking-wide transition-colors ${
            genderTab === 'L'
              ? 'bg-[#0B4F35] text-white shadow-sm'
              : 'text-[#55665F] hover:bg-[#F6F8F7] hover:text-[#111815]'
          }`}
        >
          SANTRI LAKI-LAKI
        </button>
        <button
          type="button"
          onClick={() => setGenderTab('P')}
          className={`h-12 rounded-xl text-xs sm:text-sm font-bold tracking-wide transition-colors ${
            genderTab === 'P'
              ? 'bg-[#0B4F35] text-white shadow-sm'
              : 'text-[#55665F] hover:bg-[#F6F8F7] hover:text-[#111815]'
          }`}
        >
          SANTRI PEREMPUAN
        </button>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-xl text-xs font-medium flex items-center justify-between ${
            banner.type === 'ok'
              ? 'bg-[#EBF4F0] text-[#0B4F35] border border-[#0B4F35]/20'
              : 'bg-red-50 border border-red-200 text-red-700'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="ml-4 font-bold">
            ×
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="sm:col-span-6 relative">
          <Search className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari nama santri atau NIS..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-11 pl-10 pr-3 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
          />
        </div>
        <div className="sm:col-span-3">
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm bg-white"
          >
            <option value="0">
              Semua Kelas {genderTab === 'P' ? 'Perempuan' : 'Laki-laki'}
            </option>
            {genderClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-3">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm bg-white"
          >
            <option value="active">Status: Aktif</option>
            <option value="archived">Status: Diarsipkan</option>
            <option value="alumni">Status: Alumni</option>
            <option value="inactive">Status: Nonaktif</option>
            <option value="all">Semua Status</option>
          </select>
        </div>
      </div>

      {/* Bulk Selection Action Bar (Admin: Archive & Safe Bulk Delete | Guru: Simple Mark & Delete) */}
      {effectiveSelectedCount > 0 && (
        <div className="bg-[#0B4F35] text-white rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="space-y-1">
            <p className="text-xs sm:text-sm font-bold">
              {selectAllFiltered
                ? `Seluruh ${students.length} santri sesuai filter terpilih`
                : `${effectiveSelectedCount} santri ditandai`}
            </p>
            {!selectAllFiltered && allOnPageSelected && students.length > pageStudents.length && (
              <button
                type="button"
                onClick={() => setSelectAllFiltered(true)}
                className="text-xs underline text-emerald-100 hover:text-white font-semibold"
              >
                Pilih seluruh {students.length} santri sesuai filter (bukan hanya halaman ini)
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() =>
                    openBulkAction(
                      'archive',
                      `Arsipkan ${effectiveSelectedCount} Santri Terpilih`,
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
                      `Hapus ${effectiveSelectedCount} Santri Terpilih`,
                      buildCurrentSelectionPayload()
                    )
                  }
                  className="h-9 px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus Terpilih
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={openTeacherQuickDeleteSelected}
                className="h-9 px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus {effectiveSelectedCount} Santri Terpilih
              </button>
            )}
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

      {/* Students Table */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#55665F]">
                <th className="py-3 pl-4 pr-2 w-10">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua santri di halaman ini"
                    checked={allOnPageSelected}
                    onChange={toggleSelectPage}
                    className="w-4 h-4 accent-[#0B4F35] cursor-pointer"
                  />
                </th>
                <th className="py-3 px-3 w-12">No</th>
                <th className="py-3 px-4">Nama Santri</th>
                <th className="py-3 px-4">NIS</th>
                <th className="py-3 px-4">Kelas</th>
                <th className="py-3 px-4">Orang Tua & WA</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F0] text-sm">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-xs text-[#55665F]">
                    Memuat data santri...
                  </td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center space-y-2.5">
                    <p className="text-sm font-bold text-red-700">Gagal memuat data santri</p>
                    <p className="text-xs text-red-600 max-w-md mx-auto">{loadError}</p>
                    <button
                      type="button"
                      onClick={() => loadStudents()}
                      className="h-9 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825]"
                    >
                      Coba Muat Ulang
                    </button>
                  </td>
                </tr>
              ) : pageStudents.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center space-y-2">
                    <p className="text-sm font-semibold text-[#111815]">
                      Belum ada data Santri {genderTab === 'P' ? 'Perempuan' : 'Laki-laki'} pada filter ini.
                    </p>
                    <p className="text-xs text-[#55665F]">
                      {isAdmin
                        ? 'Unduh Template Data Santri (.xlsx) lalu impor melalui tombol Impor Excel di atas.'
                        : 'Coba ubah tab Laki-laki/Perempuan atau filter kelas di atas.'}
                    </p>
                  </td>
                </tr>
              ) : (
                pageStudents.map((st, idx) => {
                  const isChecked = selectAllFiltered || selectedIds.has(st.id);
                  const rowNo = (safePage - 1) * pageSize + idx + 1;
                  return (
                    <tr
                      key={st.id}
                      className={`hover:bg-[#FAFCFB] ${isChecked ? 'bg-[#F3FAF6]' : ''}`}
                    >
                      <td className="py-3 pl-4 pr-2">
                        <input
                          type="checkbox"
                          aria-label={`Pilih ${st.fullName}`}
                          checked={isChecked}
                          onChange={() => toggleSelectRow(st.id)}
                          className="w-4 h-4 accent-[#0B4F35] cursor-pointer"
                        />
                      </td>
                      <td className="py-3 px-3 font-mono-num text-xs text-[#55665F]">{rowNo}</td>
                      <td className="py-3 px-4">
                        <p className="font-semibold text-[#111815]">{st.fullName}</p>
                        <p className="text-xs text-[#55665F]">
                          {st.gender === 'P' ? 'Perempuan' : 'Laki-laki'} · Masuk {st.entryYear}
                          {st.hasFinalizedReport ? ' · Rapor Final' : ''}
                        </p>
                      </td>
                      <td className="py-3 px-4 font-mono-num text-xs font-semibold text-[#111815]">
                        {getStudentNis(st) || '-'}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <p className="font-semibold text-[#111815]">{st.currentClassName || '-'}</p>
                        {st.pesantrenClass && (
                          <p className="text-[#55665F]">Pesantren: {st.pesantrenClass}</p>
                        )}
                        {st.generalClass && (
                          <p className="text-[#0B4F35]">Umum: {st.generalClass}</p>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <p className="text-[#111815]">{st.parentName || '-'}</p>
                        <p className="font-mono-num text-[#55665F]">{st.parentWhatsapp || '-'}</p>
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[11px] ${
                            st.status === 'active'
                              ? 'bg-[#EBF4F0] text-[#0B4F35]'
                              : st.status === 'archived'
                              ? 'bg-amber-50 text-amber-800 border border-amber-200'
                              : st.status === 'alumni'
                              ? 'bg-blue-50 text-blue-700'
                              : 'bg-slate-100 text-[#55665F]'
                          }`}
                        >
                          {st.status === 'active'
                            ? 'Aktif'
                            : st.status === 'archived'
                            ? 'Diarsipkan'
                            : st.status === 'alumni'
                            ? 'Alumni'
                            : 'Nonaktif'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            title="Riwayat Akademik"
                            onClick={() => openHistory(st)}
                            className="w-9 h-9 rounded-lg hover:bg-[#F6F8F7] flex items-center justify-center text-[#0B4F35]"
                          >
                            <History className="w-4 h-4" />
                          </button>
                          {isAdmin ? (
                            <>
                              <button
                                type="button"
                                title="Edit Santri"
                                onClick={() => openEdit(st)}
                                className="w-9 h-9 rounded-lg hover:bg-[#F6F8F7] flex items-center justify-center text-[#111815]"
                              >
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                title={st.status === 'active' ? 'Arsipkan' : 'Aktifkan Kembali'}
                                onClick={() => handleDeactivate(st)}
                                className="w-9 h-9 rounded-lg hover:bg-[#F6F8F7] flex items-center justify-center text-[#B88B22]"
                              >
                                <UserX className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                title="Hapus Santri (dengan proteksi riwayat)"
                                onClick={() => handleDelete(st)}
                                className="w-9 h-9 rounded-lg hover:bg-red-50 flex items-center justify-center text-red-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              title="Hapus santri yang sudah tidak aktif dari kelas"
                              onClick={() => handleDelete(st)}
                              className="h-9 px-2.5 rounded-lg border border-red-200 bg-red-50/70 hover:bg-red-100 flex items-center gap-1 text-xs font-semibold text-red-700"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Hapus
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        {students.length > 0 && (
          <div className="px-4 py-3 border-t border-[#E2E8E5] bg-[#FAFBF9] flex flex-wrap items-center justify-between gap-3 text-xs text-[#55665F]">
            <div className="flex items-center gap-2">
              <span>
                Menampilkan{' '}
                <strong className="text-[#111815]">
                  {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, students.length)}
                </strong>{' '}
                dari <strong className="text-[#111815]">{students.length}</strong> santri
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

      {/* Bulk Archive / Delete Safety Modal */}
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

      {/* Add / Edit Student Modal (Single NIS) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                {editingStudent ? 'Edit Data Santri' : 'Tambah Santri Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#F6F8F7]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStudent} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">Nama Santri *</label>
                  <input
                    required
                    type="text"
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    NIS * (tersimpan sebagai teks)
                  </label>
                  <input
                    required
                    type="text"
                    value={form.nis}
                    onChange={(e) => setForm({ ...form, nis: e.target.value })}
                    placeholder="Contoh: 00125 atau PQPS-2026-001"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Jenis Kelamin *</label>
                  <select
                    value={form.gender}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        gender: e.target.value as GenderGroup,
                        currentClassId: '',
                      })
                    }
                    className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm bg-white"
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Kelas</label>
                  <select
                    value={form.currentClassId}
                    onChange={(e) => setForm({ ...form, currentClassId: e.target.value })}
                    className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm bg-white"
                  >
                    <option value="">— Pilih Kelas —</option>
                    {modalClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({getGenderGroupShort(c.genderGroup)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Kelas Pesantren</label>
                  <input
                    type="text"
                    value={form.pesantrenClass}
                    onChange={(e) => setForm({ ...form, pesantrenClass: e.target.value })}
                    placeholder="Contoh: IV (Empat)"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">
                    Kelas Umum (Opsional / Manual)
                  </label>
                  <input
                    type="text"
                    value={form.generalClass}
                    onChange={(e) => setForm({ ...form, generalClass: e.target.value })}
                    placeholder="Contoh: VII SMP / Kelas 5 SD"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Tempat Lahir</label>
                  <input
                    type="text"
                    value={form.birthPlace}
                    onChange={(e) => setForm({ ...form, birthPlace: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Tanggal Lahir</label>
                  <input
                    type="date"
                    value={form.birthDate}
                    onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Nama Orang Tua / Wali</label>
                  <input
                    type="text"
                    value={form.parentName}
                    onChange={(e) => setForm({ ...form, parentName: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Nomor WhatsApp Orang Tua</label>
                  <input
                    type="text"
                    value={form.parentWhatsapp}
                    onChange={(e) => setForm({ ...form, parentWhatsapp: e.target.value })}
                    placeholder="08..."
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">Alamat</label>
                  <textarea
                    rows={2}
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full p-3 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#EEF2F0]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-11 px-4 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-11 px-6 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825]"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Santri'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Student Academic History Modal */}
      {historyStudent && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">
                  Riwayat Akademik: {historyStudent.fullName}
                </h3>
                <p className="text-xs font-mono-num text-[#55665F]">
                  NIS {getStudentNis(historyStudent) || '-'} ·{' '}
                  {historyStudent.gender === 'P' ? 'Perempuan' : 'Laki-laki'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryStudent(null)}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#F6F8F7]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-5">
              {historyLoading ? (
                <p className="text-sm text-[#55665F] text-center py-6">Memuat riwayat...</p>
              ) : !historyData ? (
                <p className="text-sm text-[#55665F] text-center py-6">Riwayat tidak ditemukan.</p>
              ) : (
                <>
                  <div>
                    <h4 className="text-xs font-bold text-[#0B4F35] mb-2">Riwayat Kelas</h4>
                    <div className="divide-y divide-[#EEF2F0] border border-[#E2E8E5] rounded-xl">
                      {historyData.enrollments.length === 0 ? (
                        <p className="p-3 text-xs text-[#55665F]">Belum ada catatan kelas.</p>
                      ) : (
                        historyData.enrollments.map((enr) => (
                          <div key={enr.id} className="p-3 flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#111815]">
                              {enr.academicYearName} · Kelas {enr.className}
                            </span>
                            <span className="text-[#55665F]">Pesantren: {enr.pesantrenClass}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#0B4F35] mb-2">
                      Riwayat Rapor, Rata-rata & Ranking
                    </h4>
                    <div className="divide-y divide-[#EEF2F0] border border-[#E2E8E5] rounded-xl">
                      {historyData.reports.length === 0 ? (
                        <p className="p-3 text-xs text-[#55665F]">Belum ada riwayat rapor.</p>
                      ) : (
                        historyData.reports.map((rep) => (
                          <div key={rep.id} className="p-3 flex items-center justify-between text-xs">
                            <div>
                              <p className="font-semibold text-[#111815]">
                                {rep.academicYearName} · Semester {rep.semesterName}
                              </p>
                              <p className="text-[#55665F]">Kelas {rep.className}</p>
                            </div>
                            <div className="text-right font-mono-num">
                              <p className="font-bold text-[#0B4F35]">
                                Rata-rata: {formatDecimalID(rep.averageScore, 2)}
                              </p>
                              <p className="text-[#55665F]">
                                {rep.officialRank
                                  ? `Peringkat ${rep.officialRank} dari ${rep.totalParticipants}`
                                  : 'Belum diranking'}
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3-Mode Excel Import Wizard Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-3xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">
                  Impor Data Santri dari Excel (3 Mode Aman)
                </h3>
                <p className="text-xs text-[#55665F]">
                  Kelas otomatis mengikuti Excel dan terpisah Laki-laki / Perempuan. NIS dijaga utuh sebagai teks.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#F6F8F7]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              {/* Step 1: Dropzone + Template Download */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#111815]">
                    1. Pilih File Excel Santri (.xlsx / .xls)
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      const { downloadStudentTemplateXlsx } = await import('../lib/excelTemplates.ts');
                      await downloadStudentTemplateXlsx();
                    }}
                    className="text-xs font-semibold text-[#0B4F35] hover:underline inline-flex items-center gap-1"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Unduh TEMPLATE_DATA_SANTRI_PQPS.xlsx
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

              {/* Step 2: 3 Import Modes */}
              <div className="space-y-2">
                <p className="text-xs font-bold text-[#111815]">2. Pilih Mode Impor Data Santri</p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setImportMode('add')}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      importMode === 'add'
                        ? 'border-[#0B4F35] bg-[#EBF4F0]'
                        : 'border-[#E2E8E5] bg-white hover:bg-[#FAFBF9]'
                    }`}
                  >
                    <p className="text-xs font-bold text-[#111815]">Tambahkan Data Baru</p>
                    <p className="text-[11px] text-[#55665F] mt-0.5">
                      Hanya menambah santri baru; NIS yang sudah ada dilewati.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('update')}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      importMode === 'update'
                        ? 'border-[#0B4F35] bg-[#EBF4F0]'
                        : 'border-[#E2E8E5] bg-white hover:bg-[#FAFBF9]'
                    }`}
                  >
                    <p className="text-xs font-bold text-[#111815]">Perbarui Data Lama</p>
                    <p className="text-[11px] text-[#55665F] mt-0.5">
                      Cocokkan NIS untuk perbarui biodata/kelas, sekaligus tambah santri baru.
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('replace_active')}
                    className={`p-3 rounded-xl border text-left transition-colors ${
                      importMode === 'replace_active'
                        ? 'border-amber-600 bg-amber-50'
                        : 'border-[#E2E8E5] bg-white hover:bg-[#FAFBF9]'
                    }`}
                  >
                    <p className="text-xs font-bold text-amber-950">Ganti Daftar Aktif</p>
                    <p className="text-[11px] text-amber-900/80 mt-0.5">
                      Santri aktif di luar Excel diarsipkan aman (+ auto-backup). Nilai & rapor tetap utuh.
                    </p>
                  </button>
                </div>
              </div>

              {parsedExcel && (
                <>
                  {/* Sheet selector if multiple data sheets exist */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#55665F]">
                    <span>
                      Sheet dibaca: <strong className="text-[#111815]">{parsedExcel.sheetName}</strong>{' '}
                      (sheet PETUNJUK otomatis diabaikan)
                    </span>
                    {parsedExcel.availableSheets.length > 1 && importFile && (
                      <select
                        value={parsedExcel.sheetName}
                        onChange={(e) => parseChosenFile(importFile, e.target.value)}
                        className="h-8 px-2 rounded-lg border border-[#CBD5D0] bg-white text-xs"
                      >
                        {parsedExcel.availableSheets.map((sn) => (
                          <option key={sn} value={sn}>
                            Sheet: {sn}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Prompt when file contains BOTH NISN and NISM without NIS */}
                  {parsedExcel.hasBothNisnAndNism && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2">
                      <p className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        File memiliki kolom NISM dan NISN — pilih salah satu untuk dijadikan NIS:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {parsedExcel.nismHeader && (
                          <button
                            type="button"
                            onClick={() => setColMap({ ...colMap, nis: parsedExcel.nismHeader! })}
                            className={`h-8 px-3 rounded-lg font-semibold border ${
                              colMap.nis === parsedExcel.nismHeader
                                ? 'bg-[#0B4F35] text-white border-[#0B4F35]'
                                : 'bg-white border-amber-400 text-amber-950'
                            }`}
                          >
                            Gunakan {parsedExcel.nismHeader} sebagai NIS
                          </button>
                        )}
                        {parsedExcel.nisnHeader && (
                          <button
                            type="button"
                            onClick={() => setColMap({ ...colMap, nis: parsedExcel.nisnHeader! })}
                            className={`h-8 px-3 rounded-lg font-semibold border ${
                              colMap.nis === parsedExcel.nisnHeader
                                ? 'bg-[#0B4F35] text-white border-[#0B4F35]'
                                : 'bg-white border-amber-400 text-amber-950'
                            }`}
                          >
                            Gunakan {parsedExcel.nisnHeader} sebagai NIS
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* NIS Scientific notation / rounding warnings */}
                  {parsedExcel.nisWarnings.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
                      <p className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        Peringatan Format NIS ({parsedExcel.nisWarnings.length} baris):
                      </p>
                      {parsedExcel.nisWarnings.slice(0, 5).map((w, i) => (
                        <p key={i}>
                          Baris {w.rowNumber} ({w.value}): {w.reason}
                        </p>
                      ))}
                    </div>
                  )}

                  {/* Column mapping */}
                  <div>
                    <p className="text-xs font-bold text-[#111815] mb-2">
                      3. Pemetaan Kolom Fleksibel
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {(
                        [
                          ['fullName', 'Nama Santri *'],
                          ['nis', 'NIS *'],
                          ['gender', 'Jenis Kelamin *'],
                          ['className', 'Kelas *'],
                          ['birthPlace', 'Tempat Lahir'],
                          ['birthDate', 'Tanggal Lahir'],
                          ['parentName', 'Nama Orang Tua'],
                          ['parentWhatsapp', 'WhatsApp Orang Tua'],
                          ['address', 'Alamat'],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field}>
                          <label className="block text-[11px] font-medium text-[#55665F] mb-1">
                            {label}
                          </label>
                          <select
                            value={colMap[field] || ''}
                            onChange={(e) => setColMap({ ...colMap, [field]: e.target.value })}
                            className="w-full h-9 px-2 rounded-lg border border-[#CBD5D0] text-xs bg-white"
                          >
                            <option value="">— Abaikan —</option>
                            {parsedExcel.headers.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Live Server Impact Preview */}
                  <div className="p-4 rounded-xl bg-[#FAFBF9] border border-[#E2E8E5] space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold text-[#111815]">
                        4. Pratinjau Dampak Sebelum Impor
                      </p>
                      {previewLoading && (
                        <span className="text-[11px] text-[#55665F]">Menghitung...</span>
                      )}
                    </div>
                    {importPreview && (
                      <>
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
                        {importMode === 'replace_active' && (
                          <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex items-start gap-2">
                            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                            <span>
                              Mode <strong>Ganti Daftar Aktif</strong> akan otomatis membuat cadangan
                              database JSON terlebih dahulu.{' '}
                              <strong>{importPreview.toArchiveCount} santri aktif</strong> di luar
                              Excel akan dipindahkan ke status <strong>Diarsipkan</strong> tanpa
                              menghapus nilai maupun rapor final.
                            </span>
                          </div>
                        )}
                        {importPreview.invalidRows.length > 0 && (
                          <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 space-y-1">
                            <p className="font-bold">
                              {importPreview.invalidRows.length} baris perlu diperiksa:
                            </p>
                            {importPreview.invalidRows.slice(0, 5).map((ir, idx) => (
                              <p key={idx}>
                                Baris {ir.row}: {ir.reason}
                              </p>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}

              {importResult && (
                <div className="p-4 rounded-xl bg-[#EBF4F0] border border-[#0B4F35]/20 text-xs text-[#0B4F35] space-y-1.5">
                  <p className="font-bold">Hasil Impor Data Santri:</p>
                  <p className="font-mono-num">
                    Baru: {importResult.imported} · Diperbarui: {importResult.updated} · Dilewati:{' '}
                    {importResult.skipped}
                    {typeof importResult.archived === 'number' && importResult.archived > 0
                      ? ` · Diarsipkan: ${importResult.archived}`
                      : ''}{' '}
                    · Gagal: {importResult.failed}
                    {importResult.createdClasses && importResult.createdClasses.length > 0
                      ? ` · Kelas baru: ${importResult.createdClasses.length}`
                      : ''}
                    {importResult.backupSnapshotId
                      ? ` · Cadangan #${importResult.backupSnapshotId}`
                      : ''}
                  </p>
                  {importResult.errors.length > 0 && (
                    <ul className="list-disc list-inside text-red-700 pt-1">
                      {importResult.errors.slice(0, 10).map((er, i) => (
                        <li key={i}>
                          Baris {er.row}: {er.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#EEF2F0]">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-xs font-semibold"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={importing || !parsedExcel || parsedExcel.rows.length === 0 || !colMap.fullName}
                  onClick={handleRunImport}
                  className="h-10 px-5 rounded-xl bg-[#0B4F35] hover:bg-[#073825] text-white text-xs font-bold disabled:opacity-50"
                >
                  {importing
                    ? 'Memproses Impor...'
                    : `Proses Impor (${parsedExcel?.rows.length || 0} Baris)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Simple 1-Click Delete Modal for Teachers */}
      {quickDeleteTargets && quickDeleteTargets.length > 0 && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-md overflow-hidden shadow-xl">
            <div className="px-5 py-4 border-b border-[#E2E8E5] flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-700">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-bold font-display">
                  Hapus {quickDeleteTargets.length} Santri?
                </h3>
              </div>
              <button
                type="button"
                disabled={quickDeleting}
                onClick={() => setQuickDeleteTargets(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#55665F] hover:bg-[#F6F8F7]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-[#55665F] leading-relaxed">
                Data santri yang ditandai di bawah ini akan <strong>otomatis terhapus</strong> dari
                daftar kelas, input nilai, ranking, dan rapor di aplikasi.
              </p>
              <div className="bg-[#FAFBF9] border border-[#E2E8E5] rounded-xl p-3 max-h-48 overflow-y-auto space-y-1.5">
                {quickDeleteTargets.slice(0, 10).map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-2 text-xs text-[#111815]"
                  >
                    <span className="font-semibold truncate">{s.fullName}</span>
                    <span className="text-[11px] text-[#55665F] shrink-0">
                      {s.currentClassName || '-'}
                    </span>
                  </div>
                ))}
                {quickDeleteTargets.length > 10 && (
                  <p className="text-[11px] text-[#55665F] pt-1 font-medium">
                    + {quickDeleteTargets.length - 10} santri lainnya
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  disabled={quickDeleting}
                  onClick={() => setQuickDeleteTargets(null)}
                  className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7]"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={quickDeleting}
                  onClick={handleConfirmTeacherQuickDelete}
                  className="h-10 px-5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {quickDeleting ? 'Menghapus...' : 'Ya, Hapus Sekarang'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
