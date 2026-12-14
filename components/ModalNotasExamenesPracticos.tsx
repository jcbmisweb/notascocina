import React, { useState, useMemo, useEffect } from 'react';
import { useAppContext } from '../context/AppContext';
import { XIcon, SaveIcon, ClipboardCheckIcon, PencilIcon } from './icons';
import { ExamPeriod, PracticalExamEvaluation, InstrumentoEvaluacion } from '../types';
import { StudentAvatar, formatStudentFullName } from './StudentAvatar';
import { hasPracticalRubricScores, isValidPracticalExamEvaluation } from '../services/gradeCalculator';
import { PRACTICAL_EXAM_RUBRIC } from '../data/constants';

interface ModalNotasExamenesPracticosProps {
    isOpen: boolean;
    onClose: () => void;
    initialPeriod?: ExamPeriod;
}

const PRACTICAL_PERIODS: { key: ExamPeriod; label: string; isFinalFormat: boolean }[] = [
    { key: 't1', label: '1º Trimestre', isFinalFormat: false },
    { key: 't2', label: '2º Trimestre (Ex. Final)', isFinalFormat: true },
    { key: 'rec', label: 'Recuperación', isFinalFormat: true },
    { key: 't3', label: '3º Trimestre (Junio)', isFinalFormat: true },
];

export { hasPracticalRubricScores };

const hasClassicT1RubricScores = (ev?: PracticalExamEvaluation | null): boolean => {
    if (!ev?.scores) return false;
    return PRACTICAL_EXAM_RUBRIC.some(ra =>
        ra.criteria.some(c => {
            const s = ev.scores?.[ra.id]?.[c.id];
            return s && typeof s.score === 'number' && !isNaN(s.score);
        })
    );
};

export const ModalNotasExamenesPracticos: React.FC<ModalNotasExamenesPracticosProps> = ({
    isOpen,
    onClose,
    initialPeriod = 't1',
}) => {
    const {
        students,
        practicalExamEvaluations,
        setPracticalExamEvaluations,
        instrumentGrades,
        setInstrumentGrades,
        pcInstrumentosEvaluacion,
        academicGrades,
        setAcademicGrades,
        addToast,
        isStudentConvalidated,
    } = useAppContext();

    const activeStudents = useMemo(() => {
        return students.filter(s => !isStudentConvalidated(s.id, 'pc'));
    }, [students, isStudentConvalidated]);

    const [selectedPeriod, setSelectedPeriod] = useState<ExamPeriod>(initialPeriod);
    const [draftByPeriod, setDraftByPeriod] = useState<Partial<Record<ExamPeriod, Record<string, number | null>>>>({});
    const [dirtyStudentsByPeriod, setDirtyStudentsByPeriod] = useState<Partial<Record<ExamPeriod, Record<string, boolean>>>>({});
    const [searchTerm, setSearchTerm] = useState('');
    const [pasteMode, setPasteMode] = useState(false);
    const [pasteText, setPasteText] = useState('');

    // Reset state cleanly when modal opens
    useEffect(() => {
        if (!isOpen) return;
        setSelectedPeriod(initialPeriod || 't1');
        setSearchTerm('');
        setPasteMode(false);
        setPasteText('');
        setDirtyStudentsByPeriod({});

        const initialDrafts: Partial<Record<ExamPeriod, Record<string, number | null>>> = {};
        PRACTICAL_PERIODS.forEach(p => {
            const periodMap: Record<string, number | null> = {};
            activeStudents.forEach(st => {
                const existing = practicalExamEvaluations.find(
                    e => e.studentId === st.id && e.examPeriod === p.key
                );
                periodMap[st.id] = isValidPracticalExamEvaluation(existing) ? (existing!.finalScore ?? null) : null;
            });
            initialDrafts[p.key] = periodMap;
        });
        setDraftByPeriod(initialDrafts);
    }, [isOpen, initialPeriod, activeStudents, practicalExamEvaluations]);

    const sortedStudents = useMemo(() => {
        return [...activeStudents].sort((a, b) => a.apellido1.localeCompare(b.apellido1));
    }, [activeStudents]);

    const filteredStudents = useMemo(() => {
        if (!searchTerm.trim()) return sortedStudents;
        const term = searchTerm.toLowerCase();
        return sortedStudents.filter(s =>
            s.nombre.toLowerCase().includes(term) ||
            s.apellido1.toLowerCase().includes(term) ||
            s.apellido2.toLowerCase().includes(term) ||
            (s.grupo && s.grupo.toLowerCase().includes(term))
        );
    }, [sortedStudents, searchTerm]);

    const currentPeriodConfig = useMemo(() => {
        return PRACTICAL_PERIODS.find(p => p.key === selectedPeriod) || PRACTICAL_PERIODS[1];
    }, [selectedPeriod]);

    const currentGrades = useMemo(() => {
        return draftByPeriod[selectedPeriod] || {};
    }, [draftByPeriod, selectedPeriod]);

    const existingEvalMap = useMemo(() => {
        const map: Record<string, PracticalExamEvaluation> = {};
        practicalExamEvaluations
            .filter(e => e.examPeriod === selectedPeriod)
            .forEach(e => {
                map[e.studentId] = e;
            });
        return map;
    }, [practicalExamEvaluations, selectedPeriod]);

    const emptyZeroGhostsCount = useMemo(() => {
        return practicalExamEvaluations.filter(e => !isValidPracticalExamEvaluation(e)).length;
    }, [practicalExamEvaluations]);

    const t2ValidCount = useMemo(() => {
        return practicalExamEvaluations.filter(
            e => e.examPeriod === 't2' && isValidPracticalExamEvaluation(e)
        ).length;
    }, [practicalExamEvaluations]);

    const handleCleanEmptyZeroDrafts = () => {
        if (emptyZeroGhostsCount === 0) return;
        setPracticalExamEvaluations(prev => prev.filter(e => isValidPracticalExamEvaluation(e)));
        addToast(`Se eliminaron ${emptyZeroGhostsCount} registros vacíos (0.00 sin evaluar).`, 'success');
    };

    const handleMoveT2ToT1 = () => {
        if (t2ValidCount === 0) return;
        if (!window.confirm(`¿Mover las ${t2ValidCount} notas válidas de "2º Trimestre (Ex. Final)" a "1º Trimestre"? También se limpiarán los borradores vacíos (0.00).`)) {
            return;
        }

        setPracticalExamEvaluations(prev => {
            const validOthers = prev.filter(e => e.examPeriod !== 't2' && isValidPracticalExamEvaluation(e));
            const t1ByStudent = new Map<string, PracticalExamEvaluation>();
            validOthers
                .filter(e => e.examPeriod === 't1')
                .forEach(e => t1ByStudent.set(e.studentId, e));

            const remainingOthers = validOthers.filter(e => e.examPeriod !== 't1');

            prev
                .filter(e => e.examPeriod === 't2' && isValidPracticalExamEvaluation(e))
                .forEach(ev => {
                    const preserveAsDirect = Boolean(ev.isDirectEntry || !hasClassicT1RubricScores(ev));
                    t1ByStudent.set(ev.studentId, {
                        ...ev,
                        id: `${ev.studentId}-t1`,
                        examPeriod: 't1',
                        isDirectEntry: preserveAsDirect,
                    });
                });

            return [...remainingOthers, ...Array.from(t1ByStudent.values())];
        });

        setSelectedPeriod('t1');
        addToast(`Se movieron ${t2ValidCount} notas de 2º Trimestre a 1º Trimestre.`, 'success');
    };

    const handleGradeInput = (studentId: string, valStr: string) => {
        const cleaned = valStr.replace(',', '.');
        const num = cleaned === '' ? null : parseFloat(cleaned);
        if (cleaned !== '' && (isNaN(num as number) || (num as number) < 0 || (num as number) > 10)) return;

        const rounded = num === null ? null : parseFloat(num.toFixed(2));
        setDraftByPeriod(prev => ({
            ...prev,
            [selectedPeriod]: {
                ...(prev[selectedPeriod] || {}),
                [studentId]: rounded,
            },
        }));
        setDirtyStudentsByPeriod(prev => ({
            ...prev,
            [selectedPeriod]: {
                ...(prev[selectedPeriod] || {}),
                [studentId]: true,
            },
        }));
    };

    const handleApplyPaste = () => {
        if (!pasteText.trim()) return;
        const lines = pasteText
            .split(/\r?\n/)
            .map(l => l.trim().replace(',', '.'))
            .filter(l => l !== '');

        let appliedCount = 0;
        const updatedGrades = { ...(draftByPeriod[selectedPeriod] || {}) };
        const updatedDirty = { ...(dirtyStudentsByPeriod[selectedPeriod] || {}) };

        filteredStudents.forEach((student, idx) => {
            if (idx < lines.length) {
                const parsed = parseFloat(lines[idx]);
                if (!isNaN(parsed) && parsed >= 0 && parsed <= 10) {
                    updatedGrades[student.id] = parseFloat(parsed.toFixed(2));
                    updatedDirty[student.id] = true;
                    appliedCount++;
                }
            }
        });

        setDraftByPeriod(prev => ({ ...prev, [selectedPeriod]: updatedGrades }));
        setDirtyStudentsByPeriod(prev => ({ ...prev, [selectedPeriod]: updatedDirty }));
        setPasteMode(false);
        setPasteText('');
        addToast(`Notas pegadas aplicadas a ${appliedCount} alumnos en ${currentPeriodConfig.label}.`, 'success');
    };

    const stats = useMemo(() => {
        const values: number[] = [];
        let aprobados = 0;
        let suspensos = 0;

        sortedStudents.forEach(st => {
            const val = currentGrades[st.id];
            if (typeof val === 'number' && !isNaN(val)) {
                values.push(val);
                if (val >= 5) aprobados++;
                else suspensos++;
            }
        });

        const avg = values.length > 0 ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(2) : '-';
        return {
            totalEvaluados: values.length,
            aprobados,
            suspensos,
            media: avg,
        };
    }, [currentGrades, sortedStudents]);

    const handleSave = () => {
        let updatedCount = 0;
        const clearedByPeriod: Partial<Record<ExamPeriod, string[]>> = {};

        setPracticalExamEvaluations(prev => {
            const next = [...prev];

            PRACTICAL_PERIODS.forEach(period => {
                const dirtyMap = dirtyStudentsByPeriod[period.key];
                const periodGrades = draftByPeriod[period.key];
                if (!dirtyMap || !periodGrades) return;

                Object.keys(dirtyMap).forEach(studentId => {
                    if (!dirtyMap[studentId]) return;

                    const newGrade = periodGrades[studentId] ?? null;
                    const evalId = `${studentId}-${period.key}`;
                    const existingIndex = next.findIndex(
                        e => (e.studentId === studentId && e.examPeriod === period.key) || e.id === evalId
                    );
                    const existingEval = existingIndex > -1 ? next[existingIndex] : undefined;

                    if (newGrade === null) {
                        if (!clearedByPeriod[period.key]) clearedByPeriod[period.key] = [];
                        clearedByPeriod[period.key]!.push(studentId);

                        if (existingIndex > -1) {
                            if (hasPracticalRubricScores(existingEval)) {
                                next[existingIndex] = {
                                    ...existingEval!,
                                    finalScore: undefined,
                                    totalPoints100: undefined,
                                    isDirectEntry: false,
                                };
                            } else {
                                next.splice(existingIndex, 1);
                            }
                            updatedCount++;
                        }
                        return;
                    }

                    const total100 = parseFloat((newGrade * 10).toFixed(1));
                    if (existingIndex > -1 && existingEval) {
                        next[existingIndex] = {
                            ...existingEval,
                            finalScore: newGrade,
                            totalPoints100: total100,
                            isDirectEntry: true,
                        };
                    } else {
                        next.push({
                            id: evalId,
                            studentId,
                            examPeriod: period.key,
                            scores: {},
                            finalScore: newGrade,
                            totalPoints100: total100,
                            isDirectEntry: true,
                        });
                    }
                    updatedCount++;
                });
            });

            return next;
        });

        // Clean any matching instrumentGrades / academicGrades manual fallbacks for cleared students
        const hasCleared = Object.keys(clearedByPeriod).length > 0;
        if (hasCleared) {
            setInstrumentGrades(prev => {
                const next = { ...prev };
                let changed = false;
                (Object.entries(clearedByPeriod) as [ExamPeriod, string[]][]).forEach(([period, ids]) => {
                    const actIds = new Set<string>(
                        period === 't1' ? ['act_ep1', 'act-7'] :
                        period === 't2' ? ['act_ep2', 'act-14'] :
                        period === 't3' ? ['act_ep3'] : []
                    );
                    (Object.values(pcInstrumentosEvaluacion) as InstrumentoEvaluacion[]).forEach(inst => {
                        const n = (inst.nombre || '').toLowerCase();
                        if (n.includes('práctico') || n.includes('practico')) {
                            (inst.activities || []).forEach(a => {
                                if (a.trimester === period) actIds.add(a.id);
                            });
                        }
                    });
                    ids.forEach(studentId => {
                        const studentInst = next[studentId];
                        if (!studentInst) return;
                        const copy = { ...studentInst };
                        let stChanged = false;
                        actIds.forEach(aid => {
                            if (copy[aid] !== undefined && copy[aid] !== null) {
                                copy[aid] = null;
                                stChanged = true;
                            }
                        });
                        if (stChanged) {
                            next[studentId] = copy;
                            changed = true;
                        }
                    });
                });
                return changed ? next : prev;
            });

            const manualKeyByPeriod: Record<ExamPeriod, string> = {
                t1: 'exPracticoT1',
                t2: 'exPracticoT2',
                t3: 'exPracticoT3',
                rec: 'exPracticoRec',
            };
            setAcademicGrades(prev => {
                let changed = false;
                const next = { ...prev };
                (Object.entries(clearedByPeriod) as [ExamPeriod, string[]][]).forEach(([period, ids]) => {
                    const mKey = manualKeyByPeriod[period];
                    ids.forEach(studentId => {
                        if (next[studentId]?.[period]?.manualGrades?.[mKey] !== undefined && next[studentId]?.[period]?.manualGrades?.[mKey] !== null) {
                            next[studentId] = {
                                ...next[studentId],
                                [period]: {
                                    ...next[studentId][period],
                                    manualGrades: {
                                        ...next[studentId][period].manualGrades,
                                        [mKey]: null,
                                    }
                                }
                            };
                            changed = true;
                        }
                    });
                });
                return changed ? next : prev;
            });
        }

        addToast(
            updatedCount > 0
                ? `Notas de Exámenes Prácticos guardadas (${updatedCount} registro${updatedCount === 1 ? '' : 's'}).`
                : 'No había cambios nuevos que guardar.',
            updatedCount > 0 ? 'success' : 'info'
        );
        onClose();
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6" onClick={onClose}>
            <div
                className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden border border-gray-100"
                onClick={e => e.stopPropagation()}
            >
                {/* Header */}
                <div className="bg-gradient-to-r from-emerald-700 via-teal-700 to-cyan-800 text-white p-5 flex items-center justify-between">
                    <div className="flex items-center space-x-3">
                        <div className="p-2.5 bg-white/10 rounded-xl backdrop-blur-md">
                            <PencilIcon className="w-6 h-6 text-white" />
                        </div>
                        <div>
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 bg-white/20 rounded-md">
                                    Entrada Directa
                                </span>
                                <span className="text-xs text-emerald-100 font-medium">
                                    Productos Culinarios &bull; Exámenes Prácticos
                                </span>
                            </div>
                            <h2 className="text-xl font-bold tracking-tight">Poner Notas Directas de Exámenes Prácticos</h2>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="p-2 rounded-xl text-white/80 hover:text-white hover:bg-white/10 transition"
                        title="Cerrar ventana"
                    >
                        <XIcon className="w-6 h-6" />
                    </button>
                </div>

                {/* Subheader / Period selector */}
                <div className="p-4 bg-gray-50 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 flex-1 min-w-[280px]">
                        <label className="text-xs font-bold text-gray-700 whitespace-nowrap">
                            Convocatoria:
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                            {PRACTICAL_PERIODS.map(p => {
                                const hasDirty = Object.values(dirtyStudentsByPeriod[p.key] || {}).some(Boolean);
                                return (
                                    <button
                                        key={p.key}
                                        type="button"
                                        onClick={() => setSelectedPeriod(p.key)}
                                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition border flex items-center gap-1.5 ${
                                            selectedPeriod === p.key
                                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                                : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                                        }`}
                                    >
                                        <span>{p.label}</span>
                                        {hasDirty && (
                                            <span className={`w-2 h-2 rounded-full ${selectedPeriod === p.key ? 'bg-amber-300' : 'bg-amber-500'}`} title="Cambios sin guardar" />
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {emptyZeroGhostsCount > 0 && (
                            <button
                                type="button"
                                onClick={handleCleanEmptyZeroDrafts}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold border bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 transition"
                                title="Elimina registros vacíos guardados con 0.00 sin criterios puntuados"
                            >
                                Limpiar ceros vacíos ({emptyZeroGhostsCount})
                            </button>
                        )}
                        {t2ValidCount > 0 && (
                            <button
                                type="button"
                                onClick={handleMoveT2ToT1}
                                className="px-3 py-1.5 rounded-lg text-xs font-semibold border bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100 transition"
                                title="Mueve las notas guardadas en 2º Trimestre (Ex. Final) hacia 1º Trimestre"
                            >
                                Mover 2º Trim. → 1º Trim. ({t2ValidCount})
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={() => setPasteMode(!pasteMode)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition flex items-center gap-1.5 ${
                                pasteMode
                                    ? 'bg-amber-100 text-amber-900 border-amber-300'
                                    : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-100'
                            }`}
                        >
                            <ClipboardCheckIcon className="w-4 h-4 text-gray-600" />
                            {pasteMode ? 'Cerrar Pegado Rápido' : 'Pegar desde Excel / Lista'}
                        </button>
                    </div>
                </div>

                {/* Quick Paste Panel (Collapsible) */}
                {pasteMode && (
                    <div className="bg-amber-50/80 border-b border-amber-200 p-4">
                        <div className="flex items-start justify-between gap-3 mb-2">
                            <div>
                                <h4 className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                                    📋 Pegar columna de notas sobre 10 (una por línea)
                                </h4>
                                <p className="text-[11px] text-amber-800 mt-0.5">
                                    Copia la columna de notas (0 a 10) desde Excel o un documento y pégalas aquí. Se asignarán por orden alfabético en <b>{currentPeriodConfig.label}</b>.
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={handleApplyPaste}
                                className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-bold shadow-xs transition"
                            >
                                Asignar Notas
                            </button>
                        </div>
                        <textarea
                            value={pasteText}
                            onChange={e => setPasteText(e.target.value)}
                            placeholder={"7.5\n8.0\n6.25\n9\n..."}
                            rows={3}
                            className="w-full p-2 text-xs font-mono bg-white border border-amber-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                    </div>
                )}

                {/* KPI Statistics Bar */}
                <div className="px-5 py-2.5 bg-slate-100 border-b border-gray-200 flex flex-wrap items-center justify-between text-xs text-gray-700 gap-4">
                    <div className="flex items-center gap-4">
                        <span className="font-semibold text-gray-900">
                            Evaluados: <span className="text-emerald-700 font-bold">{stats.totalEvaluados} / {activeStudents.length}</span>
                        </span>
                        <span className="font-semibold text-gray-900">
                            Media: <span className="text-teal-700 font-bold">{stats.media}</span>
                        </span>
                        <span className="text-green-700 font-semibold flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-green-500 inline-block"></span>
                            Aprobados: <b>{stats.aprobados}</b>
                        </span>
                        <span className="text-red-700 font-semibold flex items-center gap-1">
                            <span className="w-2 h-2 rounded-full bg-red-500 inline-block"></span>
                            Suspensos: <b>{stats.suspensos}</b>
                        </span>
                    </div>

                    <div className="w-48">
                        <input
                            type="text"
                            placeholder="Buscar alumno..."
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            className="w-full px-2.5 py-1 text-xs bg-white border border-gray-300 rounded-md focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                    </div>
                </div>

                {/* Table of Students & Grades */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5">
                    <table className="w-full text-xs text-left border-collapse border border-gray-200 rounded-lg overflow-hidden shadow-xs">
                        <thead className="bg-gray-100 text-gray-700 font-semibold sticky top-0 shadow-xs z-10">
                            <tr>
                                <th className="p-2.5 border-b border-r border-gray-200 w-10 text-center">#</th>
                                <th className="p-2.5 border-b border-r border-gray-200">Alumno</th>
                                <th className="p-2.5 border-b border-r border-gray-200 text-center w-36">Origen</th>
                                <th className="p-2.5 border-b border-r border-gray-200 text-center w-36 bg-emerald-50/80 text-emerald-950">
                                    Nota Práctico (0-10)
                                </th>
                                <th className="p-2.5 border-b border-gray-200 text-center w-28 bg-gray-200 font-bold">
                                    Nota Final
                                </th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200">
                            {filteredStudents.map((st, idx) => {
                                const gradeVal = currentGrades[st.id] ?? null;
                                const existing = existingEvalMap[st.id];
                                const isRubricExisting = Boolean(existing && !existing.isDirectEntry && hasPracticalRubricScores(existing));
                                const isDirty = Boolean(dirtyStudentsByPeriod[selectedPeriod]?.[st.id]);

                                let originBadge = (
                                    <span className="text-[11px] text-gray-400">Sin evaluar</span>
                                );
                                if (isRubricExisting && !isDirty) {
                                    originBadge = (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-800 border border-purple-200">
                                            Rúbrica
                                        </span>
                                    );
                                } else if (isRubricExisting && isDirty) {
                                    originBadge = (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300" title="Se guardará la nota directa sobre la rúbrica">
                                            Directa (sust. rúbrica)
                                        </span>
                                    );
                                } else if (gradeVal !== null) {
                                    originBadge = (
                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                                            Directa
                                        </span>
                                    );
                                }

                                return (
                                    <tr key={st.id} className={`hover:bg-emerald-50/40 transition ${idx % 2 !== 0 ? 'bg-gray-50/60' : 'bg-white'}`}>
                                        <td className="p-2 text-gray-400 font-mono text-[11px] border-r border-gray-200 text-center">
                                            {idx + 1}
                                        </td>
                                        <td className="p-2 border-r border-gray-200">
                                            <div className="flex items-center gap-2.5">
                                                <StudentAvatar student={st} size="sm" />
                                                <div>
                                                    <span className="font-semibold text-gray-900 block">
                                                        {formatStudentFullName(st)}
                                                    </span>
                                                    {st.grupo && (
                                                        <span className="text-[10px] text-gray-500 font-normal">
                                                            {st.grupo}
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </td>
                                        <td className="p-2 text-center border-r border-gray-200">
                                            {originBadge}
                                        </td>
                                        <td className="p-1.5 text-center border-r border-gray-200 bg-emerald-50/30">
                                            <div className="flex flex-col items-center">
                                                <input
                                                    type="number"
                                                    step="0.1"
                                                    min="0"
                                                    max="10"
                                                    placeholder="-"
                                                    value={gradeVal ?? ''}
                                                    onChange={e => handleGradeInput(st.id, e.target.value)}
                                                    className="w-20 p-1.5 text-center font-bold text-sm bg-white border border-emerald-300 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-200 rounded-md outline-none shadow-xs"
                                                />
                                                {currentPeriodConfig.isFinalFormat && gradeVal !== null && (
                                                    <span className="text-[10px] text-gray-500 mt-0.5">
                                                        {(gradeVal * 10).toFixed(0)} / 100 pts
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-2 text-center font-bold">
                                            {gradeVal !== null ? (
                                                <span className={`px-2.5 py-0.5 rounded text-xs ${gradeVal >= 5 ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'}`}>
                                                    {gradeVal.toFixed(2)}
                                                </span>
                                            ) : (
                                                <span className="text-gray-400 font-normal">-</span>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>

                {/* Footer Actions */}
                <div className="p-4 bg-gray-50 border-t border-gray-200 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-gray-500">
                        💡 Las notas guardadas se sincronizan automáticamente con Gestión Académica y los RA / Criterios. Las evaluaciones previas por rúbrica que no modifiques se conservan intactas.
                    </p>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-xl hover:bg-gray-100 transition shadow-xs"
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            onClick={handleSave}
                            className="px-5 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition shadow-md flex items-center gap-2"
                        >
                            <SaveIcon className="w-4 h-4" />
                            Guardar Calificaciones
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};
