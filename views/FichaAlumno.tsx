
import React, { useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { Student, TimelineEvent, PreServiceDayEvaluation, ResultadoAprendizaje, Service, CourseModuleGrades, GradeValue, CriterioEvaluacion, StudentCalculatedGrades, ActivityGrade, InstrumentoEvaluacion } from '../types';
import { 
    PencilIcon,
    CameraIcon,
    SaveIcon,
    ArrowRightLeftIcon,
    MessageCircleIcon,
    PrinterIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    BarChartIcon,
    TrashIcon
} from '../components/icons';
import { useAppContext } from '../context/AppContext';
import { ExportButtons } from '../components/ExportButtons';
import * as XLSX from 'xlsx';
import { generateStudentFilePDF } from '../services/reportGenerator';
import { calculateRAGrade, calculateCriterioGrade, calculateProyectoStudentAnalytics, getNumericValue, AnalyticsExtraContext } from '../services/academicAnalytics';
import {
    DEFAULT_MODULE_GRADING_RULE,
    applyGradeRounding,
    evaluateStudentPcPeriods,
    evaluateModularGrades,
    evaluateCourseModuleSummary,
    calculateStudentPcGradeComplete,
    isValidPracticalExamEvaluation,
} from '../services/gradeCalculator';
import { ACADEMIC_EVALUATION_STRUCTURE, COURSE_MODULES, SERVICE_GRADE_WEIGHTS, PRACTICAL_EXAM_RUBRIC } from '../data/constants';
import { getStudentInitials } from '../components/StudentAvatar';

interface FichaAlumnoProps {
  student: Student;
  initialTab?: string;
  onBack: () => void;
  onUpdatePhoto: (studentId: string, photoUrl: string) => void;
  onUpdateStudent: (student: Student) => void;
}

const InfoRow: React.FC<{ label: string; value: React.ReactNode; isEditing?: boolean; children?: React.ReactNode }> = ({ label, value, isEditing, children }) => (
    <div className="grid grid-cols-3 gap-4 px-4 py-3 hover:bg-gray-50">
        <dt className="text-sm font-medium text-gray-500">{label}</dt>
        <dd className="mt-1 text-sm text-gray-900 sm:mt-0 col-span-2">{isEditing ? children : (value || '-')}</dd>
    </div>
);

const Tab: React.FC<{ label: string; isActive: boolean; onClick: () => void; }> = ({ label, isActive, onClick }) => (
    <button
        onClick={onClick}
        className={`px-4 py-2 font-medium text-sm rounded-md transition-colors
            ${isActive
                ? 'bg-blue-100 text-blue-600'
                : 'text-gray-500 hover:text-gray-700 hover:bg-gray-100'
            }`}
    >
        {label}
    </button>
);

const CombinedPerformanceChart: React.FC<{
    data: { name: string; studentGrade: number | null; classAverage: number | null }[];
}> = ({ data }) => {
    if (data.length === 0) return null;

    const chartHeight = 150; // in px
    const chartWidth = data.length * 60; // dynamic width
    const maxValue = 10;

    // Create SVG path for the line
    const points = data.map((item, index) => {
        if (item.classAverage === null) return null;
        const x = index * 60 + 30; // center of the bar
        const y = chartHeight - (item.classAverage / maxValue) * chartHeight;
        return `${x},${y}`;
    }).filter(Boolean).join(' ');

    return (
        <div className="w-full overflow-x-auto pb-4">
            <div style={{ width: Math.max(chartWidth, 300), height: chartHeight + 30 }} className="relative mx-auto">
                {/* Y-axis labels */}
                <div className="absolute -left-8 top-0 h-full flex flex-col justify-between text-xs text-gray-500" style={{ height: chartHeight }}>
                    <span>10</span>
                    <span>5</span>
                    <span>0</span>
                </div>

                {/* Bars */}
                <div className="absolute bottom-[30px] left-0 right-0 h-full flex justify-around items-end border-l border-b border-gray-200" style={{ height: chartHeight }}>
                    {data.map((item, index) => {
                        const barHeight = item.studentGrade !== null ? `${(item.studentGrade / maxValue) * 100}%` : '2%';
                        const barColor = item.studentGrade === null ? 'bg-gray-300' : item.studentGrade < 5 ? 'bg-orange-400' : 'bg-teal-400';
                        return (
                            <div key={index} className="flex-1 flex flex-col items-center justify-end px-2 h-full" title={`Tu nota: ${item.studentGrade?.toFixed(2) ?? 'N/A'}\nMedia clase: ${item.classAverage?.toFixed(2) ?? 'N/A'}`}>
                                <div className={`w-full max-w-[30px] rounded-t-md transition-all duration-500 ease-out ${barColor}`} style={{ height: barHeight }}></div>
                            </div>
                        );
                    })}
                </div>
                {/* Line */}
                <svg className="absolute top-0 left-0 w-full" style={{ height: chartHeight }}>
                    <polyline
                        fill="none"
                        stroke="#3b82f6"
                        strokeWidth="2"
                        points={points}
                    />
                    {data.map((item, index) => {
                        if (item.classAverage === null) return null;
                        const cx = index * 60 + 30;
                        const cy = chartHeight - (item.classAverage / maxValue) * chartHeight;
                        return <circle key={index} cx={cx} cy={cy} r="3" fill="#3b82f6" stroke="white" strokeWidth="1" />;
                    })}
                </svg>
                 {/* Labels */}
                <div className="absolute bottom-0 left-0 right-0 h-[30px] flex justify-around items-start">
                    {data.map((item, index) => (
                         <div key={index} className="flex-1 text-xs text-gray-500 text-center px-1 truncate" title={item.name}>{item.name}</div>
                    ))}
                </div>
            </div>
             <div className="flex items-center justify-center space-x-4 mt-4 text-xs">
                <div className="flex items-center"><span className="w-3 h-3 bg-teal-400 mr-2 rounded-sm"></span>Tu Nota</div>
                <div className="flex items-center"><div className="w-4 h-0.5 bg-blue-500 mr-2"></div>Media de la Clase</div>
            </div>
        </div>
    );
};


const FichaAlumno: React.FC<FichaAlumnoProps> = ({ student, initialTab = 'general', onBack, onUpdatePhoto, onUpdateStudent }) => {
  const { 
    students,
    setStudents,
    teacherData, 
    instituteData,
    pcResultadosAprendizaje, pcCriteriosEvaluacion, pcInstrumentosEvaluacion,
    optativaResultadosAprendizaje, optativaCriteriosEvaluacion, optativaInstrumentosEvaluacion,
    proyectoResultadosAprendizaje, proyectoCriteriosEvaluacion, proyectoInstrumentosEvaluacion,
    proyectoGroups,
    proyectoEvaluations,
    isStudentConvalidated,
    academicGrades: allAcademicGrades,
    instrumentGrades,
    calculatedStudentGrades: allCalculatedGrades,
    courseGrades: allCourseGrades,
    setCourseGrades,
    services,
    practiceGroups,
    serviceEvaluations,
    practicalExamEvaluations: allPracticalExamEvaluations,
    setPracticalExamEvaluations,
    entryExitRecords: allEntryExitRecords,
    workshopPractices,
    handleDeleteEntryExitRecord,
    addToast,
    femConfigs,
    pcFemSettings,
    gradingRules
  } = useAppContext();

  const [isEditing, setIsEditing] = useState(false);
  const [editedStudent, setEditedStudent] = useState<Student>(student);
  const [activeTab, setActiveTab] = useState(initialTab);
  const [expandedRAs, setExpandedRAs] = useState<Set<string>>(new Set());
  const [expandedAcademicRows, setExpandedAcademicRows] = useState<Set<string>>(new Set());
  const [moduleFilterForRA, setModuleFilterForRA] = useState<'all' | 'pc' | 'optativa' | 'proyecto'>('all');
  const [avatarImgError, setAvatarImgError] = useState(false);

  const analyticsExtra = useMemo<AnalyticsExtraContext>(() => ({
    proyectoGroups,
    proyectoEvaluations,
    courseGrades: allCourseGrades,
    pcInstrumentos: pcInstrumentosEvaluacion,
    optativaInstrumentos: optativaInstrumentosEvaluacion,
    proyectoInstrumentos: proyectoInstrumentosEvaluacion,
  }), [
    proyectoGroups,
    proyectoEvaluations,
    allCourseGrades,
    pcInstrumentosEvaluacion,
    optativaInstrumentosEvaluacion,
    proyectoInstrumentosEvaluacion,
  ]);

  const getGradeNormal = useCallback((studentId: string, activityId: string) => {
      const g = instrumentGrades[studentId]?.[activityId];
      if (g === null || g === undefined) return null;
      if (typeof g === 'object' && 'normal' in g) return g.normal;
      if (typeof g === 'number') return g;
      return null;
  }, [instrumentGrades]);

  const getGradeRec1 = useCallback((studentId: string, activityId: string) => {
      const g = instrumentGrades[studentId]?.[activityId];
      if (g === null || g === undefined) return null;
      if (typeof g === 'object' && 'rec1' in g) return g.rec1;
      return null;
  }, [instrumentGrades]);

  const getGradeRec2 = useCallback((studentId: string, activityId: string) => {
      const g = instrumentGrades[studentId]?.[activityId];
      if (g === null || g === undefined) return null;
      if (typeof g === 'object' && 'rec2' in g) return g.rec2;
      return null;
  }, [instrumentGrades]);

  const getExamFinalGrade = useCallback((studentId: string, activityId: string) => {
      const normal = getGradeNormal(studentId, activityId);
      const rec1 = getGradeRec1(studentId, activityId);
      const rec2 = getGradeRec2(studentId, activityId);
      if (normal === null && rec1 === null && rec2 === null) return null;
      return Math.max(normal ?? 0, rec1 ?? 0, rec2 ?? 0);
  }, [getGradeNormal, getGradeRec1, getGradeRec2]);

  const examsByTrimester = useMemo(() => {
    const examInstrument = (Object.values(pcInstrumentosEvaluacion) as InstrumentoEvaluacion[]).find((inst: InstrumentoEvaluacion) => 
        inst.nombre?.toLowerCase() === 'examen' || inst.id?.toLowerCase() === 'examen'
    );
    if (!examInstrument) return { t1: [], t2: [], t3: [] };
    return {
        t1: (examInstrument.activities || []).filter(a => a.trimester === 't1'),
        t2: (examInstrument.activities || []).filter(a => a.trimester === 't2'),
        t3: (examInstrument.activities || []).filter(a => a.trimester === 't3')
    };
  }, [pcInstrumentosEvaluacion]);

  const renderExamsForTrimester = (trimester: 't1' | 't2' | 't3', label: string) => {
      const activities = examsByTrimester[trimester];
      if (activities.length === 0) return null;
      const key = `exam-${trimester}`;
      const isExpanded = expandedAcademicRows.has(key);
      
      const gradedActivities = activities.map(a => getExamFinalGrade(student.id, a.id)).filter(g => g !== null) as number[];
      const avgGrade = gradedActivities.length > 0 ? gradedActivities.reduce((sum, g) => sum + g, 0) / gradedActivities.length : null;
      
      return (
          <React.Fragment key={key}>
              <tr className="border-b cursor-pointer hover:bg-gray-100" onClick={() => setExpandedAcademicRows(p => {
                  const next = new Set(p);
                  if (next.has(key)) next.delete(key);
                  else next.add(key);
                  return next;
              })}>
                  <td className="p-2 font-medium text-left">{label}</td>
                  <td className="p-2 font-bold">{avgGrade !== null ? <span className={avgGrade < 5 ? 'text-red-500' : 'text-green-600'}>{avgGrade.toFixed(2)}</span> : '-'}</td>
                  <td className="p-2" colSpan={3}>
                      <div className="flex justify-center">
                          {isExpanded ? <ChevronDownIcon className="w-4 h-4 text-blue-500 font-bold" /> : <ChevronRightIcon className="w-4 h-4 text-gray-500" />}
                      </div>
                  </td>
              </tr>
              {isExpanded && activities.map(act => {
                  const normal = getGradeNormal(student.id, act.id);
                  const rec1 = getGradeRec1(student.id, act.id);
                  const rec2 = getGradeRec2(student.id, act.id);
                  const finalGrade = Math.max(normal ?? 0, rec1 ?? 0, rec2 ?? 0);
                  const hasSomeGrade = normal !== null || rec1 !== null || rec2 !== null;
                  return (
                      <tr key={act.id} className="bg-gray-50 text-xs">
                          <td className="p-2 pl-6 text-left">{act.name}</td>
                          <td className="p-2">{normal !== null ? normal.toFixed(2) : '-'}</td>
                          <td className="p-2">{rec1 !== null ? rec1.toFixed(2) : '-'}</td>
                          <td className="p-2">{rec2 !== null ? rec2.toFixed(2) : '-'}</td>
                          <td className={`p-2 font-bold ${hasSomeGrade ? (finalGrade < 5 ? 'text-red-500' : 'text-green-600') : ''}`}>{hasSomeGrade ? finalGrade.toFixed(2) : '-'}</td>
                      </tr>
                  );
              })}
          </React.Fragment>
      );
  };



  const fullName = `${student.apellido1} ${student.apellido2}, ${student.nombre}`.trim();
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { setEditedStudent(student); }, [student]);
  useEffect(() => { setActiveTab(initialTab); }, [student.id, initialTab]);
  useEffect(() => { setAvatarImgError(false); }, [student.fotoUrl]);

  const handleDeleteThisStudent = () => {
      if (window.confirm(`¿Estás seguro de que deseas eliminar al alumno "${fullName}"?`)) {
          if (window.confirm(`⚠️ ADVERTENCIA: Esta acción eliminará permanentemente al alumno "${fullName}" y todos sus datos asociados. ¿Confirmas la eliminación definitiva?`)) {
              setStudents(prev => prev.filter(s => s.id !== student.id));
              addToast(`Alumno "${fullName}" eliminado correctamente.`, 'success');
              onBack();
          }
      }
  };

  const studentEntryExitRecords = useMemo(() => 
    allEntryExitRecords.filter(r => r.studentId === student.id), 
    [allEntryExitRecords, student.id]
  );
  
  const timelineEvents = useMemo(() => {
    const events: TimelineEvent[] = [];
    const parseDate = (dateStr: string) => {
        const [day, month, year] = dateStr.split('/');
        return new Date(parseInt(year), parseInt(month) - 1, parseInt(day));
    };

    studentEntryExitRecords.forEach(rec => {
        events.push({
            date: parseDate(rec.date),
            type: 'incidencia',
            title: rec.type,
            content: rec.reason,
        });
    });

    serviceEvaluations.forEach(ev => {
        const service = services.find(s => s.id === ev.serviceId);
        if(!service) return;

        Object.entries(ev.preService).forEach(([date, preServiceDay]) => {
            const obs = (preServiceDay as PreServiceDayEvaluation).individualEvaluations[student.id]?.observations;
            if (obs) {
                events.push({ date: new Date(date), type: 'observacion', title: `Observación Pre-Servicio`, content: obs, serviceName: service.name });
            }
        });

        const serviceDayObs = ev.serviceDay.individualScores[student.id]?.observations;
        if(serviceDayObs) {
            events.push({ date: new Date(service.date), type: 'observacion', title: `Observación Día de Servicio`, content: serviceDayObs, serviceName: service.name });
        }
    });

    workshopPractices.forEach(wp => {
        const studentEval = wp.evaluations[student.id];
        if (studentEval?.observations) {
            events.push({
                date: new Date(wp.date.replace(/-/g, '/')),
                type: 'observacion',
                title: `Práctica Taller: ${wp.title}`,
                content: studentEval.observations,
            });
        }
    });

    return events.sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [studentEntryExitRecords, serviceEvaluations, workshopPractices, services, student.id]);

  const handlePhotoClick = () => fileInputRef.current?.click();

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (loadEvent) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 150;
          const MAX_HEIGHT = 150;
          let width = img.width;
          let height = img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height *= MAX_WIDTH / width;
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width *= MAX_HEIGHT / height;
              height = MAX_HEIGHT;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
          onUpdatePhoto(student.id, dataUrl);
        };
        if (typeof loadEvent.target?.result === 'string') {
          img.src = loadEvent.target.result;
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
          if (items[i].type.indexOf('image') !== -1) {
              const blob = items[i].getAsFile();
              if (blob) {
                  const reader = new FileReader();
                  reader.onload = (loadEvent) => {
                      if (typeof loadEvent.target?.result === 'string') {
                          const img = new Image();
                          img.onload = () => {
                              const canvas = document.createElement('canvas');
                              const MAX_WIDTH = 150;
                              const MAX_HEIGHT = 150;
                              let width = img.width;
                              let height = img.height;

                              if (width > height) {
                                  if (width > MAX_WIDTH) {
                                      height *= MAX_WIDTH / width;
                                      width = MAX_WIDTH;
                                  }
                              } else {
                                  if (height > MAX_HEIGHT) {
                                      width *= MAX_HEIGHT / height;
                                      height = MAX_HEIGHT;
                                  }
                              }

                              canvas.width = width;
                              canvas.height = height;
                              const ctx = canvas.getContext('2d');
                              ctx?.drawImage(img, 0, 0, width, height);
                              const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
                              onUpdatePhoto(student.id, dataUrl);
                              addToast('Foto actualizada y optimizada mediante captura pegada.', 'success');
                          };
                          img.src = loadEvent.target.result;
                      }
                  };
                  reader.readAsDataURL(blob);
                  e.preventDefault();
              }
          }
      }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEditedStudent(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const handleSave = () => {
    onUpdateStudent(editedStudent);
    setIsEditing(false);
  };
  const handleCancel = () => {
    setEditedStudent(student);
    setIsEditing(false);
  };

  const handleExport = (format: 'pdf' | 'excel') => {
      if (format === 'pdf') {
          generateStudentFilePDF(
              student,
              allCalculatedGrades[student.id],
              allAcademicGrades[student.id],
              studentServicesData,
              instrumentGrades,
              pcInstrumentosEvaluacion,
              allPracticalExamEvaluations,
              teacherData,
              instituteData
          );
      } else if (format === 'excel') {
          const wb = XLSX.utils.book_new();
          const ws = XLSX.utils.aoa_to_sheet([
              ['Alumno', fullName],
              ['Grupo', student.grupo],
              ['Email', student.emailOficial]
          ]);
          XLSX.utils.book_append_sheet(wb, ws, "Datos");
          XLSX.writeFile(wb, `${fullName.replace(/ /g, '_')}_Ficha.xlsx`);
      }
  };
  
  const handleDeleteRecord = (id: string) => {
      if (window.confirm("¿Estás seguro de que quieres anular este registro de entrada/salida?")) {
          handleDeleteEntryExitRecord(id);
      }
  };

  const handleToggleConvalidation = (moduleName: string) => {
    setCourseGrades(prev => {
        const newGrades = JSON.parse(JSON.stringify(prev));
        if (!newGrades[student.id]) newGrades[student.id] = {};
        if (!newGrades[student.id][moduleName]) newGrades[student.id][moduleName] = {};

        const currentStatus = newGrades[student.id][moduleName].isConvalidated || false;
        newGrades[student.id][moduleName].isConvalidated = !currentStatus;

        if (!currentStatus) { // Si se está convalidando, limpiar notas
            newGrades[student.id][moduleName].t1 = null;
            newGrades[student.id][moduleName].t2 = null;
            newGrades[student.id][moduleName].t3 = null;
            newGrades[student.id][moduleName].rec = null;
        }
        
        return newGrades;
    });
    addToast('Estado de convalidación actualizado.', 'success');
  };
  
   const studentServicesData = useMemo(() => {
        const studentPracticeGroup = practiceGroups.find(pg => pg.studentIds.includes(student.id));

        return services
            .map(service => {
                const evaluation = serviceEvaluations.find(e => e.serviceId === service.id);

                let participationInfo = null;
                let groupEvalSourceId: string | undefined = undefined;

                if (service.type === 'normal' && studentPracticeGroup && (service.assignedGroups.comedor.includes(studentPracticeGroup.id) || service.assignedGroups.takeaway.includes(studentPracticeGroup.id))) {
                    participationInfo = { groupName: studentPracticeGroup.name };
                    groupEvalSourceId = studentPracticeGroup.id;
                } else if (service.type === 'agrupacion') {
                    const agrupacion = service.agrupaciones?.find(a => a.studentIds.includes(student.id));
                    if (agrupacion) {
                        participationInfo = { groupName: `Agrup. ${agrupacion.name}` };
                        groupEvalSourceId = agrupacion.id;
                    }
                }
                
                if (!participationInfo) return null;

                if (!evaluation) {
                    return {
                        service,
                        studentGrade: null,
                        classAverage: null,
                        individualGrade: null,
                        groupGrade: null,
                        observations: "",
                        groupName: participationInfo.groupName,
                        isAbsent: false
                    };
                }

                const individualEval = evaluation.serviceDay.individualScores[student.id];
                const isPresent = individualEval ? (individualEval.attendance ?? true) : true;
                
                if (!isPresent) {
                    // Compute class average as well
                    const gradesOfAllStudents: number[] = [];
                    students.forEach(s => {
                        let sParticipated = false;
                        let sGroupSourceId: string | undefined = undefined;
                        const sPracticeGroup = practiceGroups.find(pg => pg.studentIds.includes(s.id));

                        if (service.type === 'normal' && sPracticeGroup && (service.assignedGroups.comedor.includes(sPracticeGroup.id) || service.assignedGroups.takeaway.includes(sPracticeGroup.id))) {
                            sParticipated = true;
                            sGroupSourceId = sPracticeGroup.id;
                        } else if (service.type === 'agrupacion') {
                            const sAgrup = (service.agrupaciones || []).find(a => a.studentIds.includes(s.id));
                            if (sAgrup) {
                                sParticipated = true;
                                sGroupSourceId = sAgrup.id;
                            }
                        }

                        if (sParticipated) {
                            const sIndividualEval = evaluation.serviceDay.individualScores[s.id];
                            const sIsPresent = sIndividualEval ? (sIndividualEval.attendance ?? true) : true;
                            
                            if (!sIsPresent) {
                                gradesOfAllStudents.push(0);
                            } else {
                                let sGroupGrade = 0;
                                let sHasGroupData = false;
                                if (sGroupSourceId) {
                                    const sGroupEval = evaluation.serviceDay.groupScores[sGroupSourceId];
                                    if (sGroupEval) {
                                        sHasGroupData = sGroupEval.scores?.some(sc => sc !== null);
                                        sGroupGrade = (sGroupEval.scores || []).reduce((sum, score) => sum + (score || 0), 0);
                                    }
                                }
                                const sHasIndData = sIndividualEval?.scores?.some(sc => sc !== null);
                                let sIndividualGrade = (sIndividualEval?.scores || []).reduce((sum, score) => sum + (score || 0), 0);
                                if (!sHasIndData && sHasGroupData) sIndividualGrade = sGroupGrade;
                                if (sIndividualEval?.halveGroupScore) sGroupGrade /= 2;
                                gradesOfAllStudents.push((sIndividualGrade * SERVICE_GRADE_WEIGHTS.individual) + (sGroupGrade * SERVICE_GRADE_WEIGHTS.group));
                            }
                        }
                    });
                    const classAverage = gradesOfAllStudents.length > 0 ? gradesOfAllStudents.reduce((a, b) => a + b, 0) / gradesOfAllStudents.length : null;

                    return {
                        service,
                        studentGrade: 0,
                        classAverage,
                        individualGrade: 0,
                        groupGrade: 0,
                        observations: "AUSENTE" + (individualEval?.observations ? ` | ${individualEval.observations}` : ""),
                        groupName: participationInfo.groupName,
                        isAbsent: true
                    };
                }

                // 1. Group / Agrupacion Grade
                let groupGrade = 0;
                let hasGroupData = false;
                if (groupEvalSourceId) {
                    const groupEval = evaluation.serviceDay.groupScores[groupEvalSourceId];
                    if (groupEval) {
                        hasGroupData = groupEval.scores?.some(s => s !== null);
                        groupGrade = (groupEval.scores || []).reduce((sum, score) => sum + (score || 0), 0);
                    }
                }

                // 2. Individual Grade (60% weight)
                const hasIndividualData = individualEval?.scores?.some(s => s !== null);
                let individualGrade = (individualEval?.scores || []).reduce((sum, score) => sum + (score || 0), 0);
                
                // INHERITANCE: 100% of group grade if individual is blank
                if (!hasIndividualData && hasGroupData) {
                    individualGrade = groupGrade;
                }

                if (individualEval?.halveGroupScore) groupGrade /= 2;

                const studentFinalGrade = (individualGrade * SERVICE_GRADE_WEIGHTS.individual) + (groupGrade * SERVICE_GRADE_WEIGHTS.group);
                
                const observations = [
                    individualEval?.observations,
                    groupEvalSourceId ? evaluation.serviceDay.groupScores[groupEvalSourceId]?.observations : ''
                ].filter(Boolean).join(' | ');
                
                // Class Average Calculation (Sync logic)
                const gradesOfAllStudents: number[] = [];
                students.forEach(s => {
                    let sParticipated = false;
                    let sGroupSourceId: string | undefined = undefined;
                    const sPracticeGroup = practiceGroups.find(pg => pg.studentIds.includes(s.id));

                    if (service.type === 'normal' && sPracticeGroup && (service.assignedGroups.comedor.includes(sPracticeGroup.id) || service.assignedGroups.takeaway.includes(sPracticeGroup.id))) {
                        sParticipated = true;
                        sGroupSourceId = sPracticeGroup.id;
                    } else if (service.type === 'agrupacion') {
                        const sAgrup = (service.agrupaciones || []).find(a => a.studentIds.includes(s.id));
                        if (sAgrup) {
                            sParticipated = true;
                            sGroupSourceId = sAgrup.id;
                        }
                    }

                    if (sParticipated) {
                        const sIndividualEval = evaluation.serviceDay.individualScores[s.id];
                        const sIsPresent = sIndividualEval ? (sIndividualEval.attendance ?? true) : true;
                        
                        if (!sIsPresent) {
                            gradesOfAllStudents.push(0);
                        } else {
                            let sGroupGrade = 0;
                            let sHasGroupData = false;
                            if (sGroupSourceId) {
                                const sGroupEval = evaluation.serviceDay.groupScores[sGroupSourceId];
                                if (sGroupEval) {
                                    sHasGroupData = sGroupEval.scores?.some(sc => sc !== null);
                                    sGroupGrade = (sGroupEval.scores || []).reduce((sum, score) => sum + (score || 0), 0);
                                }
                            }
                            
                            const sHasIndData = sIndividualEval?.scores?.some(sc => sc !== null);
                            let sIndividualGrade = (sIndividualEval?.scores || []).reduce((sum, score) => sum + (score || 0), 0);
                            
                            if (!sHasIndData && sHasGroupData) sIndividualGrade = sGroupGrade;

                            if (sIndividualEval?.halveGroupScore) sGroupGrade /= 2;
                            gradesOfAllStudents.push((sIndividualGrade * SERVICE_GRADE_WEIGHTS.individual) + (sGroupGrade * SERVICE_GRADE_WEIGHTS.group));
                        }
                    }
                });
                const classAverage = gradesOfAllStudents.length > 0 ? gradesOfAllStudents.reduce((a, b) => a + b, 0) / gradesOfAllStudents.length : null;

                return { service, studentGrade: studentFinalGrade, classAverage, individualGrade, groupGrade, observations, groupName: participationInfo.groupName, isAbsent: false };
            })
            .filter((s): s is NonNullable<typeof s> => s !== null)
            .sort((a,b) => new Date(a.service.date).getTime() - new Date(b.service.date).getTime());
    }, [student.id, students, services, serviceEvaluations, practiceGroups]);

  const raModulesList = useMemo(() => ([
      {
          key: 'pc' as const,
          label: 'Productos Culinarios (PC)',
          ras: Object.values((pcResultadosAprendizaje || {}) as Record<string, ResultadoAprendizaje>),
          criterios: (pcCriteriosEvaluacion || {}) as Record<string, CriterioEvaluacion>,
          badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
          accentClass: 'bg-blue-600',
          borderClass: 'border-blue-200',
      },
      {
          key: 'optativa' as const,
          label: 'Optativa (Cocina Sostenible)',
          ras: Object.values((optativaResultadosAprendizaje || {}) as Record<string, ResultadoAprendizaje>),
          criterios: (optativaCriteriosEvaluacion || {}) as Record<string, CriterioEvaluacion>,
          badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
          accentClass: 'bg-emerald-600',
          borderClass: 'border-emerald-200',
      },
      {
          key: 'proyecto' as const,
          label: 'Proyecto Intermodular',
          ras: Object.values((proyectoResultadosAprendizaje || {}) as Record<string, ResultadoAprendizaje>),
          criterios: (proyectoCriteriosEvaluacion || {}) as Record<string, CriterioEvaluacion>,
          badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
          accentClass: 'bg-purple-600',
          borderClass: 'border-purple-200',
      },
  ]), [
      pcResultadosAprendizaje, pcCriteriosEvaluacion,
      optativaResultadosAprendizaje, optativaCriteriosEvaluacion,
      proyectoResultadosAprendizaje, proyectoCriteriosEvaluacion,
  ]);

  const TimelineIcon: React.FC<{type: TimelineEvent['type']}> = ({ type }) => {
    const baseClass = "w-8 h-8 rounded-full flex items-center justify-center text-white";
    if (type === 'incidencia') return <div className={`${baseClass} bg-orange-500`}><ArrowRightLeftIcon className="w-5 h-5"/></div>;
    if (type === 'observacion') return <div className={`${baseClass} bg-blue-500`}><MessageCircleIcon className="w-5 h-5"/></div>;
    return null;
  };
  
  const hasValidAvatar = Boolean(student.fotoUrl && student.fotoUrl.trim() !== '' && !avatarImgError);

  return (
    <div>
      <header className="flex flex-wrap justify-between items-center gap-4 mb-8">
        <div className="flex items-center">
            <div 
                className="relative group cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-500 rounded-full mr-4" 
                onClick={handlePhotoClick} 
                onPaste={handlePaste}
                tabIndex={0}
                title="Haz clic para subir o haz Ctrl+V para pegar una captura de pantalla de la foto"
            >
                {hasValidAvatar ? (
                    <img
                        className="h-20 w-20 rounded-full object-cover border-2 border-gray-200 group-hover:border-blue-500 transition-colors"
                        src={student.fotoUrl}
                        alt={`Foto de ${fullName}`}
                        onError={() => setAvatarImgError(true)}
                    />
                ) : (
                    <div className="h-20 w-20 rounded-full bg-indigo-100 text-indigo-800 font-extrabold text-2xl flex items-center justify-center border-2 border-indigo-200 group-hover:border-blue-500 transition-colors select-none">
                        {getStudentInitials(student)}
                    </div>
                )}
                <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-50 rounded-full flex flex-col items-center justify-center transition-opacity duration-300">
                    <CameraIcon className="w-6 h-6 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                    <span className="text-[9px] text-white font-bold opacity-0 group-hover:opacity-100 transition-opacity mt-0.5">Pegar / Subir</span>
                </div>
            </div>
            <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept="image/*" />
            <div>
                <h1 className="text-4xl font-bold text-gray-800">{fullName}</h1>
                <p className="text-gray-500 text-lg">{student.grupo} | {student.emailOficial}</p>
                <p className="text-xs text-indigo-600 mt-0.5 font-medium">💡 Tip: Haz clic en la foto o presiona Ctrl+V para pegar una captura de pantalla directa.</p>
            </div>
        </div>
        <div className="flex items-center space-x-2">
            {isEditing ? (
                <>
                    <button onClick={handleSave} className="flex items-center bg-green-500 text-white px-4 py-2 rounded-lg font-semibold hover:bg-green-600 transition"><SaveIcon className="w-4 h-4 mr-2" />Guardar</button>
                    <button onClick={handleCancel} className="px-4 py-2 bg-gray-200 text-gray-800 rounded-md hover:bg-gray-300 font-semibold">Cancelar</button>
                </>
            ) : (
                 <>
                     <ExportButtons onExportPdf={() => handleExport('pdf')} onExportExcel={() => handleExport('excel')} />
                    <button onClick={() => setIsEditing(true)} className="flex items-center bg-blue-600 text-white px-4 py-2 rounded-lg font-semibold hover:bg-blue-700 transition"><PencilIcon className="w-4 h-4 mr-2" />Editar Ficha</button>
                    <button onClick={handleDeleteThisStudent} className="flex items-center bg-red-600 text-white px-3 py-2 rounded-lg font-semibold hover:bg-red-700 transition" title="Eliminar alumno">
                        <TrashIcon className="w-4 h-4 mr-1.5" /> Eliminar
                    </button>
                 </>
            )}
            <button onClick={onBack} className="text-gray-600 hover:text-gray-800 font-medium text-2xl leading-none p-1 w-8 h-8 rounded-full flex items-center justify-center hover:bg-gray-100">&times;</button>
        </div>
      </header>

      <div className="border-b border-gray-200 mb-6">
            <nav className="flex space-x-2">
                <Tab label="Información General" isActive={activeTab === 'general'} onClick={() => setActiveTab('general')} />
                <Tab label="Resumen Académico" isActive={activeTab === 'academico'} onClick={() => setActiveTab('academico')} />
                <Tab label="Resultados de Aprendizaje" isActive={activeTab === 'ra'} onClick={() => setActiveTab('ra')} />
                <Tab label="Resumen de Servicios" isActive={activeTab === 'servicios'} onClick={() => setActiveTab('servicios')} />
            </nav>
        </div>

        {activeTab === 'general' && (
             <div className="grid grid-cols-1 xl:grid-cols-3 gap-8">
                <div className="w-full xl:col-span-2 space-y-6">
                    <div className="bg-white shadow-md rounded-lg overflow-hidden">
                        <div className="p-4 border-b flex justify-between items-center bg-gray-50">
                            <h3 className="text-lg font-bold text-gray-800">Datos Personales y Académicos</h3>
                            <span className="text-xs px-2.5 py-1 bg-blue-100 text-blue-800 font-semibold rounded-full">
                                {editedStudent.grupo || 'Sin grupo'}
                            </span>
                        </div>
                        <dl className="divide-y divide-gray-200">
                            <InfoRow label="NIF/NIE" value={editedStudent.nifNie} isEditing={isEditing}><input name="nifNie" value={editedStudent.nifNie || ''} onChange={handleInputChange} className="w-full p-1 border rounded" /></InfoRow>
                            <InfoRow label="NRE" value={editedStudent.nre} isEditing={isEditing}><input name="nre" value={editedStudent.nre} onChange={handleInputChange} className="w-full p-1 border rounded" /></InfoRow>
                            <InfoRow label="Nº Expediente" value={editedStudent.expediente} isEditing={isEditing}><input name="expediente" value={editedStudent.expediente} onChange={handleInputChange} className="w-full p-1 border rounded" /></InfoRow>
                            <InfoRow label="Fecha de Nacimiento" value={editedStudent.fechaNacimiento} isEditing={isEditing}><input name="fechaNacimiento" value={editedStudent.fechaNacimiento} onChange={handleInputChange} className="w-full p-1 border rounded" type="date" /></InfoRow>
                            <InfoRow label="Nacionalidad" value={editedStudent.nacionalidad} isEditing={isEditing}><input name="nacionalidad" value={editedStudent.nacionalidad || ''} onChange={handleInputChange} className="w-full p-1 border rounded" /></InfoRow>
                            <InfoRow label="Dirección / Domicilio" value={editedStudent.direccion} isEditing={isEditing}><input name="direccion" value={editedStudent.direccion || ''} onChange={handleInputChange} className="w-full p-1 border rounded" /></InfoRow>
                            <InfoRow label="Teléfono Propio" value={editedStudent.telefono} isEditing={isEditing}><input name="telefono" value={editedStudent.telefono} onChange={handleInputChange} className="w-full p-1 border rounded" /></InfoRow>
                            <InfoRow label="Email Personal" value={editedStudent.emailPersonal} isEditing={isEditing}><input name="emailPersonal" value={editedStudent.emailPersonal} onChange={handleInputChange} className="w-full p-1 border rounded" type="email" /></InfoRow>
                            <InfoRow label="Email Oficial" value={editedStudent.emailOficial} isEditing={isEditing}><input name="emailOficial" value={editedStudent.emailOficial} onChange={handleInputChange} className="w-full p-1 border rounded" type="email" /></InfoRow>
                            <InfoRow label="Grupo" value={editedStudent.grupo} isEditing={isEditing}><input name="grupo" value={editedStudent.grupo} onChange={handleInputChange} className="w-full p-1 border rounded" /></InfoRow>
                            <InfoRow label="Tutor del Centro" value={editedStudent.tutorCentro} isEditing={isEditing}><input name="tutorCentro" value={editedStudent.tutorCentro || ''} onChange={handleInputChange} className="w-full p-1 border rounded" /></InfoRow>
                        </dl>
                    </div>

                    {/* Datos de contacto / Tutores Legales */}
                    <div className="bg-white shadow-md rounded-lg overflow-hidden p-6 space-y-4">
                        <h3 className="text-lg font-bold text-gray-800 border-b pb-2">Datos de contacto (Tutores Legales)</h3>
                        {editedStudent.tutoresLegales && editedStudent.tutoresLegales.length > 0 ? (
                            <div className="space-y-4">
                                {editedStudent.tutoresLegales.map((tutor, idx) => (
                                    <div key={idx} className="p-3 bg-gray-50 rounded-lg border border-gray-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                                        <div>
                                            <p className="font-bold text-gray-800 text-sm">{tutor.nombre}</p>
                                            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 mt-1">
                                                {tutor.telefono && (
                                                    <span className="flex items-center">
                                                        📞 {tutor.telefono}
                                                    </span>
                                                )}
                                                {tutor.email && (
                                                    <span className="flex items-center text-blue-600">
                                                        ✉️ {tutor.email}
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="text-sm text-gray-500 italic">No hay tutores legales o contactos registrados para este alumno.</p>
                        )}
                    </div>
                </div>
                <div className="w-full xl:col-span-1 space-y-6">
                     <div className="bg-white shadow-md rounded-lg p-4">
                        <h3 className="text-lg font-bold text-gray-800 mb-4 text-orange-600 flex items-center">
                            <ArrowRightLeftIcon className="w-5 h-5 mr-2"/> Registro de Salidas y Entradas
                        </h3>
                        <div className="max-h-64 overflow-y-auto pr-2 space-y-2 text-sm">
                            {studentEntryExitRecords.length > 0 ? (
                                studentEntryExitRecords.map(record => (
                                    <div key={record.id} className="p-2 bg-gray-50 rounded-md group hover:bg-gray-100 transition-colors">
                                        <div className="flex justify-between items-start">
                                            <div className="flex-1">
                                                <p className="font-semibold">{record.date} - <span className={record.type === 'Salida Anticipada' ? 'text-red-600' : 'text-blue-600'}>{record.type}</span></p>
                                                <p className="text-gray-600 break-words text-xs">{record.reason}</p>
                                            </div>
                                            <button 
                                                onClick={() => handleDeleteRecord(record.id)} 
                                                className="ml-2 text-gray-400 hover:text-red-600 opacity-0 group-hover:opacity-100 transition-opacity"
                                                title="Anular Registro"
                                            >
                                                <TrashIcon className="w-4 h-4" />
                                            </button>
                                        </div>
                                    </div>
                                ))
                            ) : (
                                <p className="text-sm text-gray-500 italic text-center">No hay registros de salidas o entradas.</p>
                            )}
                        </div>
                    </div>

                    <div className="bg-white shadow-md rounded-lg p-4 sticky top-4">
                        <h3 className="text-lg font-bold text-gray-800 mb-4">Historial y Anotaciones</h3>
                        <div className="relative max-h-96 overflow-y-auto pr-2">
                            {timelineEvents.length > 0 ? timelineEvents.map((event, index) => (
                                <div key={index} className="flex gap-4 pb-6">
                                    <div className="relative"><TimelineIcon type={event.type} />{index < timelineEvents.length - 1 && <div className="absolute top-8 left-1/2 -translate-x-1/2 w-0.5 h-full bg-gray-200"></div>}</div>
                                    <div><p className="text-xs text-gray-500">{event.date.toLocaleDateString('es-ES')}{event.serviceName && ` - ${event.serviceName}`}</p><p className="font-bold text-sm">{event.title}</p><p className="text-sm text-gray-600">{event.content}</p></div>
                                </div>
                            )) : <p className="text-sm text-gray-500 text-center py-4">No hay eventos en el historial.</p>}
                        </div>
                    </div>
                </div>
            </div>
        )}
        
        {activeTab === 'academico' && (
             <div className="space-y-8">
                {/* Resumen del Módulo Principal (PC) with Medias Ponderadas & FEM */}
                {(() => {
                    const pcRule = gradingRules?.pc || DEFAULT_MODULE_GRADING_RULE;
                    const periodEvals = evaluateStudentPcPeriods(
                        allAcademicGrades[student.id],
                        allCalculatedGrades[student.id],
                        student.id,
                        instrumentGrades,
                        pcInstrumentosEvaluacion,
                        pcRule
                    );
                    const periodAverages: Record<string, number | null> = {
                        t1: periodEvals.t1?.roundedAverage ?? null,
                        t2: periodEvals.t2?.roundedAverage ?? null,
                        t3: periodEvals.t3?.roundedAverage ?? null,
                        rec: periodEvals.rec?.roundedAverage ?? null,
                    };
                    const femConfig = femConfigs[student.id];
                    const complete = calculateStudentPcGradeComplete(periodAverages, femConfig, pcFemSettings, pcRule, periodEvals);
                    
                    return (
                        <div className="bg-white shadow-md rounded-lg overflow-hidden border border-blue-100 p-6 space-y-6">
                            <div className="flex justify-between items-center border-b pb-3">
                                <h3 className="text-lg font-bold text-gray-800 flex items-center">
                                    <span className="w-2.5 h-5 bg-blue-600 rounded-sm mr-2 inline-block"></span>
                                    Módulo Principal (Productos Culinarios - PC) y Prácticas
                                </h3>
                                {complete.isFailedAcademic && (
                                    <span className="px-2 py-1 bg-red-100 text-red-700 font-bold text-[10px] uppercase rounded">
                                        {complete.blockedByMinGrade ? complete.statusText : 'PC Ordinario No Superado (Sin Acceso a FEM/FCT)'}
                                    </span>
                                )}
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                                <div className={`p-3 rounded-lg text-center border ${periodEvals.t1?.blockedByMinGrade ? 'bg-red-50 border-red-200' : 'bg-gray-50'}`}>
                                    <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">1º Trimestre (PC)</p>
                                    <p className={`text-xl font-black mt-1 ${periodAverages.t1 !== null && !periodEvals.t1?.isPassed ? 'text-red-600' : 'text-blue-600'}`}>
                                        {periodAverages.t1 !== null ? periodAverages.t1.toFixed(2) : '-'}
                                    </p>
                                    {periodEvals.t1?.blockedByMinGrade && (
                                        <p className="text-[11px] font-bold text-red-700 mt-1 leading-tight">{periodEvals.t1.statusText}</p>
                                    )}
                                </div>
                                <div className={`p-3 rounded-lg text-center border ${periodEvals.t2?.blockedByMinGrade ? 'bg-red-50 border-red-200' : 'bg-gray-50'}`}>
                                    <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">2º Trimestre (PC)</p>
                                    <p className={`text-xl font-black mt-1 ${periodAverages.t2 !== null && !periodEvals.t2?.isPassed ? 'text-red-600' : 'text-blue-600'}`}>
                                        {periodAverages.t2 !== null ? periodAverages.t2.toFixed(2) : '-'}
                                    </p>
                                    {periodEvals.t2?.blockedByMinGrade && (
                                        <p className="text-[11px] font-bold text-red-700 mt-1 leading-tight">{periodEvals.t2.statusText}</p>
                                    )}
                                </div>
                                <div className={`p-3 rounded-lg text-center border ${periodEvals.rec?.blockedByMinGrade ? 'bg-red-50 border-red-200' : 'bg-gray-50'}`}>
                                    <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-wider">Recuperación (REC)</p>
                                    <p className={`text-xl font-black mt-1 ${periodAverages.rec !== null && !periodEvals.rec?.isPassed ? 'text-red-600' : 'text-amber-600'}`}>
                                        {periodAverages.rec !== null ? periodAverages.rec.toFixed(2) : '-'}
                                    </p>
                                    {periodEvals.rec?.blockedByMinGrade && (
                                        <p className="text-[11px] font-bold text-red-700 mt-1 leading-tight">{periodEvals.rec.statusText}</p>
                                    )}
                                </div>
                                <div className="p-3 bg-purple-50/50 rounded-lg text-center border border-purple-100">
                                    <p className="text-[10px] font-semibold text-purple-600 uppercase tracking-wider">Prácticas (FEM / FCT)</p>
                                    <p className="text-xs font-extrabold mt-1 text-gray-800 truncate animate-pulse" title={complete.femLabel}>
                                        {complete.isFctActive ? 'FCT antigua' : complete.isFemActive && complete.femGrade !== null ? `FEM (${complete.femGrade.toFixed(2)})` : 'No aplica'}
                                    </p>
                                </div>
                            </div>

                            <div className="p-4 bg-sky-50 rounded-lg border border-sky-200 flex flex-col sm:flex-row justify-between items-center gap-4">
                                <div className="text-left">
                                    <h4 className="font-bold text-sky-900 text-sm">Resumen de Ponderación Final</h4>
                                    <p className="text-[11px] text-sky-800 mt-1">
                                        {complete.blockedByMinGrade ? (
                                            <span className="text-red-700 font-bold">
                                                {complete.statusText}. Al haber apartado(s) por debajo del mínimo ({pcRule.minGradeToPass.toFixed(2)}), el módulo figura como suspenso y no se suman las prácticas.
                                            </span>
                                        ) : complete.isFctActive ? (
                                            "Evaluación bajo plan extinguido: la parte de FCT no modifica nota final. Nota académica: 100%."
                                        ) : complete.isFemActive && !complete.isFailedAcademic ? (
                                            `Fórmula ponderada del curso: ${pcFemSettings.pcWeight}% Parte Académica (${complete.academicGrade?.toFixed(2)}) + ${pcFemSettings.femWeight}% Prácticas FEM (${complete.femGrade?.toFixed(2)}).`
                                        ) : complete.isFailedAcademic ? (
                                            "El alumno no ha superado la parte teórica/práctica (PC), por lo que no se le contabilizan las horas de prácticas."
                                        ) : (
                                            "Sin prácticas con nota configuradas. La calificación final equivale a la evaluación académica ordinaria al 100%."
                                        )}
                                    </p>
                                </div>
                                <div className={`p-3 shadow-sm border rounded-lg text-center min-w-[165px] ${complete.blockedByMinGrade ? 'bg-red-50 border-red-200' : 'bg-white'}`}>
                                    <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Calificación Final</p>
                                    <p className={`text-3xl font-black mt-1 ${complete.finalGrade !== null && (complete.finalGrade < 5 || complete.blockedByMinGrade) ? 'text-red-600' : 'text-emerald-600'}`}>
                                        {complete.finalGrade !== null ? complete.finalGrade.toFixed(2) : '-'}
                                    </p>
                                    {complete.blockedByMinGrade && (
                                        <p className="text-[10px] font-bold text-red-700 mt-1">{complete.statusText}</p>
                                    )}
                                </div>
                            </div>
                        </div>
                    );
                })()}

                <div className="bg-white shadow-md rounded-lg overflow-hidden">
                    <h3 className="text-lg font-bold text-gray-800 p-4 border-b">Resumen Integral de Calificaciones</h3>
                    <div className="overflow-x-auto p-4">
                        <h4 className="font-bold text-gray-700 mb-2">Exámenes (PC)</h4>
                        <table className="min-w-full text-sm text-center mb-6">
                             <thead className="bg-gray-50 text-xs text-gray-600 uppercase">
                                 <tr>
                                     <th>Examen</th>
                                     <th>Nota</th>
                                     <th>Rec 1</th>
                                     <th>Rec 2</th>
                                     <th>Nota Final</th>
                                 </tr>
                             </thead>
                             <tbody className="[&>tr:nth-child(even)]:bg-gray-50">
                                     {renderExamsForTrimester('t1', '1º Trimestre')}
                                     {renderExamsForTrimester('t2', '2º Trimestre')}
                                     {renderExamsForTrimester('t3', '3º Trimestre')}
                                     {(() => {
                                        const t1Grades = examsByTrimester.t1.map(a => getExamFinalGrade(student.id, a.id)).filter(g => g !== null) as number[];
                                        const t1Avg = t1Grades.length > 0 ? t1Grades.reduce((sum, val) => sum + val, 0) / t1Grades.length : null;

                                        const t2Grades = examsByTrimester.t2.map(a => getExamFinalGrade(student.id, a.id)).filter(g => g !== null) as number[];
                                        const t2Avg = t2Grades.length > 0 ? t2Grades.reduce((sum, val) => sum + val, 0) / t2Grades.length : null;

                                        const t3Grades = examsByTrimester.t3.map(a => getExamFinalGrade(student.id, a.id)).filter(g => g !== null) as number[];
                                        const t3Avg = t3Grades.length > 0 ? t3Grades.reduce((sum, val) => sum + val, 0) / t3Grades.length : null;

                                        const periodsWithGrades = [t1Avg, t2Avg, t3Avg].filter(g => g !== null) as number[];
                                        const finalGrade = periodsWithGrades.length > 0 ? periodsWithGrades.reduce((a, b) => a + b, 0) / periodsWithGrades.length : null;
                                        return (
                                            <tr className="bg-gray-100 font-bold border-t">
                                                <td className="p-2 text-left">Nota Final</td>
                                                <td className="p-2 font-bold" colSpan={4}>{finalGrade !== null ? finalGrade.toFixed(2) : '-'}</td>
                                            </tr>
                                        );
                                     })()}
                             </tbody>
                        </table>

                         <h4 className="font-bold text-gray-700 mb-2 mt-4">Servicios (PC)</h4>
                         <table className="min-w-full text-sm text-center mb-6">
                             <thead className="bg-gray-50 text-xs text-gray-600 uppercase">
                                 <tr>
                                     <th className="p-2 text-left">Trimestre / Servicio</th>
                                     <th className="p-2">Nota</th>
                                     <th className="p-2"></th>
                                 </tr>
                             </thead>
                             <tbody className="[&>tr:nth-child(even)]:bg-gray-50">
                                {['t1', 't2', 't3'].map(pKey => {
                                    const trTitle = pKey === 't1' ? '1º Trimestre' : pKey === 't2' ? '2º Trimestre' : '3º Trimestre';
                                    const servicesInPeriod = studentServicesData.filter(s => s.service.trimester === pKey);
                                    const gradedServices = servicesInPeriod.map(s => s.studentGrade).filter(g => g !== null) as number[];
                                    const avg = gradedServices.length > 0 ? gradedServices.reduce((sum, s) => sum + s, 0) / gradedServices.length : null;
                                    const expandedKey = `academico-servicios-${pKey}`;
                                    const isExpanded = expandedAcademicRows.has(expandedKey);

                                    return (
                                        <React.Fragment key={pKey}>
                                            <tr className="bg-gray-100 font-bold border-t cursor-pointer" onClick={() => setExpandedAcademicRows(p => p.has(expandedKey) ? (p.delete(expandedKey), new Set(p)) : new Set(p.add(expandedKey)))}>
                                                <td className="p-2 text-left">{trTitle}</td>
                                                <td className="p-2 text-center font-bold">
                                                    {avg !== null ? (avg < 5 ? <span className="text-red-500">{avg.toFixed(2)}</span> : <span className="text-green-600">{avg.toFixed(2)}</span>) : '-'}
                                                </td>
                                                <td className="p-2 text-center">
                                                    {isExpanded ? <ChevronDownIcon className="w-4 h-4 mx-auto" /> : <ChevronRightIcon className="w-4 h-4 mx-auto" />}
                                                </td>
                                            </tr>
                                            {isExpanded && (
                                                servicesInPeriod.length > 0 ? (
                                                    servicesInPeriod.map(s => (
                                                        <tr key={s.service.id} className="bg-gray-50 text-xs">
                                                            <td className="p-2 pl-6 text-left">{s.service.name}</td>
                                                            <td className="p-2 font-medium">{s.isAbsent ? <span className="text-red-500 font-semibold">AUS</span> : s.studentGrade !== null ? (s.studentGrade < 5 ? <span className="text-red-500">{s.studentGrade.toFixed(2)}</span> : <span className="text-green-600">{s.studentGrade.toFixed(2)}</span>) : '-'}</td>
                                                            <td className="p-2"></td>
                                                        </tr>
                                                    ))
                                                ) : (
                                                    <tr className="bg-gray-50 text-xs">
                                                        <td colSpan={3} className="p-2 pl-6 text-left italic text-gray-400">No hay servicios registrados en este trimestre.</td>
                                                    </tr>
                                                )
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                             </tbody>
                         </table>

                         <h4 className="font-bold text-gray-700 mb-2">Exámenes Prácticos (PC)</h4>
                         <table className="min-w-full text-sm text-center">
                             <thead className="bg-gray-50 text-xs text-gray-600 uppercase">
                                 <tr>
                                     <th className="p-2 text-left">Trimestre / R.A. / Criterio</th>
                                     <th className="p-2">Nota / Calificación</th>
                                     <th className="p-2">Observaciones</th>
                                 </tr>
                             </thead>
                             <tbody className="[&>tr:nth-child(even)]:bg-gray-50">
                                {(['t1', 't2', 'rec', 't3'] as const).map(pKey => {
                                    const trTitle = { t1: '1º Trimestre', t2: '2º Trimestre', rec: 'Recuperación', t3: '3º Trimestre / Junio' }[pKey] || pKey;
                                    const practicalEval = allPracticalExamEvaluations.find(e => e.studentId === student.id && e.examPeriod === pKey);
                                    const finalScore = isValidPracticalExamEvaluation(practicalEval) ? (practicalEval?.finalScore ?? null) : null;
                                    const expandedKey = `academico-practicos-${pKey}`;
                                    const isExpanded = expandedAcademicRows.has(expandedKey);

                                    return (
                                        <React.Fragment key={pKey}>
                                            <tr className="bg-gray-100 font-bold border-t cursor-pointer" onClick={() => setExpandedAcademicRows(p => p.has(expandedKey) ? (p.delete(expandedKey), new Set(p)) : new Set(p.add(expandedKey)))}>
                                                <td className="p-2 text-left">{trTitle}</td>
                                                <td className="p-2 text-center font-bold">
                                                    {isEditing ? (
                                                        <input 
                                                            type="number"
                                                            value={finalScore ?? ''}
                                                            onChange={(e) => {
                                                                const val = parseFloat(e.target.value);
                                                                setPracticalExamEvaluations(prev => prev.map(ev => ev.studentId === student.id && ev.examPeriod === pKey ? {...ev, finalScore: isNaN(val) ? undefined : val, isDirectEntry: !isNaN(val)} : ev));
                                                            }}
                                                            className="w-16 p-1 border rounded text-center"
                                                        />
                                                    ) : (
                                                        finalScore !== null && finalScore !== undefined ? (finalScore < 5 ? <span className="text-red-500">{finalScore.toFixed(2)}</span> : <span className="text-green-600">{finalScore.toFixed(2)}</span>) : '-'
                                                    )}
                                                </td>
                                                <td className="p-2 text-center">
                                                    {isExpanded ? <ChevronDownIcon className="w-4 h-4 mx-auto" /> : <ChevronRightIcon className="w-4 h-4 mx-auto" />}
                                                </td>
                                            </tr>
                                            {isExpanded && (
                                                practicalEval ? (
                                                    PRACTICAL_EXAM_RUBRIC.map(ra => {
                                                        let raScoreSum = 0;
                                                        let criteriaCount = 0;
                                                        ra.criteria.forEach(criterion => {
                                                            const scoreInfo = practicalEval.scores?.[ra.id]?.[criterion.id];
                                                            if (scoreInfo && typeof scoreInfo.score === 'number') {
                                                                raScoreSum += scoreInfo.score;
                                                                criteriaCount++;
                                                            }
                                                        });
                                                        const raAvg = criteriaCount > 0 ? raScoreSum / criteriaCount : null;
                                                        const raRowKey = `ra-${pKey}-${ra.id}`;
                                                        const isRaExpanded = expandedAcademicRows.has(raRowKey);

                                                        return (
                                                            <React.Fragment key={ra.id}>
                                                                <tr className="bg-gray-50 text-xs border-b cursor-pointer hover:bg-gray-100" onClick={() => setExpandedAcademicRows(p => {
                                                                    const next = new Set(p);
                                                                    if (next.has(raRowKey)) next.delete(raRowKey);
                                                                    else next.add(raRowKey);
                                                                    return next;
                                                                })}>
                                                                    <td className="p-2 pl-6 text-left font-semibold text-gray-700 flex items-center">
                                                                        {isRaExpanded ? <ChevronDownIcon className="w-3 mx-1 font-bold text-blue-500" /> : <ChevronRightIcon className="w-3 mx-1 text-gray-400" />}
                                                                        {ra.name} ({(ra.weight * 100).toFixed(0)}%)
                                                                    </td>
                                                                    <td className="p-2 font-bold text-center">
                                                                        {raAvg !== null ? (raAvg < 5 ? <span className="text-red-500">{raAvg.toFixed(2)}</span> : <span className="text-green-600">{raAvg.toFixed(2)}</span>) : '-'}
                                                                    </td>
                                                                    <td className="p-2"></td>
                                                                </tr>
                                                                {isRaExpanded && ra.criteria.map(criterion => {
                                                                    const scoreInfo = practicalEval.scores?.[ra.id]?.[criterion.id];
                                                                    return (
                                                                        <tr key={criterion.id} className="bg-gray-100 text-[11px] leading-relaxed">
                                                                            <td className="p-2 pl-12 text-left text-gray-600 max-w-sm truncate" title={criterion.name}>
                                                                                {criterion.name}
                                                                            </td>
                                                                            <td className="p-2 text-center text-gray-700 font-medium">
                                                                                {isEditing ? (
                                                                                    <input 
                                                                                        type="number"
                                                                                        value={scoreInfo?.score ?? ''}
                                                                                        onChange={(e) => {
                                                                                            const score = parseFloat(e.target.value);
                                                                                            setPracticalExamEvaluations(prev => prev.map(ev => ev.studentId === student.id && ev.examPeriod === pKey ? {
                                                                                                ...ev,
                                                                                                scores: {
                                                                                                    ...ev.scores,
                                                                                                    [ra.id]: {
                                                                                                        ...ev.scores?.[ra.id],
                                                                                                        [criterion.id]: {...ev.scores?.[ra.id]?.[criterion.id], score: isNaN(score) ? null : score}
                                                                                                    }
                                                                                                }
                                                                                            } : ev));
                                                                                        }}
                                                                                        className="w-12 p-0.5 border rounded text-center"
                                                                                    />
                                                                                ) : (
                                                                                    scoreInfo?.score !== null && scoreInfo?.score !== undefined ? scoreInfo.score : '-'
                                                                                )}
                                                                            </td>
                                                                            <td className="p-2 text-left text-gray-500 max-w-xs truncate" title={scoreInfo?.notes}>
                                                                                {scoreInfo?.notes || ''}
                                                                            </td>
                                                                        </tr>
                                                                    );
                                                                })}
                                                            </React.Fragment>
                                                        );
                                                    })
                                                ) : (
                                                    <tr className="bg-gray-50 text-xs">
                                                        <td colSpan={3} className="p-2 pl-6 text-left italic text-gray-400">No hay examen práctico calificado en este trimestre.</td>
                                                    </tr>
                                                )
                                            )}
                                        </React.Fragment>
                                    );
                                })}
                             </tbody>
                         </table>

                             <table className="hidden">
                             <thead className="bg-gray-50 text-xs text-gray-600 uppercase">
                                 <tr>
                                     <th className="p-2 text-left">Categoría</th>
                                     <th className="p-2">Nota</th>
                                     <th className="p-2"></th>
                                 </tr>
                             </thead>
                             <tbody className="[&>tr:nth-child(even)]:bg-gray-50">
                                {['t1', 't2', 't3'].map(pKey => {
                                    const trTitle = pKey === 't1' ? '1º Trimestre' : pKey === 't2' ? '2º Trimestre' : '3º Trimestre';
                                    const expandedKey = `academico-period-${pKey}`;
                                    const isExpanded = expandedAcademicRows.has(expandedKey);
                                    return (
                                        <React.Fragment key={pKey}>
                                            <tr className="bg-gray-100 font-bold border-t cursor-pointer" onClick={() => setExpandedAcademicRows(p => p.has(expandedKey) ? (p.delete(expandedKey), new Set(p)) : new Set(p.add(expandedKey)))}>
                                                <td className="p-2 text-left">{trTitle}</td>
                                                <td className="p-2 text-center" colSpan={2}>
                                                    {isExpanded ? <ChevronDownIcon className="w-4 h-4 mx-auto" /> : <ChevronRightIcon className="w-4 h-4 mx-auto" />}
                                                </td>
                                            </tr>
                                            {isExpanded && (
                                                <>
                                                    {/* Servicios Section */}
                                                    {(() => {
                                                        const servicesInPeriod = studentServicesData.filter(s => s.service.trimester === pKey);
                                                        if (servicesInPeriod.length === 0) return null;
                                                        const gradedServices = servicesInPeriod.map(s => s.studentGrade).filter(g => g !== null) as number[];
                                                         const avg = gradedServices.length > 0 ? gradedServices.reduce((sum, s) => sum + s, 0) / gradedServices.length : null;
                                                        const servKey = `servicios-${pKey}`;
                                                        const isServExpanded = expandedAcademicRows.has(servKey);
                                                        return (
                                                            <React.Fragment key={servKey}>
                                                                <tr className="border-b cursor-pointer hover:bg-gray-100" onClick={() => setExpandedAcademicRows(p => p.has(servKey) ? (p.delete(servKey), new Set(p)) : new Set(p.add(servKey)))}>
                                                                    <td className="p-2 pl-6 text-left">Servicios</td>
                                                                    <td className="p-2 font-bold">{avg !== null ? (avg < 5 ? <span className="text-red-500">{avg.toFixed(2)}</span> : <span className="text-green-600">{avg.toFixed(2)}</span>) : '-'}</td>
                                                                    <td className="p-2">{isServExpanded ? <ChevronDownIcon className="w-4 h-4 mx-auto" /> : <ChevronRightIcon className="w-4 h-4 mx-auto" />}</td>
                                                                </tr>
                                                                {isServExpanded && servicesInPeriod.map(s => (
                                                                    <tr key={s.service.id} className="bg-gray-50 text-xs">
                                                                        <td className="p-2 pl-12 text-left">{s.service.name}</td>
                                                                        <td className="p-2 font-medium">{s.isAbsent ? <span className="text-red-500 font-semibold">AUS</span> : s.studentGrade !== null ? (s.studentGrade < 5 ? <span className="text-red-500">{s.studentGrade.toFixed(2)}</span> : <span className="text-green-600">{s.studentGrade.toFixed(2)}</span>) : '-'}</td>
                                                                        <td className="p-2"></td>
                                                                    </tr>
                                                                ))}
                                                            </React.Fragment>
                                                        )
                                                    })()}
                                                    {/* Ex. Práctico Section */}
                                                     {(() => {
                                                         const practicalEval = allPracticalExamEvaluations.find(e => e.studentId === student.id && e.examPeriod === pKey);
                                                         const finalScore = practicalEval?.finalScore ?? null;
                                                         
                                                         const pracKey = `practico-${pKey}`;
                                                         const isPracExpanded = expandedAcademicRows.has(pracKey);
                                                         return (
                                                             <React.Fragment key={pracKey}>
                                                                 <tr className="border-b cursor-pointer hover:bg-gray-100" onClick={() => setExpandedAcademicRows(p => {
                                                                     const next = new Set(p);
                                                                     if (next.has(pracKey)) next.delete(pracKey);
                                                                     else next.add(pracKey);
                                                                     return next;
                                                                 })}>
                                                                     <td className="p-2 pl-6 text-left">Ex. Práctico</td>
                                                                     <td className="p-2 font-bold">{finalScore !== null && finalScore !== undefined ? (finalScore < 5 ? <span className="text-red-500">{finalScore.toFixed(2)}</span> : <span className="text-green-600">{finalScore.toFixed(2)}</span>) : '-'}</td>
                                                                     <td className="p-2">{isPracExpanded ? <ChevronDownIcon className="w-4 h-4 mx-auto" /> : <ChevronRightIcon className="w-4 h-4 mx-auto" />}</td>
                                                                 </tr>
                                                                 {isPracExpanded && (
                                                                     <>
                                                                         {practicalEval ? (
                                                                             PRACTICAL_EXAM_RUBRIC.map(ra => {
                                                                                 let raScoreSum = 0;
                                                                                 let criteriaCount = 0;
                                                                                 ra.criteria.forEach(criterion => {
                                                                                     const scoreInfo = practicalEval.scores?.[ra.id]?.[criterion.id];
                                                                                     if (scoreInfo && typeof scoreInfo.score === 'number') {
                                                                                         raScoreSum += scoreInfo.score;
                                                                                         criteriaCount++;
                                                                                     }
                                                                                 });
                                                                                 const raAvg = criteriaCount > 0 ? raScoreSum / criteriaCount : null;
                                                                                 const raRowKey = `ra-${pKey}-${ra.id}`;
                                                                                 const isRaExpanded = expandedAcademicRows.has(raRowKey);

                                                                                 return (
                                                                                     <React.Fragment key={ra.id}>
                                                                                         <tr className="bg-gray-50 text-xs border-b cursor-pointer hover:bg-gray-100" onClick={() => setExpandedAcademicRows(p => {
                                                                                             const next = new Set(p);
                                                                                             if (next.has(raRowKey)) next.delete(raRowKey);
                                                                                             else next.add(raRowKey);
                                                                                             return next;
                                                                                         })}>
                                                                                             <td className="p-2 pl-10 text-left font-semibold text-gray-700 flex items-center">
                                                                                                 {isRaExpanded ? <ChevronDownIcon className="w-3 mx-1 font-bold text-blue-500" /> : <ChevronRightIcon className="w-3 mx-1 text-gray-400" />}
                                                                                                 {ra.name} ({(ra.weight * 100).toFixed(0)}%)
                                                                                             </td>
                                                                                             <td className="p-2 font-bold text-center">
                                                                                                 {raAvg !== null ? (raAvg < 5 ? <span className="text-red-500">{raAvg.toFixed(2)}</span> : <span className="text-green-600">{raAvg.toFixed(2)}</span>) : '-'}
                                                                                             </td>
                                                                                             <td className="p-2"></td>
                                                                                         </tr>
                                                                                         {isRaExpanded && ra.criteria.map(criterion => {
                                                                                             const scoreInfo = practicalEval.scores?.[ra.id]?.[criterion.id];
                                                                                             return (
                                                                                                 <tr key={criterion.id} className="bg-gray-100 text-[11px] leading-relaxed">
                                                                                                     <td className="p-2 pl-16 text-left text-gray-600 max-w-sm truncate" title={criterion.name}>
                                                                                                         {criterion.name}
                                                                                                     </td>
                                                                                                     <td className="p-2 text-center text-gray-700 font-medium">
                                                                                                         {scoreInfo?.score !== null && scoreInfo?.score !== undefined ? scoreInfo.score : '-'}
                                                                                                     </td>
                                                                                                     <td className="p-2 text-left text-gray-500 max-w-xs truncate" title={scoreInfo?.notes}>
                                                                                                         {scoreInfo?.notes || ''}
                                                                                                     </td>
                                                                                                 </tr>
                                                                                             );
                                                                                         })}
                                                                                     </React.Fragment>
                                                                                 );
                                                                             })
                                                                         ) : (
                                                                             <tr className="bg-gray-50 text-xs">
                                                                                 <td colSpan={3} className="p-2 pl-12 text-left italic text-gray-400">Rúbrica práctica vacía o examen no evaluado todavía.</td>
                                                                             </tr>
                                                                         )}
                                                                     </>
                                                                 )}
                                                             </React.Fragment>
                                                         )
                                                     })()}
                                                </>
                                            )}
                                        </React.Fragment>
                                    )
                                })}
                             </tbody>
                        </table>
                    </div>
                </div>
                 <div className="bg-white shadow-md rounded-lg overflow-hidden">
                    <h3 className="text-lg font-bold text-gray-800 p-4 border-b">Resumen de Otros Módulos</h3>
                     <div className="overflow-x-auto">
                           <table className="min-w-full text-sm text-center">
                                <thead className="bg-gray-50 text-xs text-gray-600 uppercase"><tr><th className="px-4 py-3 text-left">Módulo</th><th>T1</th><th>T2</th><th>T3</th><th>REC</th><th className="px-4 py-3">Media Final</th><th className="px-4 py-3 text-left">Estado</th></tr></thead>
                                <tbody className="[&>tr:nth-child(even)]:bg-gray-50">
                                    {COURSE_MODULES.map(mod => {
                                        const isConvalidated = allCourseGrades[student.id]?.[mod.name]?.isConvalidated;
                                        const recVal = allCourseGrades[student.id]?.[mod.name]?.rec ?? null;

                                        let t1Val: number | null = null;
                                        let t2Val: number | null = null;
                                        let t3Val: number | null = null;
                                        let finalVal: number | null = null;
                                        let t1Failed = false;
                                        let t2Failed = false;
                                        let t3Failed = false;
                                        let finalPassed = false;
                                        let finalBlocked = false;
                                        let statusText = '-';
                                        let calculated = false;

                                        if (mod.name === 'Optativa' || mod.name === 'Proyecto') {
                                            const modRule = mod.name === 'Optativa'
                                                ? (gradingRules?.optativa || DEFAULT_MODULE_GRADING_RULE)
                                                : (gradingRules?.proyecto || DEFAULT_MODULE_GRADING_RULE);
                                            const modEval = evaluateModularGrades(
                                                student.id,
                                                instrumentGrades,
                                                mod.name === 'Optativa' ? optativaInstrumentosEvaluacion : proyectoInstrumentosEvaluacion,
                                                allCalculatedGrades[student.id],
                                                modRule,
                                                mod.name === 'Proyecto'
                                                    ? { proyectoGroups, proyectoEvaluations, courseGrades: allCourseGrades }
                                                    : undefined
                                            );
                                            calculated = true;
                                            if (mod.name === 'Optativa') {
                                                const storedOpt = allCourseGrades[student.id]?.['Optativa'] || allCourseGrades[student.id]?.['optativa'] || allCourseGrades[student.id]?.['Optativo'] || {};
                                                t1Val = modEval.t1 ?? applyGradeRounding(getNumericValue(storedOpt.t1), modRule.roundingMode);
                                                t2Val = modEval.t2 ?? applyGradeRounding(getNumericValue(storedOpt.t2), modRule.roundingMode);
                                                t3Val = modEval.t3 ?? applyGradeRounding(getNumericValue(storedOpt.t3), modRule.roundingMode);
                                            } else {
                                                const proyAnalytics = calculateProyectoStudentAnalytics(student.id, proyectoGroups, proyectoEvaluations, allCourseGrades);
                                                const storedProy = allCourseGrades[student.id]?.['Proyecto'] || allCourseGrades[student.id]?.['proyecto'] || {};
                                                t1Val = modEval.t1 ?? applyGradeRounding(getNumericValue(storedProy.t1), modRule.roundingMode);
                                                t2Val = modEval.t2 ?? applyGradeRounding(getNumericValue(storedProy.t2), modRule.roundingMode);
                                                t3Val = applyGradeRounding(proyAnalytics.finalGrade ?? null, modRule.roundingMode) ?? modEval.t3 ?? applyGradeRounding(getNumericValue(storedProy.t3), modRule.roundingMode);
                                            }

                                            t1Failed = t1Val !== null && (modEval.t1 !== null ? !modEval.periods.t1.isPassed : t1Val < 5);
                                            t2Failed = t2Val !== null && (modEval.t2 !== null ? !modEval.periods.t2.isPassed : t2Val < 5);
                                            t3Failed = t3Val !== null && (modEval.t3 !== null ? !modEval.periods.t3.isPassed : t3Val < 5);

                                            if (recVal !== null && !isNaN(recVal)) {
                                                finalVal = applyGradeRounding(recVal, modRule.roundingMode);
                                                finalPassed = finalVal !== null && finalVal >= 5;
                                                statusText = finalPassed ? 'Aprobado (Rec.)' : 'Suspenso';
                                            } else {
                                                const valid = [t1Val, t2Val, mod.trimesters === 3 ? t3Val : null].filter((g): g is number => g !== null && !isNaN(g));
                                                finalVal = modEval.final ?? (valid.length > 0 ? applyGradeRounding(valid.reduce((a, b) => a + b, 0) / valid.length, modRule.roundingMode) : null);
                                                finalBlocked = modEval.periods.final.blockedByMinGrade;
                                                finalPassed = finalVal !== null && finalVal >= 5 && !finalBlocked;
                                                statusText = modEval.final !== null ? modEval.periods.final.statusText : (finalVal === null ? '-' : finalPassed ? 'Aprobado' : 'Suspenso');
                                            }
                                        } else {
                                            const stored = allCourseGrades[student.id]?.[mod.name] || {};
                                            t1Val = stored.t1 ?? null;
                                            t2Val = stored.t2 ?? null;
                                            t3Val = stored.t3 ?? null;
                                            const summary = evaluateCourseModuleSummary(t1Val, t2Val, mod.trimesters === 3 ? t3Val : null, recVal, DEFAULT_MODULE_GRADING_RULE);
                                            finalVal = summary.roundedAverage;
                                            finalBlocked = summary.blockedByMinGrade;
                                            finalPassed = summary.isPassed;
                                            statusText = summary.statusText;
                                            t1Failed = t1Val !== null && t1Val < 5;
                                            t2Failed = t2Val !== null && t2Val < 5;
                                            t3Failed = t3Val !== null && t3Val < 5;
                                        }

                                        return (
                                            <tr key={mod.name}>
                                                <td className="px-4 py-2 text-left font-medium">{mod.name}</td>
                                                {isConvalidated ? (
                                                    <td colSpan={6} className="text-center font-bold text-green-600 bg-green-50">CONVALIDADA</td>
                                                ) : (
                                                    <>
                                                        <td className={calculated ? "bg-gray-50 font-medium" : ""}>{t1Val !== null ? <span className={t1Failed ? 'text-red-600 font-bold' : 'text-green-600'}>{t1Val.toFixed(2)}</span> : '-'}</td>
                                                        <td className={calculated ? "bg-gray-50 font-medium" : ""}>{t2Val !== null ? <span className={t2Failed ? 'text-red-600 font-bold' : 'text-green-600'}>{t2Val.toFixed(2)}</span> : '-'}</td>
                                                        <td className={calculated ? "bg-gray-50 font-medium" : ""}>{mod.trimesters === 3 ? (t3Val !== null ? <span className={t3Failed ? 'text-red-600 font-bold' : 'text-green-600'}>{t3Val.toFixed(2)}</span> : '-') : <span className="text-gray-400">N/A</span>}</td>
                                                        <td>{recVal !== null ? <span className={recVal < 5 ? 'text-red-500' : 'text-green-600'}>{recVal.toFixed(2)}</span> : '-'}</td>
                                                        <td className={`font-bold ${finalVal !== null ? (!finalPassed ? 'text-red-600 bg-red-50' : 'text-green-600') : ''}`}>{finalVal?.toFixed(2) ?? '-'}</td>
                                                        <td className={`px-4 py-2 text-left text-xs ${finalVal === null ? 'text-gray-400' : finalBlocked ? 'text-red-700 font-bold bg-red-50' : !finalPassed ? 'text-red-600 font-semibold' : 'text-emerald-700 font-semibold'}`}>{finalVal !== null ? statusText : '-'}</td>
                                                    </>
                                                )}
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                </div>
            </div>
        )}

        {activeTab === 'ra' && (
             <div className="space-y-6">
                <div className="p-4 bg-white rounded-lg shadow-sm border border-gray-200 flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h3 className="text-base font-bold text-gray-800">Resultados de Aprendizaje por Módulo</h3>
                        <p className="text-xs text-gray-500">Progreso detallado y ponderación en los tres módulos profesionales</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        {[
                            { key: 'all' as const, label: 'Todos los Módulos (3)' },
                            { key: 'pc' as const, label: 'Productos Culinarios' },
                            { key: 'optativa' as const, label: 'Optativa' },
                            { key: 'proyecto' as const, label: 'Proyecto Intermodular' },
                        ].map(pill => (
                            <button
                                key={pill.key}
                                type="button"
                                onClick={() => setModuleFilterForRA(pill.key)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition border ${
                                    moduleFilterForRA === pill.key
                                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                                }`}
                            >
                                {pill.label}
                            </button>
                        ))}
                    </div>
                </div>

                {raModulesList
                    .filter(mod => moduleFilterForRA === 'all' || moduleFilterForRA === mod.key)
                    .map(mod => {
                        const isConvalidated = isStudentConvalidated(student.id, mod.key);
                        const raResults = mod.ras.map(ra => ({
                            ra,
                            ...calculateRAGrade(
                                ra,
                                student.id,
                                mod.key,
                                mod.criterios,
                                allAcademicGrades,
                                instrumentGrades,
                                allCalculatedGrades,
                                analyticsExtra
                            ),
                        }));
                        const gradedRAs = raResults.filter(r => r.grade !== null) as { ra: ResultadoAprendizaje; grade: number; ponderacionTotal: number; maxPonderacion: number }[];
                        const moduleRAAvg = gradedRAs.length > 0
                            ? gradedRAs.reduce((sum, r) => sum + r.grade, 0) / gradedRAs.length
                            : null;

                        return (
                            <div key={mod.key} className={`bg-white rounded-xl shadow-sm border ${mod.borderClass} overflow-hidden`}>
                                <div className="px-5 py-4 bg-gray-50/80 border-b border-gray-200 flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-2.5">
                                        <span className={`w-2.5 h-6 rounded-sm ${mod.accentClass}`}></span>
                                        <div>
                                            <h4 className="font-bold text-gray-900 text-base">{mod.label}</h4>
                                            <p className="text-xs text-gray-500">
                                                RAs evaluados: <span className="font-semibold text-gray-700">{gradedRAs.length} / {mod.ras.length}</span>
                                            </p>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        {isConvalidated ? (
                                            <span className="px-3 py-1 rounded-full text-xs font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                                CONVALIDADO
                                            </span>
                                        ) : (
                                            <div className={`px-3 py-1 rounded-lg border text-xs font-bold ${mod.badgeClass}`}>
                                                Media RAs: {moduleRAAvg !== null ? moduleRAAvg.toFixed(2) : 'N/E'}
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {isConvalidated ? (
                                    <div className="p-6 text-center bg-emerald-50/40 text-emerald-800 text-sm font-semibold">
                                        Módulo convalidado para este alumno. No requiere evaluación de RAs.
                                    </div>
                                ) : mod.ras.length === 0 ? (
                                    <div className="p-6 text-center text-gray-400 text-sm">
                                        No hay Resultados de Aprendizaje configurados en este módulo.
                                    </div>
                                ) : (
                                    <div className="divide-y divide-gray-100">
                                        {raResults.map(({ ra, grade, ponderacionTotal, maxPonderacion }) => {
                                            const raKey = `${mod.key}:${ra.id}`;
                                            const isExpanded = expandedRAs.has(raKey);
                                            const pct = grade !== null ? Math.min(100, Math.max(0, (grade / 10) * 100)) : 0;
                                            const barColor = grade === null
                                                ? 'bg-gray-300'
                                                : grade < 5
                                                    ? 'bg-red-500'
                                                    : grade < 7
                                                        ? 'bg-yellow-400'
                                                        : 'bg-green-500';

                                            return (
                                                <div key={raKey} className="bg-white">
                                                    <div
                                                        className="p-4 cursor-pointer hover:bg-gray-50 transition-colors"
                                                        onClick={() => setExpandedRAs(prev => {
                                                            const next = new Set(prev);
                                                            if (next.has(raKey)) next.delete(raKey);
                                                            else next.add(raKey);
                                                            return next;
                                                        })}
                                                    >
                                                        <div className="flex items-start justify-between gap-4 mb-2.5">
                                                            <div className="flex items-start gap-2 min-w-0 flex-1">
                                                                {isExpanded
                                                                    ? <ChevronDownIcon className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
                                                                    : <ChevronRightIcon className="w-5 h-5 text-gray-400 flex-shrink-0 mt-0.5" />
                                                                }
                                                                <div className="min-w-0">
                                                                    <h5 className="font-bold text-gray-800 text-sm leading-snug">{ra.nombre}</h5>
                                                                    <p className="text-xs text-gray-500 mt-0.5">
                                                                        Ponderación evaluada: <span className="font-semibold text-gray-700">{ponderacionTotal}%</span> / {maxPonderacion}%
                                                                    </p>
                                                                </div>
                                                            </div>
                                                            <div className="text-right flex-shrink-0">
                                                                <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400 block">Nota RA</span>
                                                                <span className={`text-xl font-extrabold ${grade === null ? 'text-gray-400' : grade < 5 ? 'text-red-600' : 'text-green-600'}`}>
                                                                    {grade !== null ? grade.toFixed(2) : 'N/E'}
                                                                </span>
                                                            </div>
                                                        </div>

                                                        <div className="pl-7">
                                                            <div className="w-full bg-gray-200 rounded-full h-2.5 overflow-hidden">
                                                                <div
                                                                    className={`h-2.5 rounded-full transition-all duration-500 ${barColor}`}
                                                                    style={{ width: `${pct}%` }}
                                                                ></div>
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {isExpanded && (
                                                        <div className="border-t border-gray-100 bg-gray-50 p-4 pl-10">
                                                            <h6 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2.5">Desglose de Criterios</h6>
                                                            <div className="space-y-2.5">
                                                                {(ra.criteriosEvaluacion || []).map(cId => {
                                                                    const c = mod.criterios[cId];
                                                                    if (!c) return null;
                                                                    const cGrade = calculateCriterioGrade(
                                                                        c,
                                                                        student.id,
                                                                        mod.key,
                                                                        allAcademicGrades,
                                                                        instrumentGrades,
                                                                        allCalculatedGrades,
                                                                        analyticsExtra
                                                                    );
                                                                    const cPct = cGrade !== null ? Math.min(100, Math.max(0, (cGrade / 10) * 100)) : 0;
                                                                    const cBarColor = cGrade === null
                                                                        ? 'bg-gray-300'
                                                                        : cGrade < 5
                                                                            ? 'bg-red-500'
                                                                            : cGrade < 7
                                                                                ? 'bg-yellow-400'
                                                                                : 'bg-green-500';
                                                                    return (
                                                                        <div key={c.id} className="p-3 bg-white rounded-lg border border-gray-200">
                                                                            <div className="flex justify-between items-start gap-4 mb-1.5">
                                                                                <p className="text-xs sm:text-sm text-gray-800 font-medium">{c.descripcion}</p>
                                                                                <div className="text-right flex-shrink-0">
                                                                                    <p className="text-[11px] text-gray-500">Pond: {c.ponderacion}%</p>
                                                                                    <p className={`text-sm font-bold ${cGrade === null ? 'text-gray-400' : cGrade < 5 ? 'text-red-500' : 'text-green-600'}`}>
                                                                                        {cGrade !== null ? cGrade.toFixed(2) : 'N/E'}
                                                                                    </p>
                                                                                </div>
                                                                            </div>
                                                                            <div className="w-full bg-gray-200 rounded-full h-1.5 overflow-hidden">
                                                                                <div
                                                                                    className={`h-1.5 rounded-full transition-all duration-300 ${cBarColor}`}
                                                                                    style={{ width: `${cPct}%` }}
                                                                                ></div>
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        );
                    })}
            </div>
        )}

        {activeTab === 'servicios' && (
            <div className="bg-white shadow-md rounded-lg p-6 space-y-6">
                <h3 className="text-xl font-bold text-gray-800 flex items-center"><BarChartIcon className="w-6 h-6 mr-2 text-blue-500"/>Rendimiento en Servicios</h3>
                {studentServicesData && studentServicesData.length > 0 ? (
                    <>
                        <CombinedPerformanceChart data={studentServicesData.map(d => ({ name: d.service.name, studentGrade: d.studentGrade, classAverage: d.classAverage }))} />
                        <div className="overflow-x-auto">
                            <table className="min-w-full text-sm">
                                <thead className="bg-gray-100"><tr><th className="p-2 text-left">Servicio</th><th className="p-2">Fecha</th><th className="p-2">Grupo/Agrupación</th><th className="p-2">Nota Ind.</th><th className="p-2">Nota Grupal</th><th className="p-2">Nota Final</th><th className="p-2 text-left">Observaciones</th></tr></thead>
                                <tbody className="[&>tr:nth-child(even)]:bg-gray-50">
                                    {studentServicesData.map(data => (
                                        <tr key={data.service.id}>
                                            <td className="p-2 font-semibold">{data.service.name}</td>
                                            <td className="p-2 text-center">{new Date(data.service.date).toLocaleDateString('es-ES')}</td>
                                            <td className="p-2 text-center">{data.groupName}</td>
                                            <td className="p-2 text-center font-medium">{data.individualGrade !== null ? data.individualGrade.toFixed(2) : '-'}</td>
                                            <td className="p-2 text-center font-medium">{data.groupGrade !== null ? data.groupGrade.toFixed(2) : '-'}</td>
                                            <td className={`p-2 text-center font-bold ${data.studentGrade === null ? 'text-gray-400' : data.studentGrade < 5 ? 'text-red-600' : 'text-green-600'}`}>{data.studentGrade !== null ? data.studentGrade.toFixed(2) : '-'}</td>
                                            <td className="p-2 text-gray-600 max-w-xs truncate" title={data.observations}>{data.observations}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </>
                ) : <p className="text-center text-gray-500 py-8">El alumno no ha participado en ningún servicio evaluado todavía.</p>}
            </div>
        )}
    </div>
  );
};

export default FichaAlumno;
