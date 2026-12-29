import type {
  AppSettings,
  ClassGenderGroup,
  CompetencyTemplateDTO,
  FullReportCardDTO,
  GradeCategoryDTO,
  RankingDisplayMode,
} from './types.ts';

export const APP_VERSION = '1.3.3';

export const DEFAULT_SUBJECTS_PQPS = [
  { code: 'BAR', name: 'Bahasa Arab', displayOrder: 1 },
  { code: 'PBA', name: 'Praktek Bahasa Arab', displayOrder: 2 },
  { code: 'MAD', name: 'Materi Adab', displayOrder: 3 },
  { code: 'PAD', name: 'Praktek Adab sehari-hari', displayOrder: 4 },
  { code: 'PIB', name: 'Praktek Ibadah', displayOrder: 5 },
  { code: 'HZD', name: 'Hafalan Zikir & Do’a', displayOrder: 6 },
  { code: 'FQH', name: 'Fiqih', displayOrder: 7 },
  { code: 'TJW', name: 'Ilmu Tajwid', displayOrder: 8 },
  { code: 'BAQ', name: 'Bacaan al-Qur’an', displayOrder: 9 },
  { code: 'HAQ', name: 'Hafalan al-Qur’an', displayOrder: 10 },
  { code: 'HKT', name: 'Hafalan Kitab', displayOrder: 11 },
  { code: 'BKT', name: 'Bacaan Kitab', displayOrder: 12 },
  { code: 'NHW', name: 'Nahwu', displayOrder: 13 },
  { code: 'SRF', name: 'Shorof', displayOrder: 14 },
  { code: 'AKH', name: 'Akhlak', displayOrder: 15 },
  { code: 'SRH', name: 'Sirah An-Nabawiyah', displayOrder: 16 },
] as const;

export const DEFAULT_GRADE_CATEGORIES = [
  { minScore: 50, maxScore: 60, label: 'Tidak Lulus', predicateCode: 'D', sortOrder: 1 },
  { minScore: 61, maxScore: 75, label: 'Cukup', predicateCode: 'C', sortOrder: 2 },
  { minScore: 76, maxScore: 85, label: 'Baik', predicateCode: 'B', sortOrder: 3 },
  { minScore: 86, maxScore: 99, label: 'Sangat Baik', predicateCode: 'A', sortOrder: 4 },
] as const;

export const DEFAULT_COMPETENCY_BY_PREDICATE: Record<string, string> = {
  D: 'Alhamdulillah, kemampuan {mapel} Ananda semester ini belum tuntas dan perlu pembinaan serta perbaikan lebih lanjut.',
  C: 'Alhamdulillah, kemampuan {mapel} Ananda semester ini sudah cukup baik.',
  B: 'Alhamdulillah, kemampuan {mapel} Ananda semester ini sudah baik.',
  A: 'MasyaAllah, kemampuan {mapel} Ananda semester ini sangat baik. Pertahankan dan terus tingkatkan.',
};

export const DEFAULT_HOMEROOM_NOTE_TEMPLATES = [
  "Ananda perbanyaklah Muroja'ah, tingkatkan ibadah sehari-hari, dan teruslah memperbaiki diri terutama Akhlak dan Adab. Amalkanlah ilmu yang sudah Ananda dapat, ilmu tanpa amal seperti pohon yang tidak berbuah. Keberkahan ilmu itu akan dilihat dari amal Antum, dan jadilah kebanggaan bagi kedua orang tua Antum.",
  "Alhamdulillah, Ananda menunjukkan perkembangan yang baik dalam belajar dan beribadah. Tingkatkan kedisiplinan, adab kepada guru, serta semangat dalam menghafal Al-Qur'an.",
  "MasyaAllah, prestasi belajar dan adab Ananda semester ini sangat membanggakan. Pertahankan istiqamah dalam muroja'ah Al-Qur'an, shalat berjamaah, dan menjadi teladan bagi teman-teman.",
  "Alhamdulillah, Ananda telah berproses dengan baik di pondok. Perlu pendampingan dan semangat lebih dalam kedisiplinan waktu belajar, muroja'ah hafalan, serta memperhalus adab sehari-hari.",
];

export const DEFAULT_ADVICE_TEMPLATES = [
  "Pertahankan semangat belajar dan rutin muroja'ah materi setiap hari.",
  "Perbanyak latihan membaca dan praktik langsung bersama ustadz pembimbing.",
  "Tingkatkan kedisiplinan mencatat, menyimak pelajaran, dan menjaga adab di majelis ilmu.",
];

export const DEFAULT_APP_SETTINGS: AppSettings = {
  appName: 'E-RAPOR PQPS',
  institutionName: "Pondok Qur'an Para Sahabat",
  motto: 'Mencintai Allah dan Rasul Sekokoh Para Sahabat',
  address: 'RT 001 Desa Pelayangan, Kecamatan Muara Tembesi',
  institutionContact: 'Telp/WA Pondok · info@pqps.sch.id',
  primaryColor: '#0B4F35',
  accentColor: '#B88B22',
  leaderName: 'AHMAD MAHBUBI ANSORI, S.H, M.Pd.',
  leaderTitle: 'Pimpinan Pondok Pesantren',
  homeroomSignLabel: 'Guru Kelas',
  parentSignLabel: 'Orang Tua/ Wali',
  logoUrl: '/logo-pqps.jpeg',
  leaderSignatureUrl: '',
  stampUrl: '',
  showRankingOnReport: true,
  rankingDisplayMode: 'top5',
  showRankProgressOnReport: true,
  showHomeroomNoteOnReport: true,
  showPromotionOnSem2: true,
  showAdviceOnReport: true,
  requireApprovalForDigitalSign: true,
  defaultNoteTemplates: DEFAULT_HOMEROOM_NOTE_TEMPLATES,
  defaultAdviceTemplates: DEFAULT_ADVICE_TEMPLATES,
  reportTitle: 'RAPOR DAN PROFIL SANTRI',
  reportSubtitle: "PONDOK QUR'AN PARA SAHABAT",
  reportHeaderNote: '',
  paperSize: 'F4',
  paperMarginMm: 12,
  minReadableFontPt: 7.5,
  sem1FormatNote: 'Format Semester Ganjil (evaluasi tengah tahun ajaran)',
  sem2FormatNote: 'Format Semester Genap (memuat keputusan kenaikan kelas / kelulusan)',
  averageMethod: 'equal',
  subjectWeights: {},
  rankingMethodDefault: 'auto',
  promotionWording: {
    naik: 'Naik ke Kelas {target_kelas}',
    tidakNaik: 'Tinggal di Kelas {kelas_asal}',
    lulus: 'LULUS / TAMAT PENDIDIKAN PONDOK',
  },
  studentReportFields: {
    showNis: true,
    showNism: true,
    showNisn: false,
    showPesantrenClass: true,
    showClass: true,
    showAddress: true,
  },
  customStudentFields: [],
  allowAutoLockOnFinalize: true,
  sessionDurationDays: 30,
  teacherPinActivationOpen: true,
  lowDataMode: true,
};

export function getStudentNis(student: {
  nis?: string | null;
  nism?: string | null;
  nisn?: string | null;
}): string {
  return (student.nis || student.nism || student.nisn || '').trim();
}

export function isCombinedClassName(name: string | null | undefined): boolean {
  const n = (name || '').trim().toLowerCase();
  if (!n) return false;
  const hasIkhwan = /\bikhwan\b/.test(n) || /\bputra\b/.test(n) || /\blaki\b/.test(n);
  const hasAkhwat = /\bakhwat\b/.test(n) || /\bputri\b/.test(n) || /\bperempuan\b/.test(n);
  if (hasIkhwan && hasAkhwat) return true;
  if (/\bgabungan\b/.test(n)) return true;
  if (/\bl\s*[\/&+]\s*p\b/.test(n)) return true;
  return false;
}

export function normalizeClassGenderGroup(raw: unknown): ClassGenderGroup {
  const s = String(raw || '').trim().toLowerCase();
  if (
    s === 'lp' ||
    s === 'l/p' ||
    s === 'l&p' ||
    s === 'l & p' ||
    s === 'gabungan' ||
    s === 'campuran' ||
    s === 'ikhwan & akhwat' ||
    s === 'ikhwan dan akhwat' ||
    (s.includes('ikhwan') && s.includes('akhwat')) ||
    (s.includes('putra') && s.includes('putri')) ||
    (s.includes('laki') && s.includes('perempuan'))
  ) {
    return 'LP';
  }
  if (
    s === 'p' ||
    s.startsWith('perempuan') ||
    s.startsWith('putri') ||
    s.startsWith('akhwat') ||
    s === 'f' ||
    s === 'female'
  ) {
    return 'P';
  }
  return 'L';
}

export function classMatchesGenderTab(
  classGenderGroup: string | null | undefined,
  tab: 'L' | 'P'
): boolean {
  const g = normalizeClassGenderGroup(classGenderGroup);
  return g === 'LP' || g === tab;
}

export function getGenderGroupLabel(gender: 'L' | 'P' | 'LP' | string | undefined): string {
  const g = normalizeClassGenderGroup(gender);
  if (g === 'LP') return 'Santri Ikhwan & Akhwat';
  return g === 'P' ? 'Santri Perempuan' : 'Santri Laki-laki';
}

export function getGenderGroupShort(gender: 'L' | 'P' | 'LP' | string | undefined): string {
  const g = normalizeClassGenderGroup(gender);
  if (g === 'LP') return 'Ikhwan & Akhwat';
  return g === 'P' ? 'Perempuan' : 'Laki-laki';
}

export function sanitizeFileSegment(text: string): string {
  return (text || 'Data')
    .trim()
    .replace(/[\/\\:*?"<>|]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, 60) || 'Data';
}

export function buildSingleReportFileName(
  studentName: string,
  className: string,
  semester: string | number,
  academicYearName: string,
  ext: 'pdf' | 'docx' | 'xlsx'
): string {
  const s = sanitizeFileSegment(studentName);
  const c = sanitizeFileSegment(className);
  const semRaw = typeof semester === 'number' ? `Semester_${semester}` : semester;
  const sem = sanitizeFileSegment(semRaw);
  const yr = sanitizeFileSegment(academicYearName.replace(/\//g, '-'));
  return `Rapor_${s}_${c}_${sem}_${yr}.${ext}`;
}

export function buildBulkReportFileName(
  className: string,
  genderGroup: 'L' | 'P' | 'LP' | 'ALL' | string,
  semester: string | number,
  academicYearName: string,
  ext: 'pdf' | 'docx' | 'xlsx' | 'zip'
): string {
  const c = sanitizeFileSegment(className || 'SemuaKelas');
  const gNorm = (genderGroup || '').trim().toLowerCase();
  const g =
    gNorm === 'lp' ||
    gNorm.includes('gabungan') ||
    (gNorm.includes('ikhwan') && gNorm.includes('akhwat'))
      ? 'Ikhwan_Akhwat'
      : gNorm === 'l' || gNorm.includes('laki') || gNorm.includes('putra')
      ? 'Santri_Laki-laki'
      : gNorm === 'p' || gNorm.includes('perempuan') || gNorm.includes('putri')
      ? 'Santri_Perempuan'
      : 'Semua_Santri';
  const semRaw = typeof semester === 'number' ? `Semester_${semester}` : semester;
  const sem = sanitizeFileSegment(semRaw);
  const yr = sanitizeFileSegment(academicYearName.replace(/\//g, '-'));
  return `Rapor_${c}_${g}_${sem}_${yr}.${ext}`;
}

export function getGradeCategory(
  score: number | null | undefined,
  categories: GradeCategoryDTO[]
): GradeCategoryDTO | null {
  if (score === null || score === undefined || Number.isNaN(score)) return null;
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const sorted = [...categories].sort((a, b) => a.minScore - b.minScore);
  if (sorted.length === 0) return null;
  for (const cat of sorted) {
    if (clamped >= cat.minScore && clamped <= cat.maxScore) {
      return cat;
    }
  }
  if (clamped < sorted[0].minScore) {
    return sorted[0];
  }
  return sorted[sorted.length - 1];
}

/**
 * Menghapus duplikasi kategori predikat berdasarkan `predicateCode` (A/B/C/D)
 * yang dapat terjadi akibat seeding paralel pada cold start serverless,
 * lalu mengurutkannya sesuai `sortOrder` & `minScore`.
 */
export function getUniqueSortedGradeCategories(
  categories: GradeCategoryDTO[]
): GradeCategoryDTO[] {
  if (!Array.isArray(categories) || categories.length === 0) {
    return DEFAULT_GRADE_CATEGORIES.map((c, idx) => ({
      id: idx + 1,
      minScore: c.minScore,
      maxScore: c.maxScore,
      label: c.label,
      predicateCode: c.predicateCode,
      sortOrder: c.sortOrder,
    }));
  }

  const defaultByCode = new Map<string, (typeof DEFAULT_GRADE_CATEGORIES)[number]>(
    DEFAULT_GRADE_CATEGORIES.map((d) => [d.predicateCode.toUpperCase(), d])
  );
  const byKey = new Map<string, GradeCategoryDTO>();

  for (const cat of categories) {
    const code = (cat.predicateCode || '').trim().toUpperCase();
    const key = code || `${cat.minScore}-${cat.maxScore}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, cat);
      continue;
    }
    const def = defaultByCode.get(code);
    const catMatchesDef =
      Boolean(def) &&
      cat.minScore === def!.minScore &&
      cat.maxScore === def!.maxScore &&
      cat.label.trim().toLowerCase() === def!.label.toLowerCase();
    const existingMatchesDef =
      Boolean(def) &&
      existing.minScore === def!.minScore &&
      existing.maxScore === def!.maxScore &&
      existing.label.trim().toLowerCase() === def!.label.toLowerCase();
    if (catMatchesDef && !existingMatchesDef) {
      byKey.set(key, cat);
    } else if (catMatchesDef === existingMatchesDef && (cat.id ?? 0) < (existing.id ?? 0)) {
      byKey.set(key, cat);
    }
  }

  return Array.from(byKey.values()).sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.minScore - b.minScore
  );
}

/**
 * Mengembalikan tepat 4 entri Keterangan Nilai unik untuk pratinjau/cetak rapor.
 * Bila data masih berupa bawaan lama (mis. "0–60 Perlu Perbaikan" / "86–100 Sangat Baik"
 * termasuk pada snapshot rapor lama), otomatis dinormalisasi ke format resmi pondok:
 *   50 – 60 = Tidak Lulus | 76 – 85 = Baik
 *   61 – 75 = Cukup       | 86 – 99 = Sangat Baik
 */
export function getReportLegendCategories(
  categories: GradeCategoryDTO[]
): GradeCategoryDTO[] {
  const unique = getUniqueSortedGradeCategories(categories);
  return unique.map((cat) => {
    const code = (cat.predicateCode || '').trim().toUpperCase();
    const labelNorm = (cat.label || '').trim().toLowerCase();
    if (
      code === 'D' &&
      (labelNorm === 'perlu perbaikan' || (cat.minScore === 0 && cat.maxScore === 60))
    ) {
      return { ...cat, minScore: 50, maxScore: 60, label: 'Tidak Lulus', sortOrder: 1 };
    }
    if (code === 'C' && cat.minScore === 61 && cat.maxScore === 75 && labelNorm === 'cukup') {
      return { ...cat, sortOrder: 2 };
    }
    if (code === 'B' && cat.minScore === 76 && cat.maxScore === 85 && labelNorm === 'baik') {
      return { ...cat, sortOrder: 3 };
    }
    if (
      code === 'A' &&
      cat.minScore === 86 &&
      cat.maxScore === 100 &&
      labelNorm === 'sangat baik'
    ) {
      return { ...cat, maxScore: 99, sortOrder: 4 };
    }
    return cat;
  }).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.minScore - b.minScore);
}

export function generateCompetencyText(
  score: number | null | undefined,
  subjectId: number,
  subjectName: string,
  categories: GradeCategoryDTO[],
  templates: CompetencyTemplateDTO[]
): { predicate: string; text: string } {
  const cat = getGradeCategory(score, categories);
  if (!cat) {
    return { predicate: '', text: '' };
  }

  // Prefer subject-specific active template, then global active template, then fallback
  const specific = templates.find(
    (t) => t.isActive && t.subjectId === subjectId && t.categoryId === cat.id
  );
  const globalTpl = templates.find(
    (t) => t.isActive && t.subjectId === null && t.categoryId === cat.id
  );

  const rawTemplate =
    specific?.templateText ||
    globalTpl?.templateText ||
    DEFAULT_COMPETENCY_BY_PREDICATE[cat.predicateCode] ||
    DEFAULT_COMPETENCY_BY_PREDICATE.B;

  const cleanSubjectName = subjectName.replace(/^Materi\s+/i, '');
  const text = rawTemplate
    .replace(/\{mapel\}/gi, subjectName)
    .replace(/\{mapel_singkat\}/gi, cleanSubjectName);

  return { predicate: cat.label, text };
}

/**
 * Menghitung rata-rata secara akurat:
 * - Nilai 0 TETAP dihitung sebagai angka valid
 * - Nilai kosong (null/undefined) TIDAK dihitung sebagai nol
 * - Mata pelajaran Tidak Berlaku (isNotApplicable = true) TIDAK dihitung
 * - Mendukung metode rata-rata sama rata ('equal') maupun berbobot ('weighted') secara aman
 */
export function calculateValidAverage(
  items: Array<{ score: number | null | undefined; isNotApplicable?: boolean; subjectId?: number }>,
  options?: { method?: 'equal' | 'weighted'; subjectWeights?: Record<string, number> }
): { rawAverage: number | null; validCount: number } {
  const useWeighted = options?.method === 'weighted' && options?.subjectWeights;
  let weightedSum = 0;
  let totalWeight = 0;
  let validCount = 0;

  for (const item of items) {
    if (item.isNotApplicable) continue;
    if (item.score !== null && item.score !== undefined && !Number.isNaN(item.score)) {
      const numericScore = Number(item.score);
      const rawWeight =
        useWeighted && item.subjectId !== undefined
          ? Number(options.subjectWeights?.[String(item.subjectId)])
          : 1;
      const weight = Number.isFinite(rawWeight) && rawWeight > 0 ? rawWeight : 1;
      weightedSum += numericScore * weight;
      totalWeight += weight;
      validCount++;
    }
  }
  if (validCount === 0 || totalWeight <= 0) {
    return { rawAverage: null, validCount: 0 };
  }
  return { rawAverage: weightedSum / totalWeight, validCount };
}

export function formatDecimalID(value: number | null | undefined, maxDecimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '-';
  const rounded = Math.round(value * Math.pow(10, maxDecimals)) / Math.pow(10, maxDecimals);
  // Format with comma, trim trailing zeros beyond 1 decimal if integer-ish or keep clean
  const str = Number.isInteger(rounded)
    ? `${rounded},0`
    : rounded.toFixed(maxDecimals).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
  return str;
}

export interface RankCandidate {
  studentId: number;
  rawAverage: number | null;
  isComplete: boolean;
}

export const VALID_RANKING_DISPLAY_MODES: readonly RankingDisplayMode[] = [
  'top3',
  'top5',
  'top10',
  'all',
  'disabled',
] as const;

export function normalizeRankingDisplayMode(raw: unknown): RankingDisplayMode | null {
  if (
    raw === 'top3' ||
    raw === 'top5' ||
    raw === 'top10' ||
    raw === 'all' ||
    raw === 'disabled'
  ) {
    return raw;
  }
  return null;
}

/**
 * Mengembalikan kebijakan peringkat aktif dari pengaturan.
 * Default v1.3.3: 'top5' (tampilkan 5 besar).
 */
export function getEffectiveRankingMode(
  settings?: Partial<AppSettings> | null
): RankingDisplayMode {
  const explicit = normalizeRankingDisplayMode(settings?.rankingDisplayMode);
  if (explicit) return explicit;
  if (settings?.showRankingOnReport === false) return 'disabled';
  return 'top5';
}

/**
 * Mengembalikan batas angka peringkat:
 * - 0     => ranking dinonaktifkan
 * - 3/5/10 => hanya peringkat 1..N yang ditampilkan (di luar batas = null)
 * - null  => semua peringkat ditampilkan
 */
export function getRankingTopLimit(settings?: Partial<AppSettings> | null): number | null {
  const mode = getEffectiveRankingMode(settings);
  if (mode === 'disabled') return 0;
  if (mode === 'top3') return 3;
  if (mode === 'top5') return 5;
  if (mode === 'top10') return 10;
  return null;
}

export function getRankingModeLabel(settings?: Partial<AppSettings> | null): string {
  const mode = getEffectiveRankingMode(settings);
  if (mode === 'top3') return 'Tampilkan 3 besar';
  if (mode === 'top5') return 'Tampilkan 5 besar';
  if (mode === 'top10') return 'Tampilkan 10 besar';
  if (mode === 'all') return 'Tampilkan semua ranking';
  return 'Ranking dinonaktifkan';
}

/**
 * Menentukan angka peringkat resmi yang boleh ditampilkan pada rapor/output.
 * - Mengembalikan null jika ranking dinonaktifkan, rank kosong/<=0, atau di luar batas aktif.
 * - Untuk arsip rapor lama (sebelum v1.3.3) yang sudah dikunci dan belum memiliki field
 *   rankingDisplayMode, tetap menghormati pengaturan asli pada snapshot arsip tersebut.
 */
export function getDisplayOfficialRank(
  officialRank: number | null | undefined,
  settings?: Partial<AppSettings> | null,
  options?: { isLockedArchive?: boolean }
): number | null {
  if (typeof officialRank !== 'number' || !Number.isFinite(officialRank) || officialRank < 1) {
    return null;
  }
  const hasExplicitMode = normalizeRankingDisplayMode(settings?.rankingDisplayMode) !== null;
  if (options?.isLockedArchive && !hasExplicitMode) {
    return settings?.showRankingOnReport === false ? null : officialRank;
  }
  const limit = getRankingTopLimit(settings);
  if (limit === 0) return null;
  if (limit !== null && officialRank > limit) return null;
  return officialRank;
}

/**
 * Ranking kompetisi (1, 2, 2, 4) menggunakan rata-rata SEBELUM pembulatan.
 * - Santri dengan nilai wajib belum lengkap tidak mendapat ranking (autoRank = null).
 * - Bila maxRank ditentukan (mis. 5 untuk 5 besar), santri dengan peringkat kompetisi
 *   <= maxRank tetap mendapat peringkatnya (termasuk jika seri di batas peringkat 5),
 *   sedangkan santri di luar batas mendapat autoRank = null (bukan 0).
 * - Bila maxRank === 0, seluruh santri mendapat autoRank = null.
 */
export function computeCompetitionRankings(
  candidates: RankCandidate[],
  maxRank?: number | null
): Map<number, { autoRank: number | null; totalParticipants: number }> {
  const eligible = candidates
    .filter((c) => c.isComplete && c.rawAverage !== null)
    .sort((a, b) => (b.rawAverage ?? -1) - (a.rawAverage ?? -1));

  const totalParticipants = eligible.length;
  const result = new Map<number, { autoRank: number | null; totalParticipants: number }>();

  for (const c of candidates) {
    result.set(c.studentId, { autoRank: null, totalParticipants });
  }

  if (maxRank === 0) {
    return result;
  }

  let currentRank = 1;
  for (let i = 0; i < eligible.length; i++) {
    if (i > 0) {
      const prevAvg = eligible[i - 1].rawAverage!;
      const currAvg = eligible[i].rawAverage!;
      // Use tiny epsilon only for floating-point representation stability
      if (Math.abs(prevAvg - currAvg) > 1e-9) {
        currentRank = i + 1;
      }
    }
    const withinLimit =
      maxRank === undefined || maxRank === null || currentRank <= maxRank;
    result.set(eligible[i].studentId, {
      autoRank: withinLimit ? currentRank : null,
      totalParticipants,
    });
  }

  return result;
}

export function generateRankProgressText(
  currentRank: number | null,
  prevRank: number | null,
  currentTotal: number,
  prevTotal: number | null
): { delta: number | null; text: string } {
  if (!currentRank || !prevRank) {
    return {
      delta: null,
      text: '',
    };
  }

  const delta = prevRank - currentRank; // positif = naik peringkat (mis. 8 -> 3 = +5)
  const diffClassNote =
    prevTotal && prevTotal !== currentTotal
      ? ` (Catatan: jumlah peserta berbeda, sebelumnya ${prevTotal} santri, kini ${currentTotal} santri).`
      : '';

  if (delta > 0) {
    return {
      delta,
      text: `Alhamdulillah, Ananda mengalami peningkatan ${delta} peringkat dibandingkan semester sebelumnya.${diffClassNote}`,
    };
  }
  if (delta === 0) {
    return {
      delta: 0,
      text: `Alhamdulillah, Ananda mampu mempertahankan peringkatnya dibandingkan semester sebelumnya.${diffClassNote}`,
    };
  }
  return {
    delta,
    text: `Peringkat Ananda mengalami perubahan dari peringkat ${prevRank} menjadi peringkat ${currentRank}. Tetap semangat untuk meningkatkan hasil belajar.${diffClassNote}`,
  };
}

export interface F4FitCheckResult {
  fitsOnOnePage: boolean;
  estimatedHeightMm: number;
  maxHeightMm: number;
  warnings: string[];
}

/**
 * Memeriksa estimasi tinggi cetak F4 (210 x 330 mm) sebelum finalisasi
 * agar teks tidak terpotong atau meluber ke halaman kedua.
 */
export function checkReportF4Fit(report: FullReportCardDTO): F4FitCheckResult {
  const maxHeightMm = 308; // 330mm - 22mm margin atas & bawah
  let estimated = 22 + 21 + 8 + 7; // Header + identitas + table header + rata-rata row
  const warnings: string[] = [];

  for (const subj of report.subjects) {
    const fullText = [subj.competencyText, subj.advice ? `Nasihat: ${subj.advice}` : '']
      .filter(Boolean)
      .join(' ');
    const charCount = fullText.length;
    const lines = Math.max(1, Math.ceil(charCount / 62));
    const rowHeight = Math.max(6.8, lines * 3.8 + 2.4);
    estimated += rowHeight;
    if (charCount > 190) {
      warnings.push(
        `Capaian/nasihat mapel "${subj.subjectName}" cukup panjang (${charCount} karakter). Disarankan ringkas di bawah 180 karakter agar tetap proporsional.`
      );
    }
  }

  const displayRank = getDisplayOfficialRank(report.ranking?.officialRank, report.settings, {
    isLockedArchive: report.isLocked,
  });
  if (displayRank !== null && report.settings.showRankProgressOnReport && report.ranking?.progressText) {
    estimated += 11;
  }

  const noteLen = (report.homeroomNote || '').length;
  const noteLines = Math.max(2, Math.ceil(noteLen / 95));
  estimated += Math.max(18, noteLines * 4.2 + 9);
  if (noteLen > 380) {
    warnings.push(
      `Catatan wali kelas terlalu panjang (${noteLen} karakter). Disarankan maksimal 350 karakter agar rapor muat 1 halaman F4.`
    );
  }

  if (report.semester.number === 2) {
    estimated += 16;
  }

  estimated += 12; // Keterangan nilai
  estimated += 48; // Blok tanda tangan (Orang Tua, Guru Kelas, Pimpinan Pondok)

  if (estimated > maxHeightMm) {
    warnings.unshift(
      `Perkiraan tinggi rapor (${Math.round(estimated)} mm) melebihi kapasitas 1 halaman F4 (${maxHeightMm} mm). Ringkas capaian kompetensi atau catatan wali kelas sebelum finalisasi.`
    );
  }

  return {
    fitsOnOnePage: estimated <= maxHeightMm,
    estimatedHeightMm: Math.round(estimated),
    maxHeightMm,
    warnings,
  };
}
