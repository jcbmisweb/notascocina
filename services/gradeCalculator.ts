
import {
  StudentAcademicGrades,
  StudentCalculatedGrades,
  InstrumentGrades,
  InstrumentoEvaluacion,
  StudentFemConfig,
  PcFemSettings,
  PracticalExamEvaluation,
  ExamPeriod,
  RoundingMode,
  ModuleGradingRule,
  GradingRulesByModule,
  ProyectoGroup,
  ProyectoEvaluationsState,
  CourseGrades,
} from '../types';
import { ACADEMIC_EVALUATION_STRUCTURE } from '../data/constants';
import { calculateProyectoStudentAnalytics } from './academicAnalytics';

export const DEFAULT_MODULE_GRADING_RULE: ModuleGradingRule = {
  roundingMode: 'none',
  roundInstruments: false,
  requireMinGradeToPass: false,
  minGradeToPass: 5.0,
};

export const DEFAULT_GRADING_RULES: GradingRulesByModule = {
  pc: { ...DEFAULT_MODULE_GRADING_RULE },
  optativa: { ...DEFAULT_MODULE_GRADING_RULE },
  proyecto: { ...DEFAULT_MODULE_GRADING_RULE },
};

export interface FailedSectionInfo {
  key: string;
  label: string;
  grade: number;
  periodKey?: string;
}

export interface PeriodEvaluationResult {
  rawAverage: number | null;
  roundedAverage: number | null;
  isPassed: boolean;
  blockedByMinGrade: boolean;
  failedSections: FailedSectionInfo[];
  statusText: string;
}

export function applyGradeRounding(grade: number | null | undefined, mode: RoundingMode = 'none'): number | null {
  if (grade === null || grade === undefined || isNaN(grade)) return null;
  const clean = Math.round(grade * 10000) / 10000;
  const clamped = Math.max(0, Math.min(10, clean));

  switch (mode) {
    case 'standard':
      return Math.round(clamped);
    case 'standard_pass_only':
      return clamped < 5 ? Math.round(clamped * 100) / 100 : Math.round(clamped);
    case 'ceil':
      return Math.ceil(clamped);
    case 'floor':
      return Math.floor(clamped);
    case 'none':
    default:
      return Math.round(clamped * 100) / 100;
  }
}

export function formatRuleGrade(grade: number | null | undefined, mode: RoundingMode = 'none'): string {
  if (grade === null || grade === undefined || isNaN(grade)) return '-';
  const rounded = applyGradeRounding(grade, mode);
  if (rounded === null) return '-';
  if (mode !== 'none' && Number.isInteger(rounded)) {
    return `${rounded}.00`;
  }
  return rounded.toFixed(2);
}

const getMinThreshold = (rule?: ModuleGradingRule): number => {
  const val = rule?.minGradeToPass;
  return typeof val === 'number' && !isNaN(val) ? val : 5.0;
};

const buildStatusText = (
  roundedAverage: number | null,
  isPassed: boolean,
  blockedByMinGrade: boolean,
  failedSections: FailedSectionInfo[]
): string => {
  if (roundedAverage === null) return '-';
  if (blockedByMinGrade && failedSections.length > 0) {
    const details = failedSections.map(f => `${f.label} (${f.grade.toFixed(2)})`).join(', ');
    return `Suspenso por: ${details}`;
  }
  if (!isPassed) {
    if (failedSections.length > 0) {
      return `Suspenso (${failedSections.map(f => `${f.label}: ${f.grade.toFixed(2)}`).join(', ')})`;
    }
    return 'Suspenso';
  }
  return 'Aprobado';
};

const getNumericValue = (g: any): number | null => {
    if (g === null || g === undefined) return null;
    if (typeof g === 'number') return g;
    if (typeof g === 'object') {
        const normal = g.normal !== null && g.normal !== undefined ? parseFloat(String(g.normal)) : null;
        const rec1 = g.rec1 !== null && g.rec1 !== undefined ? parseFloat(String(g.rec1)) : null;
        const rec2 = g.rec2 !== null && g.rec2 !== undefined ? parseFloat(String(g.rec2)) : null;
        const validGrades = [normal, rec1, rec2].filter((v): v is number => v !== null && !isNaN(v));
        return validGrades.length > 0 ? Math.max(...validGrades) : null;
    }
    const parsed = parseFloat(String(g));
    return isNaN(parsed) ? null : parsed;
};

const isPcInstrumentRequired = (
  instrumentKey: string,
  pcInstrumentosEvaluacion?: Record<string, InstrumentoEvaluacion>
): boolean => {
  if (!pcInstrumentosEvaluacion) return true;
  const list = Object.values(pcInstrumentosEvaluacion);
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

export const evaluateStudentPcPeriods = (
  academicGrades: StudentAcademicGrades | undefined,
  calculatedGrades: StudentCalculatedGrades | undefined,
  studentId?: string,
  instrumentGrades?: InstrumentGrades,
  pcInstrumentosEvaluacion?: Record<string, InstrumentoEvaluacion>,
  rule: ModuleGradingRule = DEFAULT_MODULE_GRADING_RULE
): Record<string, PeriodEvaluationResult> => {
  const results: Record<string, PeriodEvaluationResult> = {};
  const minGrade = getMinThreshold(rule);

  if (!calculatedGrades) {
    ACADEMIC_EVALUATION_STRUCTURE.periods.forEach(period => {
      results[period.key] = {
        rawAverage: null,
        roundedAverage: null,
        isPassed: false,
        blockedByMinGrade: false,
        failedSections: [],
        statusText: '-',
      };
    });
    return results;
  }

  ACADEMIC_EVALUATION_STRUCTURE.periods.forEach(period => {
    let totalWeight = 0;
    let weightedSum = 0;
    let hasAnyGrade = false;
    const failedSections: FailedSectionInfo[] = [];

    period.instruments.forEach(instrument => {
      let grade: number | null = null;
      if (instrument.type === 'manual') {
        if (studentId && instrumentGrades && pcInstrumentosEvaluacion && (instrument.key === 'examen1' || instrument.key === 'examen2')) {
          const examInstrument = Object.values(pcInstrumentosEvaluacion).find(inst =>
            inst.nombre?.toLowerCase() === 'examen' || inst.id?.toLowerCase() === 'examen'
          );
          if (examInstrument) {
            const activitiesInPeriod = (examInstrument.activities || []).filter(a => a.trimester === period.key);
            const activityIndex = instrument.key === 'examen1' ? 0 : 1;
            const activity = activitiesInPeriod[activityIndex];
            if (activity) {
              const g = instrumentGrades[studentId]?.[activity.id];
              grade = getNumericValue(g);
            }
          }
        }

        if (grade === null) {
          const manualGrade = academicGrades?.[period.key]?.manualGrades?.[instrument.key];
          grade = (manualGrade === null || manualGrade === undefined) ? null : parseFloat(String(manualGrade));
        }
      } else {
        if (instrument.key === 'servicios') {
          const periodKey = period.key as 't1' | 't2' | 't3';
          grade = calculatedGrades.serviceAverages[periodKey] ?? null;
        } else {
          const examKeyMap: Record<string, keyof StudentCalculatedGrades['practicalExams']> = {
            'exPracticoT1': 't1', 'exPracticoT2': 't2', 'exPracticoT3': 't3', 'exPracticoRec': 'rec',
          };
          const examKey = examKeyMap[instrument.key];
          if (examKey) {
            grade = calculatedGrades.practicalExams[examKey] ?? null;
          }
        }
      }

      const effectiveGrade =
        grade !== null && !isNaN(grade)
          ? (rule.roundInstruments ? applyGradeRounding(grade, rule.roundingMode)! : grade)
          : null;

      if (effectiveGrade !== null && !isNaN(effectiveGrade)) {
        hasAnyGrade = true;
        if (
          rule.requireMinGradeToPass &&
          effectiveGrade < minGrade &&
          isPcInstrumentRequired(instrument.key, pcInstrumentosEvaluacion)
        ) {
          failedSections.push({
            key: instrument.key,
            label: instrument.name,
            grade: effectiveGrade,
            periodKey: period.key,
          });
        }
      }

      const gradeVal = (effectiveGrade !== null && !isNaN(effectiveGrade)) ? effectiveGrade : 0;
      weightedSum += gradeVal * instrument.weight;
      totalWeight += instrument.weight;
    });

    const rawAverage = hasAnyGrade && totalWeight > 0 ? parseFloat((weightedSum / totalWeight).toFixed(2)) : null;
    const roundedAverage = applyGradeRounding(rawAverage, rule.roundingMode);
    const hasAveragePass = roundedAverage !== null && roundedAverage >= 5;
    const isBlocked = Boolean(rule.requireMinGradeToPass && hasAveragePass && failedSections.length > 0);
    const isPassed = Boolean(hasAveragePass && (!rule.requireMinGradeToPass || failedSections.length === 0));

    results[period.key] = {
      rawAverage,
      roundedAverage,
      isPassed,
      blockedByMinGrade: isBlocked,
      failedSections,
      statusText: buildStatusText(roundedAverage, isPassed, isBlocked, failedSections),
    };
  });

  return results;
};

export const calculateStudentPeriodAverages = (
    academicGrades: StudentAcademicGrades | undefined,
    calculatedGrades: StudentCalculatedGrades | undefined,
    studentId?: string,
    instrumentGrades?: InstrumentGrades,
    pcInstrumentosEvaluacion?: Record<string, InstrumentoEvaluacion>,
    rule: ModuleGradingRule = DEFAULT_MODULE_GRADING_RULE
): Record<string, number | null> => {
    const evals = evaluateStudentPcPeriods(
      academicGrades,
      calculatedGrades,
      studentId,
      instrumentGrades,
      pcInstrumentosEvaluacion,
      rule
    );
    const results: Record<string, number | null> = {};
    Object.keys(evals).forEach(k => {
      results[k] = evals[k].roundedAverage;
    });
    return results;
};

/**
 * Evaluates Optativa / Proyecto modular grades per trimester & final, including rounding and minimum apartado checks.
 */
export const evaluateModularGrades = (
    studentId: string,
    instrumentGrades: InstrumentGrades,
    instrumentosEvaluacion: Record<string, InstrumentoEvaluacion>,
    calculatedGrades?: StudentCalculatedGrades,
    rule: ModuleGradingRule = DEFAULT_MODULE_GRADING_RULE,
    proyectoContext?: {
      proyectoGroups?: ProyectoGroup[];
      proyectoEvaluations?: ProyectoEvaluationsState;
      courseGrades?: CourseGrades;
    }
): {
    t1: number | null;
    t2: number | null;
    t3: number | null;
    final: number | null;
    periods: {
      t1: PeriodEvaluationResult;
      t2: PeriodEvaluationResult;
      t3: PeriodEvaluationResult;
      final: PeriodEvaluationResult;
    };
} => {
    const minGrade = getMinThreshold(rule);
    const grades: { t1: number[]; t2: number[]; t3: number[] } = { t1: [], t2: [], t3: [] };
    const failedByPeriod: { t1: FailedSectionInfo[]; t2: FailedSectionInfo[]; t3: FailedSectionInfo[] } = {
      t1: [],
      t2: [],
      t3: [],
    };
    const studentGrades = instrumentGrades[studentId] || {};

    const proyAnalytics = proyectoContext
      ? calculateProyectoStudentAnalytics(
          studentId,
          proyectoContext.proyectoGroups,
          proyectoContext.proyectoEvaluations,
          proyectoContext.courseGrades
        )
      : null;

    Object.values(instrumentosEvaluacion).forEach(instrument => {
        const name = instrument.nombre.toLowerCase();
        const isServicios = name.includes('servicio');
        const isPractico = name.includes('práctico') || name.includes('practico');
        const requiresMin = instrument.requiereMinimo !== false;

        const activities = instrument.activities || [];
        activities.forEach(activity => {
            let grade: number | null = null;

            if ((isServicios || isPractico) && calculatedGrades) {
                const period = activity.trimester as 't1' | 't2' | 't3';
                if (isServicios) {
                    grade = calculatedGrades.serviceAverages[period] ?? null;
                } else if (isPractico) {
                    grade = calculatedGrades.practicalExams[period as 't1' | 't2' | 't3' | 'rec'] ?? null;
                }
            } else {
                const rawGrade = studentGrades[activity.id];
                grade = getNumericValue(rawGrade);
                if (grade === null && proyAnalytics?.phaseGrades && proyAnalytics.phaseGrades[activity.id] !== undefined) {
                    grade = proyAnalytics.phaseGrades[activity.id] ?? null;
                }
            }

            if (grade !== null && grade !== undefined && !isNaN(grade)) {
                const effectiveGrade = rule.roundInstruments
                  ? applyGradeRounding(grade, rule.roundingMode)!
                  : grade;

                if (activity.trimester === 't1' || activity.trimester === 't2' || activity.trimester === 't3') {
                    grades[activity.trimester].push(effectiveGrade);
                    if (rule.requireMinGradeToPass && requiresMin && effectiveGrade < minGrade) {
                        failedByPeriod[activity.trimester].push({
                            key: activity.id,
                            label: activity.name,
                            grade: effectiveGrade,
                            periodKey: activity.trimester,
                        });
                    }
                }
            }
        });
    });

    const buildPeriod = (tr: 't1' | 't2' | 't3'): PeriodEvaluationResult => {
        const vals = grades[tr];
        const rawAverage = vals.length > 0 ? parseFloat((vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2)) : null;
        const roundedAverage = applyGradeRounding(rawAverage, rule.roundingMode);
        const failedSections = failedByPeriod[tr];
        const hasAvgPass = roundedAverage !== null && roundedAverage >= 5;
        const blockedByMinGrade = Boolean(rule.requireMinGradeToPass && hasAvgPass && failedSections.length > 0);
        const isPassed = Boolean(hasAvgPass && (!rule.requireMinGradeToPass || failedSections.length === 0));
        return {
            rawAverage,
            roundedAverage,
            isPassed,
            blockedByMinGrade,
            failedSections,
            statusText: buildStatusText(roundedAverage, isPassed, blockedByMinGrade, failedSections),
        };
    };

    const pT1 = buildPeriod('t1');
    const pT2 = buildPeriod('t2');
    const pT3 = buildPeriod('t3');

    const validTrimesterAverages = [pT1.roundedAverage, pT2.roundedAverage, pT3.roundedAverage].filter(
      (g): g is number => g !== null && !isNaN(g)
    );
    const rawFinal = validTrimesterAverages.length > 0
      ? parseFloat((validTrimesterAverages.reduce((a, b) => a + b, 0) / validTrimesterAverages.length).toFixed(2))
      : null;
    const roundedFinal = applyGradeRounding(rawFinal, rule.roundingMode);

    const allFailed: FailedSectionInfo[] = [
      ...pT1.failedSections.map(f => ({ ...f, label: `T1 ${f.label}` })),
      ...pT2.failedSections.map(f => ({ ...f, label: `T2 ${f.label}` })),
      ...pT3.failedSections.map(f => ({ ...f, label: `T3 ${f.label}` })),
    ];

    const hasFinalPass = roundedFinal !== null && roundedFinal >= 5;
    const blockedFinal = Boolean(rule.requireMinGradeToPass && hasFinalPass && allFailed.length > 0);
    const isFinalPassed = Boolean(hasFinalPass && (!rule.requireMinGradeToPass || allFailed.length === 0));

    return {
        t1: pT1.roundedAverage,
        t2: pT2.roundedAverage,
        t3: pT3.roundedAverage,
        final: roundedFinal,
        periods: {
          t1: pT1,
          t2: pT2,
          t3: pT3,
          final: {
            rawAverage: rawFinal,
            roundedAverage: roundedFinal,
            isPassed: isFinalPassed,
            blockedByMinGrade: blockedFinal,
            failedSections: allFailed,
            statusText: buildStatusText(roundedFinal, isFinalPassed, blockedFinal, allFailed),
          },
        },
    };
};

export const evaluateCourseModuleSummary = (
  t1: number | null,
  t2: number | null,
  t3: number | null,
  rec: number | null,
  rule: ModuleGradingRule = DEFAULT_MODULE_GRADING_RULE
): PeriodEvaluationResult => {
  const minGrade = getMinThreshold(rule);
  const trimesters: { key: string; label: string; val: number | null }[] = [
    { key: 't1', label: '1º Trim.', val: t1 },
    { key: 't2', label: '2º Trim.', val: t2 },
    { key: 't3', label: '3º Trim.', val: t3 },
  ];

  const valid = trimesters
    .map(t => (t.val !== null && !isNaN(t.val) ? (rule.roundInstruments ? applyGradeRounding(t.val, rule.roundingMode)! : t.val) : null))
    .filter((v): v is number => v !== null);

  const recVal = rec !== null && !isNaN(rec) ? applyGradeRounding(rec, rule.roundingMode) : null;
  const rawAvg = recVal !== null
    ? recVal
    : valid.length > 0
      ? parseFloat((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2))
      : null;

  const roundedAvg = applyGradeRounding(rawAvg, rule.roundingMode);
  const failedSections: FailedSectionInfo[] = [];

  if (recVal === null && rule.requireMinGradeToPass) {
    trimesters.forEach(t => {
      if (t.val !== null && !isNaN(t.val)) {
        const eff = rule.roundInstruments ? applyGradeRounding(t.val, rule.roundingMode)! : t.val;
        if (eff < minGrade) {
          failedSections.push({ key: t.key, label: t.label, grade: eff, periodKey: t.key });
        }
      }
    });
  }

  const hasPass = roundedAvg !== null && roundedAvg >= 5;
  const blocked = Boolean(rule.requireMinGradeToPass && hasPass && failedSections.length > 0);
  const isPassed = Boolean(hasPass && (!rule.requireMinGradeToPass || failedSections.length === 0));

  return {
    rawAverage: rawAvg,
    roundedAverage: roundedAvg,
    isPassed,
    blockedByMinGrade: blocked,
    failedSections,
    statusText: buildStatusText(roundedAvg, isPassed, blocked, failedSections),
  };
};

/**
 * Calculates grades for modules like 'Optativa' or 'Proyecto' based on instrument grades.
 * T1 = Average of all activities in t1
 * T2 = Average of all activities in t2
 * T3 = Average of all activities in t3
 * Final = Average of non-null trimester averages
 */
export const calculateModularGrades = (
    studentId: string,
    instrumentGrades: InstrumentGrades,
    instrumentosEvaluacion: Record<string, InstrumentoEvaluacion>,
    calculatedGrades?: StudentCalculatedGrades,
    rule: ModuleGradingRule = DEFAULT_MODULE_GRADING_RULE
): { t1: number | null, t2: number | null, t3: number | null, final: number | null } => {
    const res = evaluateModularGrades(studentId, instrumentGrades, instrumentosEvaluacion, calculatedGrades, rule);
    return {
        t1: res.t1,
        t2: res.t2,
        t3: res.t3,
        final: res.final,
    };
};

export function calculateStudentFemGrade(config: StudentFemConfig | undefined): {
  isActive: boolean;
  grade: number | null;
  label: string;
} {
  if (!config) {
    return { isActive: false, grade: null, label: 'Sin configurar' };
  }
  
  // Check if FCT is marked (either normal FCT or convalidated FCT)
  if (config.hasFct || (config.isConvalidated && config.convalidatedPart === 'fct')) {
    const isConvalidatedString = config.isConvalidated && config.convalidatedPart === 'fct'
      ? `Convalidada FCT (Nota: ${(config.convalidationGrade ?? 5.0).toFixed(1)})`
      : 'FCT';
    return {
      isActive: false,
      grade: config.isConvalidated && config.convalidatedPart === 'fct' ? (config.convalidationGrade ?? 5.0) : null,
      label: `${isConvalidatedString} (No modifica nota)`
    };
  }

  const getPartGrade = (part: 'fem1' | 'fem2') => {
    if (config.isConvalidated && config.convalidatedPart === part) {
      return config.convalidationGrade ?? 5.0;
    }
    if (part === 'fem1') return config.hasFem1 ? config.fem1Grade : null;
    if (part === 'fem2') return config.hasFem2 ? config.fem2Grade : null;
    return null;
  };

  const g1 = getPartGrade('fem1');
  const g2 = getPartGrade('fem2');

  // Case: Both parts active
  if (g1 !== null && g2 !== null) {
    return {
      isActive: true,
      grade: parseFloat(((g1 + g2) / 2).toFixed(2)),
      label: `FEM 1 (Nota: ${g1.toFixed(1)}) + FEM 2 (Nota: ${g2.toFixed(1)})`
    };
  }

  // Case: Only FEM 2 active
  if (g2 !== null) {
    return {
      isActive: true,
      grade: g2,
      label: `FEM 2 (Nota: ${g2.toFixed(1)})`
    };
  }

  // Case: Only FEM 1 active (done previous year, does not modify)
  if (g1 !== null) {
    return {
      isActive: false,
      grade: null,
      label: `FEM 1 anterior (No modifica)`
    };
  }

  // Case: Just general convalidation without specific parts
  if (config.isConvalidated && !config.convalidatedPart) {
    return {
      isActive: true,
      grade: config.convalidationGrade ?? 5.0,
      label: `Conconvalidada (Nota: ${(config.convalidationGrade ?? 5.0).toFixed(1)})`
    };
  }

  return { isActive: false, grade: null, label: 'Sin FEM' };
}

export function calculateStudentPcGradeComplete(
  periodAverages: Record<string, number | null>,
  femConfig: StudentFemConfig | undefined,
  settings: PcFemSettings = { pcWeight: 80, femWeight: 20, recEvaluates100Percent: true },
  rule: ModuleGradingRule = DEFAULT_MODULE_GRADING_RULE,
  periodEvaluations?: Record<string, PeriodEvaluationResult>
): {
  academicGrade: number | null; // Rounded grade of theoretical/practical parts
  rawAcademicGrade: number | null; // Unrounded academic average
  femGrade: number | null;     // Grade of the FCT/FEM part
  finalGrade: number | null;    // Blended final grade (rounded if configured)
  rawFinalGrade: number | null; // Unrounded blended final grade
  femLabel: string;             // Display description for status
  isFemActive: boolean;         // Whether FEM has modified the grade
  isFctActive: boolean;         // Whether FCT has bypassed FEM modification
  isFailedAcademic: boolean;    // Whether they did not pass academic part (N < 5 or blocked by failing apartado)
  blockedByMinGrade: boolean;   // Whether academic/final grade >= 5 yet blocked by a failing apartado
  failedSections: FailedSectionInfo[];
  statusText: string;
} {
  // 1. Calculate base academic grade (ordinary)
  const validTrimesters = [periodAverages.t1, periodAverages.t2].filter(g => g !== null && !isNaN(g)) as number[];
  const rawOrdinaryGrade = validTrimesters.length > 0
    ? parseFloat((validTrimesters.reduce((a, b) => a + b, 0) / validTrimesters.length).toFixed(2))
    : null;

  // 2. Determine recovery status and academic base
  const recGrade = periodAverages.rec !== null && !isNaN(periodAverages.rec) ? periodAverages.rec : null;
  
  let rawAcademicGrade = rawOrdinaryGrade;
  let isRecApplied = false;

  if (recGrade !== null) {
    rawAcademicGrade = recGrade;
    isRecApplied = true;
  }

  const academicGrade = applyGradeRounding(rawAcademicGrade, rule.roundingMode);

  // Collect failing sections when requireMinGradeToPass is active
  let failedSections: FailedSectionInfo[] = [];
  if (rule.requireMinGradeToPass && periodEvaluations) {
    if (isRecApplied) {
      failedSections = (periodEvaluations.rec?.failedSections || []).map(f => ({
        ...f,
        label: `REC ${f.label}`,
      }));
    } else {
      const t1Failed = (periodEvaluations.t1?.failedSections || []).map(f => ({
        ...f,
        label: `T1 ${f.label}`,
      }));
      const t2Failed = (periodEvaluations.t2?.failedSections || []).map(f => ({
        ...f,
        label: `T2 ${f.label}`,
      }));
      failedSections = [...t1Failed, ...t2Failed];
    }
  }

  const hasAcademicAveragePass = academicGrade !== null && academicGrade >= 5.0;
  const blockedByMinGrade = Boolean(rule.requireMinGradeToPass && hasAcademicAveragePass && failedSections.length > 0);
  const isFailedAcademic = academicGrade === null || academicGrade < 5.0 || blockedByMinGrade;

  // 3. Calculate FEM grade and details
  const { isActive: isFemActive, grade: femGrade, label: femLabel } = calculateStudentFemGrade(femConfig);
  const isFctActive = !!(femConfig?.hasFct || (femConfig?.isConvalidated && femConfig?.convalidatedPart === 'fct'));

  // 4. Calculate blended final grade
  let rawFinalGrade: number | null = null;
  if (academicGrade !== null) {
    if (isFemActive && femGrade !== null) {
      if (isFailedAcademic) {
        rawFinalGrade = academicGrade;
      } else {
        if (isRecApplied && settings.recEvaluates100Percent) {
          rawFinalGrade = academicGrade;
        } else {
          const pWeight = settings.pcWeight ?? 80;
          const fWeight = settings.femWeight ?? 20;
          rawFinalGrade = parseFloat(((academicGrade * pWeight / 100) + (femGrade * fWeight / 100)).toFixed(2));
        }
      }
    } else {
      rawFinalGrade = academicGrade;
    }
  }

  const finalGrade = applyGradeRounding(rawFinalGrade, rule.roundingMode);
  const isPassedFinal = finalGrade !== null && finalGrade >= 5.0 && !blockedByMinGrade;
  const statusText = buildStatusText(finalGrade, isPassedFinal, blockedByMinGrade, failedSections);

  return {
    academicGrade,
    rawAcademicGrade,
    femGrade,
    finalGrade,
    rawFinalGrade,
    femLabel,
    isFemActive,
    isFctActive,
    isFailedAcademic,
    blockedByMinGrade,
    failedSections,
    statusText,
  };
}

export function hasPracticalRubricScores(ev?: PracticalExamEvaluation | null): boolean {
  if (!ev?.scores) return false;
  return Object.values(ev.scores).some(sectionScores =>
    Object.values(sectionScores || {}).some(crit => crit && typeof crit.score === 'number' && !isNaN(crit.score))
  );
}

/**
 * Determines whether a stored PracticalExamEvaluation holds a real grade rather than
 * an accidentally saved empty rubric draft (scores: {}, !isDirectEntry, finalScore: 0).
 */
export function isValidPracticalExamEvaluation(ev?: PracticalExamEvaluation | null): boolean {
  if (!ev || typeof ev.finalScore !== 'number' || isNaN(ev.finalScore)) return false;
  if (ev.isDirectEntry) return true;
  if (hasPracticalRubricScores(ev)) return true;
  return ev.finalScore > 0;
}

const KNOWN_PRACTICAL_ACTIVITY_IDS: Record<ExamPeriod, string[]> = {
  t1: ['act_ep1', 'act-7'],
  t2: ['act_ep2', 'act-14'],
  t3: ['act_ep3'],
  rec: [],
};

/**
 * Resolves a student's practical exam score for a given period by checking:
 * 1. Valid practicalExamEvaluations (rubric or direct entry, ignoring empty 0.00 drafts)
 * 2. Instrument grades entered directly under PC "Ex. Practico" activities (e.g., act_ep1 / act_ep2)
 * 3. Legacy manualGrades in academicGrades (exPracticoT1 / exPracticoT2 / exPracticoT3 / exPracticoRec)
 */
export function resolvePracticalExamGrade(
  studentId: string,
  period: ExamPeriod,
  practicalExamEvaluations: PracticalExamEvaluation[] = [],
  instrumentGrades?: InstrumentGrades,
  pcInstrumentosEvaluacion?: Record<string, InstrumentoEvaluacion>,
  academicGradesForStudent?: StudentAcademicGrades
): number | null {
  const exam = practicalExamEvaluations.find(e => e.studentId === studentId && e.examPeriod === period);
  if (isValidPracticalExamEvaluation(exam)) {
    return exam!.finalScore!;
  }

  // Fallback 1: check instrumentGrades for PC practical exam activities in this trimester
  if (instrumentGrades?.[studentId]) {
    const candidateIds = new Set<string>(KNOWN_PRACTICAL_ACTIVITY_IDS[period] || []);
    if (pcInstrumentosEvaluacion) {
      Object.values(pcInstrumentosEvaluacion).forEach(inst => {
        const name = (inst.nombre || '').toLowerCase();
        if (name.includes('práctico') || name.includes('practico')) {
          (inst.activities || []).forEach(act => {
            if (act.trimester === period) {
              candidateIds.add(act.id);
            }
          });
        }
      });
    }

    const instScores: number[] = [];
    candidateIds.forEach(actId => {
      const val = getNumericValue(instrumentGrades[studentId]?.[actId]);
      if (val !== null) instScores.push(val);
    });

    if (instScores.length > 0) {
      const avg = instScores.reduce((a, b) => a + b, 0) / instScores.length;
      return parseFloat(avg.toFixed(2));
    }
  }

  // Fallback 2: check academicGrades manual fallback
  const manualKeyMap: Record<ExamPeriod, string> = {
    t1: 'exPracticoT1',
    t2: 'exPracticoT2',
    t3: 'exPracticoT3',
    rec: 'exPracticoRec',
  };
  const manualVal = academicGradesForStudent?.[period]?.manualGrades?.[manualKeyMap[period]];
  return getNumericValue(manualVal);
}
