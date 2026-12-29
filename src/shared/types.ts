export type RoleType = 'super_admin' | 'admin' | 'teacher' | 'homeroom';
export type GenderGroup = 'L' | 'P';
export type ClassGenderGroup = 'L' | 'P' | 'LP';

export type CompetencyMethod = 'auto' | 'manual' | 'auto_edited';
export type RankingMethod = 'auto' | 'manual' | 'auto_edited';
export type RankingDisplayMode = 'top3' | 'top5' | 'top10' | 'all' | 'disabled';
export type PromotionStatus = 'naik_kelas' | 'tidak_naik' | 'lulus' | 'belum_diputuskan';
export type ReportStatus =
  | 'belum_diisi'
  | 'dalam_pengisian'
  | 'siap_diverifikasi'
  | 'sudah_difinalisasi';

export interface CustomStudentFieldDef {
  key: string;
  label: string;
  required: boolean;
  showOnReport: boolean;
}

export interface StudentReportFieldsConfig {
  showNis?: boolean;
  showNism: boolean;
  showNisn: boolean;
  showPesantrenClass: boolean;
  showClass: boolean;
  showAddress: boolean;
}

export interface PromotionWordingConfig {
  naik: string;
  tidakNaik: string;
  lulus: string;
}

export interface AppSettings {
  appName: string;
  institutionName: string;
  motto: string;
  address: string;
  institutionContact: string;
  primaryColor: string;
  accentColor: string;
  leaderName: string;
  leaderTitle: string;
  homeroomSignLabel: string;
  parentSignLabel: string;
  logoUrl: string;
  leaderSignatureUrl: string;
  stampUrl: string;
  showRankingOnReport: boolean;
  rankingDisplayMode?: RankingDisplayMode;
  showRankProgressOnReport: boolean;
  showHomeroomNoteOnReport: boolean;
  showPromotionOnSem2: boolean;
  showAdviceOnReport: boolean;
  requireApprovalForDigitalSign: boolean;
  defaultNoteTemplates: string[];
  defaultAdviceTemplates: string[];
  reportTitle: string;
  reportSubtitle: string;
  reportHeaderNote: string;
  paperSize: 'F4' | 'A4';
  paperMarginMm: number;
  minReadableFontPt: number;
  sem1FormatNote: string;
  sem2FormatNote: string;
  averageMethod: 'equal' | 'weighted';
  subjectWeights: Record<string, number>;
  rankingMethodDefault: 'auto' | 'manual';
  promotionWording: PromotionWordingConfig;
  studentReportFields: StudentReportFieldsConfig;
  customStudentFields: CustomStudentFieldDef[];
  allowAutoLockOnFinalize: boolean;
  sessionDurationDays: number;
  teacherPinActivationOpen?: boolean;
  lowDataMode?: boolean;
}

export interface ReportConfigVersionDTO {
  version: number;
  savedAt: string;
  savedBy: string;
  summary: string;
  snapshot: Partial<AppSettings>;
}

export interface BackupHistoryEntryDTO {
  id: string;
  createdAt: string;
  actorName: string;
  type:
    | 'manual_download'
    | 'pre_restore_snapshot'
    | 'restore_completed'
    | 'pre_bulk_delete'
    | 'pre_replace_import';
  schemaVersion: string;
  checksum?: string;
  checksumShort?: string;
  note?: string;
  counts: Record<string, number>;
}

export interface SystemBackupSummaryDTO {
  id: number;
  backupType: string;
  actorName: string;
  schemaVersion: string;
  checksumShort: string;
  counts: Record<string, number>;
  note: string;
  createdAt: string;
}

export interface BulkDeletePreviewDTO {
  entity: 'students' | 'teachers';
  totalMatched: number;
  safeToDeleteCount: number;
  protectedCount: number;
  finalizedReportCount: number;
  excludedAdminCount?: number;
  sampleItems: Array<{
    id: number;
    label: string;
    sublabel?: string;
    protected: boolean;
    reason?: string;
  }>;
}

export interface ImportPreviewDTO {
  mode: 'add' | 'update' | 'replace_active';
  totalRows: number;
  validRows: number;
  invalidRows: Array<{ row: number; reason: string }>;
  toAddCount: number;
  toUpdateCount: number;
  toSkipCount: number;
  toArchiveCount: number;
  protectedArchiveCount: number;
  sampleAdd: Array<{ key: string; name: string; extra?: string }>;
  sampleUpdate: Array<{ key: string; name: string; extra?: string }>;
  sampleArchive: Array<{ key: string; name: string; extra?: string; protected?: boolean }>;
}

export interface AdminAccountDTO {
  profileId: number;
  username: string | null;
  email: string | null;
  fullName: string;
  phone: string | null;
  isActive: boolean;
  isDemo: boolean;
  roles: RoleType[];
  createdAt: string;
}

export interface SystemHealthDTO {
  appVersion: string;
  checkedAt: string;
  runtime: string;
  database: {
    status: 'ok' | 'error';
    latencyMs: number;
    tableCount: number;
  };
  api: {
    status: 'ok';
    nodeVersion: string;
  };
  sync: {
    mode: 'manual' | 'supabase' | 'websocket' | 'polling';
    configured: boolean;
  };
  auth: {
    mode: 'scrypt-hmac-cookie';
    activeSuperAdmins: number;
    activeAdmins: number;
    recommendedSuperAdminsMin: number;
  };
  storage: {
    mode: string;
    note: string;
  };
  backup: {
    lastBackupAt: string | null;
    historyCount: number;
  };
  counts: {
    activeStudents: number;
    activeTeachers: number;
    activeClasses: number;
    activeSubjects: number;
    totalReports: number;
    finalizedReports: number;
    totalGrades: number;
  };
  recentSafeErrors: Array<{
    at: string;
    code: string;
    context: string;
  }>;
}

export interface UserSession {
  profileId: number;
  uid: string | null;
  username: string | null;
  email: string | null;
  fullName: string;
  roles: RoleType[];
  teacherId: number | null;
  mustChangePin?: boolean;
  homeroomClassIds: number[];
  teacherAssignments: Array<{
    classId: number;
    className: string;
    genderGroup?: ClassGenderGroup;
    subjectId: number;
    subjectName: string;
  }>;
}

export interface PublicTeacherPickerItem {
  id: number;
  fullName: string;
  title: string;
  teacherCode: string | null;
  hasPin: boolean;
  mustChangePin: boolean;
  allowPinSetup: boolean;
  canCreatePin: boolean;
  hasPendingActivationCode?: boolean;
}

export interface GradeCategoryDTO {
  id: number;
  minScore: number;
  maxScore: number;
  label: string;
  predicateCode: string;
  sortOrder: number;
}

export interface CompetencyTemplateDTO {
  id: number;
  subjectId: number | null;
  categoryId: number;
  templateText: string;
  isActive: boolean;
}

export interface AcademicYearDTO {
  id: number;
  name: string;
  isActive: boolean;
  startDate: string | null;
  endDate: string | null;
  isDemo: boolean;
}

export interface SemesterDTO {
  id: number;
  academicYearId: number;
  academicYearName?: string;
  number: number; // 1 or 2
  name: string;
  isActive: boolean;
  isGradingOpen: boolean;
  reportDate: string;
  reportPlace: string;
  isDemo: boolean;
}

export interface ClassDTO {
  id: number;
  name: string;
  genderGroup: ClassGenderGroup;
  pesantrenLevel: string;
  levelOrder: number;
  academicYearId: number;
  isActive: boolean;
  isDemo: boolean;
  homeroomTeacherId?: number | null;
  homeroomTeacherName?: string | null;
  studentCount?: number;
  subjectIds?: number[];
}

export interface SubjectDTO {
  id: number;
  code: string;
  name: string;
  displayOrder: number;
  isActive: boolean;
  isDemo: boolean;
  hasGrades?: boolean;
}

export interface StudentDTO {
  id: number;
  fullName: string;
  nis: string | null;
  nism?: string | null;
  nisn?: string | null;
  gender: 'L' | 'P';
  birthPlace: string;
  birthDate: string;
  currentClassId: number | null;
  currentClassName?: string | null;
  pesantrenClass: string;
  generalClass?: string;
  parentName: string;
  parentWhatsapp: string;
  address: string;
  photoUrl: string;
  status: 'active' | 'inactive' | 'alumni' | 'archived';
  entryYear: number;
  isDemo: boolean;
  hasAcademicHistory?: boolean;
  hasFinalizedReport?: boolean;
}

export type TeacherAccountStatus =
  | 'belum_aktivasi'
  | 'belum_membuat_pin'
  | 'aktif'
  | 'dinonaktifkan';

export interface TeacherDTO {
  id: number;
  profileId: number | null;
  fullName: string;
  title: string;
  teacherCode: string | null;
  gender: 'L' | 'P';
  phone: string;
  email: string;
  username: string | null;
  isActive: boolean;
  isDemo: boolean;
  roles: RoleType[];
  accountStatus: TeacherAccountStatus;
  hasPin: boolean;
  mustChangePin: boolean;
  allowPinSetup: boolean;
  activatedAt: string | null;
  pinSetAt: string | null;
  lastLoginAt: string | null;
  activeActivationCodeExpiry: string | null;
  activeActivationCodeHint: string | null;
  activeSessionCount: number;
  hasAcademicHistory?: boolean;
  assignments: Array<{
    id: number;
    classId: number;
    className: string;
    genderGroup?: ClassGenderGroup;
    subjectId: number;
    subjectName: string;
  }>;
  homeroomClasses: Array<{
    id: number;
    classId: number;
    className: string;
    genderGroup?: ClassGenderGroup;
  }>;
}

export interface GradeDTO {
  id?: number;
  studentId: number;
  subjectId: number;
  classId: number;
  semesterId: number;
  score: number | null;
  isNotApplicable: boolean;
  predicate: string;
  competencyText: string;
  competencyMethod: CompetencyMethod;
  advice: string;
  isLocked: boolean;
  version: number;
  updatedAt?: string;
  updatedByName?: string;
}

export interface RankingDTO {
  id?: number;
  studentId: number;
  studentName: string;
  nis: string | null;
  nism?: string | null;
  gender?: 'L' | 'P';
  classId: number;
  semesterId: number;
  averageScore: number | null;
  completedSubjects: number;
  totalRequiredSubjects: number;
  isComplete: boolean;
  autoRank: number | null;
  manualRank: number | null;
  officialRank: number | null;
  method: RankingMethod;
  totalParticipants: number;
  prevSemesterRank: number | null;
  prevTotalParticipants: number | null;
  rankDelta: number | null;
  progressText: string;
  manualReason: string;
  isSharedRank: boolean;
  isFinalized: boolean;
  needsReverification: boolean;
}

export interface PromotionDTO {
  id?: number;
  studentId: number;
  studentName: string;
  nis: string | null;
  nism?: string | null;
  gender?: 'L' | 'P';
  semesterId: number;
  fromClassId: number;
  fromClassName?: string;
  averageScore: number | null;
  officialRank: number | null;
  status: PromotionStatus;
  targetClassName: string;
  targetClassId: number | null;
  internalReason: string;
  reportNote: string;
  isApproved: boolean;
  isPromotedToNextYear: boolean;
}

export interface ReportCardSummaryDTO {
  reportCardId: number | null;
  studentId: number;
  studentName: string;
  nis: string | null;
  nism?: string | null;
  nisn?: string | null;
  gender: 'L' | 'P';
  classId: number;
  className: string;
  genderGroup: ClassGenderGroup;
  pesantrenClass: string;
  generalClass?: string;
  semesterId: number;
  status: ReportStatus;
  averageScore: number | null;
  completedSubjects: number;
  totalSubjects: number;
  autoRank: number | null;
  officialRank: number | null;
  totalParticipants: number;
  rankingMethod: RankingMethod;
  homeroomNote: string;
  promotionStatus: PromotionStatus | null;
  targetClassName: string | null;
  isLocked: boolean;
  needsReverification: boolean;
  finalizedAt: string | null;
  versionCount: number;
}

export interface FullReportCardDTO {
  student: StudentDTO;
  classInfo: {
    id: number;
    name: string;
    genderGroup?: ClassGenderGroup;
    pesantrenLevel: string;
    homeroomTeacherName: string;
  };
  semester: SemesterDTO;
  academicYear: AcademicYearDTO;
  subjects: Array<{
    no: number;
    subjectId: number;
    subjectName: string;
    score: number | null;
    isNotApplicable: boolean;
    predicate: string;
    competencyText: string;
    advice: string;
  }>;
  averageScore: number | null;
  ranking: {
    officialRank: number | null;
    autoRank: number | null;
    totalParticipants: number;
    prevSemesterRank: number | null;
    prevTotalParticipants: number | null;
    rankDelta: number | null;
    progressText: string;
    method: RankingMethod;
  } | null;
  homeroomNote: string;
  promotion: {
    status: PromotionStatus;
    targetClassName: string;
    reportNote: string;
    isApproved: boolean;
  } | null;
  reportStatus: ReportStatus;
  isLocked: boolean;
  finalizedAt: string | null;
  gradeCategories: GradeCategoryDTO[];
  settings: AppSettings;
}

export interface AuditLogDTO {
  id: number;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  oldValueJson: string | null;
  newValueJson: string | null;
  reason: string;
  createdAt: string;
}

export interface DashboardDataDTO {
  activeYear: AcademicYearDTO | null;
  activeSemester: SemesterDTO | null;
  summary: {
    activeStudents: number;
    maleStudents: number;
    femaleStudents: number;
    activeTeachers: number;
    activeClasses: number;
    activeSubjects: number;
    reportsCompleted: number;
    reportsIncomplete: number;
    reportsFinalized: number;
    gradingPercentage: number;
    totalGradeSlots: number;
    filledGradeSlots: number;
  };
  teacherProgress: Array<{
    teacherId: number;
    teacherName: string;
    filled: number;
    total: number;
    percentage: number;
    subjects: string[];
  }>;
  subjectProgress: Array<{
    subjectId: number;
    subjectName: string;
    filled: number;
    total: number;
    percentage: number;
  }>;
  classProgress: Array<{
    classId: number;
    className: string;
    genderGroup: ClassGenderGroup;
    homeroomName: string;
    studentCount: number;
    filled: number;
    total: number;
    percentage: number;
    finalizedCount: number;
  }>;
  incompleteTeachers: Array<{
    teacherId: number;
    teacherName: string;
    remaining: number;
    percentage: number;
  }>;
  incompleteStudents: Array<{
    studentId: number;
    studentName: string;
    nis: string | null;
    nism?: string | null;
    gender: 'L' | 'P';
    className: string;
    filled: number;
    total: number;
  }>;
  hasDemoData: boolean;
  teacherPinStatus?: {
    activationOpen: boolean;
    totalActiveTeachers: number;
    activatedTeachers: number;
    pendingPinTeachers: number;
    recentActivations: Array<{
      teacherId: number;
      fullName: string;
      activatedAt: string;
    }>;
  };
}
