import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  apiRequest,
  ApiError,
  clearAllOfflineDrafts,
  setActiveRoleHeader,
  setAuthToken,
} from './lib/api.ts';
import { useOnlineStatus, usePWAInstall, useRealtimeSync } from './lib/usePWAInstall.ts';
import type {
  AcademicYearDTO,
  AppSettings,
  ClassDTO,
  CompetencyTemplateDTO,
  DashboardDataDTO,
  GradeCategoryDTO,
  RoleType,
  SemesterDTO,
  SubjectDTO,
  UserSession,
} from './shared/types.ts';
import { LoginView } from './components/LoginView.tsx';

const DashboardView = lazy(() =>
  import('./components/DashboardView.tsx').then((m) => ({ default: m.DashboardView }))
);
const GradeInputView = lazy(() =>
  import('./components/GradeInputView.tsx').then((m) => ({ default: m.GradeInputView }))
);
const PWAInstallModal = lazy(() =>
  import('./components/PWAInstallModal.tsx').then((m) => ({ default: m.PWAInstallModal }))
);
const StudentsView = lazy(() =>
  import('./components/StudentsView.tsx').then((m) => ({ default: m.StudentsView }))
);
const TeachersView = lazy(() =>
  import('./components/TeachersView.tsx').then((m) => ({ default: m.TeachersView }))
);
const ClassesSubjectsView = lazy(() =>
  import('./components/ClassesSubjectsView.tsx').then((m) => ({ default: m.ClassesSubjectsView }))
);
const ReportsCenterView = lazy(() =>
  import('./components/ReportsCenterView.tsx').then((m) => ({ default: m.ReportsCenterView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView.tsx').then((m) => ({ default: m.SettingsView }))
);

import {
  BookOpen,
  ClipboardEdit,
  Download,
  FileText,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  Settings,
  Users,
  WifiOff,
  X,
} from 'lucide-react';

type MenuId =
  | 'dashboard'
  | 'students'
  | 'teachers'
  | 'classes'
  | 'grades'
  | 'reports'
  | 'settings';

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

interface ContextPayload {
  session: UserSession;
  academicYears: AcademicYearDTO[];
  semesters: SemesterDTO[];
  classes: ClassDTO[];
  subjects: SubjectDTO[];
  gradeCategories: GradeCategoryDTO[];
  competencyTemplates: CompetencyTemplateDTO[];
  settings: AppSettings;
}

function isAdminRole(role: RoleType): boolean {
  return role === 'super_admin' || role === 'admin';
}

function pickInitialRole(roles: RoleType[]): RoleType {
  if (roles.includes('super_admin')) return 'super_admin';
  if (roles.includes('admin')) return 'admin';
  if (roles.includes('homeroom')) return 'homeroom';
  return roles[0] || 'teacher';
}

const BOOTSTRAP_BRAND_CACHE_KEY = 'pqps_bootstrap_brand_v1';

function readCachedBootstrap(): BootstrapInfo | null {
  try {
    const raw = localStorage.getItem(BOOTSTRAP_BRAND_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BootstrapInfo;
    if (parsed && typeof parsed === 'object' && parsed.settings) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export default function App() {
  const [bootstrap, setBootstrap] = useState<BootstrapInfo | null>(() => readCachedBootstrap());
  const [session, setSession] = useState<UserSession | null>(null);
  const [activeRole, setActiveRole] = useState<RoleType>('teacher');
  const [activeMenu, setActiveMenu] = useState<MenuId>('dashboard');

  const [context, setContext] = useState<ContextPayload | null>(null);
  const [selectedSemesterId, setSelectedSemesterId] = useState<number>(0);
  const [dashboardData, setDashboardData] = useState<DashboardDataDTO | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);

  // Refs to prevent redundant background fetches when user is on another tab
  const activeMenuRef = useRef<MenuId>(activeMenu);
  activeMenuRef.current = activeMenu;
  const dashboardStaleRef = useRef<boolean>(false);

  // Navigation deep-link params
  const [gradeTargetStudentId, setGradeTargetStudentId] = useState<number | null>(null);
  const [gradeFilterMissing, setGradeFilterMissing] = useState(false);
  const [reportInitialTab, setReportInitialTab] = useState<string>('recap');

  // Modals & drawers
  const [pwaModalOpen, setPwaModalOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [pwForm, setPwForm] = useState({ oldPassword: '', newPassword: '', confirm: '' });
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Forced change temporary PIN state
  const [forcedPinForm, setForcedPinForm] = useState({ newPin: '', confirmPin: '' });
  const [forcedPinError, setForcedPinError] = useState('');
  const [forcedPinSaving, setForcedPinSaving] = useState(false);

  const [restoringSession, setRestoringSession] = useState(true);
  const [realtimeTick, setRealtimeTick] = useState(0);
  const isOnline = useOnlineStatus();
  const { canPrompt, isInstalled, updateAvailable, promptInstall, applyAppUpdate } = usePWAInstall();

  const handleSmartInstall = useCallback(async () => {
    if (canPrompt) {
      const ok = await promptInstall();
      if (ok) return;
    }
    setPwaModalOpen(true);
  }, [canPrompt, promptInstall]);

  // Initial revocable server session recovery (/api/auth/me) — only fetch /public/bootstrap if unauthenticated
  useEffect(() => {
    let active = true;

    const loadPublicBootstrap = () => {
      fetch('/api/public/bootstrap')
        .then((r) => r.json())
        .then((data: BootstrapInfo) => {
          if (!active) return;
          setBootstrap(data);
          if (data?.connected && data?.settings) {
            try {
              localStorage.setItem(
                BOOTSTRAP_BRAND_CACHE_KEY,
                JSON.stringify({
                  connected: true,
                  hasAdmin: data.hasAdmin,
                  settings: data.settings,
                })
              );
            } catch {
              // ignore storage errors
            }
          }
        })
        .catch(() => {
          if (active) {
            setBootstrap((prev) =>
              prev
                ? { ...prev, connected: false, error: 'Tidak dapat terhubung ke server E-RAPOR PQPS.' }
                : {
                    connected: false,
                    hasAdmin: true,
                    error: 'Tidak dapat terhubung ke server E-RAPOR PQPS.',
                  }
            );
          }
        });
    };

    apiRequest<{ session: UserSession; activeRole?: RoleType }>('/auth/me')
      .then((res) => {
        if (!active) return;
        if (res?.session) {
          const initialRole = pickInitialRole(res.session.roles);
          setActiveRoleHeader(initialRole);
          setActiveRole(initialRole);
          setSession(res.session);
        } else {
          loadPublicBootstrap();
        }
      })
      .catch(() => {
        // Not logged in or revoked session — load login screen branding cleanly
        if (active) loadPublicBootstrap();
      })
      .finally(() => {
        if (active) setRestoringSession(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Apply dynamic theme colors
  useEffect(() => {
    const primary = context?.settings.primaryColor || bootstrap?.settings?.primaryColor || '#0B4F35';
    const accent = context?.settings.accentColor || bootstrap?.settings?.accentColor || '#B88B22';
    document.documentElement.style.setProperty('--pqps-primary', primary);
    document.documentElement.style.setProperty('--pqps-gold', accent);
  }, [context?.settings, bootstrap?.settings]);

  const loadContext = useCallback(async () => {
    try {
      const ctx = await apiRequest<ContextPayload>('/context');
      setContext(ctx);
      setSession(ctx.session);
      setSelectedSemesterId((prev) => {
        if (prev && ctx.semesters.some((s) => s.id === prev)) return prev;
        const active = ctx.semesters.find((s) => s.isActive) || ctx.semesters[0];
        return active ? active.id : 0;
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setSession(null);
        setAuthToken(null);
      }
    }
  }, []);

  const loadDashboard = useCallback(async (semId: number) => {
    setDashboardLoading(true);
    try {
      const qs = semId ? `?semesterId=${semId}` : '';
      const data = await apiRequest<DashboardDataDTO>(`/dashboard${qs}`);
      setDashboardData(data);
    } catch {
      // ignore transient errors
    } finally {
      setDashboardLoading(false);
    }
  }, []);

  // Low Data Mode (default ON): disables automatic polling & background realtime calls completely
  const lowDataMode = context?.settings?.lowDataMode !== false;

  // Role-scoped Realtime sync — completely idle when Low Data Mode is ON
  useRealtimeSync(
    Boolean(session && context),
    activeRole,
    (evt) => {
      const isPoll = evt.type === 'sync:poll';
      if (!isPoll) {
        setRealtimeTick((t) => t + 1);
      }
      if (evt.type === 'settings:updated' || evt.type === 'data:changed') {
        loadContext();
      }
      if (activeMenuRef.current === 'dashboard') {
        dashboardStaleRef.current = false;
        loadDashboard(selectedSemesterId);
      } else {
        dashboardStaleRef.current = true;
      }
    },
    lowDataMode
  );

  // Load master context once per login/role
  useEffect(() => {
    if (!session) return;
    loadContext();
  }, [session?.profileId, activeRole, loadContext]);

  // Wait until context has resolved selectedSemesterId before loading dashboard (prevents double fetch on login!)
  const contextReady = Boolean(context);
  useEffect(() => {
    if (!session || !contextReady) return;
    if (activeMenuRef.current === 'dashboard') {
      dashboardStaleRef.current = false;
      loadDashboard(selectedSemesterId);
    } else {
      dashboardStaleRef.current = true;
    }
  }, [session?.profileId, activeRole, contextReady, selectedSemesterId, loadDashboard]);

  // Refresh dashboard lazily only when navigating back to it after changes
  useEffect(() => {
    if (!session) return;
    if (activeMenu === 'dashboard' && dashboardStaleRef.current) {
      dashboardStaleRef.current = false;
      loadDashboard(selectedSemesterId);
    }
  }, [activeMenu, session, selectedSemesterId, loadDashboard]);

  const handleAuthenticated = (token: string, userSession: UserSession) => {
    const initialRole: RoleType = pickInitialRole(userSession.roles);
    setAuthToken(token);
    setActiveRoleHeader(initialRole);
    setActiveRole(initialRole);
    setSession(userSession);
    setActiveMenu('dashboard');
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setActiveRoleHeader(null);
    clearAllOfflineDrafts();
    setSession(null);
    setContext(null);
    setDashboardData(null);
  };

  const handleChangePasswordOrPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    const isTeacherUser = !isAdminRole(activeRole);
    if (isTeacherUser) {
      if (!/^\d{6}$/.test(pwForm.newPassword.trim())) {
        setPwMsg({
          type: 'err',
          text: 'PIN baru wajib terdiri dari tepat 6 angka (0-9).',
        });
        return;
      }
    } else if (pwForm.newPassword.length < 6) {
      setPwMsg({
        type: 'err',
        text: 'Kata sandi baru minimal 6 karakter.',
      });
      return;
    }
    if (pwForm.newPassword !== pwForm.confirm) {
      setPwMsg({
        type: 'err',
        text: isTeacherUser ? 'Konfirmasi PIN baru tidak cocok.' : 'Konfirmasi kata sandi baru tidak cocok.',
      });
      return;
    }
    try {
      if (isTeacherUser) {
        await apiRequest('/auth/teacher/change-pin', {
          method: 'POST',
          body: {
            oldPin: pwForm.oldPassword.trim(),
            newPin: pwForm.newPassword.trim(),
            confirmPin: pwForm.confirm.trim(),
          },
        });
        setPwMsg({ type: 'ok', text: 'PIN pribadi 6 angka Anda berhasil diperbarui.' });
      } else {
        await apiRequest('/auth/change-password', {
          method: 'POST',
          body: { oldPassword: pwForm.oldPassword, newPassword: pwForm.newPassword },
        });
        setPwMsg({ type: 'ok', text: 'Kata sandi Admin berhasil diperbarui.' });
      }
      setPwForm({ oldPassword: '', newPassword: '', confirm: '' });
      setTimeout(() => setPwModalOpen(false), 1200);
    } catch (err) {
      setPwMsg({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memperbarui PIN/kata sandi.',
      });
    }
  };

  const handleForcedChangePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setForcedPinError('');
    if (!/^\d{6}$/.test(forcedPinForm.newPin.trim())) {
      setForcedPinError('PIN baru wajib terdiri dari tepat 6 angka (0-9).');
      return;
    }
    if (forcedPinForm.newPin !== forcedPinForm.confirmPin) {
      setForcedPinError('Konfirmasi PIN baru tidak cocok.');
      return;
    }
    setForcedPinSaving(true);
    try {
      await apiRequest('/auth/teacher/change-pin', {
        method: 'POST',
        body: { newPin: forcedPinForm.newPin.trim(), confirmPin: forcedPinForm.confirmPin.trim() },
      });
      setForcedPinForm({ newPin: '', confirmPin: '' });
      if (session) {
        setSession({ ...session, mustChangePin: false });
      }
      loadContext();
    } catch (err) {
      setForcedPinError(err instanceof ApiError ? err.message : 'Gagal menyimpan PIN baru.');
    } finally {
      setForcedPinSaving(false);
    }
  };

  const handleNavigate = (menu: string, params?: Record<string, unknown>) => {
    const target = menu as MenuId;
    if (target === 'grades') {
      setGradeTargetStudentId(params?.studentId ? Number(params.studentId) : null);
      setGradeFilterMissing(Boolean(params?.filterMissing));
    }
    if (target === 'reports' && params?.tab) {
      setReportInitialTab(String(params.tab));
    }
    setActiveMenu(target);
    setMobileMenuOpen(false);
  };

  const handleDataMutated = useCallback(() => {
    loadContext();
    if (activeMenuRef.current === 'dashboard') {
      dashboardStaleRef.current = false;
      loadDashboard(selectedSemesterId);
    } else {
      dashboardStaleRef.current = true;
    }
    setRealtimeTick((t) => t + 1);
  }, [loadContext, loadDashboard, selectedSemesterId]);

  // Lightweight handler for frequent grade saves: mark dashboard stale without triggering 3 redundant API calls while teacher is still typing!
  const handleGradeMutated = useCallback(() => {
    dashboardStaleRef.current = true;
  }, []);

  const selectedSemester = useMemo(
    () => context?.semesters.find((s) => s.id === selectedSemesterId) || null,
    [context?.semesters, selectedSemesterId]
  );

  const activeYear = useMemo(() => {
    if (!context) return null;
    if (selectedSemester) {
      return (
        context.academicYears.find((y) => y.id === selectedSemester.academicYearId) ||
        context.academicYears[0] ||
        null
      );
    }
    return context.academicYears.find((y) => y.isActive) || context.academicYears[0] || null;
  }, [context, selectedSemester]);

  const currentIsAdmin = isAdminRole(activeRole);
  const currentIsHomeroom = Boolean(session?.homeroomClassIds?.length);

  // Admin: 7 menus | Guru: 5 menus (Beranda, Data Santri, Kelas & Mapel, Input Nilai, Rapor Santri)
  const menuItems = useMemo(() => {
    if (currentIsAdmin) {
      return [
        { id: 'dashboard' as MenuId, label: 'Beranda', icon: LayoutDashboard },
        { id: 'students' as MenuId, label: 'Data Santri', icon: Users },
        { id: 'teachers' as MenuId, label: 'Data Guru', icon: GraduationCap },
        { id: 'classes' as MenuId, label: 'Kelas & Mapel', icon: BookOpen },
        { id: 'grades' as MenuId, label: 'Input Nilai', icon: ClipboardEdit },
        { id: 'reports' as MenuId, label: 'Rapor Santri', icon: FileText },
        { id: 'settings' as MenuId, label: 'Pengaturan', icon: Settings },
      ];
    }
    return [
      { id: 'dashboard' as MenuId, label: 'Beranda', icon: LayoutDashboard },
      { id: 'students' as MenuId, label: 'Data Santri', icon: Users },
      { id: 'classes' as MenuId, label: 'Kelas & Mapel', icon: BookOpen },
      { id: 'grades' as MenuId, label: 'Input Nilai', icon: ClipboardEdit },
      { id: 'reports' as MenuId, label: 'Rapor Santri', icon: FileText },
    ];
  }, [currentIsAdmin]);

  if (restoringSession && !session) {
    return (
      <div className="min-h-screen bg-[#F6F8F7] flex items-center justify-center p-6">
        <div className="text-center space-y-2">
          <div className="w-8 h-8 rounded-full border-2 border-[#0B4F35] border-t-transparent animate-spin mx-auto" />
          <p className="text-xs font-medium text-[#55665F]">Memulihkan sesi E-RAPOR PQPS...</p>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <>
        <LoginView
          bootstrap={bootstrap}
          isInstalled={isInstalled}
          onAuthenticated={handleAuthenticated}
          onInstallApp={handleSmartInstall}
        />
        {pwaModalOpen && (
          <Suspense fallback={null}>
            <PWAInstallModal open={pwaModalOpen} onClose={() => setPwaModalOpen(false)} />
          </Suspense>
        )}
      </>
    );
  }

  const appName = context?.settings.appName || bootstrap?.settings?.appName || 'E-RAPOR PQPS';
  const institutionName =
    context?.settings.institutionName ||
    bootstrap?.settings?.institutionName ||
    "Pondok Qur'an Para Sahabat";
  const logoUrl =
    context?.settings.logoUrl || bootstrap?.settings?.logoUrl || '/logo-pqps.jpeg';
  const currentMenuObj = menuItems.find((m) => m.id === activeMenu) || menuItems[0];
  const displayRoleLabel = currentIsAdmin
    ? 'Admin Pondok'
    : currentIsHomeroom
    ? 'Guru & Wali Kelas'
    : 'Guru';

  const mobileBottomItems = currentIsAdmin
    ? [
        { id: 'dashboard' as MenuId, label: 'Beranda', icon: LayoutDashboard },
        { id: 'students' as MenuId, label: 'Santri', icon: Users },
        { id: 'grades' as MenuId, label: 'Nilai', icon: ClipboardEdit },
        { id: 'reports' as MenuId, label: 'Rapor', icon: FileText },
      ]
    : [
        { id: 'dashboard' as MenuId, label: 'Beranda', icon: LayoutDashboard },
        { id: 'students' as MenuId, label: 'Santri', icon: Users },
        { id: 'grades' as MenuId, label: 'Nilai', icon: ClipboardEdit },
        { id: 'reports' as MenuId, label: 'Rapor', icon: FileText },
      ];

  return (
    <div className="min-h-screen bg-[#F6F8F7] text-[#111815] flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-white border-r border-[#E2E8E5] fixed inset-y-0 left-0 z-30 no-print">
        <div className="px-5 py-4 border-b border-[#E2E8E5] flex items-center gap-3">
          <img
            src={logoUrl}
            alt={institutionName}
            className="w-10 h-10 object-contain rounded-lg border border-[#E2E8E5] bg-white p-0.5 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-sm font-bold font-display text-[#0B4F35] truncate">{appName}</p>
            <p className="text-[11px] text-[#55665F] truncate">{institutionName}</p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const active = activeMenu === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavigate(item.id)}
                className={`w-full h-11 px-3.5 rounded-xl text-sm font-semibold flex items-center gap-3 transition-colors ${
                  active
                    ? 'bg-[#0B4F35] text-white'
                    : 'text-[#55665F] hover:bg-[#F2F6F4] hover:text-[#111815]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Footer actions */}
        <div className="p-3 border-t border-[#E2E8E5] space-y-1.5">
          {!isInstalled && (
            <button
              type="button"
              onClick={handleSmartInstall}
              className="w-full h-10 px-3 rounded-xl border border-[#0B4F35]/30 bg-[#EBF4F0] text-[#0B4F35] text-xs font-semibold flex items-center gap-2 hover:bg-[#DCECE5]"
            >
              <Download className="w-4 h-4 shrink-0" />
              Instal Aplikasi (HP/Laptop)
            </button>
          )}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPwMsg(null);
                setPwModalOpen(true);
              }}
              className="flex-1 h-9 px-2.5 rounded-lg border border-[#E2E8E5] text-xs font-medium text-[#55665F] hover:bg-[#F6F8F7] flex items-center justify-center gap-1.5"
            >
              <KeyRound className="w-3.5 h-3.5" />
              {currentIsAdmin ? 'Sandi' : 'Ganti PIN'}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="flex-1 h-9 px-2.5 rounded-lg border border-red-200 text-xs font-medium text-red-700 hover:bg-red-50 flex items-center justify-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              Keluar
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Header — solid bg on mobile to avoid GPU backdrop-blur scroll jank on low-end phones */}
        <header className="sticky top-0 z-20 bg-white lg:bg-white/95 lg:backdrop-blur border-b border-[#E2E8E5] px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={logoUrl}
              alt={appName}
              className="w-8 h-8 object-contain rounded-lg border border-[#E2E8E5] lg:hidden shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold font-display text-[#111815] truncate">
                {currentMenuObj?.label || 'Beranda'}
              </h1>
              <p className="text-[11px] text-[#55665F] truncate hidden sm:block">
                {session.fullName} · {displayRoleLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {context && context.semesters.length > 0 && (
              <select
                value={selectedSemesterId}
                onChange={(e) => setSelectedSemesterId(Number(e.target.value))}
                aria-label="Pilih Tahun Ajaran dan Semester"
                className="h-9 sm:h-10 px-2.5 sm:px-3 rounded-xl border border-[#CBD5D0] bg-[#FAFBF9] text-xs font-semibold text-[#111815] max-w-[165px] sm:max-w-none"
              >
                {context.semesters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.academicYearName} · Sem {s.number}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={handleDataMutated}
              title="Muat ulang data terbaru"
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-[#CBD5D0] bg-white text-[#55665F] hover:text-[#0B4F35] flex items-center justify-center"
            >
              <RefreshCw className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Menu Lainnya"
              className="lg:hidden w-9 h-9 rounded-xl border border-[#CBD5D0] bg-white text-[#111815] flex items-center justify-center"
            >
              <Menu className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Service Worker Auto-Update Banner (Installed PWA gets fresh version without reinstall) */}
        {updateAvailable && (
          <div className="bg-[#EBF4F0] border-b border-[#0B4F35]/20 px-4 py-2 text-xs font-medium text-[#0B4F35] flex items-center justify-between gap-2 no-print">
            <span>Versi terbaru E-RAPOR PQPS siap digunakan tanpa instal ulang.</span>
            <button
              type="button"
              onClick={applyAppUpdate}
              className="px-3 py-1 rounded-lg bg-[#0B4F35] text-white font-bold text-[11px] hover:bg-[#073825] shrink-0"
            >
              Muat Ulang Sekarang
            </button>
          </div>
        )}

        {/* Offline Banner */}
        {!isOnline && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs font-medium text-amber-900 flex items-center gap-2 no-print">
            <WifiOff className="w-4 h-4 shrink-0" />
            Koneksi internet terputus (Offline). Data tidak disimpan ke server sebelum internet
            tersambung kembali; perubahan nilai sementara ditampung sebagai draf lokal.
          </div>
        )}

        {/* Active View Area */}
        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          <Suspense
            fallback={
              <div className="py-16 flex items-center justify-center">
                <div className="flex items-center gap-2.5 text-xs font-medium text-[#55665F]">
                  <div className="w-4 h-4 rounded-full border-2 border-[#0B4F35] border-t-transparent animate-spin" />
                  Memuat halaman...
                </div>
              </div>
            }
          >
            {activeMenu === 'dashboard' && (
              <DashboardView
                data={dashboardData}
                loading={dashboardLoading}
                activeRole={activeRole}
                isHomeroom={currentIsHomeroom}
                userName={session.fullName}
                isInstalled={isInstalled}
                onInstallApp={handleSmartInstall}
                onNavigate={handleNavigate}
              />
            )}

            {activeMenu === 'grades' && context && (
              <GradeInputView
                session={session}
                activeRole={activeRole}
                selectedSemester={selectedSemester}
                classes={context.classes}
                subjects={context.subjects}
                gradeCategories={context.gradeCategories}
                competencyTemplates={context.competencyTemplates}
                isOnline={isOnline}
                initialStudentId={gradeTargetStudentId}
                initialFilterMissing={gradeFilterMissing}
                realtimeTick={realtimeTick}
                onDataMutated={handleGradeMutated}
              />
            )}
            {activeMenu === 'students' && context && (
              <StudentsView
                classes={context.classes}
                isAdmin={currentIsAdmin}
                session={session}
                onDataMutated={handleDataMutated}
              />
            )}

            {activeMenu === 'teachers' && currentIsAdmin && context && (
              <TeachersView
                classes={context.classes}
                subjects={context.subjects}
                activeYear={activeYear}
                isAdmin={true}
                onDataMutated={handleDataMutated}
              />
            )}

            {activeMenu === 'classes' && context && (
              <ClassesSubjectsView
                academicYears={context.academicYears}
                semesters={context.semesters}
                classes={context.classes}
                subjects={context.subjects}
                isAdmin={currentIsAdmin}
                session={session}
                onDataMutated={handleDataMutated}
              />
            )}

            {activeMenu === 'reports' && context && (
              <ReportsCenterView
                session={session}
                activeRole={activeRole}
                academicYears={context.academicYears}
                semesters={context.semesters}
                classes={context.classes}
                selectedSemester={selectedSemester}
                settings={context.settings}
                initialTab={reportInitialTab}
                realtimeTick={realtimeTick}
                onNavigateGrade={(sid) => handleNavigate('grades', { studentId: sid })}
                onDataMutated={handleDataMutated}
              />
            )}

            {activeMenu === 'settings' && currentIsAdmin && context && (
              <SettingsView
                settings={context.settings}
                gradeCategories={context.gradeCategories}
                competencyTemplates={context.competencyTemplates}
                subjects={context.subjects}
                isSuperAdmin={true}
                currentProfileId={session.profileId}
                session={session}
                onSessionUpdated={(newToken, updatedSession) => {
                  if (newToken) setAuthToken(newToken);
                  if (updatedSession) setSession(updatedSession);
                }}
                onDataMutated={handleDataMutated}
                onOpenInstallGuide={() => setPwaModalOpen(true)}
              />
            )}
          </Suspense>
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        className={`lg:hidden fixed bottom-0 inset-x-0 z-20 h-14 bg-white border-t border-[#E2E8E5] grid ${
          mobileBottomItems.length === 3 ? 'grid-cols-3' : 'grid-cols-4'
        } no-print`}
      >
        {mobileBottomItems.map((item) => {
          const Icon = item.icon;
          const active = activeMenu === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
                active ? 'text-[#0B4F35]' : 'text-[#55665F]'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Mobile Full Menu Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 lg:hidden flex justify-end no-print">
          <div className="w-80 max-w-[85vw] bg-white h-full flex flex-col">
            <div className="px-5 py-4 border-b border-[#E2E8E5] flex items-center justify-between">
              <div className="min-w-0">
                <p className="text-sm font-bold text-[#111815] truncate">{session.fullName}</p>
                <p className="text-xs text-[#55665F]">{displayRoleLabel}</p>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 p-3 space-y-1 overflow-y-auto">
              {menuItems.map((item) => {
                const Icon = item.icon;
                const active = activeMenu === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavigate(item.id)}
                    className={`w-full h-11 px-3.5 rounded-xl text-sm font-semibold flex items-center gap-3 ${
                      active ? 'bg-[#0B4F35] text-white' : 'text-[#111815] hover:bg-[#F6F8F7]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="p-4 border-t border-[#E2E8E5] space-y-2">
              {!isInstalled && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleSmartInstall();
                  }}
                  className="w-full h-11 rounded-xl bg-[#EBF4F0] text-[#0B4F35] text-xs font-semibold flex items-center justify-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Instal Aplikasi di HP / Laptop
                </button>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setPwMsg(null);
                    setPwModalOpen(true);
                  }}
                  className="flex-1 h-10 rounded-xl border border-[#CBD5D0] text-xs font-semibold"
                >
                  {currentIsAdmin ? 'Ganti Sandi' : 'Ganti PIN'}
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex-1 h-10 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold"
                >
                  Keluar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mandatory Change Temporary PIN Modal */}
      {session.mustChangePin && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-sm shadow-xl">
            <div className="px-6 py-4 border-b border-[#E2E8E5] flex items-center gap-2.5 text-[#0B4F35]">
              <Lock className="w-5 h-5" />
              <h3 className="text-base font-bold font-display">Buat PIN Pribadi Anda</h3>
            </div>
            <form onSubmit={handleForcedChangePin} className="p-6 space-y-3.5">
              <p className="text-xs text-[#55665F] leading-relaxed">
                Anda masuk menggunakan PIN sementara dari Admin. Demi keamanan, silakan buat PIN
                pribadi baru Anda sebelum mulai mengisi nilai.
              </p>
              {forcedPinError && (
                <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs font-medium">
                  {forcedPinError}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  PIN Baru (minimal 6 karakter/angka)
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={forcedPinForm.newPin}
                  onChange={(e) => setForcedPinForm({ ...forcedPinForm, newPin: e.target.value })}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Ulangi PIN Baru
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={forcedPinForm.confirmPin}
                  onChange={(e) =>
                    setForcedPinForm({ ...forcedPinForm, confirmPin: e.target.value })
                  }
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={forcedPinSaving}
                className="w-full h-11 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] disabled:opacity-60"
              >
                {forcedPinSaving ? 'Menyimpan PIN...' : 'Simpan PIN Baru & Lanjutkan'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Voluntary Change Password / PIN Modal */}
      {pwModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-sm">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                {currentIsAdmin ? 'Ganti Kata Sandi Admin' : 'Ganti PIN Pribadi'}
              </h3>
              <button
                type="button"
                onClick={() => setPwModalOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleChangePasswordOrPin} className="p-6 space-y-3.5">
              {pwMsg && (
                <div
                  className={`p-3 rounded-xl text-xs font-medium ${
                    pwMsg.type === 'ok'
                      ? 'bg-[#EBF4F0] text-[#0B4F35]'
                      : 'bg-red-50 text-red-700'
                  }`}
                >
                  {pwMsg.text}
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  {currentIsAdmin ? 'Kata Sandi Lama' : 'PIN Lama'}
                </label>
                <input
                  type="password"
                  required
                  value={pwForm.oldPassword}
                  onChange={(e) => setPwForm({ ...pwForm, oldPassword: e.target.value })}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  {currentIsAdmin ? 'Kata Sandi Baru' : 'PIN Baru (minimal 6 karakter)'}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={pwForm.newPassword}
                  onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  {currentIsAdmin ? 'Ulangi Kata Sandi Baru' : 'Ulangi PIN Baru'}
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={pwForm.confirm}
                  onChange={(e) => setPwForm({ ...pwForm, confirm: e.target.value })}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setPwModalOpen(false)}
                  className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold"
                >
                  Simpan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {pwaModalOpen && (
        <Suspense fallback={null}>
          <PWAInstallModal open={pwaModalOpen} onClose={() => setPwaModalOpen(false)} />
        </Suspense>
      )}
    </div>
  );
}
