
import React, { useState, useMemo, useEffect } from 'react';
import { Student, CourseModuleGrades, GradeValue, StudentCalculatedGrades, InstrumentoEvaluacion, StudentFemConfig, PcFemSettings, ExamPeriod, PracticalExamEvaluation } from '../types';
import { ACADEMIC_EVALUATION_STRUCTURE, COURSE_MODULES } from '../data/constants';
import { ClipboardListIcon, SaveIcon, ExportIcon, PencilIcon, LockClosedIcon, LockOpenIcon, PrinterIcon, SettingsIcon, AlertTriangleIcon } from '../components/icons';
import { downloadExcel } from '../components/printUtils';
import { ExportButtons } from '../components/ExportButtons';
import { useAppContext } from '../context/AppContext';
import {
    DEFAULT_MODULE_GRADING_RULE,
    PeriodEvaluationResult,
    applyGradeRounding,
    evaluateStudentPcPeriods,
    evaluateModularGrades,
    evaluateCourseModuleSummary,
    calculateStudentPcGradeComplete,
    hasPracticalRubricScores,
    resolvePracticalExamGrade,
} from '../services/gradeCalculator';
import { generateAcademicReportPDF, generateGenericTablePDF } from '../services/reportGenerator';
import { StudentAvatar, formatStudentFullName } from '../components/StudentAvatar';
import { ModalNotasExamenesPracticos } from '../components/ModalNotasExamenesPracticos';

const ROUNDING_MODE_SHORT_LABEL: Record<string, string> = {
    none: 'Sin redondeo (2 decimales)',
    standard: 'Redondeo matemático clásico',
    standard_pass_only: 'Redondeo solo si aprueba (>=5)',
    ceil: 'Redondeo siempre al alza',
    floor: 'Truncar a la baja',
};

const EvaluacionInstrumentosTab: React.FC = () => {
    const { 
        students, 
        instrumentGrades, setInstrumentGrades,
        calculatedStudentGrades,
        optativaInstrumentosEvaluacion,
        proyectoInstrumentosEvaluacion,
        pcInstrumentosEvaluacion,
        teacherData, instituteData,
        addToast,
        isStudentConvalidated,
        gradingRules
    } = useAppContext();

    const [selectedModule, setSelectedModule] = useState<'pc' | 'optativa' | 'proyecto'>('pc');
    const activeRule = gradingRules?.[selectedModule] || DEFAULT_MODULE_GRADING_RULE;
    const [localGrades, setLocalGrades] = useState(instrumentGrades);
    const [isDirty, setIsDirty] = useState(false);
    const [unlockedActivityIds, setUnlockedActivityIds] = useState<Set<string>>(new Set());

    const getResolvedActivityFallback = (studentId: string, act: { id: string; trimester: 't1' | 't2' | 't3'; instrumentName: string }) => {
        if (selectedModule !== 'pc') return null;
        const nameLower = (act.instrumentName || '').toLowerCase();
        const calc = calculatedStudentGrades[studentId];
        if (!calc) return null;
        if (nameLower.includes('servicio')) return calc.serviceAverages[act.trimester] ?? null;
        if (nameLower.includes('práctico') || nameLower.includes('practico')) return calc.practicalExams[act.trimester] ?? null;
        return null;
    };

    const handleExport = (format: 'pdf' | 'excel') => {
        const headers = [['Alumno', ...activities.map(act => act.name)]];
        const rows = sortedStudents.map(student => [
            `${student.apellido1} ${student.apellido2}, ${student.nombre}`,
            ...activities.map(act => {
                const g = localGrades[student.id]?.[act.id];
                const directVal = typeof g === 'object' && g !== null && 'normal' in g ? g.normal : (typeof g === 'number' ? g : null);
                const val = directVal ?? getResolvedActivityFallback(student.id, act);
                return val ?? '-';
            })
        ]);
        
        if (format === 'pdf') {
            generateGenericTablePDF(`Evaluación por Instrumentos - ${selectedModule.toUpperCase()}`, [headers[0]], rows, teacherData, instituteData, selectedModule);
        } else {
            downloadExcel(`Evaluación por Instrumentos - ${selectedModule.toUpperCase()}`, headers, [rows]);
        }
    };

    useEffect(() => {
        setLocalGrades(instrumentGrades);
        setIsDirty(false);
    }, [instrumentGrades]);

    useEffect(() => {
        // When module changes, check if there are unsaved changes
        if (isDirty) {
            if (window.confirm('Tienes cambios sin guardar. ¿Quieres descartarlos y cambiar de módulo?')) {
                setLocalGrades(instrumentGrades);
                setIsDirty(false);
                setUnlockedActivityIds(new Set());
            } else {
                setSelectedModule(prev => prev === 'pc' ? 'optativa' : 'pc');
            }
        } else {
            setUnlockedActivityIds(new Set());
        }
    }, [selectedModule]);

    const toggleActivityLock = (activityId: string) => {
        setUnlockedActivityIds(prev => {
            const next = new Set(prev);
            if (next.has(activityId)) {
                next.delete(activityId);
            } else {
                next.add(activityId);
            }
            return next;
        });
    };

    const handlePasteColumn = (e: React.ClipboardEvent, startIndex: number, activityId: string) => {
        e.preventDefault();
        const text = e.clipboardData.getData('text');
        const rows = text.split(/\r?\n/).filter(r => r.trim() !== '');

        setLocalGrades(prev => {
            const newGrades = JSON.parse(JSON.stringify(prev));
            rows.forEach((rowValue, i) => {
                const studentIndex = startIndex + i;
                if (studentIndex < sortedStudents.length) {
                    const student = sortedStudents[studentIndex];
                    const numericValue = parseFloat(rowValue.trim().replace(',', '.'));
                    if (!isNaN(numericValue) && numericValue >= 0 && numericValue <= 10) {
                        if (!newGrades[student.id]) newGrades[student.id] = {};
                        newGrades[student.id][activityId] = numericValue;
                    }
                }
            });
            return newGrades;
        });
        setIsDirty(true);
    };

    const activities = useMemo(() => {
        const instruments = selectedModule === 'pc'
            ? pcInstrumentosEvaluacion
            : selectedModule === 'optativa'
            ? optativaInstrumentosEvaluacion
            : proyectoInstrumentosEvaluacion;
        const acts = Object.values(instruments as Record<string, InstrumentoEvaluacion>).flatMap(inst => 
            inst.activities.map(act => ({ ...act, instrumentName: inst.nombre, requiresMin: inst.requiereMinimo !== false }))
        );
        acts.sort((a,b) => {
            if (a.trimester < b.trimester) return -1;
            if (a.trimester > b.trimester) return 1;
            return a.name.localeCompare(b.name);
        });
        return acts;
    }, [selectedModule, pcInstrumentosEvaluacion, optativaInstrumentosEvaluacion, proyectoInstrumentosEvaluacion]);

    const sortedStudents = useMemo(() => {
        return [...students]
            .filter(student => !isStudentConvalidated(student.id, selectedModule))
            .sort((a, b) => (a.apellido1 || '').localeCompare(b.apellido1 || ''));
    }, [students, selectedModule, isStudentConvalidated]);

    const handleGradeChange = (studentId: string, activityId: string, value: string) => {
        const numericValue = value === '' ? null : parseFloat(value);
        if (value !== '' && (isNaN(numericValue) || numericValue < 0 || numericValue > 10)) return;

        setLocalGrades(prev => {
            const newGrades = JSON.parse(JSON.stringify(prev));
            if (!newGrades[studentId]) newGrades[studentId] = {};
            newGrades[studentId][activityId] = numericValue;
            return newGrades;
        });
        setIsDirty(true);
    };

    const handleSaveChanges = () => {
        setInstrumentGrades(localGrades);
        setIsDirty(false);
        addToast('Calificaciones guardadas con éxito.', 'success');
    };

    const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);

    return (
        <div>
            <div className="flex items-center justify-between gap-4 mb-6 p-4 bg-gray-50 rounded-lg">
                 <div className="flex items-center gap-4">
                    <label className="font-semibold">Seleccionar Módulo:</label>
                    <select value={selectedModule} onChange={e => setSelectedModule(e.target.value as 'pc' | 'optativa' | 'proyecto')} className="p-2 border rounded-md bg-white shadow-sm">
                        <option value="pc">Productos Culinarios</option>
                        <option value="optativa">Optativa</option>
                        <option value="proyecto">Proyecto</option>
                    </select>
                 </div>
                 <div className="flex gap-2">
                    <ExportButtons onExportPdf={() => handleExport('pdf')} onExportExcel={() => handleExport('excel')} />
                    <button onClick={handleSaveChanges} disabled={!isDirty} className={`flex items-center px-4 py-2 rounded-lg font-semibold transition ${!isDirty ? 'bg-green-200 text-green-500 cursor-not-allowed' : 'bg-green-500 text-white hover:bg-green-600'}`}>
                        <SaveIcon className="w-5 h-5 mr-1" /> Guardar Cambios
                    </button>
                 </div>
            </div>
            
            <div className="overflow-x-auto">
                 {activities.length > 0 ? (
                    <table className="min-w-full text-xs text-center border-collapse">
                        <thead className="bg-gray-100 sticky top-0 z-10">
                            <tr>
                                <th className="p-2 border font-semibold text-gray-600 min-w-[220px] text-left sticky left-0 bg-gray-100 z-20">Alumno</th>
                                {activities.map(act => (
                                    <th key={act.id} className="p-2 border font-semibold text-gray-600" title={act.instrumentName}>
                                        <div className="flex items-center justify-center gap-2">
                                            {act.name} ({act.trimester.toUpperCase()})
                                            <button onClick={() => toggleActivityLock(act.id)} className="focus:outline-none">
                                                {unlockedActivityIds.has(act.id) ? (
                                                    <LockOpenIcon className="w-4 h-4 text-green-600" />
                                                ) : (
                                                    <LockClosedIcon className="w-4 h-4 text-red-600" />
                                                )}
                                            </button>
                                        </div>
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                             {sortedStudents.map((student, index) => (
                                <tr key={student.id} className={`group ${index % 2 !== 0 ? 'bg-gray-50' : 'bg-white'} hover:bg-yellow-50`}>
                                    <td className={`p-1.5 border text-left font-semibold text-gray-800 min-w-[220px] sticky left-0 z-10 group-hover:bg-yellow-50 ${index % 2 !== 0 ? 'bg-gray-50' : 'bg-white'}`}>
                                        <div className="flex items-center gap-2">
                                            <StudentAvatar student={student} size="xs" />
                                            <span className="truncate">{formatStudentFullName(student)}</span>
                                        </div>
                                    </td>
                                    {activities.map(act => {
                                        const rawEntry = localGrades[student.id]?.[act.id];
                                        const directVal = typeof rawEntry === 'object' && rawEntry !== null && 'normal' in rawEntry
                                            ? rawEntry.normal
                                            : (typeof rawEntry === 'number' ? rawEntry : null);
                                        const fallbackVal = (directVal === undefined || directVal === null)
                                            ? getResolvedActivityFallback(student.id, act)
                                            : null;
                                        const rawNumeric = directVal ?? fallbackVal;
                                        const effectiveNumeric = rawNumeric !== null && rawNumeric !== undefined
                                            ? (activeRule.roundInstruments ? applyGradeRounding(rawNumeric, activeRule.roundingMode)! : rawNumeric)
                                            : null;
                                        const isFailingMin = Boolean(
                                            activeRule.requireMinGradeToPass &&
                                            act.requiresMin &&
                                            effectiveNumeric !== null &&
                                            effectiveNumeric < activeRule.minGradeToPass
                                        );
                                        return (
                                        <td key={act.id} className={`border ${isFailingMin ? 'bg-red-50' : ''}`}>
                                            <input
                                                type="number"
                                                step="0.1"
                                                min="0" max="10"
                                                value={directVal ?? ''}
                                                placeholder={fallbackVal !== null ? fallbackVal.toFixed(2) : '-'}
                                                title={
                                                    isFailingMin
                                                        ? `Suspenso por debajo del mínimo exigido (${activeRule.minGradeToPass.toFixed(2)})`
                                                        : fallbackVal !== null
                                                            ? `Nota sincronizada: ${fallbackVal.toFixed(2)} (puedes sobrescribirla aquí)`
                                                            : undefined
                                                }
                                                onChange={e => handleGradeChange(student.id, act.id, e.target.value)}
                                                onPaste={e => {
                                                    handlePasteColumn(e, index, act.id);
                                                }}
                                                className={`w-20 p-1.5 text-center bg-transparent focus:bg-yellow-100 outline-none ${isFailingMin ? 'text-red-700 font-bold placeholder:text-red-600' : 'placeholder:text-sky-700 placeholder:font-semibold'}`}
                                            />
                                        </td>
                                    )})}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                 ) : (
                     <div className="p-8 text-center text-gray-500">
                         No hay actividades de evaluación definidas para el módulo de {selectedModule}.
                         <br/>
                         Puedes añadirlas en la sección de 'Instrumentos' del módulo correspondiente.
                     </div>
                 )}
            </div>
        </div>
    );
}


const GestionAcademicaView: React.FC = () => {
    const { 
        students, 
        academicGrades, setAcademicGrades, 
        courseGrades, setCourseGrades, 
        calculatedStudentGrades, 
        instrumentGrades, setInstrumentGrades,
        practicalExamEvaluations, setPracticalExamEvaluations,
        optativaInstrumentosEvaluacion,
        proyectoInstrumentosEvaluacion,
        pcInstrumentosEvaluacion,
        proyectoGroups,
        proyectoEvaluations,
        gradingRules,
        teacherData, instituteData, addToast,
        isStudentConvalidated
    } = useAppContext();

    const pcRule = gradingRules?.pc || DEFAULT_MODULE_GRADING_RULE;
    const optativaRule = gradingRules?.optativa || DEFAULT_MODULE_GRADING_RULE;
    const proyectoRule = gradingRules?.proyecto || DEFAULT_MODULE_GRADING_RULE;

    const isPcInstRequired = (instrumentKey: string): boolean => {
        const list = Object.values(pcInstrumentosEvaluacion || {}) as InstrumentoEvaluacion[];
        if (instrumentKey === 'examen1' || instrumentKey === 'examen2' || instrumentKey === 'examenRec') {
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

    const activePcStudents = useMemo(() => {
        return students.filter(s => !isStudentConvalidated(s.id, 'pc'));
    }, [students, isStudentConvalidated]);

    const handleExport = (format: 'pdf' | 'excel') => {
        if (activeTab === 'principal') {
            const gradingsMap: Record<string, any> = {
                studentGrades: {}
            };

            activePcStudents.forEach(student => {
                const gradeEntry = finalGradesAndAverages.studentGrades[student.id];
                const averages = { ...(gradeEntry?.averages || {}) };
                const periodEvals = gradeEntry?.periodEvals || {};
                const calc = localCalculatedStudentGrades[student.id];
                const instGrades = localInstrumentGrades[student.id] || {};
                const complete = calculateStudentPcGradeComplete(averages, localFemConfigs[student.id], localPcFemSettings, pcRule, periodEvals);
                averages.final = complete.finalGrade;

                // Find Exam activities for calculations
                const examInstrument = (Object.values(pcInstrumentosEvaluacion) as InstrumentoEvaluacion[]).find((inst: InstrumentoEvaluacion) => 
                    inst.nombre?.toLowerCase() === 'examen' || inst.id?.toLowerCase() === 'examen'
                );
                
                const getExamGrade = (period: string, index: number) => {
                    const manualKey = index === 0 ? 'examen1' : 'examen2';
                    const manualVal = localAcademicGrades[student.id]?.[period]?.manualGrades?.[manualKey];
                    if (manualVal !== undefined && manualVal !== null) return manualVal;
                    if (!examInstrument) return null;
                    const activitiesInPeriod = (examInstrument.activities || []).filter(a => a.trimester === period);
                    const activity = activitiesInPeriod[index];
                    if (!activity) return null;
                    const grades = instGrades[activity.id];
                    return typeof grades === 'object' && grades !== null && 'normal' in grades ? grades.normal : (typeof grades === 'number' ? grades : null);
                };

                gradingsMap.studentGrades[student.id] = {
                    averages,
                    t1_status: periodEvals.t1?.statusText || '-',
                    t2_status: periodEvals.t2?.statusText || '-',
                    rec_status: periodEvals.rec?.statusText || '-',
                    final_status: complete.statusText || '-',
                    final_passed: complete.finalGrade !== null ? (complete.finalGrade >= 5 && !complete.blockedByMinGrade) : null,
                    // T1
                    t1_ex1: getExamGrade('t1', 0),
                    t1_ex2: getExamGrade('t1', 1),
                    t1_serv: calc?.serviceAverages?.t1 ?? null,
                    t1_prac: calc?.practicalExams?.t1 ?? null,
                    // T2
                    t2_ex1: getExamGrade('t2', 0),
                    t2_ex2: getExamGrade('t2', 1),
                    t2_serv: calc?.serviceAverages?.t2 ?? null,
                    t2_prac: calc?.practicalExams?.t2 ?? null,
                    // Rec/Final
                    rec_ex: localAcademicGrades[student.id]?.rec?.manualGrades?.examenRec ?? null,
                    rec_prac: calc?.practicalExams?.rec ?? null
                };
            });

            if (format === 'pdf') {
                generateAcademicReportPDF(sortedStudents, gradingsMap, teacherData, instituteData);
            } else {
                const headers = [[
                    'Alumno',
                    '1º Ex1', '1º Ex2', '1º Serv', '1º Prac', '1º MEDIA', '1º Estado',
                    '2º Ex1', '2º Ex2', '2º Serv', '2º Prac', '2º MEDIA', '2º Estado',
                    'Rec Ex', 'Rec Prac', 'Rec MEDIA', 'Rec Estado',
                    'FINAL', 'Estado Final'
                ]];
                const body = sortedStudents.map(student => {
                    const g = gradingsMap.studentGrades[student.id];
                    return [
                        `${student.apellido1} ${student.apellido2}, ${student.nombre}`,
                        g.t1_ex1, g.t1_ex2, g.t1_serv, g.t1_prac, g.averages.t1, g.t1_status,
                        g.t2_ex1, g.t2_ex2, g.t2_serv, g.t2_prac, g.averages.t2, g.t2_status,
                        g.rec_ex, g.rec_prac, g.averages.rec, g.rec_status,
                        g.averages.final, g.final_status
                    ];
                });
                downloadExcel('Gestión Académica - Principal', headers, [body]);
            }
        } else if (activeTab === 'otros') {
            const headers = [
                'Alumno',
                ...COURSE_MODULES.flatMap(m => [`${m.name} (Final)`, `${m.name} (Estado)`])
            ];
            const rows = students.map(student => {
                const studentCourseGrades = localCourseGrades[student.id] || {};
                const row: (string | number)[] = [`${student.apellido1} ${student.apellido2}, ${student.nombre}`];
                COURSE_MODULES.forEach(module => {
                    const isConvalidated = studentCourseGrades[module.name]?.isConvalidated;
                    if (isConvalidated) {
                        row.push('CONVAL.', 'Convalidada');
                        return;
                    }
                    const recVal = studentCourseGrades[module.name]?.rec ?? null;
                    if (module.name === 'Optativa' || module.name === 'Proyecto') {
                        const modRule = module.name === 'Optativa' ? optativaRule : proyectoRule;
                        const modEval = evaluateModularGrades(
                            student.id,
                            localInstrumentGrades,
                            module.name === 'Optativa' ? optativaInstrumentosEvaluacion : proyectoInstrumentosEvaluacion,
                            localCalculatedStudentGrades[student.id],
                            modRule,
                            module.name === 'Proyecto' ? { proyectoGroups, proyectoEvaluations, courseGrades: localCourseGrades } : undefined
                        );
                        if (recVal !== null && !isNaN(recVal)) {
                            const f = applyGradeRounding(recVal, modRule.roundingMode);
                            row.push(f !== null ? f.toFixed(2) : '-', f !== null && f >= 5 ? 'Aprobado (Rec.)' : 'Suspenso');
                        } else {
                            row.push(modEval.final !== null ? modEval.final.toFixed(2) : '-', modEval.periods.final.statusText || '-');
                        }
                    } else {
                        const stored = studentCourseGrades[module.name] || {};
                        const summary = evaluateCourseModuleSummary(
                            stored.t1 ?? null,
                            stored.t2 ?? null,
                            module.trimesters === 3 ? (stored.t3 ?? null) : null,
                            recVal,
                            DEFAULT_MODULE_GRADING_RULE
                        );
                        row.push(summary.roundedAverage !== null ? summary.roundedAverage.toFixed(2) : '-', summary.statusText || '-');
                    }
                });
                return row;
            });
            if (format === 'pdf') {
                generateGenericTablePDF('Gestión Académica - Otros Módulos', [headers], rows, teacherData, instituteData, 'institucional');
            } else {
                downloadExcel('Gestión Académica - Otros Módulos', [headers], [rows]);
            }
        }
    };
    
    const [activeTab, setActiveTab] = useState<'principal' | 'otros' | 'instrumentos' | 'fem'>('principal');
    const { 
        femConfigs, setFemConfigs, 
        pcFemSettings, setPcFemSettings 
    } = useAppContext();
    const [selectedFemStudent, setSelectedFemStudent] = useState<Student | null>(null);
    const [tempFemConfig, setTempFemConfig] = useState<StudentFemConfig>({ 
        hasFem1: false, fem1Grade: null, 
        hasFem2: false, fem2Grade: null, 
        hasFct: false, isConvalidated: false, 
        convalidationGrade: 5.0, convalidatedPart: null 
    });
    const [showWeightsModal, setShowWeightsModal] = useState<boolean>(false);
    const [tempWeights, setTempWeights] = useState<PcFemSettings>(pcFemSettings);

    const [localFemConfigs, setLocalFemConfigs] = useState(femConfigs);
    const [localPcFemSettings, setLocalPcFemSettings] = useState(pcFemSettings);
    const [searchQuery, setSearchQuery] = useState('');

    useEffect(() => {
        if (selectedFemStudent) {
            const config = localFemConfigs[selectedFemStudent.id] || {
                hasFem1: false,
                fem1Grade: null,
                hasFem2: false,
                fem2Grade: null,
                hasFct: false,
                isConvalidated: false,
                convalidationGrade: 5.0,
                convalidatedPart: null
            };
            setTempFemConfig({ ...config });
        }
    }, [selectedFemStudent, localFemConfigs]);

    useEffect(() => {
        if (showWeightsModal) {
            setTempWeights({ ...localPcFemSettings });
        }
    }, [showWeightsModal, localPcFemSettings]);

    const handleSaveStudentFemConfig = () => {
        if (!selectedFemStudent) return;
        setLocalFemConfigs(prev => ({
            ...prev,
            [selectedFemStudent.id]: tempFemConfig
        }));
        setSelectedFemStudent(null);
        setIsDirty(true);
        addToast(`Configuración de prácticas guardada provisionalmente. Haz clic en Guardar Cambios para persistir.`, 'success');
    };

    const handleSaveWeights = () => {
        setLocalPcFemSettings(tempWeights);
        setShowWeightsModal(false);
        setIsDirty(true);
        addToast(`Ponderación ajustada provisionalmente. Haz clic en Guardar Cambios para persistir.`, 'success');
    };

    const [localAcademicGrades, setLocalAcademicGrades] = useState(academicGrades);
    const [localCourseGrades, setLocalCourseGrades] = useState(courseGrades);
    const [localInstrumentGrades, setLocalInstrumentGrades] = useState(instrumentGrades);
    const [localPracticalEvaluations, setLocalPracticalEvaluations] = useState<PracticalExamEvaluation[]>(practicalExamEvaluations);
    const [isPracticalModalOpen, setIsPracticalModalOpen] = useState(false);
    const [isDirty, setIsDirty] = useState(false);
    
    const sortedStudents = useMemo(() => [...activePcStudents].sort((a, b) => (a.apellido1 || '').localeCompare(b.apellido1 || '')), [activePcStudents]);
    
    useEffect(() => {
        setLocalAcademicGrades(JSON.parse(JSON.stringify(academicGrades)));
        setLocalCourseGrades(JSON.parse(JSON.stringify(courseGrades)));
        setLocalFemConfigs(JSON.parse(JSON.stringify(femConfigs)));
        setLocalPcFemSettings(JSON.parse(JSON.stringify(pcFemSettings)));
        setLocalInstrumentGrades(JSON.parse(JSON.stringify(instrumentGrades)));
        setLocalPracticalEvaluations(JSON.parse(JSON.stringify(practicalExamEvaluations)));
        setIsDirty(false);
    }, [academicGrades, courseGrades, femConfigs, pcFemSettings, instrumentGrades, practicalExamEvaluations]);

    const localCalculatedStudentGrades = useMemo(() => {
        const map: Record<string, StudentCalculatedGrades> = {};
        students.forEach(student => {
            const base = calculatedStudentGrades[student.id];
            map[student.id] = {
                serviceAverages: base?.serviceAverages || { t1: null, t2: null, t3: null },
                practicalExams: {
                    t1: resolvePracticalExamGrade(student.id, 't1', localPracticalEvaluations, localInstrumentGrades, pcInstrumentosEvaluacion, localAcademicGrades[student.id]),
                    t2: resolvePracticalExamGrade(student.id, 't2', localPracticalEvaluations, localInstrumentGrades, pcInstrumentosEvaluacion, localAcademicGrades[student.id]),
                    t3: resolvePracticalExamGrade(student.id, 't3', localPracticalEvaluations, localInstrumentGrades, pcInstrumentosEvaluacion, localAcademicGrades[student.id]),
                    rec: resolvePracticalExamGrade(student.id, 'rec', localPracticalEvaluations, localInstrumentGrades, pcInstrumentosEvaluacion, localAcademicGrades[student.id]),
                },
            };
        });
        return map;
    }, [students, calculatedStudentGrades, localPracticalEvaluations, localInstrumentGrades, pcInstrumentosEvaluacion, localAcademicGrades]);

    const finalGradesAndAverages = useMemo(() => {
        const studentGroups = activePcStudents.reduce((acc, student) => {
            (acc[student.grupo] = acc[student.grupo] || []).push(student);
            return acc;
        }, {} as Record<string, Student[]>);

        Object.keys(studentGroups).forEach(groupName => {
            studentGroups[groupName].sort((a,b) => (a.apellido1 || '').localeCompare(b.apellido1 || ''));
        });

        const allStudentGroups = students.reduce((acc, student) => {
            (acc[student.grupo] = acc[student.grupo] || []).push(student);
            return acc;
        }, {} as Record<string, Student[]>);

        Object.keys(allStudentGroups).forEach(groupName => {
            allStudentGroups[groupName].sort((a,b) => (a.apellido1 || '').localeCompare(b.apellido1 || ''));
        });

        const studentGrades: Record<string, { averages: Record<string, number | null>; periodEvals: Record<string, PeriodEvaluationResult> }> = {};
        students.forEach(student => {
            const periodEvals = evaluateStudentPcPeriods(
                localAcademicGrades[student.id],
                localCalculatedStudentGrades[student.id],
                student.id,
                localInstrumentGrades,
                pcInstrumentosEvaluacion,
                pcRule
            );
            const averages: Record<string, number | null> = {};
            Object.keys(periodEvals).forEach(k => {
                averages[k] = periodEvals[k].roundedAverage;
            });
            studentGrades[student.id] = { averages, periodEvals };
        });
        
        return { studentGroups, allStudentGroups, studentGrades };
    }, [students, activePcStudents, localAcademicGrades, localCalculatedStudentGrades, localInstrumentGrades, pcInstrumentosEvaluacion, pcRule]);

    const getManualGradeDisplay = (studentId: string, periodKey: string, instrumentKey: string): string | number => {
        const manualVal = localAcademicGrades[studentId]?.[periodKey]?.manualGrades?.[instrumentKey];
        if (manualVal !== undefined && manualVal !== null) {
            return manualVal;
        }
        if (instrumentKey === 'examen1' || instrumentKey === 'examen2') {
            const examInstrument = (Object.values(pcInstrumentosEvaluacion) as InstrumentoEvaluacion[]).find((inst: InstrumentoEvaluacion) => 
                inst.nombre?.toLowerCase() === 'examen' || inst.id?.toLowerCase() === 'examen'
            );
            if (examInstrument) {
                const activitiesInPeriod = (examInstrument.activities || []).filter(a => a.trimester === periodKey);
                const activityIndex = instrumentKey === 'examen1' ? 0 : 1;
                const activity = activitiesInPeriod[activityIndex];
                if (activity) {
                    const grades = localInstrumentGrades[studentId]?.[activity.id] ?? instrumentGrades[studentId]?.[activity.id];
                    const grade = typeof grades === 'object' && grades !== null && 'normal' in grades ? grades.normal : (typeof grades === 'number' ? grades : null);
                    if (grade !== null && grade !== undefined) return grade;
                }
            }
        }
        return '';
    };

    const handleManualGradeChange = (studentId: string, periodKey: string, instrumentKey: string, value: string) => {
        const cleaned = value.replace(',', '.');
        const numericValue = cleaned === '' ? null : parseFloat(cleaned);
        if (cleaned !== '' && (isNaN(numericValue as number) || (numericValue as number) < 0 || (numericValue as number) > 10)) return;

        setLocalAcademicGrades(prev => {
            const newGrades = JSON.parse(JSON.stringify(prev));
            if (!newGrades[studentId]) newGrades[studentId] = {};
            if (!newGrades[studentId][periodKey]) newGrades[studentId][periodKey] = { manualGrades: {} };
            newGrades[studentId][periodKey].manualGrades[instrumentKey] = numericValue;
            return newGrades;
        });

        if (instrumentKey === 'examen1' || instrumentKey === 'examen2') {
            const examInstrument = (Object.values(pcInstrumentosEvaluacion) as InstrumentoEvaluacion[]).find((inst: InstrumentoEvaluacion) => 
                inst.nombre?.toLowerCase() === 'examen' || inst.id?.toLowerCase() === 'examen'
            );
            if (examInstrument) {
                const activitiesInPeriod = (examInstrument.activities || []).filter(a => a.trimester === periodKey);
                const activityIndex = instrumentKey === 'examen1' ? 0 : 1;
                const activity = activitiesInPeriod[activityIndex];
                if (activity) {
                    setLocalInstrumentGrades(prev => {
                        const newInstGrades = JSON.parse(JSON.stringify(prev));
                        if (!newInstGrades[studentId]) newInstGrades[studentId] = {};
                        const currentGrade = newInstGrades[studentId][activity.id];
                        if (typeof currentGrade === 'object' && currentGrade !== null && 'normal' in currentGrade) {
                            newInstGrades[studentId][activity.id] = { ...currentGrade, normal: numericValue, isLockedNormal: false };
                        } else {
                            newInstGrades[studentId][activity.id] = { normal: numericValue, rec1: null, rec2: null, isLockedNormal: false, isLockedRec1: false, isLockedRec2: false };
                        }
                        return newInstGrades;
                    });
                }
            }
        }

        setIsDirty(true);
    };

    const getPracticalExamPeriodFromKey = (instrumentKey: string): ExamPeriod | null => {
        const map: Record<string, ExamPeriod> = {
            exPracticoT1: 't1',
            exPracticoT2: 't2',
            exPracticoT3: 't3',
            exPracticoRec: 'rec',
        };
        return map[instrumentKey] || null;
    };

    const handlePracticalGradeChange = (studentId: string, period: ExamPeriod, instrumentKey: string, value: string) => {
        const cleaned = value.replace(',', '.');
        const numericValue = cleaned === '' ? null : parseFloat(cleaned);
        if (cleaned !== '' && (isNaN(numericValue as number) || (numericValue as number) < 0 || (numericValue as number) > 10)) return;

        setLocalPracticalEvaluations(prev => {
            const next = [...prev];
            const evalId = `${studentId}-${period}`;
            const idx = next.findIndex(e => (e.studentId === studentId && e.examPeriod === period) || e.id === evalId);
            const existing = idx > -1 ? next[idx] : undefined;

            if (numericValue === null) {
                if (idx > -1 && existing) {
                    if (hasPracticalRubricScores(existing)) {
                        next[idx] = { ...existing, finalScore: undefined, totalPoints100: undefined, isDirectEntry: false };
                    } else {
                        next.splice(idx, 1);
                    }
                }
                return next;
            }

            const rounded = parseFloat(numericValue.toFixed(2));
            const total100 = parseFloat((rounded * 10).toFixed(1));
            if (idx > -1 && existing) {
                next[idx] = { ...existing, finalScore: rounded, totalPoints100: total100, isDirectEntry: true };
            } else {
                next.push({
                    id: evalId,
                    studentId,
                    examPeriod: period,
                    scores: {},
                    finalScore: rounded,
                    totalPoints100: total100,
                    isDirectEntry: true,
                });
            }
            return next;
        });

        // Clear any legacy fallback value when blanking out a practical exam cell
        if (numericValue === null) {
            setLocalAcademicGrades(prev => {
                if (!prev[studentId]?.[period]?.manualGrades?.[instrumentKey]) return prev;
                const next = JSON.parse(JSON.stringify(prev));
                next[studentId][period].manualGrades[instrumentKey] = null;
                return next;
            });

            const instIdsToClear = new Set<string>(
                period === 't1' ? ['act_ep1', 'act-7'] :
                period === 't2' ? ['act_ep2', 'act-14'] :
                period === 't3' ? ['act_ep3'] : []
            );
            (Object.values(pcInstrumentosEvaluacion) as InstrumentoEvaluacion[]).forEach(inst => {
                const name = (inst.nombre || '').toLowerCase();
                if (name.includes('práctico') || name.includes('practico')) {
                    (inst.activities || []).forEach(act => {
                        if (act.trimester === period) instIdsToClear.add(act.id);
                    });
                }
            });
            setLocalInstrumentGrades(prev => {
                const studentMap = prev[studentId];
                if (!studentMap) return prev;
                let changed = false;
                const nextStudentMap = { ...studentMap };
                instIdsToClear.forEach(actId => {
                    if (nextStudentMap[actId] !== undefined && nextStudentMap[actId] !== null) {
                        nextStudentMap[actId] = null;
                        changed = true;
                    }
                });
                return changed ? { ...prev, [studentId]: nextStudentMap } : prev;
            });
        }

        setIsDirty(true);
    };

    const handleCourseGradeChange = (studentId: string, moduleName: string, period: keyof CourseModuleGrades, value: string) => {
        const numericValue = value === '' ? null : parseFloat(value);
         if (value !== '' && (isNaN(numericValue) || numericValue < 0 || numericValue > 10)) return;
        
        setLocalCourseGrades(prev => {
            const newGrades = JSON.parse(JSON.stringify(prev));
            if (!newGrades[studentId]) newGrades[studentId] = {};
            if (!newGrades[studentId][moduleName]) newGrades[studentId][moduleName] = {};
            newGrades[studentId][moduleName][period] = numericValue;
            return newGrades;
        });
        setIsDirty(true);
    };

    const handleToggleConvalidation = (studentId: string, moduleName: string) => {
        setLocalCourseGrades(prev => {
            const newGrades = JSON.parse(JSON.stringify(prev));
            if (!newGrades[studentId]) newGrades[studentId] = {};
            if (!newGrades[studentId][moduleName]) newGrades[studentId][moduleName] = {};

            const currentStatus = newGrades[studentId][moduleName].isConvalidated || false;
            newGrades[studentId][moduleName].isConvalidated = !currentStatus;

            if (!currentStatus) { // Si se está convalidando, limpiar notas
                newGrades[studentId][moduleName].t1 = null;
                newGrades[studentId][moduleName].t2 = null;
                newGrades[studentId][moduleName].t3 = null;
                newGrades[studentId][moduleName].rec = null;
            }

            return newGrades;
        });
        setIsDirty(true);
    };

    const handleSaveChanges = () => {
        if (activeTab === 'principal' || activeTab === 'otros' || activeTab === 'fem') {
            setAcademicGrades(localAcademicGrades);
            setCourseGrades(localCourseGrades);
            setFemConfigs(localFemConfigs);
            setPcFemSettings(localPcFemSettings);
            setInstrumentGrades(localInstrumentGrades);
            setPracticalExamEvaluations(localPracticalEvaluations);
            setIsDirty(false);
            addToast('Calificaciones, exámenes teóricos, prácticos, ponderaciones y configuración de prácticas guardadas con éxito.', 'success');
        }
    };

    return (
    <div>
        <style type="text/css">{`
            @media print {
                .no-print { display: none !important; }
                table { page-break-inside: auto; width: 100%; border-collapse: collapse; }
                thead { display: table-header-group; }
                tr { page-break-inside: avoid; }
                body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
            }
        `}</style>
        <header className="no-print flex flex-wrap justify-between items-center gap-4 mb-6">
            <div>
                <h1 className="text-3xl font-bold text-gray-800 flex items-center">
                    <ClipboardListIcon className="w-8 h-8 mr-3 text-purple-500" />
                    Gestión Académica
                </h1>
                <p className="text-gray-500 mt-1">Introduce y visualiza todas las calificaciones del curso.</p>
            </div>
            {(activeTab === 'principal' || activeTab === 'otros' || activeTab === 'fem') && (
                <div className="flex flex-wrap items-center gap-2">
                    {activeTab === 'principal' && (
                        <>
                            <button 
                                type="button"
                                onClick={() => setIsPracticalModalOpen(true)} 
                                className="flex items-center px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-semibold text-xs transition shadow-xs"
                                title="Introducir, pegar desde Excel o mover notas de exámenes prácticos"
                            >
                                <PencilIcon className="w-4 h-4 mr-1.5 inline-block" /> Notas Ex. Prácticos
                            </button>
                            <button 
                                type="button"
                                onClick={() => setShowWeightsModal(true)} 
                                className="flex items-center px-3 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-semibold text-xs transition"
                            >
                                <SettingsIcon className="w-4 h-4 mr-1 inline-block" /> Ponderación PC/FEM
                            </button>
                        </>
                    )}
                    {activeTab !== 'fem' && (
                        <ExportButtons onExportPdf={() => handleExport('pdf')} onExportExcel={() => handleExport('excel')} />
                    )}
                    <button onClick={handleSaveChanges} disabled={!isDirty} className={`flex items-center px-4 py-2 rounded-lg font-semibold transition ${!isDirty ? 'bg-green-200 text-green-500 cursor-not-allowed' : 'bg-green-500 text-white hover:bg-green-600'}`}>
                        <SaveIcon className="w-5 h-5 mr-1" /> Guardar Cambios
                    </button>
                </div>
            )}
        </header>

        <div className="no-print border-b border-gray-200 mb-6">
            <nav className="flex space-x-2">
                 <button onClick={() => setActiveTab('principal')} className={`px-4 py-2 font-medium text-sm rounded-md ${activeTab === 'principal' ? 'bg-blue-100 text-blue-600' : 'text-gray-500 hover:bg-gray-100'}`}>Módulo Principal (PC)</button>
                 <button onClick={() => setActiveTab('fem')} className={`px-4 py-2 font-medium text-sm rounded-md ${activeTab === 'fem' ? 'bg-indigo-100 text-indigo-700' : 'text-gray-500 hover:bg-gray-100'}`}><SettingsIcon className="w-4 h-4 mr-1 inline-block"/>Prácticas / FEM (PC)</button>
                 <button onClick={() => setActiveTab('instrumentos')} className={`px-4 py-2 font-medium text-sm rounded-md ${activeTab === 'instrumentos' ? 'bg-blue-100 text-blue-600' : 'text-gray-500 hover:bg-gray-100'}`}><PencilIcon className="w-4 h-4 mr-2 inline-block"/>Evaluación por Instrumentos</button>
                 <button onClick={() => setActiveTab('otros')} className={`px-4 py-2 font-medium text-sm rounded-md ${activeTab === 'otros' ? 'bg-blue-100 text-blue-600' : 'text-gray-500 hover:bg-gray-100'}`}>Otros Módulos</button>
            </nav>
        </div>

        <div className="bg-white shadow-md rounded-lg overflow-hidden">
        {activeTab === 'principal' && (
            <>
                {(pcRule.roundingMode !== 'none' || pcRule.requireMinGradeToPass) && (
                    <div className="px-4 py-2.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-3">
                            <span className="font-bold inline-flex items-center gap-1.5">
                                <AlertTriangleIcon className="w-4 h-4 text-amber-700" />
                                Reglas activas en PC:
                            </span>
                            <span className="px-2 py-0.5 rounded bg-white border border-amber-200 font-medium">
                                Redondeo: {ROUNDING_MODE_SHORT_LABEL[pcRule.roundingMode] || pcRule.roundingMode}
                                {pcRule.roundInstruments ? ' (también por apartado)' : ' (solo medias)'}
                            </span>
                            {pcRule.requireMinGradeToPass && (
                                <span className="px-2 py-0.5 rounded bg-red-50 border border-red-200 text-red-700 font-semibold">
                                    Mínimo exigido por apartado: {pcRule.minGradeToPass.toFixed(2)}
                                </span>
                            )}
                        </div>
                        <span className="text-[11px] text-amber-800">Editable en Instrumentos</span>
                    </div>
                )}
                <div className="max-h-[75vh] overflow-y-auto overflow-x-auto relative">
                    <table className="min-w-full text-xs text-center border-collapse">
                        <thead className="bg-gray-100 sticky top-0 z-20 shadow-sm">
                            <tr>
                                <th className="p-2 border font-semibold text-gray-600 min-w-[220px] text-left sticky left-0 z-30 bg-gray-100 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)]" rowSpan={2}>Alumno</th>
                                {ACADEMIC_EVALUATION_STRUCTURE.periods.map(period => (
                                    <th key={period.key} className="p-2 border font-semibold text-gray-600 bg-gray-100" colSpan={period.instruments.length + 2}>
                                        {period.name}
                                    </th>
                                ))}
                                <th className="p-2 border font-semibold text-gray-600 bg-amber-50" rowSpan={2}>Media PC (Teo/Prac)</th>
                                <th className="p-2 border font-semibold text-gray-600 bg-stone-50" rowSpan={2}>+ Prácticas (FEM)</th>
                                <th className="p-2 border font-bold text-gray-800 bg-emerald-100" rowSpan={2}>NOTA FINAL MÓDULO</th>
                                <th className="p-2 border font-bold text-gray-800 bg-emerald-100 min-w-[165px]" rowSpan={2}>Estado Final</th>
                            </tr>
                            <tr>
                                {ACADEMIC_EVALUATION_STRUCTURE.periods.flatMap(period => [
                                    ...period.instruments.map(instrument => (<th key={`${period.key}-${instrument.key}`} className={`p-2 border font-semibold text-gray-500 text-[10px] bg-gray-100`}>{instrument.name} ({instrument.weight * 100}%)</th>)),
                                    <th key={`${period.key}-avg`} className="p-2 border font-bold text-gray-700 bg-gray-200">MEDIA</th>,
                                    <th key={`${period.key}-status`} className="p-2 border font-bold text-gray-700 bg-gray-200 min-w-[130px]">Estado</th>
                                ])}
                            </tr>
                        </thead>
                        <tbody>
                            {Object.entries(finalGradesAndAverages.studentGroups).map(([groupName, studentsInGroup]: [string, Student[]]) => (
                                <React.Fragment key={groupName}>
                                    <tr><td colSpan={100} className="bg-gray-200 font-bold p-1 text-left pl-4 sticky top-[68px] z-10">{groupName}</td></tr>
                                    {studentsInGroup.map((student, index) => {
                                    const studentGradeEntry = finalGradesAndAverages.studentGrades[student.id];
                                    const studentAverageMap = studentGradeEntry.averages;
                                    const periodEvals = studentGradeEntry.periodEvals;
                                    const femConfig = localFemConfigs[student.id];
                                    const complete = calculateStudentPcGradeComplete(studentAverageMap, femConfig, localPcFemSettings, pcRule, periodEvals);
                                    const finalIsRed = complete.finalGrade !== null && (complete.finalGrade < 5 || complete.blockedByMinGrade);
                                    const finalIsGreen = complete.finalGrade !== null && !finalIsRed;
                                    const rowBgClass = finalIsGreen
                                        ? 'bg-emerald-50/85 hover:bg-emerald-100/80'
                                        : finalIsRed
                                            ? 'bg-red-50/85 hover:bg-red-100/80'
                                            : index % 2 !== 0
                                                ? 'bg-gray-50 hover:bg-orange-50'
                                                : 'bg-white hover:bg-orange-50';
                                    const stickyBgClass = finalIsGreen
                                        ? 'bg-emerald-50 group-hover:bg-emerald-100 border-l-4 border-l-emerald-500'
                                        : finalIsRed
                                            ? 'bg-red-50 group-hover:bg-red-100 border-l-4 border-l-red-500'
                                            : index % 2 !== 0
                                                ? 'bg-gray-50 group-hover:bg-orange-50'
                                                : 'bg-white group-hover:bg-orange-50';

                                    return (
                                    <tr key={student.id} className={`group transition-colors ${rowBgClass}`}>
                                            <td className={`p-1.5 border text-left font-semibold text-gray-800 min-w-[220px] sticky left-0 z-10 shadow-[2px_0_5px_-2px_rgba(0,0,0,0.1)] ${stickyBgClass}`}>
                                                <div className="flex items-center gap-2">
                                                    <StudentAvatar student={student} size="xs" />
                                                    <span className="truncate">{formatStudentFullName(student)}</span>
                                                </div>
                                            </td>
                                            {ACADEMIC_EVALUATION_STRUCTURE.periods.flatMap(period => {
                                                const periodEval = periodEvals[period.key];
                                                const studentAverage = periodEval?.roundedAverage ?? null;
                                                const avgIsRed = studentAverage !== null && !periodEval?.isPassed;

                                                return [
                                                    ...period.instruments.map(instrument => {
                                                        const practicalPeriod = getPracticalExamPeriodFromKey(instrument.key);
                                                        let calculatedGrade: number | null = null;
                                                        let practicalSourceEval: PracticalExamEvaluation | undefined;
                                                        if (instrument.type === 'calculated') {
                                                            if (instrument.key === 'servicios') {
                                                                const periodKey = period.key as 't1' | 't2' | 't3';
                                                                calculatedGrade = localCalculatedStudentGrades[student.id]?.serviceAverages[periodKey] ?? null;
                                                            } else if (practicalPeriod) {
                                                                calculatedGrade = localCalculatedStudentGrades[student.id]?.practicalExams[practicalPeriod] ?? null;
                                                                practicalSourceEval = localPracticalEvaluations.find(
                                                                    e => e.studentId === student.id && e.examPeriod === practicalPeriod
                                                                );
                                                            }
                                                        }

                                                        const manualDisplay = instrument.type === 'manual' ? getManualGradeDisplay(student.id, period.key, instrument.key) : '';
                                                        const manualNumeric = manualDisplay !== '' ? parseFloat(String(manualDisplay)) : null;
                                                        const rawCellNum = instrument.type === 'manual'
                                                            ? (manualNumeric !== null && !isNaN(manualNumeric) ? manualNumeric : null)
                                                            : calculatedGrade;
                                                        const effCellNum = rawCellNum !== null
                                                            ? (pcRule.roundInstruments ? applyGradeRounding(rawCellNum, pcRule.roundingMode)! : rawCellNum)
                                                            : null;
                                                        const isCellFailingMin = Boolean(
                                                            pcRule.requireMinGradeToPass &&
                                                            effCellNum !== null &&
                                                            effCellNum < pcRule.minGradeToPass &&
                                                            isPcInstRequired(instrument.key)
                                                        );

                                                        return (
                                                        <td
                                                            key={`${period.key}-${instrument.key}`}
                                                            className={`border ${
                                                                isCellFailingMin
                                                                    ? 'bg-red-100/90'
                                                                    : (finalIsGreen || finalIsRed)
                                                                        ? ''
                                                                        : practicalPeriod
                                                                            ? 'bg-emerald-50/30'
                                                                            : instrument.type === 'calculated'
                                                                                ? 'bg-sky-50'
                                                                                : 'bg-amber-50/20'
                                                            }`}
                                                        >
                                                        {instrument.type === 'manual' ? (
                                                            <input 
                                                                type="number" 
                                                                step="0.1" 
                                                                min="0" 
                                                                max="10" 
                                                                value={manualDisplay} 
                                                                onChange={e => handleManualGradeChange(student.id, period.key, instrument.key, e.target.value)} 
                                                                placeholder="-"
                                                                title={
                                                                    isCellFailingMin
                                                                        ? `Apartado suspenso (< ${pcRule.minGradeToPass.toFixed(2)}): impide aprobar el ${period.name}`
                                                                        : `Nota de ${instrument.name} (${period.name}). Haz clic para escribir.`
                                                                }
                                                                className={`w-16 p-1.5 text-center bg-transparent focus:bg-yellow-100 hover:bg-white border rounded outline-none transition text-xs ${
                                                                    isCellFailingMin
                                                                        ? 'text-red-700 font-bold border-red-400'
                                                                        : 'border-transparent focus:border-blue-400 hover:border-gray-300 font-medium'
                                                                }`}
                                                            />
                                                        ) : practicalPeriod ? (
                                                            <input
                                                                type="number"
                                                                step="0.1"
                                                                min="0"
                                                                max="10"
                                                                value={calculatedGrade !== null ? calculatedGrade : ''}
                                                                onChange={e => handlePracticalGradeChange(student.id, practicalPeriod, instrument.key, e.target.value)}
                                                                placeholder="-"
                                                                title={
                                                                    isCellFailingMin
                                                                        ? `Apartado suspenso (< ${pcRule.minGradeToPass.toFixed(2)}): impide aprobar el ${period.name}`
                                                                        : `Nota de ${instrument.name} (${period.name}). ${
                                                                            practicalSourceEval && hasPracticalRubricScores(practicalSourceEval) && !practicalSourceEval.isDirectEntry
                                                                                ? 'Calculada por rúbrica (puedes editarla directamente aquí).'
                                                                                : 'Haz clic para introducir o editar la nota directa.'
                                                                        }`
                                                                }
                                                                className={`w-16 p-1.5 text-center bg-transparent focus:bg-yellow-100 hover:bg-white border rounded outline-none transition text-xs ${
                                                                    isCellFailingMin
                                                                        ? 'text-red-700 font-bold border-red-400'
                                                                        : 'border-transparent focus:border-emerald-500 hover:border-gray-300 font-medium'
                                                                }`}
                                                            />
                                                        ) : (
                                                            <span
                                                                className={`p-1.5 block ${isCellFailingMin ? 'text-red-700 font-bold' : ''}`}
                                                                title={isCellFailingMin ? `Apartado suspenso (< ${pcRule.minGradeToPass.toFixed(2)}): impide aprobar el ${period.name}` : undefined}
                                                            >
                                                                {effCellNum !== null ? effCellNum.toFixed(2) : '-'}
                                                            </span>
                                                        )}
                                                        </td>
                                                    )}),
                                                    <td
                                                        key={`${period.key}-avg`}
                                                        className={`p-1.5 border font-bold ${avgIsRed ? 'text-red-700 bg-red-100/70' : finalIsGreen ? 'text-emerald-900' : 'text-black bg-stone-100/70'}`}
                                                        title={
                                                            periodEval?.rawAverage !== null && periodEval?.rawAverage !== studentAverage
                                                                ? `Media exacta: ${periodEval.rawAverage.toFixed(2)} → Redondeada: ${studentAverage?.toFixed(2)}`
                                                                : undefined
                                                        }
                                                    >
                                                        {studentAverage !== null ? studentAverage.toFixed(2) : '-'}
                                                    </td>,
                                                    <td
                                                        key={`${period.key}-status`}
                                                        className={`p-1.5 border text-[11px] leading-tight ${
                                                            studentAverage === null
                                                                ? 'text-gray-400'
                                                                : periodEval.blockedByMinGrade
                                                                    ? 'bg-red-100/80 text-red-700 font-bold'
                                                                    : !periodEval.isPassed
                                                                        ? 'text-red-700 font-semibold'
                                                                        : 'text-emerald-800 font-semibold'
                                                        }`}
                                                        title={periodEval?.statusText}
                                                    >
                                                        {studentAverage === null ? '-' : periodEval.statusText}
                                                    </td>
                                                ];
                                            })}
                                            <>
                                                {/* Media PC (Teo/Prac) before FEM */}
                                                <td
                                                    className={`p-1.5 border font-semibold ${complete.isFailedAcademic && complete.academicGrade !== null ? 'text-red-700 bg-red-100/70' : finalIsGreen ? 'text-emerald-900' : 'text-gray-800 bg-amber-50/50'}`}
                                                    title={complete.rawAcademicGrade !== null && complete.rawAcademicGrade !== complete.academicGrade ? `Exacta: ${complete.rawAcademicGrade.toFixed(2)}` : undefined}
                                                >
                                                    {complete.academicGrade !== null ? complete.academicGrade.toFixed(2) : '-'}
                                                </td>

                                                {/* + Prácticas (FEM) Status */}
                                                <td className="p-1 border text-center whitespace-nowrap">
                                                    <button 
                                                        type="button"
                                                        onClick={() => setActiveTab('fem')} 
                                                        className="px-2 py-1 bg-white border hover:bg-indigo-50 text-indigo-700 border-indigo-200 rounded text-[10px] inline-flex items-center gap-1 font-semibold shadow-sm transition"
                                                        title="Haz clic para ver y configurar las prácticas en la pestaña dedicada"
                                                    >
                                                        <SettingsIcon className="w-3 h-3 text-indigo-500 inline-block" />
                                                        {complete.isFctActive ? 'FCT (Antigua)' : complete.isFemActive && complete.femGrade !== null ? `FEM (${complete.femGrade?.toFixed(1)})` : 'Configurar'}
                                                    </button>
                                                </td>

                                                {/* NOTA FINAL MÓDULO */}
                                                <td
                                                    className={`p-1.5 border font-extrabold text-[13px] ${finalIsRed ? 'text-red-700 bg-red-100/80' : finalIsGreen ? 'text-emerald-800 bg-emerald-100/80' : 'text-gray-400'}`}
                                                    title={complete.rawFinalGrade !== null && complete.rawFinalGrade !== complete.finalGrade ? `Exacta: ${complete.rawFinalGrade.toFixed(2)}` : undefined}
                                                >
                                                    {complete.finalGrade !== null ? complete.finalGrade.toFixed(2) : '-'}
                                                </td>

                                                {/* Estado Final */}
                                                <td
                                                    className={`p-1.5 border text-[11px] leading-tight ${
                                                        complete.finalGrade === null
                                                            ? 'text-gray-400'
                                                            : complete.blockedByMinGrade
                                                                ? 'bg-red-100/80 text-red-700 font-bold'
                                                                : complete.finalGrade < 5
                                                                    ? 'text-red-700 font-semibold'
                                                                    : 'text-emerald-800 font-semibold'
                                                    }`}
                                                    title={complete.statusText}
                                                >
                                                    {complete.finalGrade === null ? '-' : complete.statusText}
                                                </td>
                                            </>
                                        </tr>
                                    );
                                    })}
                                </React.Fragment>
                            ))}
                        </tbody>
                    </table>
                </div>
            </>
        )}
        {activeTab === 'fem' && (
            <div className="p-6 space-y-6">
                {/* 1. Global Weighting Controls */}
                <div className="bg-gradient-to-r from-indigo-50 to-purple-50 rounded-xl p-5 border border-indigo-100 shadow-sm">
                    <div className="flex items-center space-x-2.5 mb-3">
                        <SettingsIcon className="w-5 h-5 text-indigo-600" />
                        <h3 className="font-bold text-gray-800 text-sm">Configuración de Ponderación Global (PC y FEM)</h3>
                    </div>
                    <p className="text-gray-600 text-xs mb-4">
                        Define los pesos porcentuales utilizados para calcular la nota final uniendo la parte académica (Productos Culinarios) y la parte práctica en empresas.
                    </p>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-end">
                        <div className="space-y-1.5 text-left">
                            <label className="block text-xs font-semibold text-gray-700">Ponderación Académica PC (%):</label>
                            <div className="relative rounded-md shadow-sm">
                                <input
                                    type="number"
                                    min="0"
                                    max="100"
                                    value={localPcFemSettings.pcWeight}
                                    onChange={e => {
                                        const pcVal = Math.min(100, Math.max(0, parseInt(e.target.value) || 0));
                                        setLocalPcFemSettings(prev => ({ ...prev, pcWeight: pcVal, femWeight: 100 - pcVal }));
                                        setIsDirty(true);
                                    }}
                                    className="w-full pl-3 pr-8 py-2 bg-white border border-gray-300 rounded-lg text-xs font-bold text-center focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                                />
                                <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                                    <span className="text-gray-500 text-xs font-bold">%</span>
                                </div>
                            </div>
                        </div>

                        <div className="space-y-1.5 text-left">
                            <label className="block text-xs font-semibold text-gray-700">Ponderación Prácticas FEM (%):</label>
                            <div className="relative rounded-md shadow-sm">
                                <input
                                    type="number"
                                    min="0"
                                    max="100"
                                    value={localPcFemSettings.femWeight}
                                    onChange={e => {
                                        const femVal = Math.min(100, Math.max(0, parseInt(e.target.value) || 0));
                                        setLocalPcFemSettings(prev => ({ ...prev, femWeight: femVal, pcWeight: 100 - femVal }));
                                        setIsDirty(true);
                                    }}
                                    className="w-full pl-3 pr-8 py-2 bg-white border border-gray-300 rounded-lg text-xs font-bold text-center focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500"
                                />
                                <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                                    <span className="text-gray-500 text-xs font-bold">%</span>
                                </div>
                            </div>
                        </div>

                        <div className="p-3 bg-white/70 border rounded-lg flex items-center cursor-pointer select-none">
                            <label className="flex items-start gap-2.5 font-medium text-gray-700 cursor-pointer w-full">
                                <input
                                    type="checkbox"
                                    checked={localPcFemSettings.recEvaluates100Percent}
                                    onChange={e => {
                                        setLocalPcFemSettings(prev => ({ ...prev, recEvaluates100Percent: e.target.checked }));
                                        setIsDirty(true);
                                    }}
                                    className="rounded text-indigo-600 focus:ring-indigo-500 w-4 h-4 mt-0.5"
                                />
                                <div className="text-left">
                                    <span className="text-xs font-semibold block">REC evalúa al 100% directly</span>
                                    <span className="text-[10px] text-gray-500 block leading-tight">Ignora la nota FEM en caso de ir a recuperación.</span>
                                </div>
                            </label>
                        </div>
                    </div>
                </div>

                {/* 2. Students List with search bar and inline editor */}
                <div className="space-y-4">
                    <div className="flex flex-wrap justify-between items-center gap-4">
                        <div className="text-left">
                            <h4 className="font-bold text-gray-800 text-sm">Régimen y Calificaciones de Prácticas por Alumno</h4>
                            <p className="text-gray-500 text-[11px]">Asigna o modifica el estado de las prácticas de cada estudiante.</p>
                        </div>
                        <div className="w-full sm:w-64">
                            <input
                                type="text"
                                placeholder="🔍 Buscar alumno..."
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                                className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                        </div>
                    </div>

                    <div className="overflow-x-auto bg-white rounded-lg border shadow-sm">
                        <table className="min-w-full text-xs text-center border-collapse">
                            <thead className="bg-gray-100 sticky top-0 z-10 font-semibold text-gray-700">
                                <tr className="border-b">
                                    <th className="p-3 border text-left min-w-[220px] sticky left-0 bg-gray-100 z-20">Alumno</th>
                                    <th className="p-3 border w-44">Régimen de Prácticas</th>
                                    <th className="p-3 border text-left">Variables y Calificaciones de Prácticas</th>
                                    <th className="p-3 border w-36">Nota Prácticas</th>
                                    <th className="p-3 border w-40 bg-indigo-50/50">Nota Final (PC + FEM)</th>
                                </tr>
                            </thead>
                            <tbody>
                                {Object.entries(finalGradesAndAverages.allStudentGroups).map(([groupName, studentsInGroup]: [string, Student[]]) => {
                                    // Filter students in current group based on search query
                                    const filteredStudents = studentsInGroup.filter(student => {
                                        const fullName = `${student.nombre} ${student.apellido1} ${student.apellido2}`.toLowerCase();
                                        return fullName.includes(searchQuery.toLowerCase());
                                    });

                                    if (filteredStudents.length === 0) return null;

                                    return (
                                        <React.Fragment key={groupName}>
                                            <tr className="bg-indigo-50/30">
                                                <td colSpan={5} className="border p-2 text-left font-bold text-indigo-900 border-indigo-100 pl-4 bg-indigo-50/20">
                                                    📌 {groupName}
                                                </td>
                                            </tr>
                                            {filteredStudents.map((student, sIdx) => {
                                                const stConfig = localFemConfigs[student.id] || {
                                                    hasFem1: false,
                                                    fem1Grade: null,
                                                    hasFem2: false,
                                                    fem2Grade: null,
                                                    hasFct: false,
                                                    isConvalidated: false,
                                                    convalidationGrade: 5.0,
                                                    convalidatedPart: null
                                                };

                                                const currentRegime = stConfig.isConvalidated 
                                                    ? 'convalidated' 
                                                    : stConfig.hasFct 
                                                        ? 'fct' 
                                                        : (stConfig.hasFem1 || stConfig.hasFem2) 
                                                            ? 'dual' 
                                                            : 'none';

                                                const studentGradeEntry = finalGradesAndAverages.studentGrades[student.id];
                                                const studentAverageMap = studentGradeEntry.averages;
                                                const complete = calculateStudentPcGradeComplete(studentAverageMap, stConfig, localPcFemSettings, pcRule, studentGradeEntry.periodEvals);
                                                const femRowFailed = complete.finalGrade !== null && (complete.finalGrade < 5 || complete.blockedByMinGrade);
                                                const femRowPassed = complete.finalGrade !== null && !femRowFailed;
                                                const femRowTone = femRowPassed
                                                    ? 'bg-emerald-50/85 hover:bg-emerald-100/80'
                                                    : femRowFailed
                                                        ? 'bg-red-50/85 hover:bg-red-100/80'
                                                        : sIdx % 2 !== 0
                                                            ? 'bg-gray-50 hover:bg-indigo-50/20'
                                                            : 'bg-white hover:bg-indigo-50/20';
                                                const femStickyTone = femRowPassed
                                                    ? 'bg-emerald-50 border-l-4 border-l-emerald-500'
                                                    : femRowFailed
                                                        ? 'bg-red-50 border-l-4 border-l-red-500'
                                                        : sIdx % 2 !== 0
                                                            ? 'bg-gray-50'
                                                            : 'bg-white';

                                                return (
                                                    <tr key={student.id} className={`border-b transition-colors ${femRowTone}`}>
                                                        {/* Student Name */}
                                                        <td className={`p-2.5 border text-left font-semibold text-gray-800 min-w-[220px] sticky left-0 z-10 shadow-[1px_0_0_rgba(0,0,0,0.1)] ${femStickyTone}`}>
                                                            <div className="flex items-center gap-2">
                                                                <StudentAvatar student={student} size="xs" />
                                                                <span className="truncate">{formatStudentFullName(student)}</span>
                                                            </div>
                                                        </td>

                                                        {/* Régime selection Dropdown */}
                                                        <td className="p-3 border">
                                                            <select
                                                                value={currentRegime}
                                                                onChange={e => {
                                                                    const val = e.target.value as 'none' | 'dual' | 'fct' | 'convalidated';
                                                                    setLocalFemConfigs(prev => {
                                                                        const orig = prev[student.id] || {
                                                                            hasFem1: false, fem1Grade: null,
                                                                            hasFem2: false, fem2Grade: null,
                                                                            hasFct: false, isConvalidated: false,
                                                                            convalidationGrade: 5.0, convalidatedPart: null
                                                                        };
                                                                        const updated = { ...orig };

                                                                        if (val === 'none') {
                                                                            updated.hasFem1 = false;
                                                                            updated.hasFem2 = false;
                                                                            updated.hasFct = false;
                                                                            updated.isConvalidated = false;
                                                                        } else if (val === 'dual') {
                                                                            updated.hasFem1 = false;
                                                                            updated.hasFem2 = true; // Activo FEM2 por defecto
                                                                            updated.hasFct = false;
                                                                            updated.isConvalidated = false;
                                                                            if (updated.fem2Grade === null) updated.fem2Grade = 5.0;
                                                                        } else if (val === 'fct') {
                                                                            updated.hasFem1 = false;
                                                                            updated.hasFem2 = false;
                                                                            updated.hasFct = true;
                                                                            updated.isConvalidated = false;
                                                                        } else if (val === 'convalidated') {
                                                                            updated.hasFem1 = false;
                                                                            updated.hasFem2 = false;
                                                                            updated.hasFct = false;
                                                                            updated.isConvalidated = true;
                                                                            updated.convalidationGrade = 5.0;
                                                                            updated.convalidatedPart = null;
                                                                        }
                                                                        return { ...prev, [student.id]: updated };
                                                                    });
                                                                    setIsDirty(true);
                                                                }}
                                                                className="w-full bg-white border border-gray-300 rounded px-2 py-1 bg-transparent hover:border-gray-400 focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500 font-medium"
                                                            >
                                                                <option value="none">Sin prácticas / No realiza</option>
                                                                <option value="dual">Dual / Prácticas FEM</option>
                                                                <option value="fct">FCT Antigua (Plan Extinto)</option>
                                                                <option value="convalidated">Convalidación / Exención</option>
                                                            </select>
                                                        </td>

                                                        {/* Regime-specific dynamic configurations */}
                                                        <td className="p-3 border text-left">
                                                            {currentRegime === 'none' && (
                                                                <span className="text-gray-400 italic">No cursa módulo de FCT/FEM ni posee convalidación aplicada.</span>
                                                            )}

                                                            {currentRegime === 'fct' && (
                                                                <span className="text-gray-500 font-semibold">
                                                                    🎓 Plan extinguido activo. No pondera (módulo académico califica al 100%).
                                                                </span>
                                                            )}

                                                            {currentRegime === 'convalidated' && (
                                                                <div className="flex flex-wrap items-center gap-4">
                                                                    <div className="flex items-center gap-1.5">
                                                                        <span className="text-gray-600 font-medium text-[11px]">Parte Convalidada:</span>
                                                                        <select
                                                                            value={stConfig.convalidatedPart || ''}
                                                                            onChange={e => {
                                                                                const partVal = (e.target.value || null) as any;
                                                                                setLocalFemConfigs(prev => ({
                                                                                    ...prev,
                                                                                    [student.id]: {
                                                                                        ...(prev[student.id] || stConfig),
                                                                                        convalidatedPart: partVal
                                                                                    }
                                                                                }));
                                                                                setIsDirty(true);
                                                                            }}
                                                                            className="bg-white border rounded px-1.5 py-0.5 text-[11px]"
                                                                        >
                                                                            <option value="">-- Módulo Completo --</option>
                                                                            <option value="fem1">FEM 1 (Prácticas Fase 1)</option>
                                                                            <option value="fem2">FEM 2 (Prácticas Fase 2)</option>
                                                                            <option value="fct">FCT (Fase Extinta)</option>
                                                                        </select>
                                                                    </div>

                                                                    <div className="flex items-center gap-1.5">
                                                                        <span className="text-gray-600 font-medium text-[11px]">Nota convalidada:</span>
                                                                        <input
                                                                            type="number"
                                                                            step="0.1"
                                                                            min="0"
                                                                            max="10"
                                                                            value={stConfig.convalidationGrade ?? 5.0}
                                                                            onChange={e => {
                                                                                const valFloat = Math.min(10, Math.max(0, parseFloat(e.target.value) || 0));
                                                                                setLocalFemConfigs(prev => ({
                                                                                    ...prev,
                                                                                    [student.id]: {
                                                                                        ...(prev[student.id] || stConfig),
                                                                                        convalidationGrade: valFloat
                                                                                    }
                                                                                }));
                                                                                setIsDirty(true);
                                                                            }}
                                                                            className="w-16 border rounded text-center font-bold px-1 py-0.5 text-[11px]"
                                                                        />
                                                                    </div>
                                                                </div>
                                                            )}

                                                            {currentRegime === 'dual' && (
                                                                <div className="flex flex-wrap items-center gap-6">
                                                                    {/* FEM 1 */}
                                                                    <div className="flex items-center gap-2">
                                                                        <input
                                                                            type="checkbox"
                                                                            id={`fem1-chk-${student.id}`}
                                                                            checked={stConfig.hasFem1}
                                                                            onChange={e => {
                                                                                const checkVal = e.target.checked;
                                                                                setLocalFemConfigs(prev => {
                                                                                    const orig = prev[student.id] || stConfig;
                                                                                    return {
                                                                                        ...prev,
                                                                                        [student.id]: {
                                                                                            ...orig,
                                                                                            hasFem1: checkVal,
                                                                                            fem1Grade: checkVal && orig.fem1Grade === null ? 5.0 : orig.fem1Grade
                                                                                        }
                                                                                    };
                                                                                });
                                                                                setIsDirty(true);
                                                                            }}
                                                                            className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5 cursor-pointer"
                                                                        />
                                                                        <label htmlFor={`fem1-chk-${student.id}`} className="font-semibold text-gray-700 cursor-pointer select-none">FEM 1 (1º Año)</label>
                                                                        {stConfig.hasFem1 && (
                                                                            <input
                                                                                type="number"
                                                                                step="0.1"
                                                                                min="0"
                                                                                max="10"
                                                                                value={stConfig.fem1Grade ?? ''}
                                                                                placeholder="0.0"
                                                                                onChange={e => {
                                                                                    const gradeVal = e.target.value === '' ? null : Math.min(10, Math.max(0, parseFloat(e.target.value) || 0));
                                                                                    setLocalFemConfigs(prev => ({
                                                                                        ...prev,
                                                                                        [student.id]: {
                                                                                            ...(prev[student.id] || stConfig),
                                                                                            fem1Grade: gradeVal
                                                                                        }
                                                                                    }));
                                                                                    setIsDirty(true);
                                                                                }}
                                                                                className="w-14 border rounded text-center px-1 font-semibold"
                                                                            />
                                                                        )}
                                                                    </div>

                                                                    {/* FEM 2 */}
                                                                    <div className="flex items-center gap-2">
                                                                        <input
                                                                            type="checkbox"
                                                                            id={`fem2-chk-${student.id}`}
                                                                            checked={stConfig.hasFem2}
                                                                            onChange={e => {
                                                                                const checkVal = e.target.checked;
                                                                                setLocalFemConfigs(prev => {
                                                                                    const orig = prev[student.id] || stConfig;
                                                                                    return {
                                                                                        ...prev,
                                                                                        [student.id]: {
                                                                                            ...orig,
                                                                                            hasFem2: checkVal,
                                                                                            fem2Grade: checkVal && orig.fem2Grade === null ? 5.0 : orig.fem2Grade
                                                                                        }
                                                                                    };
                                                                                });
                                                                                setIsDirty(true);
                                                                            }}
                                                                            className="rounded text-indigo-600 focus:ring-indigo-500 w-3.5 h-3.5 cursor-pointer"
                                                                        />
                                                                        <label htmlFor={`fem2-chk-${student.id}`} className="font-semibold text-gray-700 cursor-pointer select-none">FEM 2 (2º Año)</label>
                                                                        {stConfig.hasFem2 && (
                                                                            <input
                                                                                type="number"
                                                                                step="0.1"
                                                                                min="0"
                                                                                max="10"
                                                                                value={stConfig.fem2Grade ?? ''}
                                                                                placeholder="0.0"
                                                                                onChange={e => {
                                                                                    const gradeVal = e.target.value === '' ? null : Math.min(10, Math.max(0, parseFloat(e.target.value) || 0));
                                                                                    setLocalFemConfigs(prev => ({
                                                                                        ...prev,
                                                                                        [student.id]: {
                                                                                            ...(prev[student.id] || stConfig),
                                                                                            fem2Grade: gradeVal
                                                                                        }
                                                                                    }));
                                                                                    setIsDirty(true);
                                                                                }}
                                                                                className="w-14 border rounded text-center px-1 font-semibold"
                                                                            />
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </td>

                                                        {/* Calculated FEM Grade block */}
                                                        <td className="p-3 border font-bold text-gray-700">
                                                            {complete.isFctActive ? (
                                                                <span className="px-2 py-0.5 bg-gray-100 text-gray-500 rounded text-[10px]">Apto (FCT)</span>
                                                            ) : complete.isFemActive && complete.femGrade !== null ? (
                                                                <span className={`px-2.5 py-0.5 rounded text-[11px] ${complete.femGrade >= 5 ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' : 'bg-red-50 text-red-600 border border-red-100'}`}>
                                                                    {complete.femGrade.toFixed(2)}
                                                                </span>
                                                            ) : complete.isFemActive ? (
                                                                <span className="text-gray-400 italic text-[10px]">Falta nota</span>
                                                            ) : (
                                                                <span className="text-gray-400 italic text-[10px]">-</span>
                                                            )}
                                                        </td>

                                                        {/* Combined final estimated grade */}
                                                        <td className="p-3 border bg-indigo-50/10 font-bold">
                                                            {complete.finalGrade !== null ? (
                                                                <div className="flex flex-col items-center justify-center">
                                                                    <span className={`text-[13px] font-extrabold ${complete.finalGrade >= 5 && !complete.blockedByMinGrade ? 'text-indigo-800' : 'text-red-600'}`}>
                                                                        {complete.finalGrade.toFixed(2)}
                                                                    </span>
                                                                    {complete.blockedByMinGrade ? (
                                                                        <span className="text-[10px] text-red-600 font-bold leading-tight mt-0.5" title={complete.statusText}>
                                                                            {complete.statusText}
                                                                        </span>
                                                                    ) : (
                                                                        <span className="text-[9px] text-gray-400 font-normal leading-none mt-0.5" title={complete.femLabel}>
                                                                            {complete.isFctActive ? '100% PC' : complete.isFemActive && !complete.isFailedAcademic ? `${localPcFemSettings.pcWeight}% + ${localPcFemSettings.femWeight}%` : 'Módulo PC'}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <span className="text-gray-400">-</span>
                                                            )}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </React.Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        )}
        {activeTab === 'instrumentos' && (
            <EvaluacionInstrumentosTab />
        )}
        {activeTab === 'otros' && (
             <div className="overflow-x-auto">
                <table className="min-w-full text-sm text-center">
                     <thead className="bg-gray-100">
                        <tr>
                            <th className="p-2 border font-semibold text-gray-600 text-left min-w-[220px] sticky left-0 bg-gray-100 z-20">Alumno</th>
                            {COURSE_MODULES.map(module => <th key={module.name} colSpan={module.trimesters + 4} className="p-2 border font-semibold text-gray-600">{module.name}</th>)}
                        </tr>
                         <tr>
                            <th className="p-2 border font-semibold text-gray-600 text-left min-w-[220px] sticky left-0 bg-gray-100 z-20"></th>
                            {COURSE_MODULES.flatMap(module => [
                                <th key={`${module.name}-t1`} className="p-2 border font-semibold text-gray-500 text-[10px]">T1</th>,
                                <th key={`${module.name}-t2`} className="p-2 border font-semibold text-gray-500 text-[10px]">T2</th>,
                                ...(module.trimesters === 3 ? [<th key={`${module.name}-t3`} className="p-2 border font-semibold text-gray-500 text-[10px]">T3</th>] : []),
                                <th key={`${module.name}-rec`} className="p-2 border font-semibold text-gray-500 text-[10px]">REC</th>,
                                <th key={`${module.name}-final`} className="p-2 border font-bold text-gray-700 bg-gray-200">FINAL</th>,
                                <th key={`${module.name}-status`} className="p-2 border font-semibold text-gray-600 text-[10px] bg-gray-200 min-w-[130px]">Estado</th>,
                                <th key={`${module.name}-action`} className="p-2 border font-semibold text-gray-500 text-[10px]">Acción</th>,
                            ])}
                        </tr>
                    </thead>
                    <tbody>
                         {students.map((student, index) => {
                            const studentCourseGrades = localCourseGrades[student.id] || {};
                            const moduleSummaries = COURSE_MODULES.map(module => {
                                const isConvalidated = studentCourseGrades[module.name]?.isConvalidated;
                                const recVal = studentCourseGrades[module.name]?.rec ?? null;

                                let t1Val: number | null = null;
                                let t2Val: number | null = null;
                                let t3Val: number | null = null;
                                let finalVal: number | null = null;
                                let t1FailedMin = false;
                                let t2FailedMin = false;
                                let t3FailedMin = false;
                                let finalBlocked = false;
                                let finalPassed = false;
                                let statusText = '-';
                                let calculated = false;

                                if (module.name === 'Optativa' || module.name === 'Proyecto') {
                                    const modRule = module.name === 'Optativa' ? optativaRule : proyectoRule;
                                    const modEval = evaluateModularGrades(
                                        student.id,
                                        localInstrumentGrades,
                                        module.name === 'Optativa' ? optativaInstrumentosEvaluacion : proyectoInstrumentosEvaluacion,
                                        localCalculatedStudentGrades[student.id],
                                        modRule,
                                        module.name === 'Proyecto'
                                            ? { proyectoGroups, proyectoEvaluations, courseGrades: localCourseGrades }
                                            : undefined
                                    );
                                    calculated = true;
                                    t1Val = modEval.t1;
                                    t2Val = modEval.t2;
                                    t3Val = modEval.t3;
                                    t1FailedMin = t1Val !== null && !modEval.periods.t1.isPassed;
                                    t2FailedMin = t2Val !== null && !modEval.periods.t2.isPassed;
                                    t3FailedMin = t3Val !== null && !modEval.periods.t3.isPassed;

                                    if (recVal !== null && !isNaN(recVal)) {
                                        finalVal = applyGradeRounding(recVal, modRule.roundingMode);
                                        finalPassed = finalVal !== null && finalVal >= 5;
                                        finalBlocked = false;
                                        statusText = finalVal === null ? '-' : finalPassed ? 'Aprobado (Rec.)' : 'Suspenso';
                                    } else {
                                        finalVal = modEval.final;
                                        finalBlocked = modEval.periods.final.blockedByMinGrade;
                                        finalPassed = modEval.periods.final.isPassed;
                                        statusText = modEval.periods.final.statusText;
                                    }
                                } else {
                                    const stored = studentCourseGrades[module.name] || {};
                                    t1Val = stored.t1 ?? null;
                                    t2Val = stored.t2 ?? null;
                                    t3Val = stored.t3 ?? null;
                                    const summary = evaluateCourseModuleSummary(
                                        t1Val,
                                        t2Val,
                                        module.trimesters === 3 ? t3Val : null,
                                        recVal,
                                        DEFAULT_MODULE_GRADING_RULE
                                    );
                                    finalVal = summary.roundedAverage;
                                    finalBlocked = summary.blockedByMinGrade;
                                    finalPassed = summary.isPassed;
                                    statusText = summary.statusText;
                                    t1FailedMin = t1Val !== null && t1Val < 5;
                                    t2FailedMin = t2Val !== null && t2Val < 5;
                                    t3FailedMin = t3Val !== null && t3Val < 5;
                                }

                                return {
                                    module,
                                    isConvalidated,
                                    recVal,
                                    t1Val,
                                    t2Val,
                                    t3Val,
                                    finalVal,
                                    t1FailedMin,
                                    t2FailedMin,
                                    t3FailedMin,
                                    finalBlocked,
                                    finalPassed,
                                    statusText,
                                    calculated,
                                };
                            });

                            const evaluatedMods = moduleSummaries.filter(m => !m.isConvalidated && m.finalVal !== null);
                            const hasAnyFailedMod = evaluatedMods.some(m => !m.finalPassed);
                            const allEvaluatedPassed = evaluatedMods.length > 0 && !hasAnyFailedMod;
                            const otrosRowClass = hasAnyFailedMod
                                ? 'bg-red-50/60 hover:bg-red-100/60'
                                : allEvaluatedPassed
                                    ? 'bg-emerald-50/60 hover:bg-emerald-100/60'
                                    : index % 2 !== 0
                                        ? 'bg-gray-50 hover:bg-orange-50'
                                        : 'bg-white hover:bg-orange-50';
                            const otrosStickyClass = hasAnyFailedMod
                                ? 'bg-red-50 group-hover:bg-red-100 border-l-4 border-l-red-500'
                                : allEvaluatedPassed
                                    ? 'bg-emerald-50 group-hover:bg-emerald-100 border-l-4 border-l-emerald-500'
                                    : index % 2 !== 0
                                        ? 'bg-gray-50 group-hover:bg-orange-50'
                                        : 'bg-white group-hover:bg-orange-50';

                            return (
                            <tr key={student.id} className={`group transition-colors ${otrosRowClass}`}>
                                <td className={`p-1.5 border text-left font-semibold text-gray-800 min-w-[220px] sticky left-0 z-10 ${otrosStickyClass}`}>
                                    <div className="flex items-center gap-2">
                                        <StudentAvatar student={student} size="xs" />
                                        <span className="truncate">{formatStudentFullName(student)}</span>
                                    </div>
                                </td>
                                {moduleSummaries.map(({
                                    module,
                                    isConvalidated,
                                    recVal,
                                    t1Val,
                                    t2Val,
                                    t3Val,
                                    finalVal,
                                    t1FailedMin,
                                    t2FailedMin,
                                    t3FailedMin,
                                    finalBlocked,
                                    finalPassed,
                                    statusText,
                                    calculated,
                                }) => {
                                    const finalIsRed = finalVal !== null && !finalPassed;
                                    const modCellTone = finalVal === null
                                        ? ''
                                        : finalIsRed
                                            ? 'bg-red-50/90'
                                            : 'bg-emerald-50/80';

                                    return (
                                        <React.Fragment key={module.name}>
                                            {isConvalidated ? (
                                                <>
                                                    <td colSpan={module.trimesters + 3} className="border text-center font-bold text-green-600 bg-green-50">CONVALIDADA</td>
                                                    <td className="border text-center"><button onClick={() => handleToggleConvalidation(student.id, module.name)} className="text-xs text-gray-500 hover:text-red-600 p-1">Anular</button></td>
                                                </>
                                            ) : (
                                                <>
                                                    <td className={`border ${t1FailedMin ? 'bg-red-100/90' : modCellTone || (calculated ? 'bg-gray-50' : '')}`}>
                                                        {calculated ? 
                                                            <span className={`p-1.5 block text-center font-medium ${t1FailedMin ? 'text-red-700 font-bold' : 'text-gray-700'}`}>{t1Val?.toFixed(2) ?? '-'}</span> :
                                                            <input type="number" step="0.1" min="0" max="10" value={t1Val ?? ''} onChange={e => handleCourseGradeChange(student.id, module.name, 't1', e.target.value)} className={`w-16 p-1.5 text-center bg-transparent focus:bg-yellow-100 outline-none ${t1FailedMin ? 'text-red-700 font-bold' : ''}`} />
                                                        }
                                                    </td>
                                                    <td className={`border ${t2FailedMin ? 'bg-red-100/90' : modCellTone || (calculated ? 'bg-gray-50' : '')}`}>
                                                        {calculated ?
                                                            <span className={`p-1.5 block text-center font-medium ${t2FailedMin ? 'text-red-700 font-bold' : 'text-gray-700'}`}>{t2Val?.toFixed(2) ?? '-'}</span> :
                                                            <input type="number" step="0.1" min="0" max="10" value={t2Val ?? ''} onChange={e => handleCourseGradeChange(student.id, module.name, 't2', e.target.value)} className={`w-16 p-1.5 text-center bg-transparent focus:bg-yellow-100 outline-none ${t2FailedMin ? 'text-red-700 font-bold' : ''}`} />
                                                        }
                                                    </td>
                                                    {module.trimesters === 3 && (
                                                        <td className={`border ${t3FailedMin ? 'bg-red-100/90' : modCellTone || (calculated ? 'bg-gray-50' : '')}`}>
                                                            {calculated ?
                                                                <span className={`p-1.5 block text-center font-medium ${t3FailedMin ? 'text-red-700 font-bold' : 'text-gray-700'}`}>{t3Val?.toFixed(2) ?? '-'}</span> :
                                                                <input type="number" step="0.1" min="0" max="10" value={t3Val ?? ''} onChange={e => handleCourseGradeChange(student.id, module.name, 't3', e.target.value)} className={`w-16 p-1.5 text-center bg-transparent focus:bg-yellow-100 outline-none ${t3FailedMin ? 'text-red-700 font-bold' : ''}`} />
                                                            }
                                                        </td>
                                                    )}
                                                    <td className={`border ${modCellTone}`}><input type="number" step="0.1" min="0" max="10" value={recVal ?? ''} onChange={e => handleCourseGradeChange(student.id, module.name, 'rec', e.target.value)} className="w-16 p-1.5 text-center bg-transparent focus:bg-yellow-100 outline-none" /></td>
                                                    <td className={`p-1.5 border font-bold ${finalIsRed ? 'text-red-700 bg-red-100/90' : finalVal !== null ? 'text-emerald-800 bg-emerald-100/80' : 'text-black bg-stone-100'}`}>{finalVal?.toFixed(2) ?? '-'}</td>
                                                    <td
                                                        className={`p-1.5 border text-[11px] leading-tight ${
                                                            finalVal === null
                                                                ? 'text-gray-400'
                                                                : finalBlocked
                                                                    ? 'bg-red-100/90 text-red-700 font-bold'
                                                                    : !finalPassed
                                                                        ? 'bg-red-100/70 text-red-700 font-semibold'
                                                                        : 'bg-emerald-100/70 text-emerald-800 font-semibold'
                                                        }`}
                                                        title={statusText}
                                                    >
                                                        {finalVal === null ? '-' : statusText}
                                                    </td>
                                                    <td className={`border text-center ${modCellTone}`}>
                                                        <button onClick={() => handleToggleConvalidation(student.id, module.name)} className="text-xs bg-green-100 text-green-700 px-2 py-1 rounded hover:bg-green-200">Convalidar</button>
                                                    </td>
                                                </>
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                            </tr>
                         );})}
                    </tbody>
                </table>
             </div>
        )}
        </div>

        {/* Modal: Student FEM Config */}
        {selectedFemStudent && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-lg shadow-xl max-w-md w-full overflow-hidden border">
              <div className="bg-gray-950 text-white p-4 flex justify-between items-center">
                <h3 className="font-bold text-sm">Prácticas y FEM - {selectedFemStudent.nombre} {selectedFemStudent.apellido1}</h3>
                <button 
                  onClick={() => setSelectedFemStudent(null)} 
                  className="text-gray-400 hover:text-white font-bold text-xl"
                >
                  &times;
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs text-left max-h-[70vh] overflow-y-auto">
                <div>
                  <label className="flex items-center gap-2 font-semibold text-gray-700 cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={tempFemConfig.hasFct}
                      onChange={e => setTempFemConfig(prev => ({
                        ...prev,
                        hasFct: e.target.checked,
                        hasFem1: e.target.checked ? false : prev.hasFem1,
                        hasFem2: e.target.checked ? false : prev.hasFem2,
                        isConvalidated: e.target.checked ? false : prev.isConvalidated,
                      }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                    />
                    <span>Prácticas FCT (Extinguir)</span>
                  </label>
                  <p className="text-[10px] text-gray-500 ml-6 mt-1">
                    Los alumnos que cursan FCT antigua no modifican la nota final (se evalúa al 100% la parte académica).
                  </p>
                </div>

                <hr className="my-2" />

                <div className="space-y-3">
                  <label className="flex items-center gap-2 font-semibold text-gray-700 cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={tempFemConfig.isConvalidated}
                      onChange={e => setTempFemConfig(prev => ({
                        ...prev,
                        isConvalidated: e.target.checked,
                        hasFct: e.target.checked ? false : prev.hasFct
                      }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 cursor-pointer"
                    />
                    <span>Convalidación parcial o total (Convalidada)</span>
                  </label>
                  
                  {tempFemConfig.isConvalidated && (
                    <div className="ml-6 p-3 bg-gray-50 border rounded-md space-y-3">
                      <div>
                        <label className="block text-[10px] font-medium text-gray-600 mb-1">Nota Convalidación:</label>
                        <input 
                          type="number"
                          step="0.1"
                          min="0"
                          max="10"
                          value={tempFemConfig.convalidationGrade ?? 5.0}
                          onChange={e => setTempFemConfig(prev => ({ ...prev, convalidationGrade: parseFloat(e.target.value) || 0 }))}
                          className="w-full p-1.5 border rounded bg-white text-xs text-center font-bold"
                        />
                        <p className="text-[9px] text-gray-400 mt-0.5">Por defecto es 5.0, pero se permite introducir una nota superior manualmente.</p>
                      </div>

                      <div>
                        <label className="block text-[10px] font-medium text-gray-600 mb-1">Parte Convalidada:</label>
                        <select
                          value={tempFemConfig.convalidatedPart || ''}
                          onChange={e => setTempFemConfig(prev => ({ ...prev, convalidatedPart: (e.target.value || null) as any }))}
                          className="w-full p-1.5 border rounded bg-white text-xs"
                        >
                          <option value="">-- Módulo Completo (General) --</option>
                          <option value="fem1">FEM 1 (Prácticas Fase 1)</option>
                          <option value="fem2">FEM 2 (Prácticas Fase 2)</option>
                          <option value="fct">FCT (Formación Centros de Trabajo)</option>
                        </select>
                        <p className="text-[9px] text-gray-400 mt-0.5">
                          Selecciona qué parte se convalida con esa nota.
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {!tempFemConfig.hasFct && (
                  <>
                    <hr className="my-2" />

                    <div className="space-y-3">
                      <div className="flex items-start gap-3">
                        <input 
                          type="checkbox" 
                          id="fem1-check"
                          checked={tempFemConfig.hasFem1 || (tempFemConfig.isConvalidated && tempFemConfig.convalidatedPart === 'fem1')}
                          disabled={tempFemConfig.isConvalidated && tempFemConfig.convalidatedPart === 'fem1'}
                          onChange={e => setTempFemConfig(prev => ({ ...prev, hasFem1: e.target.checked }))}
                          className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 mt-0.5"
                        />
                        <div className="flex-1">
                          <label htmlFor="fem1-check" className="font-semibold text-gray-700 block">FEM 1 (Prácticas Fase 1)</label>
                          <p className="text-[10px] text-gray-400">Si solo se completó para referencia histórica (año anterior), no modifica la nota si no hay FEM 2.</p>
                          {(tempFemConfig.hasFem1 || (tempFemConfig.isConvalidated && tempFemConfig.convalidatedPart === 'fem1')) && (
                            <div className="mt-1 flex items-center gap-2">
                              <span className="text-[10px] text-gray-500">Nota evaluada:</span>
                              <input 
                                type="number"
                                step="0.1" 
                                min="0"
                                max="10"
                                disabled={tempFemConfig.isConvalidated && tempFemConfig.convalidatedPart === 'fem1'}
                                value={tempFemConfig.isConvalidated && tempFemConfig.convalidatedPart === 'fem1' ? tempFemConfig.convalidationGrade : (tempFemConfig.fem1Grade ?? '')}
                                onChange={e => setTempFemConfig(prev => ({ ...prev, fem1Grade: e.target.value === '' ? null : parseFloat(e.target.value) }))}
                                className="w-16 p-1 border rounded text-center text-xs"
                              />
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-start gap-3">
                        <input 
                          type="checkbox" 
                          id="fem2-check"
                          checked={tempFemConfig.hasFem2 || (tempFemConfig.isConvalidated && tempFemConfig.convalidatedPart === 'fem2')}
                          disabled={tempFemConfig.isConvalidated && tempFemConfig.convalidatedPart === 'fem2'}
                          onChange={e => setTempFemConfig(prev => ({ ...prev, hasFem2: e.target.checked }))}
                          className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 mt-0.5"
                        />
                        <div className="flex-1">
                          <label htmlFor="fem2-check" className="font-semibold text-gray-700 block">FEM 2 (Prácticas Fase 2)</label>
                          {(tempFemConfig.hasFem2 || (tempFemConfig.isConvalidated && tempFemConfig.convalidatedPart === 'fem2')) && (
                            <div className="mt-1 flex items-center gap-2">
                              <span className="text-[10px] text-gray-500">Nota evaluada:</span>
                              <input 
                                type="number"
                                step="0.1" 
                                min="0"
                                max="10"
                                disabled={tempFemConfig.isConvalidated && tempFemConfig.convalidatedPart === 'fem2'}
                                value={tempFemConfig.isConvalidated && tempFemConfig.convalidatedPart === 'fem2' ? tempFemConfig.convalidationGrade : (tempFemConfig.fem2Grade ?? '')}
                                onChange={e => setTempFemConfig(prev => ({ ...prev, fem2Grade: e.target.value === '' ? null : parseFloat(e.target.value) }))}
                                className="w-16 p-1 border rounded text-center text-xs"
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="p-3 bg-gray-50 border-t flex justify-end gap-2">
                <button 
                  onClick={() => setSelectedFemStudent(null)} 
                  className="px-3 py-1.5 bg-white border text-gray-700 rounded-md hover:bg-gray-100 text-[11px]"
                >
                  Cancelar
                </button>
                <button 
                  onClick={handleSaveStudentFemConfig} 
                  className="px-3 py-1.5 bg-blue-600 text-white rounded-md hover:bg-blue-700 text-[11px] font-semibold"
                >
                  Guardar Configuración
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal: Global weights Settings */}
        {showWeightsModal && (
          <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
            <div className="bg-white rounded-lg shadow-xl max-w-sm w-full overflow-hidden border">
              <div className="bg-gray-950 text-white p-4 flex justify-between items-center">
                <h3 className="font-bold text-sm">Ponderaciones y Recuperación</h3>
                <button 
                  onClick={() => setShowWeightsModal(false)} 
                  className="text-gray-400 hover:text-white font-bold text-xl"
                >
                  &times;
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs text-left">
                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Ponderación Módulo Teórico/Práctico (%):</label>
                  <input 
                    type="number"
                    min="0"
                    max="100"
                    value={tempWeights.pcWeight}
                    onChange={e => {
                      const val = parseInt(e.target.value) || 0;
                      setTempWeights(prev => ({ ...prev, pcWeight: val, femWeight: 100 - val }));
                    }}
                    className="w-full p-2 border rounded text-xs text-center font-bold"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-gray-700 mb-1">Ponderación Prácticas FEM (%):</label>
                  <input 
                    type="number"
                    min="0"
                    max="100"
                    value={tempWeights.femWeight}
                    onChange={e => {
                      const val = parseInt(e.target.value) || 0;
                      setTempWeights(prev => ({ ...prev, femWeight: val, pcWeight: 100 - val }));
                    }}
                    className="w-full p-2 border rounded text-xs text-center font-bold"
                  />
                </div>

                <hr className="my-2" />

                <div>
                  <label className="flex items-start gap-2 font-semibold text-gray-700 cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={tempWeights.recEvaluates100Percent}
                      onChange={e => setTempWeights(prev => ({ ...prev, recEvaluates100Percent: e.target.checked }))}
                      className="rounded text-blue-600 focus:ring-blue-500 w-4 h-4 mt-0.5 cursor-pointer"
                    />
                    <span>La recuperación (REC) evalúa el 100% directamente</span>
                  </label>
                  <p className="text-[10px] text-gray-500 ml-6 mt-1">
                    Si está activado, en caso de ir a convocatoria REC, la nota final será directamente la nota de recuperación (ignurando la FEM).
                    Si está desactivado, se seguirá aplicando la ponderación ({tempWeights.pcWeight}% Rec + {tempWeights.femWeight}% FEM).
                  </p>
                </div>
              </div>

              <div className="p-3 bg-gray-50 border-t flex justify-end gap-2">
                <button 
                  onClick={() => setShowWeightsModal(false)} 
                  className="px-3 py-1.5 bg-white border text-gray-700 rounded-md hover:bg-gray-100 text-[11px]"
                >
                  Cancelar
                </button>
                <button 
                  onClick={handleSaveWeights} 
                  className="px-3 py-1.5 bg-blue-600 text-white rounded-md hover:bg-blue-700 text-[11px] font-semibold"
                >
                  Guardar Ponderación
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Modal: Direct Practical Exam Entry */}
        <ModalNotasExamenesPracticos
          isOpen={isPracticalModalOpen}
          onClose={() => setIsPracticalModalOpen(false)}
          initialPeriod="t1"
        />
    </div>
  );
};

export default GestionAcademicaView;
