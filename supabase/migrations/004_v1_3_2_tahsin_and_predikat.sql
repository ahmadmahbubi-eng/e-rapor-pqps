-- ============================================================================
-- E-RAPOR PQPS v1.3.2 — Migrasi Aman & Idempoten (Neon / Supabase PostgreSQL)
-- TIDAK MENGHAPUS santri, guru, kelas, maupun riwayat nilai (grades)!
-- ============================================================================

BEGIN;

-- 1. Selaraskan rentang & label Keterangan Nilai sesuai format rapor resmi:
--    50 – 60 = Tidak Lulus    |    76 – 85 = Baik
--    61 – 75 = Cukup          |    86 – 99 = Sangat Baik
UPDATE grade_categories
SET min_score = 50, max_score = 60, label = 'Tidak Lulus', sort_order = 1
WHERE predicate_code = 'D';

UPDATE grade_categories
SET min_score = 61, max_score = 75, label = 'Cukup', sort_order = 2
WHERE predicate_code = 'C';

UPDATE grade_categories
SET min_score = 76, max_score = 85, label = 'Baik', sort_order = 3
WHERE predicate_code = 'B';

UPDATE grade_categories
SET min_score = 86, max_score = 99, label = 'Sangat Baik', sort_order = 4
WHERE predicate_code = 'A';

-- 2. Perbarui redaksi template capaian global predikat D agar selaras dengan 'Tidak Lulus'
--    (Hanya memperbarui template bawaan lama, tidak menimpa template khusus buatan guru/admin)
UPDATE competency_templates ct
SET template_text = 'Alhamdulillah, kemampuan {mapel} Ananda semester ini belum tuntas dan perlu pembinaan serta perbaikan lebih lanjut.'
FROM grade_categories gc
WHERE ct.category_id = gc.id
  AND ct.subject_id IS NULL
  AND gc.predicate_code = 'D'
  AND ct.template_text = 'Alhamdulillah, kemampuan {mapel} Ananda semester ini masih perlu diperbaiki dan ditingkatkan.';

-- 3. Samakan pemetaan mata pelajaran kelas Tahsin Ikhwan (L) dengan Tahsin Akhwat (P)
--    CATATAN: Tidak menghapus data nilai pada tabel `grades` maupun `teacher_assignments`!
DO $$
DECLARE
  v_akhwat_class_id integer;
  v_akhwat_count integer := 0;
  v_ikhwan_rec record;
BEGIN
  -- Cari kelas Tahsin Perempuan (Akhwat) yang memiliki pemetaan mapel aktif
  SELECT c.id, COUNT(cs.id)::integer
  INTO v_akhwat_class_id, v_akhwat_count
  FROM classes c
  JOIN class_subjects cs ON cs.class_id = c.id
  WHERE LOWER(c.name) LIKE '%tahsin%'
    AND c.gender_group = 'P'
  GROUP BY c.id
  ORDER BY COUNT(cs.id) ASC, c.id ASC
  LIMIT 1;

  IF v_akhwat_class_id IS NOT NULL AND v_akhwat_count > 0 THEN
    FOR v_ikhwan_rec IN
      SELECT id, name
      FROM classes
      WHERE LOWER(name) LIKE '%tahsin%'
        AND gender_group = 'L'
        AND id <> v_akhwat_class_id
    LOOP
      -- Ganti daftar mapel kelas Tahsin Ikhwan agar identik dengan Tahsin Akhwat
      DELETE FROM class_subjects WHERE class_id = v_ikhwan_rec.id;

      INSERT INTO class_subjects (class_id, subject_id, is_required, display_order, is_demo)
      SELECT v_ikhwan_rec.id, cs.subject_id, cs.is_required, cs.display_order, FALSE
      FROM class_subjects cs
      WHERE cs.class_id = v_akhwat_class_id
      ON CONFLICT DO NOTHING;

      RAISE NOTICE 'Mapel kelas "%" (ID %) telah disamakan dengan kelas Tahsin Akhwat (ID %, % mapel).',
        v_ikhwan_rec.name, v_ikhwan_rec.id, v_akhwat_class_id, v_akhwat_count;
    END LOOP;
  ELSE
    RAISE NOTICE 'Kelas Tahsin Akhwat dengan pemetaan mapel tidak ditemukan; langkah penyamaan dilewati.';
  END IF;
END $$;

COMMIT;
