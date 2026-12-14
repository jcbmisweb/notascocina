
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { TeacherData, InstituteData } from '../types';
import { PDF_THEMES, PdfThemeKey, drawThemedHeaderAndFooter, resolvePdfThemeFromTitle } from '../services/pdfTheme';

export const downloadPdfWithTables = (
  title: string,
  headers: any[],
  bodies: any[],
  teacherData: TeacherData,
  instituteData: InstituteData,
  explicitThemeKey?: PdfThemeKey
) => {
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4'
  });

  const themeKey = explicitThemeKey || resolvePdfThemeFromTitle(title, 'institucional');
  const theme = PDF_THEMES[themeKey];
  const marginX = 12;

  headers.forEach((header, index) => {
    const body = bodies[index];
    
    autoTable(doc, {
      head: header,
      body: body,
      startY: 39,
      margin: { top: 39, right: marginX, bottom: 18, left: marginX },
      theme: 'grid',
      styles: {
          fontSize: 8,
          cellPadding: 2,
      },
      headStyles: {
          fillColor: theme.headFill,
          textColor: theme.headText,
          fontStyle: 'bold',
      },
      alternateRowStyles: {
          fillColor: theme.altRowFill,
      },
      didDrawPage: () => {
        drawThemedHeaderAndFooter({
          doc,
          teacherData,
          instituteData,
          title,
          themeKey,
          marginX,
        });
      },
    });

    if (index < headers.length - 1) {
      doc.addPage();
    }
  });

  doc.save(`${title.replace(/ /g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`);
};

export const downloadExcel = (title: string, headers: string[][], bodies: any[][][]) => {
  const wb = XLSX.utils.book_new();

  headers.forEach((header, index) => {
    const body = bodies[index];
    const ws = XLSX.utils.aoa_to_sheet([header, ...body]);
    XLSX.utils.book_append_sheet(wb, ws, `Hoja ${index + 1}`);
  });

  XLSX.writeFile(wb, `${title.replace(/ /g, '_')}_${new Date().toISOString().split('T')[0]}.xlsx`);
};
