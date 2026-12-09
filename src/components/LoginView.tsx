import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import { APP_VERSION } from '../shared/academic.ts';
import type { PublicTeacherPickerItem, UserSession } from '../shared/types.ts';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  GraduationCap,
  HelpCircle,
  KeyRound,
  Lock,
  Search,
  ShieldCheck,
  Smartphone,
  User,
  UserCheck,
} from 'lucide-react';

interface BootstrapInfo {
  connected: boolean;
  hasAdmin: boolean;
  hasDemoData?: boolean;
  requiresBootstrapToken?: boolean;
  error?: string;
  settings?: {
    appName: string;
    institutionName: string;
    motto: string;
    address: string;
    primaryColor: string;
    accentColor: string;
    logoUrl: string;
  };
}

interface LoginViewProps {
  bootstrap: BootstrapInfo | null;
  onAuthenticated: (token: string, session: UserSession) => void;
  onOpenInstallGuide: () => void;
}

const LAST_TEACHER_STORAGE_KEY = 'pqps_last_teacher_picker_v1';

interface SavedLastTeacher {
  id: number;
  fullName: string;
  title: string;
  teacherCode: string;
}

function readSavedTeacher(): SavedLastTeacher | null {
  try {
    const raw = localStorage.getItem(LAST_TEACHER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.id === 'number' && typeof parsed.fullName === 'string') {
      return parsed as SavedLastTeacher;
    }
    return null;
  } catch {
    return null;
  }
}

function saveLastTeacher(teacher: PublicTeacherPickerItem | null) {
  try {
    if (!teacher) {
      localStorage.removeItem(LAST_TEACHER_STORAGE_KEY);
      return;
    }
    // SECURITY: NEVER store PIN/password in localStorage — only non-sensitive teacher picker name/code.
    const payload: SavedLastTeacher = {
      id: teacher.id,
      fullName: teacher.fullName,
      title: teacher.title,
      teacherCode: teacher.teacherCode || '',
    };
    localStorage.setItem(LAST_TEACHER_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export const LoginView: React.FC<LoginViewProps> = ({
  bootstrap,
  onAuthenticated,
  onOpenInstallGuide,
}) => {
  const [mode, setMode] = useState<'choose' | 'teacher' | 'admin'>('choose');

  // Admin login state
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [adminRemember, setAdminRemember] = useState(true);

  // Teacher PIN login & activation state
  const [teachers, setTeachers] = useState<PublicTeacherPickerItem[]>([]);
  const [teachersLoading, setTeachersLoading] = useState(false);
  const [teacherSearch, setTeacherSearch] = useState('');
  const [selectedTeacher, setSelectedTeacher] = useState<PublicTeacherPickerItem | null>(null);
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [activationCode, setActivationCode] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [teacherRemember, setTeacherRemember] = useState(true);
  const [forgotPinOpen, setForgotPinOpen] = useState(false);
  const [forceActivateTab, setForceActivateTab] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // First-run Admin bootstrap state (only when !hasAdmin)
  const [adminName, setAdminName] = useState('');
  const [adminUsername, setAdminUsername] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [bootstrapToken, setBootstrapToken] = useState('');

  const brand = bootstrap?.settings;
  const appName = brand?.appName || 'E-RAPOR PQPS';
  const institutionName = brand?.institutionName || "Pondok Qur'an Para Sahabat";
  const motto = brand?.motto || 'Mencintai Allah dan Rasul Sekokoh Para Sahabat';
  const logoUrl = brand?.logoUrl || '/logo-pqps.jpeg';

  // Fetch minimal public active teacher list when Guru login is opened
  useEffect(() => {
    if (mode !== 'teacher') return;
    let active = true;
    setTeachersLoading(true);
    setError('');
    apiRequest<{ teachers: PublicTeacherPickerItem[] }>('/public/teachers')
      .then((res) => {
        if (!active) return;
        const list = res.teachers || [];
        setTeachers(list);
        const saved = readSavedTeacher();
        if (saved && !selectedTeacher) {
          const matched = list.find((t) => t.id === saved.id);
          if (matched) setSelectedTeacher(matched);
        }
      })
      .catch(() => {
        if (active) setError('Gagal memuat daftar guru. Periksa koneksi internet Anda.');
      })
      .finally(() => {
        if (active) setTeachersLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mode]);

  const filteredTeachers = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    if (!q) return teachers;
    return teachers.filter(
      (t) =>
        t.fullName.toLowerCase().includes(q) ||
        (t.teacherCode || '').toLowerCase().includes(q)
    );
  }, [teachers, teacherSearch]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; session: UserSession }>('/auth/login', {
        method: 'POST',
        body: { identity, password, rememberDevice: adminRemember },
      });
      onAuthenticated(res.token, res.session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal masuk. Periksa koneksi Anda.');
    } finally {
      setLoading(false);
    }
  };

  const handleTeacherPinLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeacher) return;
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; session: UserSession }>('/auth/teacher/login', {
        method: 'POST',
        body: {
          teacherId: selectedTeacher.id,
          pin,
          rememberDevice: teacherRemember,
        },
      });
      saveLastTeacher(selectedTeacher);
      onAuthenticated(res.token, res.session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'PIN tidak sesuai atau terjadi kesalahan.');
    } finally {
      setLoading(false);
    }
  };

  const handleTeacherActivate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeacher) return;
    setError('');
    if (pin.trim().length < 6) {
      setError('PIN minimal 6 karakter atau angka agar akun Anda aman.');
      return;
    }
    if (pin !== confirmPin) {
      setError('Konfirmasi PIN tidak sama. Periksa kembali PIN Anda.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; session: UserSession }>(
        '/auth/teacher/activate',
        {
          method: 'POST',
          body: {
            teacherId: selectedTeacher.id,
            activationCode: activationCode.trim(),
            pin,
            rememberDevice: teacherRemember,
          },
        }
      );
      saveLastTeacher({ ...selectedTeacher, hasPin: true });
      onAuthenticated(res.token, res.session);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Aktivasi gagal. Pastikan Kode Aktivasi dari Admin masih berlaku.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrapAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; session: UserSession }>(
        '/auth/bootstrap-admin',
        {
          method: 'POST',
          body: {
            fullName: adminName,
            username: adminUsername,
            email: adminEmail,
            password: adminPassword,
            bootstrapToken,
          },
        }
      );
      onAuthenticated(res.token, res.session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal membuat akun Admin.');
    } finally {
      setLoading(false);
    }
  };

  if (bootstrap && !bootstrap.connected) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8F7] p-6">
        <div className="max-w-lg w-full bg-white border border-[#E2E8E5] rounded-2xl p-8">
          <div className="flex items-center gap-3 text-red-700 mb-4">
            <AlertCircle className="w-6 h-6 shrink-0" />
            <h1 className="text-xl font-bold font-display">Status Konfigurasi Database</h1>
          </div>
          <p className="text-sm text-[#55665F] leading-relaxed mb-4">
            {bootstrap.error ||
              'Aplikasi belum terhubung ke database PostgreSQL. Pastikan layanan database aktif dan variabel lingkungan sudah dikonfigurasi.'}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="mt-4 w-full h-11 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] transition-colors"
          >
            Coba Hubungkan Ulang
          </button>
        </div>
      </div>
    );
  }

  const isTeacherActivating = Boolean(
    selectedTeacher && (!selectedTeacher.hasPin || forceActivateTab)
  );

  return (
    <div className="min-h-screen bg-[#F6F8F7] flex flex-col lg:flex-row">
      {/* Left Institutional Panel */}
      <div className="lg:w-[45%] bg-[#0B4F35] text-white px-6 py-8 lg:px-14 lg:py-16 flex flex-col justify-between relative overflow-hidden">
        <div className="absolute inset-0 opacity-[0.06] pointer-events-none">
          <svg className="w-full h-full" xmlns="http://www.w3.org/2000/svg">
            <defs>
              <pattern id="islamic-grid" width="60" height="60" patternUnits="userSpaceOnUse">
                <path
                  d="M30 0 L60 30 L30 60 L0 30 Z M30 10 L50 30 L30 50 L10 30 Z"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="1"
                />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#islamic-grid)" />
          </svg>
        </div>

        <div className="relative z-10">
          <div className="inline-flex items-center gap-4 bg-white rounded-2xl px-4 py-3 shadow-sm">
            <img
              src={logoUrl}
              alt={institutionName}
              referrerPolicy="no-referrer"
              className="h-12 w-auto object-contain"
            />
          </div>

          <div className="mt-7 lg:mt-12 max-w-md">
            <p className="text-xs font-semibold tracking-wider text-[#E8D296] uppercase">
              Sistem Informasi Rapor Santri · v{APP_VERSION}
            </p>
            <h1 className="mt-2 text-3xl lg:text-4xl font-bold font-display leading-tight text-white">
              {appName}
            </h1>
            <p className="mt-2.5 text-base text-white/95 font-medium">{institutionName}</p>
            <p className="mt-1.5 text-sm text-white/80 italic leading-relaxed">“{motto}”</p>
          </div>
        </div>

        <div className="relative z-10 mt-8 pt-6 border-t border-white/15 space-y-2.5 text-xs lg:text-sm text-white/85">
          <p className="font-semibold text-white">Mudah, Cepat & Siap Cetak F4</p>
          <ul className="space-y-1.5 text-white/80">
            <li>• Ustadz & Ustadzah cukup pilih nama sendiri dan gunakan PIN pribadi</li>
            <li>• Nilai, capaian kompetensi, ranking & kenaikan kelas tersimpan aman</li>
            <li>• Unduh rapor siap cetak ukuran F4 dalam format PDF, Word (.docx), dan Excel (.xlsx)</li>
          </ul>
          <div className="pt-2">
            <button
              type="button"
              onClick={onOpenInstallGuide}
              className="inline-flex items-center gap-2 text-xs font-semibold text-[#E8D296] hover:text-white transition-colors"
            >
              <Smartphone className="w-4 h-4" />
              Instal Aplikasi di HP Android / iPhone / Laptop
            </button>
          </div>
        </div>
      </div>

      {/* Right Authentication Panel */}
      <div className="flex-1 flex items-center justify-center px-5 py-8 lg:px-14">
        <div className="w-full max-w-md">
          {/* 0. First-run Admin Setup (only if database has 0 admins) */}
          {bootstrap && !bootstrap.hasAdmin ? (
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-6 sm:p-8 shadow-sm">
              <div className="flex items-center gap-2.5 text-[#0B4F35] mb-2">
                <ShieldCheck className="w-5 h-5" />
                <h2 className="text-xl font-bold font-display">Aktivasi Admin Pondok Pertama</h2>
              </div>
              <p className="text-sm text-[#55665F] mb-5">
                Buat akun Admin utama Pondok Qur’an Para Sahabat untuk mulai mengelola data santri,
                guru, nilai, dan rapor.
              </p>

              {error && (
                <div className="mb-4 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleBootstrapAdmin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                    Nama Lengkap Pimpinan / Admin
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Nama Administrator"
                    value={adminName}
                    onChange={(e) => setAdminName(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                    Nama Pengguna (Username)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Username admin"
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                    Email Resmi Pondok
                  </label>
                  <input
                    type="email"
                    placeholder="Masukkan email resmi pondok"
                    value={adminEmail}
                    onChange={(e) => setAdminEmail(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                    Kata Sandi Admin (minimal 8 karakter)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                  />
                </div>
                {bootstrap?.requiresBootstrapToken && (
                  <div>
                    <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                      Kode Keamanan Setup Awal (ADMIN_BOOTSTRAP_TOKEN)
                    </label>
                    <input
                      type="password"
                      required
                      value={bootstrapToken}
                      onChange={(e) => setBootstrapToken(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] transition-colors disabled:opacity-60"
                >
                  {loading ? 'Membuat Akun...' : 'Buat Akun Admin & Masuk'}
                </button>
              </form>
            </div>
          ) : mode === 'choose' ? (
            /* 1. Clean 2-Button Role Entry */
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-6 sm:p-8 shadow-sm">
              <div className="mb-6 text-center sm:text-left">
                <h2 className="text-2xl font-bold font-display text-[#111815]">
                  Selamat Datang
                </h2>
                <p className="mt-1 text-sm text-[#55665F]">
                  Pilih cara masuk sesuai tugas Anda di {institutionName}.
                </p>
              </div>

              <div className="space-y-3.5">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('teacher');
                  }}
                  className="w-full p-4 rounded-2xl bg-[#0B4F35] text-white hover:bg-[#073825] transition-colors text-left flex items-center gap-4 shadow-sm"
                >
                  <div className="w-12 h-12 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                    <GraduationCap className="w-6 h-6 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-base font-bold font-display">Masuk sebagai Guru</p>
                    <p className="text-xs text-white/80 mt-0.5">
                      Pilih nama Anda dan masukkan PIN pribadi (tanpa perlu email)
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setMode('admin');
                  }}
                  className="w-full p-4 rounded-2xl bg-white border-2 border-[#CBD5D0] hover:border-[#0B4F35] hover:bg-[#F6FAF8] text-[#111815] transition-colors text-left flex items-center gap-4"
                >
                  <div className="w-12 h-12 rounded-xl bg-[#EBF4F0] flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-6 h-6 text-[#0B4F35]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-base font-bold font-display">Masuk sebagai Admin</p>
                    <p className="text-xs text-[#55665F] mt-0.5">
                      Kelola data santri, guru, kode aktivasi, kelas, dan cetak rapor
                    </p>
                  </div>
                </button>
              </div>

              <p className="mt-6 text-[11px] text-center text-[#55665F]">
                Lupa PIN guru atau butuh Kode Aktivasi? Silakan hubungi Admin Pondok.
              </p>
            </div>
          ) : mode === 'teacher' ? (
            /* 2. Teacher Picker + PIN Login / First-Time Activation */
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-6 sm:p-8 shadow-sm">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setForgotPinOpen(false);
                  setMode('choose');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#55665F] hover:text-[#0B4F35] mb-4"
              >
                <ArrowLeft className="w-4 h-4" />
                Kembali
              </button>

              <div className="mb-5">
                <h2 className="text-xl font-bold font-display text-[#111815]">
                  Masuk sebagai Guru
                </h2>
                <p className="mt-1 text-xs text-[#55665F]">
                  {!selectedTeacher
                    ? 'Pilih nama Anda dari daftar guru aktif di bawah ini.'
                    : isTeacherActivating
                    ? 'Masukkan Kode Aktivasi dari Admin dan buat PIN pribadi Anda.'
                    : 'Masukkan PIN pribadi Anda untuk langsung mengisi nilai.'}
                </p>
              </div>

              {error && (
                <div className="mb-4 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {!selectedTeacher ? (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Cari nama guru atau kode guru..."
                      value={teacherSearch}
                      onChange={(e) => setTeacherSearch(e.target.value)}
                      className="w-full h-11 pl-10 pr-4 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                    />
                  </div>

                  {teachersLoading ? (
                    <div className="py-10 text-center text-xs text-[#55665F]">
                      Memuat daftar guru aktif...
                    </div>
                  ) : teachers.length === 0 ? (
                    <div className="p-5 rounded-xl bg-[#FAFBF9] border border-[#E2E8E5] text-center space-y-1.5">
                      <p className="text-sm font-semibold text-[#111815]">
                        Daftar guru belum tersedia
                      </p>
                      <p className="text-xs text-[#55665F]">
                        Admin Pondok perlu mengimpor Data Guru terlebih dahulu sebelum guru dapat
                        masuk.
                      </p>
                    </div>
                  ) : filteredTeachers.length === 0 ? (
                    <p className="py-6 text-center text-xs text-[#55665F]">
                      Nama guru &ldquo;{teacherSearch}&rdquo; tidak ditemukan.
                    </p>
                  ) : (
                    <div className="max-h-72 overflow-y-auto divide-y divide-[#EEF2F0] border border-[#E2E8E5] rounded-xl">
                      {filteredTeachers.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => {
                            setSelectedTeacher(t);
                            setPin('');
                            setConfirmPin('');
                            setActivationCode('');
                            setForceActivateTab(false);
                            setForgotPinOpen(false);
                            setError('');
                          }}
                          className="w-full px-4 py-3 text-left hover:bg-[#EBF4F0]/60 transition-colors flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[#111815] truncate">
                              {t.fullName}
                              {t.title ? `, ${t.title}` : ''}
                            </p>
                            {t.teacherCode && (
                              <p className="text-[11px] font-mono-num text-[#55665F]">
                                Kode: {t.teacherCode}
                              </p>
                            )}
                          </div>
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded-md shrink-0 ${
                              t.hasPin
                                ? 'bg-[#EBF4F0] text-[#0B4F35]'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {t.hasPin ? 'Masukkan PIN' : 'Aktivasi Baru'}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Selected Teacher Banner */}
                  <div className="p-3.5 rounded-xl bg-[#EBF4F0] border border-[#0B4F35]/20 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-[#0B4F35] text-white flex items-center justify-center shrink-0">
                        <UserCheck className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#111815] truncate">
                          {selectedTeacher.fullName}
                          {selectedTeacher.title ? `, ${selectedTeacher.title}` : ''}
                        </p>
                        {selectedTeacher.teacherCode && (
                          <p className="text-[11px] font-mono-num text-[#0B4F35]">
                            Kode: {selectedTeacher.teacherCode}
                          </p>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTeacher(null);
                        saveLastTeacher(null);
                        setPin('');
                        setConfirmPin('');
                        setActivationCode('');
                        setError('');
                        setForceActivateTab(false);
                        setForgotPinOpen(false);
                      }}
                      className="text-xs font-semibold text-[#0B4F35] underline shrink-0"
                    >
                      Ganti Pengguna
                    </button>
                  </div>

                  {isTeacherActivating ? (
                    <form onSubmit={handleTeacherActivate} className="space-y-3.5">
                      <div>
                        <label className="block text-xs font-semibold text-[#111815] mb-1">
                          Kode Aktivasi dari Admin
                        </label>
                        <div className="relative">
                          <KeyRound className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            required
                            autoComplete="one-time-code"
                            placeholder="Contoh: PQPS-AB12"
                            value={activationCode}
                            onChange={(e) => setActivationCode(e.target.value.toUpperCase())}
                            className="w-full h-11 pl-10 pr-4 rounded-xl border border-[#CBD5D0] text-sm font-mono-num uppercase tracking-wider focus:outline-none focus:border-[#0B4F35]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#111815] mb-1">
                          Buat PIN Pribadi (minimal 6 angka/huruf)
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type={showPin ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete="new-password"
                            placeholder="Minimal 6 digit/karakter"
                            value={pin}
                            onChange={(e) => setPin(e.target.value)}
                            className="w-full h-11 pl-10 pr-11 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPin(!showPin)}
                            aria-label="Tampilkan PIN"
                            className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-[#55665F]"
                          >
                            {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-[#111815] mb-1">
                          Ulangi PIN Pribadi
                        </label>
                        <input
                          type={showPin ? 'text' : 'password'}
                          required
                          minLength={6}
                          autoComplete="new-password"
                          placeholder="Ketik ulang PIN Anda"
                          value={confirmPin}
                          onChange={(e) => setConfirmPin(e.target.value)}
                          className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                        />
                      </div>

                      <label className="flex items-center gap-2.5 text-xs text-[#111815] cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={teacherRemember}
                          onChange={(e) => setTeacherRemember(e.target.checked)}
                          className="w-4 h-4 rounded accent-[#0B4F35]"
                        />
                        <span>Ingat saya di perangkat ini (tetap masuk hingga 30 hari)</span>
                      </label>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-12 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        {loading ? 'Mengaktifkan Akun...' : 'Aktifkan Akun & Masuk'}
                      </button>

                      {selectedTeacher.hasPin && (
                        <button
                          type="button"
                          onClick={() => setForceActivateTab(false)}
                          className="w-full text-center text-xs font-semibold text-[#55665F] hover:text-[#0B4F35]"
                        >
                          Sudah punya PIN? Kembali ke Masuk dengan PIN
                        </button>
                      )}
                    </form>
                  ) : (
                    <form onSubmit={handleTeacherPinLogin} className="space-y-4">
                      {/* Hidden username field so mobile/browser password managers recognize the teacher */}
                      <input
                        type="text"
                        name="username"
                        autoComplete="username"
                        readOnly
                        value={selectedTeacher.teacherCode || selectedTeacher.fullName}
                        className="sr-only"
                        tabIndex={-1}
                      />

                      <div>
                        <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                          Masukkan PIN Anda
                        </label>
                        <div className="relative">
                          <Lock className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type={showPin ? 'text' : 'password'}
                            name="password"
                            required
                            autoFocus
                            autoComplete="current-password"
                            placeholder="Masukkan PIN pribadi Anda"
                            value={pin}
                            onChange={(e) => setPin(e.target.value)}
                            className="w-full h-12 pl-10 pr-11 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPin(!showPin)}
                            aria-label="Tampilkan PIN"
                            className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-[#55665F]"
                          >
                            {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <label className="flex items-center gap-2.5 text-xs text-[#111815] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={teacherRemember}
                          onChange={(e) => setTeacherRemember(e.target.checked)}
                          className="w-4 h-4 rounded accent-[#0B4F35]"
                        />
                        <span>Ingat saya di perangkat ini (tidak perlu login ulang setiap hari)</span>
                      </label>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full h-12 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] transition-colors disabled:opacity-60"
                      >
                        {loading ? 'Memeriksa PIN...' : 'Masuk'}
                      </button>

                      <div className="flex items-center justify-between pt-1 text-xs">
                        <button
                          type="button"
                          onClick={() => setForgotPinOpen(!forgotPinOpen)}
                          className="inline-flex items-center gap-1 font-semibold text-[#55665F] hover:text-[#0B4F35]"
                        >
                          <HelpCircle className="w-3.5 h-3.5" />
                          Lupa PIN?
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setError('');
                            setForceActivateTab(true);
                          }}
                          className="font-semibold text-[#0B4F35] hover:underline"
                        >
                          Punya Kode Aktivasi Baru?
                        </button>
                      </div>

                      {forgotPinOpen && (
                        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
                          <p className="font-semibold">Bantuan Lupa PIN</p>
                          <p>
                            Silakan hubungi Admin Pondok agar PIN Anda di-reset. Admin akan
                            memberikan Kode Aktivasi baru atau PIN Sementara untuk Anda.
                          </p>
                        </div>
                      )}
                    </form>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* 3. Admin Login Form */
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-6 sm:p-8 shadow-sm">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setMode('choose');
                }}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#55665F] hover:text-[#0B4F35] mb-4"
              >
                <ArrowLeft className="w-4 h-4" />
                Kembali
              </button>

              <div className="mb-5">
                <h2 className="text-xl font-bold font-display text-[#111815]">
                  Masuk sebagai Admin
                </h2>
                <p className="mt-1 text-xs text-[#55665F]">
                  Masukkan email atau username dan kata sandi Administrator Pondok.
                </p>
              </div>

              {error && (
                <div className="mb-4 p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <form onSubmit={handleAdminLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                    Email atau Username Admin
                  </label>
                  <div className="relative">
                    <User className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      autoComplete="username"
                      placeholder="Masukkan email atau username admin"
                      value={identity}
                      onChange={(e) => setIdentity(e.target.value)}
                      className="w-full h-12 pl-10 pr-4 rounded-xl border border-[#CBD5D0] text-sm bg-white focus:outline-none focus:border-[#0B4F35]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      placeholder="Masukkan kata sandi"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full h-12 pl-10 pr-11 rounded-xl border border-[#CBD5D0] text-sm bg-white focus:outline-none focus:border-[#0B4F35]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label="Tampilkan kata sandi"
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 flex items-center justify-center text-[#55665F] hover:text-[#111815]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <label className="flex items-center gap-2.5 text-xs text-[#111815] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={adminRemember}
                    onChange={(e) => setAdminRemember(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#0B4F35]"
                  />
                  <span>Ingat saya di perangkat ini</span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] transition-colors disabled:opacity-60"
                >
                  {loading ? 'Memeriksa Akun...' : 'Masuk sebagai Admin'}
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
