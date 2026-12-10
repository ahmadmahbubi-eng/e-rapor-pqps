import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import { usePWAInstall } from '../lib/usePWAInstall.ts';
import type { PublicTeacherPickerItem, UserSession } from '../shared/types.ts';
import { APP_VERSION } from '../shared/academic.ts';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Download,
  Eye,
  EyeOff,
  GraduationCap,
  HelpCircle,
  KeyRound,
  Lock,
  Search,
  ShieldCheck,
  UserCheck,
  UserRound,
} from 'lucide-react';

const LAST_TEACHER_STORAGE_KEY = 'pqps_last_teacher_picker_v1';

interface LoginViewProps {
  bootstrap: {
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
  } | null;
  onAuthenticated: (token: string, session: UserSession) => void;
  onOpenInstallGuide: () => void;
}

type PortalMode = 'teacher' | 'admin';

export const LoginView: React.FC<LoginViewProps> = ({
  bootstrap,
  onAuthenticated,
  onOpenInstallGuide,
}) => {
  const [mode, setMode] = useState<PortalMode>('teacher');
  const [teachers, setTeachers] = useState<PublicTeacherPickerItem[]>([]);
  const [activationOpen, setActivationOpen] = useState<boolean>(true);
  const [teachersLoading, setTeachersLoading] = useState(true);
  const [teacherSearch, setTeacherSearch] = useState('');
  const [selectedTeacherId, setSelectedTeacherId] = useState<number | null>(null);

  // Teacher PIN login / direct 6-digit setup fields (NEVER stored in localStorage)
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [rememberDevice, setRememberDevice] = useState(true);
  const [showPin, setShowPin] = useState(false);
  const [showForgotHelp, setShowForgotHelp] = useState(false);

  // Admin login fields
  const [identity, setIdentity] = useState('');
  const [password, setPassword] = useState('');
  const [showAdminPw, setShowAdminPw] = useState(false);

  // First-time official Admin setup (only when DB has 0 admins)
  const [setupName, setSetupName] = useState('Administrator PQPS');
  const [setupUsername, setSetupUsername] = useState('admin');
  const [setupEmail, setSetupEmail] = useState('sekolahquranparasahabat@gmail.com');
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirm, setSetupConfirm] = useState('');
  const [setupToken, setSetupToken] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const { canPrompt, isInstalled, promptInstall } = usePWAInstall();

  const needsSetup = bootstrap !== null && bootstrap.connected && !bootstrap.hasAdmin;

  const loadPublicTeachers = async () => {
    setTeachersLoading(true);
    try {
      const res = await apiRequest<
        { teachers?: PublicTeacherPickerItem[]; activationOpen?: boolean } | PublicTeacherPickerItem[]
      >('/public/teachers');
      const list = Array.isArray(res) ? res : Array.isArray(res?.teachers) ? res.teachers : [];
      const isOpen = Array.isArray(res) ? true : res?.activationOpen !== false;
      setTeachers(list);
      setActivationOpen(isOpen);

      // Restore last picked teacher name on this device (non-sensitive ID/name only — NEVER stores PIN)
      try {
        const savedRaw = localStorage.getItem(LAST_TEACHER_STORAGE_KEY);
        if (savedRaw) {
          const saved = JSON.parse(savedRaw) as { id?: number };
          if (saved?.id && list.some((t) => t.id === saved.id)) {
            setSelectedTeacherId(saved.id);
          }
        }
      } catch {
        // ignore storage errors
      }
    } catch {
      setTeachers([]);
    } finally {
      setTeachersLoading(false);
    }
  };

  useEffect(() => {
    if (!needsSetup) {
      loadPublicTeachers();
    }
  }, [needsSetup]);

  const selectedTeacher = useMemo(
    () => teachers.find((t) => t.id === selectedTeacherId) || null,
    [teachers, selectedTeacherId]
  );

  const filteredTeachers = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    if (!q) return teachers;
    return teachers.filter(
      (t) =>
        t.fullName.toLowerCase().includes(q) ||
        (t.teacherCode && t.teacherCode.toLowerCase().includes(q))
    );
  }, [teachers, teacherSearch]);

  const handleSelectTeacher = (t: PublicTeacherPickerItem) => {
    setSelectedTeacherId(t.id);
    setPin('');
    setConfirmPin('');
    setError('');
    setShowForgotHelp(false);
    try {
      localStorage.setItem(
        LAST_TEACHER_STORAGE_KEY,
        JSON.stringify({ id: t.id, fullName: t.fullName })
      );
    } catch {
      // ignore
    }
  };

  const handleSwitchTeacherAccount = () => {
    setSelectedTeacherId(null);
    setPin('');
    setConfirmPin('');
    setError('');
    setShowForgotHelp(false);
    try {
      localStorage.removeItem(LAST_TEACHER_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const handleInstallClick = async () => {
    if (canPrompt) {
      const ok = await promptInstall();
      if (ok) return;
    }
    onOpenInstallGuide();
  };

  const handleSanitizeNumericPin = (raw: string) => raw.replace(/\D/g, '').slice(0, 6);

  const handleTeacherLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeacher) return;
    setError('');
    if (!pin.trim()) {
      setError('Masukkan PIN pribadi Anda.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; session: UserSession }>('/auth/teacher/login', {
        method: 'POST',
        body: { teacherId: selectedTeacher.id, pin: pin.trim(), rememberDevice },
      });
      onAuthenticated(res.token, res.session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal masuk sebagai guru.');
    } finally {
      setLoading(false);
    }
  };

  const handleTeacherDirectPinSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeacher) return;
    setError('');
    if (!/^\d{6}$/.test(pin)) {
      setError('PIN wajib terdiri dari tepat 6 angka (0–9).');
      return;
    }
    if (pin !== confirmPin) {
      setError('Konfirmasi PIN tidak sama. Periksa kembali.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; session: UserSession }>(
        '/auth/teacher/setup-pin',
        {
          method: 'POST',
          body: {
            teacherId: selectedTeacher.id,
            pin,
            confirmPin,
            rememberDevice,
          },
        }
      );
      onAuthenticated(res.token, res.session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyimpan PIN guru.');
      if (err instanceof ApiError && err.status === 409) {
        loadPublicTeachers();
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; session: UserSession }>('/auth/login', {
        method: 'POST',
        body: { identity: identity.trim(), password, rememberDevice },
      });
      onAuthenticated(res.token, res.session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal masuk sebagai Admin.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (setupPassword.length < 8) {
      setError('Kata sandi Admin minimal 8 karakter.');
      return;
    }
    if (setupPassword !== setupConfirm) {
      setError('Konfirmasi kata sandi tidak sama.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; session: UserSession }>('/auth/setup-admin', {
        method: 'POST',
        body: {
          fullName: setupName.trim(),
          username: setupUsername.trim(),
          email: setupEmail.trim(),
          password: setupPassword,
          bootstrapToken: setupToken.trim() || undefined,
        },
      });
      onAuthenticated(res.token, res.session);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal membuat akun Admin awal.');
    } finally {
      setLoading(false);
    }
  };

  const appName = bootstrap?.settings?.appName || 'E-RAPOR PQPS';
  const institutionName = bootstrap?.settings?.institutionName || "Pondok Qur'an Para Sahabat";
  const motto = bootstrap?.settings?.motto || 'Mencintai Allah dan Rasul Sekokoh Para Sahabat';
  const logoUrl = bootstrap?.settings?.logoUrl || '/logo-pqps.jpeg';

  return (
    <div className="min-h-screen bg-[#F6F8F7] flex flex-col justify-between">
      <div className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md space-y-5">
          {/* Clean Brand Header */}
          <div className="text-center space-y-2.5">
            <img
              src={logoUrl}
              alt={institutionName}
              className="w-20 h-20 mx-auto object-contain rounded-2xl bg-white border border-[#E2E8E5] p-1.5 shadow-sm"
            />
            <div>
              <h1 className="text-2xl font-bold font-display text-[#0B4F35] tracking-tight">
                {appName}
              </h1>
              <p className="text-sm font-semibold text-[#111815]">{institutionName}</p>
              <p className="text-xs italic text-[#55665F] mt-0.5">“{motto}”</p>
            </div>
          </div>

          {/* Connection Error */}
          {bootstrap && !bootstrap.connected && (
            <div className="p-4 rounded-2xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Koneksi server belum tersedia</p>
                <p className="mt-0.5">{bootstrap.error || 'Periksa koneksi internet Anda.'}</p>
              </div>
            </div>
          )}

          {/* Main Card */}
          <div className="bg-white border border-[#E2E8E5] rounded-2xl shadow-sm overflow-hidden">
            {needsSetup ? (
              <form onSubmit={handleAdminSetup} className="p-6 space-y-4">
                <div className="flex items-center gap-2.5 text-[#0B4F35]">
                  <ShieldCheck className="w-5 h-5" />
                  <h2 className="text-base font-bold font-display">
                    Penyiapan Akun Admin Pertama
                  </h2>
                </div>
                <p className="text-xs text-[#55665F] leading-relaxed">
                  Database masih bersih dan belum memiliki akun Admin. Buat akun Administrator utama
                  Pondok Qur&apos;an Para Sahabat di bawah ini.
                </p>

                {error && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium">
                    {error}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Nama Lengkap Admin
                  </label>
                  <input
                    type="text"
                    required
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#111815] mb-1">
                      Username
                    </label>
                    <input
                      type="text"
                      required
                      value={setupUsername}
                      onChange={(e) => setSetupUsername(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#111815] mb-1">Email</label>
                    <input
                      type="email"
                      required
                      value={setupEmail}
                      onChange={(e) => setSetupEmail(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Kata Sandi Admin (min. 8 karakter)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Ulangi Kata Sandi
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    autoComplete="new-password"
                    value={setupConfirm}
                    onChange={(e) => setSetupConfirm(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                {bootstrap?.requiresBootstrapToken && (
                  <div>
                    <label className="block text-xs font-semibold text-[#111815] mb-1">
                      Token Penyiapan Server (ADMIN_BOOTSTRAP_TOKEN)
                    </label>
                    <input
                      type="password"
                      required
                      value={setupToken}
                      onChange={(e) => setSetupToken(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                    />
                  </div>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-12 rounded-xl bg-[#0B4F35] text-white text-sm font-bold hover:bg-[#073825] disabled:opacity-60"
                >
                  {loading ? 'Menyiapkan Akun...' : 'Buat Akun Admin & Masuk'}
                </button>
              </form>
            ) : (
              <>
                {/* Two clear role entry tabs: Guru vs Admin */}
                <div className="grid grid-cols-2 border-b border-[#E2E8E5] bg-[#FAFBF9]">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('teacher');
                      setError('');
                    }}
                    className={`h-13 px-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-colors ${
                      mode === 'teacher'
                        ? 'border-[#0B4F35] text-[#0B4F35] bg-white'
                        : 'border-transparent text-[#55665F] hover:text-[#111815]'
                    }`}
                  >
                    <GraduationCap className="w-4 h-4" />
                    Masuk sebagai Guru
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('admin');
                      setError('');
                    }}
                    className={`h-13 px-3 text-xs sm:text-sm font-bold flex items-center justify-center gap-2 border-b-2 transition-colors ${
                      mode === 'admin'
                        ? 'border-[#0B4F35] text-[#0B4F35] bg-white'
                        : 'border-transparent text-[#55665F] hover:text-[#111815]'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Masuk sebagai Admin
                  </button>
                </div>

                {/* TEACHER PORTAL */}
                {mode === 'teacher' && (
                  <div className="p-5 sm:p-6 space-y-4">
                    {error && (
                      <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{error}</span>
                      </div>
                    )}

                    {!selectedTeacher ? (
                      <div className="space-y-3">
                        <div>
                          <p className="text-sm font-bold text-[#111815]">
                            Pilih Nama Ustadz / Ustadzah
                          </p>
                          <p className="text-xs text-[#55665F] mt-0.5">
                            Tidak perlu email atau pendaftaran. Pilih nama Anda, lalu masukkan atau
                            buat PIN 6 angka.
                          </p>
                        </div>

                        <div className="relative">
                          <Search className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={teacherSearch}
                            onChange={(e) => setTeacherSearch(e.target.value)}
                            placeholder="Cari nama guru..."
                            className="w-full h-11 pl-10 pr-3.5 rounded-xl border border-[#CBD5D0] text-sm bg-[#FAFBF9] focus:bg-white focus:outline-none focus:border-[#0B4F35]"
                          />
                        </div>

                        {teachersLoading ? (
                          <div className="py-10 text-center text-xs text-[#55665F]">
                            Memuat daftar guru...
                          </div>
                        ) : teachers.length === 0 ? (
                          <div className="p-5 rounded-xl bg-[#FAFBF9] border border-[#E2E8E5] text-center space-y-1.5">
                            <UserRound className="w-7 h-7 text-[#55665F] mx-auto" />
                            <p className="text-xs font-bold text-[#111815]">
                              Daftar guru belum tersedia
                            </p>
                            <p className="text-[11px] text-[#55665F]">
                              Silakan hubungi Admin Pondok untuk mengimpor data guru terlebih dahulu.
                            </p>
                          </div>
                        ) : filteredTeachers.length === 0 ? (
                          <div className="py-8 text-center text-xs text-[#55665F]">
                            Nama &ldquo;{teacherSearch}&rdquo; tidak ditemukan dalam daftar guru
                            aktif.
                          </div>
                        ) : (
                          <div className="max-h-64 overflow-y-auto divide-y divide-[#EEF2F0] border border-[#E2E8E5] rounded-xl">
                            {filteredTeachers.map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => handleSelectTeacher(t)}
                                className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-left hover:bg-[#F4FAF7] transition-colors"
                              >
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-[#111815] truncate">
                                    {t.fullName}
                                    {t.title ? `, ${t.title}` : ''}
                                  </p>
                                  <p className="text-[11px] text-[#55665F]">
                                    {t.hasPin ? (
                                      <span className="text-[#0B4F35] font-semibold">
                                        Sudah punya PIN · Siap masuk
                                      </span>
                                    ) : t.canCreatePin ? (
                                      <span className="text-[#B88B22] font-semibold">
                                        Baru pertama kali · Langsung buat PIN 6 angka
                                      </span>
                                    ) : (
                                      <span className="text-[#55665F]">
                                        Belum ada PIN · Pembuatan PIN sedang ditutup Admin
                                      </span>
                                    )}
                                  </p>
                                </div>
                                <ChevronRight className="w-4 h-4 text-[#55665F] shrink-0" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      /* Selected Teacher Card + Direct PIN Setup or PIN Login */
                      <div className="space-y-4">
                        <div className="p-3.5 rounded-xl bg-[#EBF4F0] border border-[#0B4F35]/20 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-full bg-[#0B4F35] text-white flex items-center justify-center shrink-0">
                              <UserCheck className="w-4 h-4" />
                            </div>
                            <div className="min-w-0">
                              <p className="text-sm font-bold text-[#111815] truncate">
                                {selectedTeacher.fullName}
                                {selectedTeacher.title ? `, ${selectedTeacher.title}` : ''}
                              </p>
                              <p className="text-[11px] text-[#0B4F35] font-medium">
                                {selectedTeacher.hasPin
                                  ? 'Masukkan PIN pribadi 6 angka Anda'
                                  : selectedTeacher.canCreatePin
                                  ? 'Masuk pertama kali — buat PIN pribadi 6 angka'
                                  : 'Pembuatan PIN sementara ditutup oleh Admin'}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleSwitchTeacherAccount}
                            className="px-2.5 py-1.5 rounded-lg bg-white border border-[#CBD5D0] text-[11px] font-bold text-[#111815] hover:bg-[#FAFBF9] shrink-0"
                          >
                            Ganti Akun
                          </button>
                        </div>

                        {/* CASE A: Teacher ALREADY HAS PIN -> Login form */}
                        {selectedTeacher.hasPin ? (
                          <form onSubmit={handleTeacherLogin} className="space-y-3.5">
                            {/* Hidden username field so browser/OS password manager autofill pairs PIN with this teacher */}
                            <input
                              type="text"
                              name="username"
                              autoComplete="username"
                              value={`guru-pqps-${selectedTeacher.teacherCode || selectedTeacher.id}`}
                              readOnly
                              tabIndex={-1}
                              aria-hidden="true"
                              className="sr-only"
                            />
                            <div>
                              <label className="block text-xs font-bold text-[#111815] mb-1.5">
                                PIN Pribadi (6 Angka)
                              </label>
                              <div className="relative">
                                <Lock className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                                <input
                                  type={showPin ? 'text' : 'password'}
                                  name="password"
                                  inputMode="numeric"
                                  autoComplete="current-password"
                                  required
                                  maxLength={12}
                                  value={pin}
                                  onChange={(e) => setPin(e.target.value)}
                                  placeholder="Masukkan PIN Anda"
                                  className="w-full h-12 pl-10 pr-11 rounded-xl border border-[#CBD5D0] text-base font-mono tracking-widest focus:outline-none focus:border-[#0B4F35]"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowPin((v) => !v)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#55665F] p-1"
                                  aria-label="Tampilkan atau sembunyikan PIN"
                                >
                                  {showPin ? (
                                    <EyeOff className="w-4 h-4" />
                                  ) : (
                                    <Eye className="w-4 h-4" />
                                  )}
                                </button>
                              </div>
                            </div>

                            <label className="flex items-center gap-2.5 text-xs text-[#111815] cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={rememberDevice}
                                onChange={(e) => setRememberDevice(e.target.checked)}
                                className="w-4 h-4 rounded accent-[#0B4F35]"
                              />
                              <span>
                                <strong>Ingat perangkat saya</strong> (tetap masuk di HP/laptop ini)
                              </span>
                            </label>

                            <button
                              type="submit"
                              disabled={loading}
                              className="w-full h-12 rounded-xl bg-[#0B4F35] hover:bg-[#073825] text-white text-sm font-bold disabled:opacity-60"
                            >
                              {loading ? 'Memeriksa PIN...' : 'Masuk ke E-RAPOR'}
                            </button>

                            <div className="pt-1 flex items-center justify-between text-xs">
                              <button
                                type="button"
                                onClick={() => setShowForgotHelp((v) => !v)}
                                className="text-[#55665F] hover:text-[#0B4F35] font-medium inline-flex items-center gap-1"
                              >
                                <HelpCircle className="w-3.5 h-3.5" />
                                Lupa PIN?
                              </button>
                              <button
                                type="button"
                                onClick={handleSwitchTeacherAccount}
                                className="text-[#0B4F35] font-semibold hover:underline"
                              >
                                Pilih Nama Lain
                              </button>
                            </div>

                            {showForgotHelp && (
                              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs leading-relaxed">
                                Hubungi <strong>Admin Pondok</strong> dan minta untuk menekan tombol{' '}
                                <strong>Reset PIN</strong> pada nama Anda di menu Data Guru. Setelah
                                direset, Anda bisa langsung membuat PIN 6 angka baru di halaman ini.
                              </div>
                            )}
                          </form>
                        ) : selectedTeacher.canCreatePin ? (
                          /* CASE B: First-time direct 6-digit PIN creation (NO activation code needed!) */
                          <form onSubmit={handleTeacherDirectPinSetup} className="space-y-3.5">
                            <input
                              type="text"
                              name="username"
                              autoComplete="username"
                              value={`guru-pqps-${selectedTeacher.teacherCode || selectedTeacher.id}`}
                              readOnly
                              tabIndex={-1}
                              aria-hidden="true"
                              className="sr-only"
                            />

                            <div className="p-3 rounded-xl bg-[#FAFBF9] border border-[#E2E8E5] text-xs text-[#55665F] leading-relaxed">
                              Ini login pertama Anda. Buat <strong>PIN pribadi 6 angka</strong> yang
                              mudah diingat agar hanya Anda yang dapat membuka akun ini.
                            </div>

                            <div>
                              <label className="block text-xs font-bold text-[#111815] mb-1">
                                Buat PIN Baru (6 Angka)
                              </label>
                              <div className="relative">
                                <KeyRound className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
                                <input
                                  type={showPin ? 'text' : 'password'}
                                  name="new-password"
                                  inputMode="numeric"
                                  pattern="\d{6}"
                                  maxLength={6}
                                  required
                                  autoComplete="new-password"
                                  value={pin}
                                  onChange={(e) => setPin(handleSanitizeNumericPin(e.target.value))}
                                  placeholder="Contoh: 123456"
                                  className="w-full h-12 pl-10 pr-11 rounded-xl border border-[#CBD5D0] text-base font-mono tracking-widest focus:outline-none focus:border-[#0B4F35]"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowPin((v) => !v)}
                                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#55665F] p-1"
                                >
                                  {showPin ? (
                                    <EyeOff className="w-4 h-4" />
                                  ) : (
                                    <Eye className="w-4 h-4" />
                                  )}
                                </button>
                              </div>
                            </div>

                            <div>
                              <label className="block text-xs font-bold text-[#111815] mb-1">
                                Ulangi PIN (6 Angka)
                              </label>
                              <input
                                type={showPin ? 'text' : 'password'}
                                inputMode="numeric"
                                pattern="\d{6}"
                                maxLength={6}
                                required
                                autoComplete="new-password"
                                value={confirmPin}
                                onChange={(e) =>
                                  setConfirmPin(handleSanitizeNumericPin(e.target.value))
                                }
                                placeholder="Ketik ulang 6 angka PIN"
                                className="w-full h-12 px-3.5 rounded-xl border border-[#CBD5D0] text-base font-mono tracking-widest focus:outline-none focus:border-[#0B4F35]"
                              />
                              {confirmPin.length === 6 && pin === confirmPin && (
                                <p className="mt-1 text-[11px] font-semibold text-[#0B4F35] flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  PIN 6 angka cocok dan siap disimpan.
                                </p>
                              )}
                            </div>

                            <label className="flex items-center gap-2.5 text-xs text-[#111815] cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={rememberDevice}
                                onChange={(e) => setRememberDevice(e.target.checked)}
                                className="w-4 h-4 rounded accent-[#0B4F35]"
                              />
                              <span>
                                <strong>Ingat perangkat saya</strong> (tidak perlu ketik PIN tiap
                                buka)
                              </span>
                            </label>

                            <button
                              type="submit"
                              disabled={loading || pin.length !== 6 || confirmPin.length !== 6}
                              className="w-full h-12 rounded-xl bg-[#0B4F35] hover:bg-[#073825] text-white text-sm font-bold disabled:opacity-50"
                            >
                              {loading ? 'Menyimpan PIN...' : 'Simpan PIN & Langsung Masuk'}
                            </button>
                          </form>
                        ) : (
                          /* CASE C: Global activation window closed and teacher has no per-teacher override */
                          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-2 leading-relaxed">
                            <p className="font-bold">Masa pembuatan PIN sedang ditutup oleh Admin</p>
                            <p>
                              Akun Anda belum memiliki PIN dan saat ini Admin sedang menutup masa
                              pembuatan PIN baru. Hubungi Admin Pondok agar membukakan akses
                              pembuatan PIN untuk nama Anda.
                            </p>
                            <button
                              type="button"
                              onClick={handleSwitchTeacherAccount}
                              className="h-9 px-3.5 rounded-lg bg-white border border-amber-300 font-bold text-amber-950"
                            >
                              Kembali ke Daftar Guru
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {!activationOpen && !selectedTeacher && (
                      <p className="text-[11px] text-[#55665F] text-center">
                        Catatan: Masa pembuatan PIN baru sedang ditutup Admin. Guru yang sudah
                        memiliki PIN tetap dapat masuk seperti biasa.
                      </p>
                    )}
                  </div>
                )}

                {/* ADMIN PORTAL */}
                {mode === 'admin' && (
                  <form onSubmit={handleAdminLogin} className="p-5 sm:p-6 space-y-4">
                    <div>
                      <p className="text-sm font-bold text-[#111815]">Login Administrator Pondok</p>
                      <p className="text-xs text-[#55665F] mt-0.5">
                        Masuk menggunakan email atau username resmi Administrator PQPS.
                      </p>
                    </div>

                    {error && (
                      <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{error}</span>
                      </div>
                    )}

                    <div>
                      <label className="block text-xs font-bold text-[#111815] mb-1">
                        Email atau Username Admin
                      </label>
                      <input
                        type="text"
                        required
                        autoComplete="username"
                        value={identity}
                        onChange={(e) => setIdentity(e.target.value)}
                        placeholder="Email atau username admin"
                        className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-[#111815] mb-1">
                        Kata Sandi
                      </label>
                      <div className="relative">
                        <input
                          type={showAdminPw ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Masukkan kata sandi"
                          className="w-full h-11 pl-3.5 pr-11 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowAdminPw((v) => !v)}
                          className="absolute right-3 top-1/2 -translate-y-1/2 text-[#55665F] p-1"
                        >
                          {showAdminPw ? (
                            <EyeOff className="w-4 h-4" />
                          ) : (
                            <Eye className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <label className="flex items-center gap-2.5 text-xs text-[#111815] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={rememberDevice}
                        onChange={(e) => setRememberDevice(e.target.checked)}
                        className="w-4 h-4 rounded accent-[#0B4F35]"
                      />
                      <span>Ingat perangkat saya</span>
                    </label>

                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full h-12 rounded-xl bg-[#0B4F35] hover:bg-[#073825] text-white text-sm font-bold disabled:opacity-60"
                    >
                      {loading ? 'Memverifikasi...' : 'Masuk sebagai Admin'}
                    </button>
                  </form>
                )}
              </>
            )}
          </div>

          {/* Prominent PWA Install Button on Login Page (hidden automatically if already installed) */}
          {!isInstalled && (
            <button
              type="button"
              onClick={handleInstallClick}
              className="w-full h-12 px-4 rounded-2xl bg-white border-2 border-[#0B4F35]/30 hover:border-[#0B4F35] hover:bg-[#EBF4F0] text-[#0B4F35] text-sm font-bold flex items-center justify-center gap-2.5 shadow-sm transition-colors"
            >
              <Download className="w-4 h-4" />
              Instal Aplikasi di HP / Laptop
            </button>
          )}
        </div>
      </div>

      <footer className="py-4 text-center text-[11px] text-[#64746D]">
        {appName} v{APP_VERSION} · {institutionName}
      </footer>
    </div>
  );
};
