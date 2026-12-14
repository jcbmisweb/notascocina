import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { PracticalExamEvaluation, Student, TeacherData, InstituteData } from '../types';
import { FINAL_EXAM_SECTIONS, FINAL_EXAM_CHECKLIST } from '../data/examFinalRubric';
import { PDF_THEMES, drawThemedHeaderAndFooter } from '../services/pdfTheme';

export const downloadFinalPracticalExamPdf = (params: {
    student: Student;
    evaluation: PracticalExamEvaluation;
    teacherData: TeacherData;
    instituteData: InstituteData;
    periodLabel: string;
}) => {
    const { student, evaluation, teacherData, instituteData, periodLabel } = params;

    const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
    });

    const theme = PDF_THEMES.pc;
    const marginX = 12;
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();

    const drawHeader = () => {
        drawThemedHeaderAndFooter({
            doc,
            teacherData,
            instituteData,
            title: `EXAMEN PRÁCTICO: ${periodLabel.toUpperCase()}`,
            subtitle: `${student.apellido1} ${student.apellido2}, ${student.nombre}`,
            themeKey: 'pc',
            marginX,
        });
    };

    // Meta box
    const headerData = evaluation.headerData || {};
    const examDate = headerData.fecha || '15/09/2026';
    const startTime = headerData.horaInicio || '08:15';
    const duration = headerData.duracionMin || 90;
    const endTime = headerData.horaFinal || '09:45';

    doc.setFillColor(...theme.bannerFill);
    doc.setDrawColor(...theme.bannerBorder);
    doc.roundedRect(marginX, 38, pageWidth - (marginX * 2), 15, 2, 2, 'FD');

    doc.setFontSize(9);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`Alumno: ${student.apellido1} ${student.apellido2}, ${student.nombre}`, marginX + 4, 44);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(`Fecha: ${examDate}`, marginX + 4, 49.5);
    doc.text(`Hora inicio: ${startTime}`, marginX + 48, 49.5);
    doc.text(`Duración: ${duration} min`, marginX + 94, 49.5);
    doc.text(`Hora fin: ${endTime}`, marginX + 136, 49.5);

    let currentY = 56;

    // Build Rubric Table
    const tableBody: any[] = [];
    let totalScoreObtained = 0;

    FINAL_EXAM_SECTIONS.forEach(section => {
        tableBody.push([
            { content: section.title, colSpan: 5, styles: { fillColor: theme.bannerFill, fontStyle: 'bold', textColor: theme.titleColor } }
        ]);

        section.criteria.forEach(crit => {
            const scoreData = evaluation.scores?.[section.id]?.[crit.id];
            const scoreVal = scoreData?.score !== null && scoreData?.score !== undefined ? scoreData.score : null;
            if (scoreVal !== null) {
                totalScoreObtained += scoreVal;
            }

            tableBody.push([
                `${crit.name}\n(${crit.description})`,
                crit.type,
                `${crit.maxScore} pts`,
                scoreVal !== null ? `${scoreVal} pts` : '-',
                scoreData?.notes || ''
            ]);
        });
    });

    const finalScore10 = (totalScoreObtained / 10).toFixed(2);
    const isPassed = parseFloat(finalScore10) >= 5;

    autoTable(doc, {
        head: [['SECCIÓN / CRITERIO DE EVALUACIÓN', 'TIPO', 'MÁX.', 'NOTA', 'OBSERVACIONES TÉCNICAS']],
        body: tableBody,
        startY: currentY,
        margin: { top: 39, left: marginX, right: marginX, bottom: 18 },
        headStyles: { fillColor: theme.headFill, textColor: theme.headText, fontStyle: 'bold', fontSize: 8 },
        styles: { fontSize: 7.5, cellPadding: 2 },
        columnStyles: {
            0: { cellWidth: 80 },
            1: { cellWidth: 20, halign: 'center' },
            2: { cellWidth: 15, halign: 'center' },
            3: { cellWidth: 18, halign: 'center', fontStyle: 'bold' },
            4: { cellWidth: 'auto' }
        },
        theme: 'grid',
        didDrawPage: drawHeader,
    });

    currentY = (doc as any).lastAutoTable.finalY + 5;

    // Check if new page needed for totals and checklist
    if (currentY > pageHeight - 55) {
        doc.addPage();
        currentY = 42;
    }

    // Scores Summary Box
    doc.setFillColor(...(isPassed ? [232, 248, 238] as [number, number, number] : [254, 236, 236] as [number, number, number]));
    doc.setDrawColor(...(isPassed ? [134, 239, 172] as [number, number, number] : [252, 165, 165] as [number, number, number]));
    doc.roundedRect(marginX, currentY, pageWidth - (marginX * 2), 16, 2, 2, 'FD');

    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...(isPassed ? [21, 128, 61] as [number, number, number] : [185, 28, 28] as [number, number, number]));
    doc.text(`PUNTUACIÓN TOTAL OBTENIDA: ${totalScoreObtained.toFixed(1)} / 100`, marginX + 6, currentY + 7);
    doc.setFontSize(12);
    doc.text(`CALIFICACIÓN FINAL (ESCALA 0-10): ${finalScore10} (${isPassed ? 'APROBADO' : 'SUSPENSO'})`, marginX + 6, currentY + 13);

    currentY += 21;

    // Checklist Table
    const checklistBody: any[] = [];
    FINAL_EXAM_CHECKLIST.forEach(group => {
        group.items.forEach(item => {
            const isChecked = !!evaluation.checklist?.[item.id];
            checklistBody.push([
                group.title,
                item.label,
                isChecked ? '[ X ] SÍ' : '[   ] SÍ',
                !isChecked ? '[ X ] NO' : '[   ] NO'
            ]);
        });
    });

    autoTable(doc, {
        head: [['REQUISITOS OBLIGATORIOS (CHECKLIST)', 'CRITERIO ESPECÍFICO', 'CUMPLE', 'NO CUMPLE']],
        body: checklistBody,
        startY: currentY,
        margin: { top: 39, left: marginX, right: marginX, bottom: 18 },
        headStyles: { fillColor: theme.headFill, textColor: theme.headText, fontStyle: 'bold', fontSize: 8 },
        styles: { fontSize: 7.5, cellPadding: 2 },
        columnStyles: {
            0: { cellWidth: 65, fontStyle: 'bold' },
            1: { cellWidth: 55 },
            2: { cellWidth: 25, halign: 'center', fontStyle: 'bold' },
            3: { cellWidth: 25, halign: 'center', fontStyle: 'bold' }
        },
        theme: 'grid',
        didDrawPage: drawHeader,
    });

    const safeName = `${student.apellido1}_${student.nombre}_${periodLabel}`.replace(/[^a-zA-Z0-9_-]/g, '_');
    doc.save(`ExamenPractico_${safeName}.pdf`);
};
