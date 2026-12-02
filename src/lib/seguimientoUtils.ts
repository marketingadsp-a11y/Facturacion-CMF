import {
  AppSettings,
  AppUser,
  DisciplinarySituationType,
  FollowupRiskLevel,
  FollowupScaleValue,
  Student,
  StudentFollowup,
  Subject,
  TutoriaNeedType
} from '../types';
import {
  isStudentEnrolledInSubject,
  isSubjectApplicableToGrade
} from './evaluationUtils';

export type FollowupAreaKey = 'disciplinar' | 'academica' | 'emocionalSocial';

export interface FollowupScaleQuestionDef {
  area: FollowupAreaKey;
  key: string;
  label: string;
  /**
   * 'positive': 1 = Nivel bajo (alerta), 2 = Medio, 3 = Alto (óptimo)
   * 'alert': 1 = Nivel bajo (sin alerta), 2 = Medio (ocasional), 3 = Alto (foco de atención)
   */
  polarity: 'positive' | 'alert';
  adviceTopic: string;
}

export const FOLLOWUP_SCALE_LEGEND = [
  { value: 1 as FollowupScaleValue, short: 'Bajo', desc: '1– Nivel bajo: presenta dificultades frecuentes y requiere seguimiento.' },
  { value: 2 as FollowupScaleValue, short: 'Medio', desc: '2– Nivel medio: desempeño irregular o con aspectos por mejorar.' },
  { value: 3 as FollowupScaleValue, short: 'Alto', desc: '3– Nivel alto: desempeño constante y adecuado.' }
];

export const FOLLOWUP_ALERT_SCALE_LEGEND = [
  { value: 1 as FollowupScaleValue, short: 'Bajo', desc: '1– Nivel bajo: no se observa o presencia mínima.' },
  { value: 2 as FollowupScaleValue, short: 'Medio', desc: '2– Nivel medio: se presenta de forma ocasional; conviene observar.' },
  { value: 3 as FollowupScaleValue, short: 'Alto', desc: '3– Nivel alto: presencia notoria o frecuente (foco de atención).' }
];

export const DISCIPLINARY_SITUATION_OPTIONS: DisciplinarySituationType[] = [
  'No',
  'Sí, leve',
  'Sí, requiere seguimiento',
  'Sí, requiere intervención'
];

export const TUTORIA_NEED_OPTIONS: TutoriaNeedType[] = [
  'No',
  'Conviene observarlo',
  'Sí, requiere seguimiento con el tutor',
  'Sí, considero que conviene canalizarlo'
];

export const DISCIPLINAR_QUESTIONS: FollowupScaleQuestionDef[] = [
  {
    area: 'disciplinar',
    key: 'sigueIndicaciones',
    label: 'Sigue las indicaciones',
    polarity: 'positive',
    adviceTopic: 'instrucciones_disciplina'
  },
  {
    area: 'disciplinar',
    key: 'actitudAdecuada',
    label: 'Mantiene una actitud adecuada',
    polarity: 'positive',
    adviceTopic: 'actitud_aula'
  },
  {
    area: 'disciplinar',
    key: 'usoCorrectoCelular',
    label: 'Hace uso correcto del celular',
    polarity: 'positive',
    adviceTopic: 'uso_celular'
  },
  {
    area: 'disciplinar',
    key: 'evitaInterrumpir',
    label: 'Evita interrumpir las clases',
    polarity: 'positive',
    adviceTopic: 'interrupciones'
  },
  {
    area: 'disciplinar',
    key: 'responsabilizaAcciones',
    label: 'Se responsabiliza de sus acciones',
    polarity: 'positive',
    adviceTopic: 'responsabilidad'
  }
];

export const ACADEMICA_QUESTIONS: FollowupScaleQuestionDef[] = [
  {
    area: 'academica',
    key: 'asisteClase',
    label: 'Asiste a clase',
    polarity: 'positive',
    adviceTopic: 'asistencia'
  },
  {
    area: 'academica',
    key: 'participaActivamente',
    label: 'Participa activamente',
    polarity: 'positive',
    adviceTopic: 'participacion'
  },
  {
    area: 'academica',
    key: 'trabajoIndividual',
    label: 'Trabaja de manera individual',
    polarity: 'positive',
    adviceTopic: 'trabajo_individual'
  },
  {
    area: 'academica',
    key: 'trabajoEquipo',
    label: 'Trabaja en equipo',
    polarity: 'positive',
    adviceTopic: 'trabajo_equipo'
  },
  {
    area: 'academica',
    key: 'trabajosCalidad',
    label: 'Presenta trabajos de calidad',
    polarity: 'positive',
    adviceTopic: 'calidad_trabajos'
  },
  {
    area: 'academica',
    key: 'entregaTiempoForma',
    label: 'Entrega actividades en tiempo y forma',
    polarity: 'positive',
    adviceTopic: 'puntualidad_entregas'
  },
  {
    area: 'academica',
    key: 'comprendeIndicaciones',
    label: 'Comprende las indicaciones',
    polarity: 'positive',
    adviceTopic: 'comprension'
  },
  {
    area: 'academica',
    key: 'cumpleMateriales',
    label: 'Mantiene y cumple con sus materiales',
    polarity: 'positive',
    adviceTopic: 'materiales'
  },
  {
    area: 'academica',
    key: 'respetaNormasAula',
    label: 'Respeta las normas del aula',
    polarity: 'positive',
    adviceTopic: 'normas_aula'
  },
  {
    area: 'academica',
    key: 'respetaDocentesCompaneros',
    label: 'Respeta a docentes y compañeros',
    polarity: 'positive',
    adviceTopic: 'respeto_convivencia'
  }
];

export const EMOCIONAL_QUESTIONS: FollowupScaleQuestionDef[] = [
  {
    area: 'emocionalSocial',
    key: 'integradoGrupo',
    label: 'Se muestra integrado al grupo',
    polarity: 'positive',
    adviceTopic: 'integracion'
  },
  {
    area: 'emocionalSocial',
    key: 'relacionCompaneros',
    label: 'Se relaciona adecuadamente con sus compañeros',
    polarity: 'positive',
    adviceTopic: 'relacion_pares'
  },
  {
    area: 'emocionalSocial',
    key: 'dispuestoTrabajar',
    label: 'Participa y se muestra dispuesto a trabajar',
    polarity: 'positive',
    adviceTopic: 'disposicion'
  },
  {
    area: 'emocionalSocial',
    key: 'motivado',
    label: 'Se observa motivado',
    polarity: 'positive',
    adviceTopic: 'motivacion'
  },
  {
    area: 'emocionalSocial',
    key: 'tranquiloEstable',
    label: 'Se muestra tranquilo y estable durante la clase',
    polarity: 'positive',
    adviceTopic: 'estabilidad'
  },
  {
    area: 'emocionalSocial',
    key: 'cambiosComportamiento',
    label: 'Presenta cambios notorios respecto a su comportamiento habitual',
    polarity: 'alert',
    adviceTopic: 'cambios_conducta'
  },
  {
    area: 'emocionalSocial',
    key: 'aisladoDificultades',
    label: 'Se observa aislado o con dificultades de integración',
    polarity: 'alert',
    adviceTopic: 'aislamiento'
  },
  {
    area: 'emocionalSocial',
    key: 'situacionPersonal',
    label: 'Manifiesta alguna situación personal que afecta su desempeño',
    polarity: 'alert',
    adviceTopic: 'situacion_personal'
  }
];

export const ALL_FOLLOWUP_QUESTIONS: FollowupScaleQuestionDef[] = [
  ...DISCIPLINAR_QUESTIONS,
  ...ACADEMICA_QUESTIONS,
  ...EMOCIONAL_QUESTIONS
];

/**
 * Returns local calendar date formatted as YYYY-MM-DD
 */
export function getLocalTodayIsoDate(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Formats student full name consistently (Apellido Paterno Materno Nombre)
 */
export function formatStudentFullName(student: Pick<Student, 'name' | 'lastName' | 'motherLastName'>): string {
  return [student.lastName, student.motherLastName, student.name].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Formats numeric followup scale response (1–3) as human-readable form label.
 */
export function formatScaleResponseLabel(value: FollowupScaleValue): string {
  if (value === 1) return '1 - Bajo';
  if (value === 2) return '2 - Medio';
  return '3 - Alto';
}

/**
 * Determines whether Seguimiento module is enabled for the given educational level (defaults to true).
 */
export function isSeguimientoEnabledForLevel(settings: AppSettings | null, levelName?: string): boolean {
  if (!settings) return true;
  if (settings.teacherPortalFeatures?.seguimiento === false) return false;
  if (!levelName) return true;

  const normLevel = levelName.trim().toLowerCase();
  if (settings.levelEvaluationConfig) {
    const entry = Object.entries(settings.levelEvaluationConfig).find(
      ([k]) => k.trim().toLowerCase() === normLevel
    );
    if (entry && entry[1]?.enableSeguimiento !== undefined) {
      return Boolean(entry[1].enableSeguimiento);
    }
  }

  if (settings.seguimientoLevels !== undefined) {
    return settings.seguimientoLevels.some(l => l && l.trim().toLowerCase() === normLevel);
  }

  return true;
}

/**
 * Computes which students and subjects the current user/teacher is allowed to evaluate in Seguimiento.
 */
export function getTeacherSeguimientoScope(
  userProfile: AppUser | null,
  allStudents: Student[],
  subjects: Subject[],
  settings: AppSettings | null,
  currentCycleId: string
): {
  eligibleStudents: Student[];
  eligibleSubjects: Subject[];
  canSubjectApplyToStudent: (subject: Subject, student: Student) => boolean;
} {
  if (!userProfile) {
    return { eligibleStudents: [], eligibleSubjects: [], canSubjectApplyToStudent: () => false };
  }

  const isSuperAdmin =
    userProfile.role === 'Superadministrador' ||
    userProfile.email?.toLowerCase() === 'cramonmb@gmail.com';
  const restrictedLevels = isSuperAdmin ? [] : (userProfile.restrictedLevels || []);
  const restrictedGrades = isSuperAdmin ? [] : (userProfile.restrictedGrades || []);
  const restrictedGroups = isSuperAdmin ? [] : (userProfile.restrictedGroups || []);

  // Filter active students by cycle (preserving legacy docs without cycleId) and enabled Seguimiento levels
  const activeCycleStudents = allStudents.filter(st => {
    if (!isSeguimientoEnabledForLevel(settings, st.level)) return false;
    if (
      currentCycleId &&
      st.cycleId &&
      st.cycleId !== currentCycleId &&
      !(st.cycles && st.cycles.includes(currentCycleId))
    ) {
      return false;
    }
    if (
      restrictedLevels.length > 0 &&
      !restrictedLevels.some(r => r.trim().toLowerCase() === (st.level || '').trim().toLowerCase())
    ) {
      return false;
    }
    if (restrictedGrades.length > 0 && !restrictedGrades.includes(st.grade)) return false;
    if (restrictedGroups.length > 0 && !restrictedGroups.includes(st.group || '')) return false;
    return true;
  });

  const activeSubjects = subjects.filter(s => {
    if (!isSeguimientoEnabledForLevel(settings, s.level)) return false;
    if (
      restrictedLevels.length > 0 &&
      !restrictedLevels.some(r => r.trim().toLowerCase() === (s.level || '').trim().toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  const isSpecificTeacher =
    userProfile.role === 'Docente' &&
    (userProfile.teacherSubjectAccess === 'specific' ||
      (userProfile.teacherSubjectAccess !== 'all' &&
        Array.isArray(userProfile.assignedSubjects) &&
        userProfile.assignedSubjects.length > 0));

  const isDocente = userProfile.role === 'Docente';

  const matchesTeacherSubjectBase = (s: Subject): boolean => {
    if (!isSpecificTeacher) return true;
    const allowed = userProfile.assignedSubjects || [];
    const keyWithLevel = `${s.name}__${s.level}`;
    return allowed.some(
      a =>
        a === s.id ||
        a.toLowerCase().trim() === keyWithLevel.toLowerCase().trim() ||
        a.toLowerCase().trim() === (s.name || '').toLowerCase().trim()
    );
  };

  const canSpecificTeacherTeachSubjectInStudentGroup = (s: Subject, st: Student): boolean => {
    if (!s.level || !st.level) return false;
    if (s.level.trim().toLowerCase() !== st.level.trim().toLowerCase()) return false;
    if (!matchesTeacherSubjectBase(s)) return false;

    const keyWithLevel = `${s.name}__${s.level}`;
    const gradeList =
      userProfile.teacherSubjectGrades?.[keyWithLevel] ||
      userProfile.teacherSubjectGrades?.[s.name] ||
      userProfile.teacherSubjectGrades?.[s.id];

    if (gradeList && gradeList.length > 0 && !gradeList.includes('all')) {
      if (!gradeList.includes(st.grade)) return false;
    }

    const gradeGroupList =
      userProfile.teacherSubjectGroups?.[`${keyWithLevel}__${st.grade}`] ||
      userProfile.teacherSubjectGroups?.[`${s.name}__${st.grade}`] ||
      userProfile.teacherSubjectGroups?.[`${s.id}__${st.grade}`];

    const groupList =
      gradeGroupList && gradeGroupList.length > 0
        ? gradeGroupList
        : userProfile.teacherSubjectGroups?.[keyWithLevel] ||
          userProfile.teacherSubjectGroups?.[s.name] ||
          userProfile.teacherSubjectGroups?.[s.id];

    if (groupList && groupList.length > 0 && !groupList.includes('all')) {
      if (!groupList.includes(st.group || '')) return false;
    }

    return isStudentEnrolledInSubject(
      s,
      st.id,
      st.grade,
      st.group,
      undefined,
      userProfile.teacherSubjectGroups
    );
  };

  const canGeneralTeacherAccessStudent = (st: Student): boolean => {
    if (!isDocente) return true; // Admins / Control Escolar

    // Check teacherGradeGroups if configured
    if (userProfile.teacherGradeGroups && Object.keys(userProfile.teacherGradeGroups).length > 0) {
      const levelNorm = (st.level || '').trim().toLowerCase();
      if (
        userProfile.assignedLevels &&
        userProfile.assignedLevels.length > 0 &&
        !userProfile.assignedLevels.some(l => l.trim().toLowerCase() === levelNorm)
      ) {
        return false;
      }
      if (
        userProfile.assignedLevel &&
        (!userProfile.assignedLevels || userProfile.assignedLevels.length === 0) &&
        restrictedLevels.length === 0 &&
        userProfile.assignedLevel.trim().toLowerCase() !== levelNorm
      ) {
        return false;
      }
      const levelGradeKey = `${st.level}__${st.grade}`;
      const specificGroups =
        userProfile.teacherGradeGroups[levelGradeKey] || userProfile.teacherGradeGroups[st.grade];
      if (!specificGroups || !Array.isArray(specificGroups) || specificGroups.length === 0) {
        return false;
      }
      return specificGroups.includes('all') || specificGroups.includes(st.group || '');
    }

    // Single titular group fallback
    if (restrictedLevels.length === 0 && userProfile.assignedLevel) {
      if (userProfile.assignedLevel.trim().toLowerCase() !== (st.level || '').trim().toLowerCase()) {
        return false;
      }
    }
    if (restrictedGrades.length === 0 && userProfile.assignedGrade) {
      if (userProfile.assignedGrade !== st.grade) return false;
    }
    if (restrictedGroups.length === 0 && userProfile.assignedGroup) {
      if (userProfile.assignedGroup !== (st.group || '')) return false;
    }

    // If general teacher has neither assignedLevel/Grade/Group nor restricted arrays, prevent blind leak
    const hasAnyExplicitScope =
      Boolean(userProfile.assignedLevel) ||
      restrictedLevels.length > 0 ||
      restrictedGrades.length > 0 ||
      restrictedGroups.length > 0;
    return hasAnyExplicitScope;
  };

  const canSubjectApplyToStudent = (s: Subject, st: Student): boolean => {
    if (!s.level || !st.level) return false;
    if (s.level.trim().toLowerCase() !== st.level.trim().toLowerCase()) return false;
    if (!isSubjectApplicableToGrade(s, st.grade)) return false;

    if (isSpecificTeacher) {
      return canSpecificTeacherTeachSubjectInStudentGroup(s, st);
    }
    if (!canGeneralTeacherAccessStudent(st)) return false;
    return isStudentEnrolledInSubject(s, st.id, st.grade, st.group);
  };

  const eligibleStudents = activeCycleStudents
    .filter(st => {
      if (isSpecificTeacher) {
        return activeSubjects.some(s => canSpecificTeacherTeachSubjectInStudentGroup(s, st));
      }
      return canGeneralTeacherAccessStudent(st);
    })
    .sort((a, b) => formatStudentFullName(a).localeCompare(formatStudentFullName(b), 'es', { sensitivity: 'base' }));

  const eligibleSubjects = activeSubjects
    .filter(s => {
      if (isSpecificTeacher) {
        return matchesTeacherSubjectBase(s);
      }
      if (!isDocente) return true;
      return eligibleStudents.some(st => canSubjectApplyToStudent(s, st));
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }));

  return { eligibleStudents, eligibleSubjects, canSubjectApplyToStudent };
}

export interface AreaFlagItem {
  area: FollowupAreaKey;
  areaLabel: string;
  questionKey: string;
  questionLabel: string;
  rawValue: FollowupScaleValue;
  polarity: 'positive' | 'alert';
  severity: 'alta' | 'media';
  adviceTopic: string;
}

export interface FollowupMetrics {
  disciplinarScore: number; // 0-100
  academicaScore: number; // 0-100
  emocionalScore: number; // 0-100
  overallScore: number; // 0-100
  riskLevel: FollowupRiskLevel;
  criticalFlags: AreaFlagItem[];
  moderateFlags: AreaFlagItem[];
  strengths: Array<{ area: FollowupAreaKey; areaLabel: string; label: string }>;
}

const AREA_LABELS: Record<FollowupAreaKey, string> = {
  disciplinar: 'Área Disciplinar',
  academica: 'Área Académica',
  emocionalSocial: 'Área Emocional / Social'
};

function normalizeQuestionScore(raw: FollowupScaleValue, polarity: 'positive' | 'alert'): number {
  const clamped = Math.min(3, Math.max(1, Number(raw) || 2));
  const wellness = polarity === 'positive' ? clamped : 4 - clamped; // 1 -> worst, 3 -> best
  return ((wellness - 1) / 2) * 100; // 1 -> 0%, 2 -> 50%, 3 -> 100%
}

/**
 * Evaluates a single followup document into area scores, alerts, strengths and risk traffic light.
 */
export function calculateFollowupMetrics(followup: StudentFollowup): FollowupMetrics {
  const areaPercents: Record<FollowupAreaKey, number[]> = {
    disciplinar: [],
    academica: [],
    emocionalSocial: []
  };

  const criticalFlags: AreaFlagItem[] = [];
  const moderateFlags: AreaFlagItem[] = [];
  const strengths: Array<{ area: FollowupAreaKey; areaLabel: string; label: string }> = [];

  for (const q of ALL_FOLLOWUP_QUESTIONS) {
    const section = followup[q.area] as Record<string, any> | undefined;
    const rawVal = (section?.[q.key] ?? 2) as FollowupScaleValue;
    areaPercents[q.area].push(normalizeQuestionScore(rawVal, q.polarity));

    const isCritical = (q.polarity === 'positive' && rawVal === 1) || (q.polarity === 'alert' && rawVal === 3);
    const isModerate = rawVal === 2;
    const isStrength = (q.polarity === 'positive' && rawVal === 3) || (q.polarity === 'alert' && rawVal === 1);

    if (isCritical) {
      criticalFlags.push({
        area: q.area,
        areaLabel: AREA_LABELS[q.area],
        questionKey: q.key,
        questionLabel: q.label,
        rawValue: rawVal,
        polarity: q.polarity,
        severity: 'alta',
        adviceTopic: q.adviceTopic
      });
    } else if (isModerate) {
      moderateFlags.push({
        area: q.area,
        areaLabel: AREA_LABELS[q.area],
        questionKey: q.key,
        questionLabel: q.label,
        rawValue: rawVal,
        polarity: q.polarity,
        severity: 'media',
        adviceTopic: q.adviceTopic
      });
    } else if (isStrength) {
      strengths.push({
        area: q.area,
        areaLabel: AREA_LABELS[q.area],
        label:
          q.polarity === 'alert'
            ? `Sin foco de alerta en: ${q.label.toLowerCase()}`
            : q.label
      });
    }
  }

  const avg = (arr: number[]) =>
    arr.length > 0 ? Math.round(arr.reduce((a, b) => a + b, 0) / arr.length) : 100;

  let disciplinarScore = avg(areaPercents.disciplinar);
  const academicaScore = avg(areaPercents.academica);
  let emocionalScore = avg(areaPercents.emocionalSocial);

  // Factor explicit categorical escalations into area scores for realistic reflection
  const discSit = followup.disciplinar?.situacionDisciplinar;
  if (discSit === 'Sí, requiere intervención') disciplinarScore = Math.min(disciplinarScore, 35);
  else if (discSit === 'Sí, requiere seguimiento') disciplinarScore = Math.min(disciplinarScore, 60);
  else if (discSit === 'Sí, leve') disciplinarScore = Math.min(disciplinarScore, 80);

  const tutNeed = followup.emocionalSocial?.requiereTutoria;
  if (tutNeed === 'Sí, considero que conviene canalizarlo') emocionalScore = Math.min(emocionalScore, 35);
  else if (tutNeed === 'Sí, requiere seguimiento con el tutor') emocionalScore = Math.min(emocionalScore, 55);
  else if (tutNeed === 'Conviene observarlo') emocionalScore = Math.min(emocionalScore, 75);

  const overallScore = Math.round((disciplinarScore + academicaScore + emocionalScore) / 3);

  const hasUrgentEscalation =
    discSit === 'Sí, requiere intervención' ||
    tutNeed === 'Sí, considero que conviene canalizarlo' ||
    criticalFlags.length >= 3 ||
    overallScore < 55;

  const hasModerateEscalation =
    discSit === 'Sí, requiere seguimiento' ||
    discSit === 'Sí, leve' ||
    tutNeed === 'Sí, requiere seguimiento con el tutor' ||
    tutNeed === 'Conviene observarlo' ||
    criticalFlags.length >= 1 ||
    moderateFlags.length >= 4 ||
    overallScore < 75;

  const riskLevel: FollowupRiskLevel = hasUrgentEscalation
    ? 'alto'
    : hasModerateEscalation
      ? 'medio'
      : 'bajo';

  return {
    disciplinarScore,
    academicaScore,
    emocionalScore,
    overallScore,
    riskLevel,
    criticalFlags,
    moderateFlags,
    strengths
  };
}

export interface PedagogicalAdviceItem {
  id: string;
  priority: 'urgente' | 'recomendado' | 'preventivo';
  actor: 'Docente de Materia' | 'Tutoría / Orientación' | 'Prefectura / Disciplina' | 'Padres de Familia';
  title: string;
  description: string;
  triggeredBy: string[];
}

interface AdviceRule {
  topics: string[];
  actor: PedagogicalAdviceItem['actor'];
  title: string;
  urgentDescription: string;
  moderateDescription: string;
}

const PEDAGOGICAL_ADVICE_RULES: AdviceRule[] = [
  {
    topics: ['uso_celular'],
    actor: 'Prefectura / Disciplina',
    title: 'Controlar uso del celular en clase',
    urgentDescription:
      'Resguardar el celular al entrar al aula y notificar a Prefectura y familia si reincide.',
    moderateDescription:
      'Recordar la regla de celular guardado al inicio de cada clase.'
  },
  {
    topics: ['instrucciones_disciplina', 'actitud_aula', 'interrupciones', 'responsabilidad'],
    actor: 'Docente de Materia',
    title: 'Mejorar conducta y atención en aula',
    urgentDescription:
      'Ubicar al alumno cerca del docente, fijar metas semanales de conducta y avisar a Prefectura.',
    moderateDescription:
      'Dar retroalimentación breve en privado al cierre de la clase y reforzar acuerdos.'
  },
  {
    topics: ['asistencia'],
    actor: 'Prefectura / Disciplina',
    title: 'Revisar asistencias y puntualidad',
    urgentDescription:
      'Cruzar faltas con Prefectura y llamar a padres hoy para conocer el motivo.',
    moderateDescription:
      'Vigilar asistencia en los próximos 15 días y pedir justificantes.'
  },
  {
    topics: ['puntualidad_entregas', 'calidad_trabajos', 'materiales'],
    actor: 'Docente de Materia',
    title: 'Cumplir tareas, calidad y materiales',
    urgentDescription:
      'Definir calendario corto de entregas pendientes y avisar a padres para apoyo en casa.',
    moderateDescription:
      'Revisar material al iniciar sesión y recordar fechas límite de entrega.'
  },
  {
    topics: ['comprension', 'trabajo_individual', 'participacion'],
    actor: 'Docente de Materia',
    title: 'Apoyar comprensión e indicaciones',
    urgentDescription:
      'Dar consignas en pasos cortos, validar que entendió antes de iniciar y canalizar a asesoría.',
    moderateDescription:
      'Confirmar comprensión con preguntas breves durante el desarrollo de la actividad.'
  },
  {
    topics: ['trabajo_equipo', 'normas_aula', 'respeto_convivencia'],
    actor: 'Docente de Materia',
    title: 'Fortalecer respeto y trabajo en equipo',
    urgentDescription:
      'Asignar equipo y rol fijo con supervisión directa; reportar desacatos a Tutoría.',
    moderateDescription:
      'Rotar equipos asignando roles claros para mejorar la convivencia.'
  },
  {
    topics: ['integracion', 'relacion_pares', 'aislamiento'],
    actor: 'Tutoría / Orientación',
    title: 'Favorecer integración con el grupo',
    urgentDescription:
      'Pedir a Tutoría observar en clase y receso para descartar aislamiento o conflicto entre pares.',
    moderateDescription:
      'Integrar al alumno en equipos acompañados con compañeros participativos.'
  },
  {
    topics: ['motivacion', 'disposicion', 'estabilidad', 'cambios_conducta', 'situacion_personal'],
    actor: 'Tutoría / Orientación',
    title: 'Atención emocional y motivación',
    urgentDescription:
      'Agendar plática individual en Tutoría esta semana y valorar entrevista con familia.',
    moderateDescription:
      'Conversar de forma cercana para detectar qué está bajando su ánimo o disposición.'
  }
];

/**
 * Generates prioritized, direct pedagogical & tutoring advice from flags and escalations.
 */
export function generatePedagogicalAdvice(
  criticalFlags: AreaFlagItem[],
  moderateFlags: AreaFlagItem[],
  disciplinarySituations: DisciplinarySituationType[],
  tutoriaNeeds: TutoriaNeedType[]
): PedagogicalAdviceItem[] {
  const adviceList: PedagogicalAdviceItem[] = [];

  // 1. Check escalation triggers first
  const hasIntervencion = disciplinarySituations.includes('Sí, requiere intervención');
  const hasDiscSeguimiento = disciplinarySituations.includes('Sí, requiere seguimiento');
  const hasCanalizacion = tutoriaNeeds.includes('Sí, considero que conviene canalizarlo');
  const hasTutorSeguimiento = tutoriaNeeds.includes('Sí, requiere seguimiento con el tutor');
  const hasTutorObservar = tutoriaNeeds.includes('Conviene observarlo');

  if (hasIntervencion) {
    adviceList.push({
      id: 'esc-disciplinar-intervencion',
      priority: 'urgente',
      actor: 'Prefectura / Disciplina',
      title: 'Cita urgente con padres por disciplina',
      description:
        'Convocar a padres junto con Prefectura/Control Escolar y firmar carta compromiso de conducta.',
      triggeredBy: ['Situación: Sí, requiere intervención']
    });
  } else if (hasDiscSeguimiento) {
    adviceList.push({
      id: 'esc-disciplinar-seguimiento',
      priority: 'recomendado',
      actor: 'Prefectura / Disciplina',
      title: 'Seguimiento conductual (15 días)',
      description:
        'Llevar registro de conducta con Prefectura las próximas dos semanas y revisar avances.',
      triggeredBy: ['Situación: Sí, requiere seguimiento']
    });
  }

  if (hasCanalizacion) {
    adviceList.push({
      id: 'esc-tutoria-canalizar',
      priority: 'urgente',
      actor: 'Tutoría / Orientación',
      title: 'Canalizar a Tutoría / Psicopedagogía',
      description:
        'Turnar caso esta semana a Tutoría para valoración individual y entrevista con padres.',
      triggeredBy: ['Tutoría: Conviene canalizarlo']
    });
  } else if (hasTutorSeguimiento) {
    adviceList.push({
      id: 'esc-tutoria-seguimiento',
      priority: 'recomendado',
      actor: 'Tutoría / Orientación',
      title: 'Entrevista con Tutor de Grupo',
      description:
        'Agendar charla breve con el tutor para identificar qué frena su desempeño y fijar metas.',
      triggeredBy: ['Tutoría: Seguimiento con tutor']
    });
  } else if (hasTutorObservar) {
    adviceList.push({
      id: 'esc-tutoria-observar',
      priority: 'preventivo',
      actor: 'Tutoría / Orientación',
      title: 'Observación preventiva en clase',
      description:
        'Avisar al tutor de grupo para vigilar cambios de ánimo, asistencia o convivencia.',
      triggeredBy: ['Tutoría: Conviene observarlo']
    });
  }

  // 2. Match rule-based indicator advice
  for (const rule of PEDAGOGICAL_ADVICE_RULES) {
    const matchingCritical = criticalFlags.filter(f => rule.topics.includes(f.adviceTopic));
    const matchingModerate = moderateFlags.filter(f => rule.topics.includes(f.adviceTopic));

    if (matchingCritical.length === 0 && matchingModerate.length === 0) continue;

    const isUrgent = matchingCritical.length > 0;
    const triggeredLabels = Array.from(
      new Set([...matchingCritical, ...matchingModerate].map(f => f.questionLabel))
    );

    adviceList.push({
      id: `rule-${rule.topics[0]}`,
      priority: isUrgent ? 'urgente' : 'recomendado',
      actor: rule.actor,
      title: rule.title,
      description: isUrgent ? rule.urgentDescription : rule.moderateDescription,
      triggeredBy: triggeredLabels
    });
  }

  // 3. Family communication recommendation if multiple urgent items exist
  const urgentCount = adviceList.filter(a => a.priority === 'urgente').length;
  if (urgentCount >= 2) {
    adviceList.push({
      id: 'family-coordination',
      priority: 'urgente',
      actor: 'Padres de Familia',
      title: 'Reunión conjunta con familia',
      description:
        'Hay varios focos urgentes al mismo tiempo; presentar este reporte a los padres y acordar revisión en 15 días.',
      triggeredBy: [`${urgentCount} focos urgentes`]
    });
  }

  // 4. Positive reinforcement if no flags at all
  if (adviceList.length === 0) {
    adviceList.push({
      id: 'positive-reinforcement',
      priority: 'preventivo',
      actor: 'Docente de Materia',
      title: 'Desempeño adecuado — mantener ritmo',
      description:
        'Sin focos de riesgo en las tres áreas. Reconocer el buen desempeño del alumno en clase.',
      triggeredBy: ['Sin focos críticos ni medios']
    });
  }

  const orderRank = { urgente: 0, recomendado: 1, preventivo: 2 };
  return adviceList.sort((a, b) => orderRank[a.priority] - orderRank[b.priority]);
}

export interface ConsolidatedStudentFollowupReport {
  studentId: string;
  studentName: string;
  studentLevel: string;
  studentGrade: string;
  studentGroup?: string;
  studentMatricula?: string;
  studentObj?: Student;
  followups: StudentFollowup[]; // sorted newest first
  totalReports: number;
  distinctSubjectsCount: number;
  distinctTeachersCount: number;
  latestDate: string;
  disciplinarScore: number;
  academicaScore: number;
  emocionalScore: number;
  overallScore: number;
  riskLevel: FollowupRiskLevel;
  criticalFlags: AreaFlagItem[];
  moderateFlags: AreaFlagItem[];
  strengths: Array<{ area: FollowupAreaKey; areaLabel: string; label: string }>;
  disciplinaryEscalations: DisciplinarySituationType[];
  tutoriaEscalations: TutoriaNeedType[];
  advice: PedagogicalAdviceItem[];
  teacherBreakdown: Array<{
    followup: StudentFollowup;
    metrics: FollowupMetrics;
  }>;
}

/**
 * Aggregates all followups of a student (potentially across multiple subjects/teachers & dates)
 * into one unified analytical report with consolidated risk, teacher breakdown and advice.
 */
export function buildConsolidatedStudentReport(
  studentFollowups: StudentFollowup[],
  studentLookup?: Student
): ConsolidatedStudentFollowupReport | null {
  if (!studentFollowups || studentFollowups.length === 0) return null;

  const sorted = [...studentFollowups].sort((a, b) => {
    const dCmp = (b.date || '').localeCompare(a.date || '');
    if (dCmp !== 0) return dCmp;
    const tA = (a.createdAt as any)?.toMillis?.() || 0;
    const tB = (b.createdAt as any)?.toMillis?.() || 0;
    return tB - tA;
  });

  const latest = sorted[0];
  const perReportMetrics = sorted.map(f => ({
    followup: f,
    metrics: calculateFollowupMetrics(f)
  }));

  const disciplinarScore = Math.round(
    perReportMetrics.reduce((acc, m) => acc + m.metrics.disciplinarScore, 0) / perReportMetrics.length
  );
  const academicaScore = Math.round(
    perReportMetrics.reduce((acc, m) => acc + m.metrics.academicaScore, 0) / perReportMetrics.length
  );
  const emocionalScore = Math.round(
    perReportMetrics.reduce((acc, m) => acc + m.metrics.emocionalScore, 0) / perReportMetrics.length
  );
  const overallScore = Math.round((disciplinarScore + academicaScore + emocionalScore) / 3);

  // Deduplicate flags by questionKey keeping highest severity
  const criticalMap = new Map<string, AreaFlagItem>();
  const moderateMap = new Map<string, AreaFlagItem>();
  const strengthMap = new Map<string, { area: FollowupAreaKey; areaLabel: string; label: string }>();

  for (const { metrics } of perReportMetrics) {
    metrics.criticalFlags.forEach(fl => criticalMap.set(fl.questionKey, fl));
    metrics.moderateFlags.forEach(fl => {
      if (!criticalMap.has(fl.questionKey)) {
        moderateMap.set(fl.questionKey, fl);
      }
    });
    metrics.strengths.forEach(st => strengthMap.set(`${st.area}::${st.label}`, st));
  }

  const criticalFlags = Array.from(criticalMap.values());
  const moderateFlags = Array.from(moderateMap.values()).filter(m => !criticalMap.has(m.questionKey));
  // Remove strength if another teacher flagged that same topic in critical/moderate alerts
  const flaggedLabels = new Set([...criticalFlags, ...moderateFlags].map(f => f.questionLabel.toLowerCase()));
  const strengths = Array.from(strengthMap.values()).filter(
    s => !flaggedLabels.has(s.label.toLowerCase())
  );

  const disciplinaryEscalations = sorted
    .map(f => f.disciplinar?.situacionDisciplinar)
    .filter((v): v is DisciplinarySituationType => Boolean(v && v !== 'No'));
  const tutoriaEscalations = sorted
    .map(f => f.emocionalSocial?.requiereTutoria)
    .filter((v): v is TutoriaNeedType => Boolean(v && v !== 'No'));

  let riskLevel: FollowupRiskLevel = 'bajo';
  if (perReportMetrics.some(m => m.metrics.riskLevel === 'alto') || criticalFlags.length >= 3 || overallScore < 55) {
    riskLevel = 'alto';
  } else if (
    perReportMetrics.some(m => m.metrics.riskLevel === 'medio') ||
    criticalFlags.length >= 1 ||
    overallScore < 75
  ) {
    riskLevel = 'medio';
  }

  const advice = generatePedagogicalAdvice(
    criticalFlags,
    moderateFlags,
    disciplinaryEscalations,
    tutoriaEscalations
  );

  return {
    studentId: latest.studentId,
    studentName: studentLookup ? formatStudentFullName(studentLookup) : latest.studentName,
    studentLevel: studentLookup?.level || latest.studentLevel,
    studentGrade: studentLookup?.grade || latest.studentGrade,
    studentGroup: studentLookup?.group || latest.studentGroup,
    studentMatricula: studentLookup?.matricula || latest.studentMatricula,
    studentObj: studentLookup,
    followups: sorted,
    totalReports: sorted.length,
    distinctSubjectsCount: new Set(sorted.map(f => f.subjectName)).size,
    distinctTeachersCount: new Set(sorted.map(f => f.teacherId || f.teacherName)).size,
    latestDate: latest.date,
    disciplinarScore,
    academicaScore,
    emocionalScore,
    overallScore,
    riskLevel,
    criticalFlags,
    moderateFlags,
    strengths,
    disciplinaryEscalations,
    tutoriaEscalations,
    advice,
    teacherBreakdown: perReportMetrics
  };
}

/* ============================================================================
   DEMO DATA GENERATOR (EXCLUSIVO SUPERADMINISTRADOR cramonmb@gmail.com)
   ============================================================================ */

export const DEMO_FOLLOWUP_PREFIX = '[DEMO]';

export function isDemoFollowup(item: Pick<StudentFollowup, 'controlNotes'>): boolean {
  return Boolean(item.controlNotes && item.controlNotes.trim().startsWith(DEMO_FOLLOWUP_PREFIX));
}

const DEMO_DISC_DESCRIPTIONS_HIGH = [
  'Usa el celular en clase sin autorización pese a dos llamados de atención previos.',
  'Interrumpe constantemente la explicación con plática y distrae a sus compañeros de fila.',
  'Acumuló retraso al entrar después del receso y respondió de mala manera al llamado del docente.',
  'Mostró desacato al no seguir las indicaciones durante la práctica en equipo.'
];

const DEMO_DISC_DESCRIPTIONS_MED = [
  'Se distrajo brevemente platicando durante la sesión; atendió al llamarle la atención.',
  'Sacó el teléfono en dos ocasiones; lo guardó en cuanto se le indicó.'
];

const DEMO_ACAD_OBS_HIGH = [
  'Falta por entregar las últimas tres actividades y no trajo cuaderno ni material de trabajo.',
  'Presenta trabajos incompletos y dificultad para comprender consignas sin apoyo directo.'
];

const DEMO_ACAD_OBS_MED = [
  'Trabaja bien en clase cuando se le supervisa, pero requiere mejorar puntualidad en tareas.',
  'Cumple con la mayoría de actividades, aunque la limpieza y calidad son irregulares.'
];

const DEMO_ACAD_OBS_GOOD = [
  'Excelente disposición en clase; participa, entrega puntual y apoya a su equipo.'
];

const DEMO_EMOC_OBS_HIGH = [
  'Se nota decaído y aislado en los últimos días; comenta que ha tenido problemas para dormir.',
  'Presenta cambios notorios de humor respecto a semanas anteriores y menor interés en clase.'
];

const DEMO_EMOC_OBS_MED = [
  'Algo distraído por momentos, aunque responde bien cuando se conversa con él en privado.'
];

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function buildAnswersByProfile(profile: 'alto' | 'medio' | 'bajo') {
  const scaleRand = (weights: [number, number, number]): FollowupScaleValue => {
    const r = Math.random();
    if (r < weights[0]) return 1;
    if (r < weights[0] + weights[1]) return 2;
    return 3;
  };

  // [prob of 1, prob of 2, prob of 3]
  const posWeights: [number, number, number] =
    profile === 'alto' ? [0.5, 0.35, 0.15] : profile === 'medio' ? [0.15, 0.55, 0.3] : [0.0, 0.15, 0.85];
  const alertWeights: [number, number, number] =
    profile === 'alto' ? [0.15, 0.35, 0.5] : profile === 'medio' ? [0.35, 0.5, 0.15] : [0.9, 0.1, 0.0];

  const situacionDisciplinar: DisciplinarySituationType =
    profile === 'alto'
      ? pickRandom(['Sí, requiere seguimiento', 'Sí, requiere intervención'])
      : profile === 'medio'
        ? pickRandom(['No', 'Sí, leve', 'Sí, requiere seguimiento'])
        : 'No';

  const descripcionSituacion =
    situacionDisciplinar === 'No'
      ? ''
      : situacionDisciplinar === 'Sí, leve'
        ? pickRandom(DEMO_DISC_DESCRIPTIONS_MED)
        : pickRandom(DEMO_DISC_DESCRIPTIONS_HIGH);

  const requiereTutoria: TutoriaNeedType =
    profile === 'alto'
      ? pickRandom(['Sí, requiere seguimiento con el tutor', 'Sí, considero que conviene canalizarlo'])
      : profile === 'medio'
        ? pickRandom(['No', 'Conviene observarlo'])
        : 'No';

  return {
    disciplinar: {
      sigueIndicaciones: scaleRand(posWeights),
      actitudAdecuada: scaleRand(posWeights),
      usoCorrectoCelular: scaleRand(posWeights),
      evitaInterrumpir: scaleRand(posWeights),
      responsabilizaAcciones: scaleRand(posWeights),
      situacionDisciplinar,
      descripcionSituacion
    },
    academica: {
      asisteClase: scaleRand(posWeights),
      participaActivamente: scaleRand(posWeights),
      trabajoIndividual: scaleRand(posWeights),
      trabajoEquipo: scaleRand(posWeights),
      trabajosCalidad: scaleRand(posWeights),
      entregaTiempoForma: scaleRand(posWeights),
      comprendeIndicaciones: scaleRand(posWeights),
      cumpleMateriales: scaleRand(posWeights),
      respetaNormasAula: scaleRand(posWeights),
      respetaDocentesCompaneros: scaleRand(posWeights),
      observaciones:
        profile === 'alto'
          ? pickRandom(DEMO_ACAD_OBS_HIGH)
          : profile === 'medio'
            ? pickRandom(DEMO_ACAD_OBS_MED)
            : pickRandom(DEMO_ACAD_OBS_GOOD)
    },
    emocionalSocial: {
      integradoGrupo: scaleRand(posWeights),
      relacionCompaneros: scaleRand(posWeights),
      dispuestoTrabajar: scaleRand(posWeights),
      motivado: scaleRand(posWeights),
      tranquiloEstable: scaleRand(posWeights),
      cambiosComportamiento: scaleRand(alertWeights),
      aisladoDificultades: scaleRand(alertWeights),
      situacionPersonal: scaleRand(alertWeights),
      requiereTutoria,
      observaciones:
        profile === 'alto'
          ? pickRandom(DEMO_EMOC_OBS_HIGH)
          : profile === 'medio'
            ? pickRandom(DEMO_EMOC_OBS_MED)
            : ''
    }
  };
}

/**
 * Generates a single randomized draft using a real student and applicable subject for form preview.
 */
export function generateSingleRandomFollowupDraft(
  eligibleStudents: Student[],
  eligibleSubjects: Subject[],
  canSubjectApplyToStudent: (s: Subject, st: Student) => boolean,
  avoidStudentId?: string
) {
  if (eligibleStudents.length === 0 || eligibleSubjects.length === 0) return null;

  const candidateStudents =
    eligibleStudents.length > 1 && avoidStudentId
      ? eligibleStudents.filter(s => s.id !== avoidStudentId)
      : eligibleStudents;

  // Prefer a student who has at least 1 applicable subject
  const shuffledStudents = [...candidateStudents].sort(() => Math.random() - 0.5);
  let chosenStudent = shuffledStudents[0];
  let chosenSubjects = eligibleSubjects.filter(s => canSubjectApplyToStudent(s, chosenStudent));

  for (const st of shuffledStudents) {
    const validSubjs = eligibleSubjects.filter(s => canSubjectApplyToStudent(s, st));
    if (validSubjs.length > 0) {
      chosenStudent = st;
      chosenSubjects = validSubjs;
      break;
    }
  }

  const chosenSubject =
    chosenSubjects.length > 0 ? pickRandom(chosenSubjects) : pickRandom(eligibleSubjects);

  const profile = pickRandom<'alto' | 'medio' | 'bajo'>(['alto', 'medio', 'alto', 'bajo']);
  const generated = buildAnswersByProfile(profile);

  return {
    student: chosenStudent,
    subject: chosenSubject,
    date: getLocalTodayIsoDate(),
    ...generated
  };
}

/**
 * Builds a batch of realistic saved followups across real students/subjects/dates for live demonstration.
 */
export function buildDemoFollowupsBatch(
  allStudents: Student[],
  subjects: Subject[],
  userProfile: AppUser,
  authUid: string,
  cycleId: string
): Array<Omit<StudentFollowup, 'id' | 'createdAt' | 'updatedAt'>> {
  const poolStudents = allStudents.filter(
    st => !cycleId || !st.cycleId || st.cycleId === cycleId || st.cycles?.includes(cycleId)
  );
  const studentsToUse = (poolStudents.length > 0 ? poolStudents : allStudents)
    .slice()
    .sort(() => Math.random() - 0.5)
    .slice(0, Math.min(5, allStudents.length));

  if (studentsToUse.length === 0 || subjects.length === 0) return [];

  const demoTeachers = [
    { name: userProfile.name || 'Dirección Académica', email: (userProfile.email || 'cramonmb@gmail.com').toLowerCase() },
    { name: 'Prof. Laura Méndez (Demo)', email: 'laura.mendez@colegio.demo' },
    { name: 'Prof. Carlos Ríos (Demo)', email: 'carlos.rios@colegio.demo' }
  ];

  // Ensure each selected student gets 1-3 followups so charts/trends look rich
  const planProfiles: Array<{ idx: number; profile: 'alto' | 'medio' | 'bajo'; daysAgo: number }> = [
    { idx: 0, profile: 'alto', daysAgo: 12 },
    { idx: 0, profile: 'alto', daysAgo: 2 },
    { idx: Math.min(1, studentsToUse.length - 1), profile: 'medio', daysAgo: 10 },
    { idx: Math.min(1, studentsToUse.length - 1), profile: 'alto', daysAgo: 1 },
    { idx: Math.min(2, studentsToUse.length - 1), profile: 'medio', daysAgo: 5 },
    { idx: Math.min(2, studentsToUse.length - 1), profile: 'bajo', daysAgo: 0 },
    { idx: Math.min(3, studentsToUse.length - 1), profile: 'bajo', daysAgo: 3 },
    { idx: Math.min(4, studentsToUse.length - 1), profile: 'alto', daysAgo: 4 },
    { idx: Math.min(4, studentsToUse.length - 1), profile: 'medio', daysAgo: 1 }
  ];

  const batch: Array<Omit<StudentFollowup, 'id' | 'createdAt' | 'updatedAt'>> = [];

  planProfiles.forEach((step, orderIdx) => {
    const st = studentsToUse[step.idx];
    const levelSubjs = subjects.filter(
      s =>
        s.level?.trim().toLowerCase() === (st.level || '').trim().toLowerCase() &&
        isSubjectApplicableToGrade(s, st.grade)
    );
    const candidateSubjs = levelSubjs.length > 0 ? levelSubjs : subjects;
    const subj = candidateSubjs[orderIdx % candidateSubjs.length];

    const d = new Date();
    d.setDate(d.getDate() - step.daysAgo);
    const dateStr = getLocalTodayIsoDate(d);

    const teacherInfo = demoTeachers[orderIdx % demoTeachers.length];
    const generated = buildAnswersByProfile(step.profile);

    const baseDoc: Omit<StudentFollowup, 'id' | 'createdAt' | 'updatedAt'> = {
      cycleId,
      studentId: st.id,
      studentName: formatStudentFullName(st),
      studentLevel: st.level || '',
      studentGrade: st.grade || '',
      studentGroup: st.group || '',
      studentMatricula: st.matricula || '',
      date: dateStr,
      teacherId: userProfile.id || authUid,
      createdByUid: authUid,
      teacherName: orderIdx === 0 ? (userProfile.name || 'Super Admin') : teacherInfo.name,
      teacherEmail: (orderIdx === 0 ? (userProfile.email || teacherInfo.email) : teacherInfo.email)
        .toLowerCase()
        .trim(),
      subjectId: subj.id,
      subjectName: subj.name,
      disciplinar: generated.disciplinar,
      academica: generated.academica,
      emocionalSocial: generated.emocionalSocial,
      controlNotes: `${DEMO_FOLLOWUP_PREFIX} Registro de demostración generado para presentación.`
    };

    const m = calculateFollowupMetrics(baseDoc as StudentFollowup);
    batch.push({
      ...baseDoc,
      riskLevel: m.riskLevel
    });
  });

  return batch;
}
