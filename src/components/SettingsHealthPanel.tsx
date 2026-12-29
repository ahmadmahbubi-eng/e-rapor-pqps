import React, { useEffect, useState } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import { APP_VERSION } from '../shared/academic.ts';
import type { SystemHealthDTO } from '../shared/types.ts';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Wifi,
} from 'lucide-react';

interface SettingsHealthPanelProps {
  onNotify: (type: 'success' | 'error', text: string) => void;
}

export const SettingsHealthPanel: React.FC<SettingsHealthPanelProps> = ({ onNotify }) => {
  const [health, setHealth] = useState<SystemHealthDTO | null>(null);
  const [loading, setLoading] = useState(false);

  const checkSystem = async (announce = false) => {
    setLoading(true);
    try {
      const data = await apiRequest<SystemHealthDTO>('/system/health-details');
      setHealth(data);
      if (announce) {
        onNotify('success', 'Pemeriksaan sistem selesai. Seluruh indikator telah diperbarui.');
      }
    } catch (err) {
      onNotify(
        'error',
        err instanceof ApiError ? err.message : 'Gagal memeriksa status kesehatan sistem.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    checkSystem(false);
  }, []);

  const handleDownloadDiagnostics = () => {
    if (!health) return;
    const sanitizedReport = {
      reportType: 'E-RAPOR PQPS Sanitized System Diagnostic Report',
      note: 'Laporan ini otomatis tersanitasi dan tidak berisi kata sandi, kunci rahasia, atau data pribadi santri.',
      generatedAt: new Date().toISOString(),
      ...health,
    };
    const blob = new Blob([JSON.stringify(sanitizedReport, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Diagnostik_ERAPOR_PQPS_v${health.appVersion}_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify('success', 'Laporan diagnostik tersanitasi berhasil diunduh.');
  };

  const statusBadge = (ok: boolean, label: string) => (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-semibold ${
        ok
          ? 'bg-[#EBF4F0] text-[#0B4F35] border border-[#0B4F35]/20'
          : 'bg-amber-50 text-amber-800 border border-amber-300'
      }`}
    >
      {ok ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
      {label}
    </span>
  );

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Activity className="w-5 h-5 text-[#0B4F35]" />
              <h3 className="text-base font-bold font-display text-[#111815]">
                Kesehatan Sistem (v{health?.appVersion || APP_VERSION})
              </h3>
            </div>
            <p className="text-xs text-[#55665F] mt-0.5">
              Pantau koneksi database, layanan API, sinkronisasi realtime, kesiapan akun Admin, dan
              riwayat cadangan terakhir.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => checkSystem(true)}
              className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              {loading ? 'Memeriksa...' : 'Periksa Sistem'}
            </button>
            <button
              type="button"
              disabled={!health}
              onClick={handleDownloadDiagnostics}
              className="h-10 px-4 rounded-xl border border-[#CBD5D0] bg-white text-[#111815] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5 text-[#0B4F35]" />
              Unduh Laporan Diagnostik (Tersanitasi)
            </button>
          </div>
        </div>

        {!health ? (
          <div className="py-10 text-center text-xs text-[#55665F]">
            Memeriksa status layanan sistem...
          </div>
        ) : (
          <>
            {/* Top Status Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl border border-[#E2E8E5] bg-[#FAFBF9] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#111815] flex items-center gap-1.5">
                    <Database className="w-4 h-4 text-[#0B4F35]" /> Database PostgreSQL
                  </span>
                  {statusBadge(
                    health.database.status === 'ok',
                    health.database.status === 'ok' ? 'Terhubung' : 'Terputus'
                  )}
                </div>
                <p className="text-xs text-[#55665F]">
                  Latensi: <strong className="font-mono-num text-[#111815]">{health.database.latencyMs} ms</strong> ·
                  Tabel: <strong className="font-mono-num text-[#111815]">{health.database.tableCount}</strong>
                </p>
              </div>

              <div className="p-4 rounded-xl border border-[#E2E8E5] bg-[#FAFBF9] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#111815] flex items-center gap-1.5">
                    <Wifi className="w-4 h-4 text-[#0B4F35]" /> API & Sinkronisasi
                  </span>
                  {statusBadge(health.api.status === 'ok', 'Aktif')}
                </div>
                <p className="text-xs text-[#55665F]">
                  Versi: <strong className="font-mono-num text-[#111815]">v{health.appVersion}</strong> · Mode:{' '}
                  <strong className="text-[#111815]">
                    {health.sync.mode === 'manual'
                      ? 'Mode Hemat Data (Manual / On-Demand)'
                      : health.sync.mode === 'supabase'
                        ? 'Supabase Realtime'
                        : health.sync.mode === 'websocket'
                          ? 'WebSocket Lokal'
                          : 'Polling Terjadwal'}
                  </strong>
                </p>
              </div>

              <div className="p-4 rounded-xl border border-[#E2E8E5] bg-[#FAFBF9] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#111815] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-[#0B4F35]" /> Autentikasi & Tata Kelola
                  </span>
                  {statusBadge(
                    health.auth.activeAdmins >= health.auth.recommendedSuperAdminsMin,
                    health.auth.activeAdmins >= health.auth.recommendedSuperAdminsMin
                      ? 'Siap Estafet'
                      : 'Perlu Cadangan'
                  )}
                </div>
                <p className="text-xs text-[#55665F]">
                  Admin Pondok aktif:{' '}
                  <strong className="font-mono-num text-[#111815]">{health.auth.activeAdmins}</strong> akun
                </p>
              </div>

              <div className="p-4 rounded-xl border border-[#E2E8E5] bg-[#FAFBF9] space-y-2 sm:col-span-2 lg:col-span-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#111815] flex items-center gap-1.5">
                    <HardDrive className="w-4 h-4 text-[#0B4F35]" /> Penyimpanan Aset & Backup Terakhir
                  </span>
                  <span className="text-[11px] font-mono-num text-[#55665F]">
                    Diperiksa: {new Date(health.checkedAt).toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-[#55665F]">
                  <p>
                    Mode Aset: <strong className="text-[#111815]">{health.storage.mode}</strong>
                  </p>
                  <p>
                    Riwayat Backup:{' '}
                    <strong className="font-mono-num text-[#111815]">{health.backup.historyCount} catatan</strong>
                  </p>
                  <p>
                    Backup Terakhir:{' '}
                    <strong className="text-[#111815]">
                      {health.backup.lastBackupAt
                        ? new Date(health.backup.lastBackupAt).toLocaleString('id-ID')
                        : 'Belum pernah diunduh'}
                    </strong>
                  </p>
                </div>
                <p className="text-[11px] text-[#55665F]">{health.storage.note}</p>
              </div>
            </div>

            {/* Academic Data Counters */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: 'Santri Aktif', val: health.counts.activeStudents },
                { label: 'Ustadz/ah Aktif', val: health.counts.activeTeachers },
                { label: 'Kelas Aktif', val: health.counts.activeClasses },
                { label: 'Nilai Tersimpan', val: health.counts.totalGrades },
                { label: 'Rapor Tercatat', val: health.counts.totalReports },
                { label: 'Rapor Final', val: health.counts.finalizedReports },
              ].map((m) => (
                <div
                  key={m.label}
                  className="p-3.5 rounded-xl border border-[#E2E8E5] bg-white text-center"
                >
                  <p className="text-[11px] text-[#55665F]">{m.label}</p>
                  <p className="mt-1 text-xl font-bold font-mono-num text-[#111815]">{m.val}</p>
                </div>
              ))}
            </div>

            {/* Recent Safe System Errors */}
            <div className="border border-[#E2E8E5] rounded-xl p-4 bg-[#FAFBF9]">
              <p className="text-xs font-bold text-[#111815] mb-2">
                Ringkasan Error Sistem Terakhir (Tersanitasi)
              </p>
              {health.recentSafeErrors.length === 0 ? (
                <p className="text-xs text-[#0B4F35]">
                  Tidak ada catatan error pada sesi server aktif saat ini.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {health.recentSafeErrors.map((e, i) => (
                    <div key={i} className="text-xs text-red-700 flex justify-between gap-2">
                      <span>
                        [{e.code}] {e.context}
                      </span>
                      <span className="font-mono-num text-[11px] shrink-0">
                        {new Date(e.at).toLocaleTimeString('id-ID')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
