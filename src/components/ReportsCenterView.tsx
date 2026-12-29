import React, { useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import {
  classMatchesGenderTab,
  formatDecimalID,
  getGenderGroupShort,
  getRankingModeLabel,
  getRankingTopLimit,
  getStudentNis,
} from '../shared/academic.ts';
import type {
  AcademicYearDTO,
  AppSettings,
  ClassDTO,
  FullReportCardDTO,
  GenderGroup,
  PromotionDTO,
  PromotionStatus,
  RankingDTO,
  RankingMethod,
  ReportCardSummaryDTO,
  RoleType,
  SemesterDTO,
  UserSession,
} from '../shared/types.ts';
import { ReportSheetF4 } from './ReportSheetF4.tsx';
import {
  AlertTriangle,
  Archive,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  FolderArchive,
  Lock,
  MessageSquareText,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  TrendingUp,
  Unlock,
  Users,
  X,
} from 'lucide-react';

type ReportTab =
  | 'recap'
  | 'ranking'
  | 'notes'
  | 'promotion'
  | 'finalize'
  | 'print'
  | 'archive';

interface ReportsCenterViewProps {
  session: UserSession;
  activeRole: RoleType;
  academicYears: AcademicYearDTO[];
  semesters: SemesterDTO[];
  classes: ClassDTO[];
  selectedSemester: SemesterDTO | null;
  settings: AppSettings;
  initialTab?: string;
  realtimeTick: number;
  onNavigateGrade: (studentId: number) => void;
  onDataMutated: () => void;
}

const STATUS_TEXT: Record<string, { label: string; cls: string }> = {
  belum_diisi: { label: 'Belum Diisi', cls: 'text-[#55665F]' },
  dalam_pengisian: { label: 'Dalam Pengisian', cls: 'text-[#B88B22]' },
  siap_diverifikasi: { label: 'Siap Diverifikasi', cls: 'text-[#0B4F35]' },
  sudah_difinalisasi: { label: 'Difinalisasi & Dikunci', cls: 'text-[#0B4F35] font-bold' },
};

const PROMO_LABELS: Record<PromotionStatus, string> = {
  naik_kelas: 'Naik Kelas',
  tidak_naik: 'Tidak Naik Kelas',
  lulus: 'Lulus',
  belum_diputuskan: 'Belum Diputuskan',
};

export const ReportsCenterView: React.FC<ReportsCenterViewProps> = ({
  session,
  activeRole,
  academicYears,
  semesters,
  classes,
  selectedSemester,
  settings,
  initialTab,
  realtimeTick,
  onNavigateGrade,
  onDataMutated,
}) => {
  const isAdmin = activeRole === 'admin' || activeRole === 'super_admin';
  const hasAnyManageAccess = isAdmin || session.homeroomClassIds.length > 0;

  const [tab, setTab] = useState<ReportTab>((initialTab as ReportTab) || 'recap');
  const [genderTab, setGenderTab] = useState<GenderGroup>('L');
  const [selectedClassId, setSelectedClassId] = useState<number>(0);
  const [archiveSemesterId, setArchiveSemesterId] = useState<number>(0);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [bulkScope, setBulkScope] = useState<'class' | 'selected' | 'all_L' | 'all_P'>('class');
  const [exportProgress, setExportProgress] = useState<{
    label: string;
    current: number;
    total: number;
  } | null>(null);

  const [reports, setReports] = useState<ReportCardSummaryDTO[]>([]);
  const [rankings, setRankings] = useState<RankingDTO[]>([]);
  const [promotions, setPromotions] = useState<PromotionDTO[]>([]);
  const [notesDraft, setNotesDraft] = useState<Record<number, string>>({});
  const [dirtyNoteIds, setDirtyNoteIds] = useState<Set<number>>(new Set());
  const dirtyNoteIdsRef = useRef<Set<number>>(new Set());
  const [generalClassDraft, setGeneralClassDraft] = useState<Record<number, string>>({});
  const [dirtyGeneralClassIds, setDirtyGeneralClassIds] = useState<Set<number>>(new Set());
  const dirtyGeneralClassIdsRef = useRef<Set<number>>(new Set());
  const [savingGeneralClassId, setSavingGeneralClassId] = useState<number | null>(null);
  const dirtyRankingIdsRef = useRef<Set<number>>(new Set());
  const dirtyPromotionIdsRef = useRef<Set<number>>(new Set());
  const lastContextKeyRef = useRef<string>('');
  const lastReportsQueryKeyRef = useRef<string>('');
  const loadSeqRef = useRef<number>(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Preview F4 modal
  const [previewReport, setPreviewReport] = useState<FullReportCardDTO | null>(null);
  const [previewFit, setPreviewFit] = useState<{
    fitsOnOnePage: boolean;
    warnings: string[];
  } | null>(null);
  const [batchPrintReports, setBatchPrintReports] = useState<FullReportCardDTO[]>([]);

  // Selection checkboxes (for Finalize & Print)
  const [selectedStudentIds, setSelectedStudentIds] = useState<Set<number>>(new Set());

  // Unlock modal (Admin only)
  const [unlockTarget, setUnlockTarget] = useState<ReportCardSummaryDTO | null>(null);
  const [unlockReason, setUnlockReason] = useState('');

  // Finalize blocked details
  const [finalizeBlocked, setFinalizeBlocked] = useState<
    Array<{ studentId: number; studentName: string; reasons: string[] }>
  >([]);

  // Next year promotion execution modal (Admin only)
  const [promoteNextOpen, setPromoteNextOpen] = useState(false);
  const [targetYearId, setTargetYearId] = useState<number>(0);

  // Bulk promotion helper
  const [bulkPromoStatus, setBulkPromoStatus] = useState<PromotionStatus>('naik_kelas');
  const [bulkPromoTarget, setBulkPromoTarget] = useState('');

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4500);
  };

  useEffect(() => {
    if (
      initialTab &&
      ['recap', 'ranking', 'notes', 'promotion', 'finalize', 'print', 'archive'].includes(initialTab)
    ) {
      setTab(initialTab as ReportTab);
    }
  }, [initialTab]);

  const effectiveSemester = useMemo(() => {
    if (tab === 'archive' && archiveSemesterId) {
      return semesters.find((s) => s.id === archiveSemesterId) || selectedSemester;
    }
    return selectedSemester;
  }, [tab, archiveSemesterId, semesters, selectedSemester]);

  const allAllowedClasses = useMemo(() => {
    const semYearId = effectiveSemester?.academicYearId;
    let list = classes.filter((c) => (!semYearId || c.academicYearId === semYearId) && c.isActive);
    if (list.length === 0) list = classes.filter((c) => c.isActive);
    if (!isAdmin) {
      const allowedIds = new Set<number>([
        ...session.homeroomClassIds,
        ...session.teacherAssignments.map((a) => a.classId),
      ]);
      list = list.filter((c) => allowedIds.has(c.id));
    }
    return list;
  }, [classes, effectiveSemester, isAdmin, session]);

  const maleClassCount = useMemo(
    () => allAllowedClasses.filter((c) => classMatchesGenderTab(c.genderGroup, 'L')).length,
    [allAllowedClasses]
  );
  const femaleClassCount = useMemo(
    () => allAllowedClasses.filter((c) => classMatchesGenderTab(c.genderGroup, 'P')).length,
    [allAllowedClasses]
  );

  useEffect(() => {
    if (genderTab === 'L' && maleClassCount === 0 && femaleClassCount > 0) {
      setGenderTab('P');
    } else if (genderTab === 'P' && femaleClassCount === 0 && maleClassCount > 0) {
      setGenderTab('L');
    }
  }, [genderTab, maleClassCount, femaleClassCount]);

  const scopedClasses = useMemo(
    () => allAllowedClasses.filter((c) => classMatchesGenderTab(c.genderGroup, genderTab)),
    [allAllowedClasses, genderTab]
  );

  useEffect(() => {
    if (scopedClasses.length > 0) {
      if (!scopedClasses.some((c) => c.id === selectedClassId)) {
        setSelectedClassId(scopedClasses[0].id);
      }
    } else if (selectedClassId !== 0) {
      setSelectedClassId(0);
    }
  }, [scopedClasses, selectedClassId]);

  const canManage = isAdmin || (selectedClassId > 0 && session.homeroomClassIds.includes(selectedClassId));

  useEffect(() => {
    if (effectiveSemester?.number !== 2 && tab === 'promotion') {
      setTab('recap');
    }
  }, [effectiveSemester, tab]);

  const currentClass = scopedClasses.find((c) => c.id === selectedClassId) || null;

  const loadTabData = async (isBackgroundRefresh = false, forceReports = true) => {
    const seq = ++loadSeqRef.current;
    if (!effectiveSemester || !selectedClassId) {
      lastContextKeyRef.current = '';
      lastReportsQueryKeyRef.current = '';
      dirtyNoteIdsRef.current.clear();
      dirtyGeneralClassIdsRef.current.clear();
      dirtyRankingIdsRef.current.clear();
      dirtyPromotionIdsRef.current.clear();
      setDirtyNoteIds(new Set());
      setDirtyGeneralClassIds(new Set());
      setReports([]);
      setRankings([]);
      setPromotions([]);
      return;
    }
    const ctxKey = `${effectiveSemester.id}:${selectedClassId}`;
    const isSameContext = lastContextKeyRef.current === ctxKey;
    if (!isSameContext) {
      lastContextKeyRef.current = ctxKey;
      lastReportsQueryKeyRef.current = '';
      dirtyNoteIdsRef.current.clear();
      dirtyGeneralClassIdsRef.current.clear();
      dirtyRankingIdsRef.current.clear();
      dirtyPromotionIdsRef.current.clear();
      setDirtyNoteIds(new Set());
      setDirtyGeneralClassIds(new Set());
    }
    const qs = new URLSearchParams({
      semesterId: String(effectiveSemester.id),
      classId: String(selectedClassId),
      ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
      ...(search.trim() ? { q: search.trim() } : {}),
    });
    const reportsQueryKey = qs.toString();
    const shouldFetchReports =
      forceReports || isBackgroundRefresh || lastReportsQueryKeyRef.current !== reportsQueryKey;

    if (!isBackgroundRefresh || !isSameContext) {
      setLoading(true);
    }
    setLoadError(null);
    try {
      if (shouldFetchReports) {
        const repList = await apiRequest<ReportCardSummaryDTO[]>(`/reports?${reportsQueryKey}`);
        if (seq !== loadSeqRef.current) return;
        lastReportsQueryKeyRef.current = reportsQueryKey;
        setReports(repList);

        // Preserve unsaved Nasehat & Motivasi notes during realtime sync / polling!
        setNotesDraft((prev) => {
          const nextNotes: Record<number, string> = {};
          for (const r of repList) {
            if (isSameContext && dirtyNoteIdsRef.current.has(r.studentId) && prev[r.studentId] !== undefined) {
              nextNotes[r.studentId] = prev[r.studentId];
            } else {
              nextNotes[r.studentId] = r.homeroomNote || '';
            }
          }
          return nextNotes;
        });

        // Preserve unsaved Kelas Umum inputs during realtime sync / polling!
        setGeneralClassDraft((prev) => {
          const nextGC: Record<number, string> = {};
          for (const r of repList) {
            if (
              isSameContext &&
              dirtyGeneralClassIdsRef.current.has(r.studentId) &&
              prev[r.studentId] !== undefined
            ) {
              nextGC[r.studentId] = prev[r.studentId];
            } else {
              nextGC[r.studentId] = r.generalClass || '';
            }
          }
          return nextGC;
        });
      }

      if (canManage && selectedClassId) {
        if (tab === 'ranking') {
          const rkList = await apiRequest<RankingDTO[]>(
            `/rankings?classId=${selectedClassId}&semesterId=${effectiveSemester.id}`
          );
          if (seq !== loadSeqRef.current) return;
          setRankings((prev) => {
            if (!isBackgroundRefresh || !isSameContext || dirtyRankingIdsRef.current.size === 0) {
              return rkList;
            }
            const prevMap = new Map(prev.map((x) => [x.studentId, x]));
            return rkList.map((srv) =>
              dirtyRankingIdsRef.current.has(srv.studentId) && prevMap.has(srv.studentId)
                ? prevMap.get(srv.studentId)!
                : srv
            );
          });
        }
        if (tab === 'promotion' && effectiveSemester.number === 2) {
          const prList = await apiRequest<PromotionDTO[]>(
            `/promotions?classId=${selectedClassId}&semesterId=${effectiveSemester.id}`
          );
          if (seq !== loadSeqRef.current) return;
          setPromotions((prev) => {
            if (!isBackgroundRefresh || !isSameContext || dirtyPromotionIdsRef.current.size === 0) {
              return prList;
            }
            const prevMap = new Map(prev.map((x) => [x.studentId, x]));
            return prList.map((srv) =>
              dirtyPromotionIdsRef.current.has(srv.studentId) && prevMap.has(srv.studentId)
                ? prevMap.get(srv.studentId)!
                : srv
            );
          });
        }
      }
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      const msg = err instanceof ApiError ? err.message : 'Gagal memuat data rapor dari server.';
      setLoadError(msg);
      showToast('error', msg);
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    const ctxKey = `${effectiveSemester?.id ?? 0}:${selectedClassId}`;
    const isBg = lastContextKeyRef.current === ctxKey && realtimeTick > 0;
    loadTabData(isBg, false);
  }, [effectiveSemester?.id, selectedClassId, tab, statusFilter, realtimeTick]);

  // --- PREVIEW, PDF, WORD (.docx), EXCEL (.xlsx) & PRINT ---
  const openF4Preview = async (studentId: number) => {
    if (!effectiveSemester) return;
    setBusy(true);
    try {
      const res = await apiRequest<{
        report: FullReportCardDTO;
        fitCheck: { fitsOnOnePage: boolean; warnings: string[] };
      }>(`/reports/student/${studentId}?semesterId=${effectiveSemester.id}`);
      setPreviewReport(res.report);
      setPreviewFit(res.fitCheck);
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal membuka pratinjau F4.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadSingleFormat = async (
    studentId: number,
    format: 'pdf' | 'word' | 'excel'
  ) => {
    if (!effectiveSemester) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ report: FullReportCardDTO }>(
        `/reports/student/${studentId}?semesterId=${effectiveSemester.id}`
      );
      if (format === 'pdf') {
        const { downloadSingleReportPDF } = await import('../lib/pdfGenerator.ts');
        await downloadSingleReportPDF(res.report);
        showToast('success', 'PDF rapor F4 berhasil diunduh.');
      } else if (format === 'word') {
        const { downloadReportWordSingle } = await import('../lib/wordReportGenerator.ts');
        await downloadReportWordSingle(res.report);
        showToast('success', 'Rapor Word (.docx) berhasil diunduh.');
      } else {
        const { downloadReportExcelSingle } = await import('../lib/excelReportGenerator.ts');
        await downloadReportExcelSingle(res.report);
        showToast('success', 'Rapor Excel (.xlsx) siap cetak berhasil diunduh.');
      }
    } catch (err) {
      showToast(
        'error',
        err instanceof ApiError ? err.message : `Gagal mengunduh rapor (${format.toUpperCase()}).`
      );
    } finally {
      setBusy(false);
    }
  };

  const fetchBulkReports = async (
    scope: 'class' | 'selected' | 'all_L' | 'all_P'
  ): Promise<{ reports: FullReportCardDTO[]; classLabel: string; genderLabel: string } | null> => {
    if (!effectiveSemester) return null;
    if (scope === 'selected' && selectedStudentIds.size === 0) {
      showToast('error', 'Centang minimal satu santri terlebih dahulu.');
      return null;
    }
    if ((scope === 'class' || scope === 'selected') && !selectedClassId) {
      showToast('error', 'Pilih kelas terlebih dahulu.');
      return null;
    }

    const body: Record<string, unknown> = { semesterId: effectiveSemester.id };
    let classLabel = currentClass?.name || 'Kelas';
    let genderLabel =
      currentClass?.genderGroup === 'LP'
        ? 'Ikhwan_Akhwat'
        : genderTab === 'P'
        ? 'Perempuan'
        : 'Laki-laki';

    if (scope === 'selected') {
      body.classId = selectedClassId;
      body.studentIds = Array.from(selectedStudentIds);
      classLabel = `${currentClass?.name || 'Kelas'}_Terpilih`;
    } else if (scope === 'class') {
      body.classId = selectedClassId;
    } else if (scope === 'all_L') {
      body.genderGroup = 'L';
      classLabel = 'Semua_Kelas';
      genderLabel = 'Laki-laki';
    } else if (scope === 'all_P') {
      body.genderGroup = 'P';
      classLabel = 'Semua_Kelas';
      genderLabel = 'Perempuan';
    }

    const res = await apiRequest<{ reports: FullReportCardDTO[] }>('/reports/bulk-full', {
      method: 'POST',
      body,
    });
    if (res.reports.length === 0) {
      showToast('error', 'Tidak ada rapor ditemukan untuk cakupan yang dipilih.');
      return null;
    }
    return { reports: res.reports, classLabel, genderLabel };
  };

  const handleBulkExport = async (
    format: 'pdf' | 'word_combined' | 'word_zip' | 'excel_workbook' | 'excel_zip'
  ) => {
    setBusy(true);
    setExportProgress({ label: 'Mengambil data rapor...', current: 0, total: 1 });
    try {
      const data = await fetchBulkReports(bulkScope);
      if (!data) return;
      const { reports: list, classLabel, genderLabel } = data;
      setExportProgress({
        label: `Menyusun ${list.length} rapor (${format.toUpperCase()})...`,
        current: 0,
        total: list.length,
      });

      if (format === 'pdf') {
        const { downloadBatchReportsPDF } = await import('../lib/pdfGenerator.ts');
        await downloadBatchReportsPDF(list, classLabel, genderLabel);
        showToast('success', `${list.length} rapor F4 PDF berhasil digabung dan diunduh.`);
      } else if (format === 'word_combined') {
        const { downloadReportWordBulkCombined } = await import('../lib/wordReportGenerator.ts');
        await downloadReportWordBulkCombined(list, classLabel, genderLabel);
        showToast('success', `${list.length} rapor Word (.docx) gabungan berhasil diunduh.`);
      } else if (format === 'word_zip') {
        const { downloadReportWordBulkZip } = await import('../lib/wordReportGenerator.ts');
        await downloadReportWordBulkZip(list, classLabel, genderLabel, (cur, tot) =>
          setExportProgress({ label: 'Membuat ZIP Word (.docx)...', current: cur, total: tot })
        );
        showToast('success', `${list.length} file Word (.docx) berhasil dikemas dalam ZIP.`);
      } else if (format === 'excel_workbook') {
        const { downloadReportExcelBulkWorkbook } = await import('../lib/excelReportGenerator.ts');
        await downloadReportExcelBulkWorkbook(list, classLabel, genderLabel);
        showToast('success', `${list.length} sheet rapor Excel (.xlsx) berhasil diunduh.`);
      } else if (format === 'excel_zip') {
        const { downloadReportExcelBulkZip } = await import('../lib/excelReportGenerator.ts');
        await downloadReportExcelBulkZip(list, classLabel, genderLabel, (cur, tot) =>
          setExportProgress({ label: 'Membuat ZIP Excel (.xlsx)...', current: cur, total: tot })
        );
        showToast('success', `${list.length} file Excel (.xlsx) berhasil dikemas dalam ZIP.`);
      }
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal membuat unduhan massal rapor.');
    } finally {
      setBusy(false);
      setExportProgress(null);
    }
  };

  const handlePrintClass = async () => {
    setBusy(true);
    try {
      const data = await fetchBulkReports(selectedStudentIds.size > 0 ? 'selected' : bulkScope);
      if (!data) return;
      setBatchPrintReports(data.reports);
      setTimeout(() => {
        window.print();
      }, 350);
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menyiapkan cetak massal.');
    } finally {
      setBusy(false);
    }
  };

  // --- RANKING HANDLERS ---
  const handleCalculateRankings = async (revertToAuto: boolean) => {
    if (!effectiveSemester || !selectedClassId) return;
    setBusy(true);
    try {
      await apiRequest('/rankings/calculate', {
        method: 'POST',
        body: { classId: selectedClassId, semesterId: effectiveSemester.id, revertToAuto },
      });
      showToast(
        'success',
        revertToAuto
          ? 'Seluruh ranking dikembalikan ke perhitungan otomatis.'
          : 'Ranking otomatis kelas berhasil dihitung ulang.'
      );
      await loadTabData();
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menghitung ranking.');
    } finally {
      setBusy(false);
    }
  };

  const updateRankingRow = (studentId: number, patch: Partial<RankingDTO>) => {
    dirtyRankingIdsRef.current.add(studentId);
    setRankings((prev) =>
      prev.map((r) => (r.studentId === studentId ? { ...r, ...patch } : r))
    );
  };

  const handleSaveManualRankings = async () => {
    if (!effectiveSemester || !selectedClassId) return;
    setBusy(true);
    try {
      await apiRequest('/rankings/manual', {
        method: 'POST',
        body: {
          classId: selectedClassId,
          semesterId: effectiveSemester.id,
          items: rankings.map((r) => ({
            studentId: r.studentId,
            manualRank: r.method === 'auto' ? null : r.manualRank ?? r.officialRank,
            method: r.method,
            manualReason: r.manualReason,
            progressText: r.progressText,
            isSharedRank: r.isSharedRank,
          })),
        },
      });
      showToast('success', 'Perubahan ranking kelas berhasil disimpan dan dicatat di riwayat.');
      dirtyRankingIdsRef.current.clear();
      await loadTabData();
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan ranking.');
    } finally {
      setBusy(false);
    }
  };

  const handleFinalizeRankings = async () => {
    if (!effectiveSemester || !selectedClassId) return;
    setBusy(true);
    try {
      await apiRequest('/rankings/finalize', {
        method: 'POST',
        body: { classId: selectedClassId, semesterId: effectiveSemester.id },
      });
      showToast('success', 'Ranking kelas berhasil difinalisasi.');
      await loadTabData();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal memfinalisasi ranking.');
    } finally {
      setBusy(false);
    }
  };

  // --- HOMEROOM NOTES ---
  const handleSaveNote = async (studentId: number) => {
    if (!effectiveSemester || !selectedClassId) return;
    try {
      await apiRequest('/homeroom-notes', {
        method: 'POST',
        body: {
          studentId,
          classId: selectedClassId,
          semesterId: effectiveSemester.id,
          noteText: notesDraft[studentId] || '',
        },
      });
      dirtyNoteIdsRef.current.delete(studentId);
      setDirtyNoteIds(new Set(dirtyNoteIdsRef.current));
      showToast('success', 'Catatan wali kelas berhasil disimpan.');
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan catatan.');
    }
  };

  const handleSaveGeneralClass = async (studentId: number) => {
    if (!effectiveSemester) return;
    setSavingGeneralClassId(studentId);
    try {
      const val = (generalClassDraft[studentId] || '').trim();
      const res = await apiRequest<{ ok: boolean; id: number; generalClass: string }>(
        `/students/${studentId}/general-class`,
        {
          method: 'PUT',
          body: {
            generalClass: val,
            semesterId: effectiveSemester.id,
          },
        }
      );
      dirtyGeneralClassIdsRef.current.delete(studentId);
      setDirtyGeneralClassIds(new Set(dirtyGeneralClassIdsRef.current));
      setGeneralClassDraft((prev) => ({ ...prev, [studentId]: res.generalClass }));
      setReports((prev) =>
        prev.map((item) =>
          item.studentId === studentId ? { ...item, generalClass: res.generalClass } : item
        )
      );
      showToast('success', 'Kelas Umum santri berhasil disimpan.');
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan Kelas Umum.');
    } finally {
      setSavingGeneralClassId(null);
    }
  };

  // --- PROMOTIONS ---
  const updatePromotionRow = (studentId: number, patch: Partial<PromotionDTO>) => {
    dirtyPromotionIdsRef.current.add(studentId);
    setPromotions((prev) =>
      prev.map((p) => (p.studentId === studentId ? { ...p, ...patch } : p))
    );
  };

  const applyBulkPromotion = () => {
    const targetIds = selectedStudentIds.size > 0 ? selectedStudentIds : null;
    setPromotions((prev) =>
      prev.map((p) => {
        if (targetIds && !targetIds.has(p.studentId)) return p;
        dirtyPromotionIdsRef.current.add(p.studentId);
        return {
          ...p,
          status: bulkPromoStatus,
          targetClassName: bulkPromoStatus === 'naik_kelas' ? bulkPromoTarget || p.targetClassName : '',
        };
      })
    );
    showToast('success', 'Keputusan massal diterapkan pada daftar. Klik Simpan untuk menyimpan.');
  };

  const handleSavePromotions = async (approve: boolean) => {
    if (!effectiveSemester || !selectedClassId) return;
    setBusy(true);
    try {
      await apiRequest('/promotions/batch', {
        method: 'POST',
        body: {
          classId: selectedClassId,
          semesterId: effectiveSemester.id,
          approve,
          items: promotions.map((p) => ({
            studentId: p.studentId,
            status: p.status,
            targetClassName: p.targetClassName,
            internalReason: p.internalReason,
            reportNote: p.reportNote,
          })),
        },
      });
      showToast(
        'success',
        approve
          ? 'Keputusan kenaikan kelas berhasil disahkan oleh Admin.'
          : 'Keputusan kenaikan kelas berhasil disimpan.'
      );
      dirtyPromotionIdsRef.current.clear();
      await loadTabData();
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan keputusan.');
    } finally {
      setBusy(false);
    }
  };

  const handleExecutePromoteNextYear = async () => {
    if (!effectiveSemester || !selectedClassId || !targetYearId) return;
    setBusy(true);
    try {
      const res = await apiRequest<{
        promotedCount: number;
        retainedCount: number;
        alumniCount: number;
      }>('/promotions/execute-next-year', {
        method: 'POST',
        body: {
          sourceSemesterId: effectiveSemester.id,
          classId: selectedClassId,
          targetAcademicYearId: targetYearId,
        },
      });
      showToast(
        'success',
        `Promosi selesai: ${res.promotedCount} naik kelas, ${res.retainedCount} tetap, ${res.alumniCount} lulus/alumni.`
      );
      setPromoteNextOpen(false);
      await loadTabData();
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menjalankan promosi santri.');
    } finally {
      setBusy(false);
    }
  };

  // --- FINALIZATION & UNLOCK ---
  const handleFinalizeReports = async (studentIds: number[], forceIgnoreLengthWarning = false) => {
    if (!effectiveSemester || !selectedClassId || studentIds.length === 0) return;
    setBusy(true);
    setFinalizeBlocked([]);
    try {
      const res = await apiRequest<{
        finalizedCount: number;
        blocked: Array<{ studentId: number; studentName: string; reasons: string[] }>;
      }>('/reports/finalize', {
        method: 'POST',
        body: {
          semesterId: effectiveSemester.id,
          classId: selectedClassId,
          studentIds,
          forceIgnoreLengthWarning,
        },
      });
      if (res.blocked.length > 0) {
        setFinalizeBlocked(res.blocked);
        showToast(
          'error',
          `${res.finalizedCount} rapor difinalisasi, ${res.blocked.length} rapor belum memenuhi syarat.`
        );
      } else {
        showToast('success', `${res.finalizedCount} rapor berhasil difinalisasi dan dikunci.`);
      }
      await loadTabData();
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal memfinalisasi rapor.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockReport = async () => {
    if (!unlockTarget || !effectiveSemester) return;
    if (unlockReason.trim().length < 5) {
      showToast('error', 'Alasan pembukaan kunci wajib diisi (minimal 5 karakter).');
      return;
    }
    setBusy(true);
    try {
      await apiRequest('/reports/unlock', {
        method: 'POST',
        body: {
          studentId: unlockTarget.studentId,
          semesterId: effectiveSemester.id,
          reason: unlockReason.trim(),
        },
      });
      showToast('success', `Kunci rapor ${unlockTarget.studentName} berhasil dibuka.`);
      setUnlockTarget(null);
      setUnlockReason('');
      await loadTabData();
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal membuka kunci rapor.');
    } finally {
      setBusy(false);
    }
  };

  const toggleSelectStudent = (sid: number) => {
    setSelectedStudentIds((prev) => {
      const next = new Set(prev);
      if (next.has(sid)) next.delete(sid);
      else next.add(sid);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedStudentIds.size === reports.length) {
      setSelectedStudentIds(new Set());
    } else {
      setSelectedStudentIds(new Set(reports.map((r) => r.studentId)));
    }
  };

  const promoSummary = useMemo(() => {
    return {
      naik: promotions.filter((p) => p.status === 'naik_kelas').length,
      tidak: promotions.filter((p) => p.status === 'tidak_naik').length,
      lulus: promotions.filter((p) => p.status === 'lulus').length,
      belum: promotions.filter((p) => p.status === 'belum_diputuskan').length,
    };
  }, [promotions]);

  const tabs: Array<{ id: ReportTab; label: string; icon: React.ReactNode; visible: boolean }> = [
    { id: 'recap', label: 'Rekap Nilai', icon: <ClipboardCheck className="w-4 h-4" />, visible: true },
    { id: 'ranking', label: 'Ranking', icon: <Award className="w-4 h-4" />, visible: hasAnyManageAccess },
    {
      id: 'notes',
      label: 'Catatan Wali Kelas',
      icon: <MessageSquareText className="w-4 h-4" />,
      visible: hasAnyManageAccess,
    },
    {
      id: 'promotion',
      label: 'Kenaikan Kelas',
      icon: <TrendingUp className="w-4 h-4" />,
      visible: hasAnyManageAccess && effectiveSemester?.number === 2,
    },
    {
      id: 'finalize',
      label: 'Finalisasi',
      icon: <ShieldCheck className="w-4 h-4" />,
      visible: hasAnyManageAccess,
    },
    {
      id: 'print',
      label: 'Unduh & Cetak Rapor',
      icon: <Printer className="w-4 h-4" />,
      visible: hasAnyManageAccess,
    },
    { id: 'archive', label: 'Arsip Rapor', icon: <Archive className="w-4 h-4" />, visible: true },
  ];

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`px-4 py-3 rounded-xl border text-sm font-medium no-print ${
            toast.type === 'success'
              ? 'bg-[#EBF4F0] border-[#0B4F35]/30 text-[#0B4F35]'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* Gender Separation Tabs: SANTRI LAKI-LAKI | SANTRI PEREMPUAN */}
      <div className="grid grid-cols-2 gap-3 no-print">
        {(
          [
            {
              key: 'L' as GenderGroup,
              label: 'SANTRI LAKI-LAKI',
              count: maleClassCount,
              activeCls: 'bg-[#0B4F35] text-white border-[#0B4F35] shadow-sm',
            },
            {
              key: 'P' as GenderGroup,
              label: 'SANTRI PEREMPUAN',
              count: femaleClassCount,
              activeCls: 'bg-[#7D5B0B] text-white border-[#7D5B0B] shadow-sm',
            },
          ] as const
        ).map((g) => (
          <button
            key={g.key}
            type="button"
            onClick={() => {
              setGenderTab(g.key);
              setSelectedStudentIds(new Set());
            }}
            className={`h-12 px-4 rounded-2xl border text-xs sm:text-sm font-bold flex items-center justify-center gap-2 transition-all ${
              genderTab === g.key
                ? g.activeCls
                : 'bg-white border-[#E2E8E5] text-[#55665F] hover:border-[#0B4F35]/40'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            <span>{g.label}</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-mono-num ${
                genderTab === g.key ? 'bg-white/20 text-white' : 'bg-[#F2F5F3] text-[#111815]'
              }`}
            >
              {g.count} kelas
            </span>
          </button>
        ))}
      </div>

      {/* Navigation Tabs + Class Selector */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4 space-y-3 no-print">
        <div className="flex flex-wrap gap-1.5">
          {tabs
            .filter((t) => t.visible)
            .map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setSelectedStudentIds(new Set());
                }}
                className={`h-10 px-3.5 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors ${
                  tab === t.id
                    ? 'bg-[#0B4F35] text-white'
                    : 'text-[#55665F] hover:bg-[#F6F8F7] hover:text-[#111815]'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
        </div>

        <div className="pt-3 border-t border-[#EEF2F0] flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-3">
          {tab === 'archive' && (
            <select
              value={archiveSemesterId || effectiveSemester?.id || ''}
              onChange={(e) => setArchiveSemesterId(Number(e.target.value))}
              className="h-11 px-3.5 rounded-xl border border-[#CBD5D0] bg-white text-sm font-medium"
            >
              {semesters.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.academicYearName} — Semester {s.number} ({s.name})
                </option>
              ))}
            </select>
          )}

          <select
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(Number(e.target.value))}
            className="h-11 px-3.5 rounded-xl border border-[#CBD5D0] bg-white text-sm font-semibold text-[#111815]"
          >
            {scopedClasses.length === 0 ? (
              <option value={0}>
                Belum ada kelas {genderTab === 'P' ? 'Perempuan' : 'Laki-laki'}
              </option>
            ) : (
              scopedClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  Kelas {c.name} ({getGenderGroupShort(c.genderGroup)})
                </option>
              ))
            )}
          </select>

          {currentClass?.genderGroup === 'LP' && (
            <span className="text-xs px-3 py-2 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 font-medium">
              Kelas Gabungan Ikhwan &amp; Akhwat · Peringkat &amp; rekap mencakup seluruh santri
            </span>
          )}

          {!isAdmin && selectedClassId > 0 && !canManage && (
            <span className="text-xs px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 font-medium">
              Mode Guru Mapel pada kelas ini (Fitur Wali Kelas aktif di kelas perwalian Anda)
            </span>
          )}

          {(tab === 'recap' || tab === 'print' || tab === 'archive') && (
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') loadTabData();
                }}
                placeholder="Cari nama santri atau NIS..."
                className="w-full h-11 pl-10 pr-4 rounded-xl border border-[#CBD5D0] bg-[#FAFBF9] text-sm"
              />
            </div>
          )}

          {tab === 'recap' && (
            <>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-11 px-3 rounded-xl border border-[#CBD5D0] bg-white text-sm"
              >
                <option value="all">Semua Status</option>
                <option value="belum_diisi">Belum Diisi</option>
                <option value="dalam_pengisian">Dalam Pengisian</option>
                <option value="siap_diverifikasi">Siap Diverifikasi</option>
                <option value="sudah_difinalisasi">Sudah Difinalisasi</option>
              </select>
              <button
                type="button"
                onClick={async () => {
                  const { exportReportsRecapToExcel } = await import('../lib/excelUtils.ts');
                  exportReportsRecapToExcel(reports, currentClass?.name || 'Rapor_PQPS');
                }}
                className="h-11 px-3.5 rounded-xl border border-[#CBD5D0] bg-white text-xs font-semibold text-[#111815] flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#0B4F35]" />
                Ekspor Rekap
              </button>
            </>
          )}
        </div>
      </div>

      {/* TAB 1 & 7: RECAP / ARCHIVE */}
      {(tab === 'recap' || tab === 'archive') && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden no-print">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E5] bg-[#F7FAF8] text-xs font-semibold text-[#55665F]">
                  <th className="py-3.5 px-4">Nama Santri</th>
                  <th className="py-3.5 px-4">Kelengkapan</th>
                  <th className="py-3.5 px-4">Rata-rata</th>
                  <th className="py-3.5 px-4">Ranking</th>
                  <th className="py-3.5 px-4">Status Rapor</th>
                  <th className="py-3.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-sm">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#55665F]">
                      Memuat rekap rapor...
                    </td>
                  </tr>
                ) : loadError ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center space-y-2.5">
                      <p className="text-sm font-bold text-red-700">Gagal memuat data rapor</p>
                      <p className="text-xs text-red-600 max-w-md mx-auto">{loadError}</p>
                      <button
                        type="button"
                        onClick={() => loadTabData()}
                        className="h-9 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825]"
                      >
                        Coba Muat Ulang
                      </button>
                    </td>
                  </tr>
                ) : reports.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#55665F]">
                      Belum ada data rapor pada kelas dan semester ini.
                    </td>
                  </tr>
                ) : (
                  reports.map((r) => {
                    const stInfo = STATUS_TEXT[r.status] || STATUS_TEXT.belum_diisi;
                    return (
                      <tr key={r.studentId} className="hover:bg-[#FAFBF9]">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#111815]">{r.studentName}</p>
                          <p className="text-xs font-mono-num text-[#55665F]">
                            NIS {getStudentNis(r) || '-'} · {r.className}
                          </p>
                        </td>
                        <td className="py-3 px-4 font-mono-num text-xs">
                          <span
                            className={
                              r.completedSubjects >= r.totalSubjects
                                ? 'text-[#0B4F35] font-bold'
                                : 'text-[#B88B22] font-semibold'
                            }
                          >
                            {r.completedSubjects}/{r.totalSubjects} mapel
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono-num font-bold text-[#111815]">
                          {formatDecimalID(r.averageScore, 2)}
                        </td>
                        <td className="py-3 px-4 font-mono-num text-xs">
                          {r.officialRank ? (
                            <span className="font-bold text-[#0B4F35]">
                              #{r.officialRank} / {r.totalParticipants}
                            </span>
                          ) : (
                            <span className="text-[#55665F]">—</span>
                          )}
                          {r.rankingMethod !== 'auto' && (
                            <span className="text-[#B88B22] ml-1">· Manual</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <span className={stInfo.cls}>{stInfo.label}</span>
                          {r.needsReverification && (
                            <p className="text-[11px] text-amber-700 mt-0.5">
                              Perlu verifikasi ulang
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => openF4Preview(r.studentId)}
                              className="h-9 px-2.5 rounded-lg border border-[#CBD5D0] bg-white text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5 text-[#0B4F35]" />
                              Pratinjau
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDownloadSingleFormat(r.studentId, 'pdf')}
                              className="h-9 px-2.5 rounded-lg border border-[#0B4F35]/30 bg-[#EBF4F0] text-[#0B4F35] text-xs font-semibold hover:bg-[#DCECE5] inline-flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" />
                              PDF
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDownloadSingleFormat(r.studentId, 'word')}
                              className="h-9 px-2 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 text-xs font-semibold hover:bg-blue-100 inline-flex items-center gap-1"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              Word
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleDownloadSingleFormat(r.studentId, 'excel')}
                              className="h-9 px-2 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold hover:bg-emerald-100 inline-flex items-center gap-1"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              Excel
                            </button>
                            {!r.isLocked && tab === 'recap' && (
                              <button
                                type="button"
                                onClick={() => onNavigateGrade(r.studentId)}
                                className="h-9 px-2.5 rounded-lg border border-[#CBD5D0] text-xs font-semibold text-[#55665F] hover:text-[#111815]"
                              >
                                Nilai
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
        </div>
      )}

      {/* TAB 2: RANKING (OTOMATIS + MANUAL + PERKEMBANGAN) */}
      {tab === 'ranking' && canManage && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4 no-print">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h3 className="text-base font-bold font-display text-[#111815]">
                Pengaturan Ranking Kelas {currentClass?.name}
              </h3>
              <p className="text-xs text-[#55665F] mt-0.5">
                Kebijakan aktif: <strong className="text-[#0B4F35]">{getRankingModeLabel(settings)}</strong> · Ranking otomatis memakai standar kompetisi (1, 2, 2, 4) dari rata-rata asli. Nilai rata-rata seluruh santri tetap tampil untuk evaluasi internal.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCalculateRankings(false)}
                className="h-10 px-3.5 rounded-xl border border-[#CBD5D0] bg-white text-xs font-semibold text-[#111815] flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#0B4F35]" />
                Hitung Otomatis
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCalculateRankings(true)}
                className="h-10 px-3.5 rounded-xl border border-[#CBD5D0] bg-white text-xs font-semibold text-[#55665F] flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Kembalikan Otomatis
              </button>
              <button
                type="button"
                disabled={busy || getRankingTopLimit(settings) === 0}
                onClick={handleSaveManualRankings}
                className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                Simpan Ranking
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleFinalizeRankings}
                className="h-10 px-3.5 rounded-xl bg-[#FBF6E8] border border-[#B88B22]/40 text-[#7D5B0B] text-xs font-semibold flex items-center gap-1.5"
              >
                <Lock className="w-3.5 h-3.5" />
                Finalisasi Ranking
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { exportRankingsToExcel } = await import('../lib/excelUtils.ts');
                  exportRankingsToExcel(rankings, currentClass?.name || 'Ranking');
                }}
                className="h-10 px-3 rounded-xl border border-[#CBD5D0] bg-white text-xs font-semibold text-[#111815]"
              >
                Excel
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#E2E8E5] rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E8E5] bg-[#F7FAF8] text-xs font-semibold text-[#55665F]">
                  <th className="py-3 px-3">Santri</th>
                  <th className="py-3 px-3">Rata-rata</th>
                  <th className="py-3 px-3">Auto</th>
                  <th className="py-3 px-3">Mode & Peringkat Resmi</th>
                  <th className="py-3 px-3">Sem Lalu & Perkembangan</th>
                  <th className="py-3 px-3">Alasan Manual</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0] text-xs">
                {(() => {
                  const activeLimit = getRankingTopLimit(settings);
                  const rankingDisabled = activeLimit === 0;
                  const maxManualInput =
                    activeLimit === null
                      ? Math.max(rankings.length, 1)
                      : activeLimit === 0
                      ? 0
                      : Math.min(activeLimit, Math.max(rankings.length, 1));
                  return rankings.map((r) => (
                    <tr key={r.studentId} className="hover:bg-[#FAFBF9]">
                      <td className="py-3 px-3 align-top">
                        <p className="font-semibold text-[#111815] text-sm">{r.studentName}</p>
                        <p className="font-mono-num text-[#55665F]">
                          {r.completedSubjects}/{r.totalRequiredSubjects} mapel
                          {r.needsReverification && (
                            <span className="text-amber-700 ml-1">· Perlu cek ulang</span>
                          )}
                        </p>
                      </td>
                      <td className="py-3 px-3 align-top font-mono-num font-bold text-sm text-[#111815]">
                        {formatDecimalID(r.averageScore, 2)}
                      </td>
                      <td className="py-3 px-3 align-top font-mono-num font-semibold text-[#55665F]">
                        {r.autoRank ? `#${r.autoRank}` : '—'}
                      </td>
                      <td className="py-3 px-3 align-top space-y-1.5 min-w-[190px]">
                        <div className="flex items-center gap-1.5">
                          <select
                            disabled={rankingDisabled || (r.isFinalized && !isAdmin)}
                            value={r.method}
                            onChange={(e) => {
                              const nextMethod = e.target.value as RankingMethod;
                              const fallbackRank = r.manualRank ?? r.autoRank ?? null;
                              updateRankingRow(r.studentId, {
                                method: nextMethod,
                                manualRank: nextMethod === 'auto' ? null : fallbackRank,
                                officialRank: nextMethod === 'auto' ? r.autoRank : fallbackRank,
                              });
                            }}
                            className="h-9 px-2 rounded-lg border border-[#CBD5D0] bg-white text-xs disabled:bg-[#F2F5F3]"
                          >
                            <option value="auto">Otomatis</option>
                            <option value="auto_edited">Otomatis Diedit</option>
                            <option value="manual">Manual</option>
                          </select>
                          <input
                            type="number"
                            min={1}
                            max={Math.max(maxManualInput, 1)}
                            disabled={
                              rankingDisabled || r.method === 'auto' || (r.isFinalized && !isAdmin)
                            }
                            placeholder="—"
                            value={
                              r.method === 'auto'
                                ? r.autoRank ?? ''
                                : r.manualRank ?? r.officialRank ?? ''
                            }
                            onChange={(e) => {
                              const val = e.target.value ? Number(e.target.value) : null;
                              updateRankingRow(r.studentId, {
                                manualRank: val,
                                officialRank: val,
                              });
                            }}
                            className="w-16 h-9 px-2 rounded-lg border border-[#CBD5D0] text-center font-mono-num font-bold disabled:bg-[#F2F5F3]"
                          />
                        </div>
                        {r.method !== 'auto' && !rankingDisabled && (
                          <label className="flex items-center gap-1.5 text-[11px] text-[#55665F]">
                            <input
                              type="checkbox"
                              checked={r.isSharedRank}
                              onChange={(e) =>
                                updateRankingRow(r.studentId, { isSharedRank: e.target.checked })
                              }
                              className="accent-[#0B4F35]"
                            />
                            Peringkat Bersama
                          </label>
                        )}
                      </td>
                      <td className="py-3 px-3 align-top min-w-[210px]">
                        <p className="text-[11px] text-[#55665F] mb-1">
                          Sem sebelumnya: {r.prevSemesterRank ? `#${r.prevSemesterRank}` : '—'}
                        </p>
                        <input
                          type="text"
                          disabled={
                            rankingDisabled || !r.officialRank || (r.isFinalized && !isAdmin)
                          }
                          value={r.officialRank ? r.progressText : ''}
                          onChange={(e) =>
                            updateRankingRow(r.studentId, { progressText: e.target.value })
                          }
                          placeholder={
                            r.officialRank ? 'Keterangan perkembangan ranking...' : '—'
                          }
                          className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5D0] text-xs disabled:bg-[#F2F5F3]"
                        />
                      </td>
                      <td className="py-3 px-3 align-top min-w-[180px]">
                        <input
                          type="text"
                          disabled={
                            rankingDisabled || r.method === 'auto' || (r.isFinalized && !isAdmin)
                          }
                          value={r.manualReason}
                          onChange={(e) =>
                            updateRankingRow(r.studentId, { manualReason: e.target.value })
                          }
                          placeholder={r.method === 'auto' ? '—' : 'Alasan perubahan ranking'}
                          className="w-full h-9 px-2.5 rounded-lg border border-[#CBD5D0] text-xs disabled:bg-[#F2F5F3]"
                        />
                      </td>
                    </tr>
                  ));
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: CATATAN WALI KELAS */}
      {tab === 'notes' && canManage && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4 no-print">
          <div>
            <h3 className="text-base font-bold font-display text-[#111815]">
              Nasehat & Motivasi (Catatan Umum Wali Kelas)
            </h3>
            <p className="text-xs text-[#55665F] mt-0.5">
              Jaga panjang catatan ideal di bawah 380 karakter agar seluruh rapor tetap muat rapi
              dalam 1 halaman F4.
            </p>
          </div>

          <div className="space-y-4">
            {reports.map((r) => {
              const text = notesDraft[r.studentId] ?? '';
              const tooLong = text.length > 380;
              return (
                <div
                  key={r.studentId}
                  className="border border-[#E2E8E5] rounded-xl p-4 bg-[#FAFBF9] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-bold text-[#111815]">{r.studentName}</span>
                      <span className="text-xs text-[#55665F] ml-2 font-mono-num">
                        · Rata-rata {formatDecimalID(r.averageScore, 2)}
                        {r.officialRank ? ` · Peringkat #${r.officialRank}` : ''}
                      </span>
                    </div>
                    <span
                      className={`text-xs font-mono-num font-semibold ${
                        tooLong ? 'text-red-600' : 'text-[#55665F]'
                      }`}
                    >
                      {text.length} / 380 karakter {tooLong ? '(Terlalu panjang untuk F4)' : ''}
                    </span>
                  </div>

                  {/* Manual Kelas Umum input */}
                  <div className="flex flex-wrap items-center gap-2 bg-white border border-[#E2E8E5] rounded-xl px-3 py-2">
                    <label className="text-xs font-semibold text-[#111815] whitespace-nowrap">
                      Kelas Umum:
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      disabled={r.isLocked && !isAdmin}
                      value={generalClassDraft[r.studentId] ?? ''}
                      onChange={(e) => {
                        const val = e.target.value;
                        dirtyGeneralClassIdsRef.current.add(r.studentId);
                        setDirtyGeneralClassIds(new Set(dirtyGeneralClassIdsRef.current));
                        setGeneralClassDraft((prev) => ({ ...prev, [r.studentId]: val }));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveGeneralClass(r.studentId);
                        }
                      }}
                      placeholder="Isi manual, mis: VII SMP / Kelas 5 SD"
                      className="flex-1 min-w-[170px] h-9 px-3 rounded-lg border border-[#CBD5D0] bg-[#FAFBF9] text-xs text-[#111815] disabled:bg-[#F2F5F3]"
                    />
                    <button
                      type="button"
                      disabled={(r.isLocked && !isAdmin) || savingGeneralClassId === r.studentId}
                      onClick={() => handleSaveGeneralClass(r.studentId)}
                      className="h-9 px-3 rounded-lg border border-[#0B4F35] text-[#0B4F35] bg-[#EBF4F0] hover:bg-[#DCECE5] text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingGeneralClassId === r.studentId ? 'Menyimpan...' : 'Simpan Kelas Umum'}
                    </button>
                    {dirtyGeneralClassIds.has(r.studentId) && (
                      <span className="text-[11px] font-medium text-[#7D5B0B]">
                        Belum disimpan
                      </span>
                    )}
                  </div>

                  {settings.defaultNoteTemplates.length > 0 && !r.isLocked && (
                    <div className="flex flex-wrap gap-1.5">
                      {settings.defaultNoteTemplates.map((tpl, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => {
                            dirtyNoteIdsRef.current.add(r.studentId);
                            setDirtyNoteIds(new Set(dirtyNoteIdsRef.current));
                            setNotesDraft((prev) => ({ ...prev, [r.studentId]: tpl }));
                          }}
                          className="text-[11px] px-2.5 py-1 rounded-lg border border-[#CBD5D0] bg-white text-[#55665F] hover:border-[#0B4F35] hover:text-[#0B4F35]"
                        >
                          Pakai Template {idx + 1}
                        </button>
                      ))}
                    </div>
                  )}

                  <textarea
                    rows={3}
                    disabled={r.isLocked && !isAdmin}
                    value={text}
                    onChange={(e) => {
                      const val = e.target.value;
                      dirtyNoteIdsRef.current.add(r.studentId);
                      setDirtyNoteIds(new Set(dirtyNoteIdsRef.current));
                      setNotesDraft((prev) => ({ ...prev, [r.studentId]: val }));
                    }}
                    placeholder="Tulis nasehat, motivasi muroja'ah, dan pesan akhlak untuk santri..."
                    className="w-full p-3 rounded-xl border border-[#CBD5D0] bg-white text-sm disabled:bg-[#F2F5F3]"
                  />

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#7D5B0B]">
                      {dirtyNoteIds.has(r.studentId)
                        ? 'Draf belum disimpan — aman dari reset otomatis.'
                        : ''}
                    </span>
                    <button
                      type="button"
                      disabled={r.isLocked && !isAdmin}
                      onClick={() => handleSaveNote(r.studentId)}
                      className="h-9 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825] disabled:opacity-40 flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" />
                      Simpan Catatan
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 4: KEPUTUSAN KENAIKAN KELAS (KHUSUS SEMESTER 2) */}
      {tab === 'promotion' && canManage && effectiveSemester?.number === 2 && (
        <div className="space-y-4 no-print">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-[#E2E8E5] rounded-xl p-4">
              <p className="text-xs text-[#55665F]">Naik Kelas</p>
              <p className="text-2xl font-bold font-mono-num text-[#0B4F35] mt-1">
                {promoSummary.naik}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8E5] rounded-xl p-4">
              <p className="text-xs text-[#55665F]">Lulus / Alumni</p>
              <p className="text-2xl font-bold font-mono-num text-[#0B4F35] mt-1">
                {promoSummary.lulus}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8E5] rounded-xl p-4">
              <p className="text-xs text-[#55665F]">Tidak Naik Kelas</p>
              <p className="text-2xl font-bold font-mono-num text-red-600 mt-1">
                {promoSummary.tidak}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8E5] rounded-xl p-4">
              <p className="text-xs text-[#55665F]">Belum Diputuskan</p>
              <p className="text-2xl font-bold font-mono-num text-[#B88B22] mt-1">
                {promoSummary.belum}
              </p>
            </div>
          </div>

          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">
                  Keputusan Kenaikan Kelas — Semester 2 ({currentClass?.name})
                </h3>
                <p className="text-xs text-[#55665F] mt-0.5">
                  Wajib ditetapkan sebelum finalisasi rapor Semester 2. Hanya tercetak di rapor
                  Semester 2.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSavePromotions(false)}
                  className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  Simpan Keputusan
                </button>
                {isAdmin && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleSavePromotions(true)}
                      className="h-10 px-3.5 rounded-xl bg-[#FBF6E8] border border-[#B88B22]/40 text-[#7D5B0B] text-xs font-semibold"
                    >
                      Sahkan (Admin)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const otherYear = academicYears.find(
                          (y) => y.id !== effectiveSemester.academicYearId
                        );
                        setTargetYearId(otherYear?.id || 0);
                        setPromoteNextOpen(true);
                      }}
                      className="h-10 px-3.5 rounded-xl border border-[#0B4F35] text-[#0B4F35] text-xs font-semibold"
                    >
                      Promosi ke Tahun Ajaran Baru
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    const { exportPromotionsToExcel } = await import('../lib/excelUtils.ts');
                    exportPromotionsToExcel(promotions, currentClass?.name || 'Kenaikan');
                  }}
                  className="h-10 px-3 rounded-xl border border-[#CBD5D0] text-xs font-semibold"
                >
                  Excel
                </button>
              </div>
            </div>

            {/* Bulk Apply Bar */}
            <div className="p-3.5 rounded-xl bg-[#F7FAF8] border border-[#E2E8E5] flex flex-wrap items-center gap-2.5">
              <span className="text-xs font-semibold text-[#111815]">Terapkan Massal:</span>
              <select
                value={bulkPromoStatus}
                onChange={(e) => setBulkPromoStatus(e.target.value as PromotionStatus)}
                className="h-9 px-2.5 rounded-lg border border-[#CBD5D0] bg-white text-xs"
              >
                <option value="naik_kelas">Naik Kelas</option>
                <option value="lulus">Lulus</option>
                <option value="tidak_naik">Tidak Naik Kelas</option>
              </select>
              {bulkPromoStatus === 'naik_kelas' && (
                <input
                  type="text"
                  value={bulkPromoTarget}
                  onChange={(e) => setBulkPromoTarget(e.target.value)}
                  placeholder="Kelas Tujuan (mis: VIII (Delapan))"
                  className="h-9 px-3 rounded-lg border border-[#CBD5D0] bg-white text-xs w-52"
                />
              )}
              <button
                type="button"
                onClick={applyBulkPromotion}
                className="h-9 px-3 rounded-lg bg-[#0B4F35] text-white text-xs font-semibold"
              >
                Terapkan ke {selectedStudentIds.size > 0 ? `${selectedStudentIds.size} Terpilih` : 'Semua Santri'}
              </button>
            </div>

            <div className="overflow-x-auto border border-[#E2E8E5] rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8E5] bg-[#F7FAF8] text-[#55665F] font-semibold">
                    <th className="py-3 px-3 w-10">
                      <input
                        type="checkbox"
                        checked={
                          promotions.length > 0 && selectedStudentIds.size === promotions.length
                        }
                        onChange={() => {
                          if (selectedStudentIds.size === promotions.length) {
                            setSelectedStudentIds(new Set());
                          } else {
                            setSelectedStudentIds(new Set(promotions.map((p) => p.studentId)));
                          }
                        }}
                        className="accent-[#0B4F35]"
                      />
                    </th>
                    <th className="py-3 px-3">Santri</th>
                    <th className="py-3 px-3">Rata-rata / Rank</th>
                    <th className="py-3 px-3">Keputusan</th>
                    <th className="py-3 px-3">Kelas Tujuan</th>
                    <th className="py-3 px-3">Catatan Rapor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F0]">
                  {promotions.map((p) => (
                    <tr key={p.studentId} className="hover:bg-[#FAFBF9]">
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          checked={selectedStudentIds.has(p.studentId)}
                          onChange={() => toggleSelectStudent(p.studentId)}
                          className="accent-[#0B4F35]"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-[#111815] text-sm">{p.studentName}</p>
                        <p className="text-[11px] text-[#55665F]">
                          {p.isApproved ? 'Disahkan Admin' : 'Draf Wali Kelas'}
                          {p.isPromotedToNextYear ? ' · Sudah dipromosikan' : ''}
                        </p>
                      </td>
                      <td className="py-3 px-3 font-mono-num">
                        <span className="font-bold text-[#111815]">
                          {formatDecimalID(p.averageScore, 2)}
                        </span>
                        <span className="text-[#55665F] ml-1.5">
                          {p.officialRank ? `(#${p.officialRank})` : ''}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <select
                          value={p.status}
                          onChange={(e) =>
                            updatePromotionRow(p.studentId, {
                              status: e.target.value as PromotionStatus,
                            })
                          }
                          className="h-9 px-2.5 rounded-lg border border-[#CBD5D0] bg-white text-xs font-semibold"
                        >
                          {Object.entries(PROMO_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="text"
                          disabled={p.status !== 'naik_kelas'}
                          value={p.targetClassName}
                          onChange={(e) =>
                            updatePromotionRow(p.studentId, { targetClassName: e.target.value })
                          }
                          placeholder={p.status === 'naik_kelas' ? 'Contoh: VIII (Delapan)' : '—'}
                          className="w-40 h-9 px-2.5 rounded-lg border border-[#CBD5D0] text-xs disabled:bg-[#F2F5F3]"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <input
                          type="text"
                          value={p.reportNote}
                          onChange={(e) =>
                            updatePromotionRow(p.studentId, { reportNote: e.target.value })
                          }
                          placeholder="Catatan singkat (opsional)"
                          className="w-48 h-9 px-2.5 rounded-lg border border-[#CBD5D0] text-xs"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: FINALISASI & KUNCI RAPOR */}
      {tab === 'finalize' && canManage && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4 no-print">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div>
              <h3 className="text-base font-bold font-display text-[#111815]">
                Verifikasi, Finalisasi & Penguncian Rapor
              </h3>
              <p className="text-xs text-[#55665F] mt-0.5">
                Sistem memeriksa kelengkapan seluruh mapel, keputusan kenaikan kelas (Semester 2),
                dan kecocokan 1 halaman F4 sebelum mengunci rapor.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || selectedStudentIds.size === 0}
                onClick={() => handleFinalizeReports(Array.from(selectedStudentIds))}
                className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold disabled:opacity-40 flex items-center gap-1.5"
              >
                <ShieldCheck className="w-4 h-4" />
                Finalisasi Terpilih ({selectedStudentIds.size})
              </button>
              <button
                type="button"
                disabled={busy || reports.length === 0}
                onClick={() =>
                  handleFinalizeReports(
                    reports.filter((r) => !r.isLocked).map((r) => r.studentId)
                  )
                }
                className="h-10 px-4 rounded-xl bg-[#FBF6E8] border border-[#B88B22]/40 text-[#7D5B0B] text-xs font-semibold"
              >
                Finalisasi Semua Siap
              </button>
            </div>
          </div>

          {finalizeBlocked.length > 0 && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
              <div className="flex items-center gap-2 text-amber-900 font-bold text-xs">
                <AlertTriangle className="w-4 h-4" />
                {finalizeBlocked.length} Santri Belum Dapat Difinalisasi:
              </div>
              <div className="space-y-1 max-h-40 overflow-y-auto text-xs text-amber-800">
                {finalizeBlocked.map((b) => (
                  <p key={b.studentId}>
                    <strong>{b.studentName}:</strong> {b.reasons.join(' ')}
                  </p>
                ))}
              </div>
            </div>
          )}

          <div className="overflow-x-auto border border-[#E2E8E5] rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#E2E8E5] bg-[#F7FAF8] text-[#55665F] font-semibold">
                  <th className="py-3 px-3 w-10">
                    <input
                      type="checkbox"
                      checked={reports.length > 0 && selectedStudentIds.size === reports.length}
                      onChange={toggleSelectAll}
                      className="accent-[#0B4F35]"
                    />
                  </th>
                  <th className="py-3 px-3">Santri</th>
                  <th className="py-3 px-3">Nilai Mapel</th>
                  {effectiveSemester?.number === 2 && <th className="py-3 px-3">Kenaikan</th>}
                  <th className="py-3 px-3">Status & Versi</th>
                  <th className="py-3 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0]">
                {reports.map((r) => {
                  const complete = r.completedSubjects >= r.totalSubjects;
                  const promoOk =
                    effectiveSemester?.number !== 2 ||
                    (r.promotionStatus && r.promotionStatus !== 'belum_diputuskan');
                  return (
                    <tr key={r.studentId} className="hover:bg-[#FAFBF9]">
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          checked={selectedStudentIds.has(r.studentId)}
                          onChange={() => toggleSelectStudent(r.studentId)}
                          className="accent-[#0B4F35]"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-sm text-[#111815]">{r.studentName}</p>
                        <p className="font-mono-num text-[#55665F]">
                          Rata-rata {formatDecimalID(r.averageScore, 2)} · Rank{' '}
                          {r.officialRank ? `#${r.officialRank}` : '-'}
                        </p>
                      </td>
                      <td className="py-3 px-3 font-mono-num">
                        <span className={complete ? 'text-[#0B4F35] font-bold' : 'text-red-600'}>
                          {r.completedSubjects}/{r.totalSubjects}
                        </span>
                      </td>
                      {effectiveSemester?.number === 2 && (
                        <td className="py-3 px-3">
                          <span className={promoOk ? 'text-[#0B4F35] font-semibold' : 'text-red-600'}>
                            {r.promotionStatus ? PROMO_LABELS[r.promotionStatus] : 'Belum'}
                          </span>
                        </td>
                      )}
                      <td className="py-3 px-3">
                        <span className={r.isLocked ? 'text-[#0B4F35] font-bold' : 'text-[#55665F]'}>
                          {r.isLocked ? 'Terkunci (Final)' : 'Belum Final'}
                        </span>
                        {r.versionCount > 0 && (
                          <span className="text-[#55665F] ml-1.5 font-mono-num">
                            · v{r.versionCount}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {r.isLocked ? (
                          isAdmin ? (
                            <button
                              type="button"
                              onClick={() => {
                                setUnlockTarget(r);
                                setUnlockReason('');
                              }}
                              className="h-9 px-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                              Buka Kunci
                            </button>
                          ) : (
                            <span className="text-[#55665F] inline-flex items-center gap-1">
                              <Lock className="w-3.5 h-3.5" /> Terkunci
                            </span>
                          )
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleFinalizeReports([r.studentId])}
                            className="h-9 px-3 rounded-lg bg-[#0B4F35] text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Finalisasi
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 6: UNDUH (PDF / WORD / EXCEL / ZIP) & CETAK RAPOR F4 */}
      {tab === 'print' && canManage && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4 no-print">
          <div className="space-y-3">
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">
                  Unduh Rapor (PDF, Word, Excel) & Cetak F4 (210 × 330 mm)
                </h3>
                <p className="text-xs text-[#55665F] mt-0.5">
                  Setiap santri otomatis tersusun 1 halaman F4 siap tanda tangan — dapat diunduh
                  sebagai PDF siap cetak, Word (.docx) dapat diedit, Excel (.xlsx) rapi, atau
                  langsung dicetak.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#55665F]">Cakupan Massal:</span>
                <select
                  value={bulkScope}
                  onChange={(e) =>
                    setBulkScope(e.target.value as 'class' | 'selected' | 'all_L' | 'all_P')
                  }
                  className="h-10 px-3 rounded-xl border border-[#CBD5D0] bg-white text-xs font-semibold text-[#111815]"
                >
                  <option value="class">
                    Satu Kelas Aktif ({currentClass?.name || '-'} · {reports.length} santri)
                  </option>
                  <option value="selected">
                    Santri Terpilih ({selectedStudentIds.size} dicentang)
                  </option>
                  {isAdmin && <option value="all_L">Semua Santri Laki-laki (Semester Ini)</option>}
                  {isAdmin && <option value="all_P">Semua Santri Perempuan (Semester Ini)</option>}
                </select>
              </div>
            </div>

            {/* Bulk Export Action Buttons */}
            <div className="p-3.5 rounded-xl bg-[#F7FAF8] border border-[#E2E8E5] flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkExport('pdf')}
                className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825] disabled:opacity-40 flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                Download PDF (.pdf)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkExport('word_combined')}
                className="h-10 px-3.5 rounded-xl border border-blue-300 bg-blue-50 text-blue-900 text-xs font-semibold hover:bg-blue-100 disabled:opacity-40 flex items-center gap-1.5"
              >
                <FileText className="w-4 h-4" />
                Word Gabungan (.docx)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkExport('word_zip')}
                className="h-10 px-3.5 rounded-xl border border-blue-200 bg-white text-blue-800 text-xs font-semibold hover:bg-blue-50 disabled:opacity-40 flex items-center gap-1.5"
              >
                <FolderArchive className="w-4 h-4" />
                Word Per Santri (.zip)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkExport('excel_workbook')}
                className="h-10 px-3.5 rounded-xl border border-emerald-300 bg-emerald-50 text-emerald-900 text-xs font-semibold hover:bg-emerald-100 disabled:opacity-40 flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Excel Multi-Sheet (.xlsx)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => handleBulkExport('excel_zip')}
                className="h-10 px-3.5 rounded-xl border border-emerald-200 bg-white text-emerald-800 text-xs font-semibold hover:bg-emerald-50 disabled:opacity-40 flex items-center gap-1.5"
              >
                <FolderArchive className="w-4 h-4" />
                Excel Per Santri (.zip)
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handlePrintClass}
                className="h-10 px-4 rounded-xl bg-[#FBF6E8] border border-[#B88B22]/40 text-[#7D5B0B] text-xs font-semibold disabled:opacity-40 flex items-center gap-1.5 ml-auto"
              >
                <Printer className="w-4 h-4" />
                Cetak Rapor
              </button>
            </div>

            {exportProgress && (
              <div className="p-3 rounded-xl bg-[#EBF4F0] border border-[#0B4F35]/25 space-y-1.5">
                <div className="flex items-center justify-between text-xs font-semibold text-[#0B4F35]">
                  <span>{exportProgress.label}</span>
                  <span className="font-mono-num">
                    {exportProgress.current}/{exportProgress.total}
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-white overflow-hidden">
                  <div
                    className="h-full bg-[#0B4F35] transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          (exportProgress.current / Math.max(exportProgress.total, 1)) * 100
                        )
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* F4 Print Checklist */}
            <div className="px-3.5 py-2.5 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] text-amber-950 flex flex-wrap items-center gap-x-4 gap-y-1">
              <strong className="font-bold">Panduan Cetak F4:</strong>
              <span>Kertas: F4 / Folio (210 × 330 mm)</span>
              <span>· Orientasi: Portrait</span>
              <span>· Skala: 100% (Actual Size)</span>
              <span>· Matikan Headers & Footers browser</span>
            </div>
          </div>

          <div className="overflow-x-auto border border-[#E2E8E5] rounded-xl">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[#E2E8E5] bg-[#F7FAF8] text-xs font-semibold text-[#55665F]">
                  <th className="py-3 px-3 w-10">
                    <input
                      type="checkbox"
                      checked={reports.length > 0 && selectedStudentIds.size === reports.length}
                      onChange={toggleSelectAll}
                      className="accent-[#0B4F35]"
                    />
                  </th>
                  <th className="py-3 px-3">Nama Santri</th>
                  <th className="py-3 px-3">Rata-rata & Ranking</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Unduh / Cetak</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F0]">
                {reports.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-[#55665F]">
                      Belum ada rapor santri pada kelas ini.
                    </td>
                  </tr>
                ) : (
                  reports.map((r) => (
                    <tr key={r.studentId} className="hover:bg-[#FAFBF9]">
                      <td className="py-3 px-3">
                        <input
                          type="checkbox"
                          checked={selectedStudentIds.has(r.studentId)}
                          onChange={() => toggleSelectStudent(r.studentId)}
                          className="accent-[#0B4F35]"
                        />
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-[#111815]">{r.studentName}</p>
                        <p className="text-xs font-mono-num text-[#55665F]">
                          NIS {getStudentNis(r) || '-'}
                        </p>
                      </td>
                      <td className="py-3 px-3 font-mono-num text-xs">
                        <span className="font-bold text-[#111815]">
                          {formatDecimalID(r.averageScore, 2)}
                        </span>{' '}
                        · Rank {r.officialRank ? `#${r.officialRank}` : '-'}
                      </td>
                      <td className="py-3 px-3 text-xs">
                        <span className={STATUS_TEXT[r.status]?.cls}>
                          {STATUS_TEXT[r.status]?.label}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openF4Preview(r.studentId)}
                            className="h-9 px-2.5 rounded-lg border border-[#CBD5D0] text-xs font-semibold text-[#111815] inline-flex items-center gap-1"
                          >
                            <Eye className="w-3.5 h-3.5 text-[#0B4F35]" />
                            Pratinjau
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDownloadSingleFormat(r.studentId, 'pdf')}
                            className="h-9 px-2.5 rounded-lg bg-[#0B4F35] text-white text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <Download className="w-3.5 h-3.5" />
                            PDF
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDownloadSingleFormat(r.studentId, 'word')}
                            className="h-9 px-2.5 rounded-lg border border-blue-200 bg-blue-50 text-blue-800 text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            Word
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleDownloadSingleFormat(r.studentId, 'excel')}
                            className="h-9 px-2.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <FileSpreadsheet className="w-3.5 h-3.5" />
                            Excel
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Hidden Print-Only Batch Container */}
      {batchPrintReports.length > 0 && (
        <div className="hidden print:block">
          {batchPrintReports.map((rep, i) => (
            <div key={rep.student.id} className={i > 0 ? 'break-before-page' : ''}>
              <ReportSheetF4 report={rep} />
            </div>
          ))}
        </div>
      )}

      {/* Modal: Single F4 Report Preview */}
      {previewReport && (
        <div className="fixed inset-0 z-50 bg-black/60 flex flex-col">
          <div className="bg-white border-b border-[#E2E8E5] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 no-print">
            <div>
              <h3 className="text-sm sm:text-base font-bold font-display text-[#111815]">
                Pratinjau Cetak F4 — {previewReport.student.fullName}
              </h3>
              <p className="text-xs text-[#55665F]">
                NIS {getStudentNis(previewReport.student) || '-'} · Kertas F4 (210 × 330 mm) · 1
                Halaman Utuh ·{' '}
                {previewFit?.fitsOnOnePage
                  ? 'Siap cetak 1 halaman'
                  : 'Periksa peringatan panjang teks di bawah'}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={async () => {
                  const { downloadSingleReportPDF } = await import('../lib/pdfGenerator.ts');
                  await downloadSingleReportPDF(previewReport);
                }}
                className="h-10 px-3.5 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                Download PDF
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { downloadReportWordSingle } = await import('../lib/wordReportGenerator.ts');
                  await downloadReportWordSingle(previewReport);
                }}
                className="h-10 px-3.5 rounded-xl border border-blue-200 bg-blue-50 text-blue-900 text-xs font-semibold flex items-center gap-1.5"
              >
                <FileText className="w-4 h-4" />
                Download Word
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { downloadReportExcelSingle } = await import('../lib/excelReportGenerator.ts');
                  await downloadReportExcelSingle(previewReport);
                }}
                className="h-10 px-3.5 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs font-semibold flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Download Excel
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="h-10 px-3.5 rounded-xl border border-[#CBD5D0] bg-white text-xs font-semibold text-[#111815] flex items-center gap-1.5"
              >
                <Printer className="w-4 h-4" />
                Cetak Rapor
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewReport(null);
                  setPreviewFit(null);
                }}
                className="w-10 h-10 rounded-xl border border-[#CBD5D0] flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {previewFit && !previewFit.fitsOnOnePage && (
            <div className="bg-amber-50 border-b border-amber-200 px-6 py-2.5 text-xs text-amber-900 no-print">
              <strong>Peringatan F4:</strong> {previewFit.warnings.join(' · ')}
            </div>
          )}

          <div className="flex-1 overflow-auto p-4 sm:p-8 bg-[#DDE4E0] print:bg-white print:p-0">
            <ReportSheetF4 report={previewReport} />
          </div>
        </div>
      )}

      {/* Modal: Admin Unlock Report */}
      {unlockTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-md">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                Buka Kunci Rapor (Khusus Admin)
              </h3>
              <button
                type="button"
                onClick={() => setUnlockTarget(null)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-sm text-[#55665F]">
                Anda akan membuka kunci rapor milik{' '}
                <strong className="text-[#111815]">{unlockTarget.studentName}</strong>. Tindakan ini
                akan dicatat di Riwayat Perubahan dan menandai rapor perlu verifikasi ulang.
              </p>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Alasan Pembukaan Kunci (Wajib) *
                </label>
                <textarea
                  rows={3}
                  value={unlockReason}
                  onChange={(e) => setUnlockReason(e.target.value)}
                  placeholder="Contoh: Koreksi nilai ujian susulan Fiqih atas persetujuan pimpinan"
                  className="w-full p-3 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setUnlockTarget(null)}
                  className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleUnlockReport}
                  className="h-10 px-5 rounded-xl bg-amber-600 text-white text-sm font-semibold"
                >
                  {busy ? 'Memproses...' : 'Buka Kunci Rapor'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Promote Students to Next Academic Year */}
      {promoteNextOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-md">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                Promosi Santri ke Tahun Ajaran Baru
              </h3>
              <button
                type="button"
                onClick={() => setPromoteNextOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-xs text-[#55665F]">
                Riwayat rapor tahun ajaran lama akan tetap utuh. Santri yang naik kelas akan
                didaftarkan pada kelas tujuan di tahun ajaran baru, dan santri lulus menjadi alumni.
              </p>
              <div className="p-3.5 rounded-xl bg-[#F7FAF8] border border-[#E2E8E5] text-xs space-y-1 font-mono-num">
                <p>Naik Kelas: {promoSummary.naik} santri</p>
                <p>Tidak Naik (Tetap): {promoSummary.tidak} santri</p>
                <p>Lulus (Alumni): {promoSummary.lulus} santri</p>
                <p className="text-amber-700">Belum Diputuskan (dilewati): {promoSummary.belum}</p>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Pilih Tahun Ajaran Tujuan
                </label>
                <select
                  value={targetYearId}
                  onChange={(e) => setTargetYearId(Number(e.target.value))}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm bg-white"
                >
                  <option value={0}>-- Pilih Tahun Ajaran Baru --</option>
                  {academicYears
                    .filter((y) => y.id !== effectiveSemester?.academicYearId)
                    .map((y) => (
                      <option key={y.id} value={y.id}>
                        {y.name}
                      </option>
                    ))}
                </select>
                {academicYears.filter((y) => y.id !== effectiveSemester?.academicYearId).length ===
                  0 && (
                  <p className="text-[11px] text-amber-700 mt-1">
                    Tambahkan tahun ajaran baru terlebih dahulu di menu Kelas & Mata Pelajaran.
                  </p>
                )}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPromoteNextOpen(false)}
                  className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={busy || !targetYearId}
                  onClick={handleExecutePromoteNextYear}
                  className="h-10 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold disabled:opacity-40"
                >
                  {busy ? 'Memproses...' : 'Jalankan Promosi'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
