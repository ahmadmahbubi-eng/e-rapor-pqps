import React, { useEffect, useState } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import { APP_VERSION, getEffectiveRankingMode } from '../shared/academic.ts';
import type {
  AppSettings,
  AuditLogDTO,
  BackupHistoryEntryDTO,
  CompetencyTemplateDTO,
  GradeCategoryDTO,
  RankingDisplayMode,
  ReportConfigVersionDTO,
  SubjectDTO,
  SystemBackupSummaryDTO,
  UserSession,
} from '../shared/types.ts';
import { SettingsGovernancePanel } from './SettingsGovernancePanel.tsx';
import { SettingsHealthPanel } from './SettingsHealthPanel.tsx';
import { SettingsReportPreview } from './SettingsReportPreview.tsx';
import {
  Activity,
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Download,
  Eye,
  EyeOff,
  FileCheck2,
  History,
  KeyRound,
  Mail,
  Palette,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserCog,
} from 'lucide-react';

interface SettingsViewProps {
  settings: AppSettings;
  gradeCategories: GradeCategoryDTO[];
  competencyTemplates: CompetencyTemplateDTO[];
  subjects: SubjectDTO[];
  isSuperAdmin?: boolean;
  currentProfileId?: number;
  session?: UserSession;
  onSessionUpdated?: (token: string | null, session: UserSession | null) => void;
  onDataMutated: () => void;
  onOpenInstallGuide: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  gradeCategories,
  competencyTemplates,
  subjects,
  isSuperAdmin = false,
  currentProfileId = 0,
  session,
  onSessionUpdated,
  onDataMutated,
  onOpenInstallGuide,
}) => {
  const [tab, setTab] = useState<
    'identity' | 'predicates' | 'report' | 'account' | 'audit' | 'governance' | 'health' | 'system'
  >('identity');
  const [showAdvancedTabs, setShowAdvancedTabs] = useState(false);
  const [form, setForm] = useState<AppSettings>(settings);
  const [cats, setCats] = useState<GradeCategoryDTO[]>(gradeCategories);
  const [selectedTplSubjectId, setSelectedTplSubjectId] = useState<number | null>(null);
  const [tplDrafts, setTplDrafts] = useState<Record<number, string>>({});
  const [newNoteTpl, setNewNoteTpl] = useState('');
  const [newAdviceTpl, setNewAdviceTpl] = useState('');
  const [newCustomFieldLabel, setNewCustomFieldLabel] = useState('');
  const [logs, setLogs] = useState<AuditLogDTO[]>([]);
  const [logFilter, setLogFilter] = useState('all');
  const [reportVersions, setReportVersions] = useState<ReportConfigVersionDTO[]>([]);
  const [backupHistory, setBackupHistory] = useState<BackupHistoryEntryDTO[]>([]);
  const [backupSnapshots, setBackupSnapshots] = useState<SystemBackupSummaryDTO[]>([]);
  const [restoreSnapshotTarget, setRestoreSnapshotTarget] = useState<SystemBackupSummaryDTO | null>(null);
  const [snapshotRestorePassword, setSnapshotRestorePassword] = useState('');
  const [snapshotRestoreConfirm, setSnapshotRestoreConfirm] = useState('');
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [restorePreview, setRestorePreview] = useState<{
    fileName: string;
    payload: Record<string, unknown>;
    counts: Record<string, number>;
    checksumValid: boolean | null;
    exportedAt: string | null;
    schemaVersion?: string;
  } | null>(null);
  const [restoreConfirmText, setRestoreConfirmText] = useState('');
  const [restorePassword, setRestorePassword] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Pengaturan Akun Admin state
  const [accountStatus, setAccountStatus] = useState<{
    bootstrapCompleted: boolean;
    initialAdminPasswordStillInEnv: boolean;
  } | null>(null);
  const [accountName, setAccountName] = useState(session?.fullName || '');
  const [accountEmail, setAccountEmail] = useState(session?.email || '');
  const [accountCurrentPassword, setAccountCurrentPassword] = useState('');
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showAccountPass, setShowAccountPass] = useState(false);
  const [accountBusy, setAccountBusy] = useState(false);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  const settingsSig = JSON.stringify(settings);
  const catsSig = JSON.stringify(gradeCategories);
  const tplsSig = JSON.stringify(competencyTemplates);

  useEffect(() => {
    setForm(settings);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsSig]);

  useEffect(() => {
    setAccountName(session?.fullName || '');
    setAccountEmail(session?.email || '');
  }, [session?.fullName, session?.email]);

  useEffect(() => {
    setCats(gradeCategories);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catsSig]);

  useEffect(() => {
    const map: Record<number, string> = {};
    for (const c of gradeCategories) {
      const specific =
        selectedTplSubjectId !== null
          ? competencyTemplates.find(
              (t) => t.categoryId === c.id && t.subjectId === selectedTplSubjectId
            )
          : null;
      const globalTpl = competencyTemplates.find(
        (t) => t.categoryId === c.id && t.subjectId === null
      );
      map[c.id] = specific?.templateText || globalTpl?.templateText || '';
    }
    setTplDrafts(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tplsSig, catsSig, selectedTplSubjectId]);

  const loadLogs = async () => {
    try {
      const data = await apiRequest<AuditLogDTO[]>(`/audit-logs?entityType=${logFilter}&limit=100`);
      setLogs(data);
    } catch {
      // ignore
    }
  };

  const loadReportVersions = async () => {
    try {
      const res = await apiRequest<{ versions: ReportConfigVersionDTO[] }>(
        '/settings/report-versions'
      );
      setReportVersions(res.versions || []);
    } catch {
      // ignore
    }
  };

  const loadBackupHistory = async () => {
    if (!isSuperAdmin) return;
    try {
      const [res, snaps] = await Promise.all([
        apiRequest<{
          lastBackupAt: string | null;
          history: BackupHistoryEntryDTO[];
        }>('/backup/history'),
        apiRequest<SystemBackupSummaryDTO[]>('/backup/snapshots').catch(() => []),
      ]);
      setLastBackupAt(res.lastBackupAt || null);
      setBackupHistory(res.history || []);
      setBackupSnapshots(snaps || []);
    } catch {
      // ignore
    }
  };

  const handleDownloadSnapshot = async (snap: SystemBackupSummaryDTO) => {
    setBusy(true);
    try {
      const data = await apiRequest<Record<string, unknown>>(
        `/backup/snapshots/${snap.id}/download`
      );
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Snapshot_${snap.id}_ERAPOR_PQPS_${snap.createdAt.slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('success', `Snapshot cadangan #${snap.id} berhasil diunduh.`);
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal mengunduh snapshot.');
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteSnapshotRestore = async () => {
    if (!restoreSnapshotTarget) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ message?: string }>(
        `/backup/snapshots/${restoreSnapshotTarget.id}/restore`,
        {
          method: 'POST',
          body: {
            confirmText: snapshotRestoreConfirm.trim(),
            currentPassword: snapshotRestorePassword,
          },
        }
      );
      setRestoreSnapshotTarget(null);
      setSnapshotRestorePassword('');
      setSnapshotRestoreConfirm('');
      showToast('success', res.message || 'Database berhasil dipulihkan dari snapshot.');
      await loadBackupHistory();
      onDataMutated();
    } catch (err) {
      showToast(
        'error',
        err instanceof ApiError ? err.message : 'Gagal memulihkan database dari snapshot.'
      );
    } finally {
      setBusy(false);
    }
  };

  const loadAccountStatus = async () => {
    try {
      const res = await apiRequest<{
        bootstrapCompleted: boolean;
        initialAdminPasswordStillInEnv: boolean;
      }>('/auth/account-status');
      setAccountStatus(res);
    } catch {
      // ignore
    }
  };

  const handleUpdateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    const emailChanged =
      accountEmail.trim().toLowerCase() !== (session?.email || '').trim().toLowerCase();
    if (emailChanged && !accountCurrentPassword) {
      showToast('error', 'Masukkan kata sandi saat ini untuk mengonfirmasi perubahan email.');
      return;
    }
    setAccountBusy(true);
    try {
      const res = await apiRequest<{ ok: boolean; session: UserSession; message?: string }>(
        '/auth/account',
        {
          method: 'PUT',
          body: {
            fullName: accountName.trim(),
            email: accountEmail.trim(),
            currentPassword: accountCurrentPassword || undefined,
          },
        }
      );
      setAccountCurrentPassword('');
      onSessionUpdated?.(null, res.session);
      onDataMutated();
      showToast('success', res.message || 'Identitas dan email akun Admin berhasil diperbarui.');
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal memperbarui akun Admin.');
    } finally {
      setAccountBusy(false);
    }
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      showToast('error', 'Kata sandi baru minimal 8 karakter.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      showToast('error', 'Konfirmasi kata sandi baru tidak cocok.');
      return;
    }
    setAccountBusy(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        token: string;
        session: UserSession;
        message?: string;
      }>('/auth/change-password', {
        method: 'POST',
        body: { oldPassword, newPassword },
      });
      setOldPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onSessionUpdated?.(res.token, res.session);
      showToast('success', res.message || 'Kata sandi Administrator berhasil diperbarui.');
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal mengganti kata sandi.');
    } finally {
      setAccountBusy(false);
    }
  };

  useEffect(() => {
    if (tab === 'audit') loadLogs();
    if (tab === 'report') loadReportVersions();
    if (tab === 'account') loadAccountStatus();
    if (tab === 'system' && isSuperAdmin) loadBackupHistory();
  }, [tab, logFilter, isSuperAdmin]);

  const handleRestoreConfigVersion = async (version: number) => {
    setBusy(true);
    try {
      await apiRequest(`/settings/report-versions/${version}/restore`, { method: 'POST' });
      showToast('success', `Konfigurasi format rapor dikembalikan ke versi v${version}.`);
      await loadReportVersions();
      onDataMutated();
    } catch (err) {
      showToast(
        'error',
        err instanceof ApiError ? err.message : 'Gagal memulihkan versi konfigurasi rapor.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleImageUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    field: 'logoUrl' | 'leaderSignatureUrl' | 'stampUrl'
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      showToast('error', 'Ukuran gambar maksimal 1 MB agar cetak PDF tetap cepat.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, [field]: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveSettings = async () => {
    setBusy(true);
    try {
      await apiRequest('/settings', { method: 'PUT', body: form });
      showToast('success', 'Pengaturan lembaga dan rapor berhasil disimpan.');
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePredicatesAndTemplates = async () => {
    setBusy(true);
    try {
      await apiRequest('/settings/grade-categories', {
        method: 'PUT',
        body: { categories: cats },
      });
      for (const cat of cats) {
        const text = (tplDrafts[cat.id] || '').trim();
        if (!text) continue;
        const existing = competencyTemplates.find(
          (t) => t.categoryId === cat.id && t.subjectId === selectedTplSubjectId
        );
        await apiRequest('/settings/competency-templates', {
          method: 'POST',
          body: {
            id: existing?.id,
            categoryId: cat.id,
            subjectId: selectedTplSubjectId,
            templateText: text,
          },
        });
      }
      const scopeLabel = selectedTplSubjectId
        ? `mata pelajaran ${subjects.find((s) => s.id === selectedTplSubjectId)?.name || ''}`
        : 'umum (semua mata pelajaran)';
      showToast('success', `Rentang predikat dan template capaian ${scopeLabel} diperbarui.`);
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan predikat.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetSubjectTemplates = async () => {
    if (selectedTplSubjectId === null) return;
    setBusy(true);
    try {
      const overrides = competencyTemplates.filter((t) => t.subjectId === selectedTplSubjectId);
      for (const ov of overrides) {
        await apiRequest(`/settings/competency-templates/${ov.id}`, { method: 'DELETE' });
      }
      showToast('success', 'Template khusus mapel dihapus dan dikembalikan ke template umum.');
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal mereset template mapel.');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadBackup = async () => {
    setBusy(true);
    try {
      const data = await apiRequest<Record<string, unknown>>('/backup/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Backup_ERAPOR_PQPS_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('success', 'File cadangan JSON berhasil diunduh (lengkap dengan checksum SHA-256).');
      loadBackupHistory();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal mengunduh cadangan.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectRestoreFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      showToast('error', 'Ukuran file cadangan melebihi batas 10 MB.');
      return;
    }
    setBusy(true);
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const check = await apiRequest<{
        valid: boolean;
        schemaVersion?: string;
        counts: Record<string, number>;
        checksumValid: boolean | null;
        exportedAt: string | null;
      }>('/backup/validate', { method: 'POST', body: parsed });
      setRestorePreview({
        fileName: file.name,
        payload: parsed,
        counts: check.counts,
        checksumValid: check.checksumValid,
        exportedAt: check.exportedAt,
        schemaVersion: check.schemaVersion,
      });
      setRestoreConfirmText('');
      setRestorePassword('');
      showToast('success', `Validasi file ${file.name} berhasil. Periksa ringkasan sebelum memulihkan.`);
    } catch (err) {
      setRestorePreview(null);
      showToast('error', err instanceof ApiError ? err.message : 'File JSON cadangan tidak valid.');
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteRestore = async () => {
    if (!restorePreview) return;
    setBusy(true);
    try {
      const res = await apiRequest<{ restored: Record<string, number | boolean> }>('/backup/restore', {
        method: 'POST',
        body: {
          confirmRestore: restoreConfirmText.trim(),
          currentPassword: restorePassword,
          backup: restorePreview.payload,
        },
      });
      showToast(
        'success',
        `Pemulihan selesai (${res.restored.students} santri, ${res.restored.grades} nilai dipulihkan dengan aman).`
      );
      setRestorePreview(null);
      setRestoreConfirmText('');
      setRestorePassword('');
      loadBackupHistory();
      onDataMutated();
    } catch (err) {
      showToast('error', err instanceof ApiError ? err.message : 'Gagal memulihkan cadangan.');
    } finally {
      setBusy(false);
    }
  };

  const isAdvancedTabActive = ['system', 'governance', 'audit', 'health'].includes(tab);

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

      {/* Sub-navigation Tabs: Pengaturan Utama + Pengaturan Lanjutan */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'identity', label: 'Identitas & Tema', icon: <Building2 className="w-4 h-4" /> },
              {
                id: 'predicates',
                label: 'Aturan Akademik',
                icon: <SlidersHorizontal className="w-4 h-4" />,
              },
              { id: 'report', label: 'Format Rapor', icon: <FileCheck2 className="w-4 h-4" /> },
              { id: 'account', label: 'Pengaturan Akun', icon: <UserCog className="w-4 h-4" /> },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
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

          <button
            type="button"
            onClick={() => setShowAdvancedTabs((v) => !v)}
            className={`h-10 px-3.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              showAdvancedTabs || isAdvancedTabActive
                ? 'border-[#0B4F35] bg-[#EBF4F0] text-[#0B4F35]'
                : 'border-[#CBD5D0] bg-white text-[#55665F] hover:text-[#111815]'
            }`}
          >
            <ShieldCheck className="w-4 h-4" />
            Pengaturan Lanjutan
            {showAdvancedTabs || isAdvancedTabActive ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        {(showAdvancedTabs || isAdvancedTabActive) && (
          <div className="pt-2.5 border-t border-[#EEF2F0] flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-semibold text-[#55665F] mr-1">Lanjutan:</span>
            {[
              { id: 'system', label: 'Backup, Sesi & PWA', icon: <Database className="w-4 h-4" /> },
              {
                id: 'governance',
                label: 'Kelola Admin',
                icon: <ShieldCheck className="w-4 h-4" />,
              },
              { id: 'audit', label: 'Audit Log', icon: <History className="w-4 h-4" /> },
              { id: 'health', label: 'Kesehatan Sistem', icon: <Activity className="w-4 h-4" /> },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id as typeof tab);
                  setShowAdvancedTabs(true);
                }}
                className={`h-9 px-3 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                  tab === t.id
                    ? 'bg-[#0B4F35] text-white'
                    : 'bg-[#FAFBF9] border border-[#E2E8E5] text-[#55665F] hover:text-[#111815]'
                }`}
              >
                {t.icon}
                {t.label}
              </button>
            ))}
            <span className="ml-auto text-[11px] font-mono-num text-[#55665F] px-2">
              E-RAPOR PQPS v{APP_VERSION}
            </span>
          </div>
        )}
      </div>

      {/* TAB 1: IDENTITY & THEME */}
      {tab === 'identity' && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold font-display text-[#111815]">
                Identitas Pondok, Logo, Warna & Tanda Tangan Pimpinan
              </h3>
              <p className="text-xs text-[#55665F] mt-0.5">
                Seluruh perubahan di sini langsung diterapkan pada tampilan aplikasi dan cetak rapor
                F4 tanpa perlu mengubah kode program.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleSaveSettings}
              className="h-11 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold flex items-center gap-2"
            >
              <Save className="w-4 h-4" />
              {busy ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#111815] mb-1">
                Nama Aplikasi
              </label>
              <input
                type="text"
                value={form.appName}
                onChange={(e) => setForm({ ...form, appName: e.target.value })}
                className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#111815] mb-1">
                Nama Lembaga / Pondok
              </label>
              <input
                type="text"
                value={form.institutionName}
                onChange={(e) => setForm({ ...form, institutionName: e.target.value })}
                className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#111815] mb-1">
                Motto Lembaga
              </label>
              <input
                type="text"
                value={form.motto}
                onChange={(e) => setForm({ ...form, motto: e.target.value })}
                className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-[#111815] mb-1">
                Alamat Pesantren (Tercetak di Rapor)
              </label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#111815] mb-1">
                Kontak Resmi Pondok (Telepon / WA / Email)
              </label>
              <input
                type="text"
                placeholder="Contoh: 0812-xxxx-xxxx / pondok@pqps.sch.id"
                value={form.institutionContact || ''}
                onChange={(e) => setForm({ ...form, institutionContact: e.target.value })}
                className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#111815] mb-1">
                Nama Pimpinan Pondok Pesantren
              </label>
              <input
                type="text"
                value={form.leaderName}
                onChange={(e) => setForm({ ...form, leaderName: e.target.value })}
                className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-[#111815] mb-1">
                Jabatan Penanda Tangan Utama
              </label>
              <input
                type="text"
                value={form.leaderTitle || 'Pimpinan Pondok Pesantren'}
                onChange={(e) => setForm({ ...form, leaderTitle: e.target.value })}
                className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Label TTD Wali Kelas
                </label>
                <input
                  type="text"
                  value={form.homeroomSignLabel || 'Guru Kelas'}
                  onChange={(e) => setForm({ ...form, homeroomSignLabel: e.target.value })}
                  className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Label TTD Orang Tua
                </label>
                <input
                  type="text"
                  value={form.parentSignLabel || 'Orang Tua/ Wali'}
                  onChange={(e) => setForm({ ...form, parentSignLabel: e.target.value })}
                  className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 md:col-span-2">
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1 flex items-center gap-1">
                  <Palette className="w-3.5 h-3.5" /> Warna Utama
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={form.primaryColor}
                    onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                    className="h-11 w-14 rounded-lg border border-[#CBD5D0] p-1 cursor-pointer"
                  />
                  <span className="text-xs font-mono-num text-[#55665F]">{form.primaryColor}</span>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Warna Aksen Emas
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={form.accentColor}
                    onChange={(e) => setForm({ ...form, accentColor: e.target.value })}
                    className="h-11 w-14 rounded-lg border border-[#CBD5D0] p-1 cursor-pointer"
                  />
                  <span className="text-xs font-mono-num text-[#55665F]">{form.accentColor}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Uploads: Logo, Signature, Stamp */}
          <div className="pt-4 border-t border-[#EEF2F0] grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                key: 'logoUrl' as const,
                title: 'Logo Pondok',
                desc: 'Tampil di login, sidebar, dan kop rapor F4',
              },
              {
                key: 'leaderSignatureUrl' as const,
                title: 'Tanda Tangan Pimpinan (PNG)',
                desc: 'Muncul otomatis di atas nama pimpinan',
              },
              {
                key: 'stampUrl' as const,
                title: 'Stempel Pondok (PNG)',
                desc: 'Opsional, muncul berdampingan dengan TTD',
              },
            ].map((item) => (
              <div
                key={item.key}
                className="border border-[#E2E8E5] rounded-xl p-4 bg-[#FAFBF9] space-y-3"
              >
                <div>
                  <p className="text-xs font-bold text-[#111815]">{item.title}</p>
                  <p className="text-[11px] text-[#55665F]">{item.desc}</p>
                </div>
                <div className="h-20 rounded-lg border border-dashed border-[#CBD5D0] bg-white flex items-center justify-center p-2">
                  {form[item.key] ? (
                    <img
                      src={form[item.key]}
                      alt={item.title}
                      className="max-h-16 object-contain"
                    />
                  ) : (
                    <span className="text-[11px] text-[#55665F]">Belum diunggah</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <label className="flex-1 h-9 px-3 rounded-lg border border-[#CBD5D0] bg-white text-xs font-semibold text-[#111815] flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[#F6F8F7]">
                    <Upload className="w-3.5 h-3.5" />
                    Unggah
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleImageUpload(e, item.key)}
                      className="hidden"
                    />
                  </label>
                  {form[item.key] && item.key !== 'logoUrl' && (
                    <button
                      type="button"
                      onClick={() => setForm({ ...form, [item.key]: '' })}
                      className="h-9 px-2.5 rounded-lg border border-red-200 text-red-600 text-xs"
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <label className="flex items-center gap-2.5 text-sm text-[#111815] cursor-pointer">
            <input
              type="checkbox"
              checked={form.requireApprovalForDigitalSign}
              onChange={(e) =>
                setForm({ ...form, requireApprovalForDigitalSign: e.target.checked })
              }
              className="w-4 h-4 accent-[#0B4F35]"
            />
            Hanya tampilkan tanda tangan & stempel digital setelah rapor resmi difinalisasi
          </label>
        </div>
      )}

      {/* TAB 2: PREDICATES & COMPETENCY TEMPLATES */}
      {tab === 'predicates' && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold font-display text-[#111815]">
                Rentang Predikat & Template Capaian Kompetensi Otomatis
              </h3>
              <p className="text-xs text-[#55665F] mt-0.5">
                Gunakan placeholder <code className="font-mono-num text-[#0B4F35]">{'{mapel}'}</code>{' '}
                agar nama mata pelajaran terisi otomatis. Total {subjects.length} mapel aktif.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleSavePredicatesAndTemplates}
              className="h-11 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold flex items-center gap-2"
            >
              <Save className="w-4 h-4" />
              Simpan Predikat & Template
            </button>
          </div>

          {/* Per-Subject Template Selector */}
          <div className="p-4 rounded-xl border border-[#E2E8E5] bg-[#F6F8F7] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex-1">
              <label className="block text-xs font-bold text-[#111815] mb-1">
                Target Template Capaian Kompetensi
              </label>
              <select
                value={selectedTplSubjectId === null ? '' : String(selectedTplSubjectId)}
                onChange={(e) =>
                  setSelectedTplSubjectId(e.target.value ? Number(e.target.value) : null)
                }
                className="w-full sm:max-w-md h-10 px-3 rounded-lg border border-[#CBD5D0] bg-white text-sm font-medium"
              >
                <option value="">Template Umum (Berlaku untuk Semua Mata Pelajaran)</option>
                {subjects
                  .filter((s) => s.isActive)
                  .map((s) => {
                    const hasCustom = competencyTemplates.some((t) => t.subjectId === s.id);
                    return (
                      <option key={s.id} value={s.id}>
                        {s.displayOrder}. {s.name}
                        {hasCustom ? ' [Template Khusus Aktif]' : ' (Mengikuti Umum)'}
                      </option>
                    );
                  })}
              </select>
            </div>
            {selectedTplSubjectId !== null &&
              competencyTemplates.some((t) => t.subjectId === selectedTplSubjectId) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleResetSubjectTemplates}
                  className="h-10 px-3.5 rounded-lg border border-[#CBD5D0] bg-white text-xs font-semibold text-[#111815] hover:bg-[#FAFBF9] shrink-0"
                >
                  Kembalikan ke Template Umum
                </button>
              )}
          </div>

          <div className="space-y-4">
            {cats.map((c, idx) => (
              <div
                key={c.id}
                className="border border-[#E2E8E5] rounded-xl p-4 bg-[#FAFBF9] space-y-3"
              >
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#55665F] mb-1">
                      Nilai Minimum
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={c.minScore}
                      onChange={(e) => {
                        const next = [...cats];
                        next[idx] = { ...c, minScore: Number(e.target.value) };
                        setCats(next);
                      }}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5D0] bg-white text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#55665F] mb-1">
                      Nilai Maksimum
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={c.maxScore}
                      onChange={(e) => {
                        const next = [...cats];
                        next[idx] = { ...c, maxScore: Number(e.target.value) };
                        setCats(next);
                      }}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5D0] bg-white text-sm font-mono-num"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#55665F] mb-1">
                      Label Predikat
                    </label>
                    <input
                      type="text"
                      value={c.label}
                      onChange={(e) => {
                        const next = [...cats];
                        next[idx] = { ...c, label: e.target.value };
                        setCats(next);
                      }}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5D0] bg-white text-sm font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#55665F] mb-1">
                      Kode
                    </label>
                    <input
                      type="text"
                      value={c.predicateCode}
                      onChange={(e) => {
                        const next = [...cats];
                        next[idx] = { ...c, predicateCode: e.target.value };
                        setCats(next);
                      }}
                      className="w-full h-10 px-3 rounded-lg border border-[#CBD5D0] bg-white text-sm font-mono-num"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#55665F] mb-1">
                    Redaksi Capaian Kompetensi Otomatis
                  </label>
                  <input
                    type="text"
                    value={tplDrafts[c.id] || ''}
                    onChange={(e) =>
                      setTplDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))
                    }
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5D0] bg-white text-sm"
                  />
                </div>
              </div>
            ))}
          </div>
          {/* Academic Rules, Weights, Promotion Wording & Student Field Config */}
          <div className="pt-5 border-t border-[#E2E8E5] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-bold text-[#111815]">
                  Aturan Rata-rata, Ranking Default, Redaksi Kenaikan & Field Santri (Tanpa Edit Kode)
                </h4>
                <p className="text-xs text-[#55665F]">
                  Perubahan aturan akademik di bawah ini berlaku untuk rapor baru/belum difinalisasi;
                  rapor lama yang sudah dikunci tetap utuh.
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={handleSaveSettings}
                className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Save className="w-4 h-4" />
                Simpan Aturan Akademik
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Metode Perhitungan Rata-rata Rapor
                </label>
                <select
                  value={form.averageMethod || 'equal'}
                  onChange={(e) =>
                    setForm({ ...form, averageMethod: e.target.value as 'equal' | 'weighted' })
                  }
                  className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] bg-white text-sm"
                >
                  <option value="equal">Rata-rata Setara (Default — Bobot Semua Mapel 1.0)</option>
                  <option value="weighted">Rata-rata Berbobot per Mata Pelajaran</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Mode Ranking Default Kelas
                </label>
                <select
                  value={form.rankingMethodDefault || 'auto'}
                  onChange={(e) =>
                    setForm({ ...form, rankingMethodDefault: e.target.value as 'auto' | 'manual' })
                  }
                  className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] bg-white text-sm"
                >
                  <option value="auto">Otomatis dari Rata-rata (Dapat Dikoreksi Wali Kelas)</option>
                  <option value="manual">Manual oleh Wali Kelas / Musyawarah Dewan Guru</option>
                </select>
              </div>
            </div>

            {form.averageMethod === 'weighted' && (
              <div className="p-4 rounded-xl border border-[#E2E8E5] bg-[#FAFBF9] space-y-2.5">
                <p className="text-xs font-bold text-[#111815]">
                  Bobot per Mata Pelajaran (angka 0.5 – 5.0; default 1.0)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {subjects
                    .filter((s) => s.isActive)
                    .map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 bg-white border border-[#E2E8E5] rounded-lg px-3 py-2"
                      >
                        <span className="text-xs text-[#111815] truncate">{s.name}</span>
                        <input
                          type="number"
                          step="0.5"
                          min={0.5}
                          max={5}
                          value={form.subjectWeights?.[String(s.id)] ?? 1}
                          onChange={(e) =>
                            setForm({
                              ...form,
                              subjectWeights: {
                                ...(form.subjectWeights || {}),
                                [String(s.id)]: Math.max(0.5, Number(e.target.value) || 1),
                              },
                            })
                          }
                          className="w-16 h-8 px-2 rounded border border-[#CBD5D0] text-xs font-mono-num text-center"
                        />
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Promotion Wording */}
            <div className="p-4 rounded-xl border border-[#E2E8E5] bg-[#FAFBF9] space-y-3">
              <p className="text-xs font-bold text-[#111815]">
                Redaksi Keputusan Kenaikan Kelas (Semester 2) — gunakan{' '}
                <code className="font-mono-num text-[#0B4F35]">{'{target_kelas}'}</code>
              </p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#55665F] mb-1">
                    Redaksi Naik Kelas
                  </label>
                  <input
                    type="text"
                    value={form.promotionWording?.naik || 'NAIK KE KELAS {target_kelas}'}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        promotionWording: {
                          ...(form.promotionWording || {
                            naik: 'NAIK KE KELAS {target_kelas}',
                            tidakNaik: 'TIDAK NAIK KELAS',
                            lulus: 'LULUS',
                          }),
                          naik: e.target.value,
                        },
                      })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5D0] bg-white text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#55665F] mb-1">
                    Redaksi Tidak Naik
                  </label>
                  <input
                    type="text"
                    value={form.promotionWording?.tidakNaik || 'TIDAK NAIK KELAS'}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        promotionWording: {
                          ...(form.promotionWording || {
                            naik: 'NAIK KE KELAS {target_kelas}',
                            tidakNaik: 'TIDAK NAIK KELAS',
                            lulus: 'LULUS',
                          }),
                          tidakNaik: e.target.value,
                        },
                      })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5D0] bg-white text-xs font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#55665F] mb-1">
                    Redaksi Lulus / Tamat
                  </label>
                  <input
                    type="text"
                    value={form.promotionWording?.lulus || 'LULUS'}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        promotionWording: {
                          ...(form.promotionWording || {
                            naik: 'NAIK KE KELAS {target_kelas}',
                            tidakNaik: 'TIDAK NAIK KELAS',
                            lulus: 'LULUS',
                          }),
                          lulus: e.target.value,
                        },
                      })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-[#CBD5D0] bg-white text-xs font-semibold"
                  />
                </div>
              </div>
            </div>

            {/* Advice Templates */}
            <div className="p-4 rounded-xl border border-[#E2E8E5] bg-[#FAFBF9] space-y-2.5">
              <p className="text-xs font-bold text-[#111815]">
                Template Nasihat Singkat Guru Mata Pelajaran
              </p>
              <div className="space-y-1.5">
                {(form.defaultAdviceTemplates || []).map((adv, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between gap-2 bg-white border border-[#E2E8E5] rounded-lg px-3 py-2 text-xs"
                  >
                    <span>{adv}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          defaultAdviceTemplates: (form.defaultAdviceTemplates || []).filter(
                            (_, i) => i !== idx
                          ),
                        })
                      }
                      className="text-red-600 p-1 rounded hover:bg-red-50 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newAdviceTpl}
                  onChange={(e) => setNewAdviceTpl(e.target.value)}
                  placeholder="Tambah contoh nasihat guru mapel..."
                  className="flex-1 h-10 px-3 rounded-lg border border-[#CBD5D0] bg-white text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newAdviceTpl.trim()) return;
                    setForm({
                      ...form,
                      defaultAdviceTemplates: [
                        ...(form.defaultAdviceTemplates || []),
                        newAdviceTpl.trim(),
                      ],
                    });
                    setNewAdviceTpl('');
                  }}
                  className="h-10 px-3 rounded-lg border border-[#0B4F35] text-[#0B4F35] text-xs font-semibold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Tambah
                </button>
              </div>
            </div>

            {/* Student Identity Fields on Report + Custom Student Fields */}
            <div className="p-4 rounded-xl border border-[#E2E8E5] bg-[#FAFBF9] space-y-3">
              <p className="text-xs font-bold text-[#111815]">
                Field Identitas Santri yang Ditampilkan pada Rapor & Field Tambahan Pondok
              </p>
              <div className="flex flex-wrap gap-4 text-xs text-[#111815]">
                {(
                  [
                    ['showNis', 'Tampilkan NIS Santri'],
                    ['showPesantrenClass', 'Tampilkan Kelas Pesantren'],
                    ['showClass', 'Tampilkan Kelas Umum'],
                    ['showAddress', 'Tampilkan Alamat Pesantren'],
                  ] as const
                ).map(([k, label]) => {
                  const cur = form.studentReportFields || {
                    showNis: true,
                    showNism: true,
                    showNisn: false,
                    showPesantrenClass: true,
                    showClass: true,
                    showAddress: true,
                  };
                  const checked =
                    k === 'showNis' ? (cur.showNis ?? cur.showNism ?? true) : Boolean(cur[k]);
                  return (
                    <label key={k} className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          const val = e.target.checked;
                          setForm({
                            ...form,
                            studentReportFields:
                              k === 'showNis'
                                ? { ...cur, showNis: val, showNism: val, showNisn: false }
                                : { ...cur, [k]: val },
                          });
                        }}
                        className="w-4 h-4 accent-[#0B4F35]"
                      />
                      {label}
                    </label>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-[#E2E8E5] space-y-2">
                <p className="text-[11px] font-semibold text-[#55665F]">
                  Field Data Santri Tambahan (Opsional, misal: Asrama / Kamar, Halaqah Tahfidz)
                </p>
                <div className="flex flex-wrap gap-2">
                  {(form.customStudentFields || []).map((cf) => (
                    <span
                      key={cf.key}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-[#CBD5D0] text-xs"
                    >
                      {cf.label}
                      <button
                        type="button"
                        onClick={() =>
                          setForm({
                            ...form,
                            customStudentFields: (form.customStudentFields || []).filter(
                              (x) => x.key !== cf.key
                            ),
                          })
                        }
                        className="text-red-600 hover:text-red-800"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCustomFieldLabel}
                    onChange={(e) => setNewCustomFieldLabel(e.target.value)}
                    placeholder="Contoh: Halaqah Tahfidz atau Asrama"
                    className="flex-1 h-9 px-3 rounded-lg border border-[#CBD5D0] bg-white text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const lbl = newCustomFieldLabel.trim();
                      if (!lbl) return;
                      const key = lbl.toLowerCase().replace(/[^a-z0-9]+/g, '_');
                      if ((form.customStudentFields || []).some((x) => x.key === key)) return;
                      setForm({
                        ...form,
                        customStudentFields: [
                          ...(form.customStudentFields || []),
                          { key, label: lbl, required: false, showOnReport: false },
                        ],
                      });
                      setNewCustomFieldLabel('');
                    }}
                    className="h-9 px-3 rounded-lg border border-[#0B4F35] text-[#0B4F35] text-xs font-semibold"
                  >
                    + Tambah Field
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: REPORT DISPLAY, LIVE PREVIEW & VERSIONING */}
      {tab === 'report' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">
                  Pengaturan Format Rapor, Kertas & Pratinjau Langsung
                </h3>
                <p className="text-xs text-[#55665F] mt-0.5">
                  Semua perubahan tampil di pratinjau sebelum disimpan. Rapor lama yang sudah
                  difinalisasi tetap terkunci pada arsip aslinya (tidak berubah).
                </p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  await handleSaveSettings();
                  loadReportVersions();
                }}
                className="h-11 px-5 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold flex items-center gap-2"
              >
                <Save className="w-4 h-4" />
                {busy ? 'Menyimpan...' : 'Simpan Format Rapor'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Judul Utama Rapor
                </label>
                <input
                  type="text"
                  value={form.reportTitle}
                  onChange={(e) => setForm({ ...form, reportTitle: e.target.value })}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Subjudul / Catatan Kop Rapor (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Pendidikan Diniyah & Tahfidz Al-Qur'an"
                  value={form.reportHeaderNote || ''}
                  onChange={(e) => setForm({ ...form, reportHeaderNote: e.target.value })}
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Ukuran Kertas Rapor
                </label>
                <select
                  value={form.paperSize || 'F4'}
                  onChange={(e) => setForm({ ...form, paperSize: e.target.value as 'F4' | 'A4' })}
                  className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] bg-white text-sm font-semibold"
                >
                  <option value="F4">F4 / Folio — 210 × 330 mm (Default)</option>
                  <option value="A4">A4 — 210 × 297 mm</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Margin Kiri/Kanan Aman (8 – 18 mm)
                </label>
                <input
                  type="number"
                  min={8}
                  max={18}
                  value={form.paperMarginMm ?? 13}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      paperMarginMm: Math.max(8, Math.min(18, Number(e.target.value) || 13)),
                    })
                  }
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Batas Minimal Font Terbaca (7.2 – 9.5 pt)
                </label>
                <input
                  type="number"
                  step="0.1"
                  min={7.2}
                  max={9.5}
                  value={form.minReadableFontPt ?? 7.2}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      minReadableFontPt: Math.max(7.2, Math.min(9.5, Number(e.target.value) || 7.2)),
                    })
                  }
                  className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                />
              </div>
            </div>

            {/* Kebijakan Peringkat Santri (v1.3.3) */}
            <div className="p-4 rounded-xl border border-[#DCE5E0] bg-[#FAFBF9] space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <p className="text-xs sm:text-sm font-bold text-[#111815]">
                    Kebijakan Peringkat / Ranking Santri pada Rapor
                  </p>
                  <p className="text-[11px] text-[#55665F] mt-0.5 leading-relaxed">
                    Santri di luar batas peringkat tidak diberi angka ranking dan bagian peringkat pada rapor (pratinjau, PDF, Word, Excel, cetak) disembunyikan otomatis. Nilai rata-rata seluruh santri tetap tampil untuk evaluasi internal.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
                {(
                  [
                    { value: 'top3', label: 'Tampilkan 3 besar', desc: 'Peringkat 1 – 3' },
                    { value: 'top5', label: 'Tampilkan 5 besar', desc: 'Default (1 – 5)' },
                    { value: 'top10', label: 'Tampilkan 10 besar', desc: 'Peringkat 1 – 10' },
                    { value: 'all', label: 'Tampilkan semua ranking', desc: 'Seluruh santri' },
                    { value: 'disabled', label: 'Nonaktifkan ranking', desc: 'Sembunyikan semua' },
                  ] as Array<{ value: RankingDisplayMode; label: string; desc: string }>
                ).map((opt) => {
                  const activeMode = getEffectiveRankingMode(form);
                  const selected = activeMode === opt.value;
                  return (
                    <label
                      key={opt.value}
                      className={`flex items-start gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-colors ${
                        selected
                          ? 'border-[#0B4F35] bg-[#EBF4F0]'
                          : 'border-[#DCE5E0] bg-white hover:border-[#0B4F35]/40'
                      }`}
                    >
                      <input
                        type="radio"
                        name="rankingDisplayMode"
                        value={opt.value}
                        checked={selected}
                        onChange={() =>
                          setForm({
                            ...form,
                            rankingDisplayMode: opt.value,
                            showRankingOnReport: opt.value !== 'disabled',
                          })
                        }
                        className="mt-0.5 w-4 h-4 accent-[#0B4F35] shrink-0"
                      />
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-[#111815] leading-snug">
                          {opt.label}
                        </span>
                        <span className="block text-[11px] text-[#55665F]">{opt.desc}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <label
                className={`flex items-center gap-3 text-xs sm:text-sm cursor-pointer ${
                  getEffectiveRankingMode(form) === 'disabled'
                    ? 'text-[#8A9992]'
                    : 'text-[#111815]'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={getEffectiveRankingMode(form) === 'disabled'}
                  checked={
                    getEffectiveRankingMode(form) !== 'disabled' && form.showRankProgressOnReport
                  }
                  onChange={(e) => setForm({ ...form, showRankProgressOnReport: e.target.checked })}
                  className="w-4 h-4 accent-[#0B4F35]"
                />
                Tampilkan kotak Perkembangan Ranking (khusus santri yang masuk batas peringkat)
              </label>
              <label className="flex items-center gap-3 text-xs sm:text-sm text-[#111815] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.showHomeroomNoteOnReport !== false}
                  onChange={(e) => setForm({ ...form, showHomeroomNoteOnReport: e.target.checked })}
                  className="w-4 h-4 accent-[#0B4F35]"
                />
                Tampilkan kotak Nasehat dan Motivasi Wali Kelas
              </label>
              <label className="flex items-center gap-3 text-xs sm:text-sm text-[#111815] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.showPromotionOnSem2 !== false}
                  onChange={(e) => setForm({ ...form, showPromotionOnSem2: e.target.checked })}
                  className="w-4 h-4 accent-[#0B4F35]"
                />
                Tampilkan kotak Keputusan Kenaikan Kelas pada Semester 2
              </label>
              <label className="flex items-center gap-3 text-xs sm:text-sm text-[#111815] cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.showAdviceOnReport !== false}
                  onChange={(e) => setForm({ ...form, showAdviceOnReport: e.target.checked })}
                  className="w-4 h-4 accent-[#0B4F35]"
                />
                Sertakan nasihat guru mata pelajaran di kolom Capaian Kompetensi
              </label>
            </div>

            {/* Live Preview BEFORE Saving */}
            <SettingsReportPreview
              draftSettings={form}
              gradeCategories={cats}
              subjects={subjects}
            />

            {/* Note Templates */}
            <div className="pt-4 border-t border-[#EEF2F0] space-y-3">
              <p className="text-xs font-bold text-[#111815]">
                Daftar Template Nasihat & Motivasi Wali Kelas
              </p>
              <div className="space-y-2">
                {form.defaultNoteTemplates.map((tpl, i) => (
                  <div
                    key={i}
                    className="p-3 rounded-xl border border-[#E2E8E5] bg-[#FAFBF9] flex items-start justify-between gap-3"
                  >
                    <p className="text-xs text-[#111815] leading-relaxed">{tpl}</p>
                    <button
                      type="button"
                      onClick={() =>
                        setForm({
                          ...form,
                          defaultNoteTemplates: form.defaultNoteTemplates.filter((_, idx) => idx !== i),
                        })
                      }
                      className="text-red-600 p-1.5 rounded-lg hover:bg-red-50 shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newNoteTpl}
                  onChange={(e) => setNewNoteTpl(e.target.value)}
                  placeholder="Tambah template nasihat baru..."
                  className="flex-1 h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newNoteTpl.trim()) return;
                    setForm({
                      ...form,
                      defaultNoteTemplates: [...form.defaultNoteTemplates, newNoteTpl.trim()],
                    });
                    setNewNoteTpl('');
                  }}
                  className="h-11 px-4 rounded-xl border border-[#0B4F35] text-[#0B4F35] text-sm font-semibold flex items-center gap-1"
                >
                  <Plus className="w-4 h-4" />
                  Tambah
                </button>
              </div>
            </div>
          </div>

          {/* Report Config Version History */}
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[#111815]">
                  Riwayat Versi Konfigurasi Rapor (Versioning)
                </h4>
                <p className="text-xs text-[#55665F]">
                  Setiap penyimpanan pengaturan rapor otomatis menyimpan versi baru sehingga Anda dapat
                  kembali ke format sebelumnya kapan saja.
                </p>
              </div>
            </div>
            {reportVersions.length === 0 ? (
              <p className="text-xs text-[#55665F] py-2">
                Belum ada riwayat versi tersimpan. Versi v1 akan tercatat saat Anda menekan Simpan
                Format Rapor.
              </p>
            ) : (
              <div className="divide-y divide-[#EEF2F0] border border-[#E2E8E5] rounded-xl overflow-hidden">
                {reportVersions.slice(0, 8).map((v) => (
                  <div
                    key={v.version}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs bg-white"
                  >
                    <div>
                      <span className="font-bold font-mono-num text-[#0B4F35]">v{v.version}</span>{' '}
                      <span className="text-[#111815] font-medium">{v.summary}</span>
                      <p className="text-[11px] text-[#55665F] mt-0.5">
                        Oleh {v.savedBy} · {new Date(v.savedAt).toLocaleString('id-ID')} · Kertas{' '}
                        {v.snapshot.paperSize || 'F4'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRestoreConfigVersion(v.version)}
                      className="h-8 px-3 rounded-lg border border-[#CBD5D0] text-[#111815] font-semibold hover:bg-[#F6F8F7] flex items-center gap-1"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Gunakan Versi Ini
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
          <div className="p-5 border-b border-[#E2E8E5] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold font-display text-[#111815]">
                Riwayat Perubahan Data (Audit Log)
              </h3>
              <p className="text-xs text-[#55665F] mt-0.5">
                Mencatat setiap perubahan nilai, ranking manual, finalisasi, pembukaan kunci, dan
                pengaturan sistem
              </p>
            </div>
            <select
              value={logFilter}
              onChange={(e) => setLogFilter(e.target.value)}
              className="h-10 px-3 rounded-xl border border-[#CBD5D0] bg-white text-xs font-semibold"
            >
              <option value="all">Semua Aktivitas</option>
              <option value="grade">Perubahan Nilai</option>
              <option value="ranking">Ranking</option>
              <option value="report_card">Finalisasi & Kunci Rapor</option>
              <option value="promotion">Kenaikan Kelas</option>
              <option value="student">Data Santri</option>
              <option value="teacher">Data Guru</option>
              <option value="settings">Pengaturan</option>
            </select>
          </div>
          <div className="divide-y divide-[#EEF2F0] max-h-[540px] overflow-y-auto">
            {logs.length === 0 ? (
              <p className="p-8 text-center text-sm text-[#55665F]">
                Belum ada catatan aktivitas pada filter ini.
              </p>
            ) : (
              logs.map((l) => (
                <div key={l.id} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-[#111815]">{l.summary}</p>
                    <p className="text-xs text-[#55665F] mt-0.5">
                      Oleh <strong className="text-[#111815]">{l.actorName}</strong> ({l.actorRole})
                      · {l.action}
                    </p>
                    {l.reason && (
                      <p className="text-xs text-amber-800 mt-1">Alasan: {l.reason}</p>
                    )}
                  </div>
                  <span className="text-[11px] font-mono-num text-[#55665F] shrink-0">
                    {new Date(l.createdAt).toLocaleString('id-ID')}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 5: SUPER ADMIN GOVERNANCE */}
      {tab === 'governance' && isSuperAdmin && (
        <SettingsGovernancePanel
          currentProfileId={currentProfileId}
          onNotify={showToast}
          onDataMutated={onDataMutated}
        />
      )}

      {/* TAB 6: SYSTEM HEALTH CENTER */}
      {tab === 'health' && isSuperAdmin && <SettingsHealthPanel onNotify={showToast} />}

      {/* TAB 7: BACKUP, SESI PERANGKAT & PWA */}
      {tab === 'system' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold font-display text-[#111815] flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#0B4F35]" />
                  Keamanan Sesi, PWA & Informasi Versi
                </h3>
                <span className="text-[11px] font-mono-num font-bold px-2.5 py-0.5 rounded-lg bg-[#EBF4F0] text-[#0B4F35]">
                  v{APP_VERSION}
                </span>
              </div>
              <p className="text-xs text-[#55665F] leading-relaxed">
                Atur durasi sesi login saat ustadz/ustadzah mencentang{' '}
                <strong>“Ingat Saya di Perangkat Ini”</strong>. Token sesi tersimpan aman di server
                (bukan PIN mentah) dan dapat dicabut sewaktu-waktu dari menu Data Guru.
              </p>

              {/* Mode Hemat Data (Low Bandwidth / Neon Free Tier Optimization) */}
              <div className="p-3.5 rounded-xl bg-[#EBF4F0]/60 border border-[#0B4F35]/20 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-bold text-[#111815]">
                      Mode Hemat Data (Low Bandwidth)
                    </p>
                    <p className="text-[11px] text-[#55665F] mt-0.5 leading-relaxed">
                      Menonaktifkan polling otomatis di latar belakang untuk menghemat kuota
                      internet HP guru dan kuota transfer database Neon. Data diperbarui saat
                      halaman dibuka, setelah penyimpanan, atau saat menekan tombol Muat Ulang.
                    </p>
                  </div>
                  <label className="inline-flex items-center gap-2 shrink-0 cursor-pointer select-none pt-0.5">
                    <input
                      type="checkbox"
                      checked={form.lowDataMode !== false}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          lowDataMode: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-[#0B4F35]"
                    />
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                        form.lowDataMode !== false
                          ? 'bg-[#0B4F35] text-white'
                          : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {form.lowDataMode !== false ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </label>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#FAFBF9] border border-[#E2E8E5] space-y-2.5">
                <label className="block text-xs font-semibold text-[#111815]">
                  Durasi Sesi “Ingat Perangkat” (Hari)
                </label>
                <div className="flex items-center gap-2.5">
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={form.sessionDurationDays ?? 30}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        sessionDurationDays: Math.max(
                          1,
                          Math.min(90, Number(e.target.value) || 30)
                        ),
                      })
                    }
                    className="w-28 h-10 px-3 rounded-xl border border-[#CBD5D0] bg-white text-sm font-mono-num font-bold"
                  />
                  <span className="text-xs text-[#55665F]">hari (default 30 hari, maks 90 hari)</span>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveSettings}
                  className="h-9 px-4 rounded-lg bg-[#0B4F35] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  Simpan Pengaturan Sesi & Hemat Data
                </button>
              </div>

              <div className="pt-2 border-t border-[#EEF2F0] flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={onOpenInstallGuide}
                  className="h-11 px-4 rounded-xl border border-[#0B4F35] text-[#0B4F35] text-xs font-semibold flex items-center gap-1.5"
                >
                  <Smartphone className="w-4 h-4" />
                  Panduan Instal di HP & Laptop (PWA)
                </button>
              </div>
            </div>

            <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold font-display text-[#111815]">
                  Pusat Backup & Restore Database
                </h3>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-[#EBF4F0] text-[#0B4F35]">
                  Admin Pondok
                </span>
              </div>

              <p className="text-xs text-[#55665F] leading-relaxed">
                Unduh cadangan penuh (data akademik, pengaturan, arsip versi rapor, dan direktori
                akun tanpa kata sandi/PIN) dengan validasi checksum SHA-256. Waktu backup terakhir:{' '}
                <strong className="text-[#111815]">
                  {lastBackupAt ? new Date(lastBackupAt).toLocaleString('id-ID') : 'Belum tercatat'}
                </strong>
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDownloadBackup}
                  className="h-11 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  Unduh Backup JSON (SHA-256)
                </button>
                <label className="h-11 px-4 rounded-xl border border-[#CBD5D0] bg-white text-[#111815] text-xs font-semibold flex items-center gap-1.5 cursor-pointer hover:bg-[#FAFBF9]">
                  <Upload className="w-4 h-4 text-[#0B4F35]" />
                  Validasi & Pulihkan Backup
                  <input
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    disabled={busy}
                    onChange={handleSelectRestoreFile}
                  />
                </label>
              </div>

              {restorePreview && (
                <div className="p-4 rounded-xl border border-amber-300 bg-amber-50/70 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-[#111815]">
                        Pratinjau Pemulihan: {restorePreview.fileName} (Skema v
                        {restorePreview.schemaVersion || '1.2'})
                      </p>
                      <p className="text-[11px] text-[#55665F] mt-0.5">
                        Checksum SHA-256:{' '}
                        <strong className="text-[#0B4F35]">
                          {restorePreview.checksumValid ? 'Terverifikasi Valid' : 'Format Lama'}
                        </strong>{' '}
                        · Santri: {restorePreview.counts.students || 0} · Nilai:{' '}
                        {restorePreview.counts.grades || 0} · Rapor:{' '}
                        {restorePreview.counts.reportCards || 0}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRestorePreview(null)}
                      className="text-xs text-[#55665F] underline"
                    >
                      Batal
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="password"
                      value={restorePassword}
                      onChange={(e) => setRestorePassword(e.target.value)}
                      placeholder="Kata sandi Admin Anda"
                      className="h-10 px-3 rounded-lg border border-amber-300 bg-white text-xs"
                    />
                    <input
                      type="text"
                      value={restoreConfirmText}
                      onChange={(e) => setRestoreConfirmText(e.target.value)}
                      placeholder="Ketik PULIHKAN_DATA"
                      className="h-10 px-3 rounded-lg border border-amber-300 bg-white text-xs font-mono-num"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={
                      busy ||
                      restoreConfirmText.trim() !== 'PULIHKAN_DATA' ||
                      !restorePassword
                    }
                    onClick={handleExecuteRestore}
                    className="w-full h-10 px-4 rounded-lg bg-[#0B4F35] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    Verifikasi Sandi & Jalankan Restore
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Automatic Restorable Snapshots (Pre-Delete & Pre-Replace) */}
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[#111815]">
                  Snapshot Cadangan Otomatis (Siap Unduh & Pulihkan)
                </h4>
                <p className="text-xs text-[#55665F]">
                  Otomatis tersimpan sebelum penghapusan massal atau impor mode Ganti Daftar Aktif.
                </p>
              </div>
              <span className="text-[11px] font-mono-num text-[#0B4F35] font-semibold">
                {backupSnapshots.length} snapshot tersedia
              </span>
            </div>

            {backupSnapshots.length === 0 ? (
              <p className="text-xs text-[#55665F]">
                Belum ada snapshot otomatis yang tersimpan.
              </p>
            ) : (
              <div className="divide-y divide-[#EEF2F0] border border-[#E2E8E5] rounded-xl overflow-hidden">
                {backupSnapshots.slice(0, 12).map((snap) => (
                  <div
                    key={snap.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs bg-white"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#111815]">
                        #{snap.id} · {snap.note || snap.backupType}
                      </p>
                      <p className="text-[11px] text-[#55665F]">
                        {new Date(snap.createdAt).toLocaleString('id-ID')} · Oleh {snap.actorName} ·
                        SHA: <span className="font-mono-num">{snap.checksumShort}</span> ·{' '}
                        {snap.counts.students || 0} santri, {snap.counts.teachers || 0} guru,{' '}
                        {snap.counts.grades || 0} nilai
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDownloadSnapshot(snap)}
                        className="h-8 px-3 rounded-lg border border-[#CBD5D0] bg-white hover:bg-[#F6F8F7] text-[#111815] text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Download className="w-3.5 h-3.5 text-[#0B4F35]" />
                        Unduh JSON
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setRestoreSnapshotTarget(snap);
                          setSnapshotRestorePassword('');
                          setSnapshotRestoreConfirm('');
                        }}
                        className="h-8 px-3 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Pulihkan
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {restoreSnapshotTarget && (
              <div className="p-4 rounded-xl border border-amber-300 bg-amber-50/80 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[#111815]">
                      Pulihkan dari Snapshot #{restoreSnapshotTarget.id} ({restoreSnapshotTarget.note})
                    </p>
                    <p className="text-[11px] text-[#55665F] mt-0.5">
                      Checksum SHA-256 akan diverifikasi otomatis sebelum pemulihan dijalankan.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRestoreSnapshotTarget(null)}
                    className="text-xs text-[#55665F] underline"
                  >
                    Batal
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="password"
                    value={snapshotRestorePassword}
                    onChange={(e) => setSnapshotRestorePassword(e.target.value)}
                    placeholder="Kata sandi Admin Anda"
                    className="h-10 px-3 rounded-lg border border-amber-300 bg-white text-xs"
                  />
                  <input
                    type="text"
                    value={snapshotRestoreConfirm}
                    onChange={(e) => setSnapshotRestoreConfirm(e.target.value)}
                    placeholder="Ketik PULIHKAN_DATA"
                    className="h-10 px-3 rounded-lg border border-amber-300 bg-white text-xs font-mono-num"
                  />
                </div>
                <button
                  type="button"
                  disabled={
                    busy ||
                    snapshotRestoreConfirm.trim() !== 'PULIHKAN_DATA' ||
                    !snapshotRestorePassword
                  }
                  onClick={handleExecuteSnapshotRestore}
                  className="w-full h-10 px-4 rounded-lg bg-[#0B4F35] text-white text-xs font-semibold disabled:opacity-50"
                >
                  Verifikasi Sandi & Pulihkan Snapshot #{restoreSnapshotTarget.id}
                </button>
              </div>
            )}
          </div>

          {/* Backup History Log */}
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 space-y-3">
            <h4 className="text-sm font-bold text-[#111815]">
              Riwayat Backup & Pemulihan Database
            </h4>
            {backupHistory.length === 0 ? (
              <p className="text-xs text-[#55665F]">
                Belum ada riwayat unduhan backup atau pemulihan yang tercatat.
              </p>
            ) : (
              <div className="divide-y divide-[#EEF2F0] border border-[#E2E8E5] rounded-xl overflow-hidden">
                {backupHistory.slice(0, 10).map((b) => (
                  <div
                    key={b.id}
                    className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs bg-white"
                  >
                    <div>
                      <span className="font-semibold text-[#111815]">{b.note || b.type}</span>
                      <p className="text-[11px] text-[#55665F]">
                        Oleh {b.actorName} · Skema v{b.schemaVersion} · SHA:{' '}
                        <span className="font-mono-num">
                          {b.checksumShort || b.checksum?.slice(0, 12) || '-'}
                        </span>{' '}
                        · {b.counts.students} santri, {b.counts.grades} nilai
                      </p>
                    </div>
                    <span className="text-[11px] font-mono-num text-[#55665F]">
                      {new Date(b.createdAt).toLocaleString('id-ID')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: PENGATURAN AKUN ADMINISTRATOR */}
      {tab === 'account' && (
        <div className="space-y-5">
          {accountStatus?.initialAdminPasswordStillInEnv && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs text-amber-900 space-y-1">
                <p className="font-bold">
                  Pengingat Keamanan: Hapus Variabel Lingkungan INITIAL_ADMIN_PASSWORD
                </p>
                <p>
                  Akun Administrator resmi sudah aktif dan proses pembuatan akun otomatis telah
                  dikunci. Demi keamanan produksi, hapus variabel{' '}
                  <code className="px-1.5 py-0.5 rounded bg-amber-100 font-mono-num">
                    INITIAL_ADMIN_PASSWORD
                  </code>{' '}
                  dari Vercel Environment Variables atau pengaturan server jika sudah tidak
                  dibutuhkan.
                </p>
              </div>
            </div>
          )}

          {accountStatus?.bootstrapCompleted && (
            <div className="p-4 rounded-2xl bg-[#EBF4F0] border border-[#0B4F35]/20 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#0B4F35] shrink-0 mt-0.5" />
              <div className="text-xs text-[#0B4F35]">
                <p className="font-bold">Perlindungan Pembaruan Aktif</p>
                <p className="mt-0.5">
                  Pembuatan akun Administrator awal telah selesai dan dinonaktifkan otomatis.
                  Pembaruan aplikasi maupun deploy ulang tidak akan mereset kata sandi atau membuat
                  akun ganda.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Form Ubah Nama & Email Login */}
            <form
              onSubmit={handleUpdateAccount}
              className="bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#EBF4F0] text-[#0B4F35] flex items-center justify-center">
                  <Mail className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-[#111815]">Identitas & Email Login</h3>
                  <p className="text-xs text-[#55665F]">
                    Perbarui nama tampilan atau alamat email login Administrator Anda.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Nama Administrator
                  </label>
                  <input
                    type="text"
                    required
                    value={accountName}
                    onChange={(e) => setAccountName(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Email Login Administrator
                  </label>
                  <input
                    type="email"
                    required
                    value={accountEmail}
                    onChange={(e) => setAccountEmail(e.target.value)}
                    placeholder="Masukkan email resmi administrator"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                  />
                </div>

                {session?.username && (
                  <p className="text-[11px] text-[#55665F]">
                    Username akun saat ini:{' '}
                    <span className="font-mono-num font-semibold text-[#111815]">
                      {session.username}
                    </span>
                  </p>
                )}

                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Kata Sandi Saat Ini{' '}
                    <span className="font-normal text-[#55665F]">(wajib jika mengganti email)</span>
                  </label>
                  <input
                    type={showAccountPass ? 'text' : 'password'}
                    value={accountCurrentPassword}
                    onChange={(e) => setAccountCurrentPassword(e.target.value)}
                    placeholder="Masukkan kata sandi saat ini"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={accountBusy}
                className="w-full sm:w-auto h-11 px-5 rounded-xl bg-[#0B4F35] hover:bg-[#083B28] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                {accountBusy ? 'Menyimpan...' : 'Simpan Identitas & Email'}
              </button>
            </form>

            {/* Form Ubah Kata Sandi */}
            <form
              onSubmit={handleChangeOwnPassword}
              className="bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#EBF4F0] text-[#0B4F35] flex items-center justify-center">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-[#111815]">Ganti Kata Sandi</h3>
                    <p className="text-xs text-[#55665F]">
                      Gunakan kombinasi huruf dan angka minimal 8 karakter.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAccountPass((v) => !v)}
                  className="h-8 px-2.5 rounded-lg border border-[#E2E8E5] text-[11px] font-semibold text-[#55665F] hover:text-[#111815] inline-flex items-center gap-1"
                >
                  {showAccountPass ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  {showAccountPass ? 'Sembunyikan' : 'Tampilkan'}
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Kata Sandi Lama
                  </label>
                  <input
                    type={showAccountPass ? 'text' : 'password'}
                    required
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    placeholder="Masukkan kata sandi lama"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Kata Sandi Baru (minimal 8 karakter)
                  </label>
                  <input
                    type={showAccountPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Masukkan kata sandi baru"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Ulangi Kata Sandi Baru
                  </label>
                  <input
                    type={showAccountPass ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    placeholder="Ulangi kata sandi baru"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={accountBusy}
                className="w-full sm:w-auto h-11 px-5 rounded-xl bg-[#0B4F35] hover:bg-[#083B28] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <KeyRound className="w-4 h-4" />
                {accountBusy ? 'Memperbarui...' : 'Perbarui Kata Sandi'}
              </button>
            </form>
          </div>

          {/* Regenerasi Pengurus Shortcut */}
          <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h4 className="text-sm font-bold text-[#111815]">
                Regenerasi Pengurus & Manajemen Administrator
              </h4>
              <p className="text-xs text-[#55665F]">
                Tambah administrator baru atau nonaktifkan administrator lama. Administrator aktif
                terakhir selalu dilindungi agar tidak terhapus.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAdvancedTabs(true);
                setTab('governance');
              }}
              className="h-10 px-4 rounded-xl border border-[#0B4F35] bg-[#EBF4F0] text-[#0B4F35] hover:bg-[#0B4F35] hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
            >
              <ShieldCheck className="w-4 h-4" />
              Buka Kelola Admin
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
