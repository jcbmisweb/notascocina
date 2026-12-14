import React, { useEffect, useMemo, useState } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { useAppContext } from '../context/AppContext';
import { InstrumentoEvaluacion, Student } from '../types';
import StatCard from '../components/StatCard';
import ActionCard from '../components/ActionCard';
import {
    FileTextIcon,
    BookOpenIcon,
    PencilIcon,
    ClipboardListIcon,
    RotateCcwIcon,
    UsersIcon,
    AlertTriangleIcon,
    RefreshCwIcon,
    ChefHatIcon,
    SearchIcon,
} from '../components/icons';
import { ModalNotasExamenesTeoricos } from '../components/ModalNotasExamenesTeoricos';
import { ModalNotasExamenesPracticos } from '../components/ModalNotasExamenesPracticos';
import { StudentAvatar, formatStudentFullName } from '../components/StudentAvatar';
import { ExportButtons } from '../components/ExportButtons';
import {
    DEFAULT_MODULE_GRADING_RULE,
    applyGradeRounding,
    evaluateStudentPcPeriods,
    evaluateModularGrades,
    calculateStudentPcGradeComplete,
} from '../services/gradeCalculator';
import {
    calculateProyectoStudentAnalytics,
    getNumericValue,
} from '../services/academicAnalytics';
import { PDF_THEMES, drawThemedHeaderAndFooter } from '../services/pdfTheme';

interface ModuleDashboardViewProps {
    module: 'pc' | 'optativa' | 'proyecto';
    onNavigate: (view: string) => void;
}

const MODULE_NAMES: Record<string, string> = {
    pc: 'Productos Culinarios',
    optativa: 'Optativa: Cocina Sostenible',
    proyecto: 'Proyecto Intermodular',
};

interface PcBreakdown {
    t1Ex1: number | null;
    t1Ex2: number | null;
    t1Serv: number | null;
    t1Prac: number | null;
    t2Ex1: number | null;
    t2Ex2: number | null;
    t2Serv: number | null;
    t2Prac: number | null;
}

interface StudentModuleRow {
    student: Student;
    t1: number | null;
    t2: number | null;
    t3: number | null;
    rec: number | null;
    finalGrade: number | null;
    // Pass & blocking info per period/final
    t1Passed?: boolean;
    t1Blocked?: boolean;
    t1Status?: string;
    t2Passed?: boolean;
    t2Blocked?: boolean;
    t2Status?: string;
    t3Passed?: boolean;
    t3Blocked?: boolean;
    t3Status?: string;
    recPassed?: boolean;
    recBlocked?: boolean;
    recStatus?: string;
    finalPassed?: boolean;
    blockedByMinGrade?: boolean;
    statusText?: string;
    // PC specific
    femDisplay?: string;
    isFailedAcademic?: boolean;
    pcBreakdown?: PcBreakdown;
    // Proyecto specific
    groupName?: string | null;
    groupColorClass?: string;
    isCoord?: boolean;
    effectiveGrupal?: number | null;
    effectiveInd?: number | null;
    hasIssue?: boolean;
    motivoAjuste?: string;
}

const formatScore = (val: number | null | undefined): string => {
    if (val === null || val === undefined || isNaN(val)) return '-';
    return val.toFixed(2);
};

const getScoreClass = (val: number | null | undefined, isFinal = false, blocked = false): string => {
    if (val === null || val === undefined || isNaN(val)) return 'text-gray-400 font-normal';
    if (val < 5 || blocked) return isFinal ? 'text-red-700 font-bold' : 'text-red-600 font-semibold';
    return isFinal ? 'text-emerald-700 font-bold' : 'text-gray-900 font-semibold';
};

const calcColumnSummary = (
    rows: StudentModuleRow[],
    getVal: (r: StudentModuleRow) => number | null,
    getPassed: (r: StudentModuleRow) => boolean
) => {
    const evaluatedRows = rows.filter(r => {
        const v = getVal(r);
        return v !== null && v !== undefined && !isNaN(v);
    });
    if (evaluatedRows.length === 0) {
        return { avg: null as number | null, passed: 0, evaluated: 0 };
    }
    const sum = evaluatedRows.reduce((acc, r) => acc + (getVal(r) as number), 0);
    const passed = evaluatedRows.filter(r => getPassed(r)).length;
    return {
        avg: sum / evaluatedRows.length,
        passed,
        evaluated: evaluatedRows.length,
    };
};

const ModuleDashboardView: React.FC<ModuleDashboardViewProps> = ({ module, onNavigate }) => {
    const context = useAppContext();
    const [isResetting, setIsResetting] = useState(false);
    const [isExamModalOpen, setIsExamModalOpen] = useState(false);
    const [isPracticalModalOpen, setIsPracticalModalOpen] = useState(false);

    // Table controls
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedGroup, setSelectedGroup] = useState<string>('all');
    const [viewMode, setViewMode] = useState<'trimesters' | 'details'>('trimesters');

    useEffect(() => {
        setSearchTerm('');
        setSelectedGroup('all');
        setViewMode('trimesters');
    }, [module]);

    const [
        resultadosAprendizaje,
        criteriosEvaluacion,
        instrumentosEvaluacion,
        unidadesTrabajo,
    ] = useMemo(() => {
        if (module === 'optativa') {
            return [
                context.optativaResultadosAprendizaje,
                context.optativaCriteriosEvaluacion,
                context.optativaInstrumentosEvaluacion,
                context.optativaUnidadesTrabajo,
            ];
        }
        if (module === 'proyecto') {
            return [
                context.proyectoResultadosAprendizaje,
                context.proyectoCriteriosEvaluacion,
                context.proyectoInstrumentosEvaluacion,
                context.proyectoUnidadesTrabajo,
            ];
        }
        return [
            context.pcResultadosAprendizaje,
            context.pcCriteriosEvaluacion,
            context.pcInstrumentosEvaluacion,
            context.pcUnidadesTrabajo,
        ];
    }, [module, context]);

    const stats = useMemo(
        () => ({
            numRAs: Object.keys(resultadosAprendizaje || {}).length,
            numCriterios: Object.keys(criteriosEvaluacion || {}).length,
            numUTs: Object.keys(unidadesTrabajo || {}).length,
            numInstrumentos: Object.keys(instrumentosEvaluacion || {}).length,
        }),
        [resultadosAprendizaje, criteriosEvaluacion, unidadesTrabajo, instrumentosEvaluacion]
    );

    const moduleName = MODULE_NAMES[module];

    // Active (non-convalidated) students sorted alphabetically by surname
    const activeStudents = useMemo(() => {
        return [...context.students]
            .filter(student => !context.isStudentConvalidated(student.id, module))
            .sort((a, b) => formatStudentFullName(a).localeCompare(formatStudentFullName(b), 'es'));
    }, [context.students, context.isStudentConvalidated, module]);

    const availableGroups = useMemo(() => {
        const set = new Set<string>();
        activeStudents.forEach(s => {
            if (s.grupo && s.grupo.trim()) set.add(s.grupo.trim());
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
    }, [activeStudents]);

    const moduleRule = context.gradingRules?.[module] || DEFAULT_MODULE_GRADING_RULE;

    const isPcInstRequired = (instrumentKey: 'examen' | 'servicios' | 'practico'): boolean => {
        const list = Object.values(context.pcInstrumentosEvaluacion || {}) as InstrumentoEvaluacion[];
        if (instrumentKey === 'examen') {
            const inst = list.find(i => i.nombre?.toLowerCase() === 'examen' || i.id?.toLowerCase() === 'examen');
            return inst ? inst.requiereMinimo !== false : true;
        }
        if (instrumentKey === 'servicios') {
            const inst = list.find(i => i.nombre?.toLowerCase().includes('servicio'));
            return inst ? inst.requiereMinimo !== false : true;
        }
        const inst = list.find(i => {
            const n = i.nombre?.toLowerCase() || '';
            return n.includes('práctico') || n.includes('practico');
        });
        return inst ? inst.requiereMinimo !== false : true;
    };

    const isBreakdownCellFailing = (val: number | null | undefined, instrumentKey: 'examen' | 'servicios' | 'practico'): boolean => {
        if (val === null || val === undefined || isNaN(val)) return false;
        if (!moduleRule.requireMinGradeToPass) return val < 5;
        if (!isPcInstRequired(instrumentKey)) return val < 5;
        return val < moduleRule.minGradeToPass;
    };

    // Calculate accurate trimester and final grades for each active student (matching FichaAlumno & GestionAcademica)
    const studentRows: StudentModuleRow[] = useMemo(() => {
        const examInstrument = (Object.values(context.pcInstrumentosEvaluacion || {}) as InstrumentoEvaluacion[]).find(
            inst => inst.nombre?.toLowerCase() === 'examen' || inst.id?.toLowerCase() === 'examen'
        );

        const getPcExamScore = (studentId: string, periodKey: 't1' | 't2', index: 0 | 1): number | null => {
            let val: number | null = null;
            if (examInstrument) {
                const activitiesInPeriod = (examInstrument.activities || []).filter(a => a.trimester === periodKey);
                const activity = activitiesInPeriod[index];
                if (activity) {
                    const direct = getNumericValue(context.instrumentGrades[studentId]?.[activity.id]);
                    if (direct !== null) val = direct;
                }
            }
            if (val === null) {
                const manualKey = index === 0 ? 'examen1' : 'examen2';
                const manualVal = context.academicGrades[studentId]?.[periodKey]?.manualGrades?.[manualKey];
                val = getNumericValue(manualVal);
            }
            if (val !== null && moduleRule.roundInstruments) {
                return applyGradeRounding(val, moduleRule.roundingMode);
            }
            return val;
        };

        const getEffCalc = (val: number | null | undefined): number | null => {
            if (val === null || val === undefined || isNaN(val)) return null;
            return moduleRule.roundInstruments ? applyGradeRounding(val, moduleRule.roundingMode) : val;
        };

        return activeStudents.map(student => {
            if (module === 'pc') {
                const periodEvals = evaluateStudentPcPeriods(
                    context.academicGrades[student.id],
                    context.calculatedStudentGrades[student.id],
                    student.id,
                    context.instrumentGrades,
                    context.pcInstrumentosEvaluacion,
                    moduleRule
                );
                const periodAverages: Record<string, number | null> = {};
                Object.keys(periodEvals).forEach(k => {
                    periodAverages[k] = periodEvals[k].roundedAverage;
                });
                const complete = calculateStudentPcGradeComplete(
                    periodAverages,
                    context.femConfigs[student.id],
                    context.pcFemSettings,
                    moduleRule,
                    periodEvals
                );

                let femDisplay = 'No aplica';
                if (complete.isFctActive) {
                    femDisplay = 'FCT (No modifica)';
                } else if (complete.isFemActive && complete.femGrade !== null) {
                    femDisplay = complete.isFailedAcademic
                        ? `FEM ${complete.femGrade.toFixed(2)} (PC suspenso)`
                        : `FEM ${complete.femGrade.toFixed(2)}`;
                }

                const calc = context.calculatedStudentGrades[student.id];

                return {
                    student,
                    t1: periodAverages.t1 ?? null,
                    t2: periodAverages.t2 ?? null,
                    t3: null,
                    rec: periodAverages.rec ?? null,
                    finalGrade: complete.finalGrade ?? null,
                    t1Passed: periodEvals.t1?.isPassed ?? false,
                    t1Blocked: periodEvals.t1?.blockedByMinGrade ?? false,
                    t1Status: periodEvals.t1?.statusText ?? '-',
                    t2Passed: periodEvals.t2?.isPassed ?? false,
                    t2Blocked: periodEvals.t2?.blockedByMinGrade ?? false,
                    t2Status: periodEvals.t2?.statusText ?? '-',
                    recPassed: periodEvals.rec?.isPassed ?? false,
                    recBlocked: periodEvals.rec?.blockedByMinGrade ?? false,
                    recStatus: periodEvals.rec?.statusText ?? '-',
                    finalPassed: complete.finalGrade !== null && !complete.isFailedAcademic,
                    blockedByMinGrade: complete.blockedByMinGrade,
                    statusText: complete.statusText,
                    femDisplay,
                    isFailedAcademic: complete.isFailedAcademic,
                    pcBreakdown: {
                        t1Ex1: getPcExamScore(student.id, 't1', 0),
                        t1Ex2: getPcExamScore(student.id, 't1', 1),
                        t1Serv: getEffCalc(calc?.serviceAverages?.t1),
                        t1Prac: getEffCalc(calc?.practicalExams?.t1),
                        t2Ex1: getPcExamScore(student.id, 't2', 0),
                        t2Ex2: getPcExamScore(student.id, 't2', 1),
                        t2Serv: getEffCalc(calc?.serviceAverages?.t2),
                        t2Prac: getEffCalc(calc?.practicalExams?.t2),
                    },
                };
            }

            if (module === 'optativa') {
                const modEval = evaluateModularGrades(
                    student.id,
                    context.instrumentGrades,
                    context.optativaInstrumentosEvaluacion,
                    context.calculatedStudentGrades[student.id],
                    moduleRule
                );
                const storedOpt =
                    context.courseGrades[student.id]?.['Optativa'] ||
                    context.courseGrades[student.id]?.['optativa'] ||
                    context.courseGrades[student.id]?.['Optativo'] ||
                    context.courseGrades[student.id]?.['Cocina Sostenible'] ||
                    {};

                const t1 = modEval.t1 ?? applyGradeRounding(getNumericValue(storedOpt.t1), moduleRule.roundingMode);
                const t2 = modEval.t2 ?? applyGradeRounding(getNumericValue(storedOpt.t2), moduleRule.roundingMode);
                const t3 = modEval.t3 ?? applyGradeRounding(getNumericValue(storedOpt.t3), moduleRule.roundingMode);
                const rec = applyGradeRounding(getNumericValue(storedOpt.rec), moduleRule.roundingMode);

                const validTrims = [t1, t2, t3].filter((g): g is number => g !== null && !isNaN(g));
                const ordinaryFinal =
                    modEval.final ??
                    (validTrims.length > 0
                        ? applyGradeRounding(validTrims.reduce((a, b) => a + b, 0) / validTrims.length, moduleRule.roundingMode)
                        : applyGradeRounding(getNumericValue((storedOpt as any).final), moduleRule.roundingMode));

                const finalGrade = rec !== null ? rec : ordinaryFinal;
                const recOverrides = rec !== null;
                const finalPassed = recOverrides
                    ? rec >= 5
                    : modEval.final !== null
                        ? modEval.periods.final.isPassed
                        : (finalGrade !== null && finalGrade >= 5);
                const blockedFinal = recOverrides ? false : modEval.periods.final.blockedByMinGrade;
                const statusText = recOverrides
                    ? (finalPassed ? 'Aprobado (Rec.)' : 'Suspenso')
                    : (modEval.final !== null ? modEval.periods.final.statusText : (finalGrade === null ? '-' : finalPassed ? 'Aprobado' : 'Suspenso'));

                return {
                    student,
                    t1,
                    t2,
                    t3,
                    rec,
                    finalGrade,
                    t1Passed: modEval.t1 !== null ? modEval.periods.t1.isPassed : (t1 !== null && t1 >= 5),
                    t1Blocked: modEval.periods.t1.blockedByMinGrade,
                    t1Status: modEval.periods.t1.statusText,
                    t2Passed: modEval.t2 !== null ? modEval.periods.t2.isPassed : (t2 !== null && t2 >= 5),
                    t2Blocked: modEval.periods.t2.blockedByMinGrade,
                    t2Status: modEval.periods.t2.statusText,
                    t3Passed: modEval.t3 !== null ? modEval.periods.t3.isPassed : (t3 !== null && t3 >= 5),
                    t3Blocked: modEval.periods.t3.blockedByMinGrade,
                    t3Status: modEval.periods.t3.statusText,
                    recPassed: rec !== null && rec >= 5,
                    recBlocked: false,
                    recStatus: rec !== null ? (rec >= 5 ? 'Aprobado' : 'Suspenso') : '-',
                    finalPassed,
                    blockedByMinGrade: blockedFinal,
                    statusText,
                };
            }

            // Proyecto Intermodular
            const proyAnalytics = calculateProyectoStudentAnalytics(
                student.id,
                context.proyectoGroups,
                context.proyectoEvaluations,
                context.courseGrades
            );
            const modEval = evaluateModularGrades(
                student.id,
                context.instrumentGrades,
                context.proyectoInstrumentosEvaluacion,
                context.calculatedStudentGrades[student.id],
                moduleRule,
                {
                    proyectoGroups: context.proyectoGroups,
                    proyectoEvaluations: context.proyectoEvaluations,
                    courseGrades: context.courseGrades,
                }
            );
            const storedProy =
                context.courseGrades[student.id]?.['Proyecto'] ||
                context.courseGrades[student.id]?.['proyecto'] ||
                context.courseGrades[student.id]?.['Proyecto Intermodular'] ||
                {};

            const t1 = modEval.t1 ?? applyGradeRounding(getNumericValue(storedProy.t1), moduleRule.roundingMode);
            const t2 = modEval.t2 ?? applyGradeRounding(getNumericValue(storedProy.t2), moduleRule.roundingMode);
            const t3 = applyGradeRounding(proyAnalytics.finalGrade ?? null, moduleRule.roundingMode) ?? modEval.t3 ?? applyGradeRounding(getNumericValue(storedProy.t3), moduleRule.roundingMode);
            const rec = applyGradeRounding(getNumericValue(storedProy.rec), moduleRule.roundingMode);

            const validTrims = [t1, t2, t3].filter((g): g is number => g !== null && !isNaN(g));
            const ordinaryFinal =
                applyGradeRounding(proyAnalytics.finalGrade ?? null, moduleRule.roundingMode) ??
                modEval.final ??
                applyGradeRounding(getNumericValue((storedProy as any).final), moduleRule.roundingMode) ??
                (validTrims.length > 0 ? applyGradeRounding(validTrims.reduce((a, b) => a + b, 0) / validTrims.length, moduleRule.roundingMode) : null);

            const ev = context.proyectoEvaluations?.studentEvaluations?.[student.id];
            const grp = context.proyectoGroups.find(g => (g.studentIds || []).includes(student.id));
            const isCoord = grp?.coordinadorId === student.id;
            const effectiveGrupal =
                ev?.notaGrupal ?? (grp ? context.proyectoEvaluations?.groupGrades?.[grp.id] ?? null : null);
            const effectiveInd = ev?.notaIndividual ?? null;
            const hasIssue = Boolean(ev && (!ev.collaborated || Boolean(ev.motivoAjuste)));
            const finalGrade =
                rec !== null
                    ? rec
                    : ordinaryFinal ?? (ev?.finalGrade !== undefined && ev?.finalGrade !== null ? applyGradeRounding(Number(ev.finalGrade), moduleRule.roundingMode) : null);

            const recOverrides = rec !== null;
            const hasFailedSections = modEval.periods.final.failedSections.length > 0;
            const blockedFinal = Boolean(!recOverrides && moduleRule.requireMinGradeToPass && finalGrade !== null && finalGrade >= 5 && hasFailedSections);
            const finalPassed = finalGrade !== null && finalGrade >= 5 && !blockedFinal;
            const statusText = recOverrides
                ? (finalPassed ? 'Aprobado (Rec.)' : 'Suspenso')
                : blockedFinal
                    ? modEval.periods.final.statusText
                    : finalGrade === null
                        ? '-'
                        : finalPassed
                            ? 'Aprobado'
                            : 'Suspenso';

            return {
                student,
                t1,
                t2,
                t3,
                rec,
                finalGrade,
                t1Passed: modEval.t1 !== null ? modEval.periods.t1.isPassed : (t1 !== null && t1 >= 5),
                t1Blocked: modEval.periods.t1.blockedByMinGrade,
                t1Status: modEval.periods.t1.statusText,
                t2Passed: modEval.t2 !== null ? modEval.periods.t2.isPassed : (t2 !== null && t2 >= 5),
                t2Blocked: modEval.periods.t2.blockedByMinGrade,
                t2Status: modEval.periods.t2.statusText,
                t3Passed: modEval.t3 !== null ? modEval.periods.t3.isPassed : (t3 !== null && t3 >= 5),
                t3Blocked: modEval.periods.t3.blockedByMinGrade,
                t3Status: modEval.periods.t3.statusText,
                recPassed: rec !== null && rec >= 5,
                recBlocked: false,
                recStatus: rec !== null ? (rec >= 5 ? 'Aprobado' : 'Suspenso') : '-',
                finalPassed,
                blockedByMinGrade: blockedFinal,
                statusText,
                groupName: grp?.name ?? null,
                groupColorClass: grp?.color?.split(' ')[0] || 'bg-purple-500',
                isCoord,
                effectiveGrupal: effectiveGrupal !== null ? Number(effectiveGrupal) : null,
                effectiveInd: effectiveInd !== null ? Number(effectiveInd) : null,
                hasIssue,
                motivoAjuste: ev?.motivoAjuste,
            };
        });
    }, [
        activeStudents,
        module,
        moduleRule,
        context.academicGrades,
        context.calculatedStudentGrades,
        context.instrumentGrades,
        context.pcInstrumentosEvaluacion,
        context.optativaInstrumentosEvaluacion,
        context.proyectoInstrumentosEvaluacion,
        context.femConfigs,
        context.pcFemSettings,
        context.courseGrades,
        context.proyectoGroups,
        context.proyectoEvaluations,
    ]);

    const hasOptativaT3 = useMemo(() => {
        if (module !== 'optativa') return false;
        return studentRows.some(r => r.t3 !== null);
    }, [module, studentRows]);

    const showT3Column = module === 'proyecto' || hasOptativaT3;

    // Filter rows by search & group
    const filteredRows = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        return studentRows.filter(row => {
            if (selectedGroup !== 'all' && (row.student.grupo || '') !== selectedGroup) {
                return false;
            }
            if (!q) return true;
            const fullName = formatStudentFullName(row.student).toLowerCase();
            const group = (row.student.grupo || '').toLowerCase();
            const proyGroup = (row.groupName || '').toLowerCase();
            return fullName.includes(q) || group.includes(q) || proyGroup.includes(q);
        });
    }, [studentRows, searchTerm, selectedGroup]);

    // Summary stats across filtered rows
    const summaryStats = useMemo(() => {
        return {
            t1: calcColumnSummary(filteredRows, r => r.t1, r => Boolean(r.t1Passed)),
            t2: calcColumnSummary(filteredRows, r => r.t2, r => Boolean(r.t2Passed)),
            t3: calcColumnSummary(filteredRows, r => r.t3, r => Boolean(r.t3Passed)),
            rec: calcColumnSummary(filteredRows, r => r.rec, r => Boolean(r.recPassed)),
            final: calcColumnSummary(filteredRows, r => r.finalGrade, r => Boolean(r.finalPassed)),
        };
    }, [filteredRows]);

    const handleResetCurriculum = async () => {
        if (
            window.confirm(
                `¿Deseas restablecer los RAs, Criterios, UTs e Instrumentos oficiales para el módulo ${moduleName} y sincronizarlos con la nube?`
            )
        ) {
            setIsResetting(true);
            try {
                await context.handleResetModuleCurricularData(module);
            } finally {
                setIsResetting(false);
            }
        }
    };

    // Export current trimester grade list to PDF or Excel
    const buildExportData = () => {
        const headers: string[] = ['Nº', 'Alumno', 'Grupo'];
        if (module === 'pc' && viewMode === 'details') {
            headers.push(
                'T1 Ex.1',
                'T1 Ex.2',
                'T1 Serv.',
                'T1 Prác.',
                'T2 Ex.1',
                'T2 Ex.2',
                'T2 Serv.',
                'T2 Prác.',
                'Nota Final',
                'Estado'
            );
        } else if (module === 'proyecto' && viewMode === 'details') {
            headers.push('Restaurante / Equipo', 'Nota Grupal', 'Nota Indiv.', 'Observación', 'Nota Final', 'Estado');
        } else {
            if (module === 'proyecto') headers.push('Restaurante / Equipo');
            headers.push('1º Trimestre', '2º Trimestre');
            if (showT3Column) headers.push('3º Trimestre');
            headers.push('Recuperación');
            if (module === 'pc') headers.push('Prácticas (FEM/FCT)');
            headers.push('Nota Final', 'Estado');
        }

        const rows = filteredRows.map((row, idx) => {
            const base = [String(idx + 1), formatStudentFullName(row.student), row.student.grupo || '-'];
            if (module === 'pc' && viewMode === 'details') {
                const b = row.pcBreakdown;
                return [
                    ...base,
                    formatScore(b?.t1Ex1),
                    formatScore(b?.t1Ex2),
                    formatScore(b?.t1Serv),
                    formatScore(b?.t1Prac),
                    formatScore(b?.t2Ex1),
                    formatScore(b?.t2Ex2),
                    formatScore(b?.t2Serv),
                    formatScore(b?.t2Prac),
                    formatScore(row.finalGrade),
                    row.statusText || '-',
                ];
            }
            if (module === 'proyecto' && viewMode === 'details') {
                return [
                    ...base,
                    row.groupName || 'Sin grupo',
                    formatScore(row.effectiveGrupal),
                    formatScore(row.effectiveInd),
                    row.hasIssue ? row.motivoAjuste || 'No colaboró' : 'Normal',
                    formatScore(row.finalGrade),
                    row.statusText || '-',
                ];
            }
            if (module === 'proyecto') {
                base.push(row.groupName || 'Sin grupo');
            }
            base.push(
                row.t1Blocked ? `${formatScore(row.t1)} (${row.t1Status})` : formatScore(row.t1),
                row.t2Blocked ? `${formatScore(row.t2)} (${row.t2Status})` : formatScore(row.t2)
            );
            if (showT3Column) {
                base.push(row.t3Blocked ? `${formatScore(row.t3)} (${row.t3Status})` : formatScore(row.t3));
            }
            base.push(formatScore(row.rec));
            if (module === 'pc') base.push(row.femDisplay || 'No aplica');
            base.push(formatScore(row.finalGrade), row.statusText || '-');
            return base;
        });

        return { headers, rows };
    };

    const handleExportPdf = () => {
        const { headers, rows } = buildExportData();
        const doc = new jsPDF(headers.length > 8 ? 'l' : 'p', 'mm', 'a4');
        const theme = PDF_THEMES[module];
        const marginX = 12;
        const pdfTitle = `Notas por Trimestre — ${moduleName}`;
        const pdfSubtitle = viewMode === 'details'
            ? `Desglose detallado (${filteredRows.length} alumnos activos)`
            : `Resumen por trimestres (${filteredRows.length} alumnos activos)`;

        autoTable(doc, {
            startY: 39,
            margin: { top: 39, left: marginX, right: marginX, bottom: 18 },
            head: [headers],
            body: rows,
            theme: 'grid',
            headStyles: { fillColor: theme.headFill, textColor: theme.headText, fontSize: 8, fontStyle: 'bold' },
            styles: { fontSize: 8, cellPadding: 2.2 },
            columnStyles: {
                0: { halign: 'center', cellWidth: 10 },
                1: { halign: 'left' },
            },
            didParseCell: (data) => {
                if (data.section === 'body') {
                    const rowData = filteredRows[data.row.index];
                    if (!rowData) return;
                    if (rowData.finalGrade !== null) {
                        if (rowData.finalPassed) {
                            data.cell.styles.fillColor = [232, 248, 238];
                            if (data.column.index >= headers.length - 2) {
                                data.cell.styles.textColor = [21, 128, 61];
                                data.cell.styles.fontStyle = 'bold';
                            }
                        } else {
                            data.cell.styles.fillColor = [254, 236, 236];
                            if (data.column.index >= headers.length - 2) {
                                data.cell.styles.textColor = [185, 28, 28];
                                data.cell.styles.fontStyle = 'bold';
                            }
                        }
                    }
                    const rawText = String(data.cell.raw ?? '');
                    if (rawText.includes('(Suspenso')) {
                        data.cell.styles.textColor = [185, 28, 28];
                        data.cell.styles.fontStyle = 'bold';
                    }
                }
            },
            didDrawPage: () => {
                drawThemedHeaderAndFooter({
                    doc,
                    teacherData: context.teacherData,
                    instituteData: context.instituteData,
                    title: pdfTitle,
                    subtitle: pdfSubtitle,
                    themeKey: module,
                    marginX,
                });
            },
        });

        const safeMod = moduleName.replace(/[^a-zA-Z0-9]+/g, '_');
        doc.save(`Notas_Trimestres_${safeMod}_${new Date().toISOString().slice(0, 10)}.pdf`);
    };

    const handleExportExcel = () => {
        const { headers, rows } = buildExportData();
        const wb = XLSX.utils.book_new();
        const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);
        XLSX.utils.book_append_sheet(wb, ws, 'Notas por Trimestre');
        const safeMod = moduleName.replace(/[^a-zA-Z0-9]+/g, '_');
        XLSX.writeFile(wb, `Notas_Trimestres_${safeMod}_${new Date().toISOString().slice(0, 10)}.xlsx`);
    };

    return (
        <div>
            <header className="mb-8 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                    <h1 className="text-3xl font-bold text-gray-800">Resumen del Módulo: {moduleName}</h1>
                    <p className="text-gray-500 mt-1">
                        Visión general de la configuración, currículo y notas por trimestre de cada alumno.
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                    {module === 'proyecto' ? (
                        <button
                            onClick={() => onNavigate('proyecto-evaluacion')}
                            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-lg shadow-sm transition"
                        >
                            <UsersIcon className="w-4 h-4" />
                            Evaluar Proyecto (Grupal / Individual)
                        </button>
                    ) : (
                        <>
                            <button
                                onClick={() => setIsExamModalOpen(true)}
                                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-sm transition"
                            >
                                <PencilIcon className="w-4 h-4" />
                                Acción Rápida: Notas Exámenes Teóricos
                            </button>
                            {module === 'pc' && (
                                <button
                                    onClick={() => setIsPracticalModalOpen(true)}
                                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg shadow-sm transition"
                                >
                                    <ClipboardListIcon className="w-4 h-4" />
                                    Notas Directas Ex. Prácticos
                                </button>
                            )}
                        </>
                    )}
                    <button
                        onClick={handleResetCurriculum}
                        disabled={isResetting}
                        className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg shadow-sm hover:bg-gray-50 hover:text-blue-600 transition disabled:opacity-50"
                        title="Restaura la estructura oficial de RAs, Criterios, UTs y asociaciones de este módulo"
                    >
                        <RotateCcwIcon
                            className={`w-4 h-4 ${isResetting ? 'animate-spin text-blue-600' : 'text-gray-500'}`}
                        />
                        {isResetting ? 'Restableciendo...' : 'Restablecer Currículo Oficial'}
                    </button>
                </div>
            </header>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-6 mb-8">
                <StatCard icon={FileTextIcon} title="Resultados de Aprendizaje" value={stats.numRAs} color="#8b5cf6" />
                <StatCard icon={ClipboardListIcon} title="Criterios de Evaluación" value={stats.numCriterios} color="#3b82f6" />
                <StatCard icon={BookOpenIcon} title="Unidades de Trabajo" value={stats.numUTs} color="#10b981" />
                <StatCard icon={PencilIcon} title="Instrumentos" value={stats.numInstrumentos} color="#f59e0b" />
            </div>

            <div className="bg-white p-6 rounded-xl border border-gray-200 mb-6">
                <h2 className="text-xl font-bold text-gray-800 mb-5">Acciones del Módulo</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5">
                    {module === 'proyecto' ? (
                        <>
                            <ActionCard
                                icon={ClipboardListIcon}
                                title="Evaluación de Proyecto"
                                description="Poner notas grupales de restaurante y notas individuales con justificaciones"
                                onClick={() => onNavigate('proyecto-evaluacion')}
                                color="#7c3aed"
                            />
                            <ActionCard
                                icon={UsersIcon}
                                title="Definir Grupos de Proyecto"
                                description="Crea restaurantes y equipos independientes de cocina"
                                onClick={() => onNavigate('proyecto-grupos')}
                                color="#9333ea"
                            />
                            <ActionCard
                                icon={UsersIcon}
                                title="Coevaluación Diabólica"
                                description="Gestión de valoraciones cruzadas entre alumnos"
                                onClick={() => onNavigate('proyecto-coevaluacion')}
                                color="#dc2626"
                            />
                            <ActionCard
                                icon={FileTextIcon}
                                title="Gestionar RAs y Criterios"
                                description="Define los resultados de aprendizaje"
                                onClick={() => onNavigate(`${module}-ra`)}
                                color="#8b5cf6"
                            />
                            <ActionCard
                                icon={BookOpenIcon}
                                title="Gestionar Unidades de Trabajo"
                                description="Organiza las fases del proyecto"
                                onClick={() => onNavigate(`${module}-ut`)}
                                color="#10b981"
                            />
                            <ActionCard
                                icon={PencilIcon}
                                title="Gestionar Instrumentos"
                                description="Configura los retos y fases del proyecto"
                                onClick={() => onNavigate(`${module}-instrumentos`)}
                                color="#f59e0b"
                            />
                        </>
                    ) : (
                        <>
                            <ActionCard
                                icon={PencilIcon}
                                title="Notas Exámenes Teóricos"
                                description="Acceso rápido para calificar exámenes teóricos sin candados"
                                onClick={() => setIsExamModalOpen(true)}
                                color="#2563eb"
                            />
                            {module === 'pc' && (
                                <ActionCard
                                    icon={ClipboardListIcon}
                                    title="Notas Exámenes Prácticos"
                                    description="Introducir notas prácticas directamente o pegar desde Excel"
                                    onClick={() => setIsPracticalModalOpen(true)}
                                    color="#10b981"
                                />
                            )}
                            <ActionCard
                                icon={RefreshCwIcon}
                                title="Rotación de Brigada"
                                description="Cuadrante automático y sugerencias de puestos equitativos"
                                onClick={() => onNavigate('pc-rotacion-brigada')}
                                color="#059669"
                            />
                            <ActionCard
                                icon={ChefHatIcon}
                                title="Gestión Práctica"
                                description="Planifica servicios, elaboraciones y temporizador de pase"
                                onClick={() => onNavigate('pc-gestion-practica')}
                                color="#d97706"
                            />
                            <ActionCard
                                icon={FileTextIcon}
                                title="Gestionar RAs y Criterios"
                                description="Define los resultados de aprendizaje"
                                onClick={() => onNavigate(`${module}-ra`)}
                                color="#8b5cf6"
                            />
                            <ActionCard
                                icon={BookOpenIcon}
                                title="Gestionar Unidades de Trabajo"
                                description="Organiza las unidades didácticas"
                                onClick={() => onNavigate(`${module}-ut`)}
                                color="#10b981"
                            />
                            <ActionCard
                                icon={PencilIcon}
                                title="Gestionar Instrumentos"
                                description="Configura los instrumentos de evaluación"
                                onClick={() => onNavigate(`${module}-instrumentos`)}
                                color="#f59e0b"
                            />
                        </>
                    )}
                </div>
            </div>

            {/* Main Trimester Grades Listing */}
            <section className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                {/* Section Header & Actions */}
                <div className="p-6 border-b border-gray-200 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                    <div>
                        <h2 className="text-xl font-bold text-gray-900">
                            Listado de Alumnos y Notas por Trimestre
                        </h2>
                        <p className="text-sm text-gray-500 mt-0.5">
                            Consulta rápida de las calificaciones trimestrales y finales de los {activeStudents.length} alumnos activos en {moduleName}.
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                        {(module === 'pc' || module === 'proyecto') && (
                            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
                                <button
                                    type="button"
                                    onClick={() => setViewMode('trimesters')}
                                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
                                        viewMode === 'trimesters'
                                            ? 'bg-white text-gray-900 border border-gray-200'
                                            : 'text-gray-600 hover:text-gray-900'
                                    }`}
                                >
                                    Por Trimestres
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setViewMode('details')}
                                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
                                        viewMode === 'details'
                                            ? 'bg-white text-gray-900 border border-gray-200'
                                            : 'text-gray-600 hover:text-gray-900'
                                    }`}
                                >
                                    {module === 'pc' ? 'Desglose Instrumentos' : 'Detalle Grupal / Retos'}
                                </button>
                            </div>
                        )}

                        {module === 'pc' && (
                            <button
                                onClick={() => setIsExamModalOpen(true)}
                                className="text-xs font-semibold text-blue-700 hover:text-blue-900 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 transition inline-flex items-center gap-1.5"
                            >
                                <PencilIcon className="w-3.5 h-3.5" />
                                Editar Exámenes
                            </button>
                        )}
                        {module === 'proyecto' && (
                            <button
                                onClick={() => onNavigate('proyecto-evaluacion')}
                                className="text-xs font-semibold text-purple-700 hover:text-purple-900 px-3 py-1.5 rounded-lg border border-purple-200 bg-purple-50 hover:bg-purple-100 transition inline-flex items-center gap-1.5"
                            >
                                <PencilIcon className="w-3.5 h-3.5" />
                                Evaluar Proyecto
                            </button>
                        )}

                        <ExportButtons onExportPdf={handleExportPdf} onExportExcel={handleExportExcel} />
                    </div>
                </div>

                {/* Trimester Summary KPI Bar */}
                <div className="px-6 py-4 bg-gray-50/70 border-b border-gray-200 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                    <div className="bg-white border border-gray-200 rounded-lg px-3.5 py-2.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                            1º Trimestre
                        </p>
                        <div className="flex items-baseline justify-between mt-1">
                            <span className={`text-lg font-bold tabular-nums ${getScoreClass(summaryStats.t1.avg, true)}`}>
                                {formatScore(summaryStats.t1.avg)}
                            </span>
                            <span className="text-xs text-gray-500 tabular-nums">
                                {summaryStats.t1.evaluated > 0
                                    ? `${summaryStats.t1.passed}/${summaryStats.t1.evaluated} aprob.`
                                    : 'Sin notas'}
                            </span>
                        </div>
                    </div>

                    <div className="bg-white border border-gray-200 rounded-lg px-3.5 py-2.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                            2º Trimestre
                        </p>
                        <div className="flex items-baseline justify-between mt-1">
                            <span className={`text-lg font-bold tabular-nums ${getScoreClass(summaryStats.t2.avg, true)}`}>
                                {formatScore(summaryStats.t2.avg)}
                            </span>
                            <span className="text-xs text-gray-500 tabular-nums">
                                {summaryStats.t2.evaluated > 0
                                    ? `${summaryStats.t2.passed}/${summaryStats.t2.evaluated} aprob.`
                                    : 'Sin notas'}
                            </span>
                        </div>
                    </div>

                    {showT3Column && (
                        <div className="bg-white border border-gray-200 rounded-lg px-3.5 py-2.5">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                                3º Trimestre
                            </p>
                            <div className="flex items-baseline justify-between mt-1">
                                <span className={`text-lg font-bold tabular-nums ${getScoreClass(summaryStats.t3.avg, true)}`}>
                                    {formatScore(summaryStats.t3.avg)}
                                </span>
                                <span className="text-xs text-gray-500 tabular-nums">
                                    {summaryStats.t3.evaluated > 0
                                        ? `${summaryStats.t3.passed}/${summaryStats.t3.evaluated} aprob.`
                                        : 'Sin notas'}
                                </span>
                            </div>
                        </div>
                    )}

                    <div className="bg-white border border-gray-200 rounded-lg px-3.5 py-2.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                            Recuperación
                        </p>
                        <div className="flex items-baseline justify-between mt-1">
                            <span className={`text-lg font-bold tabular-nums ${getScoreClass(summaryStats.rec.avg, true)}`}>
                                {formatScore(summaryStats.rec.avg)}
                            </span>
                            <span className="text-xs text-gray-500 tabular-nums">
                                {summaryStats.rec.evaluated > 0
                                    ? `${summaryStats.rec.evaluated} eval.`
                                    : 'Sin notas'}
                            </span>
                        </div>
                    </div>

                    <div className="bg-white border border-gray-200 rounded-lg px-3.5 py-2.5">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-gray-500">
                            Media Final Grupo
                        </p>
                        <div className="flex items-baseline justify-between mt-1">
                            <span className={`text-lg font-bold tabular-nums ${getScoreClass(summaryStats.final.avg, true)}`}>
                                {formatScore(summaryStats.final.avg)}
                            </span>
                            <span className="text-xs text-gray-500 tabular-nums">
                                {summaryStats.final.evaluated > 0
                                    ? `${summaryStats.final.passed}/${summaryStats.final.evaluated} aprob.`
                                    : 'Sin notas'}
                            </span>
                        </div>
                    </div>
                </div>

                {/* Search & Group Filter Bar */}
                <div className="px-6 py-3.5 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[240px]">
                        <div className="relative flex-1 max-w-sm min-w-[200px]">
                            <SearchIcon className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                                type="text"
                                value={searchTerm}
                                onChange={e => setSearchTerm(e.target.value)}
                                placeholder="Buscar alumno o grupo..."
                                className="w-full pl-9 pr-3 py-1.5 text-sm border border-gray-300 rounded-lg bg-white text-gray-800 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                            />
                        </div>

                        {availableGroups.length > 1 && (
                            <select
                                value={selectedGroup}
                                onChange={e => setSelectedGroup(e.target.value)}
                                className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg bg-white text-gray-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                            >
                                <option value="all">Todos los grupos ({activeStudents.length})</option>
                                {availableGroups.map(grp => (
                                    <option key={grp} value={grp}>
                                        {grp}
                                    </option>
                                ))}
                            </select>
                        )}
                    </div>

                    <span className="text-xs font-medium text-gray-500 tabular-nums">
                        Mostrando {filteredRows.length} de {activeStudents.length} alumnos
                    </span>
                </div>

                {/* Active Rounding / Minimum Rules Bar */}
                {(moduleRule.roundingMode !== 'none' || moduleRule.requireMinGradeToPass) && (
                    <div className="px-6 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2.5">
                            <span className="font-bold inline-flex items-center gap-1.5">
                                <AlertTriangleIcon className="w-4 h-4 text-amber-700" />
                                Reglas activas:
                            </span>
                            {moduleRule.roundingMode !== 'none' && (
                                <span className="px-2 py-0.5 bg-white border border-amber-200 rounded font-medium">
                                    Redondeo: {moduleRule.roundingMode === 'standard' ? 'Matemático clásico' : moduleRule.roundingMode === 'standard_pass_only' ? 'Solo si aprueba (>=5)' : moduleRule.roundingMode === 'ceil' ? 'Siempre al alza' : 'Truncar a la baja'}
                                </span>
                            )}
                            {moduleRule.requireMinGradeToPass && (
                                <span className="px-2 py-0.5 bg-red-50 border border-red-200 text-red-700 rounded font-semibold">
                                    Mínimo obligatorio por apartado: {moduleRule.minGradeToPass.toFixed(2)}
                                </span>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => onNavigate(`${module}-instrumentos`)}
                            className="text-xs font-semibold text-purple-700 hover:text-purple-900 underline"
                        >
                            Cambiar reglas en Instrumentos
                        </button>
                    </div>
                )}

                {/* Data Table */}
                <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left border-collapse">
                        <thead className="text-[11px] font-semibold text-gray-500 uppercase tracking-wider bg-gray-50 border-b border-gray-200">
                            <tr>
                                <th className="px-4 py-3 text-center w-10">#</th>
                                <th className="px-4 py-3">Alumno</th>
                                {module === 'pc' && viewMode === 'details' ? (
                                    <>
                                        <th className="px-3 py-3 text-right">T1 Ex.1</th>
                                        <th className="px-3 py-3 text-right">T1 Ex.2</th>
                                        <th className="px-3 py-3 text-right">T1 Serv.</th>
                                        <th className="px-3 py-3 text-right">T1 Prác.</th>
                                        <th className="px-3 py-3 text-right border-l border-gray-200">T2 Ex.1</th>
                                        <th className="px-3 py-3 text-right">T2 Ex.2</th>
                                        <th className="px-3 py-3 text-right">T2 Serv.</th>
                                        <th className="px-3 py-3 text-right">T2 Prác.</th>
                                        <th className="px-4 py-3 text-right border-l border-gray-200 text-gray-900">
                                            Nota Final
                                        </th>
                                        <th className="px-4 py-3 text-left text-gray-700 bg-gray-100/70">Estado / Aviso</th>
                                    </>
                                ) : module === 'proyecto' && viewMode === 'details' ? (
                                    <>
                                        <th className="px-4 py-3">Restaurante / Grupo</th>
                                        <th className="px-4 py-3 text-right">Nota Grupal</th>
                                        <th className="px-4 py-3 text-right">Nota Indiv.</th>
                                        <th className="px-4 py-3">Colaboración / Motivo</th>
                                        <th className="px-4 py-3 text-right text-gray-900">Nota Final</th>
                                        <th className="px-4 py-3 text-left text-gray-700 bg-gray-100/70">Estado</th>
                                        <th className="px-4 py-3 text-center">Acción</th>
                                    </>
                                ) : (
                                    <>
                                        {module === 'proyecto' && (
                                            <th className="px-4 py-3">Restaurante / Grupo</th>
                                        )}
                                        <th className="px-4 py-3 text-right">1º Trimestre</th>
                                        <th className="px-4 py-3 text-right">2º Trimestre</th>
                                        {showT3Column && <th className="px-4 py-3 text-right">3º Trimestre</th>}
                                        <th className="px-4 py-3 text-right">Recuperación</th>
                                        {module === 'pc' && <th className="px-4 py-3">Prácticas (FEM/FCT)</th>}
                                        <th className="px-4 py-3 text-right text-gray-900 bg-gray-100/70">
                                            Nota Final
                                        </th>
                                        <th className="px-4 py-3 text-left text-gray-700 bg-gray-100/70 min-w-[165px]">
                                            Estado / Observación
                                        </th>
                                        {module === 'proyecto' && <th className="px-4 py-3 text-center">Acción</th>}
                                    </>
                                )}
                            </tr>
                        </thead>

                        <tbody className="divide-y divide-gray-100">
                            {filteredRows.length === 0 ? (
                                <tr>
                                    <td colSpan={14} className="px-6 py-10 text-center text-sm text-gray-500">
                                        {activeStudents.length === 0
                                            ? 'No hay alumnos activos en este módulo (todos los alumnos figuran como convalidados o no hay matrícula).'
                                            : 'No se encontraron alumnos que coincidan con el filtro aplicado.'}
                                    </td>
                                </tr>
                            ) : (
                                filteredRows.map((row, idx) => {
                                    const { student } = row;
                                    const rowToneClass =
                                        row.finalGrade === null
                                            ? 'bg-white hover:bg-gray-50/80'
                                            : row.finalPassed
                                                ? 'bg-emerald-50/85 hover:bg-emerald-100/80'
                                                : 'bg-red-50/85 hover:bg-red-100/80';
                                    const firstCellAccent =
                                        row.finalGrade === null
                                            ? ''
                                            : row.finalPassed
                                                ? 'border-l-4 border-l-emerald-500'
                                                : 'border-l-4 border-l-red-500';
                                    return (
                                        <tr key={student.id} className={`${rowToneClass} transition-colors`}>
                                            <td className={`px-4 py-2.5 text-center text-xs text-gray-500 tabular-nums ${firstCellAccent}`}>
                                                {idx + 1}
                                            </td>
                                            <td className="px-4 py-2.5">
                                                <div className="flex items-center gap-2.5">
                                                    <StudentAvatar student={student} size="sm" />
                                                    <div className="min-w-0">
                                                        <p className="font-medium text-gray-900 truncate">
                                                            {formatStudentFullName(student)}
                                                        </p>
                                                        {student.grupo && (
                                                            <p className="text-[11px] text-gray-500">{student.grupo}</p>
                                                        )}
                                                    </div>
                                                </div>
                                            </td>

                                            {module === 'pc' && viewMode === 'details' ? (
                                                <>
                                                    <td className={`px-3 py-2.5 text-right tabular-nums ${isBreakdownCellFailing(row.pcBreakdown?.t1Ex1, 'examen') ? 'bg-red-100/90 text-red-700 font-bold' : getScoreClass(row.pcBreakdown?.t1Ex1)}`}>
                                                        {formatScore(row.pcBreakdown?.t1Ex1)}
                                                    </td>
                                                    <td className={`px-3 py-2.5 text-right tabular-nums ${isBreakdownCellFailing(row.pcBreakdown?.t1Ex2, 'examen') ? 'bg-red-100/90 text-red-700 font-bold' : getScoreClass(row.pcBreakdown?.t1Ex2)}`}>
                                                        {formatScore(row.pcBreakdown?.t1Ex2)}
                                                    </td>
                                                    <td className={`px-3 py-2.5 text-right tabular-nums ${isBreakdownCellFailing(row.pcBreakdown?.t1Serv, 'servicios') ? 'bg-red-100/90 text-red-700 font-bold' : getScoreClass(row.pcBreakdown?.t1Serv)}`}>
                                                        {formatScore(row.pcBreakdown?.t1Serv)}
                                                    </td>
                                                    <td className={`px-3 py-2.5 text-right tabular-nums ${isBreakdownCellFailing(row.pcBreakdown?.t1Prac, 'practico') ? 'bg-red-100/90 text-red-700 font-bold' : getScoreClass(row.pcBreakdown?.t1Prac)}`}>
                                                        {formatScore(row.pcBreakdown?.t1Prac)}
                                                    </td>
                                                    <td className={`px-3 py-2.5 text-right tabular-nums border-l border-gray-100 ${isBreakdownCellFailing(row.pcBreakdown?.t2Ex1, 'examen') ? 'bg-red-100/90 text-red-700 font-bold' : getScoreClass(row.pcBreakdown?.t2Ex1)}`}>
                                                        {formatScore(row.pcBreakdown?.t2Ex1)}
                                                    </td>
                                                    <td className={`px-3 py-2.5 text-right tabular-nums ${isBreakdownCellFailing(row.pcBreakdown?.t2Ex2, 'examen') ? 'bg-red-100/90 text-red-700 font-bold' : getScoreClass(row.pcBreakdown?.t2Ex2)}`}>
                                                        {formatScore(row.pcBreakdown?.t2Ex2)}
                                                    </td>
                                                    <td className={`px-3 py-2.5 text-right tabular-nums ${isBreakdownCellFailing(row.pcBreakdown?.t2Serv, 'servicios') ? 'bg-red-100/90 text-red-700 font-bold' : getScoreClass(row.pcBreakdown?.t2Serv)}`}>
                                                        {formatScore(row.pcBreakdown?.t2Serv)}
                                                    </td>
                                                    <td className={`px-3 py-2.5 text-right tabular-nums ${isBreakdownCellFailing(row.pcBreakdown?.t2Prac, 'practico') ? 'bg-red-100/90 text-red-700 font-bold' : getScoreClass(row.pcBreakdown?.t2Prac)}`}>
                                                        {formatScore(row.pcBreakdown?.t2Prac)}
                                                    </td>
                                                    <td className={`px-4 py-2.5 text-right tabular-nums border-l border-gray-100 ${row.blockedByMinGrade ? 'bg-red-100/80' : ''} ${getScoreClass(row.finalGrade, true, row.blockedByMinGrade)}`}>
                                                        {formatScore(row.finalGrade)}
                                                    </td>
                                                    <td className={`px-4 py-2.5 text-xs ${row.blockedByMinGrade ? 'bg-red-100/80 text-red-700 font-bold' : row.finalGrade !== null && !row.finalPassed ? 'text-red-700 font-semibold' : row.finalGrade !== null ? 'text-emerald-800 font-semibold' : 'text-gray-400'}`}>
                                                        {row.finalGrade !== null ? row.statusText : '-'}
                                                    </td>
                                                </>
                                            ) : module === 'proyecto' && viewMode === 'details' ? (
                                                <>
                                                    <td className="px-4 py-2.5">
                                                        {row.groupName ? (
                                                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-800">
                                                                <span className={`w-2 h-2 rounded-full ${row.groupColorClass}`} />
                                                                <span>{row.groupName}</span>
                                                                {row.isCoord && <span title="Coordinador/a del equipo">👑</span>}
                                                            </span>
                                                        ) : (
                                                            <span className="text-xs text-gray-400 italic">Sin Grupo</span>
                                                        )}
                                                    </td>
                                                    <td className={`px-4 py-2.5 text-right tabular-nums ${getScoreClass(row.effectiveGrupal)}`}>
                                                        {formatScore(row.effectiveGrupal)}
                                                    </td>
                                                    <td className={`px-4 py-2.5 text-right tabular-nums ${getScoreClass(row.effectiveInd)}`}>
                                                        {formatScore(row.effectiveInd)}
                                                    </td>
                                                    <td className="px-4 py-2.5">
                                                        {row.hasIssue ? (
                                                            <span
                                                                className="inline-flex items-center gap-1 text-xs font-medium text-amber-800"
                                                                title={row.motivoAjuste}
                                                            >
                                                                <AlertTriangleIcon className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                                                                <span>{row.motivoAjuste || 'No colaboró'}</span>
                                                            </span>
                                                        ) : (
                                                            <span className="text-xs text-gray-500">Normal</span>
                                                        )}
                                                    </td>
                                                    <td className={`px-4 py-2.5 text-right tabular-nums ${row.blockedByMinGrade ? 'bg-red-100/80' : ''} ${getScoreClass(row.finalGrade, true, row.blockedByMinGrade)}`}>
                                                        {formatScore(row.finalGrade)}
                                                    </td>
                                                    <td className={`px-4 py-2.5 text-xs ${row.blockedByMinGrade ? 'bg-red-100/80 text-red-700 font-bold' : row.finalGrade !== null && !row.finalPassed ? 'text-red-700 font-semibold' : row.finalGrade !== null ? 'text-emerald-800 font-semibold' : 'text-gray-400'}`}>
                                                        {row.finalGrade !== null ? row.statusText : '-'}
                                                    </td>
                                                    <td className="px-4 py-2.5 text-center">
                                                        <button
                                                            onClick={() => onNavigate('proyecto-evaluacion')}
                                                            className="px-2.5 py-1 text-xs font-semibold text-purple-700 hover:text-purple-900 border border-purple-200 bg-purple-50 hover:bg-purple-100 rounded-md transition"
                                                        >
                                                            Evaluar
                                                        </button>
                                                    </td>
                                                </>
                                            ) : (
                                                <>
                                                    {module === 'proyecto' && (
                                                        <td className="px-4 py-2.5">
                                                            {row.groupName ? (
                                                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-800">
                                                                    <span className={`w-2 h-2 rounded-full ${row.groupColorClass}`} />
                                                                    <span>{row.groupName}</span>
                                                                    {row.isCoord && <span title="Coordinador/a del equipo">👑</span>}
                                                                </span>
                                                            ) : (
                                                                <span className="text-xs text-gray-400 italic">Sin Grupo</span>
                                                            )}
                                                        </td>
                                                    )}
                                                    <td
                                                        className={`px-4 py-2.5 text-right tabular-nums ${row.t1Blocked ? 'bg-red-100/80' : ''} ${getScoreClass(row.t1, false, row.t1Blocked)}`}
                                                        title={row.t1Status}
                                                    >
                                                        <div>{formatScore(row.t1)}</div>
                                                        {row.t1Blocked && (
                                                            <div className="text-[10px] font-bold text-red-700 leading-tight mt-0.5 max-w-[140px] ml-auto truncate">
                                                                {row.t1Status}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td
                                                        className={`px-4 py-2.5 text-right tabular-nums ${row.t2Blocked ? 'bg-red-100/80' : ''} ${getScoreClass(row.t2, false, row.t2Blocked)}`}
                                                        title={row.t2Status}
                                                    >
                                                        <div>{formatScore(row.t2)}</div>
                                                        {row.t2Blocked && (
                                                            <div className="text-[10px] font-bold text-red-700 leading-tight mt-0.5 max-w-[140px] ml-auto truncate">
                                                                {row.t2Status}
                                                            </div>
                                                        )}
                                                    </td>
                                                    {showT3Column && (
                                                        <td
                                                            className={`px-4 py-2.5 text-right tabular-nums ${row.t3Blocked ? 'bg-red-100/80' : ''} ${getScoreClass(row.t3, false, row.t3Blocked)}`}
                                                            title={row.t3Status}
                                                        >
                                                            <div>{formatScore(row.t3)}</div>
                                                            {row.t3Blocked && (
                                                                <div className="text-[10px] font-bold text-red-700 leading-tight mt-0.5 max-w-[140px] ml-auto truncate">
                                                                    {row.t3Status}
                                                                </div>
                                                            )}
                                                        </td>
                                                    )}
                                                    <td
                                                        className={`px-4 py-2.5 text-right tabular-nums ${row.recBlocked ? 'bg-red-100/80' : ''} ${getScoreClass(row.rec, false, row.recBlocked)}`}
                                                        title={row.recStatus}
                                                    >
                                                        <div>{formatScore(row.rec)}</div>
                                                        {row.recBlocked && (
                                                            <div className="text-[10px] font-bold text-red-700 leading-tight mt-0.5 max-w-[140px] ml-auto truncate">
                                                                {row.recStatus}
                                                            </div>
                                                        )}
                                                    </td>
                                                    {module === 'pc' && (
                                                        <td className="px-4 py-2.5 text-xs text-gray-600">
                                                            {row.femDisplay}
                                                        </td>
                                                    )}
                                                    <td className={`px-4 py-2.5 text-right tabular-nums ${row.blockedByMinGrade ? 'bg-red-100/80' : row.finalGrade === null ? 'bg-gray-50/70' : ''} ${getScoreClass(row.finalGrade, true, row.blockedByMinGrade)}`}>
                                                        {formatScore(row.finalGrade)}
                                                    </td>
                                                    <td
                                                        className={`px-4 py-2.5 text-xs leading-tight ${
                                                            row.finalGrade === null
                                                                ? 'text-gray-400'
                                                                : row.blockedByMinGrade
                                                                    ? 'bg-red-100/80 text-red-700 font-bold'
                                                                    : !row.finalPassed
                                                                        ? 'text-red-700 font-semibold'
                                                                        : 'text-emerald-800 font-semibold'
                                                        }`}
                                                        title={row.statusText}
                                                    >
                                                        {row.finalGrade !== null ? row.statusText : '-'}
                                                    </td>
                                                    {module === 'proyecto' && (
                                                        <td className="px-4 py-2.5 text-center">
                                                            <button
                                                                onClick={() => onNavigate('proyecto-evaluacion')}
                                                                className="px-2.5 py-1 text-xs font-semibold text-purple-700 hover:text-purple-900 border border-purple-200 bg-purple-50 hover:bg-purple-100 rounded-md transition"
                                                            >
                                                                Evaluar
                                                            </button>
                                                        </td>
                                                    )}
                                                </>
                                            )}
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>

                        {/* Group Averages Footer */}
                        {filteredRows.length > 0 && viewMode === 'trimesters' && (
                            <tfoot className="bg-gray-50 border-t border-gray-200 text-xs font-semibold text-gray-700">
                                <tr>
                                    <td className="px-4 py-3" />
                                    <td className="px-4 py-3 uppercase tracking-wider text-gray-500">
                                        Media del listado ({filteredRows.length} alumnos)
                                    </td>
                                    {module === 'proyecto' && <td className="px-4 py-3" />}
                                    <td className={`px-4 py-3 text-right tabular-nums ${getScoreClass(summaryStats.t1.avg, true)}`}>
                                        {formatScore(summaryStats.t1.avg)}
                                    </td>
                                    <td className={`px-4 py-3 text-right tabular-nums ${getScoreClass(summaryStats.t2.avg, true)}`}>
                                        {formatScore(summaryStats.t2.avg)}
                                    </td>
                                    {showT3Column && (
                                        <td className={`px-4 py-3 text-right tabular-nums ${getScoreClass(summaryStats.t3.avg, true)}`}>
                                            {formatScore(summaryStats.t3.avg)}
                                        </td>
                                    )}
                                    <td className={`px-4 py-3 text-right tabular-nums ${getScoreClass(summaryStats.rec.avg, true)}`}>
                                        {formatScore(summaryStats.rec.avg)}
                                    </td>
                                    {module === 'pc' && <td className="px-4 py-3" />}
                                    <td className={`px-4 py-3 text-right tabular-nums bg-gray-100/70 ${getScoreClass(summaryStats.final.avg, true)}`}>
                                        {formatScore(summaryStats.final.avg)}
                                    </td>
                                    <td className="px-4 py-3" />
                                    {module === 'proyecto' && <td className="px-4 py-3" />}
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
            </section>

            {/* Quick Action Modal for Theoretical Exam Grades */}
            <ModalNotasExamenesTeoricos
                isOpen={isExamModalOpen}
                onClose={() => setIsExamModalOpen(false)}
                module={module}
            />
            {module === 'pc' && (
                <ModalNotasExamenesPracticos
                    isOpen={isPracticalModalOpen}
                    onClose={() => setIsPracticalModalOpen(false)}
                />
            )}
        </div>
    );
};

export default ModuleDashboardView;
