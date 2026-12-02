import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  collection,
  onSnapshot,
  updateDoc,
  deleteDoc,
  doc,
  writeBatch,
  serverTimestamp
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { usePermissions } from '../hooks/usePermissions';
import { pdf } from '@react-pdf/renderer';
import * as XLSX from 'xlsx';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  AreaChart,
  Area
} from 'recharts';
import {
  AppSettings,
  FollowupScaleValue,
  SchoolCycle,
  Student,
  StudentFollowup,
  Subject
} from '../types';
import {
  ACADEMICA_QUESTIONS,
  ConsolidatedStudentFollowupReport,
  DISCIPLINAR_QUESTIONS,
  EMOCIONAL_QUESTIONS,
  buildConsolidatedStudentReport,
  buildDemoFollowupsBatch,
  calculateFollowupMetrics,
  formatScaleResponseLabel,
  formatStudentFullName,
  generatePedagogicalAdvice,
  isDemoFollowup
} from '../lib/seguimientoUtils';
import SeguimientoReportPDF from './SeguimientoReportPDF';
import { cn, studentMatchesSearch } from '../lib/utils';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  FileDown,
  FileSpreadsheet,
  Filter,
  HeartHandshake,
  Mail,
  MessageSquare,
  Phone,
  Save,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingDown,
  TrendingUp,
  User,
  Users,
  X
} from 'lucide-react';
import { toast } from 'react-toastify';

interface AcademicSeguimientoTabProps {
  students: Student[];
  subjects?: Subject[];
  settings: AppSettings | null;
  cycles: SchoolCycle[];
  availableLevels: string[];
  availableGrades: string[];
  availableGroups: string[];
  restrictedLevels: string[];
  restrictedGrades: string[];
  restrictedGroups: string[];
  currentCycleId: string;
  canManage: boolean;
}

const RISK_META = {
  alto: {
    label: 'Prioridad Alta',
    badge: 'bg-blue-50 text-blue-950 border-blue-200',
    dot: 'bg-rose-600',
    rank: 0
  },
  medio: {
    label: 'Seguimiento Activo',
    badge: 'bg-slate-50 text-slate-800 border-slate-300',
    dot: 'bg-blue-700',
    rank: 1
  },
  bajo: {
    label: 'Desempeño Adecuado',
    badge: 'bg-slate-50 text-slate-700 border-slate-200',
    dot: 'bg-slate-400',
    rank: 2
  }
};

export default function AcademicSeguimientoTab({
  students,
  subjects = [],
  settings,
  cycles,
  availableLevels,
  availableGrades,
  availableGroups,
  restrictedLevels,
  restrictedGrades,
  restrictedGroups,
  currentCycleId,
  canManage
}: AcademicSeguimientoTabProps) {
  const { hasPermission, userProfile } = usePermissions();
  const canCaptureAsTeacher = hasPermission('grading', 'view');
  const isOwnerSuperAdmin =
    (userProfile?.email || auth.currentUser?.email || '').toLowerCase().trim() === 'cramonmb@gmail.com';
  const [followups, setFollowups] = useState<StudentFollowup[]>([]);
  const [loading, setLoading] = useState(true);
  const [subTab, setSubTab] = useState<'log' | 'reports'>('log');
  const [isGeneratingDemo, setIsGeneratingDemo] = useState(false);
  const studentReportCardRef = useRef<HTMLDivElement>(null);

  // Multi-filters
  const [cycleFilter, setCycleFilter] = useState<string>(currentCycleId || 'all');
  const [searchQuery, setSearchQuery] = useState('');
  const [levelFilter, setLevelFilter] = useState('');
  const [gradeFilter, setGradeFilter] = useState('');
  const [groupFilter, setGroupFilter] = useState('');
  const [teacherFilter, setTeacherFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [riskFilter, setRiskFilter] = useState<'all' | 'alto' | 'medio' | 'bajo'>('all');
  const [onlyDisciplinary, setOnlyDisciplinary] = useState(false);
  const [onlyTutoria, setOnlyTutoria] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  // Selected views & modals
  const [detailFollowup, setDetailFollowup] = useState<StudentFollowup | null>(null);
  const [controlNotesDraft, setControlNotesDraft] = useState('');
  const [isSavingNotes, setIsSavingNotes] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<StudentFollowup | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Reports / Consolidated per student state
  const [reportSearch, setReportSearch] = useState('');
  const [selectedReportStudentId, setSelectedReportStudentId] = useState<string>('');
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);

  useEffect(() => {
    if (currentCycleId && cycleFilter === 'all') {
      setCycleFilter(currentCycleId);
    }
  }, [currentCycleId]);

  useEffect(() => {
    setLoading(true);
    const unsub = onSnapshot(
      collection(db, 'student_followups'),
      (snap) => {
        const rows = snap.docs
          .map((d) => ({ ...d.data(), id: d.id } as StudentFollowup))
          .sort((a, b) => {
            const dCmp = (b.date || '').localeCompare(a.date || '');
            if (dCmp !== 0) return dCmp;
            const tA = (a.createdAt as any)?.toMillis?.() || 0;
            const tB = (b.createdAt as any)?.toMillis?.() || 0;
            return tB - tA;
          });
        setFollowups(rows);
        setLoading(false);
      },
      (err) => {
        console.error('Error loading Control Escolar followups:', err);
        setLoading(false);
      }
    );
    return () => unsub();
  }, []);

  const studentsById = useMemo(() => {
    const map = new Map<string, Student>();
    students.forEach((s) => map.set(s.id, s));
    return map;
  }, [students]);

  // Apply granular role restrictions first
  const authorizedFollowups = useMemo(() => {
    return followups.filter((f) => {
      const st = studentsById.get(f.studentId);
      const lvl = st?.level || f.studentLevel || '';
      const grd = st?.grade || f.studentGrade || '';
      const grp = st?.group || f.studentGroup || '';

      if (
        restrictedLevels.length > 0 &&
        !restrictedLevels.some((r) => r.trim().toLowerCase() === lvl.trim().toLowerCase())
      ) {
        return false;
      }
      if (restrictedGrades.length > 0 && !restrictedGrades.includes(grd)) return false;
      if (restrictedGroups.length > 0 && !restrictedGroups.includes(grp)) return false;

      if (cycleFilter !== 'all' && f.cycleId && f.cycleId !== cycleFilter) return false;
      return true;
    });
  }, [followups, studentsById, restrictedLevels, restrictedGrades, restrictedGroups, cycleFilter]);

  const uniqueTeachers = useMemo(() => {
    const set = new Set<string>();
    authorizedFollowups.forEach((f) => {
      if (f.teacherName) set.add(f.teacherName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [authorizedFollowups]);

  const uniqueSubjects = useMemo(() => {
    const set = new Set<string>();
    authorizedFollowups.forEach((f) => {
      if (f.subjectName) set.add(f.subjectName);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [authorizedFollowups]);

  const filteredFollowups = useMemo(() => {
    return authorizedFollowups.filter((f) => {
      const st = studentsById.get(f.studentId);
      const lvl = st?.level || f.studentLevel || '';
      const grd = st?.grade || f.studentGrade || '';
      const grp = st?.group || f.studentGroup || '';
      const m = calculateFollowupMetrics(f);

      if (levelFilter && lvl.trim().toLowerCase() !== levelFilter.trim().toLowerCase()) return false;
      if (gradeFilter && grd !== gradeFilter) return false;
      if (groupFilter && grp !== groupFilter) return false;
      if (teacherFilter && f.teacherName !== teacherFilter) return false;
      if (subjectFilter && f.subjectName !== subjectFilter) return false;
      if (riskFilter !== 'all' && m.riskLevel !== riskFilter) return false;
      if (onlyDisciplinary && f.disciplinar.situacionDisciplinar === 'No') return false;
      if (onlyTutoria && f.emocionalSocial.requiereTutoria === 'No') return false;
      if (dateFrom && f.date < dateFrom) return false;
      if (dateTo && f.date > dateTo) return false;

      if (searchQuery.trim()) {
        return studentMatchesSearch(
          [
            f.studentName,
            f.studentMatricula,
            st?.parentEmail,
            st?.phone,
            f.teacherName,
            f.teacherEmail,
            f.subjectName,
            f.disciplinar.descripcionSituacion,
            f.academica.observaciones,
            f.emocionalSocial.observaciones
          ],
          searchQuery
        );
      }

      return true;
    });
  }, [
    authorizedFollowups,
    studentsById,
    levelFilter,
    gradeFilter,
    groupFilter,
    teacherFilter,
    subjectFilter,
    riskFilter,
    onlyDisciplinary,
    onlyTutoria,
    dateFrom,
    dateTo,
    searchQuery
  ]);

  // Executive KPIs across authorized followups in current cycle
  const kpis = useMemo(() => {
    const uniqueStudents = new Set<string>();
    let highRiskReports = 0;
    let disciplinaryIncidents = 0;
    let tutoriaReferrals = 0;
    const flagCounter = new Map<string, { label: string; area: string; count: number }>();

    authorizedFollowups.forEach((f) => {
      uniqueStudents.add(f.studentId);
      const m = calculateFollowupMetrics(f);
      if (m.riskLevel === 'alto') highRiskReports++;
      if (f.disciplinar.situacionDisciplinar !== 'No') disciplinaryIncidents++;
      if (
        f.emocionalSocial.requiereTutoria === 'Sí, requiere seguimiento con el tutor' ||
        f.emocionalSocial.requiereTutoria === 'Sí, considero que conviene canalizarlo'
      ) {
        tutoriaReferrals++;
      }
      m.criticalFlags.forEach((fl) => {
        const cur = flagCounter.get(fl.questionKey) || {
          label: fl.questionLabel,
          area: fl.areaLabel,
          count: 0
        };
        cur.count++;
        flagCounter.set(fl.questionKey, cur);
      });
    });

    const topSystemicAlerts = Array.from(flagCounter.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    return {
      totalReports: authorizedFollowups.length,
      uniqueStudentsCount: uniqueStudents.size,
      highRiskReports,
      disciplinaryIncidents,
      tutoriaReferrals,
      topSystemicAlerts
    };
  }, [authorizedFollowups]);

  // Consolidated reports grouped by Student
  const consolidatedReports = useMemo(() => {
    const byStudent = new Map<string, StudentFollowup[]>();
    filteredFollowups.forEach((f) => {
      const list = byStudent.get(f.studentId) || [];
      list.push(f);
      byStudent.set(f.studentId, list);
    });

    const reports: ConsolidatedStudentFollowupReport[] = [];
    byStudent.forEach((list, sId) => {
      const built = buildConsolidatedStudentReport(list, studentsById.get(sId));
      if (built) reports.push(built);
    });

    return reports.sort((a, b) => {
      const rCmp = RISK_META[a.riskLevel].rank - RISK_META[b.riskLevel].rank;
      if (rCmp !== 0) return rCmp;
      return (b.latestDate || '').localeCompare(a.latestDate || '');
    });
  }, [filteredFollowups, studentsById]);

  const filteredConsolidatedList = useMemo(() => {
    if (!reportSearch.trim()) return consolidatedReports;
    return consolidatedReports.filter((r) =>
      studentMatchesSearch(
        [r.studentName, r.studentLevel, r.studentGrade, r.studentGroup, r.studentMatricula],
        reportSearch
      )
    );
  }, [consolidatedReports, reportSearch]);

  // Auto-select top priority student report when entering reports tab
  useEffect(() => {
    if (
      consolidatedReports.length > 0 &&
      (!selectedReportStudentId || !consolidatedReports.some((r) => r.studentId === selectedReportStudentId))
    ) {
      setSelectedReportStudentId(consolidatedReports[0].studentId);
    }
  }, [consolidatedReports, selectedReportStudentId]);

  const activeConsolidatedReport = useMemo(
    () => consolidatedReports.find((r) => r.studentId === selectedReportStudentId) || null,
    [consolidatedReports, selectedReportStudentId]
  );

  const activeCycleName = useMemo(() => {
    if (cycleFilter === 'all') return 'Todos los Ciclos';
    return cycles.find((c) => c.id === cycleFilter)?.name || '';
  }, [cycles, cycleFilter]);

  const handleOpenDetail = (item: StudentFollowup) => {
    setDetailFollowup(item);
    setControlNotesDraft(item.controlNotes || '');
  };

  const handleSaveControlNotes = async () => {
    if (!detailFollowup || !canManage) return;
    setIsSavingNotes(true);
    try {
      await updateDoc(doc(db, 'student_followups', detailFollowup.id), {
        controlNotes: controlNotesDraft.trim(),
        updatedAt: serverTimestamp()
      });
      setDetailFollowup({ ...detailFollowup, controlNotes: controlNotesDraft.trim() });
      toast.success('Nota interna de seguimiento guardada.');
    } catch (err) {
      console.error('Error saving control notes:', err);
      toast.error('Error al guardar nota interna.');
    } finally {
      setIsSavingNotes(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canManage) return;
    setIsDeleting(true);
    try {
      await deleteDoc(doc(db, 'student_followups', deleteTarget.id));
      toast.success(`Seguimiento de ${deleteTarget.studentName} eliminado.`);
      if (detailFollowup?.id === deleteTarget.id) setDetailFollowup(null);
      setDeleteTarget(null);
    } catch (err) {
      console.error('Error deleting followup:', err);
      toast.error('No se pudo eliminar el seguimiento.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDownloadPdf = async (reportToExport: ConsolidatedStudentFollowupReport) => {
    setIsDownloadingPdf(true);
    try {
      const blob = await pdf(
        <SeguimientoReportPDF
          report={reportToExport}
          settings={settings}
          cycleName={activeCycleName}
        />
      ).toBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const safeName = reportToExport.studentName
        .replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ\s]/g, '')
        .trim()
        .replace(/\s+/g, '_');
      link.href = url;
      link.download = `Informe_Seguimiento_${safeName}_${reportToExport.latestDate || 'Reporte'}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success('Informe PDF generado exitosamente.');
    } catch (err) {
      console.error('Error generating seguimiento PDF:', err);
      toast.error('Error al generar el informe PDF.');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleExportExcel = () => {
    if (filteredFollowups.length === 0) {
      toast.info('No hay seguimientos para exportar con los filtros actuales.');
      return;
    }

    const rows = filteredFollowups.map((f) => {
      const st = studentsById.get(f.studentId);
      const m = calculateFollowupMetrics(f);
      return {
        Fecha: f.date,
        Alumno: f.studentName,
        Nivel: st?.level || f.studentLevel,
        Grado: st?.grade || f.studentGrade,
        Grupo: st?.group || f.studentGroup || '',
        Matricula: st?.matricula || f.studentMatricula || '',
        'Correo Familia': st?.parentEmail || '',
        Telefono: st?.phone || '',
        Docente: f.teacherName,
        'Correo Docente': f.teacherEmail,
        Materia: f.subjectName,
        'Disciplinar %': m.disciplinarScore,
        'Academica %': m.academicaScore,
        'Emocional / Social %': m.emocionalScore,
        'Global %': m.overallScore,
        Semaforo: RISK_META[m.riskLevel].label,
        'Situacion Disciplinar': f.disciplinar.situacionDisciplinar,
        'Descripcion Disciplinar': f.disciplinar.descripcionSituacion || '',
        'Obs. Academicas': f.academica.observaciones || '',
        'Requiere Tutoria': f.emocionalSocial.requiereTutoria,
        'Obs. Emocional / Social': f.emocionalSocial.observaciones || '',
        'Notas Control Escolar': f.controlNotes || ''
      };
    });

    const worksheet = XLSX.utils.json_to_sheet(rows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Seguimientos');
    const today = new Date().toISOString().split('T')[0];
    XLSX.writeFile(workbook, `Bitacora_Seguimientos_${today}.xlsx`);
    toast.success(`Exportados ${rows.length} seguimientos a Excel.`);
  };

  const clearFilters = () => {
    setSearchQuery('');
    setLevelFilter('');
    setGradeFilter('');
    setGroupFilter('');
    setTeacherFilter('');
    setSubjectFilter('');
    setRiskFilter('all');
    setOnlyDisciplinary(false);
    setOnlyTutoria(false);
    setDateFrom('');
    setDateTo('');
  };

  const detailMetrics = useMemo(() => {
    if (!detailFollowup) return null;
    const metrics = calculateFollowupMetrics(detailFollowup);
    const advice = generatePedagogicalAdvice(
      metrics.criticalFlags,
      metrics.moderateFlags,
      detailFollowup.disciplinar.situacionDisciplinar !== 'No'
        ? [detailFollowup.disciplinar.situacionDisciplinar]
        : [],
      detailFollowup.emocionalSocial.requiereTutoria !== 'No'
        ? [detailFollowup.emocionalSocial.requiereTutoria]
        : []
    );
    return { metrics, advice };
  }, [detailFollowup]);

  // Demo records (exclusivo superadministrador cramonmb@gmail.com)
  const demoFollowups = useMemo(() => followups.filter(isDemoFollowup), [followups]);

  const handleGenerateDemoBatch = async () => {
    if (!isOwnerSuperAdmin || !userProfile) return;
    const authUid = auth.currentUser?.uid || userProfile.id;
    const batchItems = buildDemoFollowupsBatch(
      students,
      subjects,
      userProfile,
      authUid,
      currentCycleId || settings?.currentCycleId || ''
    );
    if (batchItems.length === 0) {
      toast.info('Se requieren alumnos y materias registradas para generar datos de ejemplo.');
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
      setSubTab('reports');
      toast.success(`Se generaron ${batchItems.length} seguimientos de ejemplo para demostración.`);
    } catch (err) {
      console.error('Error generating demo followups:', err);
      toast.error('No se pudieron generar los datos de ejemplo.');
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
      toast.success(`Se eliminaron ${demoFollowups.length} registros de ejemplo.`);
    } catch (err) {
      console.error('Error clearing demo followups:', err);
      toast.error('Error al limpiar los datos de ejemplo.');
    } finally {
      setIsGeneratingDemo(false);
    }
  };

  // Chart datasets for Informes
  const overviewCharts = useMemo(() => {
    if (filteredFollowups.length === 0) {
      return { areaAverages: [], riskDistribution: [] };
    }
    let discSum = 0;
    let acadSum = 0;
    let emocSum = 0;
    filteredFollowups.forEach((f) => {
      const m = calculateFollowupMetrics(f);
      discSum += m.disciplinarScore;
      acadSum += m.academicaScore;
      emocSum += m.emocionalScore;
    });
    const n = filteredFollowups.length;
    const areaAverages = [
      { area: 'Disciplinar', promedio: Math.round(discSum / n), fill: '#1e40af' },
      { area: 'Académica', promedio: Math.round(acadSum / n), fill: '#1d4ed8' },
      { area: 'Emocional / Social', promedio: Math.round(emocSum / n), fill: '#334155' }
    ];

    const altoCount = consolidatedReports.filter((r) => r.riskLevel === 'alto').length;
    const medioCount = consolidatedReports.filter((r) => r.riskLevel === 'medio').length;
    const bajoCount = consolidatedReports.filter((r) => r.riskLevel === 'bajo').length;
    const riskDistribution = [
      { nivel: 'Prioridad Alta', alumnos: altoCount, fill: '#dc2626' },
      { nivel: 'Seg. Activo', alumnos: medioCount, fill: '#1e40af' },
      { nivel: 'Adecuado', alumnos: bajoCount, fill: '#64748b' }
    ];

    return { areaAverages, riskDistribution };
  }, [filteredFollowups, consolidatedReports]);

  const activeStudentCharts = useMemo(() => {
    if (!activeConsolidatedReport) return { areaBars: [], timeline: [], indicatorMix: [] };
    const areaBars = [
      { area: 'Disciplinar', puntaje: activeConsolidatedReport.disciplinarScore, fill: '#1e40af' },
      { area: 'Académica', puntaje: activeConsolidatedReport.academicaScore, fill: '#1d4ed8' },
      { area: 'Emocional', puntaje: activeConsolidatedReport.emocionalScore, fill: '#334155' },
      {
        area: 'Global',
        puntaje: activeConsolidatedReport.overallScore,
        fill: activeConsolidatedReport.riskLevel === 'alto' ? '#dc2626' : '#0f172a'
      }
    ];

    const timeline = [...activeConsolidatedReport.teacherBreakdown]
      .reverse()
      .map(({ followup, metrics }) => ({
        etiqueta: `${followup.date.slice(5)} · ${followup.subjectName.slice(0, 12)}`,
        global: metrics.overallScore,
        disciplinar: metrics.disciplinarScore,
        academica: metrics.academicaScore,
        emocional: metrics.emocionalScore
      }));

    const indicatorMix = [
      {
        estado: 'Fortalezas',
        cantidad: activeConsolidatedReport.strengths.length,
        fill: '#1e40af'
      },
      {
        estado: 'Medios',
        cantidad: activeConsolidatedReport.moderateFlags.length,
        fill: '#64748b'
      },
      {
        estado: 'Críticos',
        cantidad: activeConsolidatedReport.criticalFlags.length,
        fill: '#dc2626'
      }
    ];

    return { areaBars, timeline, indicatorMix };
  }, [activeConsolidatedReport]);

  return (
    <div className="space-y-6 pb-12">
      {/* Executive KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
              Total Seguimientos
            </p>
            <p className="text-2xl font-black text-slate-900 mt-1">{kpis.totalReports}</p>
            <p className="text-[11px] font-bold text-slate-500 mt-0.5">
              {kpis.uniqueStudentsCount} alumno(s) evaluados
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-blue-800 border border-slate-200 flex items-center justify-center">
            <ClipboardList size={20} />
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setRiskFilter(riskFilter === 'alto' ? 'all' : 'alto');
            setSubTab('log');
          }}
          className={cn(
            'text-left rounded-2xl p-4 shadow-xs flex items-center justify-between transition-all cursor-pointer border',
            riskFilter === 'alto'
              ? 'bg-blue-50/60 border-blue-800 ring-1 ring-blue-800/20'
              : 'bg-white border-slate-200 hover:border-blue-600'
          )}
        >
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">
              Prioridad Alta
            </p>
            <p className="text-2xl font-black text-slate-900 mt-1">{kpis.highRiskReports}</p>
            <p className="text-[11px] font-bold text-blue-800 mt-0.5">
              {riskFilter === 'alto' ? 'Filtro activo (clic para quitar)' : 'Clic para filtrar críticos'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-blue-800 border border-slate-200 flex items-center justify-center">
            <AlertTriangle size={20} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setOnlyDisciplinary(!onlyDisciplinary);
            setSubTab('log');
          }}
          className={cn(
            'text-left rounded-2xl p-4 shadow-xs flex items-center justify-between transition-all cursor-pointer border',
            onlyDisciplinary
              ? 'bg-blue-50/60 border-blue-800 ring-1 ring-blue-800/20'
              : 'bg-white border-slate-200 hover:border-blue-600'
          )}
        >
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">
              Situaciones Disciplinares
            </p>
            <p className="text-2xl font-black text-slate-900 mt-1">{kpis.disciplinaryIncidents}</p>
            <p className="text-[11px] font-bold text-blue-800 mt-0.5">
              {onlyDisciplinary ? 'Mostrando solo incidentes' : 'Con reporte conductual'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-blue-800 border border-slate-200 flex items-center justify-center">
            <ShieldAlert size={20} />
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setOnlyTutoria(!onlyTutoria);
            setSubTab('log');
          }}
          className={cn(
            'text-left rounded-2xl p-4 shadow-xs flex items-center justify-between transition-all cursor-pointer border',
            onlyTutoria
              ? 'bg-blue-50/60 border-blue-800 ring-1 ring-blue-800/20'
              : 'bg-white border-slate-200 hover:border-blue-600'
          )}
        >
          <div>
            <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">
              Canalización / Tutoría
            </p>
            <p className="text-2xl font-black text-slate-900 mt-1">{kpis.tutoriaReferrals}</p>
            <p className="text-[11px] font-bold text-blue-800 mt-0.5">
              {onlyTutoria ? 'Mostrando con solicitud tutoría' : 'Requieren atención o canalización'}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-slate-100 text-blue-800 border border-slate-200 flex items-center justify-center">
            <HeartHandshake size={20} />
          </div>
        </button>
      </div>

      {/* Sub-Navigation Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 shadow-xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setSubTab('log')}
            className={cn(
              'px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer',
              subTab === 'log'
                ? 'bg-blue-800 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <Activity size={14} />
            <span>Todos los Seguimientos</span>
            <span
              className={cn(
                'px-1.5 py-0.5 rounded text-[10px] font-black',
                subTab === 'log' ? 'bg-white/20 text-white' : 'bg-white text-slate-700 border border-slate-200'
              )}
            >
              {filteredFollowups.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('reports')}
            className={cn(
              'px-4 py-2 rounded-lg text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer',
              subTab === 'reports'
                ? 'bg-blue-800 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            )}
          >
            <Sparkles size={14} />
            <span>Informes y Consejos por Alumno</span>
            <span
              className={cn(
                'px-1.5 py-0.5 rounded text-[10px] font-black',
                subTab === 'reports' ? 'bg-white/20 text-white' : 'bg-white text-slate-700 border border-slate-200'
              )}
            >
              {consolidatedReports.length}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={cycleFilter}
            onChange={(e) => setCycleFilter(e.target.value)}
            aria-label="Filtrar por ciclo escolar"
            className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-blue-700 cursor-pointer"
          >
            <option value="all">Todos los ciclos</option>
            {cycles.map((c) => (
              <option key={c.id} value={c.id}>
                Ciclo: {c.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleExportExcel}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 hover:border-blue-700 hover:text-blue-800 text-slate-800 text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-xs cursor-pointer transition-all"
          >
            <FileSpreadsheet size={14} />
            <span>Exportar Excel</span>
          </button>

          {isOwnerSuperAdmin && (
            <>
              <button
                type="button"
                onClick={handleGenerateDemoBatch}
                disabled={isGeneratingDemo}
                className="px-3.5 py-2 rounded-xl bg-white border border-blue-300 hover:bg-blue-50 text-blue-800 text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-xs cursor-pointer transition-all disabled:opacity-50"
                title="Generar datos aleatorios con alumnos reales para demostración"
              >
                <Sparkles size={14} />
                <span>{isGeneratingDemo ? 'Generando...' : 'Datos Demo'}</span>
              </button>
              {demoFollowups.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearDemoBatch}
                  disabled={isGeneratingDemo}
                  className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:border-rose-400 hover:text-rose-700 text-slate-600 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all disabled:opacity-50"
                >
                  <Trash2 size={13} />
                  <span>Limpiar Demo ({demoFollowups.length})</span>
                </button>
              )}
            </>
          )}

          {canCaptureAsTeacher && (
            <Link
              to="/docentes?tab=seguimiento"
              className="px-3.5 py-2 rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-xs font-black uppercase tracking-wider flex items-center gap-1.5 shadow-xs transition-all"
            >
              <ClipboardList size={14} />
              <span>Capturar Seguimiento</span>
            </Link>
          )}
        </div>
      </div>

      {/* Filters Panel */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-black uppercase tracking-wider text-slate-600 flex items-center gap-1.5">
            <Filter size={13} className="text-blue-800" />
            Filtros de Búsqueda y Segmentación
          </span>
          {(searchQuery ||
            levelFilter ||
            gradeFilter ||
            groupFilter ||
            teacherFilter ||
            subjectFilter ||
            riskFilter !== 'all' ||
            onlyDisciplinary ||
            onlyTutoria ||
            dateFrom ||
            dateTo) && (
            <button
              type="button"
              onClick={clearFilters}
              className="text-[11px] font-black text-blue-800 hover:text-blue-950 uppercase cursor-pointer"
            >
              Limpiar filtros
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar alumno, docente, materia, obs..."
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white focus:border-blue-700"
            />
          </div>

          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white cursor-pointer"
          >
            <option value="">Todos los niveles</option>
            {availableLevels.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>

          <div className="grid grid-cols-2 gap-2">
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white cursor-pointer"
            >
              <option value="">Grado</option>
              {availableGrades.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
            <select
              value={groupFilter}
              onChange={(e) => setGroupFilter(e.target.value)}
              className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white cursor-pointer"
            >
              <option value="">Grupo</option>
              {availableGroups.map((grp) => (
                <option key={grp} value={grp}>
                  {grp}
                </option>
              ))}
            </select>
          </div>

          <select
            value={teacherFilter}
            onChange={(e) => setTeacherFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white cursor-pointer"
          >
            <option value="">Todos los docentes</option>
            {uniqueTeachers.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>

          <select
            value={subjectFilter}
            onChange={(e) => setSubjectFilter(e.target.value)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white cursor-pointer"
          >
            <option value="">Todas las materias</option>
            {uniqueSubjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={riskFilter}
            onChange={(e) => setRiskFilter(e.target.value as any)}
            className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white cursor-pointer"
          >
            <option value="all">Semáforo: Todos</option>
            <option value="alto">Prioridad Alta</option>
            <option value="medio">Seguimiento Activo</option>
            <option value="bajo">Desempeño Adecuado</option>
          </select>

          <div className="grid grid-cols-2 gap-2">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              title="Desde fecha"
              className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              title="Hasta fecha"
              className="px-2.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyDisciplinary}
                onChange={(e) => setOnlyDisciplinary(e.target.checked)}
                className="rounded accent-blue-800"
              />
              Con Disciplinar
            </label>
            <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyTutoria}
                onChange={(e) => setOnlyTutoria(e.target.checked)}
                className="rounded accent-blue-800"
              />
              Con Tutoría
            </label>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center text-xs font-bold text-slate-400">
          Cargando seguimientos del sistema...
        </div>
      ) : subTab === 'log' ? (
        /* ==============================================================
           SUBTAB 1: TODOS LOS SEGUIMIENTOS (BITÁCORA COMPLETA)
           ============================================================== */
        <div className="space-y-4">
          {filteredFollowups.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center shadow-xs">
              <Activity className="mx-auto text-slate-300 mb-3" size={36} />
              <h3 className="text-sm font-black text-slate-800 uppercase">
                No se encontraron reportes de seguimiento
              </h3>
              <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                Cuando los docentes guarden seguimientos de desempeño, aparecerán aquí con todos sus datos, respuestas y análisis.
              </p>
            </div>
          ) : (
            <div
              role="region"
              aria-label="Todos los seguimientos reportados"
              tabIndex={0}
              className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-x-auto"
            >
              <table className="w-full text-left border-collapse min-w-[980px]">
                <thead className="bg-blue-900 text-white text-[10px] font-black uppercase tracking-wider sticky top-0 z-10">
                  <tr>
                    <th className="px-4 py-3">Fecha</th>
                    <th className="px-4 py-3">Alumno y Datos</th>
                    <th className="px-4 py-3">Docente y Materia</th>
                    <th className="px-4 py-3 text-center">Áreas (Disc / Acad / Emoc)</th>
                    <th className="px-4 py-3">Escalamientos</th>
                    <th className="px-4 py-3">Semáforo</th>
                    <th className="px-4 py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredFollowups.map((item) => {
                    const st = studentsById.get(item.studentId);
                    const m = calculateFollowupMetrics(item);
                    const risk = RISK_META[m.riskLevel];
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-4 py-3 font-mono font-bold text-slate-700 whitespace-nowrap">
                          {item.date}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-black text-slate-900 uppercase">
                            {st ? formatStudentFullName(st) : item.studentName}
                          </p>
                          <p className="text-[11px] font-bold text-slate-500">
                            {st?.level || item.studentLevel} · {st?.grade || item.studentGrade}{' '}
                            {st?.group || item.studentGroup || ''}
                            {(st?.matricula || item.studentMatricula)
                              ? ` · Mat. ${st?.matricula || item.studentMatricula}`
                              : ''}
                          </p>
                          {(st?.parentEmail || st?.phone) && (
                            <p className="text-[10px] text-slate-400 mt-0.5 truncate max-w-[260px]">
                              {st?.parentEmail ? `Fam: ${st.parentEmail}` : ''}{' '}
                              {st?.phone ? `· Tel: ${st.phone}` : ''}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-black text-slate-900">{item.subjectName}</p>
                          <p className="text-[11px] font-bold text-slate-600">{item.teacherName}</p>
                          <p className="text-[10px] text-slate-400">{item.teacherEmail}</p>
                        </td>
                        <td className="px-4 py-3 text-center whitespace-nowrap font-mono font-bold">
                          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-800">
                            {m.disciplinarScore}%
                          </span>{' '}
                          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-800">
                            {m.academicaScore}%
                          </span>{' '}
                          <span className="px-2 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-800">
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
                              <span className="text-[11px] text-slate-400">Sin incidencias</span>
                            )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[10px] font-black uppercase',
                              risk.badge
                            )}
                          >
                            <span className={cn('w-1.5 h-1.5 rounded-full', risk.dot)} />
                            {risk.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenDetail(item)}
                              title="Ver expediente completo del reporte"
                              className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-black text-[10px] uppercase inline-flex items-center gap-1 cursor-pointer transition-all"
                            >
                              <Eye size={13} /> Detalle
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedReportStudentId(item.studentId);
                                setSubTab('reports');
                              }}
                              title="Ver informe consolidado y consejos de este alumno"
                              className="px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 font-black text-[10px] uppercase inline-flex items-center gap-1 cursor-pointer transition-all"
                            >
                              <Sparkles size={13} /> Informe
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(item)}
                                title="Eliminar reporte"
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer transition-colors"
                              >
                                <Trash2 size={14} />
                              </button>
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
      ) : (
        /* ==============================================================
           SUBTAB 2: INFORMES VISUALES, TABLAS Y PLAN DIRECTO POR ALUMNO
           ============================================================== */
        <div className="space-y-6">
          {consolidatedReports.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center shadow-xs">
              <BarChart3 className="mx-auto text-slate-300 mb-3" size={36} />
              <h3 className="text-sm font-black text-slate-800 uppercase">
                Sin seguimientos para generar informes
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Ajusta los filtros o captura seguimientos desde el portal docente.
              </p>
            </div>
          ) : (
            <>
              {/* 1. GRÁFICAS GENERALES DE RESUMEN */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                      Promedio por Área ({filteredFollowups.length} reportes)
                    </h3>
                    <span className="text-[10px] font-bold text-slate-400">Escala 0–100%</span>
                  </div>
                  <div className="h-[210px] w-full">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} debounce={100}>
                      <BarChart data={overviewCharts.areaAverages} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis
                          dataKey="area"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fontWeight: 700, fill: '#334155' }}
                        />
                        <YAxis
                          domain={[0, 100]}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 10, fontWeight: 700, fill: '#64748b' }}
                          tickFormatter={(v) => `${v}%`}
                        />
                        <Tooltip
                          formatter={(val: any) => [`${val}%`, 'Promedio']}
                          contentStyle={{
                            borderRadius: '10px',
                            border: '1px solid #e2e8f0',
                            fontSize: '12px',
                            fontWeight: 700
                          }}
                        />
                        <Bar dataKey="promedio" radius={[8, 8, 0, 0]} maxBarSize={56}>
                          {overviewCharts.areaAverages.map((entry, i) => (
                            <Cell key={`area-bar-${i}`} fill={entry.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                      Alumnos por Prioridad ({consolidatedReports.length})
                    </h3>
                    <span className="text-[10px] font-bold text-slate-400">Semáforo</span>
                  </div>
                  <div className="h-[210px] w-full">
                    <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} debounce={100}>
                      <BarChart data={overviewCharts.riskDistribution} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis
                          dataKey="nivel"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 11, fontWeight: 700, fill: '#334155' }}
                        />
                        <YAxis
                          allowDecimals={false}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 10, fontWeight: 700, fill: '#64748b' }}
                        />
                        <Tooltip
                          formatter={(val: any) => [`${val} alumno(s)`, 'Total']}
                          contentStyle={{
                            borderRadius: '10px',
                            border: '1px solid #e2e8f0',
                            fontSize: '12px',
                            fontWeight: 700
                          }}
                        />
                        <Bar dataKey="alumnos" radius={[8, 8, 0, 0]} maxBarSize={54}>
                          {overviewCharts.riskDistribution.map((entry, i) => (
                            <Cell key={`risk-bar-${i}`} fill={entry.fill} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="lg:col-span-3 bg-white border border-slate-200 rounded-2xl p-5 shadow-xs flex flex-col">
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800 mb-3">
                    Focos Más Frecuentes
                  </h3>
                  {kpis.topSystemicAlerts.length === 0 ? (
                    <div className="flex-1 flex items-center justify-center text-xs text-slate-400 font-medium text-center">
                      Sin focos críticos registrados en la selección.
                    </div>
                  ) : (
                    <div className="space-y-2.5 flex-1">
                      {kpis.topSystemicAlerts.slice(0, 4).map((al) => (
                        <div key={al.label} className="space-y-1">
                          <div className="flex items-start justify-between gap-2 text-[11px]">
                            <span className="font-bold text-slate-800 leading-tight">{al.label}</span>
                            <span className="font-black text-blue-900 shrink-0">{al.count}</span>
                          </div>
                          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                            <div
                              className="h-full bg-blue-800 rounded-full"
                              style={{
                                width: `${Math.min(100, Math.round((al.count / Math.max(1, kpis.totalReports)) * 100))}%`
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* 2. TABLA COMPARATIVA DE ALUMNOS EVALUADOS */}
              <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">
                      Resumen por Alumno ({filteredConsolidatedList.length})
                    </h3>
                    <p className="text-[11px] text-slate-500 font-medium">
                      Haz clic en un alumno para ver sus gráficas, hallazgos y acciones recomendadas.
                    </p>
                  </div>
                  <div className="relative w-full sm:w-72">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                    <input
                      type="search"
                      value={reportSearch}
                      onChange={(e) => setReportSearch(e.target.value)}
                      placeholder="Filtrar alumno en tabla..."
                      className="w-full pl-9 pr-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold outline-none focus:border-blue-700"
                    />
                  </div>
                </div>

                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-left border-collapse min-w-[820px]">
                    <thead className="bg-slate-100 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-600 sticky top-0 z-10">
                      <tr>
                        <th className="px-4 py-2.5">Alumno y Grupo</th>
                        <th className="px-4 py-2.5 text-center">Reportes</th>
                        <th className="px-4 py-2.5 text-center">Disciplinar</th>
                        <th className="px-4 py-2.5 text-center">Académica</th>
                        <th className="px-4 py-2.5 text-center">Emocional</th>
                        <th className="px-4 py-2.5 text-center">Promedio</th>
                        <th className="px-4 py-2.5">Estado</th>
                        <th className="px-4 py-2.5 text-right">Informe</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {filteredConsolidatedList.map((rep) => {
                        const isSelected = rep.studentId === selectedReportStudentId;
                        const meta = RISK_META[rep.riskLevel];
                        return (
                          <tr
                            key={rep.studentId}
                            onClick={() => {
                              setSelectedReportStudentId(rep.studentId);
                              setTimeout(() => {
                                studentReportCardRef.current?.scrollIntoView({
                                  behavior: 'smooth',
                                  block: 'nearest'
                                });
                              }, 50);
                            }}
                            className={cn(
                              'cursor-pointer transition-colors',
                              isSelected
                                ? 'bg-blue-50/90 border-l-4 border-l-blue-800'
                                : 'hover:bg-slate-50'
                            )}
                          >
                            <td className="px-4 py-2.5">
                              <p className="font-black text-slate-900 uppercase">{rep.studentName}</p>
                              <p className="text-[11px] font-bold text-slate-500">
                                {rep.studentLevel} · {rep.studentGrade} {rep.studentGroup || ''}
                              </p>
                            </td>
                            <td className="px-4 py-2.5 text-center font-bold text-slate-700">
                              {rep.totalReports}
                            </td>
                            <td className="px-4 py-2.5 text-center font-mono font-bold text-slate-800">
                              {rep.disciplinarScore}%
                            </td>
                            <td className="px-4 py-2.5 text-center font-mono font-bold text-slate-800">
                              {rep.academicaScore}%
                            </td>
                            <td className="px-4 py-2.5 text-center font-mono font-bold text-slate-800">
                              {rep.emocionalScore}%
                            </td>
                            <td className="px-4 py-2.5 text-center font-mono font-black text-blue-900">
                              {rep.overallScore}%
                            </td>
                            <td className="px-4 py-2.5 whitespace-nowrap">
                              <span
                                className={cn(
                                  'inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[10px] font-black uppercase',
                                  meta.badge
                                )}
                              >
                                <span className={cn('w-1.5 h-1.5 rounded-full', meta.dot)} />
                                {meta.label}
                              </span>
                            </td>
                            <td className="px-4 py-2.5 text-right whitespace-nowrap">
                              <span
                                className={cn(
                                  'px-2.5 py-1 rounded-lg text-[10px] font-black uppercase',
                                  isSelected
                                    ? 'bg-blue-800 text-white'
                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                                )}
                              >
                                {isSelected ? 'Abierto' : 'Ver'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 3. INFORME DETALLADO DEL ALUMNO SELECCIONADO */}
              {activeConsolidatedReport && (
                <div ref={studentReportCardRef} className="space-y-5">
                  {/* Encabezado Alumno + Gráficas Individuales */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-xs space-y-5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 pb-4">
                      <div className="flex items-start gap-3.5">
                        {activeConsolidatedReport.studentObj?.photoUrl ? (
                          <img
                            src={activeConsolidatedReport.studentObj.photoUrl}
                            alt=""
                            className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-xl bg-blue-900 text-white flex items-center justify-center font-black text-base shrink-0">
                            {activeConsolidatedReport.studentName.charAt(0)}
                          </div>
                        )}
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <h2 className="text-base font-black text-slate-900 uppercase">
                              {activeConsolidatedReport.studentName}
                            </h2>
                            <span
                              className={cn(
                                'px-2.5 py-0.5 rounded-full border text-[10px] font-black uppercase inline-flex items-center gap-1',
                                RISK_META[activeConsolidatedReport.riskLevel].badge
                              )}
                            >
                              <span
                                className={cn(
                                  'w-1.5 h-1.5 rounded-full',
                                  RISK_META[activeConsolidatedReport.riskLevel].dot
                                )}
                              />
                              {RISK_META[activeConsolidatedReport.riskLevel].label}
                            </span>
                          </div>
                          <p className="text-xs font-bold text-slate-600 mt-0.5">
                            {activeConsolidatedReport.studentLevel} · {activeConsolidatedReport.studentGrade}{' '}
                            {activeConsolidatedReport.studentGroup || ''}
                            {activeConsolidatedReport.studentMatricula
                              ? ` · Mat. ${activeConsolidatedReport.studentMatricula}`
                              : ''}
                            {' · '}
                            {activeConsolidatedReport.totalReports} reporte(s) ·{' '}
                            {activeConsolidatedReport.distinctSubjectsCount} materia(s)
                          </p>
                          {(activeConsolidatedReport.studentObj?.parentEmail ||
                            activeConsolidatedReport.studentObj?.phone) && (
                            <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-slate-500 font-semibold">
                              {activeConsolidatedReport.studentObj?.parentEmail && (
                                <span className="inline-flex items-center gap-1">
                                  <Mail size={12} className="text-slate-400" />
                                  {activeConsolidatedReport.studentObj.parentEmail}
                                </span>
                              )}
                              {activeConsolidatedReport.studentObj?.phone && (
                                <span className="inline-flex items-center gap-1">
                                  <Phone size={12} className="text-slate-400" />
                                  {activeConsolidatedReport.studentObj.phone}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDownloadPdf(activeConsolidatedReport)}
                        disabled={isDownloadingPdf}
                        className="px-4 py-2.5 bg-blue-800 hover:bg-blue-900 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-2 shadow-sm cursor-pointer shrink-0 disabled:opacity-50 transition-all"
                      >
                        {isDownloadingPdf ? (
                          <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        ) : (
                          <FileDown size={15} />
                        )}
                        <span>{isDownloadingPdf ? 'Generando...' : 'Descargar Informe PDF'}</span>
                      </button>
                    </div>

                    {/* Gráficas del Alumno (2 columnas) */}
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                      <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200">
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 mb-3">
                          Desempeño por Área vs. Global
                        </h4>
                        <div className="h-[200px] w-full">
                          <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} debounce={100}>
                            <BarChart data={activeStudentCharts.areaBars} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                              <XAxis
                                dataKey="area"
                                axisLine={false}
                                tickLine={false}
                                tick={{ fontSize: 11, fontWeight: 700, fill: '#334155' }}
                              />
                              <YAxis
                                domain={[0, 100]}
                                axisLine={false}
                                tickLine={false}
                                tick={{ fontSize: 10, fontWeight: 700, fill: '#64748b' }}
                                tickFormatter={(v) => `${v}%`}
                              />
                              <Tooltip
                                formatter={(val: any) => [`${val}%`, 'Resultado']}
                                contentStyle={{
                                  borderRadius: '10px',
                                  border: '1px solid #e2e8f0',
                                  fontSize: '12px',
                                  fontWeight: 700
                                }}
                              />
                              <Bar dataKey="puntaje" radius={[6, 6, 0, 0]} maxBarSize={48}>
                                {activeStudentCharts.areaBars.map((entry, idx) => (
                                  <Cell key={`st-area-${idx}`} fill={entry.fill} />
                                ))}
                              </Bar>
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </div>

                      <div className="p-4 rounded-xl bg-slate-50/70 border border-slate-200">
                        <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 mb-3">
                          {activeStudentCharts.timeline.length >= 2
                            ? 'Evolución entre Reportes (% Global)'
                            : 'Conteo de Indicadores Evaluados'}
                        </h4>
                        <div className="h-[200px] w-full">
                          {activeStudentCharts.timeline.length >= 2 ? (
                            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} debounce={100}>
                              <AreaChart data={activeStudentCharts.timeline} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                                <defs>
                                  <linearGradient id="segScoreGrad" x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor="#1e40af" stopOpacity={0.22} />
                                    <stop offset="95%" stopColor="#1e40af" stopOpacity={0.02} />
                                  </linearGradient>
                                </defs>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                <XAxis
                                  dataKey="etiqueta"
                                  axisLine={false}
                                  tickLine={false}
                                  tick={{ fontSize: 10, fontWeight: 700, fill: '#475569' }}
                                />
                                <YAxis
                                  domain={[0, 100]}
                                  axisLine={false}
                                  tickLine={false}
                                  tick={{ fontSize: 10, fontWeight: 700, fill: '#64748b' }}
                                  tickFormatter={(v) => `${v}%`}
                                />
                                <Tooltip
                                  formatter={(val: any) => [`${val}%`, 'Índice Global']}
                                  contentStyle={{
                                    borderRadius: '10px',
                                    border: '1px solid #e2e8f0',
                                    fontSize: '12px',
                                    fontWeight: 700
                                  }}
                                />
                                <Area
                                  type="monotone"
                                  dataKey="global"
                                  stroke="#1e40af"
                                  strokeWidth={2.5}
                                  fill="url(#segScoreGrad)"
                                />
                              </AreaChart>
                            </ResponsiveContainer>
                          ) : (
                            <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} debounce={100}>
                              <BarChart data={activeStudentCharts.indicatorMix} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                                <XAxis
                                  dataKey="estado"
                                  axisLine={false}
                                  tickLine={false}
                                  tick={{ fontSize: 11, fontWeight: 700, fill: '#334155' }}
                                />
                                <YAxis
                                  allowDecimals={false}
                                  axisLine={false}
                                  tickLine={false}
                                  tick={{ fontSize: 10, fontWeight: 700, fill: '#64748b' }}
                                />
                                <Tooltip
                                  formatter={(val: any) => [`${val} indicador(es)`, 'Total']}
                                  contentStyle={{
                                    borderRadius: '10px',
                                    border: '1px solid #e2e8f0',
                                    fontSize: '12px',
                                    fontWeight: 700
                                  }}
                                />
                                <Bar dataKey="cantidad" radius={[6, 6, 0, 0]} maxBarSize={52}>
                                  {activeStudentCharts.indicatorMix.map((entry, idx) => (
                                    <Cell key={`mix-${idx}`} fill={entry.fill} />
                                  ))}
                                </Bar>
                              </BarChart>
                            </ResponsiveContainer>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* TABLA DE PLAN DE ACCIÓN DIRECTO */}
                  <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                    <div className="px-5 py-3.5 bg-blue-900 text-white flex items-center justify-between gap-2">
                      <h3 className="text-xs font-black uppercase tracking-wider flex items-center gap-2">
                        <Sparkles size={15} />
                        Qué Hacer (Plan de Acción Directo)
                      </h3>
                      <span className="text-[11px] font-bold text-blue-100">
                        {activeConsolidatedReport.advice.length} acción(es)
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse min-w-[700px]">
                        <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                          <tr>
                            <th className="px-4 py-2.5 w-10 text-center">#</th>
                            <th className="px-4 py-2.5">Acción Recomendada</th>
                            <th className="px-4 py-2.5 whitespace-nowrap">Responsable</th>
                            <th className="px-4 py-2.5 whitespace-nowrap">Prioridad</th>
                            <th className="px-4 py-2.5">Motivo Detectado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {activeConsolidatedReport.advice.map((adv, idx) => (
                            <tr key={adv.id} className="hover:bg-slate-50/70">
                              <td className="px-4 py-3 text-center font-black text-slate-400">
                                {idx + 1}
                              </td>
                              <td className="px-4 py-3">
                                <p className="font-black text-slate-900">{adv.title}</p>
                                <p className="text-slate-700 font-medium mt-0.5">{adv.description}</p>
                              </td>
                              <td className="px-4 py-3 font-bold text-slate-800 whitespace-nowrap">
                                {adv.actor}
                              </td>
                              <td className="px-4 py-3 whitespace-nowrap">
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
                              <td className="px-4 py-3 text-[11px] font-semibold text-slate-500">
                                {adv.triggeredBy.join(', ')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* TABLA DE HALLAZGOS (FOCOS VS FORTALEZAS) */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                      <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <h4 className="text-xs font-black uppercase text-slate-800 flex items-center gap-1.5">
                          <AlertCircle size={15} className="text-rose-600" />
                          Indicadores con Atención Requerida
                        </h4>
                        <span className="text-[11px] font-bold text-slate-500">
                          {activeConsolidatedReport.criticalFlags.length} crítico(s) ·{' '}
                          {activeConsolidatedReport.moderateFlags.length} medio(s)
                        </span>
                      </div>

                      {activeConsolidatedReport.criticalFlags.length === 0 &&
                      activeConsolidatedReport.moderateFlags.length === 0 ? (
                        <div className="p-6 text-center text-xs text-slate-400 font-medium">
                          Sin indicadores bajos o irregulares detectados.
                        </div>
                      ) : (
                        <div className="overflow-x-auto max-h-72">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500 sticky top-0">
                              <tr>
                                <th className="px-4 py-2">Área</th>
                                <th className="px-4 py-2">Indicador</th>
                                <th className="px-4 py-2 whitespace-nowrap">Respuesta</th>
                                <th className="px-4 py-2 text-right">Prioridad</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {activeConsolidatedReport.criticalFlags.map((fl) => (
                                <tr key={`cf-${fl.questionKey}`} className="bg-rose-50/40">
                                  <td className="px-4 py-2 font-bold text-slate-700 whitespace-nowrap">
                                    {fl.areaLabel.replace('Área ', '')}
                                  </td>
                                  <td className="px-4 py-2 font-bold text-slate-900">
                                    {fl.questionLabel}
                                  </td>
                                  <td className="px-4 py-2 font-bold text-slate-800 whitespace-nowrap">
                                    {formatScaleResponseLabel(fl.rawValue)}
                                  </td>
                                  <td className="px-4 py-2 text-right whitespace-nowrap">
                                    <span className="px-2 py-0.5 rounded border border-rose-200 bg-rose-50 text-rose-800 text-[10px] font-black uppercase">
                                      Alta
                                    </span>
                                  </td>
                                </tr>
                              ))}
                              {activeConsolidatedReport.moderateFlags.map((fl) => (
                                <tr key={`mf-${fl.questionKey}`}>
                                  <td className="px-4 py-2 font-semibold text-slate-600 whitespace-nowrap">
                                    {fl.areaLabel.replace('Área ', '')}
                                  </td>
                                  <td className="px-4 py-2 font-medium text-slate-800">
                                    {fl.questionLabel}
                                  </td>
                                  <td className="px-4 py-2 font-semibold text-slate-700 whitespace-nowrap">
                                    {formatScaleResponseLabel(fl.rawValue)}
                                  </td>
                                  <td className="px-4 py-2 text-right whitespace-nowrap">
                                    <span className="px-2 py-0.5 rounded border border-slate-200 bg-slate-100 text-slate-700 text-[10px] font-black uppercase">
                                      Media
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                      <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                        <h4 className="text-xs font-black uppercase text-slate-800 flex items-center gap-1.5">
                          <CheckCircle2 size={15} className="text-blue-800" />
                          Fortalezas Consistentes
                        </h4>
                        <span className="text-[11px] font-bold text-slate-500">
                          {activeConsolidatedReport.strengths.length}
                        </span>
                      </div>
                      <div className="p-4 max-h-72 overflow-y-auto">
                        {activeConsolidatedReport.strengths.length === 0 ? (
                          <p className="text-xs text-slate-400 font-medium text-center py-4">
                            Aún no hay indicadores consistentes en nivel óptimo.
                          </p>
                        ) : (
                          <ul className="space-y-1.5 text-xs">
                            {activeConsolidatedReport.strengths.map((st, i) => (
                              <li
                                key={i}
                                className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-50 border border-slate-200"
                              >
                                <span className="font-semibold text-slate-800">{st.label}</span>
                                <span className="text-[10px] font-bold text-slate-500 shrink-0">
                                  {st.areaLabel.replace('Área ', '')}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* TABLA COMPARATIVA POR DOCENTE Y MATERIA */}
                  <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden">
                    <div className="px-5 py-3 bg-slate-50 border-b border-slate-200">
                      <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                        Desglose por Materia y Docente ({activeConsolidatedReport.totalReports})
                      </h3>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse min-w-[780px]">
                        <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase text-slate-500">
                          <tr>
                            <th className="px-4 py-2.5">Fecha</th>
                            <th className="px-4 py-2.5">Materia y Docente</th>
                            <th className="px-4 py-2.5 text-center">Disc.</th>
                            <th className="px-4 py-2.5 text-center">Acad.</th>
                            <th className="px-4 py-2.5 text-center">Emoc.</th>
                            <th className="px-4 py-2.5">Situación / Comentarios</th>
                            <th className="px-4 py-2.5 text-right">Detalle</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {activeConsolidatedReport.teacherBreakdown.map(({ followup, metrics }) => {
                            const notesSummary = [
                              followup.disciplinar.situacionDisciplinar !== 'No'
                                ? `Disc (${followup.disciplinar.situacionDisciplinar}): ${followup.disciplinar.descripcionSituacion || ''}`
                                : '',
                              followup.academica.observaciones ? `Acad: ${followup.academica.observaciones}` : '',
                              followup.emocionalSocial.requiereTutoria !== 'No'
                                ? `Tutoría: ${followup.emocionalSocial.requiereTutoria}`
                                : '',
                              followup.emocionalSocial.observaciones
                                ? `Emoc: ${followup.emocionalSocial.observaciones}`
                                : ''
                            ]
                              .filter(Boolean)
                              .join(' | ');

                            return (
                              <tr key={followup.id} className="hover:bg-slate-50/70">
                                <td className="px-4 py-2.5 font-mono font-bold text-slate-700 whitespace-nowrap">
                                  {followup.date}
                                </td>
                                <td className="px-4 py-2.5">
                                  <p className="font-black text-slate-900">{followup.subjectName}</p>
                                  <p className="text-[11px] font-semibold text-slate-500">
                                    {followup.teacherName}
                                  </p>
                                </td>
                                <td className="px-4 py-2.5 text-center font-mono font-bold text-slate-800">
                                  {metrics.disciplinarScore}%
                                </td>
                                <td className="px-4 py-2.5 text-center font-mono font-bold text-slate-800">
                                  {metrics.academicaScore}%
                                </td>
                                <td className="px-4 py-2.5 text-center font-mono font-bold text-slate-800">
                                  {metrics.emocionalScore}%
                                </td>
                                <td className="px-4 py-2.5 text-slate-700 max-w-md">
                                  <p className="line-clamp-2 font-medium">
                                    {notesSummary || 'Sin observaciones adicionales.'}
                                  </p>
                                </td>
                                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenDetail(followup)}
                                    className="px-2.5 py-1 rounded-lg bg-white hover:bg-blue-50 border border-slate-300 text-blue-800 text-[10px] font-black uppercase cursor-pointer"
                                  >
                                    Ver
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* MODAL DE EXPEDIENTE COMPLETO DEL SEGUIMIENTO */}
      {detailFollowup && detailMetrics && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ac-followup-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
            <div className="px-6 py-4 bg-blue-900 text-white flex items-center justify-between gap-3">
              <div>
                <h3 id="ac-followup-modal-title" className="text-sm font-black uppercase tracking-wide">
                  Expediente Completo — {detailFollowup.studentName}
                </h3>
                <p className="text-[11px] text-blue-100/85 font-medium">
                  Reportado por: {detailFollowup.teacherName} ({detailFollowup.teacherEmail}) · Materia:{' '}
                  {detailFollowup.subjectName} · Fecha: {detailFollowup.date}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailFollowup(null)}
                className="p-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-blue-800 cursor-pointer"
                aria-label="Cerrar expediente"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-xs">
              {/* Student full metadata card */}
              {(() => {
                const st = studentsById.get(detailFollowup.studentId);
                return (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <span className="text-[10px] font-black uppercase text-slate-400">Alumno / Grupo</span>
                      <p className="font-black text-slate-900 uppercase mt-0.5">
                        {st ? formatStudentFullName(st) : detailFollowup.studentName}
                      </p>
                      <p className="text-slate-600 font-bold">
                        {st?.level || detailFollowup.studentLevel} · {st?.grade || detailFollowup.studentGrade}{' '}
                        {st?.group || detailFollowup.studentGroup || ''}
                      </p>
                    </div>
                    <div>
                      <span className="text-[10px] font-black uppercase text-slate-400">Identificación</span>
                      <p className="font-bold text-slate-800 mt-0.5">
                        Matrícula: {st?.matricula || detailFollowup.studentMatricula || 'N/A'}
                      </p>
                      {st?.curp && <p className="text-slate-600 font-mono text-[11px]">CURP: {st.curp}</p>}
                    </div>
                    <div>
                      <span className="text-[10px] font-black uppercase text-slate-400">Contacto Familiar</span>
                      <p className="font-bold text-slate-800 mt-0.5">
                        Email: {st?.parentEmail || 'No registrado'}
                      </p>
                      <p className="text-slate-600 font-bold">Tel: {st?.phone || 'No registrado'}</p>
                    </div>
                  </div>
                );
              })()}

              {/* Area KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-black uppercase text-slate-500">Disciplinar</span>
                  <p className="text-lg font-black text-blue-900">{detailMetrics.metrics.disciplinarScore}%</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-black uppercase text-slate-500">Académica</span>
                  <p className="text-lg font-black text-blue-900">{detailMetrics.metrics.academicaScore}%</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <span className="text-[10px] font-black uppercase text-slate-500">Emocional / Social</span>
                  <p className="text-lg font-black text-blue-900">{detailMetrics.metrics.emocionalScore}%</p>
                </div>
                <div className={cn('p-3 rounded-xl border', RISK_META[detailMetrics.metrics.riskLevel].badge)}>
                  <span className="text-[10px] font-black uppercase">Semáforo</span>
                  <p className="text-sm font-black mt-0.5">
                    {RISK_META[detailMetrics.metrics.riskLevel].label}
                  </p>
                </div>
              </div>

              {/* Full Question Matrix */}
              {[
                {
                  title: 'Área Disciplinar',
                  questions: DISCIPLINAR_QUESTIONS,
                  data: detailFollowup.disciplinar as Record<string, any>,
                  extra: [
                    { label: 'Situación disciplinar', val: detailFollowup.disciplinar.situacionDisciplinar },
                    detailFollowup.disciplinar.descripcionSituacion
                      ? { label: 'Descripción', val: detailFollowup.disciplinar.descripcionSituacion }
                      : null
                  ].filter(Boolean) as Array<{ label: string; val: string }>
                },
                {
                  title: 'Área Académica',
                  questions: ACADEMICA_QUESTIONS,
                  data: detailFollowup.academica as Record<string, any>,
                  extra: detailFollowup.academica.observaciones
                    ? [{ label: 'Observaciones académicas', val: detailFollowup.academica.observaciones }]
                    : []
                },
                {
                  title: 'Área Emocional / Social',
                  questions: EMOCIONAL_QUESTIONS,
                  data: detailFollowup.emocionalSocial as Record<string, any>,
                  extra: [
                    { label: 'Atención de tutoría', val: detailFollowup.emocionalSocial.requiereTutoria },
                    detailFollowup.emocionalSocial.observaciones
                      ? { label: 'Observaciones emocional / social', val: detailFollowup.emocionalSocial.observaciones }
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
                      <div key={i} className="px-4 py-2.5 bg-slate-50">
                        <span className="block text-[10px] font-black uppercase text-slate-500">
                          {ex.label}
                        </span>
                        <p className="text-slate-900 font-semibold mt-0.5 whitespace-pre-wrap">{ex.val}</p>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {/* Plan de Acción Directo */}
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
                    {detailMetrics.advice.map((adv) => (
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

              {/* Control Escolar Internal Notes */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-2.5 bg-slate-50">
                <label
                  htmlFor="ac-control-notes"
                  className="block text-[11px] font-black uppercase text-slate-700"
                >
                  Notas / Acuerdos Internos de Control Escolar o Tutoría
                </label>
                <textarea
                  id="ac-control-notes"
                  rows={3}
                  disabled={!canManage}
                  value={controlNotesDraft}
                  onChange={(e) => setControlNotesDraft(e.target.value)}
                  placeholder="Registra aquí acuerdos con padres de familia, fecha de citatorio o acciones realizadas por Tutoría..."
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 outline-none focus:border-blue-700"
                />
                {canManage && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveControlNotes}
                      disabled={isSavingNotes}
                      className="px-4 py-2 rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-[11px] font-black uppercase cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Save size={13} />
                      <span>{isSavingNotes ? 'Guardando...' : 'Guardar Nota Interna'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const singleConsolidated = buildConsolidatedStudentReport(
                    [detailFollowup],
                    studentsById.get(detailFollowup.studentId)
                  );
                  if (singleConsolidated) handleDownloadPdf(singleConsolidated);
                }}
                disabled={isDownloadingPdf}
                className="px-4 py-2 rounded-xl bg-blue-800 hover:bg-blue-900 text-white text-xs font-black uppercase inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <FileDown size={14} /> Descargar PDF Individual
              </button>

              <button
                type="button"
                onClick={() => setDetailFollowup(null)}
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
          aria-labelledby="ac-delete-followup-title"
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h3 id="ac-delete-followup-title" className="text-sm font-black text-slate-900 uppercase">
                  ¿Eliminar reporte de seguimiento?
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Se eliminará el reporte de <strong>{deleteTarget.studentName}</strong> ({deleteTarget.subjectName}, docente {deleteTarget.teacherName}, fecha {deleteTarget.date}). Esta acción no se puede revertir.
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
