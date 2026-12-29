/**
 * E-RAPOR PQPS v1.2.0 — Native Word (.docx) Report Generator
 * Menggunakan library `docx` (OOXML asli, dapat diedit di Microsoft Word / LibreOffice).
 * Ukuran halaman default F4 portrait (210mm x 330mm = 11906 x 18709 twips).
 */
import {
  buildBulkReportFileName,
  buildSingleReportFileName,
  formatDecimalID,
  getDisplayOfficialRank,
  getReportLegendCategories,
  getStudentNis,
} from '../shared/academic.ts';
import type { FullReportCardDTO } from '../shared/types.ts';

async function loadImageBytes(
  url: string
): Promise<{ data: Uint8Array; type: 'png' | 'jpg' } | null> {
  if (!url) return null;
  try {
    if (url.startsWith('data:image/')) {
      const isPng = url.includes('image/png');
      const base64 = url.split(',')[1];
      if (!base64) return null;
      const binStr = atob(base64);
      const bytes = new Uint8Array(binStr.length);
      for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
      return { data: bytes, type: isPng ? 'png' : 'jpg' };
    }
    if (typeof fetch === 'undefined') return null;
    const res = await fetch(url);
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    const buf = new Uint8Array(await res.arrayBuffer());
    const isPng = ct.includes('png') || url.toLowerCase().endsWith('.png');
    return { data: buf, type: isPng ? 'png' : 'jpg' };
  } catch {
    return null;
  }
}

function triggerDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function buildReportWordBuffer(
  reports: FullReportCardDTO[]
): Promise<Uint8Array> {
  const docx = await import('docx');
  const {
    AlignmentType,
    BorderStyle,
    Document,
    ImageRun,
    Packer,
    Paragraph,
    ShadingType,
    Table,
    TableCell,
    TableRow,
    TextRun,
    VerticalAlign,
    WidthType,
  } = docx;

  if (reports.length === 0) {
    const emptyDoc = new Document({ sections: [{ children: [] }] });
    const ab = await Packer.toArrayBuffer(emptyDoc);
    return new Uint8Array(ab);
  }

  const first = reports[0];
  const [logoImg, sigImg] = await Promise.all([
    loadImageBytes(first.settings.logoUrl),
    loadImageBytes(first.settings.leaderSignatureUrl),
  ]);

  const noBorder = {
    top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    bottom: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
    right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
  };
  const thinBorder = {
    top: { style: BorderStyle.SINGLE, size: 6, color: '1E2923' },
    bottom: { style: BorderStyle.SINGLE, size: 6, color: '1E2923' },
    left: { style: BorderStyle.SINGLE, size: 6, color: '1E2923' },
    right: { style: BorderStyle.SINGLE, size: 6, color: '1E2923' },
  };

  const sections = reports.map((report) => {
    const isA4 = report.settings.paperSize === 'A4';
    const pageWidthTwips = 11906; // 210mm
    const pageHeightTwips = isA4 ? 16838 : 18709; // A4 297mm vs F4 330mm
    const marginX = Math.round(
      Math.max(8, Math.min(18, Number(report.settings.paperMarginMm || 13))) * 56.69
    );

    const children: Array<import('docx').Paragraph | import('docx').Table> = [];

    // 1. KOP & LOGO
    const headerCells: import('docx').TableCell[] = [];
    if (logoImg) {
      headerCells.push(
        new TableCell({
          width: { size: 16, type: WidthType.PERCENTAGE },
          borders: noBorder,
          verticalAlign: VerticalAlign.CENTER,
          children: [
            new Paragraph({
              alignment: AlignmentType.LEFT,
              children: [
                new ImageRun({
                  data: logoImg.data,
                  type: logoImg.type,
                  transformation: { width: 78, height: 50 },
                }),
              ],
            }),
          ],
        })
      );
    }

    headerCells.push(
      new TableCell({
        width: { size: logoImg ? 84 : 100, type: WidthType.PERCENTAGE },
        borders: noBorder,
        verticalAlign: VerticalAlign.CENTER,
        children: [
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 30 },
            children: [
              new TextRun({
                text: report.settings.reportTitle || 'RAPOR DAN PROFIL SANTRI',
                bold: true,
                size: 23,
                font: 'Georgia',
                color: '111815',
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 30 },
            children: [
              new TextRun({
                text: (report.settings.institutionName || "PONDOK QUR'AN PARA SAHABAT").toUpperCase(),
                bold: true,
                size: 21,
                font: 'Georgia',
                color: '0B4F35',
              }),
            ],
          }),
          new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [
              new TextRun({
                text: `"${report.settings.motto}"${
                  report.settings.reportHeaderNote?.trim()
                    ? ` — ${report.settings.reportHeaderNote.trim()}`
                    : ''
                }`,
                italics: true,
                size: 15,
                font: 'Georgia',
                color: '55665F',
              }),
            ],
          }),
        ],
      })
    );

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        borders: {
          top: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          left: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          right: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          insideHorizontal: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          insideVertical: { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' },
          bottom: { style: BorderStyle.DOUBLE, size: 12, color: '0B4F35' },
        },
        rows: [new TableRow({ children: headerCells })],
      })
    );

    children.push(new Paragraph({ spacing: { before: 100, after: 40 } }));

    // 2. IDENTITAS SANTRI (NIS TUNGGAL)
    const studentNis = getStudentNis(report.student) || '-';
    const srf = report.settings.studentReportFields || {
      showNis: true,
      showPesantrenClass: true,
      showClass: true,
      showAddress: true,
    };

    const leftPairs: Array<[string, string, boolean?]> = [
      ['Nama Santri', report.student.fullName.toUpperCase(), true],
    ];
    if (srf.showNis !== false) leftPairs.push(['NIS', studentNis]);
    leftPairs.push(['Nama Pesantren', report.settings.institutionName]);
    if (srf.showAddress !== false) leftPairs.push(['Alamat Pesantren', report.settings.address]);

    const rightPairs: Array<[string, string]> = [];
    if (srf.showPesantrenClass !== false) {
      rightPairs.push([
        'Kelas Pesantren',
        report.student.pesantrenClass || report.classInfo.pesantrenLevel || '-',
      ]);
    }
    if (srf.showClass !== false) {
      rightPairs.push(['Kelas Umum', report.student.generalClass?.trim() || '-']);
    }
    rightPairs.push(['Semester', report.semester.name]);
    rightPairs.push(['Tahun Pelajaran', report.academicYear.name]);

    const infoRowsCount = Math.max(leftPairs.length, rightPairs.length);
    const infoRows: import('docx').TableRow[] = [];
    for (let i = 0; i < infoRowsCount; i++) {
      const l = leftPairs[i];
      const r = rightPairs[i];
      infoRows.push(
        new TableRow({
          children: [
            new TableCell({
              width: { size: 16, type: WidthType.PERCENTAGE },
              borders: noBorder,
              children: [
                new Paragraph({
                  spacing: { after: 25 },
                  children: [new TextRun({ text: l ? l[0] : '', size: 17, font: 'Georgia' })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 2, type: WidthType.PERCENTAGE },
              borders: noBorder,
              children: [
                new Paragraph({
                  spacing: { after: 25 },
                  children: [
                    new TextRun({ text: l ? ':' : '', bold: false, size: 17, font: 'Georgia' }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 40, type: WidthType.PERCENTAGE },
              borders: noBorder,
              children: [
                new Paragraph({
                  spacing: { after: 25 },
                  children: [
                    new TextRun({
                      text: l ? l[1] : '',
                      bold: Boolean(l?.[2]),
                      size: 17,
                      font: 'Georgia',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 17, type: WidthType.PERCENTAGE },
              borders: noBorder,
              children: [
                new Paragraph({
                  spacing: { after: 25 },
                  children: [new TextRun({ text: r ? r[0] : '', size: 17, font: 'Georgia' })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 2, type: WidthType.PERCENTAGE },
              borders: noBorder,
              children: [
                new Paragraph({
                  spacing: { after: 25 },
                  children: [
                    new TextRun({ text: r ? ':' : '', bold: false, size: 17, font: 'Georgia' }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 23, type: WidthType.PERCENTAGE },
              borders: noBorder,
              children: [
                new Paragraph({
                  spacing: { after: 25 },
                  children: [new TextRun({ text: r ? r[1] : '', size: 17, font: 'Georgia' })],
                }),
              ],
            }),
          ],
        })
      );
    }

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: infoRows,
      })
    );

    children.push(new Paragraph({ spacing: { before: 80, after: 40 } }));

    // 3. TABEL NILAI & CAPAIAN KOMPETENSI
    const showAdvice = report.settings.showAdviceOnReport !== false;
    const cellSize = report.subjects.length > 16 || report.semester.number === 2 ? 15 : 16;

    const gradeRows: import('docx').TableRow[] = [
      new TableRow({
        tableHeader: true,
        children: [
          { label: 'No', width: 6 },
          { label: 'Muatan Pelajaran', width: 25 },
          { label: 'Nilai', width: 9 },
          { label: 'Capaian Kompetensi', width: 60 },
        ].map(
          (col) =>
            new TableCell({
              width: { size: col.width, type: WidthType.PERCENTAGE },
              borders: thinBorder,
              shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'ECF4F0' },
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 55, bottom: 55, left: 70, right: 70 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({
                      text: col.label,
                      bold: true,
                      size: cellSize,
                      font: 'Georgia',
                      color: '0B4F35',
                    }),
                  ],
                }),
              ],
            })
        ),
      }),
    ];

    for (const s of report.subjects) {
      const scoreDisplay = s.isNotApplicable ? '-' : s.score !== null ? String(s.score) : '-';
      const compParts: string[] = [];
      if (!s.isNotApplicable && s.competencyText) compParts.push(s.competencyText);
      if (showAdvice && !s.isNotApplicable && s.advice) compParts.push(`Nasihat: ${s.advice}`);

      gradeRows.push(
        new TableRow({
          cantSplit: true,
          children: [
            new TableCell({
              width: { size: 6, type: WidthType.PERCENTAGE },
              borders: thinBorder,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 38, bottom: 38, left: 45, right: 45 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [new TextRun({ text: String(s.no), size: cellSize, font: 'Georgia' })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 25, type: WidthType.PERCENTAGE },
              borders: thinBorder,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 38, bottom: 38, left: 70, right: 70 },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: s.subjectName, size: cellSize, font: 'Georgia' })],
                }),
              ],
            }),
            new TableCell({
              width: { size: 9, type: WidthType.PERCENTAGE },
              borders: thinBorder,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 38, bottom: 38, left: 45, right: 45 },
              children: [
                new Paragraph({
                  alignment: AlignmentType.CENTER,
                  children: [
                    new TextRun({ text: scoreDisplay, bold: true, size: cellSize, font: 'Georgia' }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 60, type: WidthType.PERCENTAGE },
              borders: thinBorder,
              verticalAlign: VerticalAlign.CENTER,
              margins: { top: 38, bottom: 38, left: 70, right: 70 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({ text: compParts.join(' '), size: cellSize, font: 'Georgia' }),
                  ],
                }),
              ],
            }),
          ],
        })
      );
    }

    // Rata-rata + Ranking Resmi
    const displayRank = getDisplayOfficialRank(report.ranking?.officialRank, report.settings, {
      isLockedArchive: report.isLocked,
    });
    const rankLabel =
      displayRank !== null && report.ranking
        ? `Peringkat: ${displayRank} dari ${report.ranking.totalParticipants} santri`
        : '';

    gradeRows.push(
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            columnSpan: 2,
            borders: thinBorder,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F4F8F6' },
            margins: { top: 55, bottom: 55, left: 70, right: 70 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [new TextRun({ text: 'Rata-rata', bold: true, size: cellSize, font: 'Georgia' })],
              }),
            ],
          }),
          new TableCell({
            borders: thinBorder,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F4F8F6' },
            margins: { top: 55, bottom: 55, left: 45, right: 45 },
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: formatDecimalID(report.averageScore, 2),
                    bold: true,
                    size: cellSize,
                    font: 'Georgia',
                  }),
                ],
              }),
            ],
          }),
          new TableCell({
            borders: thinBorder,
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F4F8F6' },
            margins: { top: 55, bottom: 55, left: 70, right: 70 },
            children: [
              new Paragraph({
                children: [
                  new TextRun({
                    text: rankLabel,
                    bold: true,
                    size: cellSize,
                    font: 'Georgia',
                    color: '0B4F35',
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: gradeRows,
      })
    );

    // 4. PERKEMBANGAN RANKING (HANYA JIKA SANTRI MEMILIKI PERINGKAT)
    if (
      displayRank !== null &&
      report.settings.showRankProgressOnReport &&
      report.ranking?.progressText
    ) {
      children.push(new Paragraph({ spacing: { before: 70, after: 20 } }));
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  borders: thinBorder,
                  shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F8FBF9' },
                  margins: { top: 50, bottom: 50, left: 90, right: 90 },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: 'Perkembangan Peringkat: ',
                          bold: true,
                          size: 15,
                          font: 'Georgia',
                          color: '0B4F35',
                        }),
                        new TextRun({
                          text: report.ranking.progressText,
                          size: 15,
                          font: 'Georgia',
                        }),
                      ],
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
      );
    }

    // 5. NASEHAT & MOTIVASI
    if (report.settings.showHomeroomNoteOnReport !== false) {
      const noteText =
        report.homeroomNote?.trim() ||
        "Ananda perbanyaklah Muroja'ah, tingkatkan ibadah sehari-hari, dan teruslah memperbaiki diri terutama Akhlak dan Adab.";
      children.push(
        new Paragraph({
          spacing: { before: 90, after: 35 },
          children: [
            new TextRun({
              text: 'Nasehat dan Motivasi',
              bold: true,
              size: 16,
              font: 'Georgia',
            }),
          ],
        })
      );
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  borders: thinBorder,
                  margins: { top: 65, bottom: 65, left: 95, right: 95 },
                  children: [
                    new Paragraph({
                      children: [
                        new TextRun({
                          text: noteText,
                          bold: true,
                          italics: true,
                          size: 16,
                          font: 'Georgia',
                        }),
                      ],
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
      );
    }

    // 6. KEPUTUSAN KENAIKAN KELAS (SEMESTER 2)
    if (
      report.semester.number === 2 &&
      report.settings.showPromotionOnSem2 !== false &&
      report.promotion
    ) {
      const pw = report.settings.promotionWording || {
        naik: 'NAIK KE KELAS {target_kelas}',
        tidakNaik: 'TIDAK NAIK KELAS',
        lulus: 'LULUS',
      };
      const interp = (tpl: string) =>
        tpl
          .replace(/\{target_kelas\}/g, report.promotion?.targetClassName || '-')
          .replace(/\{kelas_asal\}/g, report.classInfo.name || '-');
      const decisionLabel =
        report.promotion.status === 'naik_kelas'
          ? interp(pw.naik || 'NAIK KE KELAS {target_kelas}')
          : report.promotion.status === 'tidak_naik'
          ? interp(pw.tidakNaik || 'TIDAK NAIK KELAS')
          : report.promotion.status === 'lulus'
          ? interp(pw.lulus || 'LULUS')
          : 'BELUM DIPUTUSKAN';

      const promoParagraphs = [
        new Paragraph({
          spacing: { after: 30 },
          children: [
            new TextRun({
              text: 'Keputusan: Berdasarkan hasil evaluasi pendidikan selama satu tahun ajaran, Ananda dinyatakan:',
              size: 16,
              font: 'Georgia',
            }),
          ],
        }),
        new Paragraph({
          children: [
            new TextRun({
              text: decisionLabel.toUpperCase(),
              bold: true,
              size: 19,
              font: 'Georgia',
              color: '0B4F35',
            }),
          ],
        }),
      ];
      if (report.promotion.reportNote) {
        promoParagraphs.push(
          new Paragraph({
            spacing: { before: 30 },
            children: [
              new TextRun({
                text: `Catatan: ${report.promotion.reportNote}`,
                italics: true,
                size: 15,
                font: 'Georgia',
              }),
            ],
          })
        );
      }

      children.push(new Paragraph({ spacing: { before: 80, after: 10 } }));
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  borders: thinBorder,
                  margins: { top: 65, bottom: 65, left: 95, right: 95 },
                  children: promoParagraphs,
                }),
              ],
            }),
          ],
        })
      );
    }

    // 7. KETERANGAN NILAI
    const cats = getReportLegendCategories(report.gradeCategories);
    const col1Cats = cats.slice(0, 2);
    const col2Cats = cats.slice(2, 4);
    const catRows: Array<InstanceType<typeof TableRow>> = [];
    for (let i = 0; i < Math.max(col1Cats.length, col2Cats.length); i++) {
      catRows.push(
        new TableRow({
          children: [
            new TableCell({
              width: { size: 34, type: WidthType.PERCENTAGE },
              borders: noBorder,
              margins: { top: 10, bottom: 10, left: 40, right: 40 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: col1Cats[i]
                        ? `${col1Cats[i].minScore} – ${col1Cats[i].maxScore} = ${col1Cats[i].label}`
                        : '',
                      size: 15,
                      font: 'Georgia',
                    }),
                  ],
                }),
              ],
            }),
            new TableCell({
              width: { size: 66, type: WidthType.PERCENTAGE },
              borders: noBorder,
              margins: { top: 10, bottom: 10, left: 40, right: 40 },
              children: [
                new Paragraph({
                  children: [
                    new TextRun({
                      text: col2Cats[i]
                        ? `${col2Cats[i].minScore} – ${col2Cats[i].maxScore} = ${col2Cats[i].label}`
                        : '',
                      size: 15,
                      font: 'Georgia',
                    }),
                  ],
                }),
              ],
            }),
          ],
        })
      );
    }
    children.push(
      new Paragraph({
        spacing: { before: 90, after: 30 },
        children: [
          new TextRun({ text: 'Keterangan Nilai :', bold: true, size: 15, font: 'Georgia' }),
        ],
      })
    );
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: catRows,
      })
    );

    // 8. TANDA TANGAN
    const placeDate = `${report.semester.reportPlace || report.settings.institutionName}, ${report.semester.reportDate || ''}`;
    const canShowDigitalSign =
      !report.settings.requireApprovalForDigitalSign ||
      report.reportStatus === 'sudah_difinalisasi';

    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({
            children: [
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                borders: noBorder,
                children: [
                  new Paragraph({ alignment: AlignmentType.CENTER, text: '' }),
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 560 },
                    children: [
                      new TextRun({
                        text: report.settings.parentSignLabel || 'Orang Tua/ Wali',
                        size: 17,
                        font: 'Georgia',
                      }),
                    ],
                  }),
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                      new TextRun({
                        text: '...........................................',
                        size: 17,
                        font: 'Georgia',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 50, type: WidthType.PERCENTAGE },
                borders: noBorder,
                children: [
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [new TextRun({ text: placeDate, size: 17, font: 'Georgia' })],
                  }),
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    spacing: { after: 560 },
                    children: [
                      new TextRun({
                        text: report.settings.homeroomSignLabel || 'Guru Kelas',
                        size: 17,
                        font: 'Georgia',
                      }),
                    ],
                  }),
                  new Paragraph({
                    alignment: AlignmentType.CENTER,
                    children: [
                      new TextRun({
                        text: report.classInfo.homeroomTeacherName.toUpperCase(),
                        bold: true,
                        size: 17,
                        font: 'Georgia',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          }),
        ],
      })
    );

    // Pimpinan Pondok
    const leaderChildren: import('docx').Paragraph[] = [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 120 },
        children: [new TextRun({ text: 'Mengetahui,', size: 17, font: 'Georgia' })],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: canShowDigitalSign && sigImg ? 40 : 540 },
        children: [
          new TextRun({
            text: report.settings.leaderTitle || 'Pimpinan Pondok Pesantren',
            size: 17,
            font: 'Georgia',
          }),
        ],
      }),
    ];

    if (canShowDigitalSign && sigImg) {
      leaderChildren.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 40 },
          children: [
            new ImageRun({
              data: sigImg.data,
              type: sigImg.type,
              transformation: { width: 105, height: 48 },
            }),
          ],
        })
      );
    }

    leaderChildren.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [
          new TextRun({
            text: (report.settings.leaderName || 'AHMAD MAHBUBI ANSORI, S.H, M.Pd.').toUpperCase(),
            bold: true,
            size: 17,
            font: 'Georgia',
          }),
        ],
      })
    );

    children.push(...leaderChildren);

    return {
      properties: {
        page: {
          size: {
            width: pageWidthTwips,
            height: pageHeightTwips,
          },
          margin: {
            top: 520,
            bottom: 480,
            left: marginX,
            right: marginX,
          },
        },
      },
      children,
    };
  });

  const doc = new Document({
    creator: 'E-RAPOR PQPS v1.2.0',
    title: 'Rapor dan Profil Santri Pondok Qur’an Para Sahabat',
    sections,
  });

  const ab = await Packer.toArrayBuffer(doc);
  return new Uint8Array(ab);
}

export async function downloadReportWordSingle(report: FullReportCardDTO) {
  const bytes = await buildReportWordBuffer([report]);
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const fileName = buildSingleReportFileName(
    report.student.fullName,
    report.classInfo.name,
    report.semester.number,
    report.academicYear.name,
    'docx'
  );
  triggerDownload(blob, fileName);
}

export async function downloadReportWordBulkCombined(
  reports: FullReportCardDTO[],
  classLabel: string,
  genderGroupLabel: string
) {
  if (reports.length === 0) return;
  const bytes = await buildReportWordBuffer(reports);
  const blob = new Blob([bytes as unknown as BlobPart], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const first = reports[0];
  const fileName = buildBulkReportFileName(
    classLabel || first.classInfo.name,
    genderGroupLabel,
    first.semester.number,
    first.academicYear.name,
    'docx'
  );
  triggerDownload(blob, fileName);
}

export async function buildReportWordBulkZipBuffer(
  reports: FullReportCardDTO[],
  onProgress?: (current: number, total: number) => void
): Promise<Uint8Array> {
  const zipMod = await import('jszip');
  const JSZip = (zipMod as unknown as { default?: typeof zipMod.default }).default ?? (zipMod as unknown as typeof zipMod.default);
  const zip = new JSZip();
  for (let i = 0; i < reports.length; i++) {
    const rep = reports[i];
    const bytes = await buildReportWordBuffer([rep]);
    const fileName = buildSingleReportFileName(
      rep.student.fullName,
      rep.classInfo.name,
      rep.semester.number,
      rep.academicYear.name,
      'docx'
    );
    zip.file(fileName, bytes);
    onProgress?.(i + 1, reports.length);
  }
  const out = await zip.generateAsync({ type: 'uint8array' });
  return out;
}

export async function downloadReportWordBulkZip(
  reports: FullReportCardDTO[],
  classLabel: string,
  genderGroupLabel: string,
  onProgress?: (current: number, total: number) => void
) {
  if (reports.length === 0) return;
  const zipBytes = await buildReportWordBulkZipBuffer(reports, onProgress);
  const blob = new Blob([zipBytes as unknown as BlobPart], { type: 'application/zip' });
  const first = reports[0];
  const fileName = buildBulkReportFileName(
    `${classLabel || first.classInfo.name}_Word`,
    genderGroupLabel,
    first.semester.number,
    first.academicYear.name,
    'zip'
  );
  triggerDownload(blob, fileName);
}
