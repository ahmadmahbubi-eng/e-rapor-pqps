import React, { useEffect, useState } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import type { AdminAccountDTO } from '../shared/types.ts';
import {
  AlertTriangle,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';

interface SettingsGovernancePanelProps {
  currentProfileId: number;
  onNotify: (type: 'success' | 'error', text: string) => void;
  onDataMutated: () => void;
}

export const SettingsGovernancePanel: React.FC<SettingsGovernancePanelProps> = ({
  currentProfileId,
  onNotify,
  onDataMutated,
}) => {
  const [accounts, setAccounts] = useState<AdminAccountDTO[]>([]);
  const [activeSuperAdmins, setActiveSuperAdmins] = useState<number>(0);
  const [recommendedMin, setRecommendedMin] = useState<number>(2);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  // Create modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    fullName: '',
    username: '',
    email: '',
    phone: '',
    password: '',
    role: 'super_admin' as 'admin' | 'super_admin',
    currentPassword: '',
    reason: '',
  });

  // Action modal (deactivate / activate / resetPassword)
  const [actionModal, setActionModal] = useState<{
    account: AdminAccountDTO;
    kind: 'promote' | 'demote' | 'deactivate' | 'activate' | 'reset_password';
  } | null>(null);
  const [actionPassword, setActionPassword] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [actionNewPass, setActionNewPass] = useState('');

  const loadAdmins = async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        accounts?: AdminAccountDTO[];
        admins?: AdminAccountDTO[];
        activeSuperAdmins?: number;
        activeSuperAdminCount?: number;
        recommendedMinSuperAdmins?: number;
        recommendedMinimum?: number;
      }>('/super-admin/admins');
      setAccounts(res.accounts || res.admins || []);
      setActiveSuperAdmins(res.activeSuperAdmins ?? res.activeSuperAdminCount ?? 0);
      setRecommendedMin(res.recommendedMinSuperAdmins || res.recommendedMinimum || 2);
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiError ? err.message : 'Gagal memuat daftar Admin Pondok.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAdmins();
  }, []);

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiRequest('/super-admin/admins', {
        method: 'POST',
        body: { ...createForm, role: 'super_admin', roleLevel: 'super_admin' },
      });
      onNotify('success', `Akun Admin Pondok (${createForm.fullName}) berhasil dibuat.`);
      setCreateOpen(false);
      setCreateForm({
        fullName: '',
        username: '',
        email: '',
        phone: '',
        password: '',
        role: 'super_admin',
        currentPassword: '',
        reason: '',
      });
      await loadAdmins();
      onDataMutated();
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'Gagal menambahkan akun Admin.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actionModal) return;
    setBusy(true);
    try {
      const body: Record<string, unknown> = {
        currentPassword: actionPassword,
        reason: actionReason.trim(),
      };
      if (actionModal.kind === 'promote') body.makeSuperAdmin = true;
      if (actionModal.kind === 'demote') body.makeSuperAdmin = false;
      if (actionModal.kind === 'deactivate') body.isActive = false;
      if (actionModal.kind === 'activate') body.isActive = true;
      if (actionModal.kind === 'reset_password') body.newPassword = actionNewPass;

      await apiRequest(`/super-admin/admins/${actionModal.account.profileId}`, {
        method: 'PATCH',
        body,
      });
      onNotify('success', `Perubahan akun ${actionModal.account.fullName} berhasil disimpan dan dicatat.`);
      setActionModal(null);
      setActionPassword('');
      setActionReason('');
      setActionNewPass('');
      await loadAdmins();
      onDataMutated();
    } catch (err) {
      onNotify('error', err instanceof ApiError ? err.message : 'Gagal memperbarui akun Admin.');
    } finally {
      setBusy(false);
    }
  };

  const activeAdminCount = accounts.filter((a) => a.isActive).length;

  return (
    <div className="space-y-5">
      {/* Governance Header & Continuity Warning */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#0B4F35]" />
              <h3 className="text-base font-bold font-display text-[#111815]">
                Kelola Akun Admin Pondok (Estafet Lintas Generasi)
              </h3>
            </div>
            <p className="text-xs text-[#55665F] mt-1 max-w-2xl leading-relaxed">
              Setiap Admin Pondok memegang kendali penuh atas seluruh data santri, guru, nilai,
              rapor, backup, dan pengaturan aplikasi. Sistem melindungi agar akun Admin aktif
              terakhir tidak dapat dinonaktifkan.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={loadAdmins}
              className="h-10 px-3 rounded-xl border border-[#CBD5D0] text-xs font-semibold text-[#111815] flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Segarkan
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Tambah Admin Pondok
            </button>
          </div>
        </div>

        {/* Recommended Minimum Admin Alert */}
        <div
          className={`p-4 rounded-xl border flex items-start gap-3 ${
            activeAdminCount < recommendedMin
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-[#EBF4F0] border-[#0B4F35]/25 text-[#0B4F35]'
          }`}
        >
          {activeAdminCount < recommendedMin ? (
            <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
          ) : (
            <ShieldCheck className="w-5 h-5 text-[#0B4F35] shrink-0 mt-0.5" />
          )}
          <div className="text-xs leading-relaxed">
            <p className="font-bold">
              Admin Aktif Saat Ini: {activeAdminCount} akun (Disarankan minimal {recommendedMin}{' '}
              akun)
            </p>
            <p className="mt-0.5 opacity-90">
              {activeAdminCount < recommendedMin
                ? 'Tambahkan minimal 1 akun Admin cadangan (misalnya Pimpinan Pondok & Kepala Bagian Akademik) agar pondok tidak pernah kehilangan akses saat pengurus berganti. Sistem mengunci penonaktifan Admin aktif terakhir.'
                : 'Kesiapan estafet kepengurusan sudah baik. Sistem tetap mengunci penonaktifan Admin aktif terakhir.'}
            </p>
          </div>
        </div>

        {/* Account List */}
        <div className="divide-y divide-[#EEF2F0] border border-[#E2E8E5] rounded-xl overflow-hidden">
          {accounts.length === 0 ? (
            <p className="p-6 text-center text-xs text-[#55665F]">
              {loading ? 'Memuat daftar Admin...' : 'Belum ada akun Admin terdaftar.'}
            </p>
          ) : (
            accounts.map((acc) => {
              const isSelf = acc.profileId === currentProfileId;
              const isSuper = acc.roles.includes('super_admin');
              const isLastAdmin = acc.isActive && (activeAdminCount <= 1 || (isSuper && activeSuperAdmins <= 1));
              return (
                <div
                  key={acc.profileId}
                  className="p-4 bg-white flex flex-col md:flex-row md:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[#111815]">{acc.fullName}</span>
                      <span className="px-2 py-0.5 rounded-md bg-[#0B4F35] text-white text-[11px] font-semibold">
                        Admin Pondok
                      </span>
                      {!acc.isActive && (
                        <span className="px-2 py-0.5 rounded-md bg-red-50 border border-red-200 text-red-700 text-[11px] font-semibold">
                          Nonaktif
                        </span>
                      )}
                      {isSelf && (
                        <span className="text-[11px] font-medium text-[#55665F]">(Akun Anda)</span>
                      )}
                    </div>
                    <p className="text-xs text-[#55665F]">
                      Username: <strong className="font-mono-num text-[#111815]">{acc.username || '-'}</strong>
                      {acc.email ? ` · ${acc.email}` : ''}
                      {acc.phone ? ` · ${acc.phone}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActionPassword('');
                        setActionReason('');
                        setActionNewPass('');
                        setActionModal({ account: acc, kind: 'reset_password' });
                      }}
                      className="h-9 px-3 rounded-lg border border-[#CBD5D0] text-[#111815] text-xs font-semibold hover:bg-[#F6F8F7] flex items-center gap-1"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Reset Sandi
                    </button>

                    {acc.isActive ? (
                      <button
                        type="button"
                        disabled={isLastAdmin || isSelf}
                        title={
                          isLastAdmin
                            ? 'Admin Pondok terakhir tidak dapat dinonaktifkan'
                            : isSelf
                            ? 'Tidak dapat menonaktifkan akun sendiri saat sedang digunakan'
                            : 'Nonaktifkan akun ini'
                        }
                        onClick={() => {
                          setActionPassword('');
                          setActionReason('');
                          setActionModal({ account: acc, kind: 'deactivate' });
                        }}
                        className="h-9 px-3 rounded-lg border border-red-200 text-red-700 text-xs font-semibold hover:bg-red-50 disabled:opacity-45 disabled:cursor-not-allowed flex items-center gap-1"
                      >
                        <UserX className="w-3.5 h-3.5" />
                        Nonaktifkan
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setActionPassword('');
                          setActionReason('');
                          setActionModal({ account: acc, kind: 'activate' });
                        }}
                        className="h-9 px-3 rounded-lg border border-[#0B4F35] text-[#0B4F35] text-xs font-semibold hover:bg-[#EBF4F0] flex items-center gap-1"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        Aktifkan Kembali
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Create Admin / Super Admin Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-md max-h-[92vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-[#E2E8E5] flex items-center justify-between">
              <h4 className="text-base font-bold font-display text-[#111815]">
                Tambah Akun Admin Pondok
              </h4>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreateAdmin} className="p-6 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Nama Lengkap Admin
                </label>
                <input
                  type="text"
                  required
                  value={createForm.fullName}
                  onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })}
                  className="w-full h-10 px-3 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Username Login
                  </label>
                  <input
                    type="text"
                    required
                    value={createForm.username}
                    onChange={(e) => setCreateForm({ ...createForm, username: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Kata Sandi Awal
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={createForm.password}
                    onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Email (Opsional)
                  </label>
                  <input
                    type="email"
                    value={createForm.email}
                    onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    WhatsApp / Telepon
                  </label>
                  <input
                    type="text"
                    value={createForm.phone}
                    onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                    className="w-full h-10 px-3 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 space-y-2.5">
                <p className="text-xs font-bold text-amber-900">
                  Verifikasi Keamanan Penambahan Admin Pondok
                </p>
                <div>
                  <label className="block text-[11px] font-semibold text-amber-950 mb-1">
                    Kata Sandi Admin Anda Saat Ini
                  </label>
                  <input
                    type="password"
                    required
                    value={createForm.currentPassword}
                    onChange={(e) =>
                      setCreateForm({ ...createForm, currentPassword: e.target.value })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-amber-300 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-amber-950 mb-1">
                    Alasan Penambahan (Tercatat di Audit Log)
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Contoh: Penambahan Admin cadangan periode 2025/2026"
                    value={createForm.reason}
                    onChange={(e) => setCreateForm({ ...createForm, reason: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-amber-300 bg-white text-xs"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 px-5 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold disabled:opacity-60"
                >
                  {busy ? 'Menyimpan...' : 'Simpan Pengelola'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sensitive Action Confirmation Modal */}
      {actionModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-md">
            <div className="px-6 py-4 border-b border-[#E2E8E5] flex items-center justify-between">
              <h4 className="text-base font-bold font-display text-[#111815]">
                {actionModal.kind === 'deactivate'
                  ? 'Nonaktifkan Akun Admin'
                  : actionModal.kind === 'activate'
                  ? 'Aktifkan Kembali Akun Admin'
                  : 'Reset Kata Sandi Admin'}
              </h4>
              <button
                type="button"
                onClick={() => setActionModal(null)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#55665F]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitAction} className="p-6 space-y-3.5">
              <p className="text-xs text-[#55665F] leading-relaxed">
                Akun sasaran: <strong className="text-[#111815]">{actionModal.account.fullName}</strong>{' '}
                (<span className="font-mono-num">{actionModal.account.username}</span>). Semua perubahan
                dicatat permanen dalam Audit Log.
              </p>

              {actionModal.kind === 'reset_password' && (
                <div>
                  <label className="block text-xs font-semibold text-[#111815] mb-1">
                    Kata Sandi Baru (minimal 6 karakter)
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={actionNewPass}
                    onChange={(e) => setActionNewPass(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Masukkan Ulang Kata Sandi Admin Anda
                </label>
                <input
                  type="password"
                  required
                  value={actionPassword}
                  onChange={(e) => setActionPassword(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#CBD5D0] text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#111815] mb-1">
                  Alasan Perubahan (Wajib untuk catatan serah terima)
                </label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Estafet kepengurusan tahun ajaran baru"
                  value={actionReason}
                  onChange={(e) => setActionReason(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-[#CBD5D0] text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActionModal(null)}
                  className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="h-10 px-5 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold disabled:opacity-60"
                >
                  {busy ? 'Memproses...' : 'Konfirmasi & Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
