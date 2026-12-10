import React, { useRef, useState } from 'react';
import { CheckCircle2, FileSpreadsheet, Upload, X } from 'lucide-react';

interface ExcelDropzoneProps {
  selectedFileName: string;
  selectedFileSize?: number;
  rowCount?: number;
  disabled?: boolean;
  helperText?: string;
  onFileSelected: (file: File) => void;
  onClear?: () => void;
}

function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ExcelDropzone: React.FC<ExcelDropzoneProps> = ({
  selectedFileName,
  selectedFileSize,
  rowCount,
  disabled,
  helperText = 'Format yang didukung: .xlsx atau .xls (maksimal 5 MB).',
  onFileSelected,
  onClear,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    onFileSelected(file);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (disabled) return;
        handleFiles(e.dataTransfer.files);
      }}
      className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
        dragging
          ? 'border-[#0B4F35] bg-[#EBF4F0]'
          : selectedFileName
          ? 'border-[#0B4F35]/50 bg-[#F4FAF7]'
          : 'border-[#CBD5D0] bg-[#FAFBF9] hover:border-[#0B4F35]/60'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
        disabled={disabled}
        onChange={(e) => {
          handleFiles(e.target.files);
          e.target.value = '';
        }}
        className="sr-only"
      />

      {selectedFileName ? (
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-white border border-[#0B4F35]/30 text-left max-w-full">
            <CheckCircle2 className="w-5 h-5 text-[#0B4F35] shrink-0" />
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-bold text-[#111815] truncate max-w-[240px] sm:max-w-[360px]">
                {selectedFileName}
              </p>
              <p className="text-[11px] text-[#55665F]">
                {selectedFileSize ? `${formatSize(selectedFileSize)}` : 'File Excel siap diproses'}
                {typeof rowCount === 'number' ? ` · ${rowCount} baris terdeteksi` : ''}
              </p>
            </div>
            {onClear && (
              <button
                type="button"
                onClick={onClear}
                title="Hapus pilihan file"
                className="p-1.5 rounded-lg text-[#55665F] hover:bg-red-50 hover:text-red-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
          <div>
            <button
              type="button"
              disabled={disabled}
              onClick={() => inputRef.current?.click()}
              className="h-10 px-4 rounded-xl border border-[#0B4F35] bg-white text-[#0B4F35] text-xs font-bold hover:bg-[#EBF4F0] inline-flex items-center gap-2 disabled:opacity-50"
            >
              <Upload className="w-4 h-4" />
              Ganti File Excel Lain
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#EBF4F0] text-[#0B4F35] flex items-center justify-center mx-auto">
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <p className="text-sm font-bold text-[#111815]">
              Unggah File Excel Anda di Sini
            </p>
            <p className="text-xs text-[#55665F]">
              Seret dan lepas file Excel ke kotak ini (laptop) atau tekan tombol hijau di bawah (HP/laptop).
            </p>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="h-11 px-6 rounded-xl bg-[#0B4F35] hover:bg-[#073825] text-white text-sm font-bold tracking-wide inline-flex items-center justify-center gap-2 shadow-sm disabled:opacity-50"
          >
            <Upload className="w-4 h-4" />
            PILIH FILE EXCEL
          </button>
          <p className="text-[11px] text-[#64746D]">{helperText}</p>
        </div>
      )}
    </div>
  );
};
