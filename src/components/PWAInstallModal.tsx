import React, { useState } from 'react';
import { Download, Laptop, Monitor, Smartphone, Tablet, X } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall.ts';

interface PWAInstallModalProps {
  open: boolean;
  onClose: () => void;
}

export const PWAInstallModal: React.FC<PWAInstallModalProps> = ({ open, onClose }) => {
  const { isInstallable, isInstalled, install } = usePWAInstall();
  const [tab, setTab] = useState<'android' | 'ios' | 'windows' | 'mac'>('android');
  const [installing, setInstalling] = useState(false);

  if (!open) return null;

  const handleInstallNow = async () => {
    setInstalling(true);
    try {
      await install();
    } finally {
      setInstalling(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
          <div>
            <h3 className="text-lg font-bold font-display text-[#111815]">
              Instal Aplikasi E-RAPOR PQPS
            </h3>
            <p className="text-xs text-[#55665F] mt-0.5">
              Bisa dipasang di HP & Laptop tanpa Play Store atau App Store
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-xl flex items-center justify-center text-[#55665F] hover:bg-[#F6F8F7]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {isInstalled ? (
            <div className="p-4 rounded-xl bg-[#EBF4F0] text-[#0B4F35] text-sm font-medium">
              Alhamdulillah, E-RAPOR PQPS sudah terpasang dan berjalan dalam mode aplikasi di perangkat ini.
            </div>
          ) : isInstallable ? (
            <div className="p-4 rounded-xl bg-[#EBF4F0] border border-[#0B4F35]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-[#0B4F35]">
                  Browser Anda mendukung instalasi langsung
                </p>
                <p className="text-xs text-[#55665F] mt-0.5">
                  Klik tombol di samping untuk menambahkan ikon E-RAPOR PQPS ke layar utama.
                </p>
              </div>
              <button
                type="button"
                disabled={installing}
                onClick={handleInstallNow}
                className="h-11 px-4 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825] flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" />
                {installing ? 'Memasang...' : 'Instal Sekarang'}
              </button>
            </div>
          ) : null}

          <div>
            <p className="text-xs font-semibold text-[#55665F] mb-2.5">
              Pilih perangkat untuk panduan langkah demi langkah:
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-1 bg-[#F6F8F7] rounded-xl border border-[#E2E8E5]">
              {(
                [
                  { id: 'android', label: 'Android', icon: Smartphone },
                  { id: 'ios', label: 'iPhone / iPad', icon: Tablet },
                  { id: 'windows', label: 'Windows', icon: Monitor },
                  { id: 'mac', label: 'MacBook', icon: Laptop },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTab(item.id)}
                    className={`h-10 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white text-[#0B4F35] shadow-sm'
                        : 'text-[#55665F] hover:text-[#111815]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-[#F6F8F7] rounded-xl p-4 border border-[#E2E8E5] text-sm text-[#111815] space-y-2.5">
            {tab === 'android' && (
              <>
                <p className="font-semibold text-[#0B4F35]">Cara Instal di HP Android (Google Chrome)</p>
                <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-[#374740]">
                  <li>Buka alamat E-RAPOR PQPS menggunakan browser <strong>Google Chrome</strong>.</li>
                  <li>Ketuk ikon titik tiga (<strong>⋮</strong>) di pojok kanan atas browser.</li>
                  <li>Pilih menu <strong>Instal aplikasi</strong> atau <strong>Tambahkan ke layar utama</strong>.</li>
                  <li>Ketuk <strong>Instal</strong> dan tunggu beberapa detik hingga ikon muncul di layar utama HP Anda.</li>
                </ol>
              </>
            )}

            {tab === 'ios' && (
              <>
                <p className="font-semibold text-[#0B4F35]">Cara Pasang di iPhone & iPad (Safari)</p>
                <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-[#374740]">
                  <li>Buka alamat E-RAPOR PQPS menggunakan browser <strong>Safari</strong>.</li>
                  <li>Ketuk tombol <strong>Bagikan (Share)</strong> berbentuk kotak dengan panah ke atas di bagian bawah layar.</li>
                  <li>Gulir ke bawah lalu ketuk <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.</li>
                  <li>Ketuk <strong>Tambah (Add)</strong> di pojok kanan atas. Ikon E-RAPOR PQPS langsung siap digunakan.</li>
                </ol>
              </>
            )}

            {tab === 'windows' && (
              <>
                <p className="font-semibold text-[#0B4F35]">Cara Instal di Laptop Windows (Chrome / Edge)</p>
                <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-[#374740]">
                  <li>Buka E-RAPOR PQPS melalui <strong>Google Chrome</strong> atau <strong>Microsoft Edge</strong>.</li>
                  <li>Klik ikon <strong>Instal (layar dengan panah bawah)</strong> di sisi kanan bilah alamat URL.</li>
                  <li>Klik <strong>Instal</strong> pada kotak konfirmasi.</li>
                  <li>Aplikasi akan muncul di Desktop dan Start Menu layaknya aplikasi native Windows.</li>
                </ol>
              </>
            )}

            {tab === 'mac' && (
              <>
                <p className="font-semibold text-[#0B4F35]">Cara Instal di MacBook (Chrome / Safari macOS)</p>
                <ol className="list-decimal list-inside space-y-1.5 text-xs sm:text-sm text-[#374740]">
                  <li>Di <strong>Chrome</strong>: klik ikon Instal di kanan bilah alamat URL, lalu klik <strong>Instal</strong>.</li>
                  <li>Di <strong>Safari (macOS Sonoma+)</strong>: klik menu <strong>File</strong> → <strong>Add to Dock...</strong> lalu klik <strong>Add</strong>.</li>
                  <li>Ikon E-RAPOR PQPS akan tersedia langsung di Dock MacBook Anda.</li>
                </ol>
              </>
            )}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="h-10 px-5 rounded-xl bg-[#111815] text-white text-sm font-medium hover:bg-[#23302A]"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
