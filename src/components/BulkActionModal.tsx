import React, { useState } from 'react';
import type { BulkDeletePreviewDTO } from '../shared/types.ts';
import { AlertTriangle, Archive, ShieldAlert, Trash2, X } from 'lucide-react';

interface BulkActionModalProps {
  open: boolean;
  mode: 'delete' | 'archive';
  title: string;
  preview: BulkDeletePreviewDTO | null;
  loadingPreview: boolean;
  submitting: boolean;
  error: string;
  onClose: () => void;
  onConfirmArchive: () => void;
  onConfirmDelete: (params: { confirmPhrase: string; currentPassword: string }) => void;
}

export const BulkActionModal: React.FC<BulkActionModalProps> = ({
  open,
  mode,
  title,
  preview,
  loadingPreview,
  submitting,
  error,
  onClose,
  onConfirmArchive,
  onConfirmDelete,
}) => {
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');

  if (!open) return null;

  const isDelete = mode === 'delete';
  const canSubmitDelete =
    confirmPhrase.trim() === 'HAPUS DATA' && currentPassword.trim().length > 0 && !submitting;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
      <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-xl">
        <div
          className={`px-5 py-4 border-b flex items-center justify-between ${
            isDelete ? 'bg-red-50 border-red-200' : 'bg-amber-50 border-amber-200'
          }`}
        >
          <div className="flex items-center gap-2.5">
            {isDelete ? (
              <ShieldAlert className="w-5 h-5 text-red-700 shrink-0" />
            ) : (
              <Archive className="w-5 h-5 text-amber-800 shrink-0" />
            )}
            <h3
              className={`text-sm sm:text-base font-bold font-display ${
                isDelete ? 'text-red-900' : 'text-amber-950'
              }`}
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#55665F] hover:bg-white/60"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {loadingPreview ? (
            <div className="py-10 text-center text-xs text-[#55665F] flex flex-col items-center gap-2">
              <div className="w-6 h-6 rounded-full border-2 border-[#0B4F35] border-t-transparent animate-spin" />
              Menghitung jumlah data & dampak keamanan...
            </div>
          ) : !preview ? (
            <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs">
              {error || 'Gagal memuat pratinjau dampak data.'}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="p-3 rounded-xl border border-[#E2E8E5] bg-[#FAFBF9]">
                  <p className="text-[11px] text-[#55665F]">Total Terpilih</p>
                  <p className="text-xl font-bold text-[#111815]">{preview.totalMatched}</p>
                </div>
                {isDelete ? (
                  <>
                    <div className="p-3 rounded-xl border border-red-200 bg-red-50/70">
                      <p className="text-[11px] text-red-700">Dihapus Permanen</p>
                      <p className="text-xl font-bold text-red-800">{preview.safeToDeleteCount}</p>
                      <p className="text-[10px] text-red-700">Belum ada riwayat nilai</p>
                    </div>
                    <div className="p-3 rounded-xl border border-amber-200 bg-amber-50/70 col-span-2 sm:col-span-1">
                      <p className="text-[11px] text-amber-800">Diarsipkan Aman</p>
                      <p className="text-xl font-bold text-amber-900">{preview.protectedCount}</p>
                      <p className="text-[10px] text-amber-800">Punya nilai / rapor</p>
                    </div>
                  </>
                ) : (
                  <div className="p-3 rounded-xl border border-emerald-200 bg-[#EBF4F0] col-span-1 sm:col-span-2">
                    <p className="text-[11px] text-[#0B4F35]">Keamanan Riwayat</p>
                    <p className="text-xs font-semibold text-[#0B4F35] mt-1">
                      Seluruh nilai, rapor final, dan riwayat akademik tetap tersimpan utuh.
                    </p>
                  </div>
                )}
              </div>

              {isDelete && (
                <div className="p-3.5 rounded-xl bg-[#EBF4F0] border border-[#0B4F35]/20 text-xs text-[#0B4F35] space-y-1">
                  <p className="font-bold">Perlindungan Otomatis E-RAPOR PQPS:</p>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    <li>
                      Sistem otomatis membuat <strong>cadangan penuh JSON</strong> sebelum menghapus.
                      Jika cadangan gagal, penghapusan dibatalkan.
                    </li>
                    {preview.protectedCount > 0 && (
                      <li>
                        <strong>{preview.protectedCount} data</strong> memiliki riwayat nilai/rapor
                        {preview.finalizedReportCount > 0
                          ? ` (termasuk ${preview.finalizedReportCount} rapor final)`
                          : ''}{' '}
                        sehingga <strong>otomatis diarsipkan</strong>, bukan dihapus permanen.
                      </li>
                    )}
                    {preview.entity === 'teachers' && (
                      <li>
                        Akun <strong>Administrator Pondok</strong> tidak akan pernah terpengaruh
                        {preview.excludedAdminCount
                          ? ` (${preview.excludedAdminCount} akun Admin dikecualikan otomatis)`
                          : ''}
                        .
                      </li>
                    )}
                  </ul>
                </div>
              )}

              {preview.sampleItems.length > 0 && (
                <div className="border border-[#E2E8E5] rounded-xl overflow-hidden">
                  <div className="px-3 py-2 bg-[#F6F8F7] border-b border-[#E2E8E5] text-[11px] font-bold text-[#55665F]">
                    Contoh Data Terdampak (menampilkan maks. {preview.sampleItems.length} dari{' '}
                    {preview.totalMatched})
                  </div>
                  <div className="max-h-36 overflow-y-auto divide-y divide-[#F0F3F1] text-xs">
                    {preview.sampleItems.map((item) => (
                      <div key={item.id} className="px-3 py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-[#111815] truncate">{item.label}</p>
                          {item.sublabel && (
                            <p className="text-[11px] text-[#55665F] truncate">{item.sublabel}</p>
                          )}
                        </div>
                        <span
                          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0 ${
                            item.protected
                              ? 'bg-amber-100 text-amber-900'
                              : isDelete
                              ? 'bg-red-100 text-red-800'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {item.protected ? 'Diarsipkan' : isDelete ? 'Dihapus' : 'Diarsipkan'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-medium flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              {isDelete && preview.totalMatched > 0 && (
                <div className="space-y-3 pt-1">
                  <div>
                    <label className="block text-xs font-bold text-[#111815] mb-1">
                      Ketik <span className="font-mono text-red-700">HAPUS DATA</span> untuk
                      konfirmasi:
                    </label>
                    <input
                      type="text"
                      value={confirmPhrase}
                      onChange={(e) => setConfirmPhrase(e.target.value)}
                      placeholder="HAPUS DATA"
                      className="w-full h-10 px-3 rounded-xl border border-[#CBD5D0] text-sm font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-[#111815] mb-1">
                      Kata Sandi Admin (verifikasi keamanan):
                    </label>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="Masukkan kata sandi Admin Anda"
                      autoComplete="current-password"
                      className="w-full h-10 px-3 rounded-xl border border-[#CBD5D0] text-sm"
                    />
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-[#E2E8E5] bg-[#FAFBF9] flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="h-10 px-4 rounded-xl border border-[#CBD5D0] bg-white text-xs sm:text-sm font-semibold text-[#111815]"
          >
            Batal
          </button>
          {isDelete ? (
            <button
              type="button"
              disabled={!preview || preview.totalMatched === 0 || !canSubmitDelete}
              onClick={() =>
                onConfirmDelete({
                  confirmPhrase: confirmPhrase.trim(),
                  currentPassword,
                })
              }
              className="h-10 px-5 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Trash2 className="w-4 h-4" />
              {submitting ? 'Membuat Cadangan & Memproses...' : 'Konfirmasi Hapus Massal'}
            </button>
          ) : (
            <button
              type="button"
              disabled={!preview || preview.totalMatched === 0 || submitting}
              onClick={onConfirmArchive}
              className="h-10 px-5 rounded-xl bg-amber-700 hover:bg-amber-800 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Archive className="w-4 h-4" />
              {submitting ? 'Mengarsipkan...' : `Arsipkan ${preview?.totalMatched || 0} Data`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
