import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  collection,
  query,
  where,
  onSnapshot,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  writeBatch,
  serverTimestamp
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { usePermissions } from '../hooks/usePermissions';
import {
  AppSettings,
  AppUser,
  DisciplinarySituationType,
  FollowupScaleValue,
  Student,
  StudentFollowup,
  Subject,
  TutoriaNeedType
} from '../types';
import {
  ACADEMICA_QUESTIONS,
  DISCIPLINARY_SITUATION_OPTIONS,
  DISCIPLINAR_QUESTIONS,
  EMOCIONAL_QUESTIONS,
  FOLLOWUP_ALERT_SCALE_LEGEND,
  FOLLOWUP_SCALE_LEGEND,
  TUTORIA_NEED_OPTIONS,
  buildDemoFollowupsBatch,
  calculateFollowupMetrics,
  formatStudentFullName,
  generatePedagogicalAdvice,
  generateSingleRandomFollowupDraft,
  getLocalTodayIsoDate,
  getTeacherSeguimientoScope,
  isDemoFollowup
} from '../lib/seguimientoUtils';
import { cn, studentMatchesSearch } from '../lib/utils';
import {
  AlertCircle,
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Edit3,
  Eye,
  HeartHandshake,
  History,
  Info,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  User,
  Wand2,
  X
} from 'lucide-react';
import { toast } from 'react-toastify';

interface TeacherSeguimientoTabProps {
  userProfile: AppUser | null;
  allStudents: Student[];
  subjects: Subject[];
  settings: AppSettings | null;
  currentCycleId: string;
}

type FollowupAnswersState = {
  disciplinar: Record<string, FollowupScaleValue | undefined>;
  academica: Record<string, FollowupScaleValue | undefined>;
  emocionalSocial: Record<string, FollowupScaleValue | undefined>;
};

const EMPTY_ANSWERS: FollowupAnswersState = {
  disciplinar: {},
  academica: {},
  emocionalSocial: {}
};

const RISK_BADGE_MAP = {
  bajo: {
    label: 'Desempeño Adecuado',
    bg: 'bg-slate-50 text-slate-700 border-slate-200',
    dot: 'bg-slate-400'
  },
  medio: {
    label: 'Seguimiento Activo',
    bg: 'bg-slate-50 text-slate-800 border-slate-300',
    dot: 'bg-blue-700'
  },
  alto: {
    label: 'Prioridad Alta',
    bg: 'bg-blue-50 text-blue-950 border-blue-200',
    dot: 'bg-rose-600'
  }
};

export default function TeacherSeguimientoTab({
  userProfile,
  allStudents,
  subjects,
  settings,
  currentCycleId
}: TeacherSeguimientoTabProps) {
  const { hasPermission } = usePermissions();
  const [subTab, setSubTab] = useState<'form' | 'history'>('form');
  const [followups, setFollowups] = useState<StudentFollowup[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  // Form Metadata State
  const [editingFollowupId, setEditingFollowupId] = useState<string | null>(null);
  const [date, setDate] = useState<string>(() => getLocalTodayIsoDate());
  const [selectedStudentId, setSelectedStudentId] = useState<string>('');
  const [studentSearch, setStudentSearch] = useState<string>('');
  const [isStudentDropdownOpen, setIsStudentDropdownOpen] = useState(false);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');

  // Form Answers State
  const [answers, setAnswers] = useState<FollowupAnswersState>(EMPTY_ANSWERS);
  const [situacionDisciplinar, setSituacionDisciplinar] = useState<DisciplinarySituationType | ''>('');
  const [descripcionSituacion, setDescripcionSituacion] = useState<string>('');
  const [observacionesAcademica, setObservacionesAcademica] = useState<string>('');
  const [requiereTutoria, setRequiereTutoria] = useState<TutoriaNeedType | ''>('');
  const [observacionesEmocional, setObservacionesEmocional] = useState<string>('');

  // Validation & Submission UX
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);
  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const [validationAnnouncement, setValidationAnnouncement] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // History Filters & Modals
  const [historySearch, setHistorySearch] = useState('');
  const [historyRiskFilter, setHistoryRiskFilter] = useState<'todos' | 'alto' | 'medio' | 'bajo'>('todos');
  const [viewingFollowup, setViewingFollowup] = useState<StudentFollowup | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StudentFollowup | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isGeneratingDemo, setIsGeneratingDemo] = useState(false);

  const studentComboboxRef = useRef<HTMLDivElement>(null);
  const formTopRef = useRef<HTMLDivElement>(null);

  const isOwnerSuperAdmin =
    (userProfile?.email || auth.currentUser?.email || '').toLowerCase().trim() === 'cramonmb@gmail.com';

  const canViewAll =
    userProfile?.role === 'Superadministrador' ||
    isOwnerSuperAdmin ||
    hasPermission('controlEscolar', 'view');

  const canManage =
    userProfile?.role === 'Superadministrador' ||
    isOwnerSuperAdmin ||
    hasPermission('grading', 'manage') ||
    hasPermission('controlEscolar', 'manage');

  // Subscribe to teacher's followups (or all if admin/control escolar)
  useEffect(() => {
    const uid = auth.currentUser?.uid || userProfile?.id;
    if (!uid) {
      setFollowups([]);
      setLoadingHistory(false);
      return;
    }

    setLoadingHistory(true);
    const q = canViewAll
      ? query(collection(db, 'student_followups'))
      : query(collection(db, 'student_followups'), where('createdByUid', '==', uid));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ ...d.data(), id: d.id } as StudentFollowup))
          .filter((item) => !currentCycleId || !item.cycleId || item.cycleId === currentCycleId)
          .sort((a, b) => {
            const dCmp = (b.date || '').localeCompare(a.date || '');
            if (dCmp !== 0) return dCmp;
            const tA = (a.createdAt as any)?.toMillis?.() || 0;
            const tB = (b.createdAt as any)?.toMillis?.() || 0;
            return tB - tA;
          });
        setFollowups(rows);
        setLoadingHistory(false);
      },
      (err) => {
        console.error('Error loading teacher followups:', err);
        setLoadingHistory(false);
      }
    );

    return () => unsub();
  }, [userProfile?.id, canViewAll, currentCycleId]);

  // Close searchable student dropdown when clicking outside
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (studentComboboxRef.current && !studentComboboxRef.current.contains(e.target as Node)) {
        setIsStudentDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  // Compute eligible students & subjects strictly bound to this teacher's groups/subjects
  const { eligibleStudents, eligibleSubjects, canSubjectApplyToStudent } = useMemo(() => {
    return getTeacherSeguimientoScope(userProfile, allStudents, subjects, settings, currentCycleId);
  }, [userProfile, allStudents, subjects, settings, currentCycleId]);

  const selectedStudent = useMemo(
    () => eligibleStudents.find((s) => s.id === selectedStudentId) || null,
    [eligibleStudents, selectedStudentId]
  );

  const selectedSubject = useMemo(
    () => eligibleSubjects.find((s) => s.id === selectedSubjectId) || null,
    [eligibleSubjects, selectedSubjectId]
  );

  // Cross-filtered subjects: if student is selected, only subjects valid for that student's group/level/TAE
  const availableSubjectsForForm = useMemo(() => {
    if (!selectedStudent) return eligibleSubjects;
    return eligibleSubjects.filter((s) => canSubjectApplyToStudent(s, selectedStudent));
  }, [eligibleSubjects, selectedStudent, canSubjectApplyToStudent]);

  // Auto-select subject if student has exactly 1 matching subject, or clear if selected subject doesn't apply
  useEffect(() => {
    if (!selectedStudent) return;
    const validIds = new Set(availableSubjectsForForm.map((s) => s.id));
    if (selectedSubjectId && !validIds.has(selectedSubjectId)) {
      setSelectedSubjectId(availableSubjectsForForm.length === 1 ? availableSubjectsForForm[0].id : '');
    } else if (!selectedSubjectId && availableSubjectsForForm.length === 1) {
      setSelectedSubjectId(availableSubjectsForForm[0].id);
    }
  }, [selectedStudent, availableSubjectsForForm, selectedSubjectId]);

  // Cross-filtered students: if a subject is chosen first, only show students taking that subject in teacher's groups
  const availableStudentsForSearch = useMemo(() => {
    let base = eligibleStudents;
    if (selectedSubject && !selectedStudentId) {
      base = eligibleStudents.filter((st) => canSubjectApplyToStudent(selectedSubject, st));
    }
    if (!studentSearch.trim()) return base;
    return base.filter((st) =>
      studentMatchesSearch(
        [
          st.lastName,
          st.motherLastName,
          st.name,
          `${st.grade} ${st.group || ''}`,
          st.level,
          st.matricula
        ],
        studentSearch
      )
    );
  }, [eligibleStudents, selectedSubject, selectedStudentId, studentSearch, canSubjectApplyToStudent]);

  // Demo records count (only used by cramonmb@gmail.com)
  const demoFollowups = useMemo(() => followups.filter(isDemoFollowup), [followups]);

  const handleFillDemoForm = () => {
    if (!isOwnerSuperAdmin) return;
    const draft = generateSingleRandomFollowupDraft(
      eligibleStudents,
      eligibleSubjects,
      canSubjectApplyToStudent,
      selectedStudentId
    );
    if (!draft) {
      toast.info('No hay alumnos o materias registradas para llenar el ejemplo.');
      return;
    }
    setEditingFollowupId(null);
    setDate(draft.date);
    setSelectedStudentId(draft.student.id);
    setStudentSearch('');
    setIsStudentDropdownOpen(false);
    setSelectedSubjectId(draft.subject.id);
    setAnswers({
      disciplinar: {
        sigueIndicaciones: draft.disciplinar.sigueIndicaciones,
        actitudAdecuada: draft.disciplinar.actitudAdecuada,
        usoCorrectoCelular: draft.disciplinar.usoCorrectoCelular,
        evitaInterrumpir: draft.disciplinar.evitaInterrumpir,
        responsabilizaAcciones: draft.disciplinar.responsabilizaAcciones
      },
      academica: {
        asisteClase: draft.academica.asisteClase,
        participaActivamente: draft.academica.participaActivamente,
        trabajoIndividual: draft.academica.trabajoIndividual,
        trabajoEquipo: draft.academica.trabajoEquipo,
        trabajosCalidad: draft.academica.trabajosCalidad,
        entregaTiempoForma: draft.academica.entregaTiempoForma,
        comprendeIndicaciones: draft.academica.comprendeIndicaciones,
        cumpleMateriales: draft.academica.cumpleMateriales,
        respetaNormasAula: draft.academica.respetaNormasAula,
        respetaDocentesCompaneros: draft.academica.respetaDocentesCompaneros
      },
      emocionalSocial: {
        integradoGrupo: draft.emocionalSocial.integradoGrupo,
        relacionCompaneros: draft.emocionalSocial.relacionCompaneros,
        dispuestoTrabajar: draft.emocionalSocial.dispuestoTrabajar,
        motivado: draft.emocionalSocial.motivado,
        tranquiloEstable: draft.emocionalSocial.tranquiloEstable,
        cambiosComportamiento: draft.emocionalSocial.cambiosComportamiento,
        aisladoDificultades: draft.emocionalSocial.aisladoDificultades,
        situacionPersonal: draft.emocionalSocial.situacionPersonal
      }
    });
    setSituacionDisciplinar(draft.disciplinar.situacionDisciplinar);
    setDescripcionSituacion(draft.disciplinar.descripcionSituacion || '');
    setObservacionesAcademica(draft.academica.observaciones || '');
    setRequiereTutoria(draft.emocionalSocial.requiereTutoria);
    setObservacionesEmocional(draft.emocionalSocial.observaciones || '');
    setAttemptedSubmit(false);
    setTouchedFields({});
    setSubTab('form');
    toast.success(`Ejemplo cargado para ${formatStudentFullName(draft.student)}.`);
  };

  const handleGenerateDemoBatch = async () => {
    if (!isOwnerSuperAdmin || !userProfile) return;
    const authUid = auth.currentUser?.uid || userProfile.id;
    const batchItems = buildDemoFollowupsBatch(
      allStudents,
      subjects,
      userProfile,
      authUid,
      currentCycleId || settings?.currentCycleId || ''
    );
    if (batchItems.length === 0) {
      toast.info('Registra primero alumnos y materias para generar ejemplos reales.');
      return;
    }
    setIsGeneratingDemo(true);
    try {
      const batch = writeBatch(db);
      batchItems.forEach((item) => {
        const ref = doc(collection(db, 'student_followups'));
        batch.set(ref, {
          ...item,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      });
      await batch.commit();
      toast.success(`Se crearon ${batchItems.length} seguimientos de ejemplo para demostración.`);
    } catch (err) {
      console.error('Error creating demo followups:', err);
      toast.error('No se pudieron crear los datos de ejemplo.');
    } finally {
      setIsGeneratingDemo(false);
    }
  };

  const handleClearDemoBatch = async () => {
    if (!isOwnerSuperAdmin || demoFollowups.length === 0) return;
    setIsGeneratingDemo(true);
    try {
      const batch = writeBatch(db);
      demoFollowups.forEach((item) => {
        batch.delete(doc(db, 'student_followups', item.id));
      });
      await batch.commit();
      toast.success(`Se eliminaron ${demoFollowups.length} registros de demostración.`);
    } catch (err) {
      console.error('Error clearing demo followups:', err);
      toast.error('Error al limpiar los datos de ejemplo.');
    } finally {
      setIsGeneratingDemo(false);
    }
  };

  // Compute completion progress
  const { totalRequired, answeredRequired, missingIds } = useMemo(() => {
    const missing: string[] = [];
    if (!selectedStudentId) missing.push('field-student');
    if (!date) missing.push('field-date');
    if (!selectedSubjectId) missing.push('field-subject');

    DISCIPLINAR_QUESTIONS.forEach((q) => {
      if (!answers.disciplinar[q.key]) missing.push(`q-disciplinar-${q.key}`);
    });
    if (!situacionDisciplinar) missing.push('q-disciplinar-situacionDisciplinar');
    if (situacionDisciplinar && situacionDisciplinar !== 'No' && !descripcionSituacion.trim()) {
      missing.push('q-disciplinar-descripcionSituacion');
    }

    ACADEMICA_QUESTIONS.forEach((q) => {
      if (!answers.academica[q.key]) missing.push(`q-academica-${q.key}`);
    });

    EMOCIONAL_QUESTIONS.forEach((q) => {
      if (!answers.emocionalSocial[q.key]) missing.push(`q-emocionalSocial-${q.key}`);
    });
    if (!requiereTutoria) missing.push('q-emocionalSocial-requiereTutoria');

    // Total required scale + radio + base fields (+ conditional description when applicable)
    const needsDesc = situacionDisciplinar !== '' && situacionDisciplinar !== 'No';
    const total = 3 + DISCIPLINAR_QUESTIONS.length + 1 + (needsDesc ? 1 : 0) + ACADEMICA_QUESTIONS.length + EMOCIONAL_QUESTIONS.length + 1;
    const answered = total - missing.length;

    return { totalRequired: total, answeredRequired: Math.max(0, answered), missingIds: missing };
  }, [selectedStudentId, date, selectedSubjectId, answers, situacionDisciplinar, descripcionSituacion, requiereTutoria]);

  const setScaleAnswer = (area: keyof FollowupAnswersState, key: string, val: FollowupScaleValue) => {
    setAnswers((prev) => ({
      ...prev,
      [area]: {
        ...prev[area],
        [key]: val
      }
    }));
  };

  const resetForm = (preserveDate = true) => {
    setEditingFollowupId(null);
    if (!preserveDate) setDate(getLocalTodayIsoDate());
    setSelectedStudentId('');
    setStudentSearch('');
    setSelectedSubjectId('');
    setAnswers(EMPTY_ANSWERS);
    setSituacionDisciplinar('');
    setDescripcionSituacion('');
    setObservacionesAcademica('');
    setRequiereTutoria('');
    setObservacionesEmocional('');
    setAttemptedSubmit(false);
    setTouchedFields({});
    setValidationAnnouncement('');
  };

  const handleLoadForEdit = (item: StudentFollowup) => {
    setEditingFollowupId(item.id);
    setDate(item.date || getLocalTodayIsoDate());
    setSelectedStudentId(item.studentId);
    setSelectedSubjectId(item.subjectId || '');
    setStudentSearch('');
    setAnswers({
      disciplinar: {
        sigueIndicaciones: item.disciplinar.sigueIndicaciones,
        actitudAdecuada: item.disciplinar.actitudAdecuada,
        usoCorrectoCelular: item.disciplinar.usoCorrectoCelular,
        evitaInterrumpir: item.disciplinar.evitaInterrumpir,
        responsabilizaAcciones: item.disciplinar.responsabilizaAcciones
      },
      academica: {
        asisteClase: item.academica.asisteClase,
        participaActivamente: item.academica.participaActivamente,
        trabajoIndividual: item.academica.trabajoIndividual,
        trabajoEquipo: item.academica.trabajoEquipo,
        trabajosCalidad: item.academica.trabajosCalidad,
        entregaTiempoForma: item.academica.entregaTiempoForma,
        comprendeIndicaciones: item.academica.comprendeIndicaciones,
        cumpleMateriales: item.academica.cumpleMateriales,
        respetaNormasAula: item.academica.respetaNormasAula,
        respetaDocentesCompaneros: item.academica.respetaDocentesCompaneros
      },
      emocionalSocial: {
        integradoGrupo: item.emocionalSocial.integradoGrupo,
        relacionCompaneros: item.emocionalSocial.relacionCompaneros,
        dispuestoTrabajar: item.emocionalSocial.dispuestoTrabajar,
        motivado: item.emocionalSocial.motivado,
        tranquiloEstable: item.emocionalSocial.tranquiloEstable,
        cambiosComportamiento: item.emocionalSocial.cambiosComportamiento,
        aisladoDificultades: item.emocionalSocial.aisladoDificultades,
        situacionPersonal: item.emocionalSocial.situacionPersonal
      }
    });
    setSituacionDisciplinar(item.disciplinar.situacionDisciplinar);
    setDescripcionSituacion(item.disciplinar.descripcionSituacion || '');
    setObservacionesAcademica(item.academica.observaciones || '');
    setRequiereTutoria(item.emocionalSocial.requiereTutoria);
    setObservacionesEmocional(item.emocionalSocial.observaciones || '');
    setAttemptedSubmit(false);
    setTouchedFields({});
    setSubTab('form');
    setTimeout(() => {
      formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userProfile || !canManage) {
      toast.error('Tu usuario no tiene permisos para registrar seguimientos.');
      return;
    }

    setAttemptedSubmit(true);

    if (missingIds.length > 0 || !selectedStudent || !selectedSubject) {
      setValidationAnnouncement(
        `Faltan ${missingIds.length} campo(s) obligatorio(s) por responder antes de guardar.`
      );
      const firstId = missingIds[0];
      const targetEl = firstId ? document.getElementById(firstId) : null;
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const focusable = targetEl.querySelector<HTMLElement>('input, select, textarea, button');
        focusable?.focus();
      }
      toast.warning(`Completa los ${missingIds.length} campos obligatorios marcados antes de guardar.`);
      return;
    }

    setIsSubmitting(true);
    try {
      const authUid = auth.currentUser?.uid || userProfile.id;
      const teacherEmail = (userProfile.email || auth.currentUser?.email || '').toLowerCase().trim();

      const draftData: Omit<StudentFollowup, 'id' | 'createdAt' | 'updatedAt'> = {
        cycleId: currentCycleId || settings?.currentCycleId || '',
        studentId: selectedStudent.id,
        studentName: formatStudentFullName(selectedStudent),
        studentLevel: selectedStudent.level || '',
        studentGrade: selectedStudent.grade || '',
        studentGroup: selectedStudent.group || '',
        studentMatricula: selectedStudent.matricula || '',
        date,
        teacherId: userProfile.id,
        createdByUid: authUid,
        teacherName: userProfile.name || teacherEmail || 'Docente',
        teacherEmail,
        subjectId: selectedSubject.id,
        subjectName: selectedSubject.name,
        disciplinar: {
          sigueIndicaciones: answers.disciplinar.sigueIndicaciones!,
          actitudAdecuada: answers.disciplinar.actitudAdecuada!,
          usoCorrectoCelular: answers.disciplinar.usoCorrectoCelular!,
          evitaInterrumpir: answers.disciplinar.evitaInterrumpir!,
          responsabilizaAcciones: answers.disciplinar.responsabilizaAcciones!,
          situacionDisciplinar: situacionDisciplinar as DisciplinarySituationType,
          descripcionSituacion: descripcionSituacion.trim()
        },
        academica: {
          asisteClase: answers.academica.asisteClase!,
          participaActivamente: answers.academica.participaActivamente!,
          trabajoIndividual: answers.academica.trabajoIndividual!,
          trabajoEquipo: answers.academica.trabajoEquipo!,
          trabajosCalidad: answers.academica.trabajosCalidad!,
          entregaTiempoForma: answers.academica.entregaTiempoForma!,
          comprendeIndicaciones: answers.academica.comprendeIndicaciones!,
          cumpleMateriales: answers.academica.cumpleMateriales!,
          respetaNormasAula: answers.academica.respetaNormasAula!,
          respetaDocentesCompaneros: answers.academica.respetaDocentesCompaneros!,
          observaciones: observacionesAcademica.trim()
        },
        emocionalSocial: {
          integradoGrupo: answers.emocionalSocial.integradoGrupo!,
          relacionCompaneros: answers.emocionalSocial.relacionCompaneros!,
          dispuestoTrabajar: answers.emocionalSocial.dispuestoTrabajar!,
          motivado: answers.emocionalSocial.motivado!,
          tranquiloEstable: answers.emocionalSocial.tranquiloEstable!,
          cambiosComportamiento: answers.emocionalSocial.cambiosComportamiento!,
          aisladoDificultades: answers.emocionalSocial.aisladoDificultades!,
          situacionPersonal: answers.emocionalSocial.situacionPersonal!,
          requiereTutoria: requiereTutoria as TutoriaNeedType,
          observaciones: observacionesEmocional.trim()
        }
      };

      const metrics = calculateFollowupMetrics(draftData as StudentFollowup);
      const finalPayload = {
        ...draftData,
        riskLevel: metrics.riskLevel
      };

      if (editingFollowupId) {
        await updateDoc(doc(db, 'student_followups', editingFollowupId), {
          ...finalPayload,
          updatedAt: serverTimestamp()
        });
        toast.success(`Seguimiento de ${finalPayload.studentName} actualizado correctamente.`);
        resetForm(true);
        setSubTab('history');
      } else {
        await addDoc(collection(db, 'student_followups'), {
          ...finalPayload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        toast.success(
          `Seguimiento de ${finalPayload.studentName} (${finalPayload.subjectName}) guardado en tu historial.`
        );
        resetForm(true);
        formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    } catch (err) {
      console.error('Error saving followup:', err);
      toast.error('No se pudo guardar el seguimiento. Intenta nuevamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'student_followups', deleteTarget.id));
      toast.success(`Seguimiento de ${deleteTarget.studentName} eliminado.`);
      if (editingFollowupId === deleteTarget.id) {
        resetForm(true);
      }
      setDeleteTarget(null);
    } catch (err) {
      console.error('Error deleting followup:', err);
      toast.error('Error al eliminar el seguimiento.');
    } finally {
      setIsDeleting(false);
    }
  };

  const filteredHistory = useMemo(() => {
    return followups.filter((f) => {
      if (historyRiskFilter !== 'todos') {
        const risk = f.riskLevel || calculateFollowupMetrics(f).riskLevel;
        if (risk !== historyRiskFilter) return false;
      }
      if (historySearch.trim()) {
        return studentMatchesSearch(
          [f.studentName, f.subjectName, f.date, f.studentGrade, f.studentGroup, f.studentMatricula],
          historySearch
        );
      }
      return true;
    });
  }, [followups, historyRiskFilter, historySearch]);

  const viewingDetailMetrics = useMemo(() => {
    if (!viewingFollowup) return null;
    const metrics = calculateFollowupMetrics(viewingFollowup);
    const advice = generatePedagogicalAdvice(
      metrics.criticalFlags,
      metrics.moderateFlags,
      viewingFollowup.disciplinar.situacionDisciplinar !== 'No'
        ? [viewingFollowup.disciplinar.situacionDisciplinar]
        : [],
      viewingFollowup.emocionalSocial.requiereTutoria !== 'No'
        ? [viewingFollowup.emocionalSocial.requiereTutoria]
        : []
    );
    return { metrics, advice };
  }, [viewingFollowup]);

  const showError = (fieldId: string) =>
    missingIds.includes(fieldId) && (attemptedSubmit || Boolean(touchedFields[fieldId]));

  return (
    <div ref={formTopRef} className="space-y-5 pb-12">
      {/* Top Sub-Navigation & Stats Strip */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-black text-slate-900 uppercase tracking-tight">
            Seguimiento del Desempeño
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isOwnerSuperAdmin && (
            <>
              <button
                type="button"
                onClick={handleFillDemoForm}
                disabled={isGeneratingDemo}
                className="px-3 py-2 rounded-xl bg-white border border-blue-300 hover:bg-blue-50 text-blue-800 text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                title="Llenar este formulario con un alumno real y respuestas aleatorias"
              >
                <Wand2 size={14} />
                <span>Llenar Demo</span>
              </button>
              <button
                type="button"
                onClick={handleGenerateDemoBatch}
                disabled={isGeneratingDemo}
                className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:border-blue-600 hover:text-blue-800 text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                title="Generar varios seguimientos guardados con alumnos reales para demostración"
              >
                <Sparkles size={14} className="text-blue-700" />
                <span>{isGeneratingDemo ? 'Generando...' : 'Generar Historial Demo'}</span>
              </button>
              {demoFollowups.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearDemoBatch}
                  disabled={isGeneratingDemo}
                  className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:border-rose-400 hover:text-rose-700 text-slate-600 text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 size={13} />
                  <span>Limpiar Demo ({demoFollowups.length})</span>
                </button>
              )}
            </>
          )}

          {canViewAll && (
            <Link
              to="/control-escolar?tab=followups"
              className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:border-blue-600 hover:text-blue-800 text-slate-700 text-xs font-bold transition-all flex items-center gap-1.5"
            >
              <Sparkles size={14} className="text-blue-700" />
              <span>Ver Informes Global</span>
            </Link>
          )}

          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl w-fit">
            <button
              type="button"
              onClick={() => setSubTab('form')}
              className={cn(
                'px-3.5 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer',
                subTab === 'form'
                  ? 'bg-blue-800 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <Plus size={14} />
              <span>{editingFollowupId ? 'Editando Seguimiento' : 'Nuevo Seguimiento'}</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('history')}
              className={cn(
                'px-3.5 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer',
                subTab === 'history'
                  ? 'bg-blue-800 text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              )}
            >
              <History size={14} />
              <span>Historial</span>
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded-md text-[10px] font-black',
                  subTab === 'history'
                    ? 'bg-white/20 text-white'
                    : 'bg-white text-slate-700 border border-slate-200'
                )}
              >
                {followups.length}
              </span>
            </button>
          </div>
        </div>
      </div>

      {subTab === 'form' ? (
        eligibleStudents.length === 0 || eligibleSubjects.length === 0 ? (
          <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center shadow-xs">
            <AlertCircle className="mx-auto text-amber-500 mb-2" size={32} />
            <h3 className="text-sm font-black text-amber-900 uppercase">
              Sin grupos o materias habilitadas para Seguimiento
            </h3>
            <p className="text-xs text-amber-700 mt-1 max-w-lg mx-auto font-medium">
              Tu cuenta aún no tiene alumnos o materias asignadas en niveles con el módulo de Seguimiento activo. Solicita a Control Escolar o Administración verificar tu asignación en Gestión de Colaboradores.
            </p>
          </div>
        ) : (
          <form noValidate onSubmit={handleSubmit} className="space-y-6 max-w-4xl mx-auto">
            {/* Live validation announcement region */}
            <div role="status" aria-live="polite" className="sr-only">
              {validationAnnouncement}
            </div>

            {editingFollowupId && (
              <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-blue-950 text-xs font-bold">
                  <Edit3 size={16} className="text-blue-800 shrink-0" />
                  <span>
                    Estás editando un seguimiento guardado anteriormente. Los cambios actualizarán el expediente en Control Escolar.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => resetForm(false)}
                  className="px-3 py-1.5 rounded-xl bg-white border border-blue-300 text-blue-900 text-xs font-black hover:bg-blue-100 transition-all cursor-pointer"
                >
                  Cancelar edición
                </button>
              </div>
            )}

            {/* BLOQUE 1: DATOS GENERALES */}
            <section className="bg-white rounded-2xl border border-slate-200 shadow-xs relative z-30">
              <div className="bg-blue-900 text-white px-5 py-3.5 rounded-t-2xl flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black uppercase tracking-wide">
                    1. Datos Generales del Reporte
                  </h3>
                  <p className="text-[11px] text-blue-100/85 font-medium">
                    Los datos del docente se vinculan automáticamente. Busca un alumno de tus grupos asignados.
                  </p>
                </div>
                <span className="text-[10px] font-black uppercase px-2.5 py-1 rounded-lg bg-blue-950/70 border border-blue-700/70 text-blue-50">
                  {answeredRequired} / {totalRequired} obligatorios
                </span>
              </div>

              <div className="p-5 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Docente que reporta (auto-llenado, solo lectura) */}
                  <div>
                    <label
                      htmlFor="seguimiento-teacher"
                      className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1.5"
                    >
                      Docente que reporta
                    </label>
                    <div
                      id="seguimiento-teacher"
                      className="w-full px-3.5 py-2.5 bg-slate-100 border border-slate-200 rounded-xl text-sm font-bold text-slate-800 flex items-center justify-between gap-2"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <User size={15} className="text-blue-800 shrink-0" />
                        <span className="truncate">{userProfile?.name || userProfile?.email || 'Docente'}</span>
                      </span>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-slate-200 text-slate-700 shrink-0">
                        Verificado
                      </span>
                    </div>
                  </div>

                  {/* Fecha editable */}
                  <div id="field-date">
                    <label
                      htmlFor="seguimiento-date"
                      className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1.5"
                    >
                      Fecha del reporte <span className="text-rose-600">*</span>
                    </label>
                    <input
                      id="seguimiento-date"
                      name="date"
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      onBlur={() => setTouchedFields((prev) => ({ ...prev, 'field-date': true }))}
                      aria-invalid={showError('field-date') ? 'true' : 'false'}
                      aria-describedby={showError('field-date') ? 'err-field-date' : undefined}
                      className={cn(
                        'w-full px-3.5 py-2.5 bg-white border rounded-xl text-sm font-bold text-slate-900 outline-none focus:ring-2 transition-all min-h-[44px]',
                        showError('field-date')
                          ? 'border-rose-500 bg-rose-50/40 focus:ring-rose-200'
                          : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                      )}
                    />
                    {showError('field-date') && (
                      <p id="err-field-date" className="mt-1 text-xs font-bold text-rose-600 flex items-center gap-1">
                        <AlertCircle size={13} /> Selecciona una fecha válida para el seguimiento.
                      </p>
                    )}
                  </div>
                </div>

                {/* Buscador de Alumno + Selector de Materia */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                  {/* Buscador de Alumno */}
                  <div id="field-student" ref={studentComboboxRef} className="relative z-40">
                    <label
                      htmlFor="seguimiento-student-search"
                      className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1.5"
                    >
                      Nombre del alumno <span className="text-rose-600">*</span>
                    </label>

                    {selectedStudent ? (
                      <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl flex items-center justify-between gap-3 min-h-[48px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {selectedStudent.photoUrl ? (
                            <img
                              src={selectedStudent.photoUrl}
                              alt=""
                              className="w-9 h-9 rounded-lg object-cover border border-blue-200 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-blue-800 text-white flex items-center justify-center font-black text-xs shrink-0">
                              {(selectedStudent.name || selectedStudent.lastName || 'A').charAt(0)}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-black text-slate-900 uppercase truncate">
                              {formatStudentFullName(selectedStudent)}
                            </p>
                            <p className="text-[11px] font-bold text-blue-900 truncate">
                              {selectedStudent.level} · {selectedStudent.grade}{' '}
                              {selectedStudent.group ? `${selectedStudent.group}` : ''}
                              {selectedStudent.matricula ? ` · Mat. ${selectedStudent.matricula}` : ''}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStudentId('');
                            setStudentSearch('');
                            setIsStudentDropdownOpen(true);
                          }}
                          className="px-2.5 py-1.5 bg-white border border-blue-200 hover:bg-blue-100 text-blue-900 rounded-lg text-[11px] font-black uppercase cursor-pointer shrink-0 transition-all"
                        >
                          Cambiar
                        </button>
                      </div>
                    ) : (
                      <div className="relative">
                        <Search
                          className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                          size={16}
                        />
                        <input
                          id="seguimiento-student-search"
                          type="search"
                          role="combobox"
                          aria-expanded={isStudentDropdownOpen}
                          aria-controls="student-search-listbox"
                          aria-autocomplete="list"
                          aria-invalid={showError('field-student') ? 'true' : 'false'}
                          aria-describedby={showError('field-student') ? 'err-field-student' : 'help-field-student'}
                          placeholder="Buscar alumno de tus grupos asignados..."
                          value={studentSearch}
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          onFocus={() => setIsStudentDropdownOpen(true)}
                          onChange={(e) => {
                            setStudentSearch(e.target.value);
                            setIsStudentDropdownOpen(true);
                          }}
                          onBlur={() => setTouchedFields((prev) => ({ ...prev, 'field-student': true }))}
                          className={cn(
                            'w-full pl-10 pr-4 py-2.5 bg-white border rounded-xl text-sm font-bold text-slate-900 outline-none focus:ring-2 transition-all min-h-[48px]',
                            showError('field-student')
                              ? 'border-rose-500 bg-rose-50/40 focus:ring-rose-200'
                              : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                          )}
                        />

                        {isStudentDropdownOpen && (
                          <ul
                            id="student-search-listbox"
                            role="listbox"
                            className="absolute z-50 left-0 right-0 mt-1.5 max-h-80 overflow-y-auto bg-white border-2 border-blue-200 rounded-xl shadow-2xl divide-y divide-slate-100"
                          >
                            <li className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center justify-between sticky top-0 z-10">
                              <span>{availableStudentsForSearch.length} alumno(s) encontrados</span>
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  setIsStudentDropdownOpen(false);
                                }}
                                className="text-slate-500 hover:text-slate-800 cursor-pointer"
                              >
                                Cerrar
                              </button>
                            </li>
                            {availableStudentsForSearch.length === 0 ? (
                              <li className="p-4 text-xs text-slate-500 text-center font-medium">
                                No se encontraron alumnos en tus grupos asignados con ese criterio.
                              </li>
                            ) : (
                              availableStudentsForSearch.map((st) => (
                                <li key={st.id} role="option" aria-selected={selectedStudentId === st.id}>
                                  <button
                                    type="button"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => {
                                      setSelectedStudentId(st.id);
                                      setStudentSearch('');
                                      setIsStudentDropdownOpen(false);
                                    }}
                                    className="w-full px-3.5 py-2.5 text-left hover:bg-blue-50/80 transition-colors flex items-center justify-between gap-2 cursor-pointer"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-xs font-black text-slate-900 uppercase truncate">
                                        {formatStudentFullName(st)}
                                      </p>
                                      <p className="text-[11px] text-slate-500 font-bold">
                                        {st.level} · {st.grade} {st.group || ''}
                                        {st.matricula ? ` · Mat. ${st.matricula}` : ''}
                                      </p>
                                    </div>
                                    <span className="text-[10px] font-black uppercase text-blue-800 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded shrink-0">
                                      Seleccionar
                                    </span>
                                  </button>
                                </li>
                              ))
                            )}
                          </ul>
                        )}
                      </div>
                    )}

                    <p id="help-field-student" className="mt-1 text-[11px] text-slate-500 font-medium">
                      {selectedSubject && !selectedStudentId
                        ? `Filtrado por alumnos inscritos en ${selectedSubject.name}.`
                        : 'Solo se muestran alumnos de los grupos donde impartes clase.'}
                    </p>
                    {showError('field-student') && (
                      <p id="err-field-student" className="mt-1 text-xs font-bold text-rose-600 flex items-center gap-1">
                        <AlertCircle size={13} /> Debes seleccionar un alumno de tu lista.
                      </p>
                    )}
                  </div>

                  {/* Materia vinculada al docente */}
                  <div id="field-subject">
                    <label
                      htmlFor="seguimiento-subject"
                      className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1.5"
                    >
                      Materia <span className="text-rose-600">*</span>
                    </label>
                    <select
                      id="seguimiento-subject"
                      name="subjectId"
                      required
                      value={selectedSubjectId}
                      onChange={(e) => setSelectedSubjectId(e.target.value)}
                      onBlur={() => setTouchedFields((prev) => ({ ...prev, 'field-subject': true }))}
                      aria-invalid={showError('field-subject') ? 'true' : 'false'}
                      aria-describedby={showError('field-subject') ? 'err-field-subject' : 'help-field-subject'}
                      className={cn(
                        'w-full px-3.5 py-2.5 bg-white border rounded-xl text-sm font-bold text-slate-900 outline-none focus:ring-2 transition-all min-h-[48px] cursor-pointer',
                        showError('field-subject')
                          ? 'border-rose-500 bg-rose-50/40 focus:ring-rose-200'
                          : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                      )}
                    >
                      <option value="">Selecciona una materia asignada...</option>
                      {availableSubjectsForForm.map((subj) => (
                        <option key={subj.id} value={subj.id}>
                          {subj.name} ({subj.level})
                        </option>
                      ))}
                    </select>
                    <p id="help-field-subject" className="mt-1 text-[11px] text-slate-500 font-medium">
                      {selectedStudent
                        ? `Materias vinculadas a ${selectedStudent.grade} ${selectedStudent.group || ''}.`
                        : 'Solo aparecen materias asignadas o vinculadas a tu usuario.'}
                    </p>
                    {showError('field-subject') && (
                      <p id="err-field-subject" className="mt-1 text-xs font-bold text-rose-600 flex items-center gap-1">
                        <AlertCircle size={13} /> Selecciona la materia desde la cual reportas.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* BLOQUE 2: ÁREA DISCIPLINAR */}
            <section
              aria-labelledby="heading-area-disciplinar"
              className="bg-white rounded-2xl border border-slate-200 shadow-xs relative z-10"
            >
              <div className="bg-blue-900 text-white px-5 py-3.5 rounded-t-2xl flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldAlert size={17} className="text-blue-200" />
                  <h3 id="heading-area-disciplinar" className="text-sm font-black uppercase tracking-wide">
                    2. Área Disciplinar
                  </h3>
                </div>
                <span className="text-[11px] text-blue-100/85 font-semibold">
                  Escala del 1 (Bajo) al 3 (Alto)
                </span>
              </div>

              <div className="p-5 space-y-4">
                <ScaleLegendBox items={FOLLOWUP_SCALE_LEGEND} />

                <div className="space-y-3">
                  {DISCIPLINAR_QUESTIONS.map((q, idx) => (
                    <ScaleQuestionCard
                      key={q.key}
                      id={`q-disciplinar-${q.key}`}
                      index={idx + 1}
                      label={q.label}
                      value={answers.disciplinar[q.key]}
                      polarity="positive"
                      invalid={showError(`q-disciplinar-${q.key}`)}
                      onChange={(val) => setScaleAnswer('disciplinar', q.key, val)}
                    />
                  ))}
                </div>

                {/* Situación disciplinar (Opción única) */}
                <fieldset
                  id="q-disciplinar-situacionDisciplinar"
                  className={cn(
                    'p-4 rounded-xl border transition-all',
                    showError('q-disciplinar-situacionDisciplinar')
                      ? 'border-rose-400 bg-rose-50/40'
                      : 'border-slate-200 bg-slate-50/60'
                  )}
                >
                  <legend className="text-sm font-black text-slate-900 mb-3">
                    ¿Se ha presentado alguna situación disciplinar durante este período?{' '}
                    <span className="text-rose-600">*</span>
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {DISCIPLINARY_SITUATION_OPTIONS.map((opt) => {
                      const checked = situacionDisciplinar === opt;
                      return (
                        <label
                          key={opt}
                          className={cn(
                            'flex items-center gap-3 px-4 py-3 rounded-xl border cursor-pointer transition-all min-h-[48px] text-sm font-bold',
                            checked
                              ? 'bg-blue-800 text-white border-blue-800 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-300 hover:border-blue-500'
                          )}
                        >
                          <input
                            type="radio"
                            name="situacionDisciplinar"
                            value={opt}
                            checked={checked}
                            onChange={() => setSituacionDisciplinar(opt)}
                            className="w-4 h-4 accent-blue-700 cursor-pointer"
                          />
                          <span>{opt}</span>
                        </label>
                      );
                    })}
                  </div>
                  {showError('q-disciplinar-situacionDisciplinar') && (
                    <p className="mt-2 text-xs font-bold text-rose-600 flex items-center gap-1">
                      <AlertCircle size={13} /> Selecciona una opción para continuar.
                    </p>
                  )}
                </fieldset>

                {/* Descripción breve de la situación */}
                <div id="q-disciplinar-descripcionSituacion">
                  <label
                    htmlFor="txt-descripcion-situacion"
                    className="block text-sm font-black text-slate-800 mb-1.5"
                  >
                    Describe brevemente la situación, si aplica{' '}
                    {situacionDisciplinar && situacionDisciplinar !== 'No' ? (
                      <span className="text-rose-600 text-xs font-black uppercase ml-1">
                        * Obligatorio por situación reportada
                      </span>
                    ) : (
                      <span className="text-slate-400 text-xs font-semibold ml-1">(Opcional si eligió No)</span>
                    )}
                  </label>
                  <textarea
                    id="txt-descripcion-situacion"
                    rows={3}
                    value={descripcionSituacion}
                    onChange={(e) => setDescripcionSituacion(e.target.value)}
                    onBlur={() =>
                      setTouchedFields((prev) => ({
                        ...prev,
                        'q-disciplinar-descripcionSituacion': true
                      }))
                    }
                    aria-invalid={showError('q-disciplinar-descripcionSituacion') ? 'true' : 'false'}
                    placeholder="Describe de manera objetiva qué ocurrió, fechas aproximadas o acuerdos previos..."
                    className={cn(
                      'w-full px-3.5 py-2.5 bg-white border rounded-xl text-sm font-medium text-slate-900 outline-none focus:ring-2 transition-all',
                      showError('q-disciplinar-descripcionSituacion')
                        ? 'border-rose-500 bg-rose-50/40 focus:ring-rose-200'
                        : 'border-slate-300 focus:border-blue-700 focus:ring-blue-100'
                    )}
                  />
                  {showError('q-disciplinar-descripcionSituacion') && (
                    <p className="mt-1 text-xs font-bold text-rose-600 flex items-center gap-1">
                      <AlertCircle size={13} /> Describe brevemente la situación disciplinar reportada.
                    </p>
                  )}
                </div>
              </div>
            </section>

            {/* BLOQUE 3: ÁREA ACADÉMICA */}
            <section
              aria-labelledby="heading-area-academica"
              className="bg-white rounded-2xl border border-slate-200 shadow-xs relative z-10"
            >
              <div className="bg-blue-900 text-white px-5 py-3.5 rounded-t-2xl flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen size={17} className="text-blue-200" />
                  <h3 id="heading-area-academica" className="text-sm font-black uppercase tracking-wide">
                    3. Área Académica
                  </h3>
                </div>
                <span className="text-[11px] text-blue-100/85 font-semibold">
                  10 indicadores de desempeño académico
                </span>
              </div>

              <div className="p-5 space-y-4">
                <ScaleLegendBox items={FOLLOWUP_SCALE_LEGEND} />

                <div className="space-y-3">
                  {ACADEMICA_QUESTIONS.map((q, idx) => (
                    <ScaleQuestionCard
                      key={q.key}
                      id={`q-academica-${q.key}`}
                      index={idx + 1}
                      label={q.label}
                      value={answers.academica[q.key]}
                      polarity="positive"
                      invalid={showError(`q-academica-${q.key}`)}
                      onChange={(val) => setScaleAnswer('academica', q.key, val)}
                    />
                  ))}
                </div>

                <div>
                  <label
                    htmlFor="txt-observaciones-academica"
                    className="block text-sm font-black text-slate-800 mb-1.5"
                  >
                    Observaciones del Área Académica{' '}
                    <span className="text-slate-400 text-xs font-semibold ml-1">(Opcional)</span>
                  </label>
                  <textarea
                    id="txt-observaciones-academica"
                    rows={3}
                    value={observacionesAcademica}
                    onChange={(e) => setObservacionesAcademica(e.target.value)}
                    placeholder="Comentarios sobre avances, entregas pendientes, fortalezas académicas o temas a reforzar..."
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-medium text-slate-900 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100 transition-all"
                  />
                </div>
              </div>
            </section>

            {/* BLOQUE 4: ÁREA EMOCIONAL / SOCIAL */}
            <section
              aria-labelledby="heading-area-emocional"
              className="bg-white rounded-2xl border border-slate-200 shadow-xs relative z-10"
            >
              <div className="bg-blue-900 text-white px-5 py-3.5 rounded-t-2xl flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HeartHandshake size={17} className="text-blue-200" />
                  <h3 id="heading-area-emocional" className="text-sm font-black uppercase tracking-wide">
                    4. Área Emocional / Social
                  </h3>
                </div>
                <span className="text-[11px] text-blue-100/85 font-semibold">
                  Integración, estado socioemocional y tutoría
                </span>
              </div>

              <div className="p-5 space-y-4">
                <ScaleLegendBox items={FOLLOWUP_SCALE_LEGEND} />

                <div className="space-y-3">
                  {EMOCIONAL_QUESTIONS.map((q, idx) => (
                    <ScaleQuestionCard
                      key={q.key}
                      id={`q-emocionalSocial-${q.key}`}
                      index={idx + 1}
                      label={q.label}
                      value={answers.emocionalSocial[q.key]}
                      polarity={q.polarity}
                      invalid={showError(`q-emocionalSocial-${q.key}`)}
                      onChange={(val) => setScaleAnswer('emocionalSocial', q.key, val)}
                    />
                  ))}
                </div>

                {/* Solicitud de tutoría */}
                <fieldset
                  id="q-emocionalSocial-requiereTutoria"
                  className={cn(
                    'p-4 rounded-xl border transition-all',
                    showError('q-emocionalSocial-requiereTutoria')
                      ? 'border-rose-400 bg-rose-50/40'
                      : 'border-slate-200 bg-slate-50/60'
                  )}
                >
                  <legend className="text-sm font-black text-slate-900 mb-3">
                    ¿Consideras que este alumno requiere atención o seguimiento por parte de tutoría?{' '}
                    <span className="text-rose-600">*</span>
                  </legend>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {TUTORIA_NEED_OPTIONS.map((opt) => {
                      const checked = requiereTutoria === opt;
                      return (
                        <label
                          key={opt}
                          className={cn(
                            'flex items-center gap-3 px-4 py-3 rounded-xl border cursor-pointer transition-all min-h-[48px] text-sm font-bold',
                            checked
                              ? 'bg-blue-800 text-white border-blue-800 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-300 hover:border-blue-500'
                          )}
                        >
                          <input
                            type="radio"
                            name="requiereTutoria"
                            value={opt}
                            checked={checked}
                            onChange={() => setRequiereTutoria(opt)}
                            className="w-4 h-4 accent-blue-700 cursor-pointer"
                          />
                          <span>{opt}</span>
                        </label>
                      );
                    })}
                  </div>
                  {showError('q-emocionalSocial-requiereTutoria') && (
                    <p className="mt-2 text-xs font-bold text-rose-600 flex items-center gap-1">
                      <AlertCircle size={13} /> Selecciona si el alumno requiere atención de tutoría.
                    </p>
                  )}
                </fieldset>

                <div>
                  <label
                    htmlFor="txt-observaciones-emocional"
                    className="block text-sm font-black text-slate-800 mb-1.5"
                  >
                    Observaciones Emocional / Social{' '}
                    <span className="text-slate-400 text-xs font-semibold ml-1">(Opcional)</span>
                  </label>
                  <textarea
                    id="txt-observaciones-emocional"
                    rows={3}
                    value={observacionesEmocional}
                    onChange={(e) => setObservacionesEmocional(e.target.value)}
                    placeholder="Observaciones adicionales sobre integración, estado de ánimo o recomendaciones para tutoría..."
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm font-medium text-slate-900 outline-none focus:border-blue-700 focus:ring-2 focus:ring-blue-100 transition-all"
                  />
                </div>
              </div>
            </section>

            {/* Footer Actions (Sticky Floating Bar) */}
            <div
              className="bg-gradient-to-r from-white via-white to-blue-50/95 backdrop-blur-md border-2 border-blue-800/50 ring-2 ring-white/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sticky bottom-3 z-20"
              style={{
                boxShadow:
                  '0 -12px 28px -8px rgba(30, 58, 138, 0.20), 0 18px 40px -10px rgba(15, 23, 42, 0.35)'
              }}
            >
              <div className="flex flex-col gap-1.5">
                <div className="text-xs font-bold text-slate-700 flex items-center gap-2">
                  {missingIds.length === 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-blue-900 font-black">
                      <CheckCircle2 size={16} className="text-blue-700" /> Formulario completo y listo para guardar
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-slate-700">
                      <ClipboardCheck size={16} className="text-blue-800" />
                      Avance: <strong className="text-slate-900">{answeredRequired}</strong> de{' '}
                      <strong className="text-slate-900">{totalRequired}</strong> obligatorios
                    </span>
                  )}
                </div>
                <div className="w-full sm:w-64 h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-800 rounded-full transition-all duration-300"
                    style={{
                      width: `${totalRequired > 0 ? Math.min(100, Math.round((answeredRequired / totalRequired) * 100)) : 0}%`
                    }}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2.5 justify-end">
                <button
                  type="button"
                  onClick={() => resetForm(false)}
                  disabled={isSubmitting}
                  className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  <RotateCcw size={14} />
                  Limpiar
                </button>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2.5 rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-md shadow-blue-950/25 cursor-pointer transition-all disabled:opacity-60"
                >
                  {isSubmitting ? (
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Save size={15} />
                  )}
                  <span>
                    {isSubmitting
                      ? 'Guardando...'
                      : editingFollowupId
                        ? 'Guardar Cambios'
                        : 'Guardar Seguimiento'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        )
      ) : (
        /* HISTORIAL DE SEGUIMIENTOS DEL DOCENTE */
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={15} />
              <input
                type="search"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                placeholder="Buscar por alumno, materia o fecha..."
                className="w-full pl-10 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold outline-none focus:bg-white focus:border-blue-700"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(['todos', 'alto', 'medio', 'bajo'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setHistoryRiskFilter(level)}
                  className={cn(
                    'px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wider border transition-all cursor-pointer',
                    historyRiskFilter === level
                      ? 'bg-blue-800 text-white border-blue-800'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  )}
                >
                  {level === 'todos' ? 'Todos' : RISK_BADGE_MAP[level].label}
                </button>
              ))}
            </div>
          </div>

          {loadingHistory ? (
            <div className="py-16 text-center text-slate-400 text-xs font-bold">
              Cargando historial de seguimientos...
            </div>
          ) : filteredHistory.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center shadow-xs">
              <History className="mx-auto text-slate-300 mb-3" size={36} />
              <h3 className="text-sm font-black text-slate-800 uppercase">
                Sin seguimientos registrados
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                {followups.length === 0
                  ? 'Aún no has guardado reportes de seguimiento en este ciclo escolar. Crea uno desde "Nuevo Seguimiento".'
                  : 'Ningún reporte coincide con los filtros de búsqueda actuales.'}
              </p>
              {followups.length === 0 && (
                <button
                  type="button"
                  onClick={() => setSubTab('form')}
                  className="mt-4 px-4 py-2 bg-blue-800 hover:bg-blue-900 text-white rounded-xl text-xs font-black uppercase tracking-wider cursor-pointer"
                >
                  Registrar Primer Seguimiento
                </button>
              )}
            </div>
          ) : (
            <div
              role="region"
              aria-label="Historial de seguimientos registrados"
              tabIndex={0}
              className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-x-auto"
            >
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500 sticky top-0">
                  <tr>
                    <th className="px-4 py-3">Fecha</th>
                    <th className="px-4 py-3">Alumno y Grupo</th>
                    <th className="px-4 py-3">Materia</th>
                    <th className="px-4 py-3 text-center">Áreas (D / A / E)</th>
                    <th className="px-4 py-3">Situación / Tutoría</th>
                    <th className="px-4 py-3">Estado</th>
                    <th className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredHistory.map((item) => {
                    const m = calculateFollowupMetrics(item);
                    const badge = RISK_BADGE_MAP[m.riskLevel];
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="px-4 py-3 font-mono font-bold text-slate-700 whitespace-nowrap">
                          {item.date}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-black text-slate-900 uppercase">{item.studentName}</p>
                          <p className="text-[11px] font-bold text-slate-500">
                            {item.studentLevel} · {item.studentGrade} {item.studentGroup || ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-bold text-slate-700">{item.subjectName}</td>
                        <td className="px-4 py-3 text-center font-mono font-bold text-slate-700 whitespace-nowrap">
                          <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded">
                            {m.disciplinarScore}%
                          </span>{' '}
                          <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded">
                            {m.academicaScore}%
                          </span>{' '}
                          <span className="px-2 py-0.5 bg-slate-100 border border-slate-200 rounded">
                            {m.emocionalScore}%
                          </span>
                        </td>
                        <td className="px-4 py-3 space-y-1">
                          {item.disciplinar.situacionDisciplinar !== 'No' && (
                            <span className="block w-fit text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                              Disc: {item.disciplinar.situacionDisciplinar}
                            </span>
                          )}
                          {item.emocionalSocial.requiereTutoria !== 'No' && (
                            <span className="block w-fit text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                              Tutoría: {item.emocionalSocial.requiereTutoria}
                            </span>
                          )}
                          {item.disciplinar.situacionDisciplinar === 'No' &&
                            item.emocionalSocial.requiereTutoria === 'No' && (
                              <span className="text-[11px] text-slate-400 font-medium">Sin alertas</span>
                            )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-black uppercase',
                              badge.bg
                            )}
                          >
                            <span className={cn('w-1.5 h-1.5 rounded-full', badge.dot)} />
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setViewingFollowup(item)}
                              title="Ver detalle completo y consejos"
                              className="p-2 rounded-lg text-slate-600 hover:text-blue-800 hover:bg-blue-50 transition-colors cursor-pointer"
                            >
                              <Eye size={15} />
                            </button>
                            {canManage && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleLoadForEdit(item)}
                                  title="Editar seguimiento"
                                  className="p-2 rounded-lg text-slate-600 hover:text-blue-800 hover:bg-blue-50 transition-colors cursor-pointer"
                                >
                                  <Edit3 size={15} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(item)}
                                  title="Eliminar seguimiento"
                                  className="p-2 rounded-lg text-slate-500 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL DETALLE COMPLETO */}
      {viewingFollowup && viewingDetailMetrics && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-followup-detail-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-blue-900 text-white flex items-center justify-between gap-3">
              <div>
                <h3 id="modal-followup-detail-title" className="text-sm font-black uppercase tracking-wide">
                  Detalle de Seguimiento — {viewingFollowup.studentName}
                </h3>
                <p className="text-[11px] text-blue-100/85 font-medium">
                  {viewingFollowup.studentLevel} · {viewingFollowup.studentGrade}{' '}
                  {viewingFollowup.studentGroup || ''} | Materia: {viewingFollowup.subjectName} | Fecha:{' '}
                  {viewingFollowup.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewingFollowup(null)}
                className="p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-blue-800 cursor-pointer"
                aria-label="Cerrar ventana"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-xs">
              {/* Area Scores */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[10px] font-black uppercase text-slate-500">Área Disciplinar</p>
                  <p className="text-xl font-black text-blue-900 mt-0.5">
                    {viewingDetailMetrics.metrics.disciplinarScore}%
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[10px] font-black uppercase text-slate-500">Área Académica</p>
                  <p className="text-xl font-black text-blue-900 mt-0.5">
                    {viewingDetailMetrics.metrics.academicaScore}%
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                  <p className="text-[10px] font-black uppercase text-slate-500">Área Emocional / Social</p>
                  <p className="text-xl font-black text-blue-900 mt-0.5">
                    {viewingDetailMetrics.metrics.emocionalScore}%
                  </p>
                </div>
              </div>

              {/* Answers Breakdown */}
              {[
                {
                  title: 'Área Disciplinar',
                  questions: DISCIPLINAR_QUESTIONS,
                  data: viewingFollowup.disciplinar as Record<string, any>,
                  extra: [
                    { label: 'Situación disciplinar en el periodo', val: viewingFollowup.disciplinar.situacionDisciplinar },
                    viewingFollowup.disciplinar.descripcionSituacion
                      ? { label: 'Descripción de la situación', val: viewingFollowup.disciplinar.descripcionSituacion }
                      : null
                  ].filter(Boolean) as Array<{ label: string; val: string }>
                },
                {
                  title: 'Área Académica',
                  questions: ACADEMICA_QUESTIONS,
                  data: viewingFollowup.academica as Record<string, any>,
                  extra: viewingFollowup.academica.observaciones
                    ? [{ label: 'Observaciones académicas', val: viewingFollowup.academica.observaciones }]
                    : []
                },
                {
                  title: 'Área Emocional / Social',
                  questions: EMOCIONAL_QUESTIONS,
                  data: viewingFollowup.emocionalSocial as Record<string, any>,
                  extra: [
                    { label: 'Atención o seguimiento por tutoría', val: viewingFollowup.emocionalSocial.requiereTutoria },
                    viewingFollowup.emocionalSocial.observaciones
                      ? { label: 'Observaciones emocional / social', val: viewingFollowup.emocionalSocial.observaciones }
                      : null
                  ].filter(Boolean) as Array<{ label: string; val: string }>
                }
              ].map((sec) => (
                <div key={sec.title} className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="px-4 py-2 bg-slate-100 font-black uppercase text-slate-800 text-[11px]">
                    {sec.title}
                  </div>
                  <div className="divide-y divide-slate-100">
                    {sec.questions.map((q) => {
                      const val = sec.data[q.key] as FollowupScaleValue;
                      const isBad =
                        (q.polarity === 'positive' && val === 1) || (q.polarity === 'alert' && val === 3);
                      return (
                        <div key={q.key} className="px-4 py-2 flex items-center justify-between gap-3">
                          <span className="font-medium text-slate-700">{q.label}</span>
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded border font-black text-[10px] uppercase shrink-0',
                              isBad
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            )}
                          >
                            {val} – {val === 1 ? 'Bajo' : val === 2 ? 'Medio' : 'Alto'}
                            {q.polarity === 'alert' && val === 3 ? ' (Alerta)' : ''}
                          </span>
                        </div>
                      );
                    })}
                    {sec.extra.map((ex, i) => (
                      <div key={i} className="px-4 py-2.5 bg-slate-50/70">
                        <span className="block text-[10px] font-black uppercase text-slate-500">
                          {ex.label}
                        </span>
                        <p className="text-slate-800 font-semibold mt-0.5 whitespace-pre-wrap">{ex.val}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {/* Plan de acción directo */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center gap-2 text-blue-900 font-black uppercase text-[11px]">
                  <Sparkles size={14} className="text-blue-800" />
                  Plan de Acción Directo
                </div>
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500">
                    <tr>
                      <th className="px-4 py-2">Acción sugerida</th>
                      <th className="px-4 py-2 whitespace-nowrap">Responsable</th>
                      <th className="px-4 py-2 whitespace-nowrap">Prioridad</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {viewingDetailMetrics.advice.map((adv) => (
                      <tr key={adv.id}>
                        <td className="px-4 py-2.5">
                          <p className="font-black text-slate-900">{adv.title}</p>
                          <p className="text-slate-600 mt-0.5">{adv.description}</p>
                        </td>
                        <td className="px-4 py-2.5 font-bold text-slate-700 whitespace-nowrap">
                          {adv.actor}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span
                            className={cn(
                              'text-[10px] font-black uppercase px-2 py-0.5 rounded border',
                              adv.priority === 'urgente'
                                ? 'bg-blue-800 text-white border-blue-800'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            )}
                          >
                            {adv.priority}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
              {canManage && (
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingFollowup;
                    setViewingFollowup(null);
                    handleLoadForEdit(target);
                  }}
                  className="px-4 py-2 rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-xs font-black uppercase cursor-pointer flex items-center gap-1.5"
                >
                  <Edit3 size={14} /> Editar Seguimiento
                </button>
              )}
              <button
                type="button"
                onClick={() => setViewingFollowup(null)}
                className="px-4 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-black uppercase cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL CONFIRMACIÓN DE ELIMINACIÓN */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-delete-followup-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 id="modal-delete-followup-title" className="text-sm font-black text-slate-900 uppercase">
                  ¿Eliminar seguimiento?
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Se eliminará permanentemente el reporte de <strong>{deleteTarget.studentName}</strong> ({deleteTarget.subjectName}, fecha {deleteTarget.date}). Esta acción no se puede deshacer.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black uppercase cursor-pointer disabled:opacity-50"
              >
                {isDeleting ? 'Eliminando...' : 'Sí, Eliminar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================================
   SUBCOMPONENTES REUTILIZABLES DEL FORMULARIO DE SEGUIMIENTO
   ============================================================================ */

function ScaleLegendBox({
  items
}: {
  items: Array<{ value: FollowupScaleValue; short: string; desc: string }>;
}) {
  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs text-slate-700 space-y-1">
      <p className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
        <Info size={12} className="text-blue-800" />
        En la escala del 1 al 3 donde:
      </p>
      <ul className="grid grid-cols-1 md:grid-cols-3 gap-1.5 pt-0.5 text-[11px]">
        {items.map((it) => (
          <li key={it.value} className="bg-white border border-slate-200/80 rounded-lg px-2.5 py-1.5 font-medium">
            {it.desc}
          </li>
        ))}
      </ul>
    </div>
  );
}

interface ScaleQuestionCardProps {
  id: string;
  index: number;
  label: string;
  value?: FollowupScaleValue;
  polarity: 'positive' | 'alert';
  invalid: boolean;
  onChange: (val: FollowupScaleValue) => void;
}

function ScaleQuestionCard({
  id,
  index,
  label,
  value,
  polarity,
  invalid,
  onChange
}: ScaleQuestionCardProps) {
  const legendItems = polarity === 'alert' ? FOLLOWUP_ALERT_SCALE_LEGEND : FOLLOWUP_SCALE_LEGEND;
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const labelId = `${id}-label`;

  const handleRadioKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      const nextIdx = (currentIdx + 1) % legendItems.length;
      onChange(legendItems[nextIdx].value);
      radioRefs.current[nextIdx]?.focus();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      const prevIdx = (currentIdx - 1 + legendItems.length) % legendItems.length;
      onChange(legendItems[prevIdx].value);
      radioRefs.current[prevIdx]?.focus();
    }
  };

  return (
    <div
      id={id}
      className={cn(
        'p-4 rounded-xl border transition-all',
        invalid
          ? 'border-rose-400 bg-rose-50/40'
          : value
            ? 'border-blue-300 bg-blue-50/20'
            : 'border-slate-200 bg-white'
      )}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1.5 min-w-0">
          <p id={labelId} className="text-sm font-black text-slate-900">
            <span className="text-slate-400 font-bold mr-1.5">{index}.</span>
            {label} <span className="text-rose-600">*</span>
          </p>
          {polarity === 'alert' && (
            <p className="text-[11px] font-semibold text-slate-600 bg-slate-100 border border-slate-200 rounded-md px-2.5 py-1 w-fit">
              Indicador de alerta: 1 = No se observa (bajo) · 2 = Ocasional (medio) · 3 = Frecuente / Alto (foco de atención)
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0" role="radiogroup" aria-labelledby={labelId}>
          {legendItems.map((opt, optIdx) => {
            const isSelected = value === opt.value;

            return (
              <button
                key={opt.value}
                ref={(el) => {
                  radioRefs.current[optIdx] = el;
                }}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => onChange(opt.value)}
                onKeyDown={(e) => handleRadioKeyDown(e, optIdx)}
                className={cn(
                  'flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-black cursor-pointer transition-all min-w-[82px] min-h-[44px] select-none outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1',
                  isSelected
                    ? 'bg-blue-800 text-white border-blue-800 shadow-sm ring-2 ring-blue-200'
                    : 'bg-white text-slate-700 border-slate-300 hover:border-blue-500 hover:bg-slate-50'
                )}
              >
                {isSelected && <Check size={13} strokeWidth={3} className="shrink-0" />}
                <span>{opt.value}</span>
                <span className="font-bold opacity-90">{opt.short}</span>
              </button>
            );
          })}
        </div>
      </div>

      {invalid && (
        <p className="mt-2 text-xs font-bold text-rose-600 flex items-center gap-1">
          <AlertCircle size={13} /> Selecciona una opción del 1 al 3.
        </p>
      )}
    </div>
  );
}
