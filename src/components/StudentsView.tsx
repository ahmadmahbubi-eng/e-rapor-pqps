import React, { useEffect, useMemo, useState } from 'react';
import { apiRequest, ApiError } from '../lib/api.ts';
import { downloadStudentTemplateXlsx } from '../lib/excelTemplates.ts';
import {
  exportStudentsToExcel,
  parseExcelForImport,
  type ParsedExcelImportResult,
} from '../lib/excelUtils.ts';
import { formatDecimalID, getStudentNis } from '../shared/academic.ts';
import type { ClassDTO, GenderGroup, StudentDTO } from '../shared/types.ts';
import {
  AlertTriangle,
  Download,
  Edit2,
  FileSpreadsheet,
  History,
  Plus,
  Search,
  Trash2,
  Upload,
  UserX,
  X,
} from 'lucide-react';

interface StudentsViewProps {
  classes: ClassDTO[];
  isAdmin: boolean;
  onDataMutated: () => void;
}

interface StudentHistoryResp {
  enrollments: Array<{
    id: number;
    className: string;
    academicYearName: string;
    pesantrenClass: string;
    status: string;
  }>;
  reports: Array<{
    id: number;
    className: string;
    semesterName: string;
    semesterNumber: number;
    academicYearName: string;
    averageScore: number | null;
    officialRank: number | null;
    totalParticipants: number;
    status: string;
  }>;
}

const EMPTY_FORM = {
  fullName: '',
  nis: '',
  gender: 'L' as GenderGroup,
  birthPlace: '',
  birthDate: '',
  currentClassId: '',
  pesantrenClass: 'IV (Empat)',
  parentName: '',
  parentWhatsapp: '',
  address: '',
  status: 'active' as 'active' | 'inactive' | 'alumni',
  entryYear: String(new Date().getFullYear()),
};

export const StudentsView: React.FC<StudentsViewProps> = ({ classes, isAdmin, onDataMutated }) => {
  const [genderTab, setGenderTab] = useState<GenderGroup>('L');
  const [students, setStudents] = useState<StudentDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('0');
  const [statusFilter, setStatusFilter] = useState('active');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentDTO | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  // History modal
  const [historyStudent, setHistoryStudent] = useState<StudentDTO | null>(null);
  const [historyData, setHistoryData] = useState<StudentHistoryResp | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Flexible Excel import modal
  const [importOpen, setImportOpen] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [parsedExcel, setParsedExcel] = useState<ParsedExcelImportResult | null>(null);
  const [colMap, setColMap] = useState<Record<string, string>>({});
  const [dupMode, setDupMode] = useState<'skip' | 'update'>('skip');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    imported: number;
    updated: number;
    skipped: number;
    failed: number;
    classesCreated?: number;
    errors: Array<{ row: number; message: string }>;
  } | null>(null);

  const genderClasses = useMemo(
    () => classes.filter((c) => (c.genderGroup || 'L') === genderTab),
    [classes, genderTab]
  );

  // Reset class filter when switching gender tabs
  useEffect(() => {
    setClassFilter('0');
  }, [genderTab]);

  const loadStudents = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      qs.set('gender', genderTab);
      if (search.trim()) qs.set('q', search.trim());
      if (classFilter !== '0') qs.set('classId', classFilter);
      qs.set('status', statusFilter);
      const list = await apiRequest<StudentDTO[]>(`/students?${qs.toString()}`);
      setStudents(list);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal memuat data santri.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(loadStudents, 160);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genderTab, search, classFilter, statusFilter]);

  const openAdd = () => {
    setEditingStudent(null);
    setForm({
      ...EMPTY_FORM,
      gender: genderTab,
      currentClassId: genderClasses[0] ? String(genderClasses[0].id) : '',
    });
    setModalOpen(true);
  };

  const openEdit = (st: StudentDTO) => {
    setEditingStudent(st);
    setForm({
      fullName: st.fullName,
      nis: getStudentNis(st),
      gender: st.gender,
      birthPlace: st.birthPlace || '',
      birthDate: st.birthDate || '',
      currentClassId: st.currentClassId ? String(st.currentClassId) : '',
      pesantrenClass: st.pesantrenClass || 'IV (Empat)',
      parentName: st.parentName || '',
      parentWhatsapp: st.parentWhatsapp || '',
      address: st.address || '',
      status: st.status,
      entryYear: String(st.entryYear || new Date().getFullYear()),
    });
    setModalOpen(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBanner(null);
    try {
      const payload = {
        ...form,
        currentClassId: form.currentClassId ? Number(form.currentClassId) : null,
        entryYear: Number(form.entryYear || new Date().getFullYear()),
      };
      if (editingStudent) {
        await apiRequest(`/students/${editingStudent.id}`, { method: 'PUT', body: payload });
        setBanner({ type: 'ok', text: `Data santri ${form.fullName} berhasil diperbarui.` });
      } else {
        await apiRequest('/students', { method: 'POST', body: payload });
        setBanner({ type: 'ok', text: `Santri baru ${form.fullName} berhasil ditambahkan.` });
      }
      setModalOpen(false);
      await loadStudents();
      onDataMutated();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menyimpan data santri.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeactivate = async (st: StudentDTO) => {
    try {
      const nextStatus = st.status === 'active' ? 'inactive' : 'active';
      await apiRequest(`/students/${st.id}`, { method: 'PUT', body: { status: nextStatus } });
      setBanner({
        type: 'ok',
        text: `Status santri ${st.fullName} diubah menjadi ${
          nextStatus === 'active' ? 'Aktif' : 'Nonaktif'
        }.`,
      });
      await loadStudents();
      onDataMutated();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengubah status santri.',
      });
    }
  };

  const handleDelete = async (st: StudentDTO) => {
    try {
      await apiRequest(`/students/${st.id}`, { method: 'DELETE' });
      setBanner({ type: 'ok', text: `Data santri ${st.fullName} berhasil dihapus.` });
      await loadStudents();
      onDataMutated();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal menghapus santri.',
      });
    }
  };

  const openHistory = async (st: StudentDTO) => {
    setHistoryStudent(st);
    setHistoryLoading(true);
    try {
      const res = await apiRequest<StudentHistoryResp>(`/students/${st.id}/history`);
      setHistoryData(res);
    } catch {
      setHistoryData(null);
    } finally {
      setHistoryLoading(false);
    }
  };

  const parseChosenFile = async (file: File, preferredSheet?: string) => {
    const parsed = await parseExcelForImport(file, 'students', preferredSheet);
    setParsedExcel(parsed);
    setColMap(parsed.suggestedMapping);
    setImportResult(null);
  };

  const handleExcelSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      setImportFile(file);
      await parseChosenFile(file);
      setBanner(null);
    } catch (err) {
      setParsedExcel(null);
      setImportResult(null);
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'File Excel tidak valid atau tidak dapat dibaca.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleRunImport = async () => {
    if (!parsedExcel || parsedExcel.rows.length === 0) return;
    setImporting(true);
    try {
      const mapped = parsedExcel.rows.map((r) => ({
        fullName: colMap.fullName ? r[colMap.fullName] : '',
        nis: colMap.nis ? r[colMap.nis] : '',
        gender: colMap.gender ? r[colMap.gender] : genderTab,
        birthPlace: colMap.birthPlace ? r[colMap.birthPlace] : '',
        birthDate: colMap.birthDate ? r[colMap.birthDate] : '',
        className: colMap.className ? r[colMap.className] : '',
        pesantrenClass: colMap.pesantrenClass ? r[colMap.pesantrenClass] : '',
        parentName: colMap.parentName ? r[colMap.parentName] : '',
        parentWhatsapp: colMap.parentWhatsapp ? r[colMap.parentWhatsapp] : '',
        address: colMap.address ? r[colMap.address] : '',
        entryYear: colMap.entryYear ? r[colMap.entryYear] : '',
      }));
      const res = await apiRequest<{
        imported: number;
        updated: number;
        skipped: number;
        failed: number;
        classesCreated?: number;
        errors: Array<{ row: number; message: string }>;
      }>('/students/import', {
        method: 'POST',
        body: { rows: mapped, duplicateMode: dupMode },
      });
      setImportResult(res);
      await loadStudents();
      onDataMutated();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal mengimpor Excel.',
      });
    } finally {
      setImporting(false);
    }
  };

  const modalClasses = useMemo(
    () => classes.filter((c) => (c.genderGroup || 'L') === form.gender),
    [classes, form.gender]
  );

  return (
    <div className="space-y-5">
      {/* Header + Actions */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold font-display text-[#111815]">Data Santri</h2>
          <p className="text-xs text-[#55665F] mt-0.5">
            Santri laki-laki dan perempuan dipisahkan otomatis. Identitas santri cukup menggunakan satu kolom NIS.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              exportStudentsToExcel(students, genderTab === 'P' ? 'Perempuan' : 'Laki-laki')
            }
            className="h-10 px-3.5 rounded-xl border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-4 h-4 text-[#0B4F35]" />
            Ekspor Excel
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={() => downloadStudentTemplateXlsx()}
                className="h-10 px-3.5 rounded-xl border border-[#CBD5D0] text-xs font-semibold text-[#111815] hover:bg-[#F6F8F7] flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4 text-[#B88B22]" />
                Template Data Santri (.xlsx)
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportFile(null);
                  setParsedExcel(null);
                  setImportResult(null);
                  setImportOpen(true);
                }}
                className="h-10 px-3.5 rounded-xl border border-[#0B4F35] text-xs font-semibold text-[#0B4F35] hover:bg-[#EBF4F0] flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="w-4 h-4" />
                Impor Excel
              </button>
              <button
                type="button"
                onClick={openAdd}
                className="h-10 px-4 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold hover:bg-[#073825] flex items-center gap-1.5 whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Tambah Santri
              </button>
            </>
          )}
        </div>
      </div>

      {/* Two Large Gender Group Tabs */}
      <div className="grid grid-cols-2 gap-2 p-1.5 bg-white border border-[#E2E8E5] rounded-2xl">
        <button
          type="button"
          onClick={() => setGenderTab('L')}
          className={`h-12 rounded-xl text-xs sm:text-sm font-bold tracking-wide transition-colors ${
            genderTab === 'L'
              ? 'bg-[#0B4F35] text-white shadow-sm'
              : 'text-[#55665F] hover:bg-[#F6F8F7] hover:text-[#111815]'
          }`}
        >
          SANTRI LAKI-LAKI
        </button>
        <button
          type="button"
          onClick={() => setGenderTab('P')}
          className={`h-12 rounded-xl text-xs sm:text-sm font-bold tracking-wide transition-colors ${
            genderTab === 'P'
              ? 'bg-[#0B4F35] text-white shadow-sm'
              : 'text-[#55665F] hover:bg-[#F6F8F7] hover:text-[#111815]'
          }`}
        >
          SANTRI PEREMPUAN
        </button>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-xl text-xs font-medium flex items-center justify-between ${
            banner.type === 'ok'
              ? 'bg-[#EBF4F0] text-[#0B4F35]'
              : 'bg-red-50 border border-red-200 text-red-700'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="ml-4 font-bold">
            ×
          </button>
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-12 gap-3">
        <div className="sm:col-span-6 relative">
          <Search className="w-4 h-4 text-[#55665F] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Cari nama santri atau NIS..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-11 pl-10 pr-3 rounded-xl border border-[#CBD5D0] text-sm focus:outline-none focus:border-[#0B4F35]"
          />
        </div>
        <div className="sm:col-span-3">
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm bg-white"
          >
            <option value="0">
              Semua Kelas {genderTab === 'P' ? 'Perempuan' : 'Laki-laki'}
            </option>
            {genderClasses.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-3">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm bg-white"
          >
            <option value="active">Status: Aktif</option>
            <option value="alumni">Status: Alumni</option>
            <option value="inactive">Status: Nonaktif</option>
            <option value="all">Semua Status</option>
          </select>
        </div>
      </div>

      {/* Students Table */}
      <div className="bg-white border border-[#E2E8E5] rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#F6F8F7] border-b border-[#E2E8E5] text-xs font-semibold text-[#55665F]">
                <th className="py-3 px-4 w-12">No</th>
                <th className="py-3 px-4">Nama Santri</th>
                <th className="py-3 px-4">NIS</th>
                <th className="py-3 px-4">Kelas</th>
                <th className="py-3 px-4">Orang Tua & WA</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF2F0] text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-xs text-[#55665F]">
                    Memuat data santri...
                  </td>
                </tr>
              ) : students.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center space-y-2">
                    <p className="text-sm font-semibold text-[#111815]">
                      Belum ada data Santri {genderTab === 'P' ? 'Perempuan' : 'Laki-laki'}.
                    </p>
                    <p className="text-xs text-[#55665F]">
                      Unduh Template Data Santri (.xlsx) lalu impor melalui tombol Impor Excel di atas.
                    </p>
                  </td>
                </tr>
              ) : (
                students.map((st, idx) => (
                  <tr key={st.id} className="hover:bg-[#FAFCFB]">
                    <td className="py-3 px-4 font-mono-num text-xs text-[#55665F]">{idx + 1}</td>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#111815]">{st.fullName}</p>
                      <p className="text-xs text-[#55665F]">
                        {st.gender === 'P' ? 'Perempuan' : 'Laki-laki'} · Masuk {st.entryYear}
                      </p>
                    </td>
                    <td className="py-3 px-4 font-mono-num text-xs font-semibold text-[#111815]">
                      {getStudentNis(st) || '-'}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <p className="font-semibold text-[#111815]">{st.currentClassName || '-'}</p>
                      {st.pesantrenClass && (
                        <p className="text-[#55665F]">Pesantren: {st.pesantrenClass}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <p className="text-[#111815]">{st.parentName || '-'}</p>
                      <p className="font-mono-num text-[#55665F]">{st.parentWhatsapp || '-'}</p>
                    </td>
                    <td className="py-3 px-4 text-xs font-semibold">
                      <span
                        className={
                          st.status === 'active'
                            ? 'text-[#0B4F35]'
                            : st.status === 'alumni'
                            ? 'text-[#B88B22]'
                            : 'text-[#55665F]'
                        }
                      >
                        {st.status === 'active'
                          ? 'Aktif'
                          : st.status === 'alumni'
                          ? 'Alumni'
                          : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          title="Riwayat Akademik"
                          onClick={() => openHistory(st)}
                          className="w-9 h-9 rounded-lg hover:bg-[#F6F8F7] flex items-center justify-center text-[#0B4F35]"
                        >
                          <History className="w-4 h-4" />
                        </button>
                        {isAdmin && (
                          <>
                            <button
                              type="button"
                              title="Edit Santri"
                              onClick={() => openEdit(st)}
                              className="w-9 h-9 rounded-lg hover:bg-[#F6F8F7] flex items-center justify-center text-[#111815]"
                            >
                              <Edit2 className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              title={st.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                              onClick={() => handleDeactivate(st)}
                              className="w-9 h-9 rounded-lg hover:bg-[#F6F8F7] flex items-center justify-center text-[#B88B22]"
                            >
                              <UserX className="w-4 h-4" />
                            </button>
                            {!st.hasAcademicHistory && (
                              <button
                                type="button"
                                title="Hapus Permanen"
                                onClick={() => handleDelete(st)}
                                className="w-9 h-9 rounded-lg hover:bg-red-50 flex items-center justify-center text-red-600"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Student Modal (Single NIS) */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <h3 className="text-base font-bold font-display text-[#111815]">
                {editingStudent ? 'Edit Data Santri' : 'Tambah Santri Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#F6F8F7]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveStudent} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">Nama Santri *</label>
                  <input
                    required
                    type="text"
                    value={form.fullName}
                    onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    NIS * (tersimpan sebagai teks)
                  </label>
                  <input
                    required
                    type="text"
                    value={form.nis}
                    onChange={(e) => setForm({ ...form, nis: e.target.value })}
                    placeholder="Contoh: 00125 atau PQPS-2026-001"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Jenis Kelamin *</label>
                  <select
                    value={form.gender}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        gender: e.target.value as GenderGroup,
                        currentClassId: '',
                      })
                    }
                    className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm bg-white"
                  >
                    <option value="L">Laki-laki</option>
                    <option value="P">Perempuan</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Kelas</label>
                  <select
                    value={form.currentClassId}
                    onChange={(e) => setForm({ ...form, currentClassId: e.target.value })}
                    className="w-full h-11 px-3 rounded-xl border border-[#CBD5D0] text-sm bg-white"
                  >
                    <option value="">— Pilih Kelas —</option>
                    {modalClasses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.genderGroup === 'P' ? 'Perempuan' : 'Laki-laki'})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Kelas Pesantren</label>
                  <input
                    type="text"
                    value={form.pesantrenClass}
                    onChange={(e) => setForm({ ...form, pesantrenClass: e.target.value })}
                    placeholder="Contoh: IV (Empat)"
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Tempat Lahir</label>
                  <input
                    type="text"
                    value={form.birthPlace}
                    onChange={(e) => setForm({ ...form, birthPlace: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Tanggal Lahir</label>
                  <input
                    type="date"
                    value={form.birthDate}
                    onChange={(e) => setForm({ ...form, birthDate: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Nama Orang Tua / Wali</label>
                  <input
                    type="text"
                    value={form.parentName}
                    onChange={(e) => setForm({ ...form, parentName: e.target.value })}
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Nomor WhatsApp Orang Tua</label>
                  <input
                    type="text"
                    value={form.parentWhatsapp}
                    onChange={(e) => setForm({ ...form, parentWhatsapp: e.target.value })}
                    placeholder="08..."
                    className="w-full h-11 px-3.5 rounded-xl border border-[#CBD5D0] text-sm font-mono-num"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold mb-1">Alamat</label>
                  <textarea
                    rows={2}
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full p-3 rounded-xl border border-[#CBD5D0] text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-[#EEF2F0]">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="h-11 px-4 rounded-xl border border-[#CBD5D0] text-sm font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-11 px-6 rounded-xl bg-[#0B4F35] text-white text-sm font-semibold hover:bg-[#073825]"
                >
                  {saving ? 'Menyimpan...' : 'Simpan Santri'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Student Academic History Modal */}
      {historyStudent && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-xl max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">
                  Riwayat Akademik: {historyStudent.fullName}
                </h3>
                <p className="text-xs font-mono-num text-[#55665F]">
                  NIS {getStudentNis(historyStudent) || '-'} ·{' '}
                  {historyStudent.gender === 'P' ? 'Perempuan' : 'Laki-laki'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryStudent(null)}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#F6F8F7]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-6 space-y-5">
              {historyLoading ? (
                <p className="text-sm text-[#55665F] text-center py-6">Memuat riwayat...</p>
              ) : !historyData ? (
                <p className="text-sm text-[#55665F] text-center py-6">Riwayat tidak ditemukan.</p>
              ) : (
                <>
                  <div>
                    <h4 className="text-xs font-bold text-[#0B4F35] mb-2">Riwayat Kelas</h4>
                    <div className="divide-y divide-[#EEF2F0] border border-[#E2E8E5] rounded-xl">
                      {historyData.enrollments.length === 0 ? (
                        <p className="p-3 text-xs text-[#55665F]">Belum ada catatan kelas.</p>
                      ) : (
                        historyData.enrollments.map((enr) => (
                          <div key={enr.id} className="p-3 flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#111815]">
                              {enr.academicYearName} · Kelas {enr.className}
                            </span>
                            <span className="text-[#55665F]">Pesantren: {enr.pesantrenClass}</span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-[#0B4F35] mb-2">
                      Riwayat Rapor, Rata-rata & Ranking
                    </h4>
                    <div className="divide-y divide-[#EEF2F0] border border-[#E2E8E5] rounded-xl">
                      {historyData.reports.length === 0 ? (
                        <p className="p-3 text-xs text-[#55665F]">Belum ada riwayat rapor.</p>
                      ) : (
                        historyData.reports.map((rep) => (
                          <div key={rep.id} className="p-3 flex items-center justify-between text-xs">
                            <div>
                              <p className="font-semibold text-[#111815]">
                                {rep.academicYearName} · Semester {rep.semesterName}
                              </p>
                              <p className="text-[#55665F]">Kelas {rep.className}</p>
                            </div>
                            <div className="text-right font-mono-num">
                              <p className="font-bold text-[#0B4F35]">
                                Rata-rata: {formatDecimalID(rep.averageScore, 2)}
                              </p>
                              <p className="text-[#55665F]">
                                {rep.officialRank
                                  ? `Peringkat ${rep.officialRank} dari ${rep.totalParticipants}`
                                  : 'Belum diranking'}
                              </p>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Flexible Excel Import Wizard Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white border border-[#E2E8E5] rounded-2xl w-full max-w-3xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8E5]">
              <div>
                <h3 className="text-base font-bold font-display text-[#111815]">
                  Impor Data Santri dari Excel
                </h3>
                <p className="text-xs text-[#55665F]">
                  Kelas otomatis mengikuti Excel dan terpisah Laki-laki / Perempuan. NIS dijaga utuh sebagai teks.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="w-9 h-9 rounded-lg flex items-center justify-center hover:bg-[#F6F8F7]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5]">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#111815]">
                    1. Pilih File Excel (.xlsx, .xls, atau .csv)
                  </p>
                  <button
                    type="button"
                    onClick={() => downloadStudentTemplateXlsx()}
                    className="text-xs font-semibold text-[#0B4F35] underline"
                  >
                    Unduh TEMPLATE_DATA_SANTRI_PQPS.xlsx
                  </button>
                </div>
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={handleExcelSelected}
                  className="text-xs"
                />
              </div>

              {parsedExcel && (
                <>
                  {/* Sheet selector if multiple data sheets exist */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#55665F]">
                    <span>
                      Sheet dibaca: <strong className="text-[#111815]">{parsedExcel.sheetName}</strong>{' '}
                      (sheet PETUNJUK PENGISIAN otomatis diabaikan)
                    </span>
                    {parsedExcel.availableSheets.length > 1 && importFile && (
                      <select
                        value={parsedExcel.sheetName}
                        onChange={(e) => parseChosenFile(importFile, e.target.value)}
                        className="h-8 px-2 rounded-lg border border-[#CBD5D0] bg-white text-xs"
                      >
                        {parsedExcel.availableSheets.map((sn) => (
                          <option key={sn} value={sn}>
                            Sheet: {sn}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Prompt when file contains BOTH NISN and NISM without NIS */}
                  {parsedExcel.hasBothNisnAndNism && (
                    <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2">
                      <p className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        File memiliki kolom NISM dan NISN — pilih salah satu untuk dijadikan NIS:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {parsedExcel.nismHeader && (
                          <button
                            type="button"
                            onClick={() => setColMap({ ...colMap, nis: parsedExcel.nismHeader! })}
                            className={`h-8 px-3 rounded-lg font-semibold border ${
                              colMap.nis === parsedExcel.nismHeader
                                ? 'bg-[#0B4F35] text-white border-[#0B4F35]'
                                : 'bg-white border-amber-400 text-amber-950'
                            }`}
                          >
                            Gunakan {parsedExcel.nismHeader} sebagai NIS
                          </button>
                        )}
                        {parsedExcel.nisnHeader && (
                          <button
                            type="button"
                            onClick={() => setColMap({ ...colMap, nis: parsedExcel.nisnHeader! })}
                            className={`h-8 px-3 rounded-lg font-semibold border ${
                              colMap.nis === parsedExcel.nisnHeader
                                ? 'bg-[#0B4F35] text-white border-[#0B4F35]'
                                : 'bg-white border-amber-400 text-amber-950'
                            }`}
                          >
                            Gunakan {parsedExcel.nisnHeader} sebagai NIS
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* NIS Scientific notation / rounding warnings */}
                  {parsedExcel.nisWarnings.length > 0 && (
                    <div className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 space-y-1">
                      <p className="font-bold flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 shrink-0" />
                        Peringatan Format NIS ({parsedExcel.nisWarnings.length} baris):
                      </p>
                      {parsedExcel.nisWarnings.slice(0, 5).map((w, i) => (
                        <p key={i}>
                          Baris {w.rowNumber} ({w.value}): {w.reason}
                        </p>
                      ))}
                    </div>
                  )}

                  <div>
                    <p className="text-xs font-semibold text-[#111815] mb-2">
                      2. Pemetaan Kolom Fleksibel & Mode Duplikat
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {(
                        [
                          ['fullName', 'Nama Santri *'],
                          ['nis', 'NIS *'],
                          ['gender', 'Jenis Kelamin *'],
                          ['className', 'Kelas *'],
                          ['birthPlace', 'Tempat Lahir'],
                          ['birthDate', 'Tanggal Lahir'],
                          ['parentName', 'Nama Orang Tua'],
                          ['parentWhatsapp', 'WhatsApp Orang Tua'],
                          ['address', 'Alamat'],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field}>
                          <label className="block text-[11px] font-medium text-[#55665F] mb-1">
                            {label}
                          </label>
                          <select
                            value={colMap[field] || ''}
                            onChange={(e) => setColMap({ ...colMap, [field]: e.target.value })}
                            className="w-full h-9 px-2 rounded-lg border border-[#CBD5D0] text-xs bg-white"
                          >
                            <option value="">— Abaikan —</option>
                            {parsedExcel.headers.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-4 text-xs">
                      <span className="font-semibold text-[#111815]">Jika NIS sudah ada:</span>
                      <label className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          checked={dupMode === 'skip'}
                          onChange={() => setDupMode('skip')}
                        />
                        Lewati data ganda
                      </label>
                      <label className="flex items-center gap-1.5">
                        <input
                          type="radio"
                          checked={dupMode === 'update'}
                          onChange={() => setDupMode('update')}
                        />
                        Perbarui data lama
                      </label>
                    </div>
                  </div>

                  <div>
                    <p className="text-xs font-semibold text-[#111815] mb-2">
                      3. Pratinjau Data ({parsedExcel.rows.length} baris — tampil 5 baris awal)
                    </p>
                    <div className="overflow-x-auto border border-[#E2E8E5] rounded-xl">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-[#F6F8F7] border-b border-[#E2E8E5]">
                          <tr>
                            <th className="py-2 px-3">Baris</th>
                            <th className="py-2 px-3">Nama Santri</th>
                            <th className="py-2 px-3">NIS</th>
                            <th className="py-2 px-3">JK</th>
                            <th className="py-2 px-3">Kelas</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#EEF2F0]">
                          {parsedExcel.rows.slice(0, 5).map((r, i) => (
                            <tr key={i}>
                              <td className="py-2 px-3 font-mono-num">{i + 2}</td>
                              <td className="py-2 px-3">{colMap.fullName ? r[colMap.fullName] : '-'}</td>
                              <td className="py-2 px-3 font-mono-num">
                                {colMap.nis ? r[colMap.nis] : '-'}
                              </td>
                              <td className="py-2 px-3">{colMap.gender ? r[colMap.gender] : '-'}</td>
                              <td className="py-2 px-3">{colMap.className ? r[colMap.className] : '-'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}

              {importResult && (
                <div className="p-4 rounded-xl bg-[#EBF4F0] text-xs text-[#0B4F35] space-y-1.5">
                  <p className="font-bold">Hasil Impor Data Santri:</p>
                  <p className="font-mono-num">
                    Berhasil baru: {importResult.imported} · Diperbarui: {importResult.updated} ·
                    Dilewati: {importResult.skipped} · Gagal: {importResult.failed}
                    {importResult.classesCreated ? ` · Kelas baru dibuat otomatis: ${importResult.classesCreated}` : ''}
                  </p>
                  {importResult.errors.length > 0 && (
                    <ul className="list-disc list-inside text-red-700 pt-1">
                      {importResult.errors.slice(0, 10).map((er, i) => (
                        <li key={i}>
                          Baris {er.row}: {er.message}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#EEF2F0]">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="h-10 px-4 rounded-xl border border-[#CBD5D0] text-xs font-semibold"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  disabled={importing || !parsedExcel || parsedExcel.rows.length === 0 || !colMap.fullName}
                  onClick={handleRunImport}
                  className="h-10 px-5 rounded-xl bg-[#0B4F35] text-white text-xs font-semibold disabled:opacity-50"
                >
                  {importing
                    ? 'Mengimpor...'
                    : `Proses Impor (${parsedExcel?.rows.length || 0} Baris)`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
