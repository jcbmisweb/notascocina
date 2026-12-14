import jsPDF from 'jspdf';
import { InstituteData, TeacherData } from '../types';

export type PdfThemeKey = 'optativa' | 'pc' | 'proyecto' | 'institucional';

export interface PdfThemePalette {
  key: PdfThemeKey;
  label: string;
  headFill: [number, number, number];
  headText: [number, number, number];
  bannerFill: [number, number, number];
  bannerBorder: [number, number, number];
  accentStrip: [number, number, number];
  titleColor: [number, number, number];
  altRowFill: [number, number, number];
}

export const PDF_THEMES: Record<PdfThemeKey, PdfThemePalette> = {
  optativa: {
    key: 'optativa',
    label: 'Optativa',
    headFill: [22, 163, 74],       // Green 600
    headText: [255, 255, 255],
    bannerFill: [240, 253, 244],   // Green 50
    bannerBorder: [134, 239, 172], // Green 300
    accentStrip: [22, 163, 74],
    titleColor: [21, 128, 61],     // Green 700
    altRowFill: [247, 254, 249],
  },
  pc: {
    key: 'pc',
    label: 'Procesos y Productos Culinarios',
    headFill: [37, 99, 235],       // Blue 600
    headText: [255, 255, 255],
    bannerFill: [239, 246, 255],   // Blue 50
    bannerBorder: [147, 197, 253], // Blue 300
    accentStrip: [37, 99, 235],
    titleColor: [29, 78, 216],     // Blue 700
    altRowFill: [246, 250, 255],
  },
  proyecto: {
    key: 'proyecto',
    label: 'Proyecto Intermodular',
    headFill: [234, 88, 12],       // Orange 600
    headText: [255, 255, 255],
    bannerFill: [255, 247, 237],   // Orange 50
    bannerBorder: [253, 186, 116], // Orange 300
    accentStrip: [234, 88, 12],
    titleColor: [194, 65, 12],     // Orange 700
    altRowFill: [255, 251, 245],
  },
  institucional: {
    key: 'institucional',
    label: 'Institucional / Global',
    headFill: [250, 204, 21],      // Yellow 400
    headText: [66, 32, 6],         // Amber 950 (crisp dark text on yellow)
    bannerFill: [254, 252, 232],   // Yellow 50
    bannerBorder: [234, 179, 8],   // Yellow 500
    accentStrip: [234, 179, 8],
    titleColor: [133, 77, 14],     // Yellow 800
    altRowFill: [254, 252, 238],
  },
};

export function resolvePdfThemeFromTitle(title: string, fallback: PdfThemeKey = 'institucional'): PdfThemeKey {
  const lower = (title || '').toLowerCase();
  if (lower.includes('optativa') || lower.includes('cocina sostenible')) return 'optativa';
  if (lower.includes('proyecto')) return 'proyecto';
  if (
    lower.includes('productos culinarios') ||
    lower.includes('procesos') ||
    lower.includes('servicio') ||
    lower.includes('rotación') ||
    lower.includes('rotacion') ||
    lower.includes('brigada') ||
    lower.includes('práctico') ||
    lower.includes('practico')
  ) {
    return 'pc';
  }
  return fallback;
}

export const addSafeImageToPdf = (
  doc: jsPDF,
  imageData: string | null | undefined,
  x: number,
  y: number,
  w: number,
  h: number
) => {
  if (!imageData || typeof imageData !== 'string') return;
  if (!imageData.startsWith('data:image')) return;
  try {
    const header = imageData.split(';')[0] || '';
    const rawType = header.split('/')[1] || 'PNG';
    const imageType = rawType.toUpperCase() === 'JPG' ? 'JPEG' : rawType.toUpperCase();
    doc.addImage(imageData, imageType, x, y, w, h);
  } catch (e) {
    console.error('Error adding image to PDF:', e);
  }
};

export interface ThemedHeaderOptions {
  doc: jsPDF;
  teacherData: TeacherData;
  instituteData: InstituteData;
  title: string;
  subtitle?: string;
  themeKey?: PdfThemeKey;
  marginX?: number;
}

/**
 * Draws a modern, color-coded header card with Institute logo (left) & Teacher logo (right)
 * plus a styled footer. Returns recommended startY for tables (40mm).
 */
export function drawThemedHeaderAndFooter({
  doc,
  teacherData,
  instituteData,
  title,
  subtitle,
  themeKey = 'institucional',
  marginX = 12,
}: ThemedHeaderOptions): number {
  const theme = PDF_THEMES[themeKey] || PDF_THEMES.institucional;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const dateStr = new Date().toLocaleDateString('es-ES');

  const cardY = 8;
  const cardH = 26;
  const cardW = pageWidth - marginX * 2;

  // Header card container
  doc.setFillColor(...theme.bannerFill);
  doc.setDrawColor(...theme.bannerBorder);
  doc.setLineWidth(0.35);
  doc.roundedRect(marginX, cardY, cardW, cardH, 2.5, 2.5, 'FD');

  // Top accent bar inside card
  doc.setFillColor(...theme.accentStrip);
  doc.rect(marginX, cardY, cardW, 2.4, 'F');

  // Logos (Left = Institute, Right = Teacher)
  const logoSize = 17;
  const logoY = cardY + 5.5;
  if (instituteData?.logo) {
    addSafeImageToPdf(doc, instituteData.logo, marginX + 4, logoY, logoSize, logoSize);
  }
  if (teacherData?.logo) {
    addSafeImageToPdf(doc, teacherData.logo, pageWidth - marginX - 4 - logoSize, logoY, logoSize, logoSize);
  }

  // Center text
  const instName = (instituteData?.name || 'Centro de Formación Profesional').trim();
  const teacherName = (teacherData?.name || '').trim();
  const subParts = [
    teacherName ? `Docente: ${teacherName}` : null,
    subtitle || theme.label,
    dateStr,
  ].filter(Boolean);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(instName.toUpperCase(), pageWidth / 2, cardY + 8.2, { align: 'center' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13.5);
  doc.setTextColor(...theme.titleColor);
  doc.text(title, pageWidth / 2, cardY + 15.2, { align: 'center', maxWidth: cardW - 52 });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(subParts.join('  ·  '), pageWidth / 2, cardY + 21.8, { align: 'center' });

  // Footer
  doc.setDrawColor(...theme.bannerBorder);
  doc.setLineWidth(0.3);
  doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    [instName, teacherName].filter(Boolean).join(' · '),
    marginX,
    pageHeight - 8.5
  );

  const pageNum = (doc as any).internal.getNumberOfPages ? (doc as any).internal.getNumberOfPages() : 1;
  doc.text(`Página ${pageNum}`, pageWidth / 2, pageHeight - 8.5, { align: 'center' });
  doc.text(dateStr, pageWidth - marginX, pageHeight - 8.5, { align: 'right' });

  return cardY + cardH + 5; // 39mm
}
