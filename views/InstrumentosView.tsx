import React, { useState, useMemo, useEffect } from 'react';
import { PencilIcon, SaveIcon, PlusIcon, TrashIcon, ChevronDownIcon, ChevronRightIcon, XIcon, LockClosedIcon, LockOpenIcon, ExportIcon, LightbulbIcon, SettingsIcon, AlertTriangleIcon } from '../components/icons';
import { downloadPdfWithTables, downloadExcel } from '../components/printUtils';
import { ExportButtons } from '../components/ExportButtons';
import { useAppContext } from '../context/AppContext';
import { InstrumentoEvaluacion, EvaluationActivity, Student, AcademicGrades, StudentCalculatedGrades, ActivityGrade, ModuleGradingRule, RoundingMode } from '../types';
import { StudentAvatar, formatStudentFullName } from '../components/StudentAvatar';
import { DEFAULT_MODULE_GRADING_RULE, applyGradeRounding, formatRuleGrade } from '../services/gradeCalculator';


interface InstrumentoFormModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: (data: InstrumentoEvaluacion) => void;
    initialData: InstrumentoEvaluacion | null;
}

const InstrumentoFormModal: React.FC<InstrumentoFormModalProps> = ({ isOpen, onClose, onSave, initialData }) => {
    const [formData, setFormData] = useState(initialData);

    React.useEffect(() => {
        if (initialData) {
            setFormData(JSON.parse(JSON.stringify(initialData)));
        }
    }, [initialData]);

    if (!isOpen || !formData) return null;

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const { name, value } = e.target;
        setFormData(p => ({ ...p!, [name]: name === 'pesoTotal' ? parseInt(value) || 0 : value }));
    };

    const handleActivityChange = (activityId: string, field: keyof EvaluationActivity, value: string) => {
        const updatedActivities = formData.activities.map(act =>
            act.id === activityId ? { ...act, [field]: value } : act
        );
        setFormData({ ...formData, activities: updatedActivities });
    };

    const handleAddActivity = () => {
        const newActivity: EvaluationActivity = {
            id: `act_${Date.now()}`,
            name: 'Nueva Actividad',
            trimester: 't1'
        };
        setFormData({ ...formData, activities: [...formData.activities, newActivity] });
    };

    const handleDeleteActivity = (activityId: string) => {
        setFormData({ ...formData, activities: formData.activities.filter(act => act.id !== activityId) });
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        onSave(formData);
    };

    const title = initialData?.id.startsWith('inst_') ? 'Nuevo Instrumento' : 'Editar Instrumento';

    return (
        <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50 p-4" onClick={onClose}>
            <div className="bg-white rounded-lg shadow-xl p-6 w-full max-w-2xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
                <div className="flex justify-between items-center mb-4 pb-4 border-b">
                    <h3 className="text-xl font-bold text-gray-800">{title}</h3>
                    <button onClick={onClose} className="p-1 rounded-full hover:bg-gray-200"><XIcon className="w-6 h-6 text-gray-600" /></button>
                </div>
                <form onSubmit={handleSubmit} className="space-y-4 flex-1 overflow-y-auto pr-2">
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Nombre</label>
                        <input type="text" name="nombre" value={formData.nombre} onChange={handleChange} required className="mt-1 w-full p-2 border rounded-md" />
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Descripción</label>
                        <textarea name="descripcion" value={formData.descripcion} onChange={handleChange} rows={2} className="mt-1 w-full p-2 border rounded-md"></textarea>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Peso Total (%)</label>
                        <input type="number" name="pesoTotal" value={formData.pesoTotal || ''} onChange={handleChange} min="0" max="100" className="mt-1 w-full p-2 border rounded-md" />
                    </div>
                    <div className="p-3 bg-gray-50 border rounded-md">
                        <label className="flex items-center gap-2 text-sm font-medium text-gray-700 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={formData.requiereMinimo !== false}
                                onChange={e => setFormData({ ...formData, requiereMinimo: e.target.checked })}
                                className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4"
                            />
                            <span>Exigir nota mínima para aprobar el trimestre / módulo</span>
                        </label>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700 mb-1">Actividades de Evaluación</label>
                        <div className="space-y-2 border p-3 rounded-md bg-gray-50 max-h-60 overflow-y-auto">
                            {formData.activities.map(act => (
                                <div key={act.id} className="flex items-center gap-2">
                                    <input type="text" value={act.name} onChange={e => handleActivityChange(act.id, 'name', e.target.value)} className="flex-grow p-1.5 border rounded-md text-sm" placeholder="Nombre de actividad"/>
                                    <select value={act.trimester} onChange={e => handleActivityChange(act.id, 'trimester', e.target.value)} className="p-1.5 border rounded-md text-sm bg-white">
                                        <option value="t1">1º Trim</option>
                                        <option value="t2">2º Trim</option>
                                    </select>
                                    <button type="button" onClick={() => handleDeleteActivity(act.id)} className="p-1.5 text-red-500 hover:text-red-700"><TrashIcon className="w-4 h-4" /></button>
                                </div>
                            ))}
                             <button type="button" onClick={handleAddActivity} className="mt-2 text-sm text-blue-600 flex items-center font-semibold"><PlusIcon className="w-4 h-4 mr-1" />Añadir Actividad</button>
                        </div>
                    </div>
                    <div className="flex justify-end space-x-2 pt-4 border-t mt-4">
                        <button type="button" onClick={onClose} className="px-4 py-2 bg-gray-200 text-gray-800 rounded-md hover:bg-gray-300 font-semibold">Cancelar</button>
                        <button type="submit" className="px-4 py-2 bg-green-500 text-white rounded-md hover:bg-green-600 font-semibold flex items-center"><SaveIcon className="w-5 h-5 mr-2" />Guardar</button>
                    </div>
                </form>
            </div>
        </div>
    );
};

const getGradeForActivity = (
    studentId: string,
    activity: EvaluationActivity,
    academicGrades: AcademicGrades,
    calculatedGrades: Record<string, StudentCalculatedGrades>
): number | null => {
    // This function needs to be adapted if Optativa/Proyecto modules have different grading logic.
    // For now, it assumes the same structure as PC.
    const studentAcademic = academicGrades[studentId];
    const studentCalculated = calculatedGrades[studentId];
    // Placeholder logic - needs to be expanded based on how grades for new modules are stored
    return null;
};

const GradesMatrix: React.FC<{
    instrument: InstrumentoEvaluacion;
    module: 'pc' | 'optativa' | 'proyecto';
}> = ({ instrument, module }) => {
    const { students, instrumentGrades, setInstrumentGrades, calculatedStudentGrades, addToast, teacherData, instituteData, isStudentConvalidated, gradingRules } = useAppContext();
    const moduleRule = gradingRules?.[module] || DEFAULT_MODULE_GRADING_RULE;
    const sortedStudents = useMemo(
        () => [...students].filter(s => !isStudentConvalidated(s.id, module)).sort((a,b) => a.apellido1.localeCompare(b.apellido1)),
        [students, module, isStudentConvalidated]
    );
    
    const isCalculatedInstrument = useMemo(() => {
        const name = instrument.nombre.toLowerCase();
        return name.includes('servicio') || name.includes('práctico') || name.includes('practico');
    }, [instrument.nombre]);

    const [selectedStudentId, setSelectedStudentId] = useState<string | null>(null);

    const handleGradeChange = (studentId: string, activityId: string, field: keyof ActivityGrade, value: string) => {
        const numericValue = value === '' ? null : parseFloat(value);
        setInstrumentGrades(prev => {
            const studentGrades = prev[studentId] || {};
            const activityGrade = studentGrades[activityId];
            
            let newActivityGrade: ActivityGrade;
            // Helper to determine if isLocked field is being toggled
            const isLockedField = field.startsWith('isLocked');
            
            if (typeof activityGrade === 'object' && activityGrade !== null && 'normal' in activityGrade) {
                newActivityGrade = { ...activityGrade, [field]: isLockedField ? (value === 'true') : numericValue };
            } else {
                newActivityGrade = { 
                    normal: field === 'normal' ? numericValue : (typeof activityGrade === 'number' ? activityGrade : null), 
                    rec1: field === 'rec1' ? numericValue : null, 
                    rec2: field === 'rec2' ? numericValue : null, 
                    isLockedNormal: field === 'isLockedNormal' ? (value === 'true') : false,
                    isLockedRec1: field === 'isLockedRec1' ? (value === 'true') : false,
                    isLockedRec2: field === 'isLockedRec2' ? (value === 'true') : false
                };
            }

            return {
                ...prev,
                [studentId]: {
                    ...studentGrades,
                    [activityId]: newActivityGrade
                }
            };
        });
    };

    const toggleColumnLock = (activityId: string, field: 'isLockedNormal' | 'isLockedRec1' | 'isLockedRec2') => {
        setInstrumentGrades(prev => {
            const newGrades = { ...prev };
            // Find current lock state of first student
            const firstStudentId = sortedStudents[0]?.id;
            if (!firstStudentId) return prev;
            
            const isCurrentlyLocked = (newGrades[firstStudentId]?.[activityId] as ActivityGrade)?.[field] ?? false;
            
            sortedStudents.forEach(student => {
                const studentGrades = newGrades[student.id] || {};
                const currentGrade = studentGrades[activityId];
                
                let activityGrade: ActivityGrade;
                if (typeof currentGrade === 'object' && currentGrade !== null && 'normal' in currentGrade) {
                    activityGrade = { ...currentGrade, [field]: !isCurrentlyLocked };
                } else {
                    activityGrade = { 
                        normal: (typeof currentGrade === 'number' || (typeof currentGrade === 'object' && currentGrade !== null && 'normal' in currentGrade)) ? (typeof currentGrade === 'number' ? currentGrade : (currentGrade as ActivityGrade).normal) : null, 
                        rec1: (typeof currentGrade === 'object' && currentGrade !== null && 'rec1' in currentGrade) ? (currentGrade as ActivityGrade).rec1 : null, 
                        rec2: (typeof currentGrade === 'object' && currentGrade !== null && 'rec2' in currentGrade) ? (currentGrade as ActivityGrade).rec2 : null, 
                        isLockedNormal: field === 'isLockedNormal' ? !isCurrentlyLocked : (typeof currentGrade === 'object' && currentGrade !== null && 'isLockedNormal' in currentGrade ? (currentGrade as ActivityGrade).isLockedNormal : false),
                        isLockedRec1: field === 'isLockedRec1' ? !isCurrentlyLocked : (typeof currentGrade === 'object' && currentGrade !== null && 'isLockedRec1' in currentGrade ? (currentGrade as ActivityGrade).isLockedRec1 : false),
                        isLockedRec2: field === 'isLockedRec2' ? !isCurrentlyLocked : (typeof currentGrade === 'object' && currentGrade !== null && 'isLockedRec2' in currentGrade ? (currentGrade as ActivityGrade).isLockedRec2 : false)
                    };
                }
                newGrades[student.id] = { ...studentGrades, [activityId]: activityGrade };
            });
            
            return newGrades;
        });
    };

    const handlePasteColumn = (e: React.ClipboardEvent, startIndex: number, activityId: string, field: 'normal' | 'rec1' | 'rec2') => {
        e.preventDefault();
        const text = e.clipboardData.getData('text');
        const rows = text.split(/\r?\n/).filter(r => r.trim() !== '');
        
        setInstrumentGrades(prev => {
            const newGrades = JSON.parse(JSON.stringify(prev));
            rows.forEach((rowValue, i) => {
                const studentIndex = startIndex + i;
                if (studentIndex < sortedStudents.length) {
                    const student = sortedStudents[studentIndex];
                    const numericValue = parseFloat(rowValue.trim().replace(',', '.'));
                    if (!isNaN(numericValue) && numericValue >= 0 && numericValue <= 10) {
                        const studentGrades = newGrades[student.id] || {};
                        const currentGrade = studentGrades[activityId];
                        
                        let activityGrade: ActivityGrade;
                        if (typeof currentGrade === 'object' && currentGrade !== null && 'normal' in currentGrade) {
                            activityGrade = { ...currentGrade, [field]: numericValue };
                        } else {
                            activityGrade = { 
                                normal: field === 'normal' ? numericValue : (typeof currentGrade === 'number' ? currentGrade : null), 
                                rec1: field === 'rec1' ? numericValue : null, 
                                rec2: field === 'rec2' ? numericValue : null, 
                                isLockedNormal: false,
                                isLockedRec1: false,
                                isLockedRec2: false
                            };
                        }
                        newGrades[student.id] = { ...studentGrades, [activityId]: activityGrade };
                    }
                }
            });
            return newGrades;
        });
    };

    const unlockAllColumns = () => {
        setInstrumentGrades(prev => {
            const newGrades = { ...prev };
            sortedStudents.forEach(student => {
                const studentGrades = newGrades[student.id] || {};
                instrument.activities.forEach(act => {
                    const currentGrade = studentGrades[act.id];
                    if (typeof currentGrade === 'object' && currentGrade !== null && 'normal' in currentGrade) {
                        studentGrades[act.id] = {
                            ...currentGrade,
                            isLockedNormal: false,
                            isLockedRec1: false,
                            isLockedRec2: false
                        };
                    }
                });
                newGrades[student.id] = studentGrades;
            });
            return newGrades;
        });
        addToast('Todos los candados se han abierto. Ya puedes editar todas las notas.', 'info');
    };

    const handleExport = (format: 'pdf' | 'excel') => {
        const headers = [['Alumno', ...instrument.activities.map(a => `${a.name} (T${a.trimester.toUpperCase()})`)]];
        const bodies = [sortedStudents.map(student => [
            `${student.apellido1} ${student.apellido2}, ${student.nombre}`,
            ...instrument.activities.map(act => {
                 const g = instrumentGrades[student.id]?.[act.id];
                 const grade = typeof g === 'object' && g !== null && 'normal' in g ? g.normal : (typeof g === 'number' ? g : null);
                 return grade?.toFixed(2) ?? '-';
            })
        ])];

        if (format === 'pdf') downloadPdfWithTables(`Instrumento: ${instrument.nombre}`, headers, bodies, teacherData, instituteData, module);
        else downloadExcel(`Instrumento: ${instrument.nombre}`, headers, bodies);
    };

    if(instrument.activities.length === 0) {
        return <div className="text-center text-sm text-gray-500 py-4">Este instrumento no tiene actividades de evaluación definidas.</div>
    }

    return (
        <div className="overflow-x-auto">
            <div className="flex flex-wrap justify-between items-center gap-2 mb-2">
                <div className="flex items-center gap-3">
                    <span className="text-gray-700 font-bold text-xs uppercase tracking-wider">Desglose de Notas</span>
                    {!isCalculatedInstrument && (
                        <button 
                            type="button"
                            onClick={unlockAllColumns}
                            className="flex items-center gap-1.5 px-2.5 py-1 text-xs bg-emerald-50 text-emerald-700 border border-emerald-300 rounded-md hover:bg-emerald-100 font-semibold transition shadow-xs"
                            title="Abre todos los candados de este instrumento para que puedas escribir en cualquier casilla"
                        >
                            <LockOpenIcon className="w-4 h-4 text-emerald-600" />
                            <span>Abrir todos los candados</span>
                        </button>
                    )}
                </div>
                <div className="flex items-center gap-2">
                    <ExportButtons onExportPdf={() => handleExport('pdf')} onExportExcel={() => handleExport('excel')} />
                </div>
            </div>
            <table className="min-w-full text-xs">
                <thead className="bg-gray-200">
                    <tr>
                        <th className="p-2 border font-semibold text-gray-600 min-w-[220px] text-left sticky left-0 bg-gray-200 z-10">Alumno</th>
                        {instrument.activities.map(act => (
                            <th key={act.id} className="p-2 border font-semibold text-gray-600 text-center" colSpan={4}>{act.name} ({act.trimester.toUpperCase()})</th>
                        ))}
                    </tr>
                    <tr>
                        <th className="p-2 border font-semibold text-gray-600 min-w-[220px] text-left sticky left-0 bg-gray-200 z-10"></th>
                        {instrument.activities.map(act => {
                            const isLockedNorm = sortedStudents.length > 0 && !!(instrumentGrades[sortedStudents[0].id]?.[act.id] as ActivityGrade)?.isLockedNormal;
                            const isLockedR1 = sortedStudents.length > 0 && !!(instrumentGrades[sortedStudents[0].id]?.[act.id] as ActivityGrade)?.isLockedRec1;
                            const isLockedR2 = sortedStudents.length > 0 && !!(instrumentGrades[sortedStudents[0].id]?.[act.id] as ActivityGrade)?.isLockedRec2;

                            return (
                            <React.Fragment key={act.id}>
                                <th className="p-1 border text-center">
                                     <button 
                                        type="button"
                                        onClick={() => toggleColumnLock(act.id, 'isLockedNormal')} 
                                        className="focus:outline-none p-1 rounded hover:bg-black/5 transition"
                                        title={isLockedNorm ? "Candado CERRADO (Rojo): Haz clic para ABRIR y poder escribir notas" : "Candado ABIERTO (Verde): Puedes escribir notas. Haz clic para bloquear"}
                                     >
                                        {isLockedNorm ? 
                                            <LockClosedIcon className="w-5 h-5 text-red-600 hover:text-red-800 mx-auto" /> : 
                                            <LockOpenIcon className="w-5 h-5 text-green-600 hover:text-green-800 mx-auto" />
                                        }
                                     </button>
                                     <span className="block text-[11px] font-semibold text-gray-700">Nota</span>
                                </th>
                                <th className="p-1 border text-center">
                                     <button 
                                        type="button"
                                        onClick={() => toggleColumnLock(act.id, 'isLockedRec1')} 
                                        className="focus:outline-none p-1 rounded hover:bg-black/5 transition"
                                        title={isLockedR1 ? "Candado CERRADO (Rojo): Haz clic para ABRIR y escribir recuperación" : "Candado ABIERTO (Verde): Puedes escribir recuperación"}
                                     >
                                        {isLockedR1 ? 
                                            <LockClosedIcon className="w-5 h-5 text-red-600 hover:text-red-800 mx-auto" /> : 
                                            <LockOpenIcon className="w-5 h-5 text-green-600 hover:text-green-800 mx-auto" />
                                        }
                                     </button>
                                     <span className="block text-[11px] font-semibold text-gray-700">Rec 1</span>
                                </th>
                                <th className="p-1 border text-center">
                                     <button 
                                        type="button"
                                        onClick={() => toggleColumnLock(act.id, 'isLockedRec2')} 
                                        className="focus:outline-none p-1 rounded hover:bg-black/5 transition"
                                        title={isLockedR2 ? "Candado CERRADO (Rojo): Haz clic para ABRIR y escribir recuperación" : "Candado ABIERTO (Verde): Puedes escribir recuperación"}
                                     >
                                        {isLockedR2 ? 
                                            <LockClosedIcon className="w-5 h-5 text-red-600 hover:text-red-800 mx-auto" /> : 
                                            <LockOpenIcon className="w-5 h-5 text-green-600 hover:text-green-800 mx-auto" />
                                        }
                                     </button>
                                     <span className="block text-[11px] font-semibold text-gray-700">Rec 2</span>
                                </th>
                                <th className="p-1 border text-center font-bold text-gray-700">Final</th>
                            </React.Fragment>
                            );
                        })}
                    </tr>
                </thead>
                <tbody>
                    {sortedStudents.map((student, index) => (
                        <tr 
                            key={student.id}
                            onClick={() => setSelectedStudentId(student.id)}
                            className={`group cursor-pointer ${index % 2 !== 0 ? 'bg-blue-50' : 'bg-green-50'} hover:bg-orange-100 ${selectedStudentId === student.id ? 'bg-orange-200' : ''}`}
                        >
                            <td className={`p-2 border text-left font-medium text-gray-800 min-w-[220px] sticky left-0 z-10 group-hover:bg-orange-100 ${index % 2 !== 0 ? 'bg-blue-50' : 'bg-green-50'} ${selectedStudentId === student.id ? 'bg-orange-200' : ''}`}>
                                <div className="flex items-center gap-2">
                                    <StudentAvatar student={student} size="xs" />
                                    <span className="truncate">{formatStudentFullName(student)}</span>
                                </div>
                            </td>
                            {instrument.activities.map(act => {
                                const grades = instrumentGrades[student.id]?.[act.id];
                                const activityGrade: ActivityGrade = typeof grades === 'object' && grades !== null && 'normal' in grades ? grades : { normal: typeof grades === 'number' ? grades : null, rec1: null, rec2: null, isLockedNormal: false, isLockedRec1: false, isLockedRec2: false };
                                
                                let calculatedGrade: number | null = null;
                                if (isCalculatedInstrument) {
                                    const period = act.trimester as 't1' | 't2' | 't3' | 'rec';
                                    const calc = calculatedStudentGrades[student.id];
                                    if (calc) {
                                        if (instrument.nombre.toLowerCase().includes('servicio')) {
                                            calculatedGrade = calc.serviceAverages[period as 't1' | 't2' | 't3'] ?? null;
                                        } else if (instrument.nombre.toLowerCase().includes('práctico') || instrument.nombre.toLowerCase().includes('practico')) {
                                            calculatedGrade = calc.practicalExams[period] ?? null;
                                        }
                                    }
                                }

                                const rawFinalGrade = isCalculatedInstrument ? (calculatedGrade ?? 0) : Math.max(activityGrade.normal ?? 0, activityGrade.rec1 ?? 0, activityGrade.rec2 ?? 0);
                                const hasFinalValue = isCalculatedInstrument ? (calculatedGrade !== null) : (activityGrade.normal !== null || activityGrade.rec1 !== null || activityGrade.rec2 !== null);
                                const displayFinal = hasFinalValue
                                    ? (moduleRule.roundInstruments ? applyGradeRounding(rawFinalGrade, moduleRule.roundingMode)! : rawFinalGrade)
                                    : null;
                                const isBelowMin = displayFinal !== null && moduleRule.requireMinGradeToPass && instrument.requiereMinimo !== false && displayFinal < moduleRule.minGradeToPass;

                                return (
                                    <React.Fragment key={act.id}>
                                        <td className="p-1 border text-center">
                                            {isCalculatedInstrument ? (
                                                <span className="font-semibold text-blue-700">{calculatedGrade !== null ? calculatedGrade.toFixed(2) : '-'}</span>
                                            ) : (
                                                <div 
                                                    onClick={() => {
                                                        if (activityGrade.isLockedNormal) {
                                                            toggleColumnLock(act.id, 'isLockedNormal');
                                                            addToast(`Candado abierto para ${act.name}. ¡Ya puedes escribir!`, 'success');
                                                        }
                                                    }}
                                                    title={activityGrade.isLockedNormal ? "Columna bloqueada. Haz clic para desbloquear y poder escribir" : ""}
                                                    className="inline-block"
                                                >
                                                    <input type="number" 
                                                           step="0.1"
                                                           min="0"
                                                           max="10"
                                                           value={activityGrade.normal ?? ''} 
                                                           onChange={e => handleGradeChange(student.id, act.id, 'normal', e.target.value)} 
                                                           onPaste={e => handlePasteColumn(e, index, act.id, 'normal')}
                                                           onFocus={() => {
                                                               if (activityGrade.isLockedNormal) {
                                                                   toggleColumnLock(act.id, 'isLockedNormal');
                                                                   addToast(`Candado abierto para ${act.name}. ¡Ya puedes escribir!`, 'success');
                                                               }
                                                           }}
                                                           className={`w-12 p-1 border rounded text-center transition ${activityGrade.isLockedNormal ? 'bg-red-50/70 border-red-300 text-gray-500 cursor-pointer' : 'bg-white border-gray-300'}`}
                                                           readOnly={activityGrade.isLockedNormal}
                                                    />
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-1 border text-center">
                                            {!isCalculatedInstrument && (
                                                <div 
                                                    onClick={() => {
                                                        if (activityGrade.isLockedRec1) {
                                                            toggleColumnLock(act.id, 'isLockedRec1');
                                                            addToast(`Candado abierto para Rec 1. ¡Ya puedes escribir!`, 'success');
                                                        }
                                                    }}
                                                    title={activityGrade.isLockedRec1 ? "Columna bloqueada. Haz clic para desbloquear" : ""}
                                                    className="inline-block"
                                                >
                                                    <input type="number" 
                                                           step="0.1"
                                                           min="0"
                                                           max="10"
                                                           value={activityGrade.rec1 ?? ''} 
                                                           onChange={e => handleGradeChange(student.id, act.id, 'rec1', e.target.value)} 
                                                           onPaste={e => handlePasteColumn(e, index, act.id, 'rec1')}
                                                           onFocus={() => {
                                                               if (activityGrade.isLockedRec1) {
                                                                   toggleColumnLock(act.id, 'isLockedRec1');
                                                                   addToast(`Candado abierto para Rec 1. ¡Ya puedes escribir!`, 'success');
                                                               }
                                                           }}
                                                           className={`w-12 p-1 border rounded text-center transition ${activityGrade.isLockedRec1 ? 'bg-red-50/70 border-red-300 text-gray-500 cursor-pointer' : 'bg-white border-gray-300'}`} 
                                                           readOnly={activityGrade.isLockedRec1}
                                                    />
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-1 border text-center">
                                            {!isCalculatedInstrument && (
                                                <div 
                                                    onClick={() => {
                                                        if (activityGrade.isLockedRec2) {
                                                            toggleColumnLock(act.id, 'isLockedRec2');
                                                            addToast(`Candado abierto para Rec 2. ¡Ya puedes escribir!`, 'success');
                                                        }
                                                    }}
                                                    title={activityGrade.isLockedRec2 ? "Columna bloqueada. Haz clic para desbloquear" : ""}
                                                    className="inline-block"
                                                >
                                                    <input type="number" 
                                                           step="0.1"
                                                           min="0"
                                                           max="10"
                                                           value={activityGrade.rec2 ?? ''} 
                                                           onChange={e => handleGradeChange(student.id, act.id, 'rec2', e.target.value)} 
                                                           onPaste={e => handlePasteColumn(e, index, act.id, 'rec2')}
                                                           onFocus={() => {
                                                               if (activityGrade.isLockedRec2) {
                                                                   toggleColumnLock(act.id, 'isLockedRec2');
                                                                   addToast(`Candado abierto para Rec 2. ¡Ya puedes escribir!`, 'success');
                                                               }
                                                           }}
                                                           className={`w-12 p-1 border rounded text-center transition ${activityGrade.isLockedRec2 ? 'bg-red-50/70 border-red-300 text-gray-500 cursor-pointer' : 'bg-white border-gray-300'}`} 
                                                           readOnly={activityGrade.isLockedRec2}
                                                    />
                                                </div>
                                            )}
                                        </td>
                                        <td
                                            className={`p-2 border text-center font-bold ${isBelowMin ? 'bg-red-50 text-red-700' : ''}`}
                                            title={isBelowMin ? `Por debajo del mínimo exigido (${moduleRule.minGradeToPass.toFixed(2)})` : undefined}
                                        >
                                            {displayFinal !== null ? displayFinal.toFixed(2) : '-'}
                                        </td>
                                    </React.Fragment>
                                );
                            })}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
};

interface InstrumentosViewProps {
    module: 'pc' | 'optativa' | 'proyecto';
}

const InstrumentosView: React.FC<InstrumentosViewProps> = ({ module }) => {
    const context = useAppContext();
    const { addToast, gradingRules, updateModuleGradingRule } = context;

    const moduleRule: ModuleGradingRule = gradingRules?.[module] || DEFAULT_MODULE_GRADING_RULE;
    const moduleLabel = module === 'pc' ? 'Productos Culinarios' : module === 'optativa' ? 'Optativa' : 'Proyecto';
    
    const [
        instrumentosEvaluacion, 
        setInstrumentosEvaluacion,
        handleDeleteInstrumento
    ] = useMemo(() => {
        if (module === 'optativa') return [
            context.optativaInstrumentosEvaluacion, context.setOptativaInstrumentosEvaluacion, context.handleDeleteOptativaInstrumento
        ];
        if (module === 'proyecto') return [
            context.proyectoInstrumentosEvaluacion, context.setProyectoInstrumentosEvaluacion, context.handleDeleteProyectoInstrumento
        ];
        return [ // default PC
            context.pcInstrumentosEvaluacion, context.setPcInstrumentosEvaluacion, context.handleDeletePCInstrumento
        ];
    }, [module, context]);
    
    const [localInstrumentos, setLocalInstrumentos] = useState(instrumentosEvaluacion);
    const [expandedInstrument, setExpandedInstrument] = useState<string | null>(module === 'pc' ? 'examen' : null);
    const [modalState, setModalState] = useState<{ isOpen: boolean; data: InstrumentoEvaluacion | null }>({ isOpen: false, data: null });

    useEffect(() => {
        setLocalInstrumentos(instrumentosEvaluacion);
    }, [instrumentosEvaluacion]);

    const handleOpenModal = (data: InstrumentoEvaluacion | null) => {
        setModalState({ isOpen: true, data: data || { id: `inst_${Date.now()}`, nombre: '', descripcion: '', pesoTotal: 0, requiereMinimo: true, activities: [] } });
    };

    const handleCloseModal = () => setModalState({ isOpen: false, data: null });

    const handleSaveInstrument = (data: InstrumentoEvaluacion) => {
        setInstrumentosEvaluacion(prev => ({ ...prev, [data.id]: data }));
        addToast(`Instrumento '${data.nombre}' guardado.`, 'success');
        handleCloseModal();
    };
    
    const handleUpdateInstrumentLocally = (updatedInstrument: InstrumentoEvaluacion) => {
        setLocalInstrumentos(prev => ({
            ...prev,
            [updatedInstrument.id]: updatedInstrument,
        }));
    };

    const handleToggleInstrumentMin = (inst: InstrumentoEvaluacion, checked: boolean) => {
        const updated = { ...inst, requiereMinimo: checked };
        setLocalInstrumentos(prev => ({ ...prev, [inst.id]: updated }));
        setInstrumentosEvaluacion(prev => ({ ...prev, [inst.id]: updated }));
        addToast(
            checked
                ? `'${inst.nombre}' ahora exige nota mínima (${moduleRule.minGradeToPass.toFixed(1)}).`
                : `'${inst.nombre}' ya no exige nota mínima obligatoria.`,
            'info'
        );
    };

    const handleRuleChange = (patch: Partial<ModuleGradingRule>) => {
        const nextRule: ModuleGradingRule = {
            ...moduleRule,
            ...patch,
        };
        updateModuleGradingRule(module, nextRule);
    };
    
    const handleSaveAllPonderaciones = () => {
        const totalPeso = (Object.values(localInstrumentos) as InstrumentoEvaluacion[]).reduce((sum, inst) => sum + (inst.pesoTotal || 0), 0);
        if (totalPeso > 100) {
            addToast(`El peso total no puede superar el 100% (actual: ${totalPeso}%)`, 'error');
            return;
        }
        setInstrumentosEvaluacion(localInstrumentos);
        addToast('Ponderaciones y reglas guardadas con éxito.', 'success');
    };

    const totalPeso = useMemo(() => (Object.values(localInstrumentos) as InstrumentoEvaluacion[]).reduce((sum, inst) => sum + (inst.pesoTotal || 0), 0), [localInstrumentos]);

    const exampleSamples = [4.98, 5.25, 5.5];

    return (
        <div>
            <header className="flex flex-wrap justify-between items-center gap-4 mb-6">
                <div>
                    <h1 className="text-3xl font-bold text-gray-800 flex items-center"><PencilIcon className="w-8 h-8 mr-3 text-purple-500"/>Planificación y Ponderación</h1>
                    <p className="text-gray-500 mt-1">Define el peso, redondeo y nota mínima de cada instrumento en {moduleLabel}.</p>
                </div>
                <div className="flex items-center space-x-2">
                    <button onClick={() => handleOpenModal(null)} className="flex items-center bg-blue-500 text-white px-4 py-2 rounded-lg font-semibold hover:bg-blue-600 transition">
                        <PlusIcon className="w-5 h-5 mr-1" /> Nuevo Instrumento
                    </button>
                    <button onClick={handleSaveAllPonderaciones} className="flex items-center bg-green-500 text-white px-4 py-2 rounded-lg font-semibold hover:bg-green-600 transition">
                        <SaveIcon className="w-5 h-5 mr-1" /> Guardar Ponderaciones
                    </button>
                </div>
            </header>

            {/* Info Banner for Exams & Locks */}
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 mb-5 text-xs text-amber-950 flex items-start gap-3 shadow-xs">
                <div className="p-2 bg-amber-200/90 rounded-lg text-amber-900 flex-shrink-0 mt-0.5">
                    <LightbulbIcon className="w-5 h-5 text-amber-900" />
                </div>
                <div className="space-y-1">
                    <span className="font-bold text-sm text-amber-950 block">¿Dónde poner las notas de exámenes teóricos y cómo funcionan los candados?</span>
                    <p className="text-amber-900 leading-relaxed">
                        Haz clic sobre el instrumento <b>"Examen"</b> en la lista inferior para desplegar la tabla de notas.
                        Por defecto, los <b>candados están abiertos</b> para que puedas escribir sin obstáculos. Si alguna columna estuviese bloqueada, haz clic sobre el candado en la cabecera o directamente sobre la casilla para abrirlo al instante.
                    </p>
                </div>
            </div>

            {/* Grading Rules Panel: Rounding & Minimum Grade Required per Apartado */}
            <section className="bg-white border border-purple-200 rounded-xl p-5 mb-6 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-gray-100">
                    <div className="flex items-center gap-2.5">
                        <div className="p-2 bg-purple-100 text-purple-700 rounded-lg">
                            <SettingsIcon className="w-5 h-5" />
                        </div>
                        <div>
                            <h2 className="text-base font-bold text-gray-800">
                                Reglas de Redondeo y Nota Mínima por Apartado ({moduleLabel})
                            </h2>
                            <p className="text-xs text-gray-500">
                                Configura cómo se redondean las medias y si un apartado suspenso impide aprobar cada trimestre y el módulo.
                            </p>
                        </div>
                    </div>
                    <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-md">
                        Guardado automático activo
                    </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Left: Rounding Rules */}
                    <div className="p-4 bg-gray-50 rounded-lg border border-gray-200 space-y-3">
                        <div>
                            <label className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1.5">
                                Criterio de Redondeo de Notas
                            </label>
                            <select
                                value={moduleRule.roundingMode}
                                onChange={e => handleRuleChange({ roundingMode: e.target.value as RoundingMode })}
                                className="w-full p-2 text-sm border border-gray-300 rounded-lg bg-white text-gray-800 font-medium focus:ring-2 focus:ring-purple-500 focus:border-purple-500"
                            >
                                <option value="none">Sin redondeo (2 decimales exactos: 4,98 → 4,98 · 5,25 → 5,25)</option>
                                <option value="standard">Redondeo matemático clásico (4,98 → 5 · 5,25 → 5 · 5,50 → 6)</option>
                                <option value="standard_pass_only">Redondeo solo si llega al 5 (4,98 → 4,98 susp. · 5,25 → 5 · 5,50 → 6)</option>
                                <option value="ceil">Redondeo siempre al alza / superior (4,98 → 5 · 5,25 → 6)</option>
                                <option value="floor">Truncar / redondeo a la baja (4,98 → 4 · 5,25 → 5)</option>
                            </select>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                            <span className="text-[11px] font-semibold text-gray-500">Ejemplos con esta regla:</span>
                            {exampleSamples.map(sample => {
                                const converted = applyGradeRounding(sample, moduleRule.roundingMode) ?? sample;
                                const passed = converted >= 5;
                                return (
                                    <span
                                        key={sample}
                                        className={`text-[11px] px-2 py-0.5 rounded border font-semibold tabular-nums ${
                                            passed
                                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                : 'bg-red-50 text-red-700 border-red-200'
                                        }`}
                                    >
                                        {sample.toFixed(2).replace('.', ',')} → {formatRuleGrade(sample, moduleRule.roundingMode).replace('.', ',')}
                                    </span>
                                );
                            })}
                        </div>

                        <label className="flex items-start gap-2.5 pt-1 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={moduleRule.roundInstruments}
                                onChange={e => handleRuleChange({ roundInstruments: e.target.checked })}
                                className="rounded text-purple-600 focus:ring-purple-500 w-4 h-4 mt-0.5"
                            />
                            <span className="text-xs text-gray-700">
                                <b>Aplicar también el redondeo a cada instrumento/apartado</b> antes de calcular la media y comprobar el mínimo.
                            </span>
                        </label>
                    </div>

                    {/* Right: Minimum grade requirement */}
                    <div className="p-4 bg-gray-50 rounded-lg border border-gray-200 space-y-3">
                        <label className="flex items-start gap-2.5 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={moduleRule.requireMinGradeToPass}
                                onChange={e => handleRuleChange({ requireMinGradeToPass: e.target.checked })}
                                className="rounded text-red-600 focus:ring-red-500 w-4 h-4 mt-0.5"
                            />
                            <div>
                                <span className="text-xs font-bold text-gray-800 uppercase tracking-wider block">
                                    Exigir nota mínima en todos los apartados obligatorios
                                </span>
                                <span className="text-xs text-gray-600 leading-relaxed block mt-0.5">
                                    Si está activo, aunque la media del trimestre o del módulo supere el 5, si hay algún apartado evaluado por debajo de la nota mínima el trimestre/módulo figurará como <b>suspenso</b> con el aviso del apartado culpable en rojo.
                                </span>
                            </div>
                        </label>

                        <div className="flex flex-wrap items-center gap-4 pt-1">
                            <div className="flex items-center gap-2">
                                <label className="text-xs font-semibold text-gray-700">Nota mínima exigida:</label>
                                <input
                                    type="number"
                                    step="0.1"
                                    min="1"
                                    max="10"
                                    disabled={!moduleRule.requireMinGradeToPass}
                                    value={moduleRule.minGradeToPass}
                                    onChange={e => {
                                        const val = parseFloat(e.target.value);
                                        if (!isNaN(val)) {
                                            handleRuleChange({ minGradeToPass: Math.min(10, Math.max(1, val)) });
                                        }
                                    }}
                                    className="w-20 p-1.5 text-sm font-bold text-center border border-gray-300 rounded-md bg-white disabled:bg-gray-100 disabled:text-gray-400"
                                />
                            </div>
                            {moduleRule.requireMinGradeToPass && (
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-red-700 bg-red-50 border border-red-200 px-2.5 py-1 rounded-md">
                                    <AlertTriangleIcon className="w-3.5 h-3.5 text-red-600 shrink-0" />
                                    Bloquea aprobados si algún apartado marcado es &lt; {moduleRule.minGradeToPass.toFixed(2)}
                                </span>
                            )}
                        </div>
                    </div>
                </div>
            </section>

            <div className="bg-white rounded-lg shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="min-w-full text-sm">
                        <thead className="bg-gray-50 border-b">
                            <tr>
                                <th className="px-4 py-3 text-left font-semibold text-gray-600 w-1/3">Tipo de Instrumento</th>
                                <th className="px-4 py-3 text-center font-semibold text-gray-600">Valor Total (%)</th>
                                <th className="px-4 py-3 text-center font-semibold text-gray-600">Nº Actividades</th>
                                <th className="px-4 py-3 text-center font-semibold text-gray-600">
                                    Mínimo ({moduleRule.minGradeToPass.toFixed(1)})
                                </th>
                                <th className="px-4 py-3 text-center font-semibold text-gray-600">Acciones</th>
                            </tr>
                        </thead>
                        <tbody>
                            {(Object.values(localInstrumentos) as InstrumentoEvaluacion[]).map((inst) => {
                                const isExpanded = expandedInstrument === inst.id;
                                const isReqMin = inst.requiereMinimo !== false;
                                return (
                                    <React.Fragment key={inst.id}>
                                        <tr className="border-t hover:bg-gray-50/70">
                                            <td className="px-4 py-3 font-medium">
                                                <button onClick={() => setExpandedInstrument(isExpanded ? null : inst.id)} className="flex items-center gap-2 w-full text-left">
                                                    {isExpanded ? <ChevronDownIcon className="w-4 h-4"/> : <ChevronRightIcon className="w-4 h-4"/>}
                                                    <span>{inst.nombre}</span>
                                                </button>
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <input 
                                                    type="number" 
                                                    value={inst.pesoTotal || ''}
                                                    onChange={e => handleUpdateInstrumentLocally({ ...inst, pesoTotal: parseInt(e.target.value) || 0 })}
                                                    className="w-24 mx-auto p-1.5 text-center bg-yellow-50 border rounded-md"
                                                    min="0" max="100"
                                                />
                                            </td>
                                            <td className="px-4 py-3 text-center font-medium">{inst.activities.length}</td>
                                            <td className="px-4 py-3 text-center">
                                                <label
                                                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold cursor-pointer select-none transition ${
                                                        !moduleRule.requireMinGradeToPass
                                                            ? 'bg-gray-50 border-gray-200 text-gray-400'
                                                            : isReqMin
                                                            ? 'bg-red-50 border-red-200 text-red-700'
                                                            : 'bg-gray-50 border-gray-200 text-gray-600'
                                                    }`}
                                                    title={moduleRule.requireMinGradeToPass ? 'Indica si este apartado exige alcanzar la nota mínima para poder aprobar' : 'Activa "Exigir nota mínima" arriba para habilitar este requisito'}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={isReqMin}
                                                        onChange={e => handleToggleInstrumentMin(inst, e.target.checked)}
                                                        className="rounded text-red-600 focus:ring-red-500 w-3.5 h-3.5"
                                                    />
                                                    <span>{isReqMin ? 'Obligatorio' : 'Compensable'}</span>
                                                </label>
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                <div className="flex justify-center items-center space-x-2">
                                                    <button onClick={() => handleOpenModal(inst)} className="p-2 text-gray-500 hover:text-blue-600 hover:bg-gray-100 rounded-full"><PencilIcon className="w-4 h-4" /></button>
                                                    <button onClick={() => handleDeleteInstrumento(inst.id)} className="p-2 text-gray-500 hover:text-red-600 hover:bg-gray-100 rounded-full"><TrashIcon className="w-4 h-4" /></button>
                                                </div>
                                            </td>
                                        </tr>
                                        {isExpanded && (
                                            <tr>
                                                <td colSpan={5} className="p-4 bg-gray-50 border-t">
                                                    <h4 className="font-semibold text-md mb-2 text-gray-700">Desglose de Notas del Instrumento: {inst.nombre}</h4>
                                                    <GradesMatrix instrument={inst} module={module} />
                                                </td>
                                            </tr>
                                        )}
                                    </React.Fragment>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
                 <div className="bg-gray-100 border-t-2 p-3 flex justify-end items-center font-bold">
                    <span className="mr-4">TOTAL PONDERACIÓN</span>
                    <span className={`text-lg ${totalPeso > 100 ? 'text-red-600' : totalPeso < 100 ? 'text-yellow-600' : 'text-green-600'}`}>
                        {totalPeso}%
                    </span>
                 </div>
            </div>
            {modalState.isOpen && <InstrumentoFormModal isOpen={modalState.isOpen} onClose={handleCloseModal} onSave={handleSaveInstrument} initialData={modalState.data} />}
        </div>
    );
};

export default InstrumentosView;