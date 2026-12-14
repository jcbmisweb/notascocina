import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { TeacherData, InstituteData, Student, InstrumentGrades, InstrumentoEvaluacion, PracticalExamEvaluation, Service, ServiceEvaluation, PracticeGroup } from '../types';
import { PDF_THEMES, PdfThemeKey, drawThemedHeaderAndFooter, resolvePdfThemeFromTitle } from './pdfTheme';

const PAGE_MARGIN = 12;

const drawHeaderAndFooter = (
    doc: jsPDF,
    teacherData: TeacherData,
    instituteData: InstituteData,
    title: string,
    themeKey: PdfThemeKey = 'institucional',
    subtitle?: string
) => {
    drawThemedHeaderAndFooter({
        doc,
        teacherData,
        instituteData,
        title,
        subtitle,
        themeKey,
        marginX: PAGE_MARGIN,
    });
};

export const generateAcademicReportPDF = (
    students: Student[],
    gradings: any, // Structure based on GestionAcademica calculations
    teacherData: TeacherData,
    instituteData: InstituteData,
    title: string = "Gestión Académica - Principal"
) => {
    const doc = new jsPDF('l', 'mm', 'a4'); // Landscape as per the table requirements
    const theme = PDF_THEMES.institucional;
    
    const didDrawPage = () => {
        drawHeaderAndFooter(doc, teacherData, instituteData, title, 'institucional', 'Resumen oficial de calificaciones del curso');
    };

    const fmt = (val: any) => (typeof val === 'number' && !isNaN(val) ? val.toFixed(2) : '-');

    // Body data construction
    const body = students.map(student => {
        const studentGrades = gradings.studentGrades?.[student.id] || {};
        const averages = studentGrades.averages || {};
        
        return [
            `${student.apellido1} ${student.apellido2}, ${student.nombre}`,
            // 1º Trimestre
            fmt(studentGrades.t1_ex1),
            fmt(studentGrades.t1_ex2),
            fmt(studentGrades.t1_serv),
            fmt(studentGrades.t1_prac),
            fmt(averages.t1),
            studentGrades.t1_status || '-',
            // 2º Trimestre
            fmt(studentGrades.t2_ex1),
            fmt(studentGrades.t2_ex2),
            fmt(studentGrades.t2_serv),
            fmt(studentGrades.t2_prac),
            fmt(averages.t2),
            studentGrades.t2_status || '-',
            // Recuperación & Final
            fmt(studentGrades.rec_ex),
            fmt(studentGrades.rec_prac),
            fmt(averages.rec),
            fmt(averages.final ?? averages.rec),
            studentGrades.final_status || '-'
        ];
    });

    autoTable(doc, {
        startY: 39,
        margin: { top: 39, left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: 18 },
        head: [
            [
                { content: 'Alumno', rowSpan: 2, styles: { valign: 'middle', halign: 'left' } },
                { content: '1º Trimestre', colSpan: 6, styles: { halign: 'center' } },
                { content: '2º Trimestre', colSpan: 6, styles: { halign: 'center' } },
                { content: 'Recup. y Final', colSpan: 5, styles: { halign: 'center' } }
            ],
            [
                'Ex1', 'Ex2', 'Serv', 'Prác', 'MEDIA', 'Estado T1',
                'Ex1', 'Ex2', 'Serv', 'Prác', 'MEDIA', 'Estado T2',
                'Ex REC', 'Prác REC', 'REC', 'FINAL', 'Estado Final'
            ]
        ],
        body: body,
        theme: 'grid',
        headStyles: { fillColor: theme.headFill, textColor: theme.headText, fontStyle: 'bold', fontSize: 6.5 },
        styles: { fontSize: 6.5, cellPadding: 1.5 },
        columnStyles: {
            0: { cellWidth: 38 },
            5: { fontStyle: 'bold' },
            6: { fontSize: 6 },
            11: { fontStyle: 'bold' },
            12: { fontSize: 6 },
            16: { fontStyle: 'bold' },
            17: { fontSize: 6 }
        },
        didParseCell: (data) => {
            if (data.section === 'body') {
                const student = students[data.row.index];
                const studentGrade = student ? gradings.studentGrades?.[student.id] : undefined;
                const finalPassed = studentGrade?.final_passed;

                if (finalPassed === true) {
                    data.cell.styles.fillColor = [232, 248, 238];
                } else if (finalPassed === false) {
                    data.cell.styles.fillColor = [254, 236, 236];
                }

                const col = data.column.index;
                const txt = String(data.cell.raw ?? '');
                if ((col === 6 || col === 12 || col === 17) && txt.startsWith('Suspenso')) {
                    data.cell.styles.textColor = [185, 28, 28];
                    data.cell.styles.fontStyle = 'bold';
                    data.cell.styles.fillColor = [254, 226, 226];
                } else if ((col === 6 || col === 12 || col === 17) && txt.startsWith('Aprobado')) {
                    data.cell.styles.textColor = [21, 128, 61];
                    data.cell.styles.fontStyle = 'bold';
                }
                if (col === 5 || col === 11 || col === 16) {
                    const num = parseFloat(txt);
                    const rowStatus = col === 5 ? String(data.row.raw?.[6] ?? '') : col === 11 ? String(data.row.raw?.[12] ?? '') : String(data.row.raw?.[17] ?? '');
                    if ((!isNaN(num) && num < 5) || rowStatus.startsWith('Suspenso')) {
                        data.cell.styles.textColor = [185, 28, 28];
                        data.cell.styles.fillColor = [254, 226, 226];
                    } else if (!isNaN(num) && num >= 5) {
                        data.cell.styles.textColor = [21, 128, 61];
                    }
                }
            }
        },
        didDrawPage: didDrawPage
    });

    doc.save(`${title.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`);
};

export const generateExamSchedulePDF = (
    examDate: string,
    scheduledStudents: { student: Student; entry: string; exit: string }[],
    teacherData: TeacherData,
    instituteData: InstituteData
) => {
    const doc = new jsPDF('l', 'mm', 'a4');
    const title = `Horario de Examen Práctico - ${examDate}`;
    const theme = PDF_THEMES.pc;
    
    const pageWidth = doc.internal.pageSize.getWidth();
    const colWidth = (pageWidth - 2 * PAGE_MARGIN - 10) / 2;
    const mid = Math.ceil(scheduledStudents.length / 2);
    
    const tableConfig = (body: any[][], startX: number) => ({
        startY: 39,
        margin: { top: 39, left: startX, bottom: 18 },
        tableWidth: colWidth,
        head: [['Orden', 'Hora Inicio', 'Hora Final', 'Nombre Alumno']],
        body: body,
        theme: 'grid' as const,
        headStyles: { fillColor: theme.headFill, textColor: theme.headText, fontStyle: 'bold' as const, fontSize: 10 },
        styles: { fontSize: 9, cellPadding: 2, halign: 'center' as const },
        alternateRowStyles: { fillColor: theme.altRowFill },
        columnStyles: { 3: { halign: 'left' as const, cellWidth: 'wrap' as const } },
        didDrawPage: () => {
            drawHeaderAndFooter(doc, teacherData, instituteData, title, 'pc', 'Procesos y Productos Culinarios');
        }
    });

    const leftBody = scheduledStudents.slice(0, mid).map((s, index) => [
        index + 1,
        s.entry,
        s.exit,
        `${s.student.apellido1} ${s.student.apellido2}, ${s.student.nombre}`
    ]);
    
    const rightBody = scheduledStudents.slice(mid).map((s, index) => [
        mid + index + 1,
        s.entry,
        s.exit,
        `${s.student.apellido1} ${s.student.apellido2}, ${s.student.nombre}`
    ]);

    autoTable(doc, tableConfig(leftBody, PAGE_MARGIN));
    autoTable(doc, tableConfig(rightBody, PAGE_MARGIN + colWidth + 10));

    doc.save(`Horario_Examen_${examDate}.pdf`);
};

export const generateEntryExitPDF = (
    date: string,
    type: string,
    reason: string,
    studentNames: string[],
    teacherData: TeacherData,
    instituteData: InstituteData
) => {
    const doc = new jsPDF('p', 'mm', 'a4');
    const title = `Hoja de Registro: ${type}`;
    const theme = PDF_THEMES.institucional;
    
    doc.setFontSize(11).setFont('helvetica', 'bold').setTextColor(40).text(`Fecha: ${date}`, PAGE_MARGIN, 44);
    doc.setFontSize(11).setFont('helvetica', 'bold').text(`Motivo:`, PAGE_MARGIN, 51);
    doc.setFontSize(11).setFont('helvetica', 'normal').text(reason, PAGE_MARGIN + 18, 51, { maxWidth: 165 });

    autoTable(doc, {
        startY: 63,
        margin: { top: 39, left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: 18 },
        head: [['Nº', 'Nombre del Alumno', 'Firma']],
        body: studentNames.map((name, i) => [i + 1, name, '']),
        theme: 'grid',
        headStyles: { fillColor: theme.headFill, textColor: theme.headText, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: theme.altRowFill },
        styles: { cellPadding: 5, minCellHeight: 15 },
        didDrawPage: () => {
            drawHeaderAndFooter(doc, teacherData, instituteData, title, 'institucional', 'Registro de asistencia / incidencia');
        }
    });

    doc.save(`Registro_${type.replace(/\s+/g, '_')}_${date}.pdf`);
};

export const generateStudentFilePDF = (
    student: Student,
    calculatedGrades: any,
    academicGrades: any,
    servicesData: any[],
    instrumentGrades: InstrumentGrades,
    pcInstrumentosEvaluacion: Record<string, InstrumentoEvaluacion>,
    practicalExamEvaluations: PracticalExamEvaluation[],
    teacherData: TeacherData,
    instituteData: InstituteData
) => {
    const doc = new jsPDF('p', 'mm', 'a4');
    const title = `Ficha de Alumno: ${student.nombre} ${student.apellido1}`;
    const theme = PDF_THEMES.institucional;
    
    const fullName = `${student.apellido1} ${student.apellido2}, ${student.nombre}`;
    
    const drawPageHeader = () => {
        drawHeaderAndFooter(doc, teacherData, instituteData, title, 'institucional', 'Ficha individual del alumno');
    };

    drawPageHeader();

    // --- STUDENT INFO ---
    doc.setFontSize(12).setFont('helvetica', 'bold').setTextColor(40).text('Datos del Alumno', PAGE_MARGIN, 45);
    doc.setFontSize(10).setFont('helvetica', 'normal').setTextColor(50);
    doc.text(`Nombre: ${fullName}`, PAGE_MARGIN, 52);
    doc.text(`NRE: ${student.nre || 'N/A'}`, PAGE_MARGIN, 57);
    doc.text(`Grupo: ${student.grupo || 'N/A'}`, PAGE_MARGIN, 62);
    doc.text(`Email: ${student.emailOficial || student.emailPersonal || 'N/A'}`, PAGE_MARGIN, 67);

    // --- SUMMARY GRADES ---
    doc.setFontSize(12).setFont('helvetica', 'bold').setTextColor(0).text('Resumen de Calificaciones (PC)', PAGE_MARGIN, 77);
    
    const summaryBody = [
        ['1º Trimestre', calculatedGrades?.serviceAverages?.t1?.toFixed(2) || '-', calculatedGrades?.practicalExams?.t1?.toFixed(2) || '-', academicGrades?.t1?.manualGrades?.media?.toFixed(2) || '-'],
        ['2º Trimestre', calculatedGrades?.serviceAverages?.t2?.toFixed(2) || '-', calculatedGrades?.practicalExams?.t2?.toFixed(2) || '-', academicGrades?.t2?.manualGrades?.media?.toFixed(2) || '-'],
        ['Nota Final', '-', '-', academicGrades?.final?.manualGrades?.media?.toFixed(2) || '-']
    ];

    autoTable(doc, {
        startY: 80,
        margin: { left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: 18 },
        head: [['Periodo', 'Media Servicios', 'Media Práctico', 'Media Final']],
        body: summaryBody,
        theme: 'grid',
        headStyles: { fillColor: theme.headFill, textColor: theme.headText, fontStyle: 'bold' },
        alternateRowStyles: { fillColor: theme.altRowFill },
    });

    let currentY = (doc as any).lastAutoTable.finalY + 12;

    // --- DETAILED EXAMS (TEÓRICO) ---
    doc.setFontSize(12).setFont('helvetica', 'bold').setTextColor(30).text('Detalle de Exámenes (Teórico PC)', PAGE_MARGIN, currentY);
    
    const examInstrument = Object.values(pcInstrumentosEvaluacion).find(inst => 
        inst.nombre?.toLowerCase() === 'examen' || inst.id?.toLowerCase() === 'examen'
    );

    if (examInstrument && examInstrument.activities) {
        const examRows: any[] = [];
        ['t1', 't2', 't3'].forEach(tri => {
            const activities = examInstrument.activities.filter(a => a.trimester === tri);
            activities.forEach(act => {
                const grade = instrumentGrades[student.id]?.[act.id];
                const g = typeof grade === 'object' && grade !== null ? grade : { normal: typeof grade === 'number' ? grade : null, rec1: null, rec2: null };
                const final = Math.max(g.normal ?? 0, g.rec1 ?? 0, g.rec2 ?? 0);
                examRows.push([
                    tri.toUpperCase(),
                    act.name,
                    g.normal?.toFixed(2) || '-',
                    g.rec1?.toFixed(2) || '-',
                    g.rec2?.toFixed(2) || '-',
                    final > 0 ? final.toFixed(2) : '-'
                ]);
            });
        });

        autoTable(doc, {
            startY: currentY + 3,
            margin: { top: 39, left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: 18 },
            head: [['Trim', 'Actividad', 'Normal', 'Rec 1', 'Rec 2', 'Final']],
            body: examRows,
            theme: 'grid',
            headStyles: { fillColor: PDF_THEMES.pc.headFill, textColor: PDF_THEMES.pc.headText, fontStyle: 'bold' },
            alternateRowStyles: { fillColor: PDF_THEMES.pc.altRowFill },
            didDrawPage: drawPageHeader
        });
        currentY = (doc as any).lastAutoTable.finalY + 12;
    }

    // --- DETAILED SERVICES ---
    if (currentY > 245) { doc.addPage(); currentY = 44; }
    doc.setFontSize(12).setFont('helvetica', 'bold').setTextColor(30).text('Detalle de Servicios (PC)', PAGE_MARGIN, currentY);

    if (servicesData && servicesData.length > 0) {
        const servicesRows = servicesData.map(s => [
            s.service.trimester.toUpperCase(),
            s.service.name,
            new Date(s.service.date).toLocaleDateString('es-ES'),
            s.individualGrade.toFixed(2),
            s.groupGrade.toFixed(2),
            s.studentGrade.toFixed(2)
        ]);

        autoTable(doc, {
            startY: currentY + 3,
            margin: { top: 39, left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: 18 },
            head: [['Trim', 'Servicio', 'Fecha', 'Nota Ind.', 'Nota Grp.', 'Nota Final']],
            body: servicesRows,
            theme: 'grid',
            headStyles: { fillColor: PDF_THEMES.pc.headFill, textColor: PDF_THEMES.pc.headText, fontStyle: 'bold' },
            alternateRowStyles: { fillColor: PDF_THEMES.pc.altRowFill },
            didDrawPage: drawPageHeader
        });
        currentY = (doc as any).lastAutoTable.finalY + 12;
    }

    // --- PRACTICAL EXAMS detalle ---
    if (currentY > 245) { doc.addPage(); currentY = 44; }
    doc.setFontSize(12).setFont('helvetica', 'bold').setTextColor(30).text('Exámenes Prácticos', PAGE_MARGIN, currentY);
    
    const studentEvals = practicalExamEvaluations.filter(e => e.studentId === student.id);
    if (studentEvals.length > 0) {
        const practicalRows = studentEvals.map(ev => [
            ev.examPeriod.toUpperCase(),
            ev.finalScore?.toFixed(2) || '-'
        ]);

        autoTable(doc, {
            startY: currentY + 3,
            margin: { top: 39, left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: 18 },
            head: [['Periodo', 'Calificación']],
            body: practicalRows,
            theme: 'grid',
            headStyles: { fillColor: PDF_THEMES.pc.headFill, textColor: PDF_THEMES.pc.headText, fontStyle: 'bold' },
            alternateRowStyles: { fillColor: PDF_THEMES.pc.altRowFill },
            didDrawPage: drawPageHeader
        });
    } else {
        doc.setFontSize(10).setFont('helvetica', 'italic').text('No hay exámenes prácticos registrados.', PAGE_MARGIN, currentY + 8);
    }

    doc.save(`Ficha_${student.apellido1}_${student.nombre}_${new Date().toISOString().split('T')[0]}.pdf`);
};

export const generateGenericTablePDF = (
    title: string,
    headers: any[][],
    body: any[][],
    teacherData: TeacherData,
    instituteData: InstituteData,
    explicitThemeKey?: PdfThemeKey
) => {
    const doc = new jsPDF('l', 'mm', 'a4');
    const resolvedTheme = explicitThemeKey || resolvePdfThemeFromTitle(title, 'institucional');
    const theme = PDF_THEMES[resolvedTheme];
    
    autoTable(doc, {
        startY: 39,
        margin: { top: 39, left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: 18 },
        head: headers,
        body: body,
        theme: 'grid',
        headStyles: { fillColor: theme.headFill, textColor: theme.headText, fontStyle: 'bold', fontSize: 8 },
        alternateRowStyles: { fillColor: theme.altRowFill },
        styles: { fontSize: 8, cellPadding: 2 },
        didDrawPage: () => {
            drawHeaderAndFooter(doc, teacherData, instituteData, title, resolvedTheme);
        }
    });

    doc.save(`${title.replace(/\s+/g, '_')}_${new Date().toISOString().split('T')[0]}.pdf`);
};

export const generateGroupsPDF = (
    practiceGroups: { id: string; name: string; studentIds: string[] }[],
    students: Student[],
    teacherData: TeacherData,
    instituteData: InstituteData
) => {
    const doc = new jsPDF('p', 'mm', 'a4');
    const title = 'Definición de Grupos de Práctica';
    const theme = PDF_THEMES.pc;
    
    const drawPageHeader = () => {
        drawHeaderAndFooter(doc, teacherData, instituteData, title, 'pc', 'Procesos y Productos Culinarios');
    };

    drawPageHeader();

    let currentY = 42;
    const studentMap = new Map(students.map(s => [s.id, s]));

    if (!practiceGroups || practiceGroups.length === 0) {
        doc.setFontSize(11).setFont('helvetica', 'italic').text('No hay grupos definidos.', PAGE_MARGIN, currentY);
    } else {
        practiceGroups.forEach((group) => {
            const members = (group.studentIds || [])
                .map(id => studentMap.get(id))
                .filter(Boolean) as Student[];

            members.sort((a, b) => (a.apellido1 || '').localeCompare(b.apellido1 || '') || (a.nombre || '').localeCompare(b.nombre || ''));

            if (currentY > 240) {
                doc.addPage();
                currentY = 42;
                drawPageHeader();
            }

            doc.setFontSize(12).setFont('helvetica', 'bold').setTextColor(...theme.titleColor);
            doc.text(`${group.name} (${members.length} miembros)`, PAGE_MARGIN, currentY);
            currentY += 4;

            const body = members.map((m, i) => [
                i + 1,
                `${m.apellido1 || ''} ${m.apellido2 || ''}, ${m.nombre || ''}`.trim(),
                m.grupo || '-'
            ]);

            autoTable(doc, {
                startY: currentY,
                margin: { top: 39, left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: 18 },
                head: [['Nº', 'Apellidos y Nombre', 'Grupo']],
                body: body.length > 0 ? body : [[{ content: 'Sin alumnos asignados en este grupo', colSpan: 3, styles: { halign: 'center', fontStyle: 'italic', textColor: 120 } }]],
                theme: 'grid',
                headStyles: { fillColor: theme.headFill, textColor: theme.headText, fontStyle: 'bold', fontSize: 9 },
                alternateRowStyles: { fillColor: theme.altRowFill },
                styles: { fontSize: 9, cellPadding: 2 },
                didDrawPage: drawPageHeader
            });

            currentY = (doc as any).lastAutoTable.finalY + 10;
        });

        const assignedIds = new Set((practiceGroups || []).flatMap(g => g.studentIds || []));
        const unassignedStudents = (students || []).filter(s => !assignedIds.has(s.id));

        if (unassignedStudents.length > 0) {
            if (currentY > 240) {
                doc.addPage();
                currentY = 42;
                drawPageHeader();
            }

            doc.setFontSize(12).setFont('helvetica', 'bold').setTextColor(180, 50, 50);
            doc.text(`Alumnos sin Grupo (${unassignedStudents.length})`, PAGE_MARGIN, currentY);
            currentY += 4;

            const unassignedBody = unassignedStudents
                .sort((a, b) => a.apellido1.localeCompare(b.apellido1))
                .map((m, i) => [
                    i + 1,
                    `${m.apellido1} ${m.apellido2}, ${m.nombre}`,
                    m.grupo || '-'
                ]);

            autoTable(doc, {
                startY: currentY,
                margin: { top: 39, left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: 18 },
                head: [['Nº', 'Apellidos y Nombre', 'Grupo']],
                body: unassignedBody,
                theme: 'grid',
                headStyles: { fillColor: [220, 38, 38], textColor: 255, fontStyle: 'bold', fontSize: 9 },
                styles: { fontSize: 9, cellPadding: 2 },
                didDrawPage: drawPageHeader
            });
        }
    }

    doc.save(`Grupos_de_Practica_${new Date().toISOString().split('T')[0]}.pdf`);
};

export const generateServicesReportPDF = (
    services: Service[],
    students: Student[],
    serviceEvaluations: ServiceEvaluation[],
    practiceGroups: PracticeGroup[],
    teacherData: TeacherData,
    instituteData: InstituteData
) => {
    const doc = new jsPDF('l', 'mm', 'a4');
    const title = 'Calificaciones y Control de Servicios';
    const theme = PDF_THEMES.pc;
    
    const drawPageHeader = () => {
        drawHeaderAndFooter(doc, teacherData, instituteData, title, 'pc', 'Procesos y Productos Culinarios');
    };

    const sortedServices = [...services].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const sortedStudents = [...students].sort((a, b) => a.apellido1.localeCompare(b.apellido1));

    const headers = [
        'Alumno',
        ...sortedServices.map(s => `${s.name}\n(${new Date(s.date).toLocaleDateString('es-ES')})`)
    ];

    const body = sortedStudents.map(student => {
        const row: any[] = [`${student.apellido1} ${student.apellido2}, ${student.nombre}`];
        sortedServices.forEach(service => {
            const evaluation = serviceEvaluations.find(e => e.serviceId === service.id);
            const individualEval = evaluation?.serviceDay.individualScores[student.id];
            
            let studentParticipated = false;
            let groupEvalSourceId: string | undefined = undefined;
            const studentPracticeGroup = practiceGroups.find(pg => pg.studentIds.includes(student.id));

            if (service.type === 'normal' && studentPracticeGroup) {
                studentParticipated = (service.assignedGroups.comedor || []).includes(studentPracticeGroup.id) || 
                                   (service.assignedGroups.takeaway || []).includes(studentPracticeGroup.id);
                groupEvalSourceId = studentPracticeGroup.id;
            } else if (service.type === 'agrupacion') {
                const studentAgrupacion = (service.agrupaciones || []).find(a => a.studentIds.includes(student.id));
                if (studentAgrupacion) {
                    studentParticipated = true;
                    groupEvalSourceId = studentAgrupacion.id;
                }
            }

            if (!studentParticipated) {
                row.push('-');
                return;
            }

            if (!evaluation) {
                row.push('Sin eval');
                return;
            }

            const isPresent = individualEval ? (individualEval.attendance ?? true) : true;
            if (!isPresent) {
                row.push('Falta');
                return;
            }

            const hasIndividualData = individualEval?.scores?.some(s => s !== null);
            let individualGrade = (individualEval?.scores || []).reduce((sum, score) => sum + (score || 0), 0);
            
            let groupGrade = 0;
            let hasGroupData = false;
            if (groupEvalSourceId) {
                const groupEval = evaluation.serviceDay.groupScores[groupEvalSourceId];
                if (groupEval) {
                    hasGroupData = groupEval.scores?.some(s => s !== null);
                    groupGrade = (groupEval.scores || []).reduce((sum, score) => sum + (score || 0), 0);
                }
            }

            if (!hasIndividualData && !hasGroupData) {
                row.push('-');
                return;
            }

            if (!hasIndividualData && hasGroupData) {
                individualGrade = groupGrade;
            }

            if (individualEval?.halveGroupScore) groupGrade /= 2;

            const finalServiceGrade = (individualGrade * 0.6) + (groupGrade * 0.4);
            row.push(finalServiceGrade.toFixed(2));
        });
        return row;
    });

    autoTable(doc, {
        startY: 39,
        margin: { top: 39, left: PAGE_MARGIN, right: PAGE_MARGIN, bottom: 18 },
        head: [headers],
        body: body,
        theme: 'grid',
        headStyles: { fillColor: theme.headFill, textColor: theme.headText, fontStyle: 'bold', fontSize: 8 },
        alternateRowStyles: { fillColor: theme.altRowFill },
        styles: { fontSize: 7, cellPadding: 2, halign: 'center' },
        columnStyles: {
            0: { halign: 'left', cellWidth: 50 }
        },
        didDrawPage: drawPageHeader
    });

    doc.save(`Calificaciones_Servicios_${new Date().toISOString().split('T')[0]}.pdf`);
};
