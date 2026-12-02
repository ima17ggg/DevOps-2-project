import writeXlsxFile from 'write-excel-file/browser';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable'; // Importar como función por defecto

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

// Exportar a Excel (.xlsx)
export const exportToExcel = async (data, fileName = 'Reporte') => {
  if (!data || data.length === 0) return;

  const headers = Object.keys(data[0]);
  const headerRow = headers.map((header) => ({
    type: String,
    value: header,
    fontWeight: 'bold',
  }));

  const dataRows = data.map((item) =>
    headers.map((key) => toExcelCell(item[key]))
  );

  await writeXlsxFile([headerRow, ...dataRows], {
    sheet: 'Incidentes',
  }).toFile(`${fileName}.xlsx`);
};

// Exportar a PDF (.pdf)
export const exportToPDF = (data, fileName = 'Reporte', title = 'Reporte de Incidentes') => {
  if (!data || data.length === 0) return;

  const doc = new jsPDF();

  const headers = Object.keys(data[0]);
  const rows = data.map((item) => Object.values(item));

  // Título del PDF
  doc.setFontSize(16);
  doc.text(title, 14, 15);

  // Llamar directamente a la función autoTable pasando la instancia `doc`
  autoTable(doc, {
    head: [headers],
    body: rows,
    startY: 22,
    theme: 'grid',
    headStyles: { fillColor: [4, 22, 50] },
  });

  doc.save(`${fileName}.pdf`);
};