import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  apiRequest,
  ApiError,
  getOfflineDrafts,
  removeOfflineDraft,
  saveOfflineDraft,
  type OfflineGradeDraft,
} from '../lib/api.ts';
import {
  classMatchesGenderTab,
  generateCompetencyText,
  getGenderGroupShort,
  getStudentNis,
} from '../shared/academic.ts';
import type {
  ClassDTO,
  CompetencyMethod,
  CompetencyTemplateDTO,
  GradeCategoryDTO,
  GradeDTO,
  RoleType,
  SemesterDTO,
  StudentDTO,
  SubjectDTO,
  UserSession,
} from '../shared/types.ts';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CloudOff,
  Edit3,
  Lock,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  WifiOff,
} from 'lucide-react';

interface GradeInputViewProps {
  session: UserSession;
  activeRole: RoleType;
  selectedSemester: SemesterDTO | null;
  classes: ClassDTO[];
  subjects: SubjectDTO[];
  gradeCategories: GradeCategoryDTO[];
  competencyTemplates: CompetencyTemplateDTO[];
  isOnline: boolean;
  initialStudentId?: number | null;
  initialFilterMissing?: boolean;
  realtimeTick: number;
  onDataMutated: () => void;
}

interface EditableRow {
  studentId: number;
  studentName: string;
  nis: string;
  scoreStr: string;
  isNotApplicable: boolean;
  predicate: string;
  competencyText: string;
  competencyMethod: CompetencyMethod;
  advice: string;
  isLocked: boolean;
  version: number;
  dirty: boolean;
  saveStatus: 'idle' | 'saving' | 'saved' | 'error' | 'draft';
  errorMsg?: string;
}

export const GradeInputView: React.FC<GradeInputViewProps> = ({
  session,
  activeRole,
  selectedSemester,
  classes,
  subjects,
  gradeCategories,
  competencyTemplates,
  isOnline,
  initialStudentId,
  initialFilterMissing,
  realtimeTick,
  onDataMutated,
}) => {
  const isAdmin = activeRole === 'admin' || activeRole === 'super_admin';
  const [genderTab, setGenderTab] = useState<'L' | 'P'>('L');
  const [mode, setMode] = useState<'individual' | 'batch'>('individual');
  const [students, setStudents] = useState<StudentDTO[]>([]);
  const [loadingStudents, setLoadingStudents] = useState(false);

  // Automatic unified access: Admin sees all; Guru sees both homeroom classes + assigned classes
  const allAccessibleClasses = useMemo(() => {
    const yearFiltered = selectedSemester
      ? classes.filter((c) => c.academicYearId === selectedSemester.academicYearId && c.isActive)
      : classes.filter((c) => c.isActive);
    if (isAdmin) return yearFiltered;
    const assignedCls = new Set([
      ...session.homeroomClassIds,
      ...session.teacherAssignments.map((a) => a.classId),
    ]);
    return yearFiltered.filter((c) => assignedCls.has(c.id));
  }, [classes, selectedSemester, isAdmin, session]);

  const allowedClasses = useMemo(
    () => allAccessibleClasses.filter((c) => classMatchesGenderTab(c.genderGroup, genderTab)),
    [allAccessibleClasses, genderTab]
  );

  // If teacher only teaches female classes, auto-switch gender tab to 'P'
  useEffect(() => {
    const hasL = allAccessibleClasses.some((c) => classMatchesGenderTab(c.genderGroup, 'L'));
    const hasP = allAccessibleClasses.some((c) => classMatchesGenderTab(c.genderGroup, 'P'));
    if (!hasL && hasP && genderTab === 'L') setGenderTab('P');
    if (hasL && !hasP && genderTab === 'P') setGenderTab('L');
  }, [allAccessibleClasses, genderTab]);

  const getAllowedSubjectsForClass = (classId: number | null): SubjectDTO[] => {
    const activeSubjs = subjects.filter((s) => s.isActive);
    if (!classId) return activeSubjs;
    const cls = classes.find((c) => c.id === classId);
    const classSubjs =
      cls?.subjectIds && cls.subjectIds.length > 0
        ? activeSubjs.filter((s) => cls.subjectIds!.includes(s.id))
        : activeSubjs;
    if (isAdmin || session.homeroomClassIds.includes(classId)) return classSubjs;
    const mySubjs = new Set(
      session.teacherAssignments.filter((a) => a.classId === classId).map((a) => a.subjectId)
    );
    return classSubjs.filter((s) => mySubjs.has(s.id));
  };

  // Individual state
  const [studentsLoadError, setStudentsLoadError] = useState<string | null>(null);
  const [studentsReloadTick, setStudentsReloadTick] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(initialStudentId || null);
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(null);
  const [scoreStr, setScoreStr] = useState('');
  const [isNA, setIsNA] = useState(false);
  const [competencyText, setCompetencyText] = useState('');
  const [competencyMethod, setCompetencyMethod] = useState<CompetencyMethod>('auto');
  const [advice, setAdvice] = useState('');
  const [gradeVersion, setGradeVersion] = useState<number>(1);
  const [gradeLocked, setGradeLocked] = useState(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error' | 'draft'>('idle');
  const [saveMessage, setSaveMessage] = useState('');
  const [manualOverridePrompt, setManualOverridePrompt] = useState(false);
  const [loadedStudentGrades, setLoadedStudentGrades] = useState<{
    key: string;
    map: Map<number, GradeDTO>;
  }>({ key: '', map: new Map() });
  const [isIndividualDirty, setIsIndividualDirty] = useState(false);

  // Refs to prevent realtime polling from wiping unsaved typing
  const activeFormKeyRef = useRef<string>('');
  const hydratedGradeSigRef = useRef<string>('');
  const isIndividualDirtyRef = useRef<boolean>(false);
  const competencyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const batchContextKeyRef = useRef<string>('');
  const markIndividualDirty = () => {
    isIndividualDirtyRef.current = true;
    setIsIndividualDirty(true);
    setSaveState('idle');
  };

  // Manual Kelas Umum draft state (dirty-safe against realtimeTick polling)
  const [generalClassDraft, setGeneralClassDraft] = useState('');
  const [generalClassSaving, setGeneralClassSaving] = useState(false);
  const [generalClassMsg, setGeneralClassMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const generalClassDirtyRef = useRef<boolean>(false);
  const generalClassStudentIdRef = useRef<number | null>(null);

  // Conflict modal state
  const [conflictState, setConflictState] = useState<{
    serverGrade: GradeDTO;
    localPayload: Record<string, unknown>;
  } | null>(null);

  // Batch state
  const [batchClassId, setBatchClassId] = useState<number>(allowedClasses[0]?.id || 0);
  const [batchSubjectId, setBatchSubjectId] = useState<number>(0);
  const [batchFilter, setBatchFilter] = useState<'all' | 'filled' | 'empty'>(
    initialFilterMissing ? 'empty' : 'all'
  );
  const [batchSearch, setBatchSearch] = useState('');
  const [batchRows, setBatchRows] = useState<EditableRow[]>([]);
  const [batchLoading, setBatchLoading] = useState(false);
  const [batchSaving, setBatchSaving] = useState(false);
  const [batchBanner, setBatchBanner] = useState('');

  // Offline drafts
  const [offlineDrafts, setOfflineDrafts] = useState<OfflineGradeDraft[]>(() => getOfflineDrafts());
  const [syncingDrafts, setSyncingDrafts] = useState(false);

  // Keep batchClassId synced with allowedClasses
  useEffect(() => {
    if (allowedClasses.length > 0 && !allowedClasses.some((c) => c.id === batchClassId)) {
      setBatchClassId(allowedClasses[0].id);
    }
  }, [allowedClasses, batchClassId]);

  const batchAllowedSubjects = useMemo(
    () => getAllowedSubjectsForClass(batchClassId || null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [batchClassId, classes, subjects, activeRole, session]
  );

  useEffect(() => {
    if (
      batchAllowedSubjects.length > 0 &&
      !batchAllowedSubjects.some((s) => s.id === batchSubjectId)
    ) {
      setBatchSubjectId(batchAllowedSubjects[0].id);
    }
  }, [batchAllowedSubjects, batchSubjectId]);

  // Load accessible students filtered by gender tab
  useEffect(() => {
    const loadStudents = async () => {
      setLoadingStudents(true);
      setStudentsLoadError(null);
      try {
        const list = await apiRequest<StudentDTO[]>(
          `/students?status=active&gender=${genderTab}&lite=1`
        );
        setStudents(list);
        if (initialStudentId && list.some((s) => s.id === initialStudentId)) {
          setSelectedStudentId(initialStudentId);
        } else if (!selectedStudentId || !list.some((s) => s.id === selectedStudentId)) {
          setSelectedStudentId(list[0]?.id ?? null);
        }
      } catch (err) {
        console.error(err);
        setStudentsLoadError(
          err instanceof ApiError ? err.message : 'Gagal memuat daftar santri dari server.'
        );
      } finally {
        setLoadingStudents(false);
      }
    };
    loadStudents();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRole, genderTab, realtimeTick, studentsReloadTick]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        getStudentNis(s).toLowerCase().includes(q)
    );
  }, [students, searchQuery]);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  // Sync manual Kelas Umum draft only on student switch or clean background refresh
  useEffect(() => {
    const sid = selectedStudent?.id ?? null;
    if (generalClassStudentIdRef.current !== sid) {
      generalClassStudentIdRef.current = sid;
      generalClassDirtyRef.current = false;
      setGeneralClassMsg(null);
      setGeneralClassDraft(selectedStudent?.generalClass || '');
    } else if (!generalClassDirtyRef.current && selectedStudent) {
      setGeneralClassDraft(selectedStudent.generalClass || '');
    }
  }, [selectedStudent]);

  const handleSaveGeneralClass = async () => {
    if (!selectedStudent) return;
    setGeneralClassSaving(true);
    setGeneralClassMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; id: number; generalClass: string }>(
        `/students/${selectedStudent.id}/general-class`,
        {
          method: 'PUT',
          body: {
            generalClass: generalClassDraft.trim(),
            semesterId: selectedSemester?.id || 0,
          },
        }
      );
      generalClassDirtyRef.current = false;
      setGeneralClassDraft(res.generalClass);
      setStudents((prev) =>
        prev.map((s) =>
          s.id === selectedStudent.id ? { ...s, generalClass: res.generalClass } : s
        )
      );
      setGeneralClassMsg({ type: 'ok', text: 'Tersimpan' });
      onDataMutated();
      setTimeout(() => setGeneralClassMsg(null), 2500);
    } catch (err) {
      setGeneralClassMsg({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan',
      });
    } finally {
      setGeneralClassSaving(false);
    }
  };

  const studentAllowedSubjects = useMemo(
    () => getAllowedSubjectsForClass(selectedStudent?.currentClassId ?? null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectedStudent, classes, subjects, activeRole, session]
  );

  // Auto-select subject if teacher only teaches 1 subject or current selection invalid
  useEffect(() => {
    if (studentAllowedSubjects.length === 1) {
      setSelectedSubjectId(studentAllowedSubjects[0].id);
    } else if (
      studentAllowedSubjects.length > 0 &&
      (!selectedSubjectId || !studentAllowedSubjects.some((s) => s.id === selectedSubjectId))
    ) {
      setSelectedSubjectId(studentAllowedSubjects[0].id);
    }
  }, [studentAllowedSubjects, selectedSubjectId]);

  const selectedSemesterId = selectedSemester?.id ?? 0;

  // Load existing grades for selected student in selectedSemester
  useEffect(() => {
    if (!selectedStudentId || !selectedSemesterId) return;
    let cancelled = false;
    const reqKey = `${selectedSemesterId}:${selectedStudentId}`;
    const fetchStudentGrades = async () => {
      try {
        const list = await apiRequest<GradeDTO[]>(
          `/grades?semesterId=${selectedSemesterId}&studentId=${selectedStudentId}`
        );
        if (cancelled) return;
        const map = new Map<number, GradeDTO>();
        for (const g of list) map.set(g.subjectId, g);
        setLoadedStudentGrades({ key: reqKey, map });
      } catch (err) {
        console.error(err);
      }
    };
    fetchStudentGrades();
    return () => {
      cancelled = true;
    };
  }, [selectedStudentId, selectedSemesterId, realtimeTick]);

  // Populate individual form ONLY when switching student/subject/semester or when clean server data changes
  useEffect(() => {
    if (!selectedStudentId || !selectedSubjectId || !selectedSemesterId) return;
    const studentSemKey = `${selectedSemesterId}:${selectedStudentId}`;
    const formKey = `${studentSemKey}:${selectedSubjectId}`;
    const isNewSelection = activeFormKeyRef.current !== formKey;
    const hasFreshDataForStudent = loadedStudentGrades.key === studentSemKey;
    const g = hasFreshDataForStudent ? loadedStudentGrades.map.get(selectedSubjectId) : undefined;
    const gradeSig = g
      ? `${g.id}:${g.version}:${g.score ?? ''}:${g.isNotApplicable ? 1 : 0}:${g.competencyMethod}:${g.competencyText}:${g.advice}:${g.isLocked ? 1 : 0}`
      : hasFreshDataForStudent
      ? 'empty'
      : 'loading';

    if (isNewSelection) {
      activeFormKeyRef.current = formKey;
      isIndividualDirtyRef.current = false;
      setIsIndividualDirty(false);
      setManualOverridePrompt(false);
      setSaveState('idle');
      setSaveMessage('');
      if (!hasFreshDataForStudent) {
        hydratedGradeSigRef.current = 'loading';
        setScoreStr('');
        setIsNA(false);
        setCompetencyText('');
        setCompetencyMethod('auto');
        setAdvice('');
        setGradeVersion(1);
        setGradeLocked(false);
        return;
      }
    } else if (isIndividualDirtyRef.current) {
      // Never wipe unsaved typing during realtime sync / polling!
      if (g) setGradeLocked(g.isLocked);
      return;
    } else if (hydratedGradeSigRef.current === gradeSig || gradeSig === 'loading') {
      return;
    }

    hydratedGradeSigRef.current = gradeSig;
    if (g) {
      setScoreStr(g.score !== null && g.score !== undefined ? String(g.score) : '');
      setIsNA(g.isNotApplicable);
      setCompetencyText(g.competencyText || '');
      setCompetencyMethod(g.competencyMethod || 'auto');
      setAdvice(g.advice || '');
      setGradeVersion(g.version || 1);
      setGradeLocked(g.isLocked);
    } else {
      setScoreStr('');
      setIsNA(false);
      setCompetencyText('');
      setCompetencyMethod('auto');
      setAdvice('');
      setGradeVersion(1);
      setGradeLocked(false);
    }
  }, [selectedSemesterId, selectedStudentId, selectedSubjectId, loadedStudentGrades]);

  const currentSubject = subjects.find((s) => s.id === selectedSubjectId) || null;
  const parsedScore = scoreStr.trim() === '' ? null : Number(scoreStr);
  const isScoreValid =
    isNA ||
    parsedScore === null ||
    (Number.isFinite(parsedScore) && parsedScore >= 0 && parsedScore <= 100);

  const liveAutoGen = useMemo(() => {
    if (isNA || parsedScore === null || !isScoreValid || !currentSubject) {
      return { predicate: '', text: '' };
    }
    return generateCompetencyText(
      parsedScore,
      currentSubject.id,
      currentSubject.name,
      gradeCategories,
      competencyTemplates
    );
  }, [isNA, parsedScore, isScoreValid, currentSubject, gradeCategories, competencyTemplates]);

  // Handle score input change — strictly protect manual / auto_edited text!
  const handleIndividualScoreChange = (val: string) => {
    setScoreStr(val);
    markIndividualDirty();
    const num = val.trim() === '' ? null : Number(val);
    if (num !== null && Number.isFinite(num) && num >= 0 && num <= 100 && currentSubject) {
      const nextAuto = generateCompetencyText(
        num,
        currentSubject.id,
        currentSubject.name,
        gradeCategories,
        competencyTemplates
      );
      if (competencyMethod === 'auto') {
        setCompetencyText(nextAuto.text);
        setManualOverridePrompt(false);
      } else {
        // Protect manual/auto_edited text and offer optional regeneration!
        setManualOverridePrompt(true);
      }
    } else if (val.trim() === '' && competencyMethod === 'auto') {
      setCompetencyText('');
    }
  };

  const handleSaveIndividual = async (goNextStudent = false, forceOverwrite = false) => {
    if (!selectedStudent || !selectedSubjectId || !selectedSemester) return;
    if (!isScoreValid) {
      setSaveState('error');
      setSaveMessage('Nilai harus antara 0 sampai 100.');
      return;
    }

    const payload = {
      studentId: selectedStudent.id,
      subjectId: selectedSubjectId,
      classId: selectedStudent.currentClassId,
      semesterId: selectedSemester.id,
      score: isNA ? null : parsedScore,
      isNotApplicable: isNA,
      competencyText: isNA
        ? ''
        : competencyMethod === 'auto'
        ? competencyText || liveAutoGen.text
        : competencyText,
      competencyMethod,
      advice: isNA ? '' : advice,
      expectedVersion: gradeVersion,
      forceOverwrite,
    };

    if (!isOnline) {
      const draftKey = `${selectedSemester.id}:${selectedStudent.id}:${selectedSubjectId}`;
      saveOfflineDraft({
        key: draftKey,
        studentId: selectedStudent.id,
        studentName: selectedStudent.fullName,
        subjectId: selectedSubjectId,
        subjectName: currentSubject?.name || '',
        classId: selectedStudent.currentClassId || 0,
        semesterId: selectedSemester.id,
        score: isNA ? null : parsedScore,
        isNotApplicable: isNA,
        competencyText: payload.competencyText,
        competencyMethod,
        advice: payload.advice,
        expectedVersion: gradeVersion,
        savedAt: new Date().toISOString(),
      });
      setOfflineDrafts(getOfflineDrafts());
      setSaveState('draft');
      setSaveMessage('Koneksi terputus — tersimpan sebagai draf sementara dan siap disinkronkan.');
      return;
    }

    setSaveState('saving');
    setSaveMessage('Sedang menyimpan ke database...');
    try {
      const saved = await apiRequest<GradeDTO>('/grades', {
        method: 'POST',
        body: payload,
      });
      const studentSemKey = `${selectedSemester.id}:${selectedStudent.id}`;
      hydratedGradeSigRef.current = `${saved.id}:${saved.version}:${saved.score ?? ''}:${saved.isNotApplicable ? 1 : 0}:${saved.competencyMethod}:${saved.competencyText}:${saved.advice}:${saved.isLocked ? 1 : 0}`;
      isIndividualDirtyRef.current = false;
      setIsIndividualDirty(false);
      setLoadedStudentGrades((prev) => {
        const nextMap = new Map(prev.key === studentSemKey ? prev.map : []);
        nextMap.set(selectedSubjectId, saved);
        return { key: studentSemKey, map: nextMap };
      });
      setCompetencyText(saved.competencyText || '');
      setCompetencyMethod(saved.competencyMethod || competencyMethod);
      setGradeVersion(saved.version);
      setSaveState('saved');
      setSaveMessage('Berhasil disimpan dan tersinkronisasi.');
      setConflictState(null);
      onDataMutated();

      if (goNextStudent) {
        const idx = filteredStudents.findIndex((s) => s.id === selectedStudent.id);
        if (idx >= 0 && idx < filteredStudents.length - 1) {
          setSelectedStudentId(filteredStudents[idx + 1].id);
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.data?.conflict) {
        setConflictState({
          serverGrade: err.data.serverGrade as GradeDTO,
          localPayload: payload,
        });
        setSaveState('error');
        setSaveMessage('Konflik perubahan nilai terdeteksi. Silakan pilih versi yang benar.');
      } else {
        setSaveState('error');
        setSaveMessage(err instanceof ApiError ? err.message : 'Gagal menyimpan nilai.');
      }
    }
  };

  // Sync offline drafts when back online
  const handleSyncOfflineDrafts = async () => {
    if (!isOnline || offlineDrafts.length === 0) return;
    setSyncingDrafts(true);
    for (const d of offlineDrafts) {
      try {
        await apiRequest('/grades', {
          method: 'POST',
          body: {
            studentId: d.studentId,
            subjectId: d.subjectId,
            classId: d.classId,
            semesterId: d.semesterId,
            score: d.score,
            isNotApplicable: d.isNotApplicable,
            competencyText: d.competencyText,
            competencyMethod: d.competencyMethod,
            advice: d.advice,
            expectedVersion: d.expectedVersion,
          },
        });
        removeOfflineDraft(d.key);
      } catch (err) {
        if (err instanceof ApiError && err.status === 409 && err.data?.conflict) {
          setConflictState({
            serverGrade: err.data.serverGrade as GradeDTO,
            localPayload: {
              ...d,
              draftKey: d.key,
            },
          });
          break;
        }
      }
    }
    setOfflineDrafts(getOfflineDrafts());
    setSyncingDrafts(false);
    onDataMutated();
  };

  // ================= BATCH MODE LOADING =================
  const loadBatchRows = async (isBackgroundRefresh = false) => {
    if (!batchClassId || !batchSubjectId || !selectedSemester) {
      batchContextKeyRef.current = '';
      setBatchRows([]);
      return;
    }
    const nextCtxKey = `${selectedSemester.id}:${batchClassId}:${batchSubjectId}`;
    const isSameContext = batchContextKeyRef.current === nextCtxKey;
    if (!isBackgroundRefresh || !isSameContext) {
      setBatchLoading(true);
    }
    try {
      const [clsStudents, existingGrades] = await Promise.all([
        apiRequest<StudentDTO[]>(`/students?status=active&classId=${batchClassId}&lite=1`),
        apiRequest<GradeDTO[]>(
          `/grades?semesterId=${selectedSemester.id}&classId=${batchClassId}&subjectId=${batchSubjectId}`
        ),
      ]);
      const gMap = new Map(existingGrades.map((g) => [g.studentId, g]));
      batchContextKeyRef.current = nextCtxKey;
      setBatchRows((prev) => {
        const prevMap = isBackgroundRefresh && isSameContext
          ? new Map(prev.map((r) => [r.studentId, r]))
          : new Map<number, EditableRow>();
        return clsStudents.map((st) => {
          const existingLocal = prevMap.get(st.id);
          const g = gMap.get(st.id);
          // Preserve unsaved local edits during realtime sync / polling!
          if (existingLocal && existingLocal.dirty) {
            return { ...existingLocal, isLocked: g?.isLocked ?? existingLocal.isLocked };
          }
          return {
            studentId: st.id,
            studentName: st.fullName,
            nis: getStudentNis(st),
            scoreStr: g && g.score !== null && g.score !== undefined ? String(g.score) : '',
            isNotApplicable: g?.isNotApplicable ?? false,
            predicate: g?.predicate ?? '',
            competencyText: g?.competencyText ?? '',
            competencyMethod: g?.competencyMethod ?? 'auto',
            advice: g?.advice ?? '',
            isLocked: g?.isLocked ?? false,
            version: g?.version ?? 1,
            dirty: false,
            saveStatus: 'idle',
          };
        });
      });
    } catch (err) {
      console.error(err);
    } finally {
      setBatchLoading(false);
    }
  };

  useEffect(() => {
    if (mode === 'batch') {
      const nextCtxKey = `${selectedSemester?.id ?? 0}:${batchClassId}:${batchSubjectId}`;
      const isBg = batchContextKeyRef.current === nextCtxKey && realtimeTick > 0;
      loadBatchRows(isBg);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, batchClassId, batchSubjectId, selectedSemester?.id, realtimeTick]);

  const batchSubjectObj = subjects.find((s) => s.id === batchSubjectId) || null;

  const updateBatchRow = (studentId: number, patch: Partial<EditableRow>) => {
    setBatchRows((prev) =>
      prev.map((row) => {
        if (row.studentId !== studentId) return row;
        const next = { ...row, ...patch, dirty: true, saveStatus: 'idle' as const };
        if (patch.scoreStr !== undefined && batchSubjectObj && !next.isNotApplicable) {
          const num = patch.scoreStr.trim() === '' ? null : Number(patch.scoreStr);
          if (num !== null && Number.isFinite(num) && num >= 0 && num <= 100) {
            const gen = generateCompetencyText(
              num,
              batchSubjectObj.id,
              batchSubjectObj.name,
              gradeCategories,
              competencyTemplates
            );
            next.predicate = gen.predicate;
            if (next.competencyMethod === 'auto') {
              next.competencyText = gen.text;
            }
          } else if (patch.scoreStr.trim() === '') {
            next.predicate = '';
            if (next.competencyMethod === 'auto') next.competencyText = '';
          }
        }
        return next;
      })
    );
  };

  const handleSaveSingleBatchRow = async (row: EditableRow) => {
    if (!selectedSemester || !batchClassId || !batchSubjectId) return;
    const num = row.scoreStr.trim() === '' ? null : Number(row.scoreStr);
    if (!row.isNotApplicable && num !== null && (num < 0 || num > 100 || !Number.isFinite(num))) {
      updateBatchRow(row.studentId, { saveStatus: 'error', errorMsg: 'Nilai harus 0–100' });
      return;
    }
    setBatchRows((prev) =>
      prev.map((r) => (r.studentId === row.studentId ? { ...r, saveStatus: 'saving' } : r))
    );
    try {
      const saved = await apiRequest<GradeDTO>('/grades', {
        method: 'POST',
        body: {
          studentId: row.studentId,
          subjectId: batchSubjectId,
          classId: batchClassId,
          semesterId: selectedSemester.id,
          score: row.isNotApplicable ? null : num,
          isNotApplicable: row.isNotApplicable,
          competencyText: row.competencyText,
          competencyMethod: row.competencyMethod,
          advice: row.advice,
          expectedVersion: row.version,
        },
      });
      setBatchRows((prev) =>
        prev.map((r) =>
          r.studentId === row.studentId
            ? {
                ...r,
                version: saved.version,
                predicate: saved.predicate,
                competencyText: saved.competencyText,
                dirty: false,
                saveStatus: 'saved',
              }
            : r
        )
      );
      onDataMutated();
    } catch (err) {
      setBatchRows((prev) =>
        prev.map((r) =>
          r.studentId === row.studentId
            ? {
                ...r,
                saveStatus: 'error',
                errorMsg: err instanceof ApiError ? err.message : 'Gagal menyimpan',
              }
            : r
        )
      );
    }
  };

  const handleSaveAllBatch = async () => {
    if (!selectedSemester || !batchClassId || !batchSubjectId) return;
    const toSave = batchRows.filter((r) => !r.isLocked);
    if (toSave.length === 0) return;

    // Validate all scores first
    for (const r of toSave) {
      const num = r.scoreStr.trim() === '' ? null : Number(r.scoreStr);
      if (!r.isNotApplicable && num !== null && (num < 0 || num > 100 || !Number.isFinite(num))) {
        setBatchBanner(`Nilai tidak valid pada santri ${r.studentName} (harus 0–100).`);
        return;
      }
    }

    setBatchSaving(true);
    setBatchBanner('');
    try {
      const res = await apiRequest<{ savedCount: number; skippedLockedCount: number }>(
        '/grades/batch',
        {
          method: 'POST',
          body: {
            classId: batchClassId,
            subjectId: batchSubjectId,
            semesterId: selectedSemester.id,
            items: toSave.map((r) => ({
              studentId: r.studentId,
              score: r.isNotApplicable ? null : r.scoreStr.trim() === '' ? null : Number(r.scoreStr),
              isNotApplicable: r.isNotApplicable,
              competencyText: r.competencyText,
              competencyMethod: r.competencyMethod,
              advice: r.advice,
            })),
          },
        }
      );
      setBatchBanner(
        `Alhamdulillah, ${res.savedCount} nilai santri berhasil disimpan ke database.${
          res.skippedLockedCount > 0 ? ` (${res.skippedLockedCount} rapor terkunci dilewati)` : ''
        }`
      );
      await loadBatchRows();
      onDataMutated();
    } catch (err) {
      setBatchBanner(err instanceof ApiError ? err.message : 'Gagal menyimpan semua nilai.');
    } finally {
      setBatchSaving(false);
    }
  };

  const filteredBatchRows = useMemo(() => {
    const q = batchSearch.trim().toLowerCase();
    return batchRows.filter((r) => {
      if (
        q &&
        !r.studentName.toLowerCase().includes(q) &&
        !(r.nis || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      const isFilled = r.isNotApplicable || r.scoreStr.trim() !== '';
      if (batchFilter === 'filled' && !isFilled) return false;
      if (batchFilter === 'empty' && isFilled) return false;
      return true;
    });
  }, [batchRows, batchSearch, batchFilter]);

  const gradingClosed = selectedSemester && !selectedSemester.isGradingOpen && !isAdmin;

  return (
    <div className="space-y-5">
      {/* Gender Separation Tabs */}
      <div className="grid grid-cols-2 gap-2 p-1.5 bg-white border border-[#E2E8E5] rounded-2xl">
        <button
          type="button"
          onClick={() => setGenderTab('L')}
          className={`h-11 rounded-xl text-xs sm:text-sm font-bold tracking-wide transition-colors ${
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
          className={`h-11 rounded-xl text-xs sm:text-sm font-bold tracking-wide transition-colors ${
            genderTab === 'P'
              ? 'bg-[#0B4F35] text-white shadow-sm'
              : 'text-[#55665F] hover:bg-[#F6F8F7] hover:text-[#111815]'
          }`}
        >
          SANTRI PEREMPUAN
        </button>
      </div>

      {/* Mode Switcher + Period Alert */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold font-display text-[#111815]">Input Nilai Santri</h2>
          <p className="text-xs text-[#55665F] mt-0.5">
            {selectedSemester
              ? `Semester ${selectedSemester.name} · ${selectedSemester.academicYearName || ''}`
              : 'Pilih semester aktif'}{' '}
            ·{' '}
            {gradingClosed
              ? 'Periode pengisian ditutup'
              : 'Pengisian terbuka & tersinkronisasi otomatis'}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#F6F8F7] border border-[#E2E8E5] rounded-xl self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setMode('individual')}
            className={`h-10 px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'individual'
                ? 'bg-[#0B4F35] text-white'
                : 'text-[#55665F] hover:text-[#111815]'
            }`}
          >
            Input Individual
          </button>
          <button
            type="button"
            onClick={() => setMode('batch')}
            className={`h-10 px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'batch'
                ? 'bg-[#0B4F35] text-white'
                : 'text-[#55665F] hover:text-[#111815]'
            }`}
          >
            Input Massal Per Kelas
          </button>
        </div>
      </div>

      {/* Offline Draft Sync Banner */}
      {offlineDrafts.length > 0 && (
        <div className="bg-[#FBF6E8] border border-[#B88B22]/40 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CloudOff className="w-5 h-5 text-[#9A7114] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#111815]">
                {offlineDrafts.length} draf nilai lokal belum tersinkronisasi
              </p>
              <p className="text-xs text-[#55665F]">
                Saat koneksi internet kembali aktif, klik tombol sinkronisasi untuk memeriksa konflik dan menyimpan ke database.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!isOnline || syncingDrafts}
            onClick={handleSyncOfflineDrafts}
            className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825] disabled:opacity-50 flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingDrafts ? 'animate-spin' : ''}`} />
            {syncingDrafts ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
          </button>
        </div>
      )}

      {!isOnline && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900 flex items-center gap-2">
          <WifiOff className="w-4 h-4 shrink-0" />
          <span>
            Koneksi internet terputus. Nilai yang Anda simpan akan ditampung sebagai draf sementara hingga online kembali.
          </span>
        </div>
      )}

      {/* ==================== MODE A: INPUT INDIVIDUAL ==================== */}
      {mode === 'individual' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Fast Student Search (Nama / NISM / NISN) */}
          <div className="lg:col-span-4 bg-white border border-[#E2E8E5] rounded-2xl p-4 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                Cari Santri (Nama atau NIS)
              </label>
              <div className="relative">
                <Search className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Ketik nama santri atau NIS..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full h-11 pl-10 pr-3 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35] focus:ring-2 focus:ring-[#0B4F35]/15"
                />
              </div>
              <p className="mt-1.5 text-[11px] text-[#55665F]">
                Menampilkan {filteredStudents.length} santri{' '}
                {genderTab === 'P' ? 'perempuan' : 'laki-laki'} aktif
              </p>
            </div>

            <div className="divide-y divide-[#EEF2F0] max-h-[340px] lg:max-h-[540px] overflow-y-auto -mx-2 px-2">
              {loadingStudents ? (
                <p className="py-8 text-center text-xs text-[#55665F]">Memuat daftar santri...</p>
              ) : studentsLoadError ? (
                <div className="py-8 text-center space-y-2 px-3">
                  <p className="text-xs font-bold text-red-700">Gagal memuat daftar santri</p>
                  <p className="text-[11px] text-red-600">{studentsLoadError}</p>
                  <button
                    type="button"
                    onClick={() => setStudentsReloadTick((t) => t + 1)}
                    className="h-8 px-3 rounded-lg bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825]"
                  >
                    Muat Ulang
                  </button>
                </div>
              ) : filteredStudents.length === 0 ? (
                <p className="py-8 text-center text-xs text-[#55665F]">
                  Santri tidak ditemukan untuk pencarian tersebut.
                </p>
              ) : (
                filteredStudents.map((st) => {
                  const active = st.id === selectedStudentId;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => setSelectedStudentId(st.id)}
                      className={`w-full text-left py-3 px-3 rounded-xl transition-colors ${
                        active
                          ? 'bg-[#EBF4F0] text-[#0B4F35]'
                          : 'hover:bg-[#F6F8F7] text-[#111815]'
                      }`}
                    >
                      <p className="text-sm font-semibold truncate">{st.fullName}</p>
                      <p className="text-xs text-[#55665F] font-mono-num mt-0.5 truncate">
                        {st.currentClassName || '-'} · NIS {getStudentNis(st) || '-'}
                      </p>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Grade Entry Form */}
          <div className="lg:col-span-8 bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6">
            {!selectedStudent ? (
              <div className="py-16 text-center text-sm text-[#55665F]">
                Pilih santri di sebelah kiri untuk mulai mengisi nilai.
              </div>
            ) : (
              <div className="space-y-5">
                {/* Student Identity Header */}
                <div className="pb-4 border-b border-[#E2E8E5] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-lg font-bold font-display text-[#111815]">
                        {selectedStudent.fullName}
                      </h3>
                      <p className="text-xs text-[#55665F] mt-1 font-mono-num">
                        Kelas Pesantren: {selectedStudent.pesantrenClass || selectedStudent.currentClassName || '-'} · NIS{' '}
                        {getStudentNis(selectedStudent) || '-'}
                      </p>
                    </div>
                    {gradeLocked && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9A7114]">
                        <Lock className="w-3.5 h-3.5" />
                        Rapor Terkunci
                      </span>
                    )}
                  </div>

                  {/* Manual Kelas Umum input (accessible to Guru, Wali Kelas, Admin) */}
                  <div className="flex flex-wrap items-center gap-2 bg-[#F6F8F7] border border-[#E2E8E5] rounded-xl px-3 py-2">
                    <label
                      htmlFor="inline-general-class"
                      className="text-xs font-semibold text-[#111815] whitespace-nowrap"
                    >
                      Kelas Umum:
                    </label>
                    <input
                      id="inline-general-class"
                      type="text"
                      maxLength={80}
                      value={generalClassDraft}
                      onChange={(e) => {
                        generalClassDirtyRef.current = true;
                        setGeneralClassDraft(e.target.value);
                        setGeneralClassMsg(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleSaveGeneralClass();
                        }
                      }}
                      placeholder="Isi manual, mis: VII SMP / Kelas 5 SD"
                      className="flex-1 min-w-[170px] h-9 px-3 rounded-lg border border-[#CBD5D0] bg-white text-xs text-[#111815] focus:outline-none focus:border-[#0B4F35]"
                    />
                    <button
                      type="button"
                      disabled={generalClassSaving}
                      onClick={handleSaveGeneralClass}
                      className="h-9 px-3 rounded-lg bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825] disabled:opacity-50 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {generalClassSaving ? 'Menyimpan...' : 'Simpan'}
                    </button>
                    {generalClassMsg && (
                      <span
                        className={`text-[11px] font-semibold ${
                          generalClassMsg.type === 'ok' ? 'text-[#0B4F35]' : 'text-red-600'
                        }`}
                      >
                        {generalClassMsg.text}
                      </span>
                    )}
                  </div>
                </div>

                {/* Subject Selector */}
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                    Mata Pelajaran
                  </label>
                  {studentAllowedSubjects.length === 0 ? (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                      Anda tidak memiliki mata pelajaran yang ditugaskan di kelas santri ini.
                    </div>
                  ) : (
                    <select
                      value={selectedSubjectId || ''}
                      onChange={(e) => setSelectedSubjectId(Number(e.target.value))}
                      className="w-full h-12 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-medium bg-white focus:outline-none focus:border-[#0B4F35]"
                    >
                      {studentAllowedSubjects.map((s) => {
                        const existing =
                          loadedStudentGrades.key === `${selectedSemesterId}:${selectedStudentId}`
                            ? loadedStudentGrades.map.get(s.id)
                            : undefined;
                        const mark = existing
                          ? existing.isNotApplicable
                            ? ' [Tidak Berlaku]'
                            : existing.score !== null
                            ? ` [Nilai: ${existing.score}]`
                            : ''
                          : ' [Belum diisi]';
                        return (
                          <option key={s.id} value={s.id}>
                            {s.displayOrder}. {s.name}
                            {mark}
                          </option>
                        );
                      })}
                    </select>
                  )}
                </div>

                {/* Score & Predikat Row */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                      Nilai Angka (0–100)
                    </label>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={100}
                      disabled={isNA || Boolean(gradingClosed) || (gradeLocked && !isAdmin)}
                      placeholder="Kosong = belum diisi"
                      value={isNA ? '' : scoreStr}
                      onChange={(e) => handleIndividualScoreChange(e.target.value)}
                      className={`w-full h-14 px-4 rounded-xl border text-2xl font-bold font-mono-num focus:outline-none focus:ring-2 ${
                        !isScoreValid
                          ? 'border-red-400 focus:border-red-500 focus:ring-red-200 text-red-700'
                          : 'border-[#CBD5D0] focus:border-[#0B4F35] focus:ring-[#0B4F35]/15 text-[#111815]'
                      } disabled:bg-[#F6F8F7] disabled:text-[#8A9A93]`}
                    />
                    {!isScoreValid && (
                      <p className="mt-1 text-xs text-red-600">Masukkan angka 0 sampai 100.</p>
                    )}
                  </div>

                  <div className="sm:col-span-4">
                    <p className="text-xs font-semibold text-[#55665F] mb-1.5">Predikat Otomatis</p>
                    <div className="h-14 px-4 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5] flex items-center justify-between">
                      <span className="text-sm font-bold text-[#0B4F35]">
                        {isNA ? 'Tidak Berlaku (-)' : liveAutoGen.predicate || 'Belum diisi'}
                      </span>
                    </div>
                  </div>

                  <div className="sm:col-span-3">
                    <button
                      type="button"
                      disabled={Boolean(gradingClosed) || (gradeLocked && !isAdmin)}
                      onClick={() => {
                        setIsNA(!isNA);
                        setSaveState('idle');
                      }}
                      className={`w-full h-14 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                        isNA
                          ? 'bg-[#111815] text-white border-[#111815]'
                          : 'bg-white text-[#55665F] border-[#CBD5D0] hover:bg-[#F6F8F7]'
                      }`}
                    >
                      {isNA ? 'Tidak Berlaku: Aktif' : 'Tandai Tidak Berlaku'}
                    </button>
                  </div>
                </div>

                {/* Capaian Kompetensi Section */}
                {!isNA && (
                  <div className="space-y-3 pt-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <label className="text-xs font-semibold text-[#111815]">
                          Capaian Kompetensi
                        </label>
                        <span className="ml-2 text-xs text-[#55665F]">
                          · Metode:{' '}
                          <strong className="text-[#0B4F35]">
                            {competencyMethod === 'auto'
                              ? 'Otomatis'
                              : competencyMethod === 'manual'
                              ? 'Manual'
                              : 'Otomatis Diedit'}
                          </strong>
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setCompetencyMethod('auto');
                            setCompetencyText(liveAutoGen.text);
                            setManualOverridePrompt(false);
                            markIndividualDirty();
                          }}
                          className="h-9 px-3 rounded-lg border border-[#CBD5D0] text-xs font-medium text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-[#0B4F35]" />
                          Buat Otomatis
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCompetencyMethod('manual');
                            setManualOverridePrompt(false);
                            markIndividualDirty();
                            competencyTextareaRef.current?.focus();
                          }}
                          className="h-9 px-3 rounded-lg border border-[#CBD5D0] text-xs font-medium text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Tulis Manual
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setCompetencyMethod('auto_edited');
                            if (!competencyText) setCompetencyText(liveAutoGen.text);
                            setManualOverridePrompt(false);
                            markIndividualDirty();
                            competencyTextareaRef.current?.focus();
                          }}
                          className="h-9 px-3 rounded-lg border border-[#CBD5D0] text-xs font-medium text-[#111815] hover:bg-[#F6F8F7]"
                        >
                          Edit Capaian
                        </button>
                        {competencyMethod !== 'auto' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCompetencyMethod('auto');
                              setCompetencyText(liveAutoGen.text);
                              setManualOverridePrompt(false);
                              markIndividualDirty();
                            }}
                            className="h-9 px-3 rounded-lg border border-[#B88B22]/40 bg-[#FBF6E8] text-xs font-medium text-[#7D5B0B] flex items-center gap-1.5"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Kembalikan ke Otomatis
                          </button>
                        )}
                      </div>
                    </div>

                    {manualOverridePrompt && (
                      <div className="p-3 rounded-xl bg-[#FBF6E8] border border-[#B88B22]/40 flex flex-wrap items-center justify-between gap-2 text-xs text-[#7D5B0B]">
                        <span>
                          Tulisan manual Anda dilindungi dan tidak ditimpa saat nilai berubah. Ingin memperbarui ke redaksi otomatis terbaru?
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCompetencyMethod('auto');
                            setCompetencyText(liveAutoGen.text);
                            setManualOverridePrompt(false);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-[#0B4F35] text-white font-semibold"
                        >
                          Perbarui ke Otomatis
                        </button>
                      </div>
                    )}

                    <textarea
                      ref={competencyTextareaRef}
                      rows={3}
                      disabled={Boolean(gradingClosed) || (gradeLocked && !isAdmin)}
                      placeholder="Capaian kompetensi otomatis muncul saat nilai diisi, atau tulis manual di sini..."
                      value={competencyText}
                      onChange={(e) => {
                        setCompetencyText(e.target.value);
                        if (competencyMethod === 'auto') {
                          setCompetencyMethod('auto_edited');
                        }
                        markIndividualDirty();
                      }}
                      className="w-full p-3.5 rounded-xl border border-[#CBD5D0] text-sm leading-relaxed focus:outline-none focus:border-[#0B4F35] focus:ring-2 focus:ring-[#0B4F35]/15 disabled:bg-[#F6F8F7]"
                    />
                    {isIndividualDirty && (
                      <p className="text-[11px] font-medium text-[#7D5B0B]">
                        Draf belum disimpan — tulisan Anda aman dan tidak akan terhapus otomatis. Klik Simpan Nilai bila sudah selesai.
                      </p>
                    )}

                    <div>
                      <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                        Nasihat Singkat Guru Mapel (Opsional)
                      </label>
                      <input
                        type="text"
                        disabled={Boolean(gradingClosed) || (gradeLocked && !isAdmin)}
                        placeholder="Contoh: Tingkatkan latihan percakapan dan muroja'ah kosakata harian."
                        value={advice}
                        onChange={(e) => {
                          setAdvice(e.target.value);
                          markIndividualDirty();
                        }}
                        className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35] focus:ring-2 focus:ring-[#0B4F35]/15 disabled:bg-[#F6F8F7]"
                      />
                    </div>
                  </div>
                )}

                {/* Status Bar & Action Buttons */}
                {saveMessage && (
                  <div
                    className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${
                      saveState === 'saved'
                        ? 'bg-[#EBF4F0] text-[#0B4F35]'
                        : saveState === 'error'
                        ? 'bg-red-50 text-red-700'
                        : 'bg-[#FBF6E8] text-[#7D5B0B]'
                    }`}
                  >
                    {saveState === 'saved' ? (
                      <Check className="w-4 h-4 shrink-0" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0" />
                    )}
                    <span>{saveMessage}</span>
                  </div>
                )}

                <div className="pt-2 flex flex-col sm:flex-row gap-3">
                  <button
                    type="button"
                    disabled={
                      saveState === 'saving' ||
                      !isScoreValid ||
                      Boolean(gradingClosed) ||
                      (gradeLocked && !isAdmin) ||
                      studentAllowedSubjects.length === 0
                    }
                    onClick={() => handleSaveIndividual(false)}
                    className="h-12 px-6 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    {saveState === 'saving' ? 'Menyimpan...' : 'Simpan Nilai'}
                  </button>

                  <button
                    type="button"
                    disabled={
                      saveState === 'saving' ||
                      !isScoreValid ||
                      Boolean(gradingClosed) ||
                      (gradeLocked && !isAdmin) ||
                      studentAllowedSubjects.length === 0
                    }
                    onClick={() => handleSaveIndividual(true)}
                    className="h-12 px-5 rounded-xl border border-[#0B4F35] text-[#0B4F35] bg-white text-sm font-semibold hover:bg-[#EBF4F0] transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    Simpan & Lanjut Santri Berikutnya
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ==================== MODE B: INPUT MASSAL PER KELAS ==================== */
        <div className="space-y-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#55665F] mb-1">Kelas</label>
                <select
                  value={batchClassId}
                  onChange={(e) => setBatchClassId(Number(e.target.value))}
                  className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm font-medium bg-white"
                >
                  {allowedClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                      {c.genderGroup === 'LP' ? ` (${getGenderGroupShort(c.genderGroup)})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#55665F] mb-1">
                  Mata Pelajaran
                </label>
                <select
                  value={batchSubjectId}
                  onChange={(e) => setBatchSubjectId(Number(e.target.value))}
                  className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm font-medium bg-white"
                >
                  {batchAllowedSubjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayOrder}. {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#55665F] mb-1">
                  Cari Santri
                </label>
                <input
                  type="text"
                  placeholder="Nama / NIS..."
                  value={batchSearch}
                  onChange={(e) => setBatchSearch(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#55665F] mb-1">
                  Filter Status
                </label>
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#F6F8F7] border border-[#E2E8E5] rounded-xl h-11">
                  {(
                    [
                      { id: 'all', label: 'Semua' },
                      { id: 'filled', label: 'Terisi' },
                      { id: 'empty', label: 'Kosong' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setBatchFilter(f.id)}
                      className={`rounded-lg text-xs font-semibold ${
                        batchFilter === f.id ? 'bg-white text-[#0B4F35] shadow-sm' : 'text-[#55665F]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EEF2F0]">
              <p className="text-xs text-[#55665F]">
                Menampilkan <strong>{filteredBatchRows.length}</strong> dari {batchRows.length} santri ·
                Terisi:{' '}
                <strong className="font-mono-num text-[#0B4F35]">
                  {batchRows.filter((r) => r.isNotApplicable || r.scoreStr.trim() !== '').length}
                </strong>
              </p>

              <button
                type="button"
                disabled={batchSaving || Boolean(gradingClosed) || batchRows.length === 0}
                onClick={handleSaveAllBatch}
                className="h-11 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] flex items-center gap-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {batchSaving ? 'Menyimpan Semua...' : 'Simpan Semua Nilai'}
              </button>
            </div>

            {batchBanner && (
              <div className="p-3 rounded-xl bg-[#EBF4F0] text-[#0B4F35] text-xs font-medium">
                {batchBanner}
              </div>
            )}
          </div>

          {batchLoading ? (
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-10 text-center text-sm text-[#55665F]">
              Memuat daftar nilai kelas...
            </div>
          ) : (
            <>
              {/* Mobile Cards (< lg) */}
              <div className="lg:hidden space-y-3">
                {filteredBatchRows.map((row, idx) => (
                  <div
                    key={row.studentId}
                    className="bg-white border border-[#E2E8E5] rounded-2xl p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-[#111815]">
                          {idx + 1}. {row.studentName}
                        </p>
                        <p className="text-xs font-mono-num text-[#55665F]">
                          NIS {row.nis || '-'}
                          {row.predicate ? ` · ${row.predicate}` : ''}
                        </p>
                      </div>
                      <label className="flex items-center gap-1.5 text-xs text-[#55665F]">
                        <input
                          type="checkbox"
                          checked={row.isNotApplicable}
                          disabled={row.isLocked && !isAdmin}
                          onChange={(e) =>
                            updateBatchRow(row.studentId, { isNotApplicable: e.target.checked })
                          }
                          className="w-4 h-4 accent-[#0B4F35]"
                        />
                        Tdk Berlaku
                      </label>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={100}
                        disabled={row.isNotApplicable || (row.isLocked && !isAdmin)}
                        placeholder="0–100"
                        value={row.isNotApplicable ? '' : row.scoreStr}
                        onChange={(e) => updateBatchRow(row.studentId, { scoreStr: e.target.value })}
                        className="h-12 px-3 rounded-xl border border-[#CBD5D0] text-lg font-bold font-mono-num text-center"
                      />
                      <button
                        type="button"
                        disabled={row.saveStatus === 'saving' || (row.isLocked && !isAdmin)}
                        onClick={() => handleSaveSingleBatchRow(row)}
                        className="col-span-2 h-12 rounded-xl bg-[#EBF4F0] text-[#0B4F35] text-xs font-semibold hover:bg-[#D7EBE1]"
                      >
                        {row.saveStatus === 'saving'
                          ? 'Menyimpan...'
                          : row.saveStatus === 'saved'
                          ? 'Tersimpan'
                          : 'Simpan Santri Ini'}
                      </button>
                    </div>

                    {!row.isNotApplicable && (
                      <>
                        <textarea
                          rows={2}
                          disabled={row.isLocked && !isAdmin}
                          value={row.competencyText}
                          onChange={(e) =>
                            updateBatchRow(row.studentId, {
                              competencyText: e.target.value,
                              competencyMethod:
                                row.competencyMethod === 'auto'
                                  ? 'auto_edited'
                                  : row.competencyMethod,
                            })
                          }
                          placeholder="Capaian kompetensi..."
                          className="w-full p-2.5 rounded-xl border border-[#E2E8E5] text-xs"
                        />
                        <input
                          type="text"
                          disabled={row.isLocked && !isAdmin}
                          value={row.advice}
                          onChange={(e) => updateBatchRow(row.studentId, { advice: e.target.value })}
                          placeholder="Nasihat singkat (opsional)..."
                          className="w-full h-10 px-3 rounded-xl border border-[#E2E8E5] text-xs"
                        />
                      </>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Spreadsheet-Style Table (lg+) */}
              <div className="hidden lg:block bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#55665F]">
                        <th className="py-3 px-4 w-12">No</th>
                        <th className="py-3 px-4 w-56">Santri</th>
                        <th className="py-3 px-3 w-28 text-center">Nilai (0–100)</th>
                        <th className="py-3 px-3 w-28 text-center">Tdk Berlaku</th>
                        <th className="py-3 px-4">Capaian Kompetensi & Nasihat</th>
                        <th className="py-3 px-4 w-28 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF2F0] text-sm">
                      {filteredBatchRows.map((row, idx) => (
                        <tr key={row.studentId} className="hover:bg-[#FAFCFB] align-top">
                          <td className="py-3 px-4 font-mono-num text-xs text-[#55665F]">
                            {idx + 1}
                          </td>
                          <td className="py-3 px-4">
                            <p className="font-semibold text-[#111815]">{row.studentName}</p>
                            <p className="text-xs font-mono-num text-[#55665F]">
                              NIS {row.nis || '-'}
                              {row.predicate ? ` · ${row.predicate}` : ''}
                            </p>
                          </td>
                          <td className="py-3 px-3">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              disabled={row.isNotApplicable || (row.isLocked && !isAdmin)}
                              value={row.isNotApplicable ? '' : row.scoreStr}
                              onChange={(e) =>
                                updateBatchRow(row.studentId, { scoreStr: e.target.value })
                              }
                              className="w-full h-10 px-2 rounded-lg border border-[#CBD5D0] text-center font-bold font-mono-num focus:outline-none focus:border-[#0B4F35] disabled:bg-[#F6F8F7]"
                            />
                          </td>
                          <td className="py-3 px-3 text-center pt-5">
                            <input
                              type="checkbox"
                              checked={row.isNotApplicable}
                              disabled={row.isLocked && !isAdmin}
                              onChange={(e) =>
                                updateBatchRow(row.studentId, { isNotApplicable: e.target.checked })
                              }
                              className="w-4 h-4 accent-[#0B4F35]"
                            />
                          </td>
                          <td className="py-3 px-4 space-y-1.5">
                            {row.isNotApplicable ? (
                              <span className="text-xs text-[#55665F] italic">
                                Ditandai Tidak Berlaku (tampil tanda strip pada rapor)
                              </span>
                            ) : (
                              <>
                                <textarea
                                  rows={2}
                                  disabled={row.isLocked && !isAdmin}
                                  value={row.competencyText}
                                  onChange={(e) =>
                                    updateBatchRow(row.studentId, {
                                      competencyText: e.target.value,
                                      competencyMethod:
                                        row.competencyMethod === 'auto'
                                          ? 'auto_edited'
                                          : row.competencyMethod,
                                    })
                                  }
                                  placeholder="Capaian kompetensi otomatis muncul saat nilai diisi..."
                                  className="w-full p-2 rounded-lg border border-[#E2E8E5] text-xs focus:outline-none focus:border-[#0B4F35]"
                                />
                                <input
                                  type="text"
                                  disabled={row.isLocked && !isAdmin}
                                  value={row.advice}
                                  onChange={(e) =>
                                    updateBatchRow(row.studentId, { advice: e.target.value })
                                  }
                                  placeholder="Nasihat tambahan guru (opsional)..."
                                  className="w-full h-8 px-2.5 rounded-lg border border-[#E2E8E5] text-xs"
                                />
                              </>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {row.isLocked && !isAdmin ? (
                              <span className="text-xs text-[#9A7114] inline-flex items-center gap-1">
                                <Lock className="w-3.5 h-3.5" /> Kunci
                              </span>
                            ) : (
                              <button
                                type="button"
                                disabled={row.saveStatus === 'saving'}
                                onClick={() => handleSaveSingleBatchRow(row)}
                                className={`h-9 px-3 rounded-lg text-xs font-semibold ${
                                  row.saveStatus === 'saved'
                                    ? 'bg-[#EBF4F0] text-[#0B4F35]'
                                    : row.dirty
                                    ? 'bg-[#0B4F35] text-white'
                                    : 'border border-[#CBD5D0] text-[#111815] hover:bg-[#F6F8F7]'
                                }`}
                              >
                                {row.saveStatus === 'saving'
                                  ? '...'
                                  : row.saveStatus === 'saved'
                                  ? 'Tersimpan'
                                  : 'Simpan'}
                              </button>
                            )}
                            {row.errorMsg && (
                              <p className="text-[11px] text-red-600 mt-1">{row.errorMsg}</p>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Conflict Resolution Modal */}
      {conflictState && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl max-w-lg w-full p-6 space-y-4">
            <h3 className="text-lg font-bold font-display text-red-700">
              Konflik Perubahan Nilai Terdeteksi
            </h3>
            <p className="text-xs text-[#55665F]">
              Pengguna lain telah memperbarui nilai ini lebih baru di server. Pilih data mana yang ingin Anda pertahankan agar tidak menimpa secara diam-diam:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5] space-y-1">
                <p className="font-bold text-[#111815]">Data Terbaru di Server</p>
                <p>
                  Nilai:{' '}
                  <strong className="font-mono-num">
                    {conflictState.serverGrade.isNotApplicable
                      ? 'Tidak Berlaku (-)'
                      : conflictState.serverGrade.score ?? 'Kosong'}
                  </strong>
                </p>
                <p className="text-[#55665F]">{conflictState.serverGrade.competencyText || '-'}</p>
              </div>
              <div className="p-3.5 rounded-xl bg-[#FBF6E8] border border-[#B88B22]/40 space-y-1">
                <p className="font-bold text-[#7D5B0B]">Perubahan Anda</p>
                <p>
                  Nilai:{' '}
                  <strong className="font-mono-num">
                    {conflictState.localPayload.isNotApplicable
                      ? 'Tidak Berlaku (-)'
                      : String(conflictState.localPayload.score ?? 'Kosong')}
                  </strong>
                </p>
                <p className="text-[#55665F]">
                  {String(conflictState.localPayload.competencyText || '-')}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  // Accept server value
                  setScoreStr(
                    conflictState.serverGrade.score !== null
                      ? String(conflictState.serverGrade.score)
                      : ''
                  );
                  setIsNA(conflictState.serverGrade.isNotApplicable);
                  setCompetencyText(conflictState.serverGrade.competencyText);
                  setGradeVersion(conflictState.serverGrade.version);
                  if (conflictState.localPayload.draftKey) {
                    removeOfflineDraft(String(conflictState.localPayload.draftKey));
                    setOfflineDrafts(getOfflineDrafts());
                  }
                  setConflictState(null);
                  setSaveMessage('Data terbaru dari server diterapkan.');
                }}
                className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-xs font-semibold text-[#111815]"
              >
                Gunakan Data Server
              </button>
              <button
                type="button"
                onClick={async () => {
                  if (conflictState.localPayload.draftKey) {
                    await apiRequest('/grades', {
                      method: 'POST',
                      body: { ...conflictState.localPayload, forceOverwrite: true },
                    });
                    removeOfflineDraft(String(conflictState.localPayload.draftKey));
                    setOfflineDrafts(getOfflineDrafts());
                    setConflictState(null);
                    onDataMutated();
                  } else {
                    await handleSaveIndividual(false, true);
                  }
                }}
                className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold"
              >
                Simpan Perubahan Saya
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
