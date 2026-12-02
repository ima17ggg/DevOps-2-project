import writeXlsxFile from 'write-excel-file/browser';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const toExcelCell = (rawValue) => {
  if (rawValue === null || rawValue === undefined) {
    return { type: String, value: '' };
  }
  if (typeof rawValue === 'number' && Number.isFinite(rawValue)) {
    return { type: Number, value: rawValue };
  }
  if (typeof rawValue === 'boolean') {
    return { type: Boolean, value: rawValue };
  }
  if (rawValue instanceof Date && !Number.isNaN(rawValue.getTime())) {
    return { type: Date, value: rawValue, format: 'yyyy-mm-dd hh:mm:ss' };
  }
  return { type: String, value: String(rawValue) };
};

const objectsToSheetRows = (rows) => {
  if (!Array.isArray(rows) || rows.length === 0) {
    return [[{ type: String, value: 'Sin registros', fontWeight: 'bold' }]];
  }
  const headers = Object.keys(rows[0]);
  const headerRow = headers.map((header) => ({
    type: String,
    value: header,
    fontWeight: 'bold',
  }));
  const dataRows = rows.map((item) => headers.map((key) => toExcelCell(item[key])));
  return [headerRow, ...dataRows];
};

// Exportar a Excel (.xlsx) — soporta arreglo simple o libro completo { asistencias, incidencias }
export const exportToExcel = async (data, fileName = 'Reporte') => {
  if (!data) return;

  if (Array.isArray(data)) {
    if (data.length === 0) return;
    await writeXlsxFile(objectsToSheetRows(data), {
      sheet: 'Reporte',
    }).toFile(`${fileName}.xlsx`);
    return;
  }

  const sheets = [];
  if (Array.isArray(data.asistencias)) {
    sheets.push({
      sheet: 'Entradas y Salidas',
      data: objectsToSheetRows(data.asistencias),
    });
  }
  if (Array.isArray(data.incidencias)) {
    sheets.push({
      sheet: 'Faltas y Ausencias',
      data: objectsToSheetRows(data.incidencias),
    });
  }

  if (sheets.length === 0) return;
  await writeXlsxFile(sheets).toFile(`${fileName}.xlsx`);
};

// Exportar a PDF (.pdf) — soporta arreglo simple o reporte completo { asistencias, incidencias, summary }
export const exportToPDF = (data, fileName = 'Reporte', title = 'Reporte Operativo') => {
  if (!data) return;

  const doc = new jsPDF({ orientation: 'landscape' });

  doc.setFontSize(16);
  doc.setTextColor(4, 22, 50);
  doc.text(title, 14, 15);

  if (Array.isArray(data)) {
    if (data.length === 0) return;
    const headers = Object.keys(data[0]);
    const rows = data.map((item) => Object.values(item).map((v) => String(v ?? '')));
    autoTable(doc, {
      head: [headers],
      body: rows,
      startY: 22,
      theme: 'grid',
      headStyles: { fillColor: [4, 22, 50] },
      styles: { fontSize: 8 },
    });
    doc.save(`${fileName}.pdf`);
    return;
  }

  let currentY = 22;

  if (data.summary) {
    doc.setFontSize(10);
    doc.setTextColor(68, 71, 77);
    doc.text(
      `Entradas registradas: ${data.summary.asistencias_con_entrada ?? 0}   |   Faltas reportadas: ${data.summary.faltas_reportadas ?? 0}   |   Solicitudes pendientes: ${data.summary.solicitudes_pendientes ?? 0}   |   Horas trabajadas: ${data.summary.horas_trabajadas ?? 0} h`,
      14,
      currentY
    );
    currentY += 8;
  }

  if (Array.isArray(data.asistencias) && data.asistencias.length > 0) {
    doc.setFontSize(12);
    doc.setTextColor(4, 22, 50);
    doc.text('Registro de Entradas y Salidas', 14, currentY);
    const headers = Object.keys(data.asistencias[0]);
    const rows = data.asistencias.map((item) => headers.map((k) => String(item[k] ?? '')));
    autoTable(doc, {
      head: [headers],
      body: rows,
      startY: currentY + 3,
      theme: 'grid',
      headStyles: { fillColor: [4, 22, 50] },
      styles: { fontSize: 8 },
    });
    currentY = (doc.lastAutoTable?.finalY ?? currentY + 30) + 10;
  }

  if (Array.isArray(data.incidencias) && data.incidencias.length > 0) {
    if (currentY > 170) {
      doc.addPage();
      currentY = 18;
    }
    doc.setFontSize(12);
    doc.setTextColor(4, 22, 50);
    doc.text('Faltas, Solicitudes de Ausencia e Incidencias', 14, currentY);
    const headers = Object.keys(data.incidencias[0]);
    const rows = data.incidencias.map((item) => headers.map((k) => String(item[k] ?? '')));
    autoTable(doc, {
      head: [headers],
      body: rows,
      startY: currentY + 3,
      theme: 'grid',
      headStyles: { fillColor: [150, 73, 0] },
      styles: { fontSize: 8 },
    });
  }

  doc.save(`${fileName}.pdf`);
};
