import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { collection, query, where, onSnapshot, doc, setDoc, addDoc, updateDoc, deleteDoc, serverTimestamp, orderBy, getDocs, writeBatch, deleteField } from 'firebase/firestore';
import { db } from '../firebase';
import { usePermissions } from '../hooks/usePermissions';
import { AppUser, Student, StudentGrade, TeacherActivity, Bimestre, Attendance, AttendanceStatus, BimestreLock, Subject, AppSettings, SchoolCycle, ScheduleSlot, TeacherSubstitution } from '../types';
import { getLevelEvaluationConfig, getPeriodForDate, isAttendanceTrackingSubject, formatAverage, gradeToNumeric, isObservationsLevel, isStudentEnrolledInSubject, isSubjectLockLevel, isSubjectApplicableToGrade } from '../lib/evaluationUtils';
import { isSeguimientoEnabledForLevel } from '../lib/seguimientoUtils';
import { 
  Activity,
  Users, 
  User,
  BookOpen, 
  Save, 
  CheckCircle2, 
  ChevronRight, 
  ChevronLeft,
  ChevronDown,
  Search,
  Filter,
  MoreVertical,
  ClipboardList,
  AlertCircle,
  Calendar,
  ArrowLeftRight,
  Calculator,
  TrendingUp,
  Lock,
  Unlock,
  Check,
  UserX,
  Clock as ClockIcon,
  CreditCard,
  Download,
  Copy,
  ExternalLink,
  Share2,
  Upload,
  Camera,
  Image as ImageIcon,
  Edit3,
  Edit2,
  Plus,
  FileSpreadsheet,
  Trash2,
  ShieldCheck,
  UserCheck,
  School,
  IdCard,
  QrCode,
  FileBadge,
  FileDown,
  MessageSquare,
  Sparkles,
  X
} from 'lucide-react';
import { cn, studentMatchesSearch } from '../lib/utils';
import { motion, AnimatePresence } from 'motion/react';
import { subscribeToSchedules, subscribeToSubstitutions } from '../services/scheduleService';
import { pdf } from '@react-pdf/renderer';
import { QRCodeSVG } from 'qrcode.react';
import { toast } from 'react-toastify';
import TeacherCredentialPDF from '../components/TeacherCredentialPDF';
import TeacherGradesListPDF from '../components/TeacherGradesListPDF';
import TeacherSeguimientoTab from '../components/TeacherSeguimientoTab';

const DEFAULT_TIME_PERIODS = [
  { label: '1er Periodo', time: '07:30 - 08:20', isBreak: false },
  { label: '2do Periodo', time: '08:20 - 09:10', isBreak: false },
  { label: '3er Periodo', time: '09:10 - 10:00', isBreak: false },
  { label: 'Receso', time: '10:00 - 10:30', isBreak: true },
  { label: '4to Periodo', time: '10:30 - 11:20', isBreak: false },
  { label: '5to Periodo', time: '11:20 - 12:10', isBreak: false },
  { label: '6to Periodo', time: '12:10 - 13:00', isBreak: false },
  { label: '7mo Periodo', time: '13:00 - 13:50', isBreak: false },
];

interface TeacherPortalProps {
  appSettings?: AppSettings | null;
  initialTab?: 'attendance' | 'grading' | 'observations' | 'activities' | 'seguimiento' | 'horario' | 'credencial';
}

export default function TeacherPortal({ appSettings, initialTab }: TeacherPortalProps = {}) {
  const { userProfile, hasPermission } = usePermissions();
  const [searchParams] = useSearchParams();
  const urlTabParam = searchParams.get('tab');
  const requestedTab = (urlTabParam || initialTab) as
    | 'attendance'
    | 'grading'
    | 'observations'
    | 'activities'
    | 'seguimiento'
    | 'horario'
    | 'credencial'
    | undefined;
  const validInitialTab =
    requestedTab &&
    ['attendance', 'grading', 'observations', 'activities', 'seguimiento', 'horario', 'credencial'].includes(
      requestedTab
    )
      ? requestedTab
      : 'attendance';
  const [allStudents, setAllStudents] = useState<Student[]>([]);
  const [grades, setGrades] = useState<Record<string, StudentGrade>>({});
  const [allCycleGrades, setAllCycleGrades] = useState<StudentGrade[]>([]);
  const [gradingViewMode, setGradingViewMode] = useState<'capture' | 'summary'>('capture');
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [rawAttendance, setRawAttendance] = useState<Attendance[]>([]);
  const [cycleAbsences, setCycleAbsences] = useState<Attendance[]>([]);
  const [justificationModal, setJustificationModal] = useState<{
    student: Student;
    currentReason?: string;
  } | null>(null);
  const [absenceDatesModal, setAbsenceDatesModal] = useState<{
    student: Student;
    absences: Attendance[];
  } | null>(null);
  const [justificationReason, setJustificationReason] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'attendance' | 'grading' | 'observations' | 'activities' | 'seguimiento' | 'horario' | 'credencial'>(validInitialTab);

  useEffect(() => {
    if (
      requestedTab &&
      ['attendance', 'grading', 'observations', 'activities', 'seguimiento', 'horario', 'credencial'].includes(
        requestedTab
      )
    ) {
      setActiveTab(requestedTab);
    }
  }, [requestedTab]);
  const [teachers, setTeachers] = useState<AppUser[]>([]);
  const [selectedTeacherId, setSelectedTeacherId] = useState<string>('');
  const [isEditingCredential, setIsEditingCredential] = useState(false);
  const [isSavingCredential, setIsSavingCredential] = useState(false);
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [isDownloadingGradesPdf, setIsDownloadingGradesPdf] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const [credFormData, setCredFormData] = useState({
    name: '',
    employeeNumber: '',
    assignedLevel: '',
    photoUrl: ''
  });

  const [selectedBimestre, setSelectedBimestre] = useState<Bimestre>(1);
  const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
  const [schedules, setSchedules] = useState<ScheduleSlot[]>([]);
  const [substitutions, setSubstitutions] = useState<TeacherSubstitution[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isLocking, setIsLocking] = useState(false);
  const [savedStatus, setSavedStatus] = useState<string | null>(null);
  const [isBimestreLocked, setIsBimestreLocked] = useState(false);
  const [lockedPeriods, setLockedPeriods] = useState<Record<number, boolean>>({});
  const [classLocks, setClassLocks] = useState<BimestreLock[]>([]);
  const [isFinalizeModalOpen, setIsFinalizeModalOpen] = useState(false);
  const hasManuallySelectedPeriodRef = useRef(false);

  // Auto-saving & dirty tracking: prevents onSnapshot from wiping out inputs while teachers are actively typing
  const dirtyFieldsRef = useRef<Map<string, { value: any; timestamp: number }>>(new Map());
  const activeInputKeyRef = useRef<string | null>(null);
  const saveTimeoutRef = useRef<Record<string, any>>({});
  const [isAutoSaving, setIsAutoSaving] = useState(false);
  const [lastSavedTime, setLastSavedTime] = useState<Date | null>(null);

  // Warn user if closing or refreshing tab while there are uncommitted grade edits in memory
  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (dirtyFieldsRef.current.size > 0 || isSaving || isAutoSaving) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [isSaving, isAutoSaving]);

  const [selectedLevel, setSelectedLevel] = useState<string>('');
  const [selectedGrade, setSelectedGrade] = useState<string>('');
  const [selectedGroup, setSelectedGroup] = useState<string>('');
  const [isGroupModalOpen, setIsGroupModalOpen] = useState(false);
  const hasPromptedGroupModalRef = useRef(false);
  const [settings, setSettings] = useState<AppSettings | null>(appSettings || null);

  useEffect(() => {
    if (appSettings) {
      setSettings(appSettings);
      if (appSettings.currentCycleId) {
        setCurrentCycleId(appSettings.currentCycleId);
      }
    }
  }, [appSettings]);

  // Activities state
  const [activities, setActivities] = useState<TeacherActivity[]>([]);
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [isActivityModalOpen, setIsActivityModalOpen] = useState(false);
  const [editingActivity, setEditingActivity] = useState<TeacherActivity | null>(null);
  const [activityFormName, setActivityFormName] = useState('');
  const [activityFormDate, setActivityFormDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [activityFormSubjectId, setActivityFormSubjectId] = useState('');
  const [isSavingActivity, setIsSavingActivity] = useState(false);
  const [isSyncingActivities, setIsSyncingActivities] = useState(false);
  const [unsyncedSubjects, setUnsyncedSubjects] = useState<Record<string, boolean>>({});
  const [isSyncConfirmModalOpen, setIsSyncConfirmModalOpen] = useState(false);
  const [syncTargetSubjectId, setSyncTargetSubjectId] = useState<string | undefined>(undefined);

  // Subject Attendance state
  const [attendanceSubjectId, setAttendanceSubjectId] = useState<string>('');

  // Observations state (Preescolar & Primaria)
  const [observationsViewMode, setObservationsViewMode] = useState<'bySubject' | 'byStudent'>('bySubject');
  const [selectedObsSubjectId, setSelectedObsSubjectId] = useState<string>('');
  const [includeObservationsInPdf, setIncludeObservationsInPdf] = useState<boolean>(true);

  const isSuperAdmin = userProfile?.role === 'Superadministrador' || userProfile?.email?.toLowerCase() === 'cramonmb@gmail.com';
  const isSpecificTeacher = userProfile?.role === 'Docente' && (
    userProfile.teacherSubjectAccess === 'specific' ||
    (userProfile.teacherSubjectAccess !== 'all' && Array.isArray(userProfile.assignedSubjects) && userProfile.assignedSubjects.length > 0)
  );
  const canBypassLock = isSuperAdmin || ['Superadministrador', 'Administrador', 'Control Escolar'].includes(userProfile?.role || '');
  const restrictedLevels = useMemo(() => isSuperAdmin ? [] : (userProfile?.restrictedLevels || []), [isSuperAdmin, userProfile?.restrictedLevels]);
  const restrictedGrades = useMemo(() => isSuperAdmin ? [] : (userProfile?.restrictedGrades || []), [isSuperAdmin, userProfile?.restrictedGrades]);
  const restrictedGroups = useMemo(() => isSuperAdmin ? [] : (userProfile?.restrictedGroups || []), [isSuperAdmin, userProfile?.restrictedGroups]);

  const availableLevels = useMemo(() => {
    const all = settings?.academicLevels || ['Preescolar', 'Primaria', 'Secundaria', 'Bachillerato'];
    let levels = restrictedLevels.length > 0 ? all.filter(lvl => restrictedLevels.includes(lvl)) : all;

    // For specific subject access teachers, strictly limit to levels where they actually have assigned subjects
    if (isSpecificTeacher) {
      const allowed = userProfile?.assignedSubjects || [];
      levels = levels.filter(lvl => {
        const hasFromSubjects = subjects.some(s => {
          if (!s.level || s.level.toLowerCase().trim() !== lvl.toLowerCase().trim()) return false;
          const keyWithLevel = `${s.name}__${s.level}`;
          return allowed.some(a => 
            a === s.id || 
            a.toLowerCase().trim() === keyWithLevel.toLowerCase().trim() ||
            a.toLowerCase().trim() === s.name.toLowerCase().trim()
          );
        });

        const hasFromKey = allowed.some(a => {
          const parts = a.split('__');
          return parts.length >= 2 && parts[1].toLowerCase().trim() === lvl.toLowerCase().trim();
        });

        return hasFromSubjects || hasFromKey;
      });
    }

    return levels;
  }, [settings?.academicLevels, restrictedLevels, isSpecificTeacher, userProfile?.assignedSubjects, subjects]);

  const activeLevel = useMemo(() => {
    if (selectedLevel && availableLevels.includes(selectedLevel)) return selectedLevel;
    if (userProfile?.role === 'Docente' && userProfile.assignedLevel && availableLevels.includes(userProfile.assignedLevel)) {
      return userProfile.assignedLevel;
    }
    return availableLevels[0] || '';
  }, [selectedLevel, availableLevels, userProfile]);

  const availableGrades = useMemo(() => {
    const all = settings?.academicGrades || ['1ro', '2do', '3ro', '4to', '5to', '6to'];
    let grades = restrictedGrades.length > 0 ? all.filter(g => restrictedGrades.includes(g)) : all;

    // For specific subject access teachers, only include grades where they have assigned subjects in activeLevel
    if (isSpecificTeacher) {
      if (!activeLevel) return [];
      const allowed = userProfile?.assignedSubjects || [];
      const currentLevelSubjs = subjects.filter(s => 
        s.level && activeLevel && s.level.toLowerCase().trim() === activeLevel.toLowerCase().trim()
      );
      
      const teacherSubjsInLevel = currentLevelSubjs.filter(s => {
        const keyWithLevel = `${s.name}__${s.level}`;
        return allowed.some(a => 
          a === s.id || 
          a.toLowerCase().trim() === keyWithLevel.toLowerCase().trim() ||
          a.toLowerCase().trim() === s.name.toLowerCase().trim()
        );
      });

      if (teacherSubjsInLevel.length === 0) return [];

      const validGradesSet = new Set<string>();
      teacherSubjsInLevel.forEach(s => {
        const keyWithLevel = `${s.name}__${s.level}`;
        const gradeList = userProfile?.teacherSubjectGrades?.[keyWithLevel] 
          || userProfile?.teacherSubjectGrades?.[s.name] 
          || userProfile?.teacherSubjectGrades?.[s.id];

        if (!gradeList || gradeList.length === 0 || gradeList.includes('all')) {
          grades.forEach(g => validGradesSet.add(g));
        } else {
          gradeList.forEach(g => {
            if (grades.includes(g)) validGradesSet.add(g);
          });
        }
      });

      return all.filter(g => validGradesSet.has(g));
    }

    return grades;
  }, [settings?.academicGrades, restrictedGrades, isSpecificTeacher, activeLevel, userProfile, subjects]);

  const activeGrade = useMemo(() => {
    if (selectedGrade && availableGrades.includes(selectedGrade)) return selectedGrade;
    if (userProfile?.role === 'Docente' && userProfile.assignedGrade && availableGrades.includes(userProfile.assignedGrade)) {
      return userProfile.assignedGrade;
    }
    return availableGrades[0] || '';
  }, [selectedGrade, availableGrades, userProfile]);

  const availableGroups = useMemo(() => {
    const all = settings?.academicGroups && settings.academicGroups.length > 0
      ? settings.academicGroups
      : ['A', 'B', 'C', 'D'];
    let baseGroups = restrictedGroups.length > 0 ? all.filter(grp => restrictedGroups.includes(grp)) : all;

    // Filter baseGroups if teacher has per-grade group assignments (teacherGradeGroups)
    // CRITICAL: Only applies for general teachers. For specific-subject teachers (isSpecificTeacher),
    // group access is governed dynamically by their assigned subjects below.
    if (!isSpecificTeacher && userProfile?.role === 'Docente' && userProfile.teacherGradeGroups && activeGrade) {
      const levelGradeKey = activeLevel ? `${activeLevel}__${activeGrade}` : '';
      const specificForGrade = (levelGradeKey && userProfile.teacherGradeGroups[levelGradeKey]) 
        || userProfile.teacherGradeGroups[activeGrade];

      if (specificForGrade && Array.isArray(specificForGrade)) {
        if (!specificForGrade.includes('all')) {
          baseGroups = all.filter(grp => specificForGrade.includes(grp));
        }
      } else if (Object.keys(userProfile.teacherGradeGroups).length > 0) {
        // If teacherGradeGroups has mappings for this teacher, but this grade has none assigned
        baseGroups = [];
      }
    }

    // For specific subject access teachers, dynamically calculate valid groups for activeLevel and activeGrade
    if (isSpecificTeacher) {
      if (!activeLevel || !activeGrade) return [];
      const allowed = userProfile?.assignedSubjects || [];
      const currentLevelSubjs = subjects.filter(s => 
        s.level && activeLevel && s.level.toLowerCase().trim() === activeLevel.toLowerCase().trim()
      );
      
      const teacherSubjsInLevel = currentLevelSubjs.filter(s => {
        const keyWithLevel = `${s.name}__${s.level}`;
        return allowed.some(a => 
          a === s.id || 
          a.toLowerCase().trim() === keyWithLevel.toLowerCase().trim() ||
          a.toLowerCase().trim() === s.name.toLowerCase().trim()
        );
      });

      // Filter to subjects that teach activeGrade
      const validForGrade = teacherSubjsInLevel.filter(s => {
        const keyWithLevel = `${s.name}__${s.level}`;
        const gradeList = userProfile?.teacherSubjectGrades?.[keyWithLevel] 
          || userProfile?.teacherSubjectGrades?.[s.name] 
          || userProfile?.teacherSubjectGrades?.[s.id];
        return !gradeList || gradeList.length === 0 || gradeList.includes('all') || gradeList.includes(activeGrade);
      });

      // If no assigned subjects exist for this grade, NO groups are valid
      if (validForGrade.length === 0) {
        return [];
      }

      const gradeGroupsSet = new Set<string>();
      let hasAll = false;

      validForGrade.forEach(s => {
        const keyWithLevel = `${s.name}__${s.level}`;
        const gradeGroupList = (
          userProfile?.teacherSubjectGroups?.[`${keyWithLevel}__${activeGrade}`] ||
          userProfile?.teacherSubjectGroups?.[`${s.name}__${activeGrade}`] ||
          userProfile?.teacherSubjectGroups?.[`${s.id}__${activeGrade}`]
        );
        const list = (gradeGroupList && gradeGroupList.length > 0) 
          ? gradeGroupList
          : (
              userProfile?.teacherSubjectGroups?.[keyWithLevel] ||
              userProfile?.teacherSubjectGroups?.[s.name] ||
              userProfile?.teacherSubjectGroups?.[s.id]
            );

        if (!list || list.length === 0 || list.includes('all')) {
          hasAll = true;
        } else {
          list.forEach(g => {
            if (all.includes(g)) gradeGroupsSet.add(g);
          });
        }
      });

      if (hasAll) {
        return baseGroups.length > 0 ? baseGroups : all;
      }
      return all.filter(grp => gradeGroupsSet.has(grp));
    }

    return baseGroups;
  }, [settings?.academicGroups, restrictedGroups, isSpecificTeacher, activeLevel, activeGrade, userProfile, subjects]);

  const activeGroup = useMemo(() => {
    if (selectedGroup && availableGroups.includes(selectedGroup)) return selectedGroup;
    if (userProfile?.role === 'Docente' && userProfile.assignedGroup && availableGroups.includes(userProfile.assignedGroup)) {
      return userProfile.assignedGroup;
    }
    return availableGroups[0] || '';
  }, [selectedGroup, availableGroups, userProfile]);

  const isMultiGroupTeacher = userProfile?.role === 'Docente' && (
    userProfile.teacherGroupAccess === 'multiple' ||
    userProfile.teacherSubjectAccess === 'specific' ||
    (userProfile.teacherGradeGroups && Object.keys(userProfile.teacherGradeGroups).length > 0) ||
    (userProfile.restrictedLevels && userProfile.restrictedLevels.length > 1) ||
    (userProfile.restrictedGrades && userProfile.restrictedGrades.length > 1) ||
    (userProfile.restrictedGroups && userProfile.restrictedGroups.length > 1) ||
    availableLevels.length > 1 ||
    availableGrades.length > 1 ||
    availableGroups.length > 1
  );

  const canFilterGroups = userProfile?.role !== 'Docente' || isMultiGroupTeacher;

  // List of all accessible (level, grade, group) combinations for the current teacher / user
  const accessibleGroupsList = useMemo(() => {
    const allGrades = settings?.academicGrades || ['1ro', '2do', '3ro', '4to', '5to', '6to'];
    const allGroups = (settings?.academicGroups && settings.academicGroups.length > 0)
      ? settings.academicGroups
      : ['A', 'B', 'C', 'D'];

    const result: Array<{
      level: string;
      grade: string;
      group: string;
      key: string;
      displayName: string;
    }> = [];

    availableLevels.forEach(lvl => {
      let validGradesForLevel = restrictedGrades.length > 0 
        ? allGrades.filter(g => restrictedGrades.includes(g)) 
        : allGrades;

      if (isSpecificTeacher) {
        const allowed = userProfile?.assignedSubjects || [];
        const currentLevelSubjs = subjects.filter(s => 
          s.level && lvl && s.level.toLowerCase().trim() === lvl.toLowerCase().trim()
        );
        const teacherSubjsInLevel = currentLevelSubjs.filter(s => {
          const keyWithLevel = `${s.name}__${s.level}`;
          return allowed.some(a => 
            a === s.id || 
            a.toLowerCase().trim() === keyWithLevel.toLowerCase().trim() ||
            a.toLowerCase().trim() === s.name.toLowerCase().trim()
          );
        });

        if (teacherSubjsInLevel.length === 0) {
          validGradesForLevel = [];
        } else {
          const validGradesSet = new Set<string>();
          teacherSubjsInLevel.forEach(s => {
            const keyWithLevel = `${s.name}__${s.level}`;
            const gradeList = userProfile?.teacherSubjectGrades?.[keyWithLevel] 
              || userProfile?.teacherSubjectGrades?.[s.name] 
              || userProfile?.teacherSubjectGrades?.[s.id];

            if (!gradeList || gradeList.length === 0 || gradeList.includes('all')) {
              validGradesForLevel.forEach(g => validGradesSet.add(g));
            } else {
              gradeList.forEach(g => {
                if (validGradesForLevel.includes(g)) validGradesSet.add(g);
              });
            }
          });
          validGradesForLevel = allGrades.filter(g => validGradesSet.has(g));
        }
      }

      validGradesForLevel.forEach(grd => {
        let baseGroups = restrictedGroups.length > 0 ? allGroups.filter(grp => restrictedGroups.includes(grp)) : allGroups;

        if (!isSpecificTeacher && userProfile?.role === 'Docente' && userProfile.teacherGradeGroups) {
          const levelGradeKey = `${lvl}__${grd}`;
          const specificForGrade = userProfile.teacherGradeGroups[levelGradeKey] || userProfile.teacherGradeGroups[grd];
          if (specificForGrade && Array.isArray(specificForGrade)) {
            if (!specificForGrade.includes('all')) {
              baseGroups = allGroups.filter(grp => specificForGrade.includes(grp));
            }
          } else if (Object.keys(userProfile.teacherGradeGroups).length > 0) {
            baseGroups = [];
          }
        }

        if (isSpecificTeacher) {
          const allowed = userProfile?.assignedSubjects || [];
          const currentLevelSubjs = subjects.filter(s => 
            s.level && lvl && s.level.toLowerCase().trim() === lvl.toLowerCase().trim()
          );
          const teacherSubjsInLevel = currentLevelSubjs.filter(s => {
            const keyWithLevel = `${s.name}__${s.level}`;
            return allowed.some(a => 
              a === s.id || 
              a.toLowerCase().trim() === keyWithLevel.toLowerCase().trim() ||
              a.toLowerCase().trim() === s.name.toLowerCase().trim()
            );
          });
          const validForGrade = teacherSubjsInLevel.filter(s => {
            const keyWithLevel = `${s.name}__${s.level}`;
            const gradeList = userProfile?.teacherSubjectGrades?.[keyWithLevel] 
              || userProfile?.teacherSubjectGrades?.[s.name] 
              || userProfile?.teacherSubjectGrades?.[s.id];
            return !gradeList || gradeList.length === 0 || gradeList.includes('all') || gradeList.includes(grd);
          });

          if (validForGrade.length === 0) {
            baseGroups = [];
          } else {
            const gradeGroupsSet = new Set<string>();
            let hasAll = false;
            validForGrade.forEach(s => {
              const keyWithLevel = `${s.name}__${s.level}`;
              const gradeGroupList = (
                userProfile?.teacherSubjectGroups?.[`${keyWithLevel}__${grd}`] ||
                userProfile?.teacherSubjectGroups?.[`${s.name}__${grd}`] ||
                userProfile?.teacherSubjectGroups?.[`${s.id}__${grd}`]
              );
              const list = (gradeGroupList && gradeGroupList.length > 0)
                ? gradeGroupList
                : (
                    userProfile?.teacherSubjectGroups?.[keyWithLevel] ||
                    userProfile?.teacherSubjectGroups?.[s.name] ||
                    userProfile?.teacherSubjectGroups?.[s.id]
                  );
              if (!list || list.length === 0 || list.includes('all')) {
                hasAll = true;
              } else {
                list.forEach(g => {
                  if (allGroups.includes(g)) gradeGroupsSet.add(g);
                });
              }
            });
            if (hasAll) {
              baseGroups = baseGroups.length > 0 ? baseGroups : allGroups;
            } else {
              baseGroups = allGroups.filter(grp => gradeGroupsSet.has(grp));
            }
          }
        }

        baseGroups.forEach(grp => {
          result.push({
            level: lvl,
            grade: grd,
            group: grp,
            key: `${lvl}__${grd}__${grp}`,
            displayName: `${lvl} ${grd} ${grp}`
          });
        });
      });
    });

    if (result.length === 0 && userProfile?.role === 'Docente' && userProfile.assignedLevel && userProfile.assignedGrade && userProfile.assignedGroup) {
      result.push({
        level: userProfile.assignedLevel,
        grade: userProfile.assignedGrade,
        group: userProfile.assignedGroup,
        key: `${userProfile.assignedLevel}__${userProfile.assignedGrade}__${userProfile.assignedGroup}`,
        displayName: `${userProfile.assignedLevel} ${userProfile.assignedGrade} ${userProfile.assignedGroup}`
      });
    }

    return result;
  }, [availableLevels, settings?.academicGrades, settings?.academicGroups, restrictedGrades, restrictedGroups, isSpecificTeacher, userProfile, subjects]);

  const activeGroupTitle = useMemo(() => {
    if (activeLevel && activeGrade && activeGroup) {
      return `${activeLevel} ${activeGrade} ${activeGroup}`;
    }
    if (activeLevel && activeGrade) {
      return `${activeLevel} ${activeGrade}`;
    }
    if (activeLevel) {
      return `${activeLevel}`;
    }
    return 'Panel de Docente';
  }, [activeLevel, activeGrade, activeGroup]);

  const handleSelectGroup = (item: { level: string; grade: string; group: string }) => {
    setSelectedLevel(item.level);
    setSelectedGrade(item.grade);
    setSelectedGroup(item.group);
    setIsGroupModalOpen(false);
    if (activeTab === 'attendance' || !activeTab) {
      setActiveTab('attendance');
    }
  };

  // Auto-prompt group selection modal on initial entry if teacher has access to multiple groups
  useEffect(() => {
    if (loading || !settings) return;
    if (activeTab === 'seguimiento') return;
    if (accessibleGroupsList.length > 1 && !hasPromptedGroupModalRef.current) {
      hasPromptedGroupModalRef.current = true;
      setIsGroupModalOpen(true);
    }
  }, [loading, settings, accessibleGroupsList.length, activeTab]);

  const evalConfig = useMemo(() => {
    return getLevelEvaluationConfig(settings, activeLevel);
  }, [settings, activeLevel]);

  const gradingScale = evalConfig.gradingScale || 'numeric_10';
  const roundAverages = Boolean(evalConfig.roundAverages);

  const isActivitiesEnabledForCurrentLevel = useMemo(() => {
    if (!activeLevel) return false;
    if (evalConfig?.enableActivities !== undefined) {
      return Boolean(evalConfig.enableActivities);
    }
    const cfg = settings?.levelEvaluationConfig?.[activeLevel];
    if (cfg?.enableActivities !== undefined) {
      return Boolean(cfg.enableActivities);
    }
    if (settings?.teacherActivitiesLevels) {
      const trimmed = activeLevel.trim().toLowerCase();
      return settings.teacherActivitiesLevels.some(l => l && l.trim().toLowerCase() === trimmed);
    }
    return false;
  }, [activeLevel, evalConfig, settings]);

  const isSubjectAttendanceEnabledForCurrentLevel = useMemo(() => {
    if (!activeLevel) return false;
    if (evalConfig?.enableSubjectAttendance !== undefined) {
      return Boolean(evalConfig.enableSubjectAttendance);
    }
    const cfg = settings?.levelEvaluationConfig?.[activeLevel];
    if (cfg?.enableSubjectAttendance !== undefined) {
      return Boolean(cfg.enableSubjectAttendance);
    }
    if (settings?.subjectAttendanceLevels) {
      const trimmed = activeLevel.trim().toLowerCase();
      return settings.subjectAttendanceLevels.some(l => l && l.trim().toLowerCase() === trimmed);
    }
    // Default: enabled for Secundaria and Preparatoria/Bachillerato, disabled for Preescolar and Primaria
    return /secundaria|bachillerato|preparatoria|prepa/i.test(activeLevel);
  }, [activeLevel, evalConfig, settings]);

  // Tab visibility controls configured in Settings -> Panel del Docente
  const isAttendanceTabEnabled = settings ? settings.teacherPortalFeatures?.attendance !== false : false;
  const isGradingTabEnabled = settings ? settings.teacherPortalFeatures?.grading !== false : false;
  const isActivitiesTabEnabled = isActivitiesEnabledForCurrentLevel && (settings ? settings.teacherPortalFeatures?.activities !== false : false);
  const isSeguimientoTabEnabled = settings
    ? settings.teacherPortalFeatures?.seguimiento !== false &&
      (availableLevels.length > 0
        ? availableLevels.some(lvl => isSeguimientoEnabledForLevel(settings, lvl))
        : isSeguimientoEnabledForLevel(settings, activeLevel))
    : false;
  const isHorarioTabEnabled = settings ? settings.teacherPortalFeatures?.horario !== false : false;
  const isCredencialTabEnabled = settings ? settings.teacherPortalFeatures?.credencial !== false : false;
  const isObservationsTabEnabled = isObservationsLevel(activeLevel) && hasPermission('grading', 'view');

  // Auto-switch tab if current activeTab is disabled in settings
  useEffect(() => {
    if (!settings) return;
    const tabMap: Record<string, boolean> = {
      attendance: isAttendanceTabEnabled,
      grading: isGradingTabEnabled,
      observations: isObservationsTabEnabled,
      activities: isActivitiesTabEnabled,
      seguimiento: isSeguimientoTabEnabled,
      horario: isHorarioTabEnabled,
      credencial: isCredencialTabEnabled,
    };

    if (!tabMap[activeTab]) {
      const tabsOrder: Array<'attendance' | 'grading' | 'observations' | 'activities' | 'seguimiento' | 'horario' | 'credencial'> = [
        'attendance', 'grading', 'observations', 'activities', 'seguimiento', 'horario', 'credencial'
      ];
      const valid = tabsOrder.find(t => tabMap[t]);
      if (valid) {
        setActiveTab(valid);
      }
    }
  }, [settings, activeTab, isAttendanceTabEnabled, isGradingTabEnabled, isActivitiesTabEnabled, isSeguimientoTabEnabled, isHorarioTabEnabled, isCredencialTabEnabled]);

  const formatShortDate = (dateStr: string) => {
    if (!dateStr) return '';
    const parts = dateStr.split('-');
    if (parts.length < 3) return dateStr;
    const months = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const monthIdx = parseInt(parts[1], 10) - 1;
    return `${parseInt(parts[2], 10)} ${months[monthIdx] || parts[1]}`;
  };

  // Subjects for the current active level
  const activeLevelSubjects = useMemo(() => {
    let list = subjects.filter(s => 
      s.level && activeLevel && 
      s.level.toLowerCase().trim() === activeLevel.toLowerCase().trim()
    );

    // Filter by subject applicable grades if active grade is selected
    if (activeGrade) {
      list = list.filter(s => isSubjectApplicableToGrade(s, activeGrade));
    }

    // If teacher has specific subject access, filter only assigned subjects (and by grade/group if restricted)
    if (isSpecificTeacher) {
      const allowed = userProfile?.assignedSubjects || [];
      list = list.filter(s => {
        const keyWithLevel = `${s.name}__${s.level}`;
        const isSubjectAllowed = allowed.some(a => 
          a === s.id || 
          a.toLowerCase().trim() === keyWithLevel.toLowerCase().trim() ||
          a.toLowerCase().trim() === s.name.toLowerCase().trim()
        );
        if (!isSubjectAllowed) return false;

        // Check if grade-restricted for this subject
        const gradeList = userProfile?.teacherSubjectGrades?.[keyWithLevel] 
          || userProfile?.teacherSubjectGrades?.[s.name] 
          || userProfile?.teacherSubjectGrades?.[s.id];

        if (gradeList && gradeList.length > 0 && !gradeList.includes('all')) {
          if (activeGrade && !gradeList.includes(activeGrade)) {
            return false;
          }
        }

        // Check if group-restricted for this subject (grade-specific first, fallback to general)
        const gradeGroupList = (activeGrade && (
          userProfile?.teacherSubjectGroups?.[`${keyWithLevel}__${activeGrade}`] ||
          userProfile?.teacherSubjectGroups?.[`${s.name}__${activeGrade}`] ||
          userProfile?.teacherSubjectGroups?.[`${s.id}__${activeGrade}`]
        )) || undefined;

        const groupList = gradeGroupList || (
          userProfile?.teacherSubjectGroups?.[keyWithLevel] ||
          userProfile?.teacherSubjectGroups?.[s.name] ||
          userProfile?.teacherSubjectGroups?.[s.id]
        );

        if (groupList && groupList.length > 0 && !groupList.includes('all')) {
          if (activeGroup && !groupList.includes(activeGroup)) {
            return false;
          }
        }

        return true;
      });
    }

    // CRITICAL: Deduplicate subjects by normalized name within the same level
    // This strictly guarantees no subject is ever duplicated in the grading table
    const seenNames = new Set<string>();
    list = list.filter(s => {
      const norm = s.name.toLowerCase().trim();
      if (seenNames.has(norm)) return false;
      seenNames.add(norm);
      return true;
    });

    return list;
  }, [subjects, activeLevel, activeGrade, activeGroup, isSpecificTeacher, userProfile]);

  // Academic and Autonomía Curricular subjects (combined, used for average calculations)
  const academicLevelSubjects = useMemo(() => {
    return activeLevelSubjects.filter(s => 
      s.category !== 'Aspectos Formativos' && s.category !== 'Desarrollo Personal'
    );
  }, [activeLevelSubjects]);

  // Pure academic subjects only
  const pureAcademicSubjects = useMemo(() => {
    return activeLevelSubjects.filter(s => 
      !s.category || s.category === 'Académica'
    );
  }, [activeLevelSubjects]);

  // Desarrollo Personal subjects (formerly Aspectos Formativos)
  const personalDevLevelSubjects = useMemo(() => {
    return activeLevelSubjects.filter(s => 
      s.category === 'Aspectos Formativos' || s.category === 'Desarrollo Personal'
    );
  }, [activeLevelSubjects]);

  // Helper to check if a subject name or legacy field corresponds to Desarrollo Personal / Aspectos Formativos
  const isPersonalDevSubjectOrField = useCallback((fieldOrSubjName: string, isSubject: boolean) => {
    if (!isSubject) {
      return ['conduct', 'uniform', 'attendance', 'tasksNotDone', 'tardies', 'cleanliness'].includes(fieldOrSubjName);
    }
    const lower = (fieldOrSubjName || '').toLowerCase().trim();
    if (['conducta', 'uniforme', 'faltas', 'falta', 'inasistencia', 'inasistencias', 'tareas', 'tareas no realizadas', 'retardo', 'retardos', 'aseo', 'limpieza'].includes(lower)) {
      return true;
    }
    const found = activeLevelSubjects.find(s => s.name === fieldOrSubjName || s.id === fieldOrSubjName);
    return found ? (found.category === 'Aspectos Formativos' || found.category === 'Desarrollo Personal') : false;
  }, [activeLevelSubjects]);

  // Autonomía Curricular subjects only
  const autonomyCurricularSubjects = useMemo(() => {
    return activeLevelSubjects.filter(s => 
      s.category === 'Autonomía Curricular'
    );
  }, [activeLevelSubjects]);

  // Recursamiento subjects only
  const recursamientoSubjects = useMemo(() => {
    return activeLevelSubjects.filter(s => 
      s.category === 'Recursamiento'
    );
  }, [activeLevelSubjects]);

  // Keep selectedSubjectId synchronized with available subjects
  useEffect(() => {
    if (activeLevelSubjects.length > 0) {
      if (!selectedSubjectId || !activeLevelSubjects.some(s => s.id === selectedSubjectId)) {
        setSelectedSubjectId(activeLevelSubjects[0].id);
      }
    } else {
      setSelectedSubjectId('');
    }
  }, [activeLevelSubjects, selectedSubjectId]);

  const selectedSubject = useMemo(() => {
    return activeLevelSubjects.find(s => s.id === selectedSubjectId) || activeLevelSubjects[0] || null;
  }, [activeLevelSubjects, selectedSubjectId]);

  // Keep attendanceSubjectId synchronized with available subjects
  useEffect(() => {
    if (isSubjectAttendanceEnabledForCurrentLevel && activeLevelSubjects.length > 0) {
      if (!attendanceSubjectId || !activeLevelSubjects.some(s => s.id === attendanceSubjectId)) {
        setAttendanceSubjectId(activeLevelSubjects[0].id);
      }
    } else if (!isSubjectAttendanceEnabledForCurrentLevel) {
      if (attendanceSubjectId) {
        setAttendanceSubjectId('');
      }
    }
  }, [isSubjectAttendanceEnabledForCurrentLevel, activeLevelSubjects, attendanceSubjectId]);

  const selectedAttendanceSubject = useMemo(() => {
    if (!isSubjectAttendanceEnabledForCurrentLevel) return null;
    return activeLevelSubjects.find(s => s.id === attendanceSubjectId) || activeLevelSubjects[0] || null;
  }, [isSubjectAttendanceEnabledForCurrentLevel, activeLevelSubjects, attendanceSubjectId]);

  // Keep selectedObsSubjectId synchronized with pureAcademicSubjects
  useEffect(() => {
    if (pureAcademicSubjects.length > 0) {
      if (!selectedObsSubjectId || !pureAcademicSubjects.some(s => s.id === selectedObsSubjectId)) {
        setSelectedObsSubjectId(pureAcademicSubjects[0].id);
      }
    } else {
      setSelectedObsSubjectId('');
    }
  }, [pureAcademicSubjects, selectedObsSubjectId]);

  const selectedObsSubject = useMemo(() => {
    return pureAcademicSubjects.find(s => s.id === selectedObsSubjectId) || pureAcademicSubjects[0] || null;
  }, [pureAcademicSubjects, selectedObsSubjectId]);

  // Map raw attendance records to studentId, filtering by subject if enabled for this level
  const attendance = useMemo(() => {
    const attMap: Record<string, Attendance> = {};
    rawAttendance.forEach(data => {
      if (isSubjectAttendanceEnabledForCurrentLevel) {
        if (attendanceSubjectId && data.subjectId === attendanceSubjectId) {
          attMap[data.studentId] = data;
        }
      } else {
        if (!data.subjectId) {
          attMap[data.studentId] = data;
        }
      }
    });
    return attMap;
  }, [rawAttendance, isSubjectAttendanceEnabledForCurrentLevel, attendanceSubjectId]);

  // Filter activities for the currently selected subject in the activities tab
  const currentSubjectActivities = useMemo(() => {
    if (!selectedSubjectId) return [];
    return activities.filter(act => {
      if (act.subjectId) {
        return act.subjectId === selectedSubjectId;
      }
      // If legacy activity without subjectId, assign it to the first subject
      return activeLevelSubjects[0]?.id === selectedSubjectId;
    });
  }, [activities, selectedSubjectId, activeLevelSubjects]);

  // Calculate the average of activities for a given student in a specific subject
  const getStudentActivityAverage = (studentId: string, subjectId: string): { raw: string; num: number | null } => {
    const targetActs = activities.filter(a => {
      if (a.subjectId) return a.subjectId === subjectId;
      return activeLevelSubjects[0]?.id === subjectId;
    });

    if (targetActs.length === 0) return { raw: '-', num: null };

    let sum = 0;
    let count = 0;

    for (const act of targetActs) {
      const score = act.scores?.[studentId];
      const numericVal = gradeToNumeric(score, gradingScale);
      if (numericVal !== null) {
        sum += numericVal;
        count++;
      }
    }

    if (count === 0) return { raw: '-', num: null };
    const avgStr = formatAverage(sum, count, gradingScale, roundAverages);
    const avgNum = gradingScale === 'letters' ? null : (gradingScale === 'numeric_100' ? Math.round(Number(avgStr)) : parseFloat(avgStr));
    return { raw: avgStr, num: avgNum };
  };

  const students = useMemo(() => {
    // If Docente with specific subject access:
    // Strictly verify that active level, grade, and group are valid and assigned,
    // and that the teacher has at least one active assigned subject in this group
    if (isSpecificTeacher) {
      if (!activeLevel || !activeGrade || !activeGroup) return [];
      if (!availableLevels.includes(activeLevel)) return [];
      if (!availableGrades.includes(activeGrade)) return [];
      if (!availableGroups.includes(activeGroup)) return [];
      if (activeLevelSubjects.length === 0) return [];
    } else if (userProfile?.role === 'Docente') {
      if (!activeLevel || !activeGrade || !activeGroup) return [];
      if (availableLevels.length > 0 && !availableLevels.includes(activeLevel)) return [];
      if (availableGrades.length > 0 && !availableGrades.includes(activeGrade)) return [];
      if (availableGroups.length > 0 && !availableGroups.includes(activeGroup)) return [];
    }

    let list = [...allStudents];
    if (restrictedLevels.length > 0) {
      list = list.filter(s => restrictedLevels.includes(s.level));
    }
    if (restrictedGrades.length > 0) {
      list = list.filter(s => restrictedGrades.includes(s.grade));
    }
    if (restrictedGroups.length > 0) {
      list = list.filter(s => restrictedGroups.includes(s.group || ''));
    }

    if (activeLevel) {
      list = list.filter(s => s.level?.toLowerCase().trim() === activeLevel.toLowerCase().trim());
    }
    if (activeGrade) {
      list = list.filter(s => s.grade === activeGrade);
    }
    if (activeGroup) {
      list = list.filter(s => s.group === activeGroup);
    }

    // Si el docente tiene materias asignadas en este nivel y todas son TAES con alumnos específicos,
    // mostrar únicamente a los alumnos seleccionados/inscritos en dichas TAES.
    if (isSpecificTeacher && activeLevelSubjects.length > 0 && activeLevelSubjects.every(s => s.isTae && s.taeStudentMode === 'specific')) {
      list = list.filter(student => activeLevelSubjects.some(s => isStudentEnrolledInSubject(s, student.id, student.grade)));
    }

    return list.sort((a, b) => {
      const nameA = `${a.lastName || ''} ${a.motherLastName || ''} ${a.name || ''}`.trim().toLowerCase();
      const nameB = `${b.lastName || ''} ${b.motherLastName || ''} ${b.name || ''}`.trim().toLowerCase();
      return nameA.localeCompare(nameB, 'es', { sensitivity: 'base' });
    });
  }, [allStudents, restrictedLevels, restrictedGrades, restrictedGroups, activeLevel, activeGrade, activeGroup, isSpecificTeacher, availableLevels, availableGrades, availableGroups, activeLevelSubjects]);
  // Evaluates whether current subject activities are completely synchronized with Calificaciones
  const isActivitiesSyncedWithGrades = useMemo(() => {
    if (currentSubjectActivities.length === 0) return true;
    if (!selectedSubjectId || !selectedSubject) return true;

    if (unsyncedSubjects[selectedSubjectId] === true) {
      return false;
    }

    let hasAtLeastOneScore = false;
    for (const student of students) {
      if (selectedSubject && !isStudentEnrolledInSubject(selectedSubject, student.id, student.grade)) continue;
      const avg = getStudentActivityAverage(student.id, selectedSubjectId);
      if (avg.raw === '-') continue;
      hasAtLeastOneScore = true;

      const currentGrade = grades[student.id]?.subjects?.[selectedSubject.name] ?? grades[student.id]?.subjects?.[selectedSubjectId];
      if (currentGrade === undefined || currentGrade === null || currentGrade === '') {
        return false;
      }

      if (gradingScale === 'letters') {
        if (String(currentGrade).toUpperCase().trim() !== avg.raw.toUpperCase().trim()) {
          return false;
        }
      } else {
        const numGrade = parseFloat(String(currentGrade));
        const numAvg = parseFloat(avg.raw);
        if (isNaN(numGrade) || Math.abs(numGrade - numAvg) > 0.01) {
          return false;
        }
      }
    }

    if (!hasAtLeastOneScore) return true;
    return true;
  }, [currentSubjectActivities, selectedSubjectId, selectedSubject, unsyncedSubjects, students, grades, gradingScale, activities]);

  // Adjust selectedBimestre if it exceeds the level's period count
  useEffect(() => {
    if (evalConfig.periodCount && selectedBimestre > evalConfig.periodCount) {
      setSelectedBimestre(1);
    }
  }, [evalConfig.periodCount, selectedBimestre]);

  const [currentCycleId, setCurrentCycleId] = useState('');
  const [cycles, setCycles] = useState<SchoolCycle[]>([]);
  const [selectedLevelSchema, setSelectedLevelSchema] = useState('');

  // Fetch school cycles
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'cycles'), (snap) => {
      setCycles(snap.docs.map(d => ({ id: d.id, ...d.data() } as SchoolCycle)));
    });
    return unsub;
  }, []);

  // Dynamic activePeriods for layout
  const activePeriods = useMemo(() => {
    if (settings?.levelPeriods?.[selectedLevelSchema] && settings.levelPeriods[selectedLevelSchema].length > 0) {
      return settings.levelPeriods[selectedLevelSchema];
    }
    return DEFAULT_TIME_PERIODS;
  }, [settings, selectedLevelSchema]);

  // Helper to map and lookup slots
  const getCellSlot = (dayId: number, periodIndex: number) => {
    return mySchedules.find(s => {
      if (s.day !== dayId) return false;
      if (s.periodIndex === periodIndex) return true;
      // Fallback for old class-only indexing when using the default time periods
      const isDefault = activePeriods === DEFAULT_TIME_PERIODS;
      if (isDefault) {
        const mappedIndex = s.periodIndex < 3 ? s.periodIndex : s.periodIndex + 1;
        return mappedIndex === periodIndex;
      }
      return false;
    });
  };

  // Listen to schedules for current cycle
  useEffect(() => {
    if (!currentCycleId) return;
    const unsub = subscribeToSchedules(currentCycleId, (slots) => {
      setSchedules(slots);
    });
    return unsub;
  }, [currentCycleId]);

  // Listen to today's substitutions
  useEffect(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    const unsub = subscribeToSubstitutions(todayStr, (subs) => {
      setSubstitutions(subs);
    });
    return unsub;
  }, []);

  // Filter teacher's own schedules
  const mySchedules = useMemo(() => {
    if (!userProfile) return [];
    return schedules.filter(s => s.teacherId === userProfile.id);
  }, [schedules, userProfile]);

  // Substitutions assigned to the teacher today
  const mySubstitutionsToday = useMemo(() => {
    if (!userProfile) return [];
    return substitutions.filter(sub => sub.substituteTeacherId === userProfile.id);
  }, [substitutions, userProfile]);

  // Fetch settings for cycle
  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'general'), (snap) => {
      if (snap.exists()) {
        const data = snap.data() as AppSettings;
        setSettings(data);
        setCurrentCycleId(data.currentCycleId || '');
      }
    });
    return unsub;
  }, []);

  // Initialize schema selection based on user profile or available levels
  useEffect(() => {
    if (userProfile?.assignedLevel) {
      setSelectedLevelSchema(userProfile.assignedLevel);
    } else if (settings?.academicLevels && settings.academicLevels.length > 0) {
      setSelectedLevelSchema(settings.academicLevels[0]);
    }
  }, [userProfile?.assignedLevel, settings?.academicLevels]);

  // Fetch subjects
  useEffect(() => {
    const unsub = onSnapshot(collection(db, 'subjects'), (snap) => {
      setSubjects(snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Subject)));
    });
    return unsub;
  }, []);

  // Fetch students once
  useEffect(() => {
    let isMounted = true;

    // Safety timeout: Ensure the portal doesn't get stuck indefinitely if network is slow
    const safetyTimer = setTimeout(() => {
      if (isMounted) {
        console.warn("TeacherPortal: Timeout de seguridad alcanzado cargando alumnos.");
        setLoading(false);
      }
    }, 6000);

    const unsubStudents = onSnapshot(collection(db, 'students'), (snap) => {
      clearTimeout(safetyTimer);
      if (!isMounted) return;
      const list = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Student));
      setAllStudents(list);
      setLoading(false);
    }, (error) => {
      clearTimeout(safetyTimer);
      console.error("Error loading students:", error);
      if (isMounted) setLoading(false);
    });

    return () => {
      isMounted = false;
      clearTimeout(safetyTimer);
      unsubStudents();
    };
  }, []);

  // Helper to normalize Firestore grade docs that may contain legacy literal dot keys
  const normalizeGradeDoc = (docId: string, raw: any): StudentGrade => {
    const subjects = { ...(raw.subjects || {}) };
    const subjectObservations = { ...(raw.subjectObservations || {}) };
    const observations = { ...(raw.observations || {}) };

    Object.keys(raw).forEach(key => {
      if (key.startsWith('subjects.')) {
        const subjName = key.slice('subjects.'.length);
        if (raw[key] !== undefined && raw[key] !== null) {
          subjects[subjName] = raw[key];
        }
      } else if (key.startsWith('subjectObservations.')) {
        const subjName = key.slice('subjectObservations.'.length);
        if (raw[key] !== undefined && raw[key] !== null) {
          subjectObservations[subjName] = raw[key];
        }
      } else if (key.startsWith('observations.')) {
        const subjName = key.slice('observations.'.length);
        if (raw[key] !== undefined && raw[key] !== null) {
          observations[subjName] = raw[key];
        }
      }
    });

    const getSubjVal = (matchNames: string[]) => {
      for (const [k, v] of Object.entries(subjects)) {
        if (matchNames.includes(k.toLowerCase().trim()) && v !== '' && v !== undefined && v !== null && v !== 0 && v !== '0') {
          return v;
        }
      }
      return '';
    };

    const conduct = raw.conduct === 0 || raw.conduct === '0' ? '' : (raw.conduct || getSubjVal(['conducta']));
    const uniform = raw.uniform === 0 || raw.uniform === '0' ? '' : (raw.uniform || getSubjVal(['uniforme']));
    const tasksNotDone = raw.tasksNotDone === 0 || raw.tasksNotDone === '0' ? '' : (raw.tasksNotDone || getSubjVal(['tareas', 'tareas no realizadas']));
    const tardies = raw.tardies === 0 || raw.tardies === '0' ? '' : (raw.tardies || getSubjVal(['retardo', 'retardos']));
    const cleanliness = raw.cleanliness === 0 || raw.cleanliness === '0' ? '' : (raw.cleanliness || getSubjVal(['aseo', 'limpieza']));

    return {
      ...raw,
      id: docId,
      subjects,
      subjectObservations,
      observations,
      conduct,
      uniform,
      tasksNotDone,
      tardies,
      cleanliness
    };
  };

  // Fetch grades for the selected bimestre
  useEffect(() => {
    if (!currentCycleId) return;

    const unsubGrades = onSnapshot(
      query(
        collection(db, 'grades'), 
        where('bimestre', '==', selectedBimestre),
        where('cycleId', '==', currentCycleId)
      ),
      (snap) => {
        const gradesMap: Record<string, StudentGrade> = {};
        snap.docs.forEach(doc => {
          const normalized = normalizeGradeDoc(doc.id, doc.data());
          gradesMap[normalized.studentId] = normalized;
        });

        // Safely merge with local state to PREVENT remote snapshots from wiping out uncommitted inputs
        setGrades(prev => {
          const next: Record<string, StudentGrade> = { ...gradesMap };

          Object.keys(prev).forEach(studentId => {
            const localGrade = prev[studentId];
            if (!localGrade) return;

            const remoteGrade: StudentGrade = next[studentId] || {
              id: `${studentId}_B${selectedBimestre}_${currentCycleId}`,
              studentId,
              bimestre: selectedBimestre,
              cycleId: currentCycleId,
              subjects: {},
              subjectObservations: {},
              observations: {},
              conduct: '',
              uniform: '',
              attendance: '',
              tasksNotDone: '',
              tardies: '',
              cleanliness: '',
              updatedAt: null as any,
              createdBy: ''
            };

            const mergedSubjects = { ...(remoteGrade.subjects || {}) };
            const mergedObs = { ...(remoteGrade.subjectObservations || remoteGrade.observations || {}) };
            let finalAttendance = remoteGrade.attendance;
            let hasDirty = false;

            // Robust value comparison handling strings vs numbers (e.g. 9.0 vs 9, letters, etc.)
            const isValueConfirmed = (localVal: any, remoteVal: any) => {
              if (localVal === '' || localVal === undefined || localVal === null) {
                return remoteVal === undefined || remoteVal === null || remoteVal === '';
              }
              if (remoteVal === undefined || remoteVal === null || remoteVal === '') {
                return false;
              }
              const numLocal = parseFloat(String(localVal));
              const numRemote = parseFloat(String(remoteVal));
              if (!isNaN(numLocal) && !isNaN(numRemote)) {
                return Math.abs(numLocal - numRemote) < 0.001;
              }
              return String(remoteVal).toUpperCase().trim() === String(localVal).toUpperCase().trim();
            };

            const now = Date.now();
            // 1. Check all dirty fields for this student in dirtyFieldsRef (even if set to empty string '')
            for (const [dirtyKey, dirtyEntry] of dirtyFieldsRef.current.entries()) {
              const isExpired = (now - dirtyEntry.timestamp) > 8000; // Auto-expire after 8s TTL to prevent zombie locks

              if (dirtyKey.startsWith(`subj::${studentId}::`)) {
                const subjName = dirtyKey.slice(`subj::${studentId}::`.length);
                const remoteVal = remoteGrade.subjects?.[subjName];
                const isConfirmed = isValueConfirmed(dirtyEntry.value, remoteVal);

                if ((isConfirmed && now - dirtyEntry.timestamp > 1000) || isExpired) {
                  dirtyFieldsRef.current.delete(dirtyKey);
                } else {
                  mergedSubjects[subjName] = dirtyEntry.value;
                  hasDirty = true;
                }
              } else if (dirtyKey.startsWith(`obs::${studentId}::`)) {
                const subjName = dirtyKey.slice(`obs::${studentId}::`.length);
                const remoteVal = remoteGrade.subjectObservations?.[subjName] ?? remoteGrade.observations?.[subjName];
                const isConfirmed = isValueConfirmed(dirtyEntry.value, remoteVal);

                if ((isConfirmed && now - dirtyEntry.timestamp > 1000) || isExpired) {
                  dirtyFieldsRef.current.delete(dirtyKey);
                } else {
                  mergedObs[subjName] = dirtyEntry.value;
                  hasDirty = true;
                }
              } else if (dirtyKey.startsWith(`field::${studentId}::`)) {
                const fieldName = dirtyKey.slice(`field::${studentId}::`.length) as keyof StudentGrade;
                const remoteVal = (remoteGrade as any)[fieldName];
                const isConfirmed = isValueConfirmed(dirtyEntry.value, remoteVal);

                if ((isConfirmed && now - dirtyEntry.timestamp > 1000) || isExpired) {
                  dirtyFieldsRef.current.delete(dirtyKey);
                } else {
                  if (fieldName === 'attendance') finalAttendance = dirtyEntry.value;
                  hasDirty = true;
                }
              }
            }

            // 2. Protect the input currently being typed in by the user
            if (activeInputKeyRef.current) {
              if (activeInputKeyRef.current.startsWith(`subj::${studentId}::`)) {
                const activeSubj = activeInputKeyRef.current.slice(`subj::${studentId}::`.length);
                if (localGrade.subjects && activeSubj in localGrade.subjects) {
                  mergedSubjects[activeSubj] = localGrade.subjects[activeSubj];
                  hasDirty = true;
                }
              } else if (activeInputKeyRef.current.startsWith(`obs::${studentId}::`)) {
                const activeSubj = activeInputKeyRef.current.slice(`obs::${studentId}::`.length);
                if (localGrade.subjectObservations && activeSubj in localGrade.subjectObservations) {
                  mergedObs[activeSubj] = localGrade.subjectObservations[activeSubj];
                  hasDirty = true;
                }
              }
            }

            if (hasDirty) {
              next[studentId] = {
                ...remoteGrade,
                subjects: mergedSubjects,
                subjectObservations: mergedObs,
                observations: mergedObs,
                attendance: finalAttendance
              };
            }
          });

          return next;
        });
      },
      (error) => {
        console.error("Error loading grades:", error);
      }
    );

    return () => {
      unsubGrades();
      dirtyFieldsRef.current.clear();
      activeInputKeyRef.current = null;
      Object.keys(saveTimeoutRef.current).forEach(k => {
        clearTimeout(saveTimeoutRef.current[k]);
        delete saveTimeoutRef.current[k];
      });
    };
  }, [selectedBimestre, currentCycleId]);

  // Fetch all grades in active cycle across all periods for cumulative averages
  useEffect(() => {
    if (!currentCycleId) {
      setAllCycleGrades([]);
      return;
    }

    const unsubAllGrades = onSnapshot(
      query(
        collection(db, 'grades'),
        where('cycleId', '==', currentCycleId)
      ),
      (snap) => {
        const list = snap.docs.map(doc => normalizeGradeDoc(doc.id, doc.data()));
        setAllCycleGrades(list);
      },
      (error) => {
        console.error("Error loading all cycle grades:", error);
      }
    );

    return () => unsubAllGrades();
  }, [currentCycleId]);

  // Fetch activities for active class and period
  useEffect(() => {
    if (!currentCycleId || !selectedBimestre || !activeLevel || !activeGrade || !activeGroup) {
      setActivities([]);
      return;
    }

    const q = query(
      collection(db, 'teacherActivities'),
      where('cycleId', '==', currentCycleId),
      where('period', '==', selectedBimestre)
    );

    const unsubActivities = onSnapshot(q, (snap) => {
      const list: TeacherActivity[] = [];
      snap.docs.forEach(docSnap => {
        const data = docSnap.data() as TeacherActivity;
        const act = { ...data, id: docSnap.id };
        if (
          act.level === activeLevel &&
          act.grade === activeGrade &&
          act.group === activeGroup
        ) {
          // If role is Docente, only show activities created by this teacher
          if (userProfile?.role === 'Docente' && act.teacherId && act.teacherId !== userProfile.id) {
            return;
          }
          list.push(act);
        }
      });
      list.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
      setActivities(list);
    }, (error) => {
      console.error("Error loading activities:", error);
    });

    return () => unsubActivities();
  }, [currentCycleId, selectedBimestre, activeLevel, activeGrade, activeGroup, userProfile?.id, userProfile?.role]);

  const isSecundariaOrPrepa = useMemo(() => isSubjectLockLevel(activeLevel), [activeLevel]);

  // Fetch lock status for all periods of current class (including subject-level locks for Secundaria / Preparatoria)
  useEffect(() => {
    if (!currentCycleId || !activeLevel || !activeGrade) {
      setClassLocks([]);
      setLockedPeriods({});
      setIsBimestreLocked(false);
      return;
    }

    const q = query(
      collection(db, 'bimestreLocks'),
      where('cycleId', '==', currentCycleId),
      where('level', '==', activeLevel),
      where('grade', '==', activeGrade),
      where('group', '==', activeGroup || '')
    );

    const unsub = onSnapshot(q, (snap) => {
      const locks = snap.docs.map(d => ({ ...d.data(), id: d.id } as BimestreLock));
      setClassLocks(locks);
    }, (error) => {
      console.error("Error reading lock status:", error);
    });

    return () => unsub();
  }, [activeLevel, activeGrade, activeGroup, currentCycleId]);

  // Checks whether a specific subject is locked in a period (or if the period has a global lock)
  const isSubjectLockedInPeriod = useCallback((b: number, subjectId?: string, subjectName?: string): boolean => {
    if (!classLocks || classLocks.length === 0) return false;

    // 1. For Preescolar / Primaria: check if there is a global lock for this period
    if (!isSecundariaOrPrepa) {
      const hasGlobal = classLocks.some(l => Number(l.bimestre) === Number(b) && !l.subjectId && l.locked);
      if (hasGlobal) return true;
    }

    // 2. If subject-level locking applies (Secundaria or Preparatoria)
    if (isSecundariaOrPrepa && (subjectId || subjectName)) {
      return classLocks.some(l => {
        if (Number(l.bimestre) !== Number(b) || !l.locked) return false;
        if (subjectId && l.subjectId === subjectId) return true;
        if (subjectName && l.subjectName && l.subjectName.toLowerCase().trim() === subjectName.toLowerCase().trim()) return true;
        return false;
      });
    }

    return false;
  }, [classLocks, isSecundariaOrPrepa]);

  // Update lockedPeriods map across all periods
  useEffect(() => {
    const periodsMap: Record<number, boolean> = {};

    Array.from({ length: evalConfig.periodCount }, (_, i) => i + 1).forEach((b) => {
      if (!isSecundariaOrPrepa) {
        // Global lock for Primaria/Preescolar
        periodsMap[b] = classLocks.some(l => Number(l.bimestre) === Number(b) && !l.subjectId && l.locked);
      } else {
        // For Secundaria / Preparatoria:
        // A period is fully locked for this teacher ONLY if all of their relevant subjects are locked
        if (activeTab === 'activities' && selectedSubjectId) {
          periodsMap[b] = isSubjectLockedInPeriod(b, selectedSubjectId, selectedSubject?.name);
        } else if (activeLevelSubjects.length > 0) {
          periodsMap[b] = activeLevelSubjects.every(s => isSubjectLockedInPeriod(b, s.id, s.name));
        } else {
          // If subjects are not loaded yet or teacher has no subjects in this class, period is NOT locked
          periodsMap[b] = false;
        }
      }
    });

    setLockedPeriods(periodsMap);
  }, [classLocks, evalConfig.periodCount, isSecundariaOrPrepa, activeTab, selectedSubjectId, selectedSubject, activeLevelSubjects, isSubjectLockedInPeriod]);

  // Keep isBimestreLocked in sync with selected period and active subject
  useEffect(() => {
    if (!isSecundariaOrPrepa) {
      setIsBimestreLocked(!!lockedPeriods[selectedBimestre]);
    } else {
      if (activeTab === 'activities' && selectedSubjectId) {
        setIsBimestreLocked(isSubjectLockedInPeriod(selectedBimestre, selectedSubjectId, selectedSubject?.name));
      } else if (activeTab === 'observations' && selectedObsSubjectId) {
        setIsBimestreLocked(isSubjectLockedInPeriod(selectedBimestre, selectedObsSubjectId, selectedObsSubject?.name));
      } else if (activeLevelSubjects.length > 0) {
        setIsBimestreLocked(activeLevelSubjects.every(s => isSubjectLockedInPeriod(selectedBimestre, s.id, s.name)));
      } else {
        setIsBimestreLocked(false);
      }
    }
  }, [lockedPeriods, selectedBimestre, isSecundariaOrPrepa, activeTab, selectedSubjectId, selectedSubject, selectedObsSubjectId, selectedObsSubject, activeLevelSubjects, isSubjectLockedInPeriod]);

  const isAllAssignedSubjectsLocked = useMemo(() => {
    if (!isSecundariaOrPrepa) {
      return !!lockedPeriods[selectedBimestre];
    }
    if (activeLevelSubjects.length === 0) {
      return false;
    }
    return activeLevelSubjects.every(s => isSubjectLockedInPeriod(selectedBimestre, s.id, s.name));
  }, [isSecundariaOrPrepa, lockedPeriods, selectedBimestre, activeLevelSubjects, isSubjectLockedInPeriod]);

  const isCurrentActivitySubjectLocked = useMemo(() => {
    if (!isSecundariaOrPrepa) return !!lockedPeriods[selectedBimestre];
    return isSubjectLockedInPeriod(selectedBimestre, selectedSubjectId, selectedSubject?.name);
  }, [isSecundariaOrPrepa, lockedPeriods, selectedBimestre, selectedSubjectId, selectedSubject, isSubjectLockedInPeriod]);

  const isCurrentObsSubjectLocked = useMemo(() => {
    if (!isSecundariaOrPrepa) return !!lockedPeriods[selectedBimestre];
    return isSubjectLockedInPeriod(selectedBimestre, selectedObsSubjectId, selectedObsSubject?.name);
  }, [isSecundariaOrPrepa, lockedPeriods, selectedBimestre, selectedObsSubjectId, selectedObsSubject, isSubjectLockedInPeriod]);

  // Reset manual selection when switching tabs or class selection
  useEffect(() => {
    hasManuallySelectedPeriodRef.current = false;
  }, [activeTab, activeLevel, activeGrade, activeGroup]);

  // Auto-advance to the next available (unlocked) period when entering grading or activities or when locks update
  useEffect(() => {
    if (activeTab !== 'grading' && activeTab !== 'activities') return;
    if (hasManuallySelectedPeriodRef.current) return;
    if (!currentCycleId || !activeLevel || !activeGrade) return;

    // Find the first period that is NOT locked
    const firstAvailable = Array.from({ length: evalConfig.periodCount }, (_, i) => i + 1)
      .find(b => !lockedPeriods[b]);

    if (firstAvailable) {
      if (selectedBimestre !== firstAvailable) {
        setSelectedBimestre(firstAvailable as Bimestre);
      }
    } else if (Object.keys(lockedPeriods).length >= evalConfig.periodCount) {
      // If all periods are finalized/locked, stay on the last period
      if (selectedBimestre !== evalConfig.periodCount) {
        setSelectedBimestre(evalConfig.periodCount as Bimestre);
      }
    }
  }, [activeTab, lockedPeriods, evalConfig.periodCount, currentCycleId, activeLevel, activeGrade, selectedBimestre]);

  // Fetch attendance for selected date
  useEffect(() => {
    if (!currentCycleId || activeTab !== 'attendance') return;

    const unsubAttendance = onSnapshot(
      query(
        collection(db, 'attendance'), 
        where('date', '==', selectedDate),
        where('cycleId', '==', currentCycleId)
      ),
      (snap) => {
        const list = snap.docs.map(doc => ({ ...doc.data(), id: doc.id } as Attendance));
        setRawAttendance(list);
      },
      (error) => {
        console.error("Error loading attendance:", error);
      }
    );

    return () => unsubAttendance();
  }, [selectedDate, currentCycleId, activeTab]);

  // Fetch all 'Falta' records in the active cycle to calculate cumulative inasistencias per period
  useEffect(() => {
    if (!currentCycleId) {
      setCycleAbsences([]);
      return;
    }

    const unsubAbsences = onSnapshot(
      query(
        collection(db, 'attendance'),
        where('cycleId', '==', currentCycleId),
        where('status', '==', 'Falta')
      ),
      (snap) => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as Attendance));
        setCycleAbsences(list);
      },
      (error) => {
        console.error("Error loading cycle absences:", error);
      }
    );

    return () => unsubAbsences();
  }, [currentCycleId]);

  const getStudentAbsenceCount = (studentId: string, period: number): number => {
    return cycleAbsences.filter(att => {
      if (att.studentId !== studentId) return false;
      const attPeriod = att.period || getPeriodForDate(att.date, evalConfig.periodCount);
      return attPeriod === period;
    }).length;
  };

  const getStudentCumulativeAbsences = (studentId: string) => {
    const currentPeriod = getPeriodForDate(selectedDate, evalConfig.periodCount);
    const useSubject = isSubjectAttendanceEnabledForCurrentLevel && Boolean(attendanceSubjectId);

    const studentCycleFaltas = cycleAbsences.filter(a => {
      if (a.studentId !== studentId) return false;
      if (useSubject && a.subjectId && a.subjectId !== attendanceSubjectId) return false;
      return true;
    });

    const totalCycle = studentCycleFaltas.length;
    const totalPeriod = studentCycleFaltas.filter(a => {
      const p = a.period || getPeriodForDate(a.date, evalConfig.periodCount);
      return p === currentPeriod;
    }).length;

    return { totalCycle, totalPeriod, currentPeriod };
  };

  const handleOpenAbsencesModal = (student: Student) => {
    const useSubject = isSubjectAttendanceEnabledForCurrentLevel && Boolean(attendanceSubjectId);
    const studentFaltas = cycleAbsences.filter(a => {
      if (a.studentId !== student.id) return false;
      if (useSubject && a.subjectId && a.subjectId !== attendanceSubjectId) return false;
      return true;
    });
    studentFaltas.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    if (studentFaltas.length === 0) return;
    setAbsenceDatesModal({ student, absences: studentFaltas });
  };

  // Map of all cycle grades indexed by studentId and period (bimestre)
  const cycleGradesByStudentAndPeriod = useMemo(() => {
    const map: Record<string, Record<number, StudentGrade>> = {};
    allCycleGrades.forEach(g => {
      if (!map[g.studentId]) {
        map[g.studentId] = {};
      }
      map[g.studentId][g.bimestre] = g;
    });
    return map;
  }, [allCycleGrades]);

  // Calculate cumulative average for a specific subject and student across evaluated periods
  const getSubjectCumulativeAverage = (studentId: string, subjectName: string) => {
    let sum = 0;
    let count = 0;
    const periodsData: Array<{ period: number; rawVal: any; numericVal: number | null }> = [];

    for (let p = 1; p <= evalConfig.periodCount; p++) {
      const gradeDoc = p === selectedBimestre 
        ? (grades[studentId] || cycleGradesByStudentAndPeriod[studentId]?.[p])
        : cycleGradesByStudentAndPeriod[studentId]?.[p];

      const rawVal = gradeDoc?.subjects?.[subjectName];
      const numeric = gradeToNumeric(rawVal, gradingScale);
      periodsData.push({ period: p, rawVal, numericVal: numeric });
      if (numeric !== null) {
        sum += numeric;
        count++;
      }
    }

    const avgFormatted = formatAverage(sum, count, gradingScale, roundAverages);
    const avgNumeric = count > 0 ? (sum / count) : null;

    return { sum, count, avgFormatted, avgNumeric, periodsData };
  };

  // Calculate overall average for a student across all academic subjects of this teacher
  const getStudentGeneralAverage = (studentId: string) => {
    let totalSum = 0;
    let totalCount = 0;
    const stGrade = students.find(s => s.id === studentId)?.grade || activeGrade;

    academicLevelSubjects.forEach(subj => {
      if (!isStudentEnrolledInSubject(subj, studentId, stGrade)) return;
      const { avgNumeric } = getSubjectCumulativeAverage(studentId, subj.name);
      if (avgNumeric !== null) {
        totalSum += avgNumeric;
        totalCount++;
      }
    });

    const generalAvgFormatted = formatAverage(totalSum, totalCount, gradingScale, roundAverages);
    const generalAvgNumeric = totalCount > 0 ? (totalSum / totalCount) : null;

    return { totalSum, totalCount, generalAvgFormatted, generalAvgNumeric };
  };

  // Group average for a subject in a specific period or cumulative
  const getGroupSubjectAverage = (subjectName: string, period?: number) => {
    let sum = 0;
    let count = 0;
    const targetSubj = academicLevelSubjects.find(s => s.name === subjectName);
    filteredStudents.forEach(st => {
      if (targetSubj && !isStudentEnrolledInSubject(targetSubj, st.id, st.grade)) return;
      if (period !== undefined) {
        const gradeDoc = period === selectedBimestre 
          ? (grades[st.id] || cycleGradesByStudentAndPeriod[st.id]?.[period])
          : cycleGradesByStudentAndPeriod[st.id]?.[period];
        const val = gradeToNumeric(gradeDoc?.subjects?.[subjectName], gradingScale);
        if (val !== null) {
          sum += val;
          count++;
        }
      } else {
        const { avgNumeric } = getSubjectCumulativeAverage(st.id, subjectName);
        if (avgNumeric !== null) {
          sum += avgNumeric;
          count++;
        }
      }
    });
    return formatAverage(sum, count, gradingScale, roundAverages);
  };

  // Group overall general average across all teacher subjects
  const getGroupOverallAverage = () => {
    let sum = 0;
    let count = 0;
    filteredStudents.forEach(st => {
      const { generalAvgNumeric } = getStudentGeneralAverage(st.id);
      if (generalAvgNumeric !== null) {
        sum += generalAvgNumeric;
        count++;
      }
    });
    return formatAverage(sum, count, gradingScale, roundAverages);
  };

  // Calculates grading completion percentage for a given period (excluding attendance / faltas)
  const getPeriodCompletionStats = useCallback((p: number) => {
    // Only gradeable subjects (strictly excluding attendance / faltas)
    const gradeableSubjects = activeLevelSubjects.filter(s => {
      if (s.isAttendanceCount) return false;
      if (isAttendanceTrackingSubject(s)) return false;
      const norm = (s.name || '').toLowerCase().trim();
      if (norm === 'faltas' || norm === 'falta' || norm === 'inasistencia' || norm === 'inasistencias' || norm === 'asistencia') {
        return false;
      }
      return true;
    });

    if (students.length === 0 || gradeableSubjects.length === 0) {
      return { percentage: 0, filledSlots: 0, totalExpectedSlots: 0 };
    }

    let totalExpectedSlots = 0;
    let filledSlots = 0;

    for (const student of students) {
      const gradeDoc = p === selectedBimestre
        ? (grades[student.id] || cycleGradesByStudentAndPeriod[student.id]?.[p])
        : cycleGradesByStudentAndPeriod[student.id]?.[p];

      for (const subj of gradeableSubjects) {
        if (!isStudentEnrolledInSubject(subj, student.id, student.grade)) {
          continue;
        }

        totalExpectedSlots++;

        const norm = (subj.name || '').toLowerCase().trim();
        const legacyField = (
          norm === 'conducta' ? 'conduct' :
          norm === 'uniforme' ? 'uniform' :
          norm === 'tareas' || norm === 'tareas no realizadas' ? 'tasksNotDone' :
          norm === 'retardo' || norm === 'retardos' ? 'tardies' :
          norm === 'aseo' ? 'cleanliness' : null
        ) as keyof StudentGrade | null;

        const isPersonalDev = subj.category === 'Aspectos Formativos' || subj.category === 'Desarrollo Personal';
        const val = gradeDoc?.subjects?.[subj.name] ??
          gradeDoc?.subjects?.[subj.id] ??
          (legacyField ? gradeDoc?.[legacyField] : undefined);

        if (val !== undefined && val !== null && String(val).trim() !== '' && String(val).trim() !== '-') {
          if (isPersonalDev) {
            if (gradingScale === 'letters') {
              filledSlots++;
            } else {
              const numVal = parseFloat(String(val));
              if (!isNaN(numVal) && numVal >= 1) {
                filledSlots++;
              }
            }
          } else {
            filledSlots++;
          }
        }
      }
    }

    const percentage = totalExpectedSlots > 0 ? Math.round((filledSlots / totalExpectedSlots) * 100) : 0;
    return { percentage, filledSlots, totalExpectedSlots };
  }, [students, activeLevelSubjects, grades, cycleGradesByStudentAndPeriod, selectedBimestre]);

  const periodStatsMap = useMemo(() => {
    const map: Record<number, { percentage: number; filledSlots: number; totalExpectedSlots: number }> = {};
    for (let b = 1; b <= evalConfig.periodCount; b++) {
      map[b] = getPeriodCompletionStats(b);
    }
    return map;
  }, [evalConfig.periodCount, getPeriodCompletionStats]);

  const saveSingleGrade = async (studentId: string, field: string, value: any, isSubject: boolean = false) => {
    if (!currentCycleId || !selectedBimestre) return;
    const isThisLocked = isSubject
      ? isSubjectLockedInPeriod(selectedBimestre, undefined, field)
      : isBimestreLocked;
    if (isThisLocked && !canBypassLock) return;

    const gradeId = `${studentId}_B${selectedBimestre}_${currentCycleId}`;
    const dirtyKey = isSubject ? `subj::${studentId}::${field}` : `field::${studentId}::${field}`;

    try {
      setIsAutoSaving(true);
      const updateData: Record<string, any> = {
        studentId,
        cycleId: currentCycleId,
        bimestre: selectedBimestre,
        updatedAt: serverTimestamp(),
        createdBy: userProfile?.id || 'system'
      };

      const isPersonalDev = isPersonalDevSubjectOrField(field, isSubject);

      if (isSubject) {
        let valToSave: any;
        if (value === '' || value === null || value === undefined) {
          valToSave = deleteField();
        } else if (isPersonalDev && (value === 0 || value === '0' || (!isNaN(parseFloat(String(value))) && parseFloat(String(value)) < 1))) {
          valToSave = deleteField();
        } else if (gradingScale === 'letters') {
          valToSave = String(value).toUpperCase().trim();
        } else {
          const num = parseFloat(String(value));
          valToSave = isNaN(num) ? deleteField() : num;
        }

        updateData.subjects = {
          [field]: valToSave
        };

        // Also synchronize legacy root fields if this subject is a formativo/desarrollo personal aspect
        const norm = (field || '').toLowerCase().trim();
        if (norm === 'conducta') updateData.conduct = valToSave;
        else if (norm === 'uniforme') updateData.uniform = valToSave;
        else if (norm === 'tareas' || norm === 'tareas no realizadas') updateData.tasksNotDone = valToSave;
        else if (norm === 'retardo' || norm === 'retardos') updateData.tardies = valToSave;
        else if (norm === 'aseo' || norm === 'limpieza') updateData.cleanliness = valToSave;
      } else {
        if (value === '' || value === null || value === undefined) {
          updateData[field] = deleteField();
        } else if (isPersonalDev && (value === 0 || value === '0' || (!isNaN(parseFloat(String(value))) && parseFloat(String(value)) < 1))) {
          updateData[field] = deleteField();
        } else if (gradingScale === 'letters') {
          updateData[field] = String(value).toUpperCase().trim();
        } else {
          const num = parseFloat(String(value));
          updateData[field] = isNaN(num) ? deleteField() : num;
        }

        // Also synchronize subjects map if this legacy field matches an active subject
        const legacyToSubjNames: Record<string, string[]> = {
          conduct: ['conducta'],
          uniform: ['uniforme'],
          tasksNotDone: ['tareas', 'tareas no realizadas'],
          tardies: ['retardo', 'retardos'],
          cleanliness: ['aseo', 'limpieza']
        };
        const aliases = legacyToSubjNames[field];
        if (aliases) {
          activeLevelSubjects.forEach(s => {
            if (aliases.includes((s.name || '').toLowerCase().trim())) {
              if (!updateData.subjects) updateData.subjects = {};
              updateData.subjects[s.name] = updateData[field];
            }
          });
        }
      }

      await setDoc(doc(db, 'grades', gradeId), updateData, { merge: true });
      // Keep dirty key in dirtyFieldsRef briefly so incoming snapshots don't cause flicker before confirmed
      setTimeout(() => {
        if (activeInputKeyRef.current !== dirtyKey) {
          dirtyFieldsRef.current.delete(dirtyKey);
        }
      }, 1500);
      setLastSavedTime(new Date());
    } catch (err) {
      console.error("Error auto-saving grade:", err);
      // Auto-release dirty key after 3s on error to prevent permanently freezing state
      setTimeout(() => {
        dirtyFieldsRef.current.delete(dirtyKey);
      }, 3000);
    } finally {
      setIsAutoSaving(false);
    }
  };

  const handleGradeBlur = (studentId: string, field: string, isSubject: boolean = false) => {
    const dirtyKey = isSubject ? `subj::${studentId}::${field}` : `field::${studentId}::${field}`;
    const hadPendingTimeout = Boolean(saveTimeoutRef.current[dirtyKey]);
    const isDirty = dirtyFieldsRef.current.has(dirtyKey);

    activeInputKeyRef.current = null;
    if (saveTimeoutRef.current[dirtyKey]) {
      clearTimeout(saveTimeoutRef.current[dirtyKey]);
      delete saveTimeoutRef.current[dirtyKey];
    }

    // Skip redundant network writes if the user merely tabbed through without modifying
    if (!hadPendingTimeout && !isDirty) {
      return;
    }

    const currentGrade = grades[studentId];
    let rawVal = isSubject ? (currentGrade?.subjects?.[field] ?? '') : (currentGrade?.[field as keyof StudentGrade] ?? '');

    const isPersonalDev = isPersonalDevSubjectOrField(field, isSubject);

    if (isPersonalDev && (rawVal === 0 || rawVal === '0' || (!isNaN(parseFloat(String(rawVal))) && parseFloat(String(rawVal)) < 1))) {
      rawVal = '';
      dirtyFieldsRef.current.set(dirtyKey, { value: '', timestamp: Date.now() });
    } else if (typeof rawVal === 'string' && rawVal.endsWith('.')) {
      rawVal = rawVal.slice(0, -1);
      dirtyFieldsRef.current.set(dirtyKey, { value: rawVal, timestamp: Date.now() });
    }

    saveSingleGrade(studentId, field, rawVal, isSubject);
  };

  const handleGradeChange = (studentId: string, field: string, value: any, isSubject: boolean = false) => {
    const isThisLocked = isSubject
      ? isSubjectLockedInPeriod(selectedBimestre, undefined, field)
      : isBimestreLocked;
    if (isThisLocked && !canBypassLock) return;

    const isPersonalDev = isPersonalDevSubjectOrField(field, isSubject);

    let parsedVal: any = value;
    if (isSubject) {
      if (gradingScale === 'letters') {
        parsedVal = value ? String(value).toUpperCase().trim() : '';
      } else {
        const strVal = String(value ?? '').trim();
        if (strVal === '' || (isPersonalDev && (strVal === '0' || parseFloat(strVal) === 0))) {
          parsedVal = '';
        } else {
          // Allow only valid decimal numbers (digits and at most one decimal point)
          if (!/^[0-9]*\.?[0-9]*$/.test(strVal)) return;
          const maxAllowed = gradingScale === 'numeric_100' ? 100 : 10;
          const numVal = parseFloat(strVal);
          if (!isNaN(numVal) && numVal > maxAllowed) return;
          parsedVal = strVal;
        }
      }
    } else {
      if (gradingScale === 'letters') {
        parsedVal = value ? String(value).toUpperCase().trim() : '';
      } else {
        const strVal = String(value ?? '').trim();
        if (strVal === '' || (isPersonalDev && (strVal === '0' || parseFloat(strVal) === 0))) {
          parsedVal = '';
        } else {
          if (!/^[0-9]*\.?[0-9]*$/.test(strVal)) return;
          const numVal = parseFloat(strVal);
          if (!isNaN(numVal) && numVal > 100) return;
          parsedVal = strVal;
        }
      }
    }

    const dirtyKey = isSubject ? `subj::${studentId}::${field}` : `field::${studentId}::${field}`;
    dirtyFieldsRef.current.set(dirtyKey, { value: parsedVal, timestamp: Date.now() });

    setGrades(prev => {
      const current = prev[studentId] || {
        studentId,
        bimestre: selectedBimestre,
        cycleId: currentCycleId,
        subjects: {},
        conduct: '',
        uniform: '',
        attendance: '',
        tasksNotDone: '',
        tardies: '',
        cleanliness: '',
        updatedAt: serverTimestamp() as any,
        createdBy: userProfile?.id || ''
      };

      if (isSubject) {
        const nextSubjects = { ...current.subjects };
        // Keep string/number value even if empty '' so rawVal evaluates to '' and input stays blank
        nextSubjects[field] = parsedVal;

        return {
          ...prev,
          [studentId]: {
            ...current,
            subjects: nextSubjects
          }
        };
      }

      return {
        ...prev,
        [studentId]: {
          ...current,
          [field]: parsedVal
        }
      };
    });

    // Debounced autosave
    if (saveTimeoutRef.current[dirtyKey]) {
      clearTimeout(saveTimeoutRef.current[dirtyKey]);
    }
    const isTrailingDot = typeof parsedVal === 'string' && parsedVal.endsWith('.');
    if (!isTrailingDot) {
      const delay = parsedVal === '' ? 400 : 1200;
      saveTimeoutRef.current[dirtyKey] = setTimeout(() => {
        saveSingleGrade(studentId, field, parsedVal, isSubject);
        delete saveTimeoutRef.current[dirtyKey];
      }, delay);
    }
  };

  const handleSaveActivity = async () => {
    if (!activityFormName.trim()) {
      alert("Por favor ingresa el nombre de la actividad");
      return;
    }
    if (!activityFormDate) {
      alert("Por favor selecciona la fecha de la actividad");
      return;
    }

    const targetSubjId = activityFormSubjectId || selectedSubjectId;
    const targetSubj = activeLevelSubjects.find(s => s.id === targetSubjId) || selectedSubject;

    setIsSavingActivity(true);
    try {
      if (editingActivity) {
        await updateDoc(doc(db, 'teacherActivities', editingActivity.id), {
          name: activityFormName.trim(),
          date: activityFormDate,
          subjectId: targetSubjId,
          subjectName: targetSubj?.name || '',
          updatedAt: serverTimestamp()
        });
        toast.success("Actividad actualizada correctamente");
      } else {
        await addDoc(collection(db, 'teacherActivities'), {
          name: activityFormName.trim(),
          date: activityFormDate,
          level: activeLevel,
          grade: activeGrade,
          group: activeGroup,
          period: selectedBimestre,
          cycleId: currentCycleId,
          subjectId: targetSubjId,
          subjectName: targetSubj?.name || '',
          teacherId: userProfile?.id || '',
          teacherName: userProfile?.name || '',
          scores: {},
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
        toast.success(`Actividad agregada a ${targetSubj?.name || 'la materia'}`);
      }
      if (targetSubjId) {
        setUnsyncedSubjects(prev => ({ ...prev, [targetSubjId]: true }));
      }
      setIsActivityModalOpen(false);
      setEditingActivity(null);
      setActivityFormName('');
      setActivityFormDate(new Date().toISOString().split('T')[0]);
    } catch (err) {
      console.error("Error saving activity:", err);
      alert("Error al guardar la actividad");
    } finally {
      setIsSavingActivity(false);
    }
  };

  const handleDeleteActivity = async (activityId: string, activityName: string) => {
    if (!window.confirm(`¿Estás seguro de eliminar la actividad "${activityName}" y sus calificaciones registradas?`)) {
      return;
    }
    try {
      await deleteDoc(doc(db, 'teacherActivities', activityId));
      if (selectedSubjectId) {
        setUnsyncedSubjects(prev => ({ ...prev, [selectedSubjectId]: true }));
      }
      toast.info("Actividad eliminada");
    } catch (err) {
      console.error("Error deleting activity:", err);
      alert("Error al eliminar la actividad");
    }
  };

  const handleActivityScoreChange = (activityId: string, studentId: string, value: string) => {
    if (isCurrentActivitySubjectLocked && !canBypassLock) return;

    let parsedVal: number | string = value;
    if (gradingScale === 'letters') {
      parsedVal = value ? String(value).toUpperCase().trim() : '';
    } else if (value === '' || value === null || value === undefined) {
      parsedVal = '';
    } else {
      const num = parseFloat(value);
      parsedVal = isNaN(num) ? '' : num;
    }

    if (selectedSubjectId) {
      setUnsyncedSubjects(prev => ({ ...prev, [selectedSubjectId]: true }));
    }

    setActivities(prev => prev.map(act => {
      if (act.id !== activityId) return act;
      const nextScores = { ...(act.scores || {}) };
      if (parsedVal === '') {
        delete nextScores[studentId];
      } else {
        nextScores[studentId] = parsedVal;
      }
      return {
        ...act,
        scores: nextScores
      };
    }));
  };

  const handleActivityScoreBlur = async (activityId: string) => {
    const act = activities.find(a => a.id === activityId);
    if (!act) return;
    try {
      await setDoc(doc(db, 'teacherActivities', act.id), {
        scores: act.scores || {},
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (err) {
      console.error("Error autosaving activity score:", err);
    }
  };

  const promptSyncActivitiesModal = (targetSubjId?: string) => {
    setSyncTargetSubjectId(targetSubjId);
    setIsSyncConfirmModalOpen(true);
  };

  const handleCancelSyncModal = () => {
    setIsSyncConfirmModalOpen(false);
    setSyncTargetSubjectId(undefined);
  };

  const handleConfirmSync = async () => {
    const targetId = syncTargetSubjectId;
    setIsSyncConfirmModalOpen(false);
    setSyncTargetSubjectId(undefined);
    await handleSyncActivitiesToGrades(targetId);
  };

  const handleSyncActivitiesToGrades = async (targetSubjId?: string) => {
    const subjIdToSync = targetSubjId || selectedSubjectId;
    if (!subjIdToSync || !currentCycleId) return;

    const subjObj = activeLevelSubjects.find(s => s.id === subjIdToSync) || selectedSubject;
    const isTargetLocked = isSubjectLockedInPeriod(selectedBimestre, subjIdToSync, subjObj?.name);
    if (isTargetLocked && !canBypassLock) {
      toast.error(`La materia "${subjObj?.name || 'seleccionada'}" está finalizada y bloqueada.`);
      return;
    }
    setIsSyncingActivities(true);
    try {
      const updatedGradesMap = { ...grades };
      const batch = writeBatch(db);
      let opCount = 0;
      const batches = [batch];

      students.forEach(student => {
        if (subjObj && !isStudentEnrolledInSubject(subjObj, student.id, student.grade)) return;
        const { raw, num } = getStudentActivityAverage(student.id, subjIdToSync);
        if (raw !== '-') {
          const valToSet = gradingScale === 'letters' ? raw : (num ?? (parseFloat(raw) || 0));
          const currentGrade = updatedGradesMap[student.id] || {
            studentId: student.id,
            bimestre: selectedBimestre,
            cycleId: currentCycleId,
            subjects: {},
            conduct: '',
            uniform: '',
            attendance: '',
            tasksNotDone: '',
            tardies: '',
            cleanliness: '',
            updatedAt: serverTimestamp() as any,
            createdBy: userProfile?.id || 'system'
          };

          const nextSubjects = {
            ...(currentGrade.subjects || {}),
            ...(subjObj ? { [subjObj.name]: valToSet, [subjObj.id]: valToSet } : { [subjIdToSync]: valToSet })
          };

          updatedGradesMap[student.id] = {
            ...currentGrade,
            subjects: nextSubjects
          };

          const id = `${student.id}_B${selectedBimestre}_${currentCycleId}`;
          const curBatch = batches[batches.length - 1];
          curBatch.set(doc(db, 'grades', id), {
            studentId: student.id,
            bimestre: selectedBimestre,
            cycleId: currentCycleId,
            updatedAt: serverTimestamp(),
            createdBy: userProfile?.id || 'system',
            subjects: {
              [subjObj ? subjObj.name : subjIdToSync]: valToSet
            }
          }, { merge: true });

          opCount++;
          if (opCount % 400 === 0) {
            batches.push(writeBatch(db));
          }
        }
      });

      setGrades(updatedGradesMap);
      if (opCount > 0) {
        for (const b of batches) {
          await b.commit();
        }
      }
      setUnsyncedSubjects(prev => ({ ...prev, [subjIdToSync]: false }));
      toast.success(`Promedios sincronizados con Calificaciones (${subjObj?.name || 'Materia'})`);
    } catch (err) {
      console.error("Error syncing activities to grades:", err);
      toast.error("Error al sincronizar con Calificaciones");
    } finally {
      setIsSyncingActivities(false);
    }
  };

  const saveSingleObservation = async (studentId: string, subjectName: string, text: string) => {
    if (!currentCycleId || !selectedBimestre) return;
    const isThisLocked = isSubjectLockedInPeriod(selectedBimestre, undefined, subjectName);
    if (isThisLocked && !canBypassLock) return;

    const gradeId = `${studentId}_B${selectedBimestre}_${currentCycleId}`;
    const dirtyKey = `obs::${studentId}::${subjectName}`;

    try {
      setIsAutoSaving(true);
      const trimmed = text.trim();
      const updateData: Record<string, any> = {
        studentId,
        cycleId: currentCycleId,
        bimestre: selectedBimestre,
        updatedAt: serverTimestamp(),
        createdBy: userProfile?.id || 'system'
      };

      const valToSave = trimmed ? trimmed : deleteField();
      updateData.subjectObservations = { [subjectName]: valToSave };
      updateData.observations = { [subjectName]: valToSave };

      await setDoc(doc(db, 'grades', gradeId), updateData, { merge: true });
      setTimeout(() => {
        if (activeInputKeyRef.current !== dirtyKey) {
          dirtyFieldsRef.current.delete(dirtyKey);
        }
      }, 1500);
      setLastSavedTime(new Date());
    } catch (err) {
      console.error("Error auto-saving observation:", err);
      // Auto-release dirty key after 3s on error to prevent permanently freezing state
      setTimeout(() => {
        dirtyFieldsRef.current.delete(dirtyKey);
      }, 3000);
    } finally {
      setIsAutoSaving(false);
    }
  };

  const handleObservationChange = (studentId: string, subjectName: string, text: string) => {
    const isThisLocked = isSubjectLockedInPeriod(selectedBimestre, undefined, subjectName);
    if (isThisLocked && !canBypassLock) return;
    const dirtyKey = `obs::${studentId}::${subjectName}`;
    dirtyFieldsRef.current.set(dirtyKey, { value: text, timestamp: Date.now() });

    setGrades(prev => {
      const studentGrade: StudentGrade = prev[studentId] || {
        studentId,
        bimestre: selectedBimestre,
        cycleId: currentCycleId,
        subjects: {},
        subjectObservations: {},
        observations: {},
        conduct: '',
        uniform: '',
        attendance: '',
        tasksNotDone: '',
        tardies: '',
        cleanliness: '',
        updatedAt: serverTimestamp() as any,
        createdBy: userProfile?.id || 'system'
      };

      const updatedObs = { ...(studentGrade.subjectObservations || studentGrade.observations || {}) };
      updatedObs[subjectName] = text;

      return {
        ...prev,
        [studentId]: {
          ...studentGrade,
          subjectObservations: updatedObs,
          observations: updatedObs
        }
      };
    });

    if (saveTimeoutRef.current[dirtyKey]) {
      clearTimeout(saveTimeoutRef.current[dirtyKey]);
    }
    saveTimeoutRef.current[dirtyKey] = setTimeout(() => {
      saveSingleObservation(studentId, subjectName, text);
      delete saveTimeoutRef.current[dirtyKey];
    }, 1000);
  };

  const handleObservationBlur = (studentId: string, subjectName: string) => {
    const dirtyKey = `obs::${studentId}::${subjectName}`;
    activeInputKeyRef.current = null;
    if (saveTimeoutRef.current[dirtyKey]) {
      clearTimeout(saveTimeoutRef.current[dirtyKey]);
      delete saveTimeoutRef.current[dirtyKey];
    }
    const currentGrade = grades[studentId];
    const obsText = (currentGrade?.subjectObservations?.[subjectName] ?? currentGrade?.observations?.[subjectName] ?? '');
    saveSingleObservation(studentId, subjectName, obsText);
  };

  const handleSaveObservations = async () => {
    if (!hasPermission('grading', 'manage')) return;
    setIsSaving(true);
    try {
      Object.keys(saveTimeoutRef.current).forEach(k => {
        if (k.startsWith('obs::')) {
          clearTimeout(saveTimeoutRef.current[k]);
          delete saveTimeoutRef.current[k];
        }
      });

      const batch = writeBatch(db);
      let opCount = 0;
      const batches = [batch];

      students.forEach(student => {
        const grade = grades[student.id];
        const id = `${student.id}_B${selectedBimestre}_${currentCycleId}`;
        const curBatch = batches[batches.length - 1];

        const updateData: Record<string, any> = {
          studentId: student.id,
          bimestre: selectedBimestre,
          cycleId: currentCycleId,
          updatedAt: serverTimestamp(),
          createdBy: grade?.createdBy || userProfile?.id || 'system'
        };

        // Granular update with nested maps so other subjects' observations are not overwritten
        const subjObsToUpdate: Record<string, any> = {};
        const obsToUpdate: Record<string, any> = {};
        pureAcademicSubjects.forEach(s => {
          if (!isStudentEnrolledInSubject(s, student.id, student.grade)) return;
          if (isSubjectLockedInPeriod(selectedBimestre, s.id, s.name) && !canBypassLock) {
            return;
          }
          const dirtyKey = `obs::${student.id}::${s.name}`;
          const isDirty = dirtyFieldsRef.current.has(dirtyKey);

          // In departmental levels (Secundaria & Prepa), only update modified observations to prevent overwriting peers
          if (isSecundariaOrPrepa && !isDirty) {
            return;
          }

          const obsText = (grade?.subjectObservations?.[s.name] ?? grade?.observations?.[s.name] ?? '').trim();

          if (obsText) {
            subjObsToUpdate[s.name] = obsText;
            obsToUpdate[s.name] = obsText;
          } else if (isDirty) {
            // ONLY delete if explicitly cleared by teacher in this session
            subjObsToUpdate[s.name] = deleteField();
            obsToUpdate[s.name] = deleteField();
          }
        });

        if (Object.keys(subjObsToUpdate).length > 0) {
          updateData.subjectObservations = subjObsToUpdate;
          updateData.observations = obsToUpdate;
        }

        curBatch.set(doc(db, 'grades', id), updateData, { merge: true });

        opCount++;
        if (opCount % 400 === 0) batches.push(writeBatch(db));
      });

      for (const b of batches) {
        await b.commit();
      }

      for (const key of Array.from(dirtyFieldsRef.current.keys())) {
        if (key.startsWith('obs::')) dirtyFieldsRef.current.delete(key);
      }
      setLastSavedTime(new Date());

      const periodLabel = evalConfig.periodNames?.[selectedBimestre - 1] || `${evalConfig.periodType.charAt(0)}${selectedBimestre}`;
      setSavedStatus(`Observaciones de ${periodLabel} guardadas`);
      toast.success(`Observaciones del ${periodLabel} guardadas exitosamente`);
      setTimeout(() => setSavedStatus(null), 3000);
    } catch (error) {
      console.error("Error saving observations:", error);
      toast.error("Error al guardar observaciones");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAll = async () => {
    if (activeTab === 'observations') {
      return handleSaveObservations();
    }
    if (!hasPermission('grading', 'manage')) return;
    setIsSaving(true);
    try {
      Object.keys(saveTimeoutRef.current).forEach(k => {
        clearTimeout(saveTimeoutRef.current[k]);
        delete saveTimeoutRef.current[k];
      });

      const trackerSubj = activeLevelSubjects.find(isAttendanceTrackingSubject);
      const batch = writeBatch(db);
      let opCount = 0;
      const batches = [batch];

      students.forEach(student => {
        const grade = grades[student.id] || {
          studentId: student.id,
          bimestre: selectedBimestre,
          cycleId: currentCycleId,
          subjects: {},
          conduct: '',
          uniform: '',
          attendance: '',
          tasksNotDone: '',
          tardies: '',
          cleanliness: '',
          updatedAt: serverTimestamp() as any,
          createdBy: userProfile?.id || 'system'
        };

        const autoFaltas = trackerSubj ? getStudentAbsenceCount(student.id, selectedBimestre) : null;
        const isAttendanceDirty = dirtyFieldsRef.current.has(`field::${student.id}::attendance`);

        const id = `${student.id}_B${selectedBimestre}_${currentCycleId}`;
        const curBatch = batches[batches.length - 1];

        // Granular update using nested maps so other teachers' subjects are preserved
        const updateData: Record<string, any> = {
          studentId: student.id,
          bimestre: selectedBimestre,
          cycleId: currentCycleId,
          updatedAt: serverTimestamp(),
          createdBy: grade.createdBy || userProfile?.id || 'system'
        };

        if (autoFaltas !== null) {
          updateData.attendance = autoFaltas;
        } else if (grade.attendance !== '' && grade.attendance !== undefined) {
          updateData.attendance = grade.attendance;
        } else if (isAttendanceDirty) {
          updateData.attendance = deleteField();
        }

        // Clean up legacy formativos fields only if valid or explicitly dirty
        const legacyAspectMap: Record<string, string[]> = {
          conduct: ['conducta'],
          uniform: ['uniforme'],
          tasksNotDone: ['tareas', 'tareas no realizadas'],
          tardies: ['retardo', 'retardos'],
          cleanliness: ['aseo', 'limpieza']
        };

        ['conduct', 'uniform', 'tasksNotDone', 'tardies', 'cleanliness'].forEach(f => {
          let v = (grade as any)[f];
          if (v === '' || v === undefined || v === null) {
            const aliases = legacyAspectMap[f] || [];
            for (const [k, subjV] of Object.entries(grade.subjects || {})) {
              if (aliases.includes(k.toLowerCase().trim()) && subjV !== '' && subjV !== undefined && subjV !== null) {
                v = subjV;
                break;
              }
            }
          }

          const isAspectDirty = dirtyFieldsRef.current.has(`field::${student.id}::${f}`);
          const isValid = v !== '' && v !== undefined && v !== null && v !== 0 && v !== '0' && (!isNaN(parseFloat(String(v))) && parseFloat(String(v)) >= 1 || gradingScale === 'letters');

          if (isValid) {
            updateData[f] = gradingScale === 'letters' ? String(v).toUpperCase().trim() : (parseFloat(String(v)) || v);
          } else if (isAspectDirty) {
            updateData[f] = deleteField();
          }
        });

        const subjectsToUpdate: Record<string, any> = {};
        activeLevelSubjects.forEach(s => {
          if (!isStudentEnrolledInSubject(s, student.id, student.grade)) return;
          if (isSubjectLockedInPeriod(selectedBimestre, s.id, s.name) && !canBypassLock) {
            return;
          }
          const dirtyKey = `subj::${student.id}::${s.name}`;
          const isDirty = dirtyFieldsRef.current.has(dirtyKey);

          // In departmental levels (Secundaria & Prepa), NEVER rewrite other teachers' unedited subjects
          // to prevent concurrent teachers from overwriting each other with stale memory data!
          if (isSecundariaOrPrepa && !isDirty) {
            return;
          }

          const isDev = s.category === 'Aspectos Formativos' || s.category === 'Desarrollo Personal';
          const val = grade.subjects?.[s.name];

          if (val !== undefined && val !== null && val !== '') {
            if (isDev && (val === 0 || val === '0' || (!isNaN(parseFloat(String(val))) && parseFloat(String(val)) < 1))) {
              if (isDirty) subjectsToUpdate[s.name] = deleteField();
            } else if (gradingScale === 'letters') {
              subjectsToUpdate[s.name] = String(val).toUpperCase().trim();
            } else {
              const num = parseFloat(String(val));
              subjectsToUpdate[s.name] = isNaN(num) ? val : num;
            }
          } else if (isDirty) {
            // ONLY delete if this field was explicitly cleared by the teacher in this session!
            subjectsToUpdate[s.name] = deleteField();
          }
        });

        if (Object.keys(subjectsToUpdate).length > 0) {
          updateData.subjects = subjectsToUpdate;
        }

        curBatch.set(doc(db, 'grades', id), updateData, { merge: true });

        opCount++;
        if (opCount % 400 === 0) batches.push(writeBatch(db));
      });

      activities.forEach(act => {
        const curBatch = batches[batches.length - 1];
        curBatch.set(doc(db, 'teacherActivities', act.id), {
          scores: act.scores || {},
          updatedAt: serverTimestamp()
        }, { merge: true });

        opCount++;
        if (opCount % 400 === 0) batches.push(writeBatch(db));
      });

      if (opCount > 0) {
        for (const b of batches) {
          await b.commit();
        }
      }
      dirtyFieldsRef.current.clear();
      setLastSavedTime(new Date());
      setSavedStatus('¡Calificaciones guardadas!');
      toast.success('¡Calificaciones guardadas exitosamente!');
      setTimeout(() => setSavedStatus(null), 3000);
    } catch (error) {
      console.error("Error saving grades:", error);
      alert("Error al guardar calificaciones");
    } finally {
      setIsSaving(false);
    }
  };

  const handleFinalize = async (subjectParam?: Subject | 'ALL') => {
    if (!userProfile || !currentCycleId) return;
    const periodLabel = evalConfig.periodNames?.[selectedBimestre - 1] || `Periodo ${selectedBimestre}`;

    let targetSubj: Subject | null = null;
    let lockAll = false;

    if (isSecundariaOrPrepa) {
      if (subjectParam === 'ALL') {
        if (!isSpecificTeacher) {
          toast.warning("Para finalizar periodos, debes seleccionar cada materia individualmente.");
          return;
        }
        lockAll = true;
      } else if (subjectParam) {
        targetSubj = subjectParam;
      } else if (activeTab === 'activities' && selectedSubject) {
        targetSubj = selectedSubject;
      } else if (activeLevelSubjects.length === 1) {
        targetSubj = activeLevelSubjects[0];
      } else {
        setIsFinalizeModalOpen(true);
        return;
      }
    }

    const unlockedSubjsForConfirm = isSecundariaOrPrepa && lockAll
      ? activeLevelSubjects.filter(s => !isSubjectLockedInPeriod(selectedBimestre, s.id, s.name))
      : [];

    const confirmMsg = targetSubj
      ? `¿Estás seguro de finalizar las calificaciones de la materia "${targetSubj.name}" para ${periodLabel}? Una vez finalizada, no podrás editarla a menos que un administrador te habilite.`
      : lockAll
        ? `¿Estás seguro de finalizar tus ${unlockedSubjsForConfirm.length} materias (${unlockedSubjsForConfirm.map(s => s.name).join(', ')}) para ${periodLabel}? Una vez finalizadas, no podrás editarlas a menos que un administrador te habilite.`
        : `¿Estás seguro de finalizar las calificaciones de ${periodLabel}? Una vez finalizado, no podrás editarlas a menos que un administrador te habilite.`;

    if (!window.confirm(confirmMsg)) return;

    setIsLocking(true);
    try {
      // First save everything
      await handleSaveAll();

      const targetLevel = activeLevel;
      const targetGrade = activeGrade;
      const targetGroup = activeGroup;

      if (isSecundariaOrPrepa && targetSubj) {
        const lockId = `${selectedBimestre}_${targetLevel}_${targetGrade}_${targetGroup || ''}_${currentCycleId}_${targetSubj.id}`;
        await setDoc(doc(db, 'bimestreLocks', lockId), {
          id: lockId,
          bimestre: selectedBimestre,
          level: targetLevel,
          grade: targetGrade,
          group: targetGroup || '',
          cycleId: currentCycleId,
          subjectId: targetSubj.id,
          subjectName: targetSubj.name,
          locked: true,
          lockedAt: serverTimestamp(),
          lockedBy: userProfile.id
        });

        toast.success(`¡Materia "${targetSubj.name}" finalizada para ${periodLabel}!`);
        setSavedStatus(`¡Materia "${targetSubj.name}" finalizada para ${periodLabel}!`);

        // Check if all teacher's subjects are now locked
        const remainingUnlocked = activeLevelSubjects.filter(s => 
          s.id !== targetSubj.id && !isSubjectLockedInPeriod(selectedBimestre, s.id, s.name)
        );

        if (remainingUnlocked.length === 0) {
          hasManuallySelectedPeriodRef.current = false;
          if (selectedBimestre < evalConfig.periodCount) {
            const nextB = (selectedBimestre + 1) as Bimestre;
            setSelectedBimestre(nextB);
            setSavedStatus(`¡Todas tus materias finalizadas para ${periodLabel}! Se avanzó automáticamente al periodo ${evalConfig.periodType.charAt(0)}${nextB}.`);
          }
        }
      } else if (isSecundariaOrPrepa && lockAll) {
        const unlockedSubjs = activeLevelSubjects.filter(s => !isSubjectLockedInPeriod(selectedBimestre, s.id, s.name));
        for (const s of unlockedSubjs) {
          const lockId = `${selectedBimestre}_${targetLevel}_${targetGrade}_${targetGroup || ''}_${currentCycleId}_${s.id}`;
          await setDoc(doc(db, 'bimestreLocks', lockId), {
            id: lockId,
            bimestre: selectedBimestre,
            level: targetLevel,
            grade: targetGrade,
            group: targetGroup || '',
            cycleId: currentCycleId,
            subjectId: s.id,
            subjectName: s.name,
            locked: true,
            lockedAt: serverTimestamp(),
            lockedBy: userProfile.id
          });
        }
        toast.success(`¡Tus materias han sido finalizadas para ${periodLabel}!`);
        hasManuallySelectedPeriodRef.current = false;
        if (selectedBimestre < evalConfig.periodCount) {
          const nextB = (selectedBimestre + 1) as Bimestre;
          setSelectedBimestre(nextB);
          setSavedStatus(`¡Tus materias han sido finalizadas para ${periodLabel}! Se avanzó al periodo ${evalConfig.periodType.charAt(0)}${nextB}.`);
        }
      } else if (isSecundariaOrPrepa) {
        // In Secundaria and Preparatoria, NEVER create a global lock without subjectId
        toast.warning("Debes seleccionar una materia específica para finalizar.");
        setIsFinalizeModalOpen(true);
        return;
      } else {
        // ONLY for Preescolar and Primaria (global lock for the group)
        const lockId = `${selectedBimestre}_${targetLevel}_${targetGrade}_${targetGroup || ''}_${currentCycleId}`;
        await setDoc(doc(db, 'bimestreLocks', lockId), {
          id: lockId,
          bimestre: selectedBimestre,
          level: targetLevel,
          grade: targetGrade,
          group: targetGroup || '',
          cycleId: currentCycleId,
          locked: true,
          lockedAt: serverTimestamp(),
          lockedBy: userProfile.id
        });

        hasManuallySelectedPeriodRef.current = false;
        if (selectedBimestre < evalConfig.periodCount) {
          const nextB = (selectedBimestre + 1) as Bimestre;
          setSelectedBimestre(nextB);
          setSavedStatus(`¡${periodLabel} finalizado! Se avanzó automáticamente al periodo ${evalConfig.periodType.charAt(0)}${nextB}.`);
        } else {
          setSavedStatus(`¡${periodLabel} finalizado y bloqueado! Se han completado todos los periodos.`);
        }
      }

      setIsFinalizeModalOpen(false);
    } catch (error) {
      console.error("Error locking bimestre:", error);
      alert("Error al finalizar el periodo");
    } finally {
      setIsLocking(false);
    }
  };

  const handleAttendanceToggle = async (studentId: string, newStatus: AttendanceStatus, justification?: string) => {
    if (!userProfile || !currentCycleId) return;

    const useSubject = isSubjectAttendanceEnabledForCurrentLevel && Boolean(attendanceSubjectId);
    const attId = useSubject
      ? `${studentId}_${selectedDate}_${attendanceSubjectId}`
      : `${studentId}_${selectedDate}`;
    const targetPeriod = getPeriodForDate(selectedDate, evalConfig.periodCount);
    const curSubj = useSubject ? (activeLevelSubjects.find(s => s.id === attendanceSubjectId) || selectedAttendanceSubject) : null;

    try {
      const attendanceDoc: Record<string, any> = {
        studentId,
        cycleId: currentCycleId,
        date: selectedDate,
        status: newStatus,
        justificationReason: newStatus === 'Justificado' ? (justification || 'Justificado con autorización') : null,
        period: targetPeriod,
        updatedAt: serverTimestamp(),
        createdBy: userProfile.id
      };

      if (useSubject && attendanceSubjectId) {
        attendanceDoc.subjectId = attendanceSubjectId;
        if (curSubj?.name) {
          attendanceDoc.subjectName = curSubj.name;
        }
      }

      await setDoc(doc(db, 'attendance', attId), attendanceDoc);

      // Recalculate absence count for targetPeriod and sync with grades
      const otherAbsences = cycleAbsences.filter(a => {
        if (a.id === attId) return false;
        if (a.studentId === studentId && a.date === selectedDate) {
          if (useSubject) {
            return a.subjectId !== attendanceSubjectId;
          } else {
            return Boolean(a.subjectId);
          }
        }
        return true;
      });

      const newAbsenceCount = otherAbsences.filter(a => {
        if (a.studentId !== studentId) return false;
        const p = a.period || getPeriodForDate(a.date, evalConfig.periodCount);
        return p === targetPeriod;
      }).length + (newStatus === 'Falta' ? 1 : 0);

      const trackerSubj = activeLevelSubjects.find(isAttendanceTrackingSubject);
      const gradeId = `${studentId}_B${targetPeriod}_${currentCycleId}`;
      const updateData: Record<string, any> = {
        studentId,
        cycleId: currentCycleId,
        bimestre: targetPeriod,
        attendance: newAbsenceCount,
        updatedAt: serverTimestamp(),
        createdBy: userProfile.id
      };
      if (trackerSubj) {
        updateData.subjects = { [trackerSubj.name]: newAbsenceCount };
      }
      await setDoc(doc(db, 'grades', gradeId), updateData, { merge: true });

      // Update local grades state if targetPeriod is currently viewed
      if (selectedBimestre === targetPeriod) {
        setGrades(prev => {
          const cur = prev[studentId] || {
            studentId,
            bimestre: targetPeriod,
            cycleId: currentCycleId,
            subjects: {},
            conduct: '',
            uniform: '',
            attendance: '',
            tasksNotDone: '',
            tardies: '',
            cleanliness: '',
            updatedAt: serverTimestamp() as any,
            createdBy: userProfile.id
          };
          return {
            ...prev,
            [studentId]: {
              ...cur,
              attendance: newAbsenceCount,
              subjects: {
                ...(cur.subjects || {}),
                ...(trackerSubj ? { [trackerSubj.name]: newAbsenceCount } : {})
              }
            }
          };
        });
      }
    } catch (error) {
      console.error("Error saving attendance:", error);
    }
  };

  const handleMarkAllPresent = async () => {
    if (!userProfile || !currentCycleId || students.length === 0) return;
    setIsSaving(true);
    try {
      const batch = writeBatch(db);
      const targetPeriod = getPeriodForDate(selectedDate, evalConfig.periodCount);
      const useSubject = isSubjectAttendanceEnabledForCurrentLevel && Boolean(attendanceSubjectId);
      const curSubj = useSubject ? (activeLevelSubjects.find(s => s.id === attendanceSubjectId) || selectedAttendanceSubject) : null;

      students.forEach(student => {
        const attId = useSubject
          ? `${student.id}_${selectedDate}_${attendanceSubjectId}`
          : `${student.id}_${selectedDate}`;
        const ref = doc(db, 'attendance', attId);
        const docData: Record<string, any> = {
          studentId: student.id,
          cycleId: currentCycleId,
          date: selectedDate,
          status: 'Asistió',
          period: targetPeriod,
          updatedAt: serverTimestamp(),
          createdBy: userProfile.id
        };
        if (useSubject && attendanceSubjectId) {
          docData.subjectId = attendanceSubjectId;
          if (curSubj?.name) {
            docData.subjectName = curSubj.name;
          }
        }
        batch.set(ref, docData);
      });
      await batch.commit();
      setSavedStatus(
        useSubject && curSubj
          ? `¡Todos confirmados como Asistió en ${curSubj.name}!`
          : '¡Todos los alumnos confirmados como Asistió!'
      );
      setTimeout(() => setSavedStatus(null), 3000);
    } catch (err) {
      console.error("Error marking all present:", err);
      alert("Error al confirmar asistencia");
    } finally {
      setIsSaving(false);
    }
  };

  const openJustificationModal = (student: Student, currentReason?: string) => {
    setJustificationModal({ student, currentReason: currentReason || '' });
    setJustificationReason(currentReason || '');
  };

  const handleSaveJustification = async () => {
    if (!justificationModal) return;
    const reason = justificationReason.trim() || 'Justificado con autorización';
    await handleAttendanceToggle(justificationModal.student.id, 'Justificado', reason);
    setJustificationModal(null);
    setJustificationReason('');
  };

  const filteredStudents = students.filter(s => {
    return studentMatchesSearch([
      s.name,
      s.lastName,
      s.motherLastName,
      s.curp,
      s.matricula
    ], searchTerm);
  }).sort((a, b) => {
    const nameA = `${a.lastName || ''} ${a.motherLastName || ''} ${a.name || ''}`.trim().toLowerCase();
    const nameB = `${b.lastName || ''} ${b.motherLastName || ''} ${b.name || ''}`.trim().toLowerCase();
    return nameA.localeCompare(nameB, 'es', { sensitivity: 'base' });
  });

  const activityFilteredStudents = useMemo(() => {
    if (selectedSubject) {
      return filteredStudents.filter(s => isStudentEnrolledInSubject(selectedSubject, s.id, s.grade));
    }
    return filteredStudents;
  }, [filteredStudents, selectedSubject]);

  const attendanceFilteredStudents = useMemo(() => {
    if (isSubjectAttendanceEnabledForCurrentLevel && selectedAttendanceSubject) {
      return filteredStudents.filter(s => isStudentEnrolledInSubject(selectedAttendanceSubject, s.id, s.grade));
    }
    return filteredStudents;
  }, [filteredStudents, isSubjectAttendanceEnabledForCurrentLevel, selectedAttendanceSubject]);

  const obsFilteredStudents = useMemo(() => {
    if (selectedObsSubject) {
      return filteredStudents.filter(s => isStudentEnrolledInSubject(selectedObsSubject, s.id, s.grade));
    }
    return filteredStudents;
  }, [filteredStudents, selectedObsSubject]);

  const totalObservationsCount = useMemo(() => {
    let count = 0;
    filteredStudents.forEach(st => {
      const sg = grades[st.id];
      if (!sg) return;
      const obs = { ...(sg.observations || {}), ...(sg.subjectObservations || {}) };
      Object.values(obs).forEach(v => {
        if (typeof v === 'string' && v.trim().length > 0) count++;
      });
      if (typeof sg.generalObservation === 'string' && sg.generalObservation.trim().length > 0) {
        count++;
      }
    });
    return count;
  }, [filteredStudents, grades]);

  // Listen to teachers for admin selection
  useEffect(() => {
    if (userProfile?.role !== 'Docente') {
      const unsub = onSnapshot(query(collection(db, 'users'), where('role', '==', 'Docente')), (snap) => {
        const list = snap.docs.map(d => ({ ...d.data(), id: d.id } as AppUser));
        setTeachers(list);
        if (list.length > 0 && !selectedTeacherId) {
          setSelectedTeacherId(list[0].id);
        }
      });
      return unsub;
    }
  }, [userProfile?.role]);

  // The active teacher whose credential is being viewed/edited
  const credentialTeacher = useMemo(() => {
    if (userProfile?.role === 'Docente') return userProfile;
    if (selectedTeacherId) {
      const found = teachers.find(t => t.id === selectedTeacherId);
      if (found) return found;
    }
    return userProfile;
  }, [userProfile, selectedTeacherId, teachers]);

  // Sync form data with active teacher
  useEffect(() => {
    if (credentialTeacher) {
      setCredFormData({
        name: credentialTeacher.name || '',
        employeeNumber: credentialTeacher.employeeNumber || '',
        assignedLevel: credentialTeacher.assignedLevel || '',
        photoUrl: credentialTeacher.photoUrl || ''
      });
    }
  }, [credentialTeacher?.id, credentialTeacher?.photoUrl, credentialTeacher?.employeeNumber, credentialTeacher?.assignedLevel, credentialTeacher?.name]);

  // Check if required data is missing
  const hasMissingCredentialData = useMemo(() => {
    if (!credentialTeacher) return true;
    return !credFormData.photoUrl || !credFormData.employeeNumber || !credFormData.assignedLevel || !credFormData.name;
  }, [credentialTeacher, credFormData]);

  const virtualCredentialUrl = credentialTeacher?.id 
    ? `${window.location.origin}/credencial-docente/${credentialTeacher.id}` 
    : '';

  // Photo upload handler
  const handlePhotoUpload = async (file: File) => {
    setUploadingPhoto(true);
    try {
      if (settings?.imgbbApiKey) {
        const fd = new FormData();
        fd.append('image', file);
        const res = await fetch(`https://api.imgbb.com/1/upload?key=${settings.imgbbApiKey}`, {
          method: 'POST',
          body: fd
        });
        if (res.ok) {
          const resData = await res.json();
          if (resData.success && resData.data?.url) {
            setCredFormData(prev => ({ ...prev, photoUrl: resData.data.url }));
            toast.success('Fotografía subida exitosamente.');
            setUploadingPhoto(false);
            return;
          }
        }
      }

      // Compression to Base64 (max 500x600, JPEG 0.85)
      const reader = new FileReader();
      reader.onload = (readerEvent) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 500;
          const MAX_HEIGHT = 600;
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
          const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          setCredFormData(prev => ({ ...prev, photoUrl: dataUrl }));
          toast.success('Fotografía cargada correctamente.');
          setUploadingPhoto(false);
        };
        img.onerror = () => {
          toast.error('Error al procesar la imagen.');
          setUploadingPhoto(false);
        };
        img.src = readerEvent.target?.result as string;
      };
      reader.onerror = () => {
        toast.error('Error al leer el archivo.');
        setUploadingPhoto(false);
      };
      reader.readAsDataURL(file);
    } catch (err: any) {
      console.error('Error al subir foto:', err);
      toast.error('Error al procesar la imagen.');
      setUploadingPhoto(false);
    }
  };

  const handleSaveCredential = async () => {
    if (!credentialTeacher?.id) return;
    if (!credFormData.name.trim()) {
      toast.error('El nombre del docente es obligatorio.');
      return;
    }
    if (!credFormData.employeeNumber.trim()) {
      toast.error('El número de empleado es obligatorio.');
      return;
    }
    if (!credFormData.assignedLevel.trim()) {
      toast.error('El nivel que imparte es obligatorio.');
      return;
    }
    if (!credFormData.photoUrl) {
      toast.error('La fotografía del docente es obligatoria para la credencial.');
      return;
    }

    setIsSavingCredential(true);
    try {
      await setDoc(doc(db, 'users', credentialTeacher.id), {
        name: credFormData.name.trim(),
        employeeNumber: credFormData.employeeNumber.trim(),
        assignedLevel: credFormData.assignedLevel.trim(),
        photoUrl: credFormData.photoUrl,
        updatedAt: serverTimestamp()
      }, { merge: true });

      toast.success('¡Datos de la credencial guardados exitosamente!');
      setIsEditingCredential(false);
    } catch (err: any) {
      console.error('Error al guardar credencial:', err);
      toast.error(`Error al guardar: ${err.message || err}`);
    } finally {
      setIsSavingCredential(false);
    }
  };

  const handleDownloadTeacherPdf = async () => {
    if (!credentialTeacher) return;
    setIsDownloadingPdf(true);
    try {
      const teacherToPrint: AppUser = {
        ...credentialTeacher,
        name: credFormData.name || credentialTeacher.name,
        employeeNumber: credFormData.employeeNumber || credentialTeacher.employeeNumber,
        assignedLevel: credFormData.assignedLevel || credentialTeacher.assignedLevel,
        photoUrl: credFormData.photoUrl || credentialTeacher.photoUrl
      };

      const blob = await pdf(
        <TeacherCredentialPDF 
          teacher={teacherToPrint} 
          settings={settings} 
          virtualCredentialUrl={virtualCredentialUrl} 
        />
      ).toBlob();

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Credencial_Docente_${teacherToPrint.name.replace(/\s+/g, '_')}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success('Credencial PDF descargada exitosamente.');
    } catch (err: any) {
      console.error('Error generando credencial PDF:', err);
      toast.error('Hubo un error al generar la credencial en PDF.');
    } finally {
      setIsDownloadingPdf(false);
    }
  };

  const handleDownloadGradesListPdf = async (customIncludeObs?: boolean) => {
    if (filteredStudents.length === 0) {
      toast.error('No hay alumnos registrados en este grupo para generar la lista.');
      return;
    }

    if (activeLevelSubjects.length === 0) {
      toast.error('No tienes materias asignadas o registradas en este grupo.');
      return;
    }

    // Filter subjects for PDF:
    // For a group teacher (titular) in Preescolar or Primaria, show only Formación Académica and Desarrollo Personal.
    // Teachers with specific assigned subjects download only the subjects assigned to them (across all levels).
    const isPreescolarOrPrimaria = isObservationsLevel(activeLevel);
    let subjectsForPdf = activeLevelSubjects;
    if (isPreescolarOrPrimaria && !isSpecificTeacher) {
      subjectsForPdf = activeLevelSubjects.filter(
        s => s.category !== 'Autonomía Curricular' && s.category !== 'Recursamiento'
      );
    }

    if (subjectsForPdf.length === 0) {
      toast.error('No hay materias disponibles para incluir en la lista de calificaciones.');
      return;
    }

    const shouldIncludeObs = customIncludeObs !== undefined ? customIncludeObs : includeObservationsInPdf;

    setIsDownloadingGradesPdf(true);
    try {
      const periodTitle = evalConfig.periodNames?.[selectedBimestre - 1] || `${evalConfig.periodType} ${selectedBimestre}`;
      const activeCycle = cycles.find(c => c.id === currentCycleId);
      const cycleName = activeCycle?.name || currentCycleId || '';

      const blob = await pdf(
        <TeacherGradesListPDF
          settings={settings}
          level={activeLevel}
          grade={activeGrade}
          group={activeGroup}
          cycleName={cycleName}
          periodName={periodTitle}
          periodNumber={selectedBimestre}
          periodType={evalConfig.periodType}
          teacherName={userProfile?.name || 'Docente'}
          isSpecificTeacher={isSpecificTeacher}
          gradingScale={gradingScale}
          students={filteredStudents}
          subjects={subjectsForPdf}
          grades={grades}
          getAbsenceCount={(studentId) => getStudentAbsenceCount(studentId, selectedBimestre)}
          includeObservations={shouldIncludeObs}
        />
      ).toBlob();

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      const safeLevel = (activeLevel || '').replace(/\s+/g, '_');
      const safePeriod = periodTitle.replace(/\s+/g, '_');
      link.download = `Calificaciones_${safeLevel}_${activeGrade}${activeGroup}_${safePeriod}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(
        shouldIncludeObs && totalObservationsCount > 0
          ? 'Lista oficial de calificaciones y observaciones descargada en PDF exitosamente.'
          : 'Lista oficial de calificaciones descargada en PDF exitosamente.'
      );
    } catch (err: any) {
      console.error('Error generando lista de calificaciones PDF:', err);
      toast.error('Hubo un error al generar la lista de calificaciones en PDF.');
    } finally {
      setIsDownloadingGradesPdf(false);
    }
  };

  const handleCopyVirtualLink = () => {
    if (!virtualCredentialUrl) return;
    navigator.clipboard.writeText(virtualCredentialUrl);
    setCopiedLink(true);
    toast.success('Enlace de credencial virtual copiado al portapapeles.');
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleShareVirtualLink = async () => {
    if (!virtualCredentialUrl || !credentialTeacher) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Credencial Docente - ${credentialTeacher.name}`,
          text: `Credencial Digital Oficial de ${credentialTeacher.name} en ${settings?.schoolName || 'Colegio México Franciscano'}`,
          url: virtualCredentialUrl
        });
      } catch (e) {
        // User dismissed
      }
    } else {
      handleCopyVirtualLink();
    }
  };

  if (loading || !settings) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600"></div>
      </div>
    );
  }

  const hasNoAssignedGroup = userProfile?.role === 'Docente' && (!userProfile.assignedLevel || !userProfile.assignedGrade) && !isMultiGroupTeacher && accessibleGroupsList.length === 0;
  const isViewingSpecialTab = (activeTab === 'credencial' && isCredencialTabEnabled) || (activeTab === 'horario' && isHorarioTabEnabled) || (activeTab === 'seguimiento' && isSeguimientoTabEnabled);

  if (hasNoAssignedGroup && !isViewingSpecialTab) {
    return (
      <div className="space-y-6 pb-12">
        <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-md w-fit">
          {isAttendanceTabEnabled && (
            <button
              onClick={() => setActiveTab('attendance')}
              className={cn(
                "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                activeTab === 'attendance' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
              )}
            >
              <Calendar size={14} /> <span>Asistencia</span>
            </button>
          )}
          {isGradingTabEnabled && (
            <button
              onClick={() => setActiveTab('grading')}
              className={cn(
                "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                activeTab === 'grading' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
              )}
            >
              <ClipboardList size={14} /> <span>Calificaciones</span>
            </button>
          )}
          {isObservationsTabEnabled && (
            <button
              onClick={() => setActiveTab('observations')}
              className={cn(
                "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                activeTab === 'observations' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
              )}
            >
              <MessageSquare size={14} /> <span>Observaciones</span>
            </button>
          )}
          {isActivitiesTabEnabled && (
            <button
              onClick={() => setActiveTab('activities')}
              className={cn(
                "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                activeTab === 'activities' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
              )}
            >
              <BookOpen size={14} /> <span>Actividades</span>
            </button>
          )}
          {isSeguimientoTabEnabled && (
            <button
              onClick={() => setActiveTab('seguimiento')}
              className={cn(
                "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                activeTab === 'seguimiento' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
              )}
            >
              <Activity size={14} /> <span>Seguimiento</span>
            </button>
          )}
          {isHorarioTabEnabled && (
            <button
              onClick={() => setActiveTab('horario')}
              className={cn(
                "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                activeTab === 'horario' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
              )}
            >
              <Calendar size={14} /> <span>Mi Horario</span>
            </button>
          )}
          {isCredencialTabEnabled && (
            <button
              onClick={() => setActiveTab('credencial')}
              className={cn(
                "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
                activeTab === 'credencial' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
              )}
            >
              <CreditCard size={14} /> <span>Credencial</span>
            </button>
          )}
        </div>

        <div className="bg-amber-50 border border-amber-200 p-6 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-amber-800">
          <div className="flex items-center gap-4">
            <AlertCircle className="shrink-0 text-amber-600" size={32} />
            <div>
              <h2 className="font-bold text-base">Configuración de Grupo Pendiente para Asistencia y Calificaciones</h2>
              <p className="text-xs text-amber-700 mt-0.5">
                {isCredencialTabEnabled
                  ? "Tu cuenta aún no tiene un grado o grupo asignado para control escolar. Sin embargo, ya puedes consultar tus datos o fotografía en la pestaña Credencial."
                  : isHorarioTabEnabled
                    ? "Tu cuenta aún no tiene un grado o grupo asignado para control escolar. Puedes consultar tu itinerario en la pestaña Mi Horario."
                    : "Tu cuenta aún no tiene un grado o grupo asignado para control escolar. Comunícate con dirección o administración para que te asignen grupo o materias."}
              </p>
            </div>
          </div>
          {isCredencialTabEnabled ? (
            <button
              onClick={() => setActiveTab('credencial')}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shrink-0 shadow-sm cursor-pointer"
            >
              Ir a Mi Credencial
            </button>
          ) : isHorarioTabEnabled ? (
            <button
              onClick={() => setActiveTab('horario')}
              className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shrink-0 shadow-sm cursor-pointer"
            >
              Ir a Mi Horario
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  const studentAttendanceStatuses = students.map(s => attendance[s.id]?.status || 'Asistió');
  const presentCount = studentAttendanceStatuses.filter(st => st === 'Asistió' || st === 'Retardo' || st === 'Justificado').length;
  const attendancePercentage = students.length > 0 ? Math.round((presentCount / students.length) * 100) : 100;
  const faltaCount = studentAttendanceStatuses.filter(st => st === 'Falta').length;
  const retardoCount = studentAttendanceStatuses.filter(st => st === 'Retardo').length;
  const justificadoCount = studentAttendanceStatuses.filter(st => st === 'Justificado').length;



  return (
    <div className="space-y-6 pb-12">
      {/* Header - Technical Utility */}
      <motion.div 
        initial={{ y: -10, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200"
      >
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div>
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-black text-slate-900 tracking-tight uppercase italic">
                {activeGroupTitle}
              </h1>
              {accessibleGroupsList.length > 1 && (
                <button
                  type="button"
                  onClick={() => setIsGroupModalOpen(true)}
                  className="px-3 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95"
                  title="Cambiar grupo activo"
                >
                  <ArrowLeftRight size={13} className="text-blue-600" />
                  <span>Cambiar Grupo</span>
                </button>
              )}
              {userProfile?.canAccessPrefectura && (
                <Link
                  to="/prefectura"
                  className="px-3 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs cursor-pointer active:scale-95"
                  title="Ir al panel de Prefectura"
                >
                  <ShieldCheck size={13} className="text-blue-400" />
                  <span>Panel de Prefectura</span>
                </Link>
              )}
            </div>
            <p className="text-[11px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">
              {userProfile?.name 
                ? (userProfile.role === 'Control Escolar' 
                    ? `Control Escolar: ${userProfile.name}` 
                    : (userProfile.role === 'Administrador' || userProfile.role === 'Superadministrador') 
                      ? `Administrador: ${userProfile.name}` 
                      : `Docente: ${userProfile.name}`) 
                : 'Control Escolar'}
            </p>
          </div>
        </div>

        {/* Group selection filter for admin or multi-group teachers */}
        {activeTab !== 'seguimiento' && (canFilterGroups ? (
          <div className="flex flex-wrap items-center gap-2.5 bg-slate-50 p-2.5 rounded-2xl border border-slate-200 shadow-sm">
            <span className="text-[9px] font-black uppercase text-slate-500 tracking-widest ml-1 flex items-center gap-1">
              <Users size={12} className="text-blue-600" />
              Grupo Activo:
            </span>
            <select
              value={activeLevel}
              onChange={(e) => {
                setSelectedLevel(e.target.value);
                setSelectedGrade('');
                setSelectedGroup('');
              }}
              className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-blue-500 transition-all cursor-pointer shadow-xs"
            >
              {availableLevels.map(l => <option key={l} value={l}>{l}</option>)}
              {availableLevels.length === 0 && <option value="">Sin niveles asignados</option>}
            </select>
            <select
              value={activeGrade}
              onChange={(e) => {
                setSelectedGrade(e.target.value);
                setSelectedGroup('');
              }}
              className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-blue-500 transition-all cursor-pointer shadow-xs"
            >
              {availableGrades.map(g => <option key={g} value={g}>{g}</option>)}
              {availableGrades.length === 0 && <option value="">Sin grados</option>}
            </select>
            <select
              value={activeGroup}
              onChange={(e) => setSelectedGroup(e.target.value)}
              className="bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-blue-500 transition-all cursor-pointer shadow-xs"
            >
              {availableGroups.map(grp => <option key={grp} value={grp}>Grupo {grp}</option>)}
              {availableGroups.length === 0 && <option value="">Sin grupos</option>}
            </select>
          </div>
        ) : (
          <div className="flex items-center gap-2 bg-blue-50 border border-blue-200 px-4 py-2 rounded-xl text-blue-900">
            <Users size={14} className="text-blue-600" />
            <span className="text-xs font-black uppercase tracking-wider">
              {activeLevel ? `${activeLevel} • ${activeGrade} "${activeGroup}"` : 'Sin asignación'}
            </span>
          </div>
        ))}
        
        
        {(activeTab === 'grading' || activeTab === 'activities' || activeTab === 'observations') && hasPermission('grading', 'manage') && (
          <div className="flex flex-wrap gap-2">
            {activeTab === 'grading' && (
              <>
                {isAllAssignedSubjectsLocked ? (
                  <div className="flex items-center gap-2">
                    <div className="px-3 py-1.5 bg-amber-50 text-amber-700 rounded border border-amber-200 text-[10px] font-black uppercase tracking-widest flex items-center gap-2">
                      <Lock size={12} />
                      {isSecundariaOrPrepa && activeLevelSubjects.length === 1 
                        ? `${activeLevelSubjects[0].name} Finalizada` 
                        : isSecundariaOrPrepa
                          ? 'Materias Finalizadas'
                          : 'Periodo Finalizado'}
                      {canBypassLock && (
                        <span className="text-[8.5px] bg-amber-200/80 text-amber-950 px-1.5 py-0.5 rounded font-black tracking-normal">
                          Edición habilitada
                        </span>
                      )}
                    </div>
                    <label 
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-white/90 hover:bg-white border border-slate-200 rounded text-[10px] font-bold text-slate-700 cursor-pointer select-none transition-all shadow-xs"
                      title="Incluir en el PDF las observaciones pedagógicas registradas"
                    >
                      <input
                        type="checkbox"
                        checked={includeObservationsInPdf}
                        onChange={e => setIncludeObservationsInPdf(e.target.checked)}
                        className="w-3 h-3 text-blue-600 rounded border-slate-300 focus:ring-0 cursor-pointer"
                      />
                      <span>Observaciones {totalObservationsCount > 0 ? `(${totalObservationsCount})` : ''}</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => handleDownloadGradesListPdf(includeObservationsInPdf)}
                      disabled={isDownloadingGradesPdf}
                      className="px-3.5 py-1.5 bg-blue-900 hover:bg-blue-950 text-white rounded text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 transition-all shadow-xs cursor-pointer active:scale-95 disabled:opacity-50"
                      title="Descargar lista oficial de calificaciones del grupo en PDF"
                    >
                      {isDownloadingGradesPdf ? (
                        <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      ) : (
                        <FileDown size={12} />
                      )}
                      <span>Descargar Lista PDF</span>
                    </button>
                  </div>
                ) : (
                  <button
                    onClick={() => {
                      if (isSecundariaOrPrepa && activeLevelSubjects.length > 1) {
                        setIsFinalizeModalOpen(true);
                      } else if (isSecundariaOrPrepa && activeLevelSubjects.length === 1) {
                        handleFinalize(activeLevelSubjects[0]);
                      } else {
                        handleFinalize();
                      }
                    }}
                    disabled={isLocking || isSaving}
                    className="tech-button"
                  >
                    {isLocking ? (
                      <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin mr-1" />
                    ) : (
                      <Lock size={12} className="mr-1" />
                    )}
                    {isSecundariaOrPrepa && activeLevelSubjects.length === 1
                      ? `Finalizar ${activeLevelSubjects[0].name}`
                      : isSecundariaOrPrepa
                        ? 'Finalizar Materia...'
                        : `Finalizar ${evalConfig.periodNames?.[selectedBimestre - 1] || 'Periodo'}`}
                  </button>
                )}
              </>
            )}
            {activeTab === 'activities' && (
              isCurrentActivitySubjectLocked ? (
                <div className="px-3 py-1.5 bg-amber-50 text-amber-700 rounded border border-amber-200 text-[10px] font-black uppercase tracking-widest flex items-center gap-2">
                  <Lock size={12} />
                  {selectedSubject?.name || 'Materia'} Finalizada
                </div>
              ) : isSecundariaOrPrepa && selectedSubject ? (
                <button
                  type="button"
                  onClick={() => handleFinalize(selectedSubject)}
                  disabled={isLocking || isSaving}
                  className="tech-button"
                  title={`Finalizar periodo para ${selectedSubject.name}`}
                >
                  {isLocking ? (
                    <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin mr-1" />
                  ) : (
                    <Lock size={12} className="mr-1" />
                  )}
                  Finalizar {selectedSubject.name}
                </button>
              ) : null
            )}
            {activeTab === 'observations' && isCurrentObsSubjectLocked && (
              <div className="px-3 py-1.5 bg-amber-50 text-amber-700 rounded border border-amber-200 text-[10px] font-black uppercase tracking-widest flex items-center gap-2">
                <Lock size={12} />
                {selectedObsSubject?.name || 'Materia'} Finalizada
              </div>
            )}
            {activeTab === 'activities' && (
              <>
                {currentSubjectActivities.length > 0 && (
                  <button
                    type="button"
                    onClick={() => promptSyncActivitiesModal()}
                    disabled={isSyncingActivities || (isCurrentActivitySubjectLocked && !canBypassLock)}
                    title={
                      isActivitiesSyncedWithGrades
                        ? "Calificaciones sincronizadas con las actividades"
                        : "Hay calificaciones pendientes de sincronizar con Calificaciones"
                    }
                    className="px-3.5 py-1.5 bg-blue-900 hover:bg-blue-950 text-white rounded text-[10px] font-black uppercase tracking-widest flex items-center gap-2 transition-all shadow-sm active:scale-95 cursor-pointer disabled:opacity-50"
                  >
                    <span
                      className={cn(
                        "w-2 h-2 rounded-full shrink-0 transition-colors",
                        isActivitiesSyncedWithGrades
                          ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
                          : "bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)] animate-pulse"
                      )}
                    />
                    {isSyncingActivities ? (
                      <div className="w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    ) : (
                      <span>Sincronizar a Calificaciones</span>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditingActivity(null);
                    setActivityFormName('');
                    setActivityFormDate(new Date().toISOString().split('T')[0]);
                    setActivityFormSubjectId(selectedSubjectId);
                    setIsActivityModalOpen(true);
                  }}
                  disabled={!selectedSubjectId || (isCurrentActivitySubjectLocked && !canBypassLock)}
                  className="px-3.5 py-1.5 bg-blue-900 hover:bg-blue-950 text-white rounded text-[10px] font-black uppercase tracking-widest flex items-center gap-1.5 transition-all shadow-sm shadow-blue-950/20 active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  <Plus size={13} strokeWidth={3} />
                  <span>Nueva Actividad</span>
                </button>
              </>
            )}
            {isAutoSaving ? (
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 border border-amber-200 text-amber-700 rounded text-[10px] font-black uppercase tracking-wider animate-pulse">
                <div className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                <span>Guardando...</span>
              </div>
            ) : lastSavedTime ? (
              <div className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded text-[10px] font-black uppercase tracking-wider">
                <CheckCircle2 size={12} className="text-emerald-600" />
                <span>Autoguardado</span>
              </div>
            ) : null}
            <button
              onClick={handleSaveAll}
              disabled={isSaving || (isAllAssignedSubjectsLocked && !canBypassLock)}
              className="px-4 py-1.5 bg-white text-slate-900 border border-slate-200 rounded text-[10px] font-black uppercase tracking-widest flex items-center gap-2 hover:bg-slate-50 transition-all shadow-sm disabled:opacity-50"
            >
              {isSaving ? (
                <div className="w-3 h-3 border-2 border-slate-200 border-t-slate-900 rounded-full animate-spin" />
              ) : (
                <Save size={12} />
              )}
              {isAllAssignedSubjectsLocked 
                ? (activeTab === 'observations' 
                    ? (userProfile?.role === 'Control Escolar' ? 'Guardar Obs. (Control Escolar)' : 'Guardar Obs. (Admin)') 
                    : (userProfile?.role === 'Control Escolar' ? 'Guardar (Control Escolar)' : 'Guardar (Admin)')) 
                : (activeTab === 'observations' ? `Guardar Obs. ${evalConfig.periodType.charAt(0)}${selectedBimestre}` : `Guardar ${evalConfig.periodType.charAt(0)}${selectedBimestre}`)}
            </button>
          </div>
        )}
      </motion.div>

      {savedStatus && (
        <motion.div 
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          className="bg-emerald-50 border border-emerald-100 p-2 rounded text-center"
        >
          <span className="text-[10px] font-black text-emerald-700 uppercase tracking-widest italic">{savedStatus}</span>
        </motion.div>
      )}

      {/* Substitution Alerts banner */}
      {mySubstitutionsToday.length > 0 && (
        <div className="bg-rose-50 border border-rose-200 p-5 rounded-3xl flex items-start gap-3 text-rose-800 shadow-sm animate-pulse mb-6">
          <AlertCircle className="shrink-0 mt-0.5 animate-bounce" size={20} />
          <div>
            <h3 className="font-black text-xs uppercase tracking-wider">📌 Tienes una Suplencia Hoy</h3>
            <p className="text-[10px] font-medium leading-relaxed mt-1">
              Se te ha asignado cubrir las siguientes clases debido a ausencias de docentes:
            </p>
            <div className="mt-2 space-y-1">
              {mySubstitutionsToday.map(sub => {
                const periodTimes = [
                  '07:30 - 08:20', '08:20 - 09:10', '09:10 - 10:00', '10:00 - 10:30', 
                  '10:30 - 11:20', '11:20 - 12:10', '12:10 - 13:00', '13:00 - 13:50'
                ];
                const periodLabel = sub.periodIndex < 3 ? `Periodo ${sub.periodIndex + 1}` : `Periodo ${sub.periodIndex + 2}`;
                const timeStr = sub.periodIndex < 3 ? periodTimes[sub.periodIndex] : periodTimes[sub.periodIndex + 1];
                return (
                  <span key={sub.id} className="text-[9px] font-black bg-white/70 border border-rose-100 rounded px-2.5 py-1 inline-block mr-2 mt-1 shadow-sm">
                    {periodLabel} ({timeStr}) - Cubrir a: {sub.absentTeacherName}
                  </span>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Tabs - Technical Strip */}
      <div className="flex flex-wrap gap-1.5 p-1 bg-slate-100 rounded-md w-fit">
        {isAttendanceTabEnabled && (
          <button
            onClick={() => setActiveTab('attendance')}
            className={cn(
              "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
              activeTab === 'attendance' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
            )}
          >
            <Calendar size={14} /> <span>Asistencia</span>
          </button>
        )}
        {isGradingTabEnabled && (
          <button
            onClick={() => setActiveTab('grading')}
            className={cn(
              "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
              activeTab === 'grading' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
            )}
          >
            <ClipboardList size={14} /> <span>Calificaciones</span>
          </button>
        )}
        {isObservationsTabEnabled && (
          <button
            onClick={() => setActiveTab('observations')}
            className={cn(
              "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
              activeTab === 'observations' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
            )}
          >
            <MessageSquare size={14} /> <span>Observaciones</span>
          </button>
        )}
        {isActivitiesTabEnabled && (
          <button
            onClick={() => setActiveTab('activities')}
            className={cn(
              "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
              activeTab === 'activities' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
            )}
          >
            <BookOpen size={14} /> <span>Actividades</span>
          </button>
        )}
        {isSeguimientoTabEnabled && (
          <button
            onClick={() => setActiveTab('seguimiento')}
            className={cn(
              "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
              activeTab === 'seguimiento' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
            )}
          >
            <Activity size={14} /> <span>Seguimiento</span>
          </button>
        )}
        {isHorarioTabEnabled && (
          <button
            onClick={() => setActiveTab('horario')}
            className={cn(
              "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
              activeTab === 'horario' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
            )}
          >
            <Calendar size={14} /> <span>Mi Horario</span>
          </button>
        )}
        {isCredencialTabEnabled && (
          <button
            onClick={() => setActiveTab('credencial')}
            className={cn(
              "px-4 py-1.5 rounded text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2",
              activeTab === 'credencial' ? "bg-white text-slate-900 shadow-sm" : "text-slate-400 hover:text-slate-600"
            )}
          >
            <CreditCard size={14} /> <span>Credencial</span>
          </button>
        )}
      </div>

      {activeTab === 'grading' ? (
        <div className="space-y-4">
          {/* Switcher de Vista: Captura por Periodo vs Sábana de Promedios */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-2 rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl w-fit">
              <button
                type="button"
                onClick={() => setGradingViewMode('capture')}
                className={cn(
                  "px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer",
                  gradingViewMode === 'capture'
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-900"
                )}
              >
                <Edit3 size={13} className={gradingViewMode === 'capture' ? "text-blue-600" : "text-slate-400"} />
                <span>Captura por Periodo</span>
              </button>

              <button
                type="button"
                onClick={() => setGradingViewMode('summary')}
                className={cn(
                  "px-3.5 py-1.5 rounded-lg text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer",
                  gradingViewMode === 'summary'
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-900"
                )}
              >
                <Calculator size={13} className={gradingViewMode === 'summary' ? "text-blue-600" : "text-slate-400"} />
                <span>TABLA DE PROMEDIOS</span>
                <span className="text-[9px] px-1.5 py-0.5 rounded-md bg-blue-100 text-blue-800 font-bold">
                  {academicLevelSubjects.length} {academicLevelSubjects.length === 1 ? 'materia' : 'materias'}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative w-full sm:w-60">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
                <input
                  placeholder="Buscar alumno..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold w-full outline-none focus:bg-white focus:ring-1 focus:ring-slate-900 transition-all"
                />
              </div>
            </div>
          </div>

          {gradingViewMode === 'summary' ? (
            /* ========================================================
               VISTA: SÁBANA DE PROMEDIOS
               ======================================================== */
            <div className="space-y-4">
              {/* Sábana de Promedios Table */}
              {academicLevelSubjects.length === 0 ? (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center shadow-xs">
                  <AlertCircle className="mx-auto text-amber-500 mb-2" size={32} />
                  <h3 className="text-sm font-black text-amber-900 uppercase">Sin materias académicas asignadas</h3>
                  <p className="text-xs text-amber-700 mt-1 max-w-md mx-auto font-medium">
                    No hay materias académicas configuradas para calcular promedios en este grupo.
                  </p>
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-12">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse min-w-full">
                      <thead>
                        {/* Materias Header Row */}
                        <tr className="text-[10px] font-black uppercase tracking-wider">
                          <th
                            rowSpan={2}
                            className="px-4 py-3 sticky left-0 bg-slate-100 z-20 w-60 border-r-[3px] border-r-slate-300 border-b border-slate-200 text-slate-700 shadow-[2px_0_4px_rgba(0,0,0,0.03)]"
                          >
                            <span>Nombre Alumno</span>
                          </th>

                          {academicLevelSubjects.map((subj, sIdx) => {
                            const colSpan = evalConfig.periodCount + 1;
                            const isLastSubj = sIdx === academicLevelSubjects.length - 1;
                            return (
                              <th
                                key={subj.id}
                                colSpan={colSpan}
                                className={cn(
                                  "py-2.5 px-3 text-center border-b border-slate-200 font-black",
                                  sIdx % 2 === 0 ? "bg-blue-50/90 text-blue-950" : "bg-indigo-50/90 text-indigo-950",
                                  !isLastSubj ? "border-r-[3px] border-r-slate-300" : ""
                                )}
                              >
                                <div className="flex items-center justify-center gap-1.5">
                                  <span className="tracking-wider">{subj.name}</span>
                                  {subj.category && (
                                    <span className="text-[8px] px-1.5 py-0.5 rounded font-bold uppercase bg-white/70">
                                      {subj.category}
                                    </span>
                                  )}
                                </div>
                              </th>
                            );
                          })}
                        </tr>

                        {/* Period Subheaders Row */}
                        <tr className="text-[9px] font-black uppercase tracking-wider border-b border-slate-200">
                          {academicLevelSubjects.map((subj, sIdx) => {
                            const isLastSubj = sIdx === academicLevelSubjects.length - 1;
                            return (
                              <React.Fragment key={`sub-${subj.id}`}>
                                {Array.from({ length: evalConfig.periodCount }, (_, i) => i + 1).map((p) => {
                                  const pShort = `${evalConfig.periodType.charAt(0)}${p}`;
                                  return (
                                    <th
                                      key={`p-${subj.id}-${p}`}
                                      className="px-2 py-2 text-center w-12 bg-slate-50/70 text-slate-700 border-r border-slate-200"
                                      title={evalConfig.periodNames?.[p - 1] || `${evalConfig.periodType} ${p}`}
                                    >
                                      {pShort}
                                    </th>
                                  );
                                })}
                                <th
                                  className={cn(
                                    "px-2.5 py-2 text-center w-16 bg-blue-100/90 text-blue-950 font-black",
                                    !isLastSubj ? "border-r-[3px] border-r-slate-300" : ""
                                  )}
                                  title={`Promedio acumulado de ${subj.name}`}
                                >
                                  PROM
                                </th>
                              </React.Fragment>
                            );
                          })}
                        </tr>
                      </thead>

                      <tbody className="divide-y divide-slate-100 font-mono">
                        {filteredStudents.map((student) => {
                          return (
                            <tr key={student.id} className="hover:bg-slate-50/80 transition-colors group">
                              {/* Sticky Student Column */}
                              <td className="px-4 py-2.5 sticky left-0 bg-white z-10 border-r-[3px] border-r-slate-300 shadow-[2px_0_4px_rgba(0,0,0,0.03)] backdrop-blur-sm group-hover:bg-slate-50/80">
                                <div className="flex items-center gap-3">
                                  {student.photoUrl ? (
                                    <img
                                      src={student.photoUrl}
                                      alt=""
                                      className="w-7 h-7 rounded object-cover border border-slate-200 shadow-xs shrink-0"
                                      referrerPolicy="no-referrer"
                                    />
                                  ) : (
                                    <div className="w-7 h-7 rounded bg-slate-900 text-white flex items-center justify-center font-black text-[10px] shrink-0">
                                      {student.name.charAt(0)}
                                    </div>
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-[10px] font-black text-slate-900 truncate tracking-tight uppercase leading-none">
                                      {[student.lastName, student.motherLastName].filter(Boolean).join(' ')}
                                    </p>
                                    <p className="text-[9px] font-black text-slate-900 truncate uppercase mt-0.5">
                                      {student.name}
                                    </p>
                                  </div>
                                </div>
                              </td>

                              {/* Subject Periods & Average */}
                              {academicLevelSubjects.map((subj, sIdx) => {
                                const isEnrolled = isStudentEnrolledInSubject(subj, student.id, student.grade);
                                const isLastSubj = sIdx === academicLevelSubjects.length - 1;

                                if (!isEnrolled) {
                                  return (
                                    <React.Fragment key={`cell-${student.id}-${subj.id}`}>
                                      {Array.from({ length: evalConfig.periodCount }).map((_, pIdx) => (
                                        <td
                                          key={`pcell-${student.id}-${subj.id}-${pIdx}`}
                                          className="px-2 py-2 text-center text-xs tabular-nums text-slate-300 border-r border-slate-100 bg-slate-50/40 select-none"
                                          title="No inscrito en esta TAE"
                                        >
                                          —
                                        </td>
                                      ))}
                                      <td
                                        className={cn(
                                          "px-2.5 py-2 text-center bg-slate-50/70 text-slate-300 tabular-nums select-none",
                                          !isLastSubj ? "border-r-[3px] border-r-slate-300" : ""
                                        )}
                                        title="No inscrito en esta TAE"
                                      >
                                        —
                                      </td>
                                    </React.Fragment>
                                  );
                                }

                                const { avgFormatted, avgNumeric, periodsData } = getSubjectCumulativeAverage(student.id, subj.name);

                                return (
                                  <React.Fragment key={`cell-${student.id}-${subj.id}`}>
                                    {periodsData.map((pd) => (
                                      <td
                                        key={`pcell-${student.id}-${subj.id}-${pd.period}`}
                                        className="px-2 py-2 text-center text-xs tabular-nums text-slate-800 border-r border-slate-100"
                                      >
                                        {pd.rawVal !== undefined && pd.rawVal !== '' && pd.rawVal !== null ? (
                                          <span className="font-bold">
                                            {pd.rawVal}
                                          </span>
                                        ) : (
                                          <span className="text-slate-300 font-normal">-</span>
                                        )}
                                      </td>
                                    ))}

                                    {/* Subject Cumulative Average Cell */}
                                    <td
                                      className={cn(
                                        "px-2.5 py-2 text-center bg-blue-50/40 tabular-nums",
                                        !isLastSubj ? "border-r-[3px] border-r-slate-300" : ""
                                      )}
                                    >
                                      <span
                                        className={cn(
                                          "inline-block px-1.5 py-0.5 rounded text-xs font-black",
                                          avgNumeric === null
                                            ? "text-slate-300 font-normal"
                                            : avgNumeric >= 8
                                              ? "bg-emerald-50 text-emerald-800 font-black"
                                              : avgNumeric >= 6
                                                ? "bg-amber-50 text-amber-800 font-black"
                                                : "bg-rose-50 text-rose-800 font-black"
                                        )}
                                      >
                                        {avgFormatted}
                                      </span>
                                    </td>
                                  </React.Fragment>
                                );
                              })}
                            </tr>
                          );
                        })}
                      </tbody>

                      {/* Footer Row: Group Averages */}
                      <tfoot className="bg-slate-100/90 font-black border-t-2 border-slate-300 text-xs">
                        <tr>
                          <td className="px-4 py-3 sticky left-0 bg-slate-200 z-10 border-r-[3px] border-r-slate-300 uppercase text-[10px] tracking-wider text-slate-800">
                            Promedio Grupal
                          </td>
                          {academicLevelSubjects.map((subj, sIdx) => {
                            const isLastSubj = sIdx === academicLevelSubjects.length - 1;
                            return (
                              <React.Fragment key={`foot-${subj.id}`}>
                                {Array.from({ length: evalConfig.periodCount }, (_, i) => i + 1).map((p) => (
                                  <td
                                    key={`foot-p-${subj.id}-${p}`}
                                    className="px-2 py-3 text-center text-xs tabular-nums text-slate-700 border-r border-slate-200"
                                  >
                                    {getGroupSubjectAverage(subj.name, p)}
                                  </td>
                                ))}
                                <td
                                  className={cn(
                                    "px-2.5 py-3 text-center bg-blue-100 text-blue-950 font-black text-xs tabular-nums",
                                    !isLastSubj ? "border-r-[3px] border-r-slate-300" : ""
                                  )}
                                >
                                  {getGroupSubjectAverage(subj.name)}
                                </td>
                              </React.Fragment>
                            );
                          })}
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {filteredStudents.length === 0 && (
                    <div className="py-16 text-center text-slate-400 text-xs italic">
                      Sin alumnos encontrados en este grupo
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* ========================================================
               VISTA: CAPTURA POR PERIODO (EXISTENTE)
               ======================================================== */
            <>
              {/* Controls - Compact */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-1 bg-white p-1 rounded-md border border-slate-200 shadow-sm">
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest mx-2">
                    {evalConfig.periodType}:
                  </span>
                  {Array.from({ length: evalConfig.periodCount }, (_, i) => (i + 1) as Bimestre).map((b) => {
                    const stats = periodStatsMap[b] || { percentage: 0, filledSlots: 0, totalExpectedSlots: 0 };
                    const isLocked = !!lockedPeriods[b];
                    const periodLabel = evalConfig.periodNames?.[b - 1] || `${evalConfig.periodType} ${b}`;
                    return (
                      <div key={b} className="relative group/period flex items-center">
                        <button
                          type="button"
                          title={`${periodLabel}: ${stats.percentage}% capturado (${stats.filledSlots}/${stats.totalExpectedSlots})${isLocked ? ' • Bloqueado' : ''}`}
                          onClick={() => {
                            hasManuallySelectedPeriodRef.current = true;
                            setSelectedBimestre(b);
                          }}
                          className={cn(
                            "px-2.5 h-7 rounded font-black text-[10px] transition-all flex items-center justify-center gap-1 cursor-pointer",
                            isLocked
                              ? (selectedBimestre === b 
                                  ? "bg-emerald-800 text-white shadow-sm ring-2 ring-emerald-400 ring-offset-1" 
                                  : "bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs")
                              : (selectedBimestre === b 
                                  ? "bg-slate-900 text-white shadow-sm" 
                                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900")
                          )}
                        >
                          <span>{evalConfig.periodType.charAt(0)}{b}</span>
                          {isLocked && <Lock size={9} className="text-emerald-100 shrink-0" />}
                        </button>

                        {/* Floating tooltip on hover */}
                        <div className="pointer-events-none absolute -bottom-9 left-1/2 -translate-x-1/2 z-40 opacity-0 group-hover/period:opacity-100 transition-opacity duration-150 delay-75">
                          <div className="bg-slate-950 text-white text-[9px] font-bold px-2.5 py-1 rounded-md shadow-lg whitespace-nowrap flex items-center gap-1.5 border border-slate-700/80">
                            <span className="text-slate-300">{evalConfig.periodType.charAt(0)}{b}:</span>
                            <span className={cn(
                              "font-black",
                              stats.percentage === 100 ? "text-emerald-400" : stats.percentage > 0 ? "text-amber-300" : "text-slate-400"
                            )}>
                              {stats.percentage}%
                            </span>
                            <span className="text-[8px] text-slate-400 font-normal">({stats.filledSlots}/{stats.totalExpectedSlots})</span>
                            {isLocked && (
                              <span className="inline-flex items-center gap-0.5 text-[8px] font-black uppercase text-emerald-400 bg-emerald-950/80 px-1 py-0.2 rounded border border-emerald-800">
                                <Lock size={7} /> Bloqueado
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Opción para descargar lista del grupo con calificaciones asignadas (Solo aparece cuando el periodo esté finalizado) */}
                {isAllAssignedSubjectsLocked && (
                  <div className="flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleDownloadGradesListPdf(includeObservationsInPdf)}
                      disabled={isDownloadingGradesPdf}
                      className="inline-flex items-center gap-2 px-3.5 py-1.5 bg-blue-900 hover:bg-blue-950 text-white rounded-lg text-xs font-black uppercase tracking-wider transition-all shadow-xs active:scale-95 cursor-pointer disabled:opacity-50"
                      title={`Descargar lista oficial de calificaciones de ${evalConfig.periodNames?.[selectedBimestre - 1] || `${evalConfig.periodType} ${selectedBimestre}`}`}
                    >
                      {isDownloadingGradesPdf ? (
                        <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      ) : (
                        <FileDown size={14} />
                      )}
                      <span>Descargar Lista de Calificaciones ({evalConfig.periodType.charAt(0)}{selectedBimestre})</span>
                    </button>

                    <label 
                      className="inline-flex items-center gap-2 px-3 py-1.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg text-xs font-bold text-slate-700 cursor-pointer select-none transition-all shadow-xs"
                      title="Incluir en el PDF las observaciones pedagógicas registradas"
                    >
                      <input
                        type="checkbox"
                        checked={includeObservationsInPdf}
                        onChange={e => setIncludeObservationsInPdf(e.target.checked)}
                        className="w-3.5 h-3.5 text-blue-600 rounded border-slate-300 focus:ring-0 cursor-pointer"
                      />
                      <span>Incluir observaciones en el PDF {totalObservationsCount > 0 ? `(${totalObservationsCount} registradas)` : ''}</span>
                    </label>
                  </div>
                )}
              </div>

          {/* Category badges legend bar */}
          <div className="flex items-center gap-2 flex-wrap text-[10px] font-bold">
            <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 mr-1">Categorías:</span>
            {pureAcademicSubjects.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-blue-50 text-blue-800 border border-blue-200 shadow-xs">
                <span>Académica: <strong className="font-black text-blue-900">{pureAcademicSubjects.length}</strong></span>
              </span>
            )}
            {personalDevLevelSubjects.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 shadow-xs">
                <span>Desarrollo Personal: <strong className="font-black text-indigo-900">{personalDevLevelSubjects.length}</strong></span>
              </span>
            )}
            {autonomyCurricularSubjects.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-amber-50 text-amber-800 border border-amber-200 shadow-xs">
                <span>Autonomía Curricular: <strong className="font-black text-amber-900">{autonomyCurricularSubjects.length}</strong></span>
              </span>
            )}
            {recursamientoSubjects.length > 0 && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-rose-50 text-rose-800 border border-rose-200 shadow-xs">
                <span>Recursamiento: <strong className="font-black text-rose-900">{recursamientoSubjects.length}</strong></span>
              </span>
            )}
            {isSpecificTeacher && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-purple-50 text-purple-800 border border-purple-200 shadow-xs">
                <span>Modo: <strong className="font-black text-purple-900">Materias Específicas ({activeLevelSubjects.length})</strong></span>
              </span>
            )}
            <span className={cn(
              "inline-flex items-center gap-1.5 px-2.5 py-1 rounded border shadow-xs sm:ml-auto",
              gradingScale === 'letters' ? "bg-emerald-50 text-emerald-800 border-emerald-300" :
              gradingScale === 'numeric_100' ? "bg-purple-50 text-purple-800 border-purple-300" :
              "bg-blue-50 text-blue-800 border-blue-300"
            )}>
              <span>Escala: <strong className="font-black">{
                gradingScale === 'letters' ? 'Letras (A, E, ED, RA)' :
                gradingScale === 'numeric_100' ? 'Numérica (0 a 100)' : 'Numérica (0 a 10)'
              }</strong></span>
            </span>
          </div>

          {/* If specific teacher and no subjects assigned in this level */}
          {isSpecificTeacher && activeLevelSubjects.length === 0 ? (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center mb-12 shadow-sm">
              <AlertCircle className="mx-auto text-amber-500 mb-2" size={32} />
              <h3 className="text-sm font-black text-amber-900 uppercase">Sin materias asignadas para este grupo</h3>
              <p className="text-xs text-amber-700 mt-1 max-w-md mx-auto font-medium">
                Tu usuario tiene asignado acceso a materias específicas, pero ninguna de tus materias asignadas corresponde al nivel o grupo seleccionado. Solicita a Dirección o Administración que verifique tus materias en Gestión de Colaboradores.
              </p>
            </div>
          ) : (
            /* Grading Table - High Density with Category Divisions */
            <div className="bg-white rounded-md border border-slate-200 shadow-sm overflow-hidden mb-12">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[1200px]">
                  <thead>
                    {/* Category Group Header Row */}
                    <tr className="text-[10px] font-black uppercase tracking-wider">
                      <th 
                        rowSpan={2} 
                        className="px-4 py-3 sticky left-0 bg-slate-100/95 z-20 w-56 border-r-[3px] border-r-slate-300 border-b border-slate-200 backdrop-blur-sm text-slate-700 shadow-[2px_0_4px_rgba(0,0,0,0.03)]"
                      >
                        <span>Nombre Alumno</span>
                      </th>

                      {/* Grupo: Académica */}
                      {pureAcademicSubjects.length > 0 ? (
                        <th 
                          colSpan={pureAcademicSubjects.length} 
                          className={cn(
                            "py-2.5 px-3 text-center bg-blue-50/90 text-blue-900 border-b border-blue-200 font-black",
                            (personalDevLevelSubjects.length > 0 || autonomyCurricularSubjects.length > 0 || recursamientoSubjects.length > 0) ? "border-r-[3px] border-r-slate-300" : ""
                          )}
                        >
                          <div className="flex items-center justify-center gap-1.5">
                            <span className="tracking-wider">Materias Académicas</span>
                            <span className="text-[9px] bg-blue-200/80 text-blue-800 px-1.5 py-0.5 rounded-full font-bold ml-1">
                              {pureAcademicSubjects.length}
                            </span>
                          </div>
                        </th>
                      ) : (personalDevLevelSubjects.length === 0 && autonomyCurricularSubjects.length === 0 && recursamientoSubjects.length === 0) ? (
                        <th 
                          colSpan={1} 
                          className="py-2.5 px-3 text-center bg-slate-50 text-slate-400 border-b border-slate-200 font-bold italic text-[9px]"
                        >
                          Sin materias registradas
                        </th>
                      ) : null}

                      {/* Grupo: Desarrollo Personal */}
                      {personalDevLevelSubjects.length > 0 && (
                        <th 
                          colSpan={personalDevLevelSubjects.length} 
                          className={cn(
                            "py-2.5 px-3 text-center bg-indigo-50/90 text-indigo-900 border-b border-indigo-200 font-black",
                            (autonomyCurricularSubjects.length > 0 || recursamientoSubjects.length > 0) ? "border-r-[3px] border-r-slate-300" : ""
                          )}
                        >
                          <div className="flex items-center justify-center gap-1.5">
                            <span className="tracking-wider">Desarrollo Personal</span>
                            <span className="text-[9px] bg-indigo-200/80 text-indigo-800 px-1.5 py-0.5 rounded-full font-bold ml-1">
                              {personalDevLevelSubjects.length}
                            </span>
                          </div>
                        </th>
                      )}

                      {/* Grupo: Autonomía Curricular */}
                      {autonomyCurricularSubjects.length > 0 && (
                        <th 
                          colSpan={autonomyCurricularSubjects.length} 
                          className={cn(
                            "py-2.5 px-3 text-center bg-amber-50/90 text-amber-900 border-b border-amber-200 font-black",
                            recursamientoSubjects.length > 0 ? "border-r-[3px] border-r-slate-300" : ""
                          )}
                        >
                          <div className="flex items-center justify-center gap-1.5">
                            <span className="tracking-wider">Autonomía Curricular</span>
                            <span className="text-[9px] bg-amber-200/80 text-amber-800 px-1.5 py-0.5 rounded-full font-bold ml-1">
                              {autonomyCurricularSubjects.length}
                            </span>
                          </div>
                        </th>
                      )}

                      {/* Grupo: Recursamiento */}
                      {recursamientoSubjects.length > 0 && (
                        <th 
                          colSpan={recursamientoSubjects.length} 
                          className="py-2.5 px-3 text-center bg-rose-50/90 text-rose-900 border-b border-rose-200 font-black"
                        >
                          <div className="flex items-center justify-center gap-1.5">
                            <span className="tracking-wider">Recursamiento</span>
                            <span className="text-[9px] bg-rose-200/80 text-rose-800 px-1.5 py-0.5 rounded-full font-bold ml-1">
                              {recursamientoSubjects.length}
                            </span>
                          </div>
                        </th>
                      )}
                    </tr>

                    {/* Subject Names Sub-Header Row */}
                    <tr className="text-[9px] font-black uppercase tracking-wider border-b border-slate-200">
                      {/* Pure Academic Subjects */}
                      {pureAcademicSubjects.length > 0 ? (
                        pureAcademicSubjects.map((subj, idx) => {
                          const isLast = idx === pureAcademicSubjects.length - 1;
                          const hasNextGroup = personalDevLevelSubjects.length > 0 || autonomyCurricularSubjects.length > 0 || recursamientoSubjects.length > 0;
                          const isColLocked = isSubjectLockedInPeriod(selectedBimestre, subj.id, subj.name);
                          return (
                            <th 
                              key={`th-pure-${subj.id || subj.name}`} 
                              className={cn(
                                "px-2 py-2.5 text-center min-w-[95px] max-w-[130px] whitespace-normal break-words leading-tight bg-blue-50/30 text-blue-950",
                                (isLast && hasNextGroup) ? "border-r-[3px] border-r-slate-300" : "border-r border-slate-200"
                              )} 
                              title={`Académica: ${subj.name}`}
                            >
                              <span className="block leading-tight">{subj.name}</span>
                              {isColLocked ? (
                                <span className="inline-flex items-center gap-1 text-[7.5px] font-black text-amber-800 bg-amber-100 border border-amber-300 rounded px-1.5 py-0.5 mt-1 tracking-wider">
                                  <Lock size={8} /> FINALIZADA
                                </span>
                              ) : isSecundariaOrPrepa ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleFinalize(subj);
                                  }}
                                  disabled={isLocking || isSaving}
                                  title={`Finalizar periodo para ${subj.name}`}
                                  className="inline-flex items-center gap-1 text-[7.5px] font-black text-blue-900 bg-blue-100/90 hover:bg-blue-200 border border-blue-300/80 rounded px-1.5 py-0.5 mt-1 tracking-wider cursor-pointer active:scale-95 transition-all shadow-2xs"
                                >
                                  <Lock size={8} /> FINALIZAR
                                </button>
                              ) : null}
                              {subj.linkedSubjectName && (
                                <span className="block text-[7px] text-blue-800 font-bold uppercase tracking-tighter mt-0.5">
                                  🔗 Suma a: {subj.linkedSubjectName}
                                </span>
                              )}
                              {subj.showInBoleta === false && (
                                <span className="block text-[6.5px] text-slate-500 font-bold uppercase tracking-tighter mt-0.5 bg-slate-100 rounded px-1 py-0.5 border border-slate-200">
                                  No sale en boleta
                                </span>
                              )}
                            </th>
                          );
                        })
                      ) : (personalDevLevelSubjects.length === 0 && autonomyCurricularSubjects.length === 0 && recursamientoSubjects.length === 0) ? (
                        <th className="px-3 py-2 text-center text-slate-400 italic text-[8px]">
                          -
                        </th>
                      ) : null}

                      {/* Desarrollo Personal Subjects */}
                      {personalDevLevelSubjects.length > 0 && (
                        personalDevLevelSubjects.map((subj, idx) => {
                          const isLast = idx === personalDevLevelSubjects.length - 1;
                          const hasNextGroup = autonomyCurricularSubjects.length > 0 || recursamientoSubjects.length > 0;
                          const isColLocked = isSubjectLockedInPeriod(selectedBimestre, subj.id, subj.name);
                          return (
                            <th 
                              key={`th-dev-${subj.id || subj.name}`} 
                              title={`Desarrollo Personal: ${subj.name}`}
                              className={cn(
                                "px-2 py-2.5 text-center min-w-[90px] max-w-[130px] whitespace-normal break-words leading-tight bg-indigo-50/70 text-indigo-900 font-black",
                                (isLast && hasNextGroup) ? "border-r-[3px] border-r-slate-300" : (isLast ? "" : "border-r border-indigo-200/70")
                              )}
                            >
                              <span className="block leading-tight">{subj.name}</span>
                              {isColLocked ? (
                                <span className="inline-flex items-center gap-1 text-[7.5px] font-black text-amber-800 bg-amber-100 border border-amber-300 rounded px-1.5 py-0.5 mt-1 tracking-wider">
                                  <Lock size={8} /> FINALIZADA
                                </span>
                              ) : isSecundariaOrPrepa ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleFinalize(subj);
                                  }}
                                  disabled={isLocking || isSaving}
                                  title={`Finalizar periodo para ${subj.name}`}
                                  className="inline-flex items-center gap-1 text-[7.5px] font-black text-blue-900 bg-blue-100/90 hover:bg-blue-200 border border-blue-300/80 rounded px-1.5 py-0.5 mt-1 tracking-wider cursor-pointer active:scale-95 transition-all shadow-2xs"
                                >
                                  <Lock size={8} /> FINALIZAR
                                </button>
                              ) : null}
                              {subj.linkedSubjectName && (
                                <span className="block text-[7px] text-blue-800 font-bold uppercase tracking-tighter mt-0.5">
                                  🔗 Suma a: {subj.linkedSubjectName}
                                </span>
                              )}
                              {subj.showInBoleta === false && (
                                <span className="block text-[6.5px] text-slate-500 font-bold uppercase tracking-tighter mt-0.5 bg-slate-100 rounded px-1 py-0.5 border border-slate-200">
                                  No sale en boleta
                                </span>
                              )}
                            </th>
                          );
                        })
                      )}

                      {/* Autonomía Curricular Subjects */}
                      {autonomyCurricularSubjects.length > 0 && (
                        autonomyCurricularSubjects.map((subj, idx) => {
                          const isLast = idx === autonomyCurricularSubjects.length - 1;
                          const hasNextGroup = recursamientoSubjects.length > 0;
                          const isColLocked = isSubjectLockedInPeriod(selectedBimestre, subj.id, subj.name);
                          return (
                            <th 
                              key={`th-auto-${subj.id || subj.name}`} 
                              className={cn(
                                "px-2 py-2.5 text-center min-w-[95px] max-w-[130px] whitespace-normal break-words leading-tight bg-amber-50/60 text-amber-950 font-black",
                                (isLast && hasNextGroup) ? "border-r-[3px] border-r-slate-300" : (isLast ? "" : "border-r border-amber-200/70")
                              )} 
                              title={`Autonomía Curricular: ${subj.name}${subj.linkedSubjectName ? ` (Suma al promedio de: ${subj.linkedSubjectName})` : ''}`}
                            >
                              <span className="block leading-tight">{subj.name}</span>
                              {isColLocked ? (
                                <span className="inline-flex items-center gap-1 text-[7.5px] font-black text-amber-800 bg-amber-100 border border-amber-300 rounded px-1.5 py-0.5 mt-1 tracking-wider">
                                  <Lock size={8} /> FINALIZADA
                                </span>
                              ) : isSecundariaOrPrepa ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleFinalize(subj);
                                  }}
                                  disabled={isLocking || isSaving}
                                  title={`Finalizar periodo para ${subj.name}`}
                                  className="inline-flex items-center gap-1 text-[7.5px] font-black text-blue-900 bg-blue-100/90 hover:bg-blue-200 border border-blue-300/80 rounded px-1.5 py-0.5 mt-1 tracking-wider cursor-pointer active:scale-95 transition-all shadow-2xs"
                                >
                                  <Lock size={8} /> FINALIZAR
                                </button>
                              ) : null}
                              {subj.linkedSubjectName && (
                                <span className="block text-[7px] text-amber-700 font-bold uppercase tracking-tighter mt-0.5">
                                  🔗 Suma a: {subj.linkedSubjectName}
                                </span>
                              )}
                              {subj.showInBoleta === false && (
                                <span className="block text-[6.5px] text-slate-500 font-bold uppercase tracking-tighter mt-0.5 bg-slate-100 rounded px-1 py-0.5 border border-slate-200">
                                  No sale en boleta
                                </span>
                              )}
                            </th>
                          );
                        })
                      )}

                      {/* Recursamiento Subjects */}
                      {recursamientoSubjects.length > 0 && (
                        recursamientoSubjects.map((subj, idx) => {
                          const isLast = idx === recursamientoSubjects.length - 1;
                          const isColLocked = isSubjectLockedInPeriod(selectedBimestre, subj.id, subj.name);
                          return (
                            <th 
                              key={`th-rec-${subj.id || subj.name}`} 
                              title={`Recursamiento: ${subj.name}`}
                              className={cn(
                                "px-2 py-2.5 text-center min-w-[95px] max-w-[130px] whitespace-normal break-words leading-tight bg-rose-50/60 text-rose-950 font-black",
                                isLast ? "" : "border-r border-rose-200/70"
                              )}
                            >
                              <span className="block leading-tight">{subj.name}</span>
                              {isColLocked ? (
                                <span className="inline-flex items-center gap-1 text-[7.5px] font-black text-amber-800 bg-amber-100 border border-amber-300 rounded px-1.5 py-0.5 mt-1 tracking-wider">
                                  <Lock size={8} /> FINALIZADA
                                </span>
                              ) : isSecundariaOrPrepa ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleFinalize(subj);
                                  }}
                                  disabled={isLocking || isSaving}
                                  title={`Finalizar periodo para ${subj.name}`}
                                  className="inline-flex items-center gap-1 text-[7.5px] font-black text-blue-900 bg-blue-100/90 hover:bg-blue-200 border border-blue-300/80 rounded px-1.5 py-0.5 mt-1 tracking-wider cursor-pointer active:scale-95 transition-all shadow-2xs"
                                >
                                  <Lock size={8} /> FINALIZAR
                                </button>
                              ) : null}
                              {subj.linkedSubjectName && (
                                <span className="block text-[7px] text-blue-800 font-bold uppercase tracking-tighter mt-0.5">
                                  🔗 Suma a: {subj.linkedSubjectName}
                                </span>
                              )}
                              {subj.showInBoleta === false && (
                                <span className="block text-[6.5px] text-slate-500 font-bold uppercase tracking-tighter mt-0.5 bg-slate-100 rounded px-1 py-0.5 border border-slate-200">
                                  No sale en boleta
                                </span>
                              )}
                            </th>
                          );
                        })
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {filteredStudents.map((student) => {
                      const studentGrade = grades[student.id] || {
                        subjects: {},
                        conduct: '',
                        uniform: '',
                        attendance: '',
                        tasksNotDone: '',
                        tardies: '',
                        cleanliness: ''
                      };

                      return (
                        <tr key={student.id} className="hover:bg-slate-50/80 transition-colors group">
                          <td className="px-4 py-2 sticky left-0 bg-white z-10 border-r-[3px] border-r-slate-300 shadow-[2px_0_4px_rgba(0,0,0,0.03)] backdrop-blur-sm group-hover:bg-slate-50/80">
                            <div className="flex items-center gap-3">
                              {student.photoUrl ? (
                                <img 
                                  src={student.photoUrl} 
                                  alt="Avatar" 
                                  className="w-7 h-7 rounded object-cover border border-slate-200 shadow-sm shrink-0"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <div className="w-7 h-7 rounded bg-slate-950 text-white flex items-center justify-center font-black text-[10px] shadow-sm shrink-0">
                                  {student.name.charAt(0)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-[10px] font-black text-slate-900 truncate tracking-tight uppercase leading-none">{[student.lastName, student.motherLastName].filter(Boolean).join(' ')}</p>
                                <p className="text-[9px] font-black text-slate-900 truncate uppercase mt-0.5">{student.name}</p>
                              </div>
                            </div>
                          </td>

                          {/* Pure Academic Inputs */}
                          {pureAcademicSubjects.length > 0 ? (
                            pureAcademicSubjects.map((subj, idx) => {
                              const isLast = idx === pureAcademicSubjects.length - 1;
                              const hasNextGroup = personalDevLevelSubjects.length > 0 || autonomyCurricularSubjects.length > 0 || recursamientoSubjects.length > 0;
                              const isEnrolled = isStudentEnrolledInSubject(subj, student.id, student.grade);

                              if (!isEnrolled) {
                                return (
                                  <td 
                                    key={`td-pure-${subj.id || subj.name}`} 
                                    className={cn(
                                      "px-1 py-1.5 bg-slate-50/50 text-center select-none",
                                      (isLast && hasNextGroup) ? "border-r-[3px] border-r-slate-300" : "border-r border-slate-100"
                                    )}
                                    title="No inscrito en esta TAE"
                                  >
                                    <span className="text-slate-300 font-bold text-xs">—</span>
                                  </td>
                                );
                              }

                              const isAttendanceTracker = isAttendanceTrackingSubject(subj);
                              const autoAbsenceCount = isAttendanceTracker ? getStudentAbsenceCount(student.id, selectedBimestre) : null;
                              const rawVal = isAttendanceTracker
                                ? (autoAbsenceCount !== null ? String(autoAbsenceCount) : (studentGrade.attendance !== undefined && studentGrade.attendance !== '' ? String(studentGrade.attendance) : (studentGrade.subjects?.[subj.name] ?? '')))
                                : (studentGrade.subjects?.[subj.name] ?? '');
                              return (
                                <td 
                                  key={`td-pure-${subj.id || subj.name}`} 
                                  className={cn(
                                    "px-1 py-1.5 bg-blue-50/5",
                                    (isLast && hasNextGroup) ? "border-r-[3px] border-r-slate-300" : "border-r border-slate-100"
                                  )}
                                >
                                  {(() => {
                                    const isColLocked = isSubjectLockedInPeriod(selectedBimestre, subj.id, subj.name);
                                    return gradingScale === 'letters' ? (
                                      <select
                                        disabled={isColLocked && !canBypassLock}
                                        value={rawVal}
                                        onChange={(e) => handleGradeChange(student.id, subj.name, e.target.value, true)}
                                        onFocus={() => { activeInputKeyRef.current = `subj::${student.id}::${subj.name}`; }}
                                        onBlur={() => handleGradeBlur(student.id, subj.name, true)}
                                        className={cn(
                                          "w-full rounded px-1 py-1.5 text-center text-[10px] font-black outline-none transition-all cursor-pointer border",
                                          rawVal === 'A' ? "bg-emerald-50 text-emerald-800 border-emerald-300 font-black" :
                                          rawVal === 'E' || rawVal === 'B' ? "bg-blue-50 text-blue-800 border-blue-300 font-black" :
                                          rawVal === 'ED' || rawVal === 'C' ? "bg-amber-50 text-amber-800 border-amber-300 font-black" :
                                          rawVal === 'RA' || rawVal === 'D' ? "bg-rose-50 text-rose-800 border-rose-300 font-black" :
                                          "bg-slate-50 text-slate-400 border-transparent focus:bg-white focus:border-blue-400"
                                        )}
                                      >
                                        <option value="">-</option>
                                        <option value="A">A - Avanzado</option>
                                        <option value="E">E - Esperado</option>
                                        <option value="ED">ED - En Desarrollo</option>
                                        <option value="RA">RA - Requiere Apoyo</option>
                                      </select>
                                    ) : (
                                      <input
                                        type="text"
                                        inputMode={gradingScale === 'numeric_100' ? "numeric" : "decimal"}
                                        disabled={isColLocked && !canBypassLock}
                                        value={rawVal}
                                        onChange={(e) => handleGradeChange(student.id, subj.name, e.target.value, true)}
                                        onFocus={() => { activeInputKeyRef.current = `subj::${student.id}::${subj.name}`; }}
                                        onBlur={() => handleGradeBlur(student.id, subj.name, true)}
                                        className="w-full bg-slate-50 border border-transparent rounded px-1 py-2 text-center text-[10px] font-black text-slate-950 focus:bg-white focus:border-blue-400 outline-none disabled:opacity-30 transition-all tabular-nums italic"
                                        placeholder={gradingScale === 'numeric_100' ? "0-100" : "-"}
                                      />
                                    );
                                  })()}
                                </td>
                              );
                            })
                          ) : (personalDevLevelSubjects.length === 0 && autonomyCurricularSubjects.length === 0 && recursamientoSubjects.length === 0) ? (
                            <td className="px-1 py-1.5 text-center text-slate-300 text-[10px] italic">
                              -
                            </td>
                          ) : null}

                          {/* Desarrollo Personal Inputs */}
                          {personalDevLevelSubjects.length > 0 && (
                            personalDevLevelSubjects.map((subj, idx) => {
                              const isLast = idx === personalDevLevelSubjects.length - 1;
                              const hasNextGroup = autonomyCurricularSubjects.length > 0 || recursamientoSubjects.length > 0;
                              const isAttendanceTracker = isAttendanceTrackingSubject(subj);
                              const autoAbsenceCount = isAttendanceTracker ? getStudentAbsenceCount(student.id, selectedBimestre) : null;

                              const norm = subj.name.toLowerCase().trim();
                              const legacyField = (
                                norm === 'conducta' ? 'conduct' :
                                norm === 'uniforme' ? 'uniform' :
                                norm === 'faltas' || norm === 'falta' || norm === 'inasistencia' || norm === 'inasistencias' ? 'attendance' :
                                norm === 'tareas' || norm === 'tareas no realizadas' ? 'tasksNotDone' :
                                norm === 'retardo' || norm === 'retardos' ? 'tardies' :
                                norm === 'aseo' ? 'cleanliness' : null
                              ) as keyof StudentGrade | null;

                              const rawDevVal = isAttendanceTracker
                                ? (autoAbsenceCount !== null 
                                    ? autoAbsenceCount 
                                    : (studentGrade.attendance !== undefined && studentGrade.attendance !== '' 
                                        ? studentGrade.attendance 
                                        : (studentGrade.subjects?.[subj.name] ?? '')))
                                : (studentGrade.subjects?.[subj.name] ?? (legacyField ? studentGrade[legacyField] : '') ?? '');

                              const gradeVal = (!isAttendanceTracker && (rawDevVal === 0 || rawDevVal === '0' || (!isNaN(parseFloat(String(rawDevVal))) && parseFloat(String(rawDevVal)) < 1)))
                                ? ''
                                : (rawDevVal ?? '');

                              return (
                                <td 
                                  key={`td-dev-${subj.id || subj.name}`} 
                                  className={cn(
                                    "px-1 py-1.5 bg-indigo-50/15",
                                    (isLast && hasNextGroup) ? "border-r-[3px] border-r-slate-300" : (isLast ? "" : "border-r border-indigo-100/70")
                                  )}
                                >
                                  {(() => {
                                    const isColLocked = isSubjectLockedInPeriod(selectedBimestre, subj.id, subj.name);
                                    return isAttendanceTracker ? (
                                      <input
                                        type="text"
                                        inputMode="numeric"
                                        disabled={isColLocked && !canBypassLock}
                                        value={gradeVal}
                                        onChange={(e) => {
                                          handleGradeChange(student.id, subj.name, e.target.value, true);
                                          handleGradeChange(student.id, 'attendance', e.target.value, false);
                                        }}
                                        onFocus={() => { activeInputKeyRef.current = `subj::${student.id}::${subj.name}`; }}
                                        onBlur={() => {
                                          handleGradeBlur(student.id, subj.name, true);
                                          handleGradeBlur(student.id, 'attendance', false);
                                        }}
                                        className="w-full bg-indigo-50/30 border border-transparent rounded px-1 py-2 text-center text-[10px] font-black text-indigo-950 focus:bg-white focus:border-indigo-400 outline-none transition-all tabular-nums"
                                        placeholder="—"
                                      />
                                    ) : gradingScale === 'letters' ? (
                                      <select
                                        disabled={isColLocked && !canBypassLock}
                                        value={gradeVal}
                                        onChange={(e) => {
                                          handleGradeChange(student.id, subj.name, e.target.value, true);
                                          if (legacyField) {
                                            handleGradeChange(student.id, legacyField, e.target.value, false);
                                          }
                                        }}
                                        onFocus={() => { activeInputKeyRef.current = `subj::${student.id}::${subj.name}`; }}
                                        onBlur={() => {
                                          handleGradeBlur(student.id, subj.name, true);
                                          if (legacyField) {
                                            handleGradeBlur(student.id, legacyField, false);
                                          }
                                        }}
                                        className={cn(
                                          "w-full rounded px-1 py-1.5 text-center text-[10px] font-black outline-none transition-all cursor-pointer border",
                                          gradeVal === 'A' ? "bg-emerald-50 text-emerald-800 border-emerald-300 font-black" :
                                          gradeVal === 'E' || gradeVal === 'B' ? "bg-blue-50 text-blue-800 border-blue-300 font-black" :
                                          gradeVal === 'ED' || gradeVal === 'C' ? "bg-amber-50 text-amber-800 border-amber-300 font-black" :
                                          gradeVal === 'RA' || gradeVal === 'D' ? "bg-rose-50 text-rose-800 border-rose-300 font-black" :
                                          "bg-indigo-50/30 text-indigo-400 border-transparent focus:bg-white focus:border-indigo-400"
                                        )}
                                      >
                                        <option value="">-</option>
                                        <option value="A">A - Avanzado</option>
                                        <option value="E">E - Esperado</option>
                                        <option value="ED">ED - En Desarrollo</option>
                                        <option value="RA">RA - Requiere Apoyo</option>
                                      </select>
                                    ) : (
                                      <input
                                        type="text"
                                        inputMode={gradingScale === 'numeric_100' ? "numeric" : "decimal"}
                                        disabled={isColLocked && !canBypassLock}
                                        value={gradeVal}
                                        onChange={(e) => {
                                          handleGradeChange(student.id, subj.name, e.target.value, true);
                                          if (legacyField) {
                                            handleGradeChange(student.id, legacyField, e.target.value, false);
                                          }
                                        }}
                                        onFocus={() => { activeInputKeyRef.current = `subj::${student.id}::${subj.name}`; }}
                                        onBlur={() => {
                                          handleGradeBlur(student.id, subj.name, true);
                                          if (legacyField) {
                                            handleGradeBlur(student.id, legacyField, false);
                                          }
                                        }}
                                        className="w-full bg-indigo-50/30 border border-transparent rounded px-1 py-2 text-center text-[10px] font-black text-indigo-950 focus:bg-white focus:border-indigo-400 outline-none transition-all italic tabular-nums"
                                        placeholder="—"
                                      />
                                    );
                                  })()}
                                </td>
                              );
                            })
                          )}

                          {/* Autonomía Curricular Inputs */}
                          {autonomyCurricularSubjects.length > 0 && (
                            autonomyCurricularSubjects.map((subj, idx) => {
                              const isLast = idx === autonomyCurricularSubjects.length - 1;
                              const hasNextGroup = recursamientoSubjects.length > 0;
                              const isEnrolled = isStudentEnrolledInSubject(subj, student.id, student.grade);

                              if (!isEnrolled) {
                                return (
                                  <td 
                                    key={`td-auto-${subj.id || subj.name}`} 
                                    className={cn(
                                      "px-1 py-1.5 bg-slate-50/50 text-center select-none",
                                      (isLast && hasNextGroup) ? "border-r-[3px] border-r-slate-300" : (isLast ? "" : "border-r border-amber-100/70")
                                    )}
                                    title="No inscrito en esta TAE"
                                  >
                                    <span className="text-slate-300 font-bold text-xs">—</span>
                                  </td>
                                );
                              }

                              const rawVal = studentGrade.subjects?.[subj.name] ?? '';
                              return (
                                <td 
                                  key={`td-auto-${subj.id || subj.name}`} 
                                  className={cn(
                                    "px-1 py-1.5 bg-amber-50/20",
                                    (isLast && hasNextGroup) ? "border-r-[3px] border-r-slate-300" : (isLast ? "" : "border-r border-amber-100/70")
                                  )}
                                >
                                  {(() => {
                                    const isColLocked = isSubjectLockedInPeriod(selectedBimestre, subj.id, subj.name);
                                    return gradingScale === 'letters' ? (
                                      <select
                                        disabled={isColLocked && !canBypassLock}
                                        value={rawVal}
                                        onChange={(e) => handleGradeChange(student.id, subj.name, e.target.value, true)}
                                        onFocus={() => { activeInputKeyRef.current = `subj::${student.id}::${subj.name}`; }}
                                        onBlur={() => handleGradeBlur(student.id, subj.name, true)}
                                        className={cn(
                                          "w-full rounded px-1 py-1.5 text-center text-[10px] font-black outline-none transition-all cursor-pointer border",
                                          rawVal === 'A' ? "bg-emerald-50 text-emerald-800 border-emerald-300 font-black" :
                                          rawVal === 'E' || rawVal === 'B' ? "bg-blue-50 text-blue-800 border-blue-300 font-black" :
                                          rawVal === 'ED' || rawVal === 'C' ? "bg-amber-50 text-amber-800 border-amber-300 font-black" :
                                          rawVal === 'RA' || rawVal === 'D' ? "bg-rose-50 text-rose-800 border-rose-300 font-black" :
                                          "bg-amber-50/40 text-amber-400 border-transparent focus:bg-white focus:border-amber-400"
                                        )}
                                      >
                                        <option value="">-</option>
                                        <option value="A">A - Avanzado</option>
                                        <option value="E">E - Esperado</option>
                                        <option value="ED">ED - En Desarrollo</option>
                                        <option value="RA">RA - Requiere Apoyo</option>
                                      </select>
                                    ) : (
                                      <input
                                        type="text"
                                        inputMode={gradingScale === 'numeric_100' ? "numeric" : "decimal"}
                                        disabled={isColLocked && !canBypassLock}
                                        value={rawVal}
                                        onChange={(e) => handleGradeChange(student.id, subj.name, e.target.value, true)}
                                        onFocus={() => { activeInputKeyRef.current = `subj::${student.id}::${subj.name}`; }}
                                        onBlur={() => handleGradeBlur(student.id, subj.name, true)}
                                        className="w-full bg-amber-50/40 border border-transparent rounded px-1 py-2 text-center text-[10px] font-black text-amber-950 focus:bg-white focus:border-amber-400 outline-none disabled:opacity-30 transition-all tabular-nums italic"
                                        placeholder={gradingScale === 'numeric_100' ? "0-100" : "-"}
                                      />
                                    );
                                  })()}
                                </td>
                              );
                            })
                          )}

                          {/* Recursamiento Inputs */}
                          {recursamientoSubjects.length > 0 && (
                            recursamientoSubjects.map((subj, idx) => {
                              const isLast = idx === recursamientoSubjects.length - 1;
                              const isEnrolled = isStudentEnrolledInSubject(subj, student.id, student.grade);

                              if (!isEnrolled) {
                                return (
                                  <td 
                                    key={`td-rec-${subj.id || subj.name}`} 
                                    className={cn(
                                      "px-1 py-1.5 bg-slate-50/50 text-center select-none",
                                      isLast ? "" : "border-r border-rose-100/70"
                                    )}
                                    title="No inscrito en esta TAE"
                                  >
                                    <span className="text-slate-300 font-bold text-xs">—</span>
                                  </td>
                                );
                              }

                              const rawVal = studentGrade.subjects?.[subj.name] ?? '';
                              return (
                                <td 
                                  key={`td-rec-${subj.id || subj.name}`} 
                                  className={cn(
                                    "px-1 py-1.5 bg-rose-50/20",
                                    isLast ? "" : "border-r border-rose-100/70"
                                  )}
                                >
                                  {(() => {
                                    const isColLocked = isSubjectLockedInPeriod(selectedBimestre, subj.id, subj.name);
                                    return gradingScale === 'letters' ? (
                                      <select
                                        disabled={isColLocked && !canBypassLock}
                                        value={rawVal}
                                        onChange={(e) => handleGradeChange(student.id, subj.name, e.target.value, true)}
                                        onFocus={() => { activeInputKeyRef.current = `subj::${student.id}::${subj.name}`; }}
                                        onBlur={() => handleGradeBlur(student.id, subj.name, true)}
                                        className={cn(
                                          "w-full rounded px-1 py-1.5 text-center text-[10px] font-black outline-none transition-all cursor-pointer border",
                                          rawVal === 'A' ? "bg-emerald-50 text-emerald-800 border-emerald-300 font-black" :
                                          rawVal === 'E' || rawVal === 'B' ? "bg-blue-50 text-blue-800 border-blue-300 font-black" :
                                          rawVal === 'ED' || rawVal === 'C' ? "bg-amber-50 text-amber-800 border-amber-300 font-black" :
                                          rawVal === 'RA' || rawVal === 'D' ? "bg-rose-50 text-rose-800 border-rose-300 font-black" :
                                          "bg-rose-50/40 text-rose-400 border-transparent focus:bg-white focus:border-rose-400"
                                        )}
                                      >
                                        <option value="">-</option>
                                        <option value="A">A - Avanzado</option>
                                        <option value="E">E - Esperado</option>
                                        <option value="ED">ED - En Desarrollo</option>
                                        <option value="RA">RA - Requiere Apoyo</option>
                                      </select>
                                    ) : (
                                      <input
                                        type="text"
                                        inputMode={gradingScale === 'numeric_100' ? "numeric" : "decimal"}
                                        disabled={isColLocked && !canBypassLock}
                                        value={rawVal}
                                        onChange={(e) => handleGradeChange(student.id, subj.name, e.target.value, true)}
                                        onFocus={() => { activeInputKeyRef.current = `subj::${student.id}::${subj.name}`; }}
                                        onBlur={() => handleGradeBlur(student.id, subj.name, true)}
                                        className="w-full bg-rose-50/40 border border-transparent rounded px-1 py-2 text-center text-[10px] font-black text-rose-950 focus:bg-white focus:border-rose-400 outline-none disabled:opacity-30 transition-all tabular-nums italic"
                                        placeholder={gradingScale === 'numeric_100' ? "0-100" : "-"}
                                      />
                                    );
                                  })()}
                                </td>
                              );
                            })
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          </>
          )}
        </div>
      ) : activeTab === 'observations' ? (
        <div className="space-y-4">
          {/* Observaciones Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-2.5 rounded-2xl border border-slate-200 shadow-xs">
            <div className="flex flex-wrap items-center gap-2">
              {/* Period Selector */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest mx-2">
                  {evalConfig.periodType}:
                </span>
                {Array.from({ length: evalConfig.periodCount }, (_, i) => (i + 1) as Bimestre).map((b) => {
                  const stats = periodStatsMap[b] || { percentage: 0, filledSlots: 0, totalExpectedSlots: 0 };
                  const isLocked = !!lockedPeriods[b];
                  const periodLabel = evalConfig.periodNames?.[b - 1] || `${evalConfig.periodType} ${b}`;
                  return (
                    <div key={b} className="relative group/period flex items-center">
                      <button
                        type="button"
                        title={`${periodLabel}: ${stats.percentage}% capturado (${stats.filledSlots}/${stats.totalExpectedSlots})${isLocked ? ' • Bloqueado' : ''}`}
                        onClick={() => {
                          hasManuallySelectedPeriodRef.current = true;
                          setSelectedBimestre(b);
                        }}
                        className={cn(
                          "px-2.5 h-7 rounded-lg font-black text-[10px] transition-all flex items-center justify-center gap-1 cursor-pointer",
                          isLocked
                            ? (selectedBimestre === b 
                                ? "bg-emerald-800 text-white shadow-sm ring-2 ring-emerald-400 ring-offset-1" 
                                : "bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs")
                            : (selectedBimestre === b 
                                ? "bg-slate-900 text-white shadow-xs" 
                                : "text-slate-600 hover:bg-white hover:text-slate-900")
                        )}
                      >
                        <span>{evalConfig.periodType.charAt(0)}{b}</span>
                        {isLocked && <Lock size={9} className="text-emerald-100 shrink-0" />}
                      </button>

                      {/* Floating tooltip on hover */}
                      <div className="pointer-events-none absolute -bottom-9 left-1/2 -translate-x-1/2 z-40 opacity-0 group-hover/period:opacity-100 transition-opacity duration-150 delay-75">
                        <div className="bg-slate-950 text-white text-[9px] font-bold px-2.5 py-1 rounded-md shadow-lg whitespace-nowrap flex items-center gap-1.5 border border-slate-700/80">
                          <span className="text-slate-300">{evalConfig.periodType.charAt(0)}{b}:</span>
                          <span className={cn(
                            "font-black",
                            stats.percentage === 100 ? "text-emerald-400" : stats.percentage > 0 ? "text-amber-300" : "text-slate-400"
                          )}>
                            {stats.percentage}%
                          </span>
                          <span className="text-[8px] text-slate-400 font-normal">({stats.filledSlots}/{stats.totalExpectedSlots})</span>
                          {isLocked && (
                            <span className="inline-flex items-center gap-0.5 text-[8px] font-black uppercase text-emerald-400 bg-emerald-950/80 px-1 py-0.2 rounded border border-emerald-800">
                              <Lock size={7} /> Bloqueado
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* View Mode Switcher */}
              <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setObservationsViewMode('bySubject')}
                  className={cn(
                    "px-3 py-1 rounded-lg text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer",
                    observationsViewMode === 'bySubject'
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-900"
                  )}
                >
                  <BookOpen size={13} className={observationsViewMode === 'bySubject' ? "text-blue-600" : "text-slate-400"} />
                  <span>Por Materia</span>
                </button>
                <button
                  type="button"
                  onClick={() => setObservationsViewMode('byStudent')}
                  className={cn(
                    "px-3 py-1 rounded-lg text-xs font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer",
                    observationsViewMode === 'byStudent'
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-500 hover:text-slate-900"
                  )}
                >
                  <Users size={13} className={observationsViewMode === 'byStudent' ? "text-blue-600" : "text-slate-400"} />
                  <span>Por Alumno</span>
                </button>
              </div>
            </div>

            {/* Right: Search + Action */}
            <div className="flex items-center gap-2">
              <div className="relative w-full sm:w-56">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={13} />
                <input
                  placeholder="Buscar alumno..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold w-full outline-none focus:bg-white focus:ring-1 focus:ring-slate-900 transition-all"
                />
              </div>

              <button
                type="button"
                onClick={() => handleDownloadGradesListPdf(true)}
                disabled={isDownloadingGradesPdf}
                className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-sm flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                title="Descargar lista con observaciones en PDF"
              >
                {isDownloadingGradesPdf ? (
                  <div className="w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                ) : (
                  <FileDown size={13} />
                )}
                <span>Descargar PDF</span>
              </button>

              {hasPermission('grading', 'manage') && (
                <button
                  type="button"
                  onClick={handleSaveObservations}
                  disabled={isSaving || (isBimestreLocked && !canBypassLock)}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-sm flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                >
                  {isSaving ? (
                    <div className="w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Save size={13} />
                  )}
                  <span>Guardar</span>
                </button>
              )}
            </div>
          </div>

          {pureAcademicSubjects.length === 0 ? (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center shadow-xs">
              <AlertCircle className="mx-auto text-amber-500 mb-2" size={32} />
              <h3 className="text-sm font-black text-amber-900 uppercase">Sin materias académicas asignadas</h3>
              <p className="text-xs text-amber-700 mt-1 max-w-md mx-auto font-medium">
                No hay materias con categoría "Académica" asignadas a este grupo. Las observaciones por periodo aplican únicamente sobre las materias académicas.
              </p>
            </div>
          ) : observationsViewMode === 'bySubject' ? (
            /* ========================================================
               VISTA: POR MATERIA (PESTAÑAS DE MATERIA + LISTA COMPACTA DE ALUMNOS)
               ======================================================== */
            <div className="space-y-4">
              {/* Subject Tabs */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
                {pureAcademicSubjects.map(subj => {
                  const isSelected = selectedObsSubject?.id === subj.id;
                  const enrolledStudents = students.filter(st => isStudentEnrolledInSubject(subj, st.id, st.grade));
                  const filledCount = enrolledStudents.filter(st => {
                    const obs = grades[st.id]?.subjectObservations?.[subj.name] || grades[st.id]?.observations?.[subj.name];
                    return obs && obs.trim().length > 0;
                  }).length;
                  return (
                    <button
                      key={subj.id}
                      type="button"
                      onClick={() => setSelectedObsSubjectId(subj.id)}
                      className={cn(
                        "px-3.5 py-2 rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 shrink-0 cursor-pointer",
                        isSelected
                          ? "bg-slate-900 text-white shadow-sm"
                          : "bg-white text-slate-700 hover:bg-slate-100 border border-slate-200"
                      )}
                    >
                      <BookOpen size={13} className={isSelected ? "text-blue-300" : "text-slate-400"} />
                      <span>{subj.name}</span>
                      <span className={cn(
                        "text-[9px] px-1.5 py-0.2 rounded-full font-bold",
                        isSelected ? "bg-slate-700 text-slate-200" : "bg-slate-100 text-slate-600"
                      )}>
                        {filledCount}/{enrolledStudents.length}
                      </span>
                    </button>
                  );
                })}
              </div>

              {selectedObsSubject && (
                <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3">
                  {/* Subject Header */}
                  <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                        {selectedObsSubject.name}
                      </h3>
                      <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                        {activeLevel}
                      </span>
                    </div>
                    <span className="text-[11px] text-slate-400 font-bold">
                      {obsFilteredStudents.length} {obsFilteredStudents.length === 1 ? 'alumno' : 'alumnos'}
                    </span>
                  </div>

                  {/* Student Rows List - Compact */}
                  <div className="space-y-2">
                    {obsFilteredStudents.map((student, idx) => {
                      const obs = grades[student.id]?.subjectObservations?.[selectedObsSubject.name] || grades[student.id]?.observations?.[selectedObsSubject.name] || '';
                      const charCount = obs.length;
                      const isLong = charCount > 240;
                      const hasObs = obs.trim().length > 0;

                      return (
                        <div
                          key={student.id}
                          className={cn(
                            "py-2 px-3 rounded-xl border transition-all flex flex-col md:flex-row gap-2.5 md:items-center",
                            hasObs 
                              ? "bg-white border-slate-200 hover:border-slate-300 shadow-2xs" 
                              : "bg-slate-50/70 border-slate-200"
                          )}
                        >
                          {/* Student Name & Status */}
                          <div className="w-full md:w-64 shrink-0 flex items-center justify-between md:justify-start gap-2">
                            <span className="text-[10px] font-black text-slate-400 w-5 shrink-0 text-center">
                              {idx + 1}
                            </span>
                            <span className="text-xs font-black uppercase text-slate-900 truncate">
                              {student.lastName} {student.name}
                            </span>
                            <span className={cn(
                              "text-[8px] font-black uppercase px-2 py-0.5 rounded shrink-0 md:ml-auto inline-flex items-center gap-1",
                              hasObs ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-700 border border-amber-200"
                            )}>
                              {hasObs ? <Check size={9} strokeWidth={3} /> : <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />}
                              {hasObs ? 'Listo' : 'Pendiente'}
                            </span>
                          </div>

                          {/* Textarea Column */}
                          <div className="w-full flex-1 flex items-center gap-2">
                            <textarea
                              value={obs}
                              onChange={(e) => handleObservationChange(student.id, selectedObsSubject.name, e.target.value)}
                              onFocus={() => { activeInputKeyRef.current = `obs::${student.id}::${selectedObsSubject.name}`; }}
                              onBlur={() => handleObservationBlur(student.id, selectedObsSubject.name)}
                              disabled={isCurrentObsSubjectLocked && !canBypassLock}
                              placeholder={`Escribir observación manual para ${student.name}...`}
                              rows={1}
                              maxLength={240}
                              className="w-full text-xs py-1.5 px-3 bg-white border border-slate-200 rounded-lg outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 text-slate-800 leading-normal transition-all placeholder:text-slate-300 resize-y min-h-[36px] disabled:bg-slate-100 disabled:cursor-not-allowed"
                            />

                            <span className={cn("text-[9px] font-bold shrink-0 tabular-nums w-14 text-right", isLong ? "text-amber-600 font-black" : "text-slate-400")}>
                              {charCount}/240
                            </span>
                          </div>
                        </div>
                      );
                    })}

                    {obsFilteredStudents.length === 0 && (
                      <div className="py-12 text-center text-slate-400 text-xs italic">
                        Sin alumnos que coincidan con la búsqueda
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* ========================================================
               VISTA: POR ALUMNO (CARDS POR ALUMNO CON TODAS SUS MATERIAS)
               ======================================================== */
            <div className="space-y-4">
              {filteredStudents.map(student => {
                const studentGrade = grades[student.id];
                const studentObs = studentGrade?.subjectObservations || studentGrade?.observations || {};
                const studentPureAcademicSubjects = pureAcademicSubjects.filter(s => isStudentEnrolledInSubject(s, student.id, student.grade));
                
                const completedCount = studentPureAcademicSubjects.filter(s => {
                  const o = studentObs[s.name];
                  return o && o.trim().length > 0;
                }).length;
                const isAllCompleted = completedCount > 0 && completedCount === studentPureAcademicSubjects.length;

                return (
                  <div
                    key={student.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 shadow-xs space-y-3"
                  >
                    {/* Student Card Header */}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
                      <div>
                        <h4 className="text-sm font-black uppercase text-slate-900">
                          {student.lastName} {student.name}
                        </h4>
                        <p className="text-[11px] text-slate-500 font-medium">
                          {student.grade || ''} {student.group || ''} • {activeLevel}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <span className={cn(
                          "text-[10px] font-black uppercase px-2.5 py-1 rounded-full",
                          isAllCompleted 
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200" 
                            : "bg-blue-50 text-blue-700 border border-blue-200"
                        )}>
                          {completedCount} de {studentPureAcademicSubjects.length} materias completadas
                        </span>
                      </div>
                    </div>

                    {/* Academic Subjects Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                      {studentPureAcademicSubjects.map(subj => {
                        const obs = studentObs[subj.name] || '';
                        const charCount = obs.length;
                        const isLong = charCount > 240;

                        return (
                          <div 
                            key={subj.id}
                            className="bg-slate-50/70 border border-slate-200 rounded-xl p-3 space-y-1.5"
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-black text-slate-800 uppercase tracking-tight">
                                {subj.name}
                              </span>
                              <span className={cn("text-[9px] font-bold", isLong ? "text-amber-600 font-black" : "text-slate-400")}>
                                {charCount} / 240
                              </span>
                            </div>

                            <textarea
                              value={obs}
                              onChange={(e) => handleObservationChange(student.id, subj.name, e.target.value)}
                              onFocus={() => { activeInputKeyRef.current = `obs::${student.id}::${subj.name}`; }}
                              onBlur={() => handleObservationBlur(student.id, subj.name)}
                              disabled={isSubjectLockedInPeriod(selectedBimestre, subj.id, subj.name) && !canBypassLock}
                              placeholder={`Observación de ${subj.name}...`}
                              rows={2}
                              maxLength={240}
                              className="w-full text-xs p-2 bg-white border border-slate-200 rounded-lg outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500/20 text-slate-800 leading-relaxed transition-all placeholder:text-slate-300 resize-y disabled:bg-slate-100 disabled:cursor-not-allowed"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {filteredStudents.length === 0 && (
                <div className="py-12 text-center text-slate-400 text-xs italic bg-white rounded-2xl border border-slate-200">
                  Sin alumnos que coincidan con la búsqueda
                </div>
              )}
            </div>
          )}
        </div>
      ) : activeTab === 'activities' ? (
        <div className="space-y-4">
          {/* Activities Controls */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              {/* Period Selector */}
              <div className="flex items-center gap-1 bg-white p-1 rounded-md border border-slate-200 shadow-sm">
                <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest mx-2">
                  {evalConfig.periodType}:
                </span>
                {Array.from({ length: evalConfig.periodCount }, (_, i) => (i + 1) as Bimestre).map((b) => {
                  const stats = periodStatsMap[b] || { percentage: 0, filledSlots: 0, totalExpectedSlots: 0 };
                  const isLocked = !!lockedPeriods[b];
                  const periodLabel = evalConfig.periodNames?.[b - 1] || `${evalConfig.periodType} ${b}`;
                  return (
                    <div key={b} className="relative group/period flex items-center">
                      <button
                        type="button"
                        title={`${periodLabel}: ${stats.percentage}% capturado (${stats.filledSlots}/${stats.totalExpectedSlots})${isLocked ? ' • Bloqueado' : ''}`}
                        onClick={() => {
                          hasManuallySelectedPeriodRef.current = true;
                          setSelectedBimestre(b);
                        }}
                        className={cn(
                          "px-2.5 h-7 rounded font-black text-[10px] transition-all flex items-center justify-center gap-1 cursor-pointer",
                          isLocked
                            ? (selectedBimestre === b 
                                ? "bg-emerald-800 text-white shadow-sm ring-2 ring-emerald-400 ring-offset-1" 
                                : "bg-emerald-700 hover:bg-emerald-800 text-white shadow-xs")
                            : (selectedBimestre === b 
                                ? "bg-blue-900 text-white shadow-sm" 
                                : "text-slate-600 hover:bg-slate-50 hover:text-slate-900")
                        )}
                      >
                        <span>{evalConfig.periodType.charAt(0)}{b}</span>
                        {isLocked && <Lock size={9} className="text-emerald-100 shrink-0" />}
                      </button>

                      {/* Floating tooltip on hover */}
                      <div className="pointer-events-none absolute -bottom-9 left-1/2 -translate-x-1/2 z-40 opacity-0 group-hover/period:opacity-100 transition-opacity duration-150 delay-75">
                        <div className="bg-slate-950 text-white text-[9px] font-bold px-2.5 py-1 rounded-md shadow-lg whitespace-nowrap flex items-center gap-1.5 border border-slate-700/80">
                          <span className="text-slate-300">{evalConfig.periodType.charAt(0)}{b}:</span>
                          <span className={cn(
                            "font-black",
                            stats.percentage === 100 ? "text-emerald-400" : stats.percentage > 0 ? "text-amber-300" : "text-slate-400"
                          )}>
                            {stats.percentage}%
                          </span>
                          <span className="text-[8px] text-slate-400 font-normal">({stats.filledSlots}/{stats.totalExpectedSlots})</span>
                          {isLocked && (
                            <span className="inline-flex items-center gap-0.5 text-[8px] font-black uppercase text-emerald-400 bg-emerald-950/80 px-1 py-0.2 rounded border border-emerald-800">
                              <Lock size={7} /> Bloqueado
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Materia Filter Selector */}
              {activeLevelSubjects.length > 0 && (
                <div className="flex items-center gap-2 bg-white px-3 py-1.5 rounded-md border border-slate-200 shadow-sm">
                  <span className="text-[9px] font-black text-blue-950 uppercase tracking-widest flex items-center gap-1">
                    <BookOpen size={12} className="text-blue-900" /> Materia:
                  </span>
                  <select
                    value={selectedSubjectId}
                    onChange={(e) => setSelectedSubjectId(e.target.value)}
                    className="bg-transparent text-xs font-black text-blue-950 outline-none cursor-pointer border-none pr-1"
                  >
                    {activeLevelSubjects.map((s) => {
                      const count = activities.filter(a => (a.subjectId ? a.subjectId === s.id : activeLevelSubjects[0]?.id === s.id)).length;
                      return (
                        <option key={s.id} value={s.id}>
                          {s.name} ({count} {count === 1 ? 'actividad' : 'actividades'})
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                <input
                  placeholder="Filtrar por alumno..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded text-[10px] font-bold w-full md:w-56 outline-none focus:ring-1 focus:ring-blue-900 shadow-sm"
                />
              </div>

              {currentSubjectActivities.length > 0 && (
                <button
                  type="button"
                  onClick={() => promptSyncActivitiesModal()}
                  disabled={isSyncingActivities}
                  title={
                    isActivitiesSyncedWithGrades 
                      ? "Calificaciones sincronizadas con las actividades" 
                      : "Hay calificaciones pendientes de sincronizar con Calificaciones"
                  }
                  className="px-3.5 py-1.5 bg-blue-900 hover:bg-blue-950 text-white rounded text-[10px] font-black uppercase tracking-wider flex items-center gap-2 transition-all shadow-sm active:scale-95 cursor-pointer disabled:opacity-50"
                >
                  <span
                    className={cn(
                      "w-2 h-2 rounded-full shrink-0 transition-colors",
                      isActivitiesSyncedWithGrades 
                        ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]" 
                        : "bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)] animate-pulse"
                    )}
                  />
                  {isSyncingActivities ? (
                    <div className="w-3 h-3 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  ) : (
                    <span>Sincronizar a Calificaciones</span>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setEditingActivity(null);
                  setActivityFormName('');
                  setActivityFormDate(new Date().toISOString().split('T')[0]);
                  setActivityFormSubjectId(selectedSubjectId);
                  setIsActivityModalOpen(true);
                }}
                disabled={!selectedSubjectId || (isCurrentActivitySubjectLocked && !canBypassLock)}
                className="px-3 py-1.5 bg-blue-900 hover:bg-blue-950 text-white rounded text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer disabled:opacity-50"
              >
                <Plus size={12} strokeWidth={3} />
                <span>Nueva Actividad</span>
              </button>
            </div>
          </div>

          {/* Content */}
          {activeLevelSubjects.length === 0 ? (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center shadow-sm">
              <AlertCircle className="mx-auto text-amber-500 mb-2" size={32} />
              <h3 className="text-sm font-black text-amber-900 uppercase">Sin materias disponibles</h3>
              <p className="text-xs text-amber-700 mt-1 max-w-md mx-auto">
                No hay materias configuradas para este nivel o asignadas a tu cuenta de docente.
              </p>
            </div>
          ) : currentSubjectActivities.length === 0 ? (
            <div className="bg-white rounded-xl border border-slate-200/80 p-8 text-center shadow-xs">
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                No hay actividades registradas
              </p>
              {!isCurrentActivitySubjectLocked && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingActivity(null);
                    setActivityFormName('');
                    setActivityFormDate(new Date().toISOString().split('T')[0]);
                    setActivityFormSubjectId(selectedSubjectId);
                    setIsActivityModalOpen(true);
                  }}
                  className="mt-3 px-4 py-2 bg-blue-900 hover:bg-blue-950 text-white rounded-xl text-xs font-black uppercase tracking-wider inline-flex items-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer"
                >
                  <Plus size={13} strokeWidth={3} />
                  <span>Nueva Actividad</span>
                </button>
              )}
            </div>
          ) : (
            <div className="bg-white rounded-md border border-slate-200 shadow-sm overflow-hidden mb-12">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50/90 text-[9px] font-black uppercase tracking-wider border-b border-slate-200 text-slate-600">
                      <th className="px-3 py-2.5 w-12 text-center border-r border-slate-200">No.</th>
                      <th className="px-4 py-2.5 min-w-[200px] border-r border-slate-200">Alumno</th>
                      {currentSubjectActivities.map((act) => (
                        <th 
                          key={act.id} 
                          className="px-3 py-2 text-center min-w-[120px] max-w-[160px] whitespace-normal break-words leading-tight bg-blue-50/40 text-blue-950 font-black border-r border-blue-200/70"
                        >
                          <div className="space-y-1">
                            <span className="block leading-tight text-[11px] text-blue-950 font-black truncate max-w-[140px] mx-auto" title={act.name}>
                              {act.name}
                            </span>
                            <div className="flex items-center justify-center gap-1.5 text-[8px] font-bold text-blue-800">
                              <span className="px-1.5 py-0.5 rounded bg-blue-100/90 border border-blue-200/80">
                                {formatShortDate(act.date)}
                              </span>
                              {!isCurrentActivitySubjectLocked && (
                                <div className="flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingActivity(act);
                                      setActivityFormName(act.name);
                                      setActivityFormDate(act.date || new Date().toISOString().split('T')[0]);
                                      setActivityFormSubjectId(act.subjectId || selectedSubjectId);
                                      setIsActivityModalOpen(true);
                                    }}
                                    title="Editar actividad"
                                    className="p-1 hover:text-blue-950 hover:bg-blue-200/70 rounded cursor-pointer transition-colors"
                                  >
                                    <Edit2 size={10} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteActivity(act.id, act.name)}
                                    title="Eliminar actividad"
                                    className="p-1 hover:text-rose-600 hover:bg-rose-100 rounded cursor-pointer transition-colors"
                                  >
                                    <Trash2 size={10} />
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>
                        </th>
                      ))}
                      {/* Promedio Column */}
                      <th className="px-3 py-2.5 text-center min-w-[110px] bg-emerald-50/80 text-emerald-950 font-black border-l-[3px] border-l-slate-300">
                        <div className="space-y-0.5">
                          <span className="block text-[10px] font-black uppercase tracking-wider text-emerald-900">
                            Promedio
                          </span>
                          <span className="inline-block px-1.5 py-0.2 bg-emerald-100 border border-emerald-300 text-emerald-800 rounded text-[7px] font-black uppercase tracking-tight">
                            A Calificaciones
                          </span>
                        </div>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {activityFilteredStudents.map((student, idx) => {
                      const avg = getStudentActivityAverage(student.id, selectedSubjectId);
                      return (
                        <tr key={student.id} className="hover:bg-blue-50/30 transition-colors">
                          <td className="px-3 py-2 text-center text-[10px] font-bold text-slate-400 tabular-nums border-r border-slate-100">
                            {idx + 1}
                          </td>
                          <td className="px-4 py-2 border-r border-slate-100 font-sans">
                            <div className="flex items-center gap-2.5">
                              {student.photoUrl ? (
                                <img 
                                  src={student.photoUrl} 
                                  alt="Avatar" 
                                  className="w-7 h-7 rounded object-cover border border-slate-200 shrink-0"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <div className="w-7 h-7 rounded bg-slate-100 text-slate-600 flex items-center justify-center font-bold text-[10px] shrink-0">
                                  {student.name.charAt(0)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-[10px] font-black text-slate-900 truncate uppercase leading-tight">
                                  {[student.lastName, student.motherLastName].filter(Boolean).join(' ')} {student.name}
                                </p>
                                <p className="text-[8px] font-bold text-slate-400 uppercase tracking-tighter">
                                  {student.curp ? student.curp.substring(0, 10) : student.id.substring(0, 8)}
                                </p>
                              </div>
                            </div>
                          </td>

                          {/* Activity Score Inputs */}
                          {currentSubjectActivities.map((act) => {
                            const rawScore = act.scores?.[student.id] ?? '';
                            return (
                              <td key={act.id} className="px-1.5 py-1.5 text-center border-r border-slate-100 bg-blue-50/10">
                                {gradingScale === 'letters' ? (
                                  <select
                                    disabled={isCurrentActivitySubjectLocked && !canBypassLock}
                                    value={rawScore}
                                    onChange={(e) => handleActivityScoreChange(act.id, student.id, e.target.value)}
                                    onBlur={() => handleActivityScoreBlur(act.id)}
                                    className={cn(
                                      "w-full rounded px-1 py-1.5 text-center text-[10px] font-black outline-none transition-all cursor-pointer border",
                                      rawScore === 'A' ? "bg-emerald-50 text-emerald-800 border-emerald-300 font-black" :
                                      rawScore === 'E' || rawScore === 'B' ? "bg-blue-50 text-blue-800 border-blue-300 font-black" :
                                      rawScore === 'ED' || rawScore === 'C' ? "bg-amber-50 text-amber-800 border-amber-300 font-black" :
                                      rawScore === 'RA' || rawScore === 'D' ? "bg-rose-50 text-rose-800 border-rose-300 font-black" :
                                      "bg-white text-slate-400 border-slate-200 focus:border-blue-900"
                                    )}
                                  >
                                    <option value="">-</option>
                                    <option value="A">A - Avanzado</option>
                                    <option value="E">E - Esperado</option>
                                    <option value="ED">ED - En Desarrollo</option>
                                    <option value="RA">RA - Requiere Apoyo</option>
                                  </select>
                                ) : (
                                  <input
                                    type="number"
                                    inputMode={gradingScale === 'numeric_100' ? "numeric" : "decimal"}
                                    min="0"
                                    max={gradingScale === 'numeric_100' ? "100" : "10"}
                                    step={gradingScale === 'numeric_100' ? "1" : "0.5"}
                                    disabled={isCurrentActivitySubjectLocked && !canBypassLock}
                                    value={rawScore}
                                    onChange={(e) => handleActivityScoreChange(act.id, student.id, e.target.value)}
                                    onBlur={() => handleActivityScoreBlur(act.id)}
                                    className="w-full bg-white border border-slate-200 rounded px-1.5 py-1.5 text-center text-[10px] font-black text-blue-950 focus:bg-white focus:border-blue-900 outline-none transition-all tabular-nums italic placeholder-slate-300 shadow-2xs"
                                    placeholder={gradingScale === 'numeric_100' ? "0-100" : "-"}
                                  />
                                )}
                              </td>
                            );
                          })}

                          {/* Promedio Column */}
                          <td className="px-2 py-1.5 text-center border-l-[3px] border-l-slate-300 bg-emerald-50/30">
                            {avg.raw !== '-' ? (
                              <div className="inline-flex flex-col items-center">
                                <span className="px-2.5 py-1 rounded-md bg-emerald-100 border border-emerald-300 text-emerald-950 text-xs font-black tabular-nums shadow-2xs">
                                  {avg.raw}
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-300 text-[10px] font-bold italic">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : activeTab === 'attendance' ? (
        <div className="space-y-4">
          {/* Attendance Controls - Compact */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              {accessibleGroupsList.length > 1 && (
                <button
                  type="button"
                  onClick={() => setIsGroupModalOpen(true)}
                  className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all cursor-pointer shadow-xs active:scale-95"
                  title="Cambiar grupo para tomar asistencia"
                >
                  <ArrowLeftRight size={12} className="text-blue-600" />
                  <span>Grupo: {activeGroupTitle}</span>
                </button>
              )}

              <div className="flex items-center gap-2">
                <Calendar size={14} className="text-slate-400" />
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="bg-white border border-slate-200 rounded px-3 py-1.5 text-[10px] font-bold text-slate-700 outline-none focus:ring-1 focus:ring-slate-900 transition-all shadow-sm"
                />
              </div>

              {/* Selector individual por materia para Secundaria / Preparatoria */}
              {isSubjectAttendanceEnabledForCurrentLevel && activeLevelSubjects.length > 0 && (
                <div className="flex items-center gap-2 bg-white border border-blue-200 bg-blue-50/40 rounded px-3 py-1.5 shadow-sm">
                  <BookOpen size={14} className="text-blue-900 shrink-0" />
                  <span className="text-[9px] font-black uppercase text-blue-900 tracking-wider shrink-0">Materia:</span>
                  <select
                    value={attendanceSubjectId}
                    onChange={(e) => setAttendanceSubjectId(e.target.value)}
                    className="bg-transparent text-[10px] font-black uppercase text-blue-950 outline-none cursor-pointer pr-1"
                  >
                    {activeLevelSubjects.map((s) => (
                      <option key={s.id} value={s.id} className="bg-white text-slate-900">
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Attendance Quick Stats */}
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[9px] font-black uppercase px-2.5 py-1 bg-slate-100 text-slate-700 border border-slate-200 rounded">
                  Presentes: {presentCount}/{students.length} ({attendancePercentage}%)
                </span>
                {faltaCount > 0 && (
                  <span className="text-[9px] font-black uppercase px-2.5 py-1 bg-slate-100 text-slate-700 border border-slate-200 rounded flex items-center gap-1">
                    <UserX size={10} className="text-slate-500" /> {faltaCount} {faltaCount === 1 ? 'Falta' : 'Faltas'}
                  </span>
                )}
                {justificadoCount > 0 && (
                  <span className="text-[9px] font-black uppercase px-2.5 py-1 bg-slate-100 text-slate-700 border border-slate-200 rounded flex items-center gap-1">
                    <ShieldCheck size={10} className="text-slate-500" /> {justificadoCount} Justif.
                  </span>
                )}
                {retardoCount > 0 && (
                  <span className="text-[9px] font-black uppercase px-2.5 py-1 bg-slate-100 text-slate-700 border border-slate-200 rounded flex items-center gap-1">
                    <ClockIcon size={10} className="text-slate-500" /> {retardoCount} Ret.
                  </span>
                )}
              </div>
            </div>
            
            <div className="flex items-center gap-2">
              <button
                onClick={handleMarkAllPresent}
                disabled={isSaving || students.length === 0}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[9px] font-black uppercase tracking-wider transition-all border border-slate-200 flex items-center gap-1 shadow-xs"
                title={
                  isSubjectAttendanceEnabledForCurrentLevel && selectedAttendanceSubject
                    ? `Guarda a todos los alumnos como Asistió en ${selectedAttendanceSubject.name} (100% Asistencia)`
                    : "Guarda a todos los alumnos como Asistió en esta fecha (100% Asistencia)"
                }
              >
                <Check size={11} className="text-slate-700" /> Confirmar Todos Presentes
              </button>

              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                <input
                  placeholder="Filtrar por nombre..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9 pr-3 py-1.5 bg-white border border-slate-200 rounded text-[10px] font-bold w-full md:w-56 outline-none focus:ring-1 focus:ring-slate-900"
                />
              </div>
            </div>
          </div>

          {(isSubjectAttendanceEnabledForCurrentLevel || isSpecificTeacher) && activeLevelSubjects.length === 0 ? (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-8 text-center mb-12 shadow-sm">
              <AlertCircle className="mx-auto text-amber-500 mb-2" size={32} />
              <h3 className="text-sm font-black text-amber-900 uppercase">
                {isSpecificTeacher ? "Sin materias asignadas para este grupo" : "Sin materias registradas para este nivel"}
              </h3>
              <p className="text-xs text-amber-700 mt-1 max-w-md mx-auto font-medium">
                {isSpecificTeacher
                  ? "Tu usuario tiene asignado acceso a materias específicas, pero ninguna corresponde al nivel o grupo seleccionado."
                  : `No se han configurado materias para ${activeLevel}. Puedes registrarlas en Ajustes > Materias.`
                }
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-md border border-slate-200 shadow-sm overflow-hidden mb-12">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 text-[9px] font-black text-slate-400 uppercase tracking-widest border-b border-slate-200">
                    <th className="px-6 py-3 w-12 text-center">RT</th>
                    <th className="px-6 py-3">Nombre Alumno</th>
                    <th className="px-6 py-3 text-center">
                      <div className="flex items-center justify-center gap-2">
                        <span>Registro de Asistencia</span>
                        {isSubjectAttendanceEnabledForCurrentLevel && selectedAttendanceSubject && (
                          <span className="font-black text-blue-900 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded text-[8px] tracking-normal normal-case">
                            {selectedAttendanceSubject.name}
                          </span>
                        )}
                      </div>
                    </th>
                    <th className="px-6 py-3 text-right pr-6 sm:pr-8">
                      <div className="flex flex-col items-end">
                        <span>Faltas Acumuladas</span>
                        <span className="text-[7px] text-slate-400 normal-case font-medium">Ciclo / Periodo</span>
                      </div>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {attendanceFilteredStudents.map((student, index) => {
                    const att = attendance[student.id]?.status || 'Asistió';
                    const justReason = attendance[student.id]?.justificationReason;
                    
                    return (
                      <tr key={student.id} className="hover:bg-slate-50/80 transition-colors group">
                        <td className="px-6 py-3 text-center text-[9px] font-black text-slate-300 tabular-nums">
                          {index + 1}
                        </td>
                        <td className="px-6 py-3">
                          <div className="flex items-center gap-3">
                            {student.photoUrl ? (
                              <img 
                                src={student.photoUrl} 
                                alt="Avatar" 
                                className="w-8 h-8 rounded object-cover border border-slate-200 shadow-sm shrink-0"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="w-8 h-8 rounded bg-slate-100 text-slate-600 flex items-center justify-center font-black text-[10px] uppercase shadow-sm shrink-0">
                                {student.name.charAt(0)}
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-[10px] font-black text-slate-900 tracking-tight uppercase leading-none">
                                {[student.lastName, student.motherLastName].filter(Boolean).join(' ')} {student.name}
                              </p>
                              <p className="text-[8px] font-bold text-slate-400 uppercase mt-0.5 tracking-tighter">Matrícula: {student.id.substring(0, 8)}</p>
                              {att === 'Justificado' && (
                                <p className="text-[8px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-1.5 py-0.5 rounded mt-1 inline-flex items-center gap-1">
                                  <ShieldCheck size={9} className="text-slate-500" /> Justificación: {justReason || 'Autorizada'}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-3">
                          <div className="flex flex-col items-center justify-center gap-1">
                            <div className="flex items-center gap-1 p-1 bg-slate-50 border border-slate-200 rounded-md w-fit shadow-inner">
                              <button
                                onClick={() => handleAttendanceToggle(student.id, 'Asistió')}
                                className={cn(
                                  "px-3 py-1 rounded text-[8px] font-black uppercase tracking-widest transition-all flex items-center gap-1 border border-transparent",
                                  att === 'Asistió' 
                                    ? "bg-slate-900 text-white shadow-sm" 
                                    : "text-slate-400 hover:text-slate-600"
                                )}
                              >
                                <Check size={10} /> <span className="hidden sm:inline">Asistió</span>
                              </button>
                              <button
                                onClick={() => handleAttendanceToggle(student.id, 'Falta')}
                                className={cn(
                                  "px-3 py-1 rounded text-[8px] font-black uppercase tracking-widest transition-all flex items-center gap-1 border border-transparent",
                                  att === 'Falta' 
                                    ? "bg-rose-600 text-white shadow-sm" 
                                    : "text-slate-400 hover:text-slate-600"
                                )}
                                title="Marca Falta (suma automáticamente a inasistencias en calificaciones)"
                              >
                                <UserX size={10} /> <span className="hidden sm:inline">Falta</span>
                              </button>
                              <button
                                onClick={() => handleAttendanceToggle(student.id, 'Retardo')}
                                className={cn(
                                  "px-3 py-1 rounded text-[8px] font-black uppercase tracking-widest transition-all flex items-center gap-1 border border-transparent",
                                  att === 'Retardo' 
                                    ? "bg-amber-500 text-white shadow-sm" 
                                    : "text-slate-400 hover:text-slate-600"
                                )}
                              >
                                <ClockIcon size={10} /> <span className="hidden sm:inline">Retardo</span>
                              </button>
                              <button
                                onClick={() => openJustificationModal(student, justReason)}
                                className={cn(
                                  "px-3 py-1 rounded text-[8px] font-black uppercase tracking-widest transition-all flex items-center gap-1 border border-transparent",
                                  att === 'Justificado' 
                                    ? "bg-sky-600 text-white shadow-sm" 
                                    : "text-slate-400 hover:text-slate-600"
                                )}
                                title={justReason ? `Motivo: ${justReason}` : "Marcar como Justificado (cuenta como asistencia)"}
                              >
                                <ShieldCheck size={10} /> <span className="hidden sm:inline">Justificado</span>
                              </button>
                            </div>
                            {att === 'Justificado' && (
                              <button
                                onClick={() => openJustificationModal(student, justReason)}
                                className="text-[8px] font-bold text-slate-500 hover:text-slate-800 underline uppercase tracking-tight"
                              >
                                Editar motivo
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-3 text-right pr-6 sm:pr-8">
                          {(() => {
                            const { totalCycle, totalPeriod, currentPeriod } = getStudentCumulativeAbsences(student.id);
                            const periodLabel = evalConfig.periodNames?.[currentPeriod - 1] || `${currentPeriod}º Periodo`;
                            return (
                              <div className="flex flex-col items-end">
                                <button
                                  type="button"
                                  disabled={totalCycle === 0}
                                  onClick={() => totalCycle > 0 && handleOpenAbsencesModal(student)}
                                  className={cn(
                                    "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black tabular-nums transition-all",
                                    totalCycle === 0
                                      ? "bg-slate-100 text-slate-500 cursor-default"
                                      : totalCycle <= 3
                                        ? "bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 hover:border-amber-300 hover:scale-105 active:scale-95 cursor-pointer shadow-xs"
                                        : "bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 hover:border-rose-300 hover:scale-105 active:scale-95 cursor-pointer shadow-xs"
                                  )}
                                  title={totalCycle > 0 ? `Clic para ver las fechas de las faltas (${totalCycle} en total)` : "Sin faltas registradas"}
                                >
                                  <UserX size={10} className={totalCycle > 0 ? "text-rose-500" : "text-slate-400"} />
                                  {totalCycle} {totalCycle === 1 ? 'falta' : 'faltas'}
                                </button>
                                <span className="text-[8px] font-bold text-slate-400 mt-0.5 tracking-tight">
                                  {totalPeriod} en {periodLabel}
                                </span>
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {attendanceFilteredStudents.length === 0 && (
              <div className="py-20 text-center bg-slate-50/20 italic">
                <Users className="mx-auto text-slate-200 mb-2 opacity-30" size={32} />
                <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest">Sin registros encontrados</p>
              </div>
            )}
          </div>
        )}
      </div>
      ) : activeTab === 'horario' ? (
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden p-6 space-y-6">
          <div className="border-b border-slate-100 pb-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <h2 className="text-base font-black text-slate-900 uppercase tracking-tight">Mi Horario Semanal</h2>
              <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                Itinerario de clases asignadas en el ciclo activo
              </p>
            </div>

            {/* Level Scheme Selector */}
            {settings?.academicLevels && settings.academicLevels.length > 0 && (
              <div className="flex items-center gap-2 bg-slate-50 p-2 rounded-xl border border-slate-200 shadow-sm">
                <span className="text-[9px] font-black uppercase text-slate-400 tracking-widest ml-1">Esquema:</span>
                <div className="flex gap-1">
                  {settings.academicLevels.map(level => (
                    <button
                      key={level}
                      onClick={() => setSelectedLevelSchema(level)}
                      className={cn(
                        "px-3 py-1 rounded text-[9px] font-black uppercase tracking-wider transition-all",
                        selectedLevelSchema === level
                          ? "bg-slate-900 text-white shadow-sm"
                          : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 hover:text-slate-950"
                      )}
                    >
                      {level}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left min-w-[700px] table-fixed">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/50">
                  <th className="w-[120px] px-4 py-3 text-[10px] font-black uppercase text-slate-500 tracking-wider">Periodo / Hora</th>
                  {['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes'].map(dayName => (
                    <th key={dayName} className="px-4 py-3 text-[10px] font-black uppercase text-slate-500 tracking-wider text-center">
                      {dayName}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {activePeriods.map((period, pIdx) => {
                  if (period.isBreak) {
                    return (
                      <tr key={`break-${pIdx}`} className="bg-slate-50 text-center border-y border-slate-100">
                        <td className="px-4 py-2 text-[9px] font-black uppercase text-slate-400">{period.time}</td>
                        <td colSpan={5} className="px-4 py-2 text-[9px] font-black uppercase tracking-widest text-slate-400 italic text-center">
                          ☕ {period.label} ☕
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr key={pIdx} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/10">
                      <td className="px-4 py-4 font-sans border-r border-slate-50">
                        <p className="text-[10px] font-black text-slate-900 leading-none">{period.label}</p>
                        <p className="text-[8px] text-slate-400 font-bold mt-1">{period.time}</p>
                      </td>
                      {[1, 2, 3, 4, 5].map(dayId => {
                        const slot = getCellSlot(dayId, pIdx);
                        return (
                          <td key={dayId} className="px-2 py-2 border-r border-slate-50 last:border-0 h-20 text-center align-middle">
                            {slot ? (
                              <div className="p-2 bg-indigo-50/50 border border-indigo-100 text-indigo-900 rounded-xl h-full flex flex-col justify-center items-center animate-in fade-in duration-300">
                                <span className="text-[9px] font-black uppercase tracking-tight text-indigo-700">{slot.subjectName}</span>
                                <span className="text-[8px] font-bold text-slate-500 mt-1">
                                  {slot.level} {slot.grade}°{slot.group}
                                </span>
                                {slot.classroom && (
                                  <span className="text-[7px] text-slate-400 font-bold uppercase mt-1.5 bg-white border border-slate-100 px-1.5 py-0.5 rounded shadow-sm">
                                    📍 {slot.classroom}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[8px] text-slate-300 uppercase tracking-widest font-black">—</span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : activeTab === 'credencial' ? (
        <div className="space-y-6">
          {/* Admin Teacher Selector */}
          {userProfile?.role !== 'Docente' && teachers.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
              <div>
                <h2 className="text-sm font-black text-slate-900 uppercase tracking-tight">Gestión de Credenciales Docentes</h2>
                <p className="text-[11px] text-slate-400 font-medium">Selecciona el docente para consultar, completar datos o emitir su credencial.</p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider">Profesor:</span>
                <select
                  value={selectedTeacherId || credentialTeacher?.id}
                  onChange={(e) => {
                    setSelectedTeacherId(e.target.value);
                    setIsEditingCredential(false);
                  }}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 outline-none focus:ring-1 focus:ring-blue-600 shadow-sm"
                >
                  {teachers.map(t => (
                    <option key={t.id} value={t.id}>{t.name} {t.employeeNumber ? `(${t.employeeNumber})` : ''}</option>
                  ))}
                </select>
              </div>
            </div>
          )}

          {/* If Missing Data OR In Edit Mode: Show Missing Data & Photo Request Form */}
          {(hasMissingCredentialData || isEditingCredential) ? (
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden p-6 sm:p-8 space-y-6">
              {/* Header and status alert */}
              <div>
                <div className="flex items-center justify-between gap-4 flex-wrap pb-4 border-b border-slate-100">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
                      <IdCard size={22} />
                    </div>
                    <div>
                      <h2 className="text-base font-black text-slate-900 uppercase tracking-tight">
                        {hasMissingCredentialData ? 'Completa los Datos de la Credencial' : 'Editar Datos de Credencial'}
                      </h2>
                      <p className="text-xs text-slate-500 font-medium">
                        {hasMissingCredentialData 
                          ? 'Se requieren los siguientes datos y fotografía para emitir tu credencial oficial (PDF y Virtual).' 
                          : 'Actualiza tu fotografía o información que aparecerá en la credencial física y virtual.'}
                      </p>
                    </div>
                  </div>

                  {!hasMissingCredentialData && (
                    <button
                      onClick={() => setIsEditingCredential(false)}
                      className="px-4 py-2 border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl text-xs font-black uppercase tracking-wider transition-all"
                    >
                      Cancelar y Ver Credencial
                    </button>
                  )}
                </div>

                {/* Status indicators */}
                <div className="mt-4 flex flex-wrap gap-2">
                  <span className={cn(
                    "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5",
                    credFormData.photoUrl ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-700 border border-amber-200"
                  )}>
                    {credFormData.photoUrl ? <Check size={12} /> : <AlertCircle size={12} />}
                    {credFormData.photoUrl ? 'Fotografía Lista' : 'Falta Fotografía'}
                  </span>

                  <span className={cn(
                    "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5",
                    credFormData.employeeNumber ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-700 border border-amber-200"
                  )}>
                    {credFormData.employeeNumber ? <Check size={12} /> : <AlertCircle size={12} />}
                    {credFormData.employeeNumber ? `No. Empleado: ${credFormData.employeeNumber}` : 'Falta No. Empleado'}
                  </span>

                  <span className={cn(
                    "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5",
                    credFormData.assignedLevel ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-700 border border-amber-200"
                  )}>
                    {credFormData.assignedLevel ? <Check size={12} /> : <AlertCircle size={12} />}
                    {credFormData.assignedLevel ? `Nivel: ${credFormData.assignedLevel}` : 'Falta Nivel'}
                  </span>

                  <span className={cn(
                    "px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5",
                    credFormData.name ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-700 border border-amber-200"
                  )}>
                    {credFormData.name ? <Check size={12} /> : <AlertCircle size={12} />}
                    {credFormData.name ? 'Nombre Completo Listo' : 'Falta Nombre'}
                  </span>
                </div>
              </div>

              {/* Form Grid */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-8 pt-2">
                {/* Photo Column */}
                <div className="md:col-span-4 flex flex-col items-center justify-start p-6 bg-slate-50 border border-slate-200 rounded-3xl space-y-4">
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">
                    Fotografía del Docente *
                  </span>

                  <div className="relative group w-36 h-44 bg-white rounded-2xl overflow-hidden border-2 border-dashed border-slate-300 shadow-sm flex flex-col items-center justify-center cursor-pointer hover:border-blue-500 transition-all">
                    {credFormData.photoUrl ? (
                      <img 
                        src={credFormData.photoUrl} 
                        alt="Foto Docente" 
                        className="w-full h-full object-cover" 
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center p-4 text-slate-400 group-hover:text-blue-500 text-center">
                        <Camera size={28} className="mb-2 text-slate-400 group-hover:text-blue-500 transition-colors" />
                        <span className="text-[10px] font-black uppercase tracking-wider">Subir Foto</span>
                        <span className="text-[8px] text-slate-400 mt-1">JPG o PNG</span>
                      </div>
                    )}

                    <div className="absolute inset-0 bg-slate-950/50 opacity-0 group-hover:opacity-100 flex flex-col items-center justify-center transition-all text-white text-[9px] font-black uppercase tracking-wider gap-1">
                      <Upload size={18} />
                      {credFormData.photoUrl ? 'Cambiar Foto' : 'Seleccionar'}
                    </div>

                    <input
                      type="file"
                      accept="image/*"
                      className="absolute inset-0 opacity-0 cursor-pointer"
                      disabled={uploadingPhoto}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) handlePhotoUpload(file);
                      }}
                    />
                  </div>

                  {uploadingPhoto && (
                    <div className="flex items-center gap-2 text-blue-600 text-xs font-bold">
                      <div className="w-3.5 h-3.5 border-2 border-blue-600/30 border-t-blue-600 rounded-full animate-spin" />
                      Procesando fotografía...
                    </div>
                  )}

                  {credFormData.photoUrl && (
                    <button
                      type="button"
                      onClick={() => setCredFormData(prev => ({ ...prev, photoUrl: '' }))}
                      className="text-[10px] font-black uppercase tracking-wider text-rose-600 hover:text-rose-700 flex items-center gap-1 transition-colors"
                    >
                      <Trash2 size={12} /> Quitar Foto
                    </button>
                  )}

                  {/* Manual URL input fallback */}
                  <div className="w-full pt-2 border-t border-slate-200">
                    <label className="block text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">
                      O pegar URL de imagen:
                    </label>
                    <input
                      type="url"
                      placeholder="https://..."
                      value={credFormData.photoUrl.startsWith('data:') ? '' : credFormData.photoUrl}
                      onChange={(e) => setCredFormData(prev => ({ ...prev, photoUrl: e.target.value }))}
                      className="w-full px-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  </div>
                </div>

                {/* Details Column */}
                <div className="md:col-span-8 space-y-4">
                  {/* Name */}
                  <div>
                    <label className="block text-[10px] font-black text-slate-600 uppercase tracking-widest mb-1.5">
                      Nombre Completo del Docente *
                    </label>
                    <input
                      type="text"
                      placeholder="Ej: Lic. Juan Carlos Pérez López"
                      value={credFormData.name}
                      onChange={(e) => setCredFormData(prev => ({ ...prev, name: e.target.value }))}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                    />
                  </div>

                  {/* Employee Number */}
                  <div>
                    <label className="block text-[10px] font-black text-slate-600 uppercase tracking-widest mb-1.5">
                      Número de Empleado / Clave Institucional *
                    </label>
                    <input
                      type="text"
                      placeholder="Ej: EMP-042, DOC-105..."
                      value={credFormData.employeeNumber}
                      onChange={(e) => setCredFormData(prev => ({ ...prev, employeeNumber: e.target.value }))}
                      className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                    />
                    <p className="text-[10px] text-slate-400 mt-1">Este número se reflejará en la credencial impresa y virtual.</p>
                  </div>

                  {/* Educational Level */}
                  <div>
                    <label className="block text-[10px] font-black text-slate-600 uppercase tracking-widest mb-1.5">
                      Nivel en el que es Docente *
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <select
                        value={['Preescolar', 'Primaria', 'Secundaria', 'Preparatoria', 'Bachillerato', 'General'].includes(credFormData.assignedLevel) ? credFormData.assignedLevel : (credFormData.assignedLevel ? 'custom' : '')}
                        onChange={(e) => {
                          if (e.target.value !== 'custom') {
                            setCredFormData(prev => ({ ...prev, assignedLevel: e.target.value }));
                          }
                        }}
                        className="px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      >
                        <option value="">Selecciona Nivel...</option>
                        {settings?.academicLevels?.map(l => (
                          <option key={l} value={l}>{l}</option>
                        ))}
                        {!settings?.academicLevels?.length && (
                          <>
                            <option value="Preescolar">Preescolar</option>
                            <option value="Primaria">Primaria</option>
                            <option value="Secundaria">Secundaria</option>
                            <option value="Preparatoria">Preparatoria</option>
                            <option value="Bachillerato">Bachillerato</option>
                            <option value="General">Docente General</option>
                          </>
                        )}
                        <option value="custom">Otro (Escribir manualmente)</option>
                      </select>

                      <input
                        type="text"
                        placeholder="O escribe el nivel..."
                        value={credFormData.assignedLevel}
                        onChange={(e) => setCredFormData(prev => ({ ...prev, assignedLevel: e.target.value }))}
                        className="px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
                      />
                    </div>
                  </div>

                  {/* Save button */}
                  <div className="pt-4 flex items-center justify-end gap-3">
                    <button
                      type="button"
                      disabled={isSavingCredential}
                      onClick={handleSaveCredential}
                      className="px-6 py-3 bg-blue-600 hover:bg-blue-700 active:scale-98 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-lg shadow-blue-500/20 flex items-center gap-2 disabled:opacity-50"
                    >
                      {isSavingCredential ? (
                        <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                      ) : (
                        <Save size={14} />
                      )}
                      <span>{isSavingCredential ? 'Guardando...' : 'Guardar Datos y Activar Credencial'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Complete Credential View: Interactive Preview, Virtual Link & PDF Download */
            <div className="space-y-6">
              {/* Action Toolbar */}
              <div className="bg-white p-4 rounded-3xl border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-600">
                    <ShieldCheck size={22} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                        Credencial Oficial Activa
                      </h2>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 text-[9px] font-black uppercase">
                        Vigente
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 font-medium">
                      Credencial digital y física lista para descarga e inspección en línea.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => setIsEditingCredential(true)}
                    className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-1.5"
                  >
                    <Edit3 size={13} /> Editar Datos / Foto
                  </button>

                  <button
                    onClick={handleCopyVirtualLink}
                    className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all flex items-center gap-1.5 shadow-sm"
                  >
                    {copiedLink ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                    {copiedLink ? '¡Enlace Copiado!' : 'Copiar Link'}
                  </button>

                  <button
                    onClick={handleDownloadTeacherPdf}
                    disabled={isDownloadingPdf}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md shadow-blue-500/20 flex items-center gap-2 disabled:opacity-50"
                  >
                    {isDownloadingPdf ? (
                      <div className="w-3.5 h-3.5 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    ) : (
                      <Download size={14} />
                    )}
                    <span>{isDownloadingPdf ? 'Generando...' : 'Descargar PDF'}</span>
                  </button>
                </div>
              </div>

              {/* Main Grid: Visual Cards & Virtual Info */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Column 1: Physical PVC Card Preview (Front and Back) */}
                <div className="lg:col-span-7 bg-white p-6 rounded-3xl border border-slate-200 shadow-sm space-y-6">
                  <div className="border-b border-slate-100 pb-3 flex items-center justify-between">
                    <div>
                      <h3 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                        Vista Previa de Credencial (Formato Tarjeta PVC)
                      </h3>
                      <p className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                        Impresión estándar CR-80 de alta definición
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-center justify-center gap-6 py-2">
                    {/* FRONT CARD PREVIEW */}
                    <div className="w-[190px] h-[300px] bg-white rounded-2xl shadow-xl border border-slate-300 relative overflow-hidden flex flex-col items-center p-3 text-center shrink-0">
                      {/* Top dark banner */}
                      <div className="absolute top-0 left-0 right-0 h-20 bg-slate-900 rounded-b-2xl" />
                      <div className="absolute top-[76px] left-4 right-4 h-1 bg-blue-500 rounded-full" />
                      
                      {/* Header in banner */}
                      <div className="relative z-10 w-full mb-2 flex flex-col items-center">
                        {settings?.logoUrl ? (
                          <img src={settings.logoUrl} alt="Logo" className="h-7 w-auto object-contain max-w-[100px] mb-0.5" />
                        ) : (
                          <span className="text-[9px] font-black uppercase text-white tracking-wide truncate max-w-[170px]">
                            {settings?.schoolName || 'Institución Educativa'}
                          </span>
                        )}
                        <span className="text-[7px] font-black text-blue-300 uppercase tracking-widest">
                          Credencial de Docente
                        </span>
                      </div>

                      {/* Photo */}
                      <div className="relative z-10 w-20 h-24 bg-slate-100 rounded-xl border-2 border-white shadow-md overflow-hidden mb-2">
                        {credFormData.photoUrl ? (
                          <img src={credFormData.photoUrl} alt="Docente" className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-300">
                            <User size={32} />
                          </div>
                        )}
                      </div>

                      {/* Info */}
                      <div className="relative z-10 w-full flex flex-col items-center mt-1">
                        <span className="text-xs font-black text-slate-900 uppercase tracking-tight leading-tight line-clamp-2">
                          {credFormData.name || credentialTeacher?.name}
                        </span>

                        <div className="mt-1.5 px-2 py-0.5 bg-blue-50 border border-blue-200 rounded-md">
                          <span className="text-[8px] font-black text-blue-700 uppercase tracking-wider">
                            Docente • {credFormData.assignedLevel || 'General'}
                          </span>
                        </div>

                        <div className="mt-2 text-center">
                          <span className="text-[7px] font-black text-slate-400 uppercase tracking-widest block">No. Empleado</span>
                          <span className="text-xs font-black font-mono text-slate-900">
                            {credFormData.employeeNumber || 'S/N'}
                          </span>
                        </div>

                        <span className="mt-auto text-[7px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full uppercase tracking-wider">
                          Personal Activo
                        </span>
                      </div>
                    </div>

                    {/* BACK CARD PREVIEW */}
                    <div className="w-[190px] h-[300px] bg-slate-50 rounded-2xl shadow-xl border border-slate-300 p-4 flex flex-col items-center justify-between text-center shrink-0">
                      <div className="w-full border-b border-slate-200 pb-1">
                        <span className="text-[8px] font-black uppercase tracking-widest text-slate-800">
                          Validación Digital
                        </span>
                      </div>

                      <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-sm">
                        <QRCodeSVG value={virtualCredentialUrl} size={90} />
                      </div>

                      <p className="text-[6.5px] text-slate-500 leading-relaxed px-1">
                        Esta credencial oficial acredita al portador como docente activo. Escanee el código QR para validar su vigencia en línea.
                      </p>

                      <div className="w-full space-y-3">
                        <div className="border-t border-slate-900 pt-0.5">
                          <span className="text-[6px] font-bold text-slate-700 uppercase tracking-wider block">Firma del Docente</span>
                        </div>
                        <div className="border-t border-slate-900 pt-0.5">
                          <span className="text-[6px] font-bold text-slate-700 uppercase tracking-wider block">Dirección General</span>
                        </div>
                      </div>

                      <span className="text-[6.5px] font-bold text-slate-400 uppercase truncate max-w-[170px]">
                        {settings?.schoolName || 'Institución Educativa'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Column 2: Virtual Credential Online Link & QR Code */}
                <div className="lg:col-span-5 space-y-6">
                  {/* Virtual Credential Link Card */}
                  <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-sm space-y-4">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2">
                        <FileBadge size={18} className="text-slate-700" />
                        <h3 className="text-xs font-black uppercase tracking-wider text-slate-900">
                          Credencial Virtual Oficial
                        </h3>
                      </div>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[9px] font-black uppercase tracking-wider">
                        En Línea
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed">
                      Esta credencial cuenta con una versión digital pública para verificación de autenticidad en tiempo real. Cualquier persona o autoridad escolar puede consultar la vigencia desde cualquier dispositivo o navegador.
                    </p>

                    {/* URL box */}
                    <div className="space-y-1.5 pt-1">
                      <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Enlace Oficial de Verificación:</span>
                      <div className="flex items-center gap-1.5 bg-slate-50 p-2 rounded-xl border border-slate-200">
                        <input
                          readOnly
                          value={virtualCredentialUrl}
                          className="bg-transparent text-xs font-mono text-slate-800 w-full outline-none select-all truncate font-medium"
                        />
                        <button
                          onClick={handleCopyVirtualLink}
                          className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[10px] font-bold uppercase tracking-wider shrink-0 transition-all flex items-center gap-1 shadow-xs"
                        >
                          {copiedLink ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                          <span>{copiedLink ? 'Copiado' : 'Copiar'}</span>
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2">
                      <a
                        href={virtualCredentialUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 bg-white hover:bg-slate-50 text-slate-800 rounded-xl text-xs font-bold uppercase tracking-wider transition-all border border-slate-200 shadow-xs"
                      >
                        <ExternalLink size={13} /> Abrir Credencial Virtual
                      </a>

                      <button
                        onClick={handleShareVirtualLink}
                        className="px-3 py-2.5 bg-white hover:bg-slate-50 text-slate-800 rounded-xl text-xs font-bold uppercase tracking-wider transition-all border border-slate-200 shadow-xs"
                        title="Compartir"
                      >
                        <Share2 size={13} />
                      </button>
                    </div>
                  </div>

                  {/* QR Code Validation Card */}
                  <div className="bg-white p-6 rounded-3xl border border-slate-200 shadow-sm flex flex-col items-center text-center space-y-3">
                    <div className="w-full flex items-center justify-between border-b border-slate-100 pb-2">
                      <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                        <QrCode size={14} className="text-slate-700" /> Código QR de Verificación
                      </span>
                      <span className="text-[9px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full uppercase border border-emerald-200">
                        Vigente
                      </span>
                    </div>

                    <div className="p-3 bg-white border border-slate-200 rounded-2xl shadow-xs">
                      <QRCodeSVG 
                        value={virtualCredentialUrl} 
                        size={140} 
                        level="H" 
                        includeMargin={false}
                      />
                    </div>

                    <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
                      Escanee este código QR con la cámara de cualquier teléfono para abrir y certificar la credencial virtual oficial.
                    </p>

                    <div className="text-[9px] text-slate-400 font-mono">
                      FOLIO: CMF-DOC-{credentialTeacher?.id?.substring(0, 8).toUpperCase()}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : activeTab === 'seguimiento' ? (
        <TeacherSeguimientoTab
          userProfile={userProfile}
          allStudents={allStudents}
          subjects={subjects}
          settings={settings}
          currentCycleId={currentCycleId}
        />
      ) : null}

      {/* Modal Justificación de Asistencia */}
      <AnimatePresence>
        {justificationModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-in fade-in duration-200">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full overflow-hidden"
            >
              {/* Header */}
              <div className="px-6 py-4 bg-sky-50 border-b border-sky-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-sky-600 text-white rounded-lg shadow-sm">
                    <ShieldCheck size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-sky-950 uppercase tracking-tight">Justificar Asistencia</h3>
                    <p className="text-[10px] text-sky-700 font-bold uppercase tracking-wider">
                      Cuenta como asistencia en el cálculo real
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setJustificationModal(null)}
                  className="p-1.5 text-sky-400 hover:text-sky-700 hover:bg-sky-100 rounded-lg transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Body */}
              <div className="p-6 space-y-4">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 flex items-center gap-3">
                  {justificationModal.student.photoUrl ? (
                    <img
                      src={justificationModal.student.photoUrl}
                      alt=""
                      className="w-10 h-10 rounded-lg object-cover border border-slate-200"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-slate-200 flex items-center justify-center font-black text-xs text-slate-600">
                      {justificationModal.student.name.charAt(0)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-black text-slate-900 uppercase truncate">
                      {justificationModal.student.name} {[justificationModal.student.lastName, justificationModal.student.motherLastName].filter(Boolean).join(' ')}
                    </p>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                      Fecha: {selectedDate}
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-black text-slate-500 uppercase tracking-widest mb-1.5">
                    Motivo o Justificación
                  </label>
                  <textarea
                    rows={3}
                    autoFocus
                    value={justificationReason}
                    onChange={(e) => setJustificationReason(e.target.value)}
                    placeholder="Ej. Cita médica con receta, permiso familiar por viaje, reposo por salud..."
                    className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 focus:bg-white focus:border-sky-500 focus:ring-2 focus:ring-sky-200 outline-none transition-all resize-none"
                  />
                </div>

                {/* Quick chip presets */}
                <div>
                  <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5">Opciones rápidas:</p>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      'Cita médica / Receta',
                      'Enfermedad / Reposo',
                      'Permiso familiar',
                      'Trámite oficial',
                      'Causa de fuerza mayor'
                    ].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        onClick={() => setJustificationReason(chip)}
                        className="text-[9px] font-bold px-2.5 py-1 bg-slate-100 hover:bg-sky-50 hover:text-sky-700 hover:border-sky-200 border border-slate-200 rounded-lg text-slate-600 transition-all active:scale-95 cursor-pointer"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setJustificationModal(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 hover:text-slate-800 hover:bg-slate-200 rounded-xl transition-all cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleSaveJustification}
                  className="px-4 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-black uppercase tracking-wider rounded-xl transition-all shadow-sm flex items-center gap-1.5 active:scale-95 cursor-pointer"
                >
                  <Check size={14} /> Guardar Justificación
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {/* Modal: Crear / Editar Actividad (Minimalista y Simplificado) */}
        {isActivityModalOpen && (
          <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 8 }}
              className="bg-white rounded-2xl border border-slate-200/80 shadow-2xl w-full max-w-sm overflow-hidden"
            >
              {/* Header Minimalista */}
              <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-blue-900 text-white flex items-center justify-center shadow-xs">
                    <FileSpreadsheet size={16} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900 leading-tight">
                      {editingActivity ? 'Editar Actividad' : 'Nueva Actividad'}
                    </h3>
                    <p className="text-[10px] text-slate-400 font-bold">
                      {evalConfig.periodNames?.[selectedBimestre - 1] || `${selectedBimestre}º Periodo`}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsActivityModalOpen(false);
                    setEditingActivity(null);
                  }}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Formulario Simplificado */}
              <form onSubmit={(e) => { e.preventDefault(); handleSaveActivity(); }}>
                <div className="p-5 space-y-3.5">
                  <div>
                    <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1 ml-0.5">
                      Materia
                    </label>
                    <select
                      value={activityFormSubjectId || selectedSubjectId}
                      onChange={(e) => setActivityFormSubjectId(e.target.value)}
                      required
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-blue-900 focus:ring-2 focus:ring-blue-900/10 outline-none transition-all cursor-pointer"
                    >
                      {activeLevelSubjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1 ml-0.5">
                      Nombre
                    </label>
                    <input
                      type="text"
                      autoFocus
                      required
                      placeholder="Ej. Tarea 1, Examen, Ensayo..."
                      value={activityFormName}
                      onChange={(e) => setActivityFormName(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 placeholder-slate-400 focus:bg-white focus:border-blue-900 focus:ring-2 focus:ring-blue-900/10 outline-none transition-all"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] font-black text-slate-500 uppercase tracking-wider mb-1 ml-0.5">
                      Fecha
                    </label>
                    <input
                      type="date"
                      required
                      value={activityFormDate}
                      onChange={(e) => setActivityFormDate(e.target.value)}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:bg-white focus:border-blue-900 focus:ring-2 focus:ring-blue-900/10 outline-none transition-all"
                    />
                  </div>
                </div>

                {/* Acciones */}
                <div className="px-5 py-3.5 bg-slate-50/80 border-t border-slate-100 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsActivityModalOpen(false);
                      setEditingActivity(null);
                    }}
                    disabled={isSavingActivity}
                    className="px-3.5 py-2 text-xs font-bold text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 rounded-xl transition-all cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingActivity || !activityFormName.trim() || !activityFormDate}
                    className="px-4 py-2 bg-blue-900 hover:bg-blue-950 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all shadow-sm shadow-blue-900/20 flex items-center gap-1.5 active:scale-95 cursor-pointer"
                  >
                    {isSavingActivity ? (
                      <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    ) : (
                      <Check size={14} />
                    )}
                    <span>{editingActivity ? 'Guardar' : 'Crear'}</span>
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}

        {/* Modal Minimalista de Selección de Grupo (Doble de Grande) */}
        {isGroupModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsGroupModalOpen(false)}
              className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs"
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 8 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 8 }}
              className="relative w-full max-w-xl bg-white rounded-3xl shadow-2xl border border-slate-200/90 p-5 sm:p-6 z-10 space-y-3"
            >
              <div className="flex items-center justify-between pb-1">
                <span className="text-xs font-black uppercase tracking-wider text-slate-400">
                  Grupos
                </span>
                <button
                  type="button"
                  onClick={() => setIsGroupModalOpen(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-xl transition-colors cursor-pointer"
                  title="Cerrar"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[75vh] overflow-y-auto pr-1">
                {accessibleGroupsList.map((grp) => {
                  const isCurrent = grp.level === activeLevel && grp.grade === activeGrade && grp.group === activeGroup;
                  return (
                    <button
                      key={grp.key}
                      type="button"
                      onClick={() => handleSelectGroup(grp)}
                      className={cn(
                        "w-full text-left p-4 sm:p-5 rounded-2xl border-2 transition-all flex flex-col justify-between cursor-pointer relative group",
                        isCurrent
                          ? "border-blue-900 bg-blue-50/70 text-blue-950 ring-2 ring-blue-900/15 shadow-sm"
                          : "border-slate-200 bg-white hover:border-blue-400 hover:bg-slate-50/80 hover:shadow-md hover:scale-[1.01] text-slate-800"
                      )}
                    >
                      <div className="flex items-start justify-between gap-2 w-full mb-3">
                        <span className={cn(
                          "text-[10px] sm:text-xs font-black uppercase px-2.5 py-1 rounded-lg tracking-wider",
                          isCurrent ? "bg-blue-900 text-white" : "bg-slate-100 text-slate-600 group-hover:bg-blue-100 group-hover:text-blue-700 transition-colors"
                        )}>
                          {grp.level}
                        </span>

                        {isCurrent && (
                          <span className="flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-md bg-blue-900 text-white tracking-wider">
                            <Check size={12} /> Activo
                          </span>
                        )}
                      </div>

                      <div className="flex items-baseline justify-between w-full">
                        <h4 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900">
                          {grp.grade} "{grp.group}"
                        </h4>
                        <span className="text-xs font-bold text-blue-600 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5">
                          Elegir <ChevronRight size={14} />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          </div>
        )}

        {/* Modal Minimalista: Confirmación de Sincronización de Actividades a Calificaciones */}
        {isSyncConfirmModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={handleCancelSyncModal}
              className="absolute inset-0 bg-slate-950/40 backdrop-blur-xs"
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 8 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 8 }}
              className="relative w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200/90 p-5 sm:p-6 z-10 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <p className="text-xs sm:text-sm text-slate-700 font-medium leading-relaxed">
                  Esta acción actualizará las calificaciones del periodo actual en base a las actividades registradas. Si cancelas, no se realizará ninguna sincronización a calificaciones.
                </p>
                <button
                  type="button"
                  onClick={handleCancelSyncModal}
                  className="p-1 -mr-1 -mt-1 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer shrink-0"
                  title="Cerrar"
                >
                  <X size={16} />
                </button>
              </div>

              <p className="text-xs sm:text-sm font-bold text-slate-900">
                ¿Deseas continuar con la sincronización o cancelar?
              </p>

              {/* Acciones */}
              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleCancelSyncModal}
                  disabled={isSyncingActivities}
                  className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={handleConfirmSync}
                  disabled={isSyncingActivities}
                  className="px-4 py-2 bg-blue-900 hover:bg-blue-950 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition-all shadow-sm shadow-blue-900/20 flex items-center gap-1.5 active:scale-95 cursor-pointer"
                >
                  {isSyncingActivities ? (
                    <div className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                  ) : (
                    <Check size={14} strokeWidth={3} />
                  )}
                  <span>Continuar</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {/* Modal Minimalista: Fechas de Faltas del Alumno (Sin título) */}
        {absenceDatesModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setAbsenceDatesModal(null)}
              className="absolute inset-0 bg-slate-950/40 backdrop-blur-xs"
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 8 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 8 }}
              className="relative w-full max-w-sm bg-white rounded-2xl shadow-2xl border border-slate-200/90 p-5 z-10 space-y-3"
            >
              {/* Encabezado minimalista: Nombre del alumno y botón cerrar (sin título) */}
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <div className="min-w-0 pr-2">
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-tight truncate">
                    {absenceDatesModal.student.name} {[absenceDatesModal.student.lastName, absenceDatesModal.student.motherLastName].filter(Boolean).join(' ')}
                  </h4>
                  <p className="text-[10px] text-rose-600 font-bold">
                    {absenceDatesModal.absences.length} {absenceDatesModal.absences.length === 1 ? 'falta registrada' : 'faltas registradas'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setAbsenceDatesModal(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer shrink-0"
                  title="Cerrar"
                >
                  <X size={16} />
                </button>
              </div>

              {/* Lista minimalista de fechas */}
              <div className="max-h-60 overflow-y-auto space-y-1.5 pr-0.5">
                {absenceDatesModal.absences.map((att, idx) => {
                  const [y, m, d] = (att.date || '').split('-').map(Number);
                  let formattedDate = att.date;
                  if (y && m && d) {
                    const dateObj = new Date(y, m - 1, d);
                    const raw = dateObj.toLocaleDateString('es-MX', {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric'
                    });
                    formattedDate = raw.charAt(0).toUpperCase() + raw.slice(1);
                  }

                  const p = att.period || getPeriodForDate(att.date, evalConfig.periodCount);
                  const periodName = evalConfig.periodNames?.[p - 1] || `${p}º Periodo`;

                  return (
                    <div
                      key={att.id || `${att.studentId}_${att.date}_${idx}`}
                      className="flex items-center justify-between p-2.5 bg-slate-50 border border-slate-100 rounded-xl text-xs hover:bg-slate-100/70 transition-colors"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                        <span className="font-bold text-slate-800 truncate">{formattedDate}</span>
                      </div>
                      <span className="text-[9px] font-black uppercase text-slate-500 bg-white border border-slate-200 px-1.5 py-0.5 rounded-md shrink-0 ml-2">
                        {periodName}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Botón Cerrar */}
              <div className="pt-1 flex justify-end">
                <button
                  type="button"
                  onClick={() => setAbsenceDatesModal(null)}
                  className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </motion.div>
          </div>
        )}

        {/* Modal: Finalizar Materia / Periodo (Secundaria / Bachillerato) */}
        {isFinalizeModalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => !isLocking && setIsFinalizeModalOpen(false)}
              className="absolute inset-0 bg-slate-950/40 backdrop-blur-xs"
            />
            <motion.div
              initial={{ scale: 0.95, opacity: 0, y: 8 }}
              animate={{ scale: 1, opacity: 1, y: 0 }}
              exit={{ scale: 0.95, opacity: 0, y: 8 }}
              className="relative w-full max-w-lg bg-white rounded-2xl shadow-2xl border border-slate-200/90 p-5 sm:p-6 z-10 space-y-4"
            >
              <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-amber-50 text-amber-600 rounded-xl border border-amber-200">
                    <Lock size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-black text-slate-900 uppercase tracking-tight">
                      Finalizar Calificaciones
                    </h3>
                    <p className="text-xs text-slate-500 font-semibold">
                      {evalConfig.periodNames?.[selectedBimestre - 1] || `Periodo ${selectedBimestre}`} • {activeLevel} {activeGrade}° "{activeGroup}"
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => !isLocking && setIsFinalizeModalOpen(false)}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer shrink-0"
                  title="Cerrar"
                >
                  <X size={18} />
                </button>
              </div>

              <p className="text-xs text-slate-600 leading-relaxed">
                En {activeLevel}, el bloqueo se realiza por materia para permitir que cada docente capture calificaciones de forma independiente. Selecciona la materia que deseas finalizar:
              </p>

              <div className="max-h-64 overflow-y-auto space-y-2 pr-1">
                {activeLevelSubjects.map((s) => {
                  const locked = isSubjectLockedInPeriod(selectedBimestre, s.id, s.name);
                  return (
                    <div
                      key={s.id}
                      className={cn(
                        "flex items-center justify-between p-3 rounded-xl border transition-all",
                        locked
                          ? "bg-slate-50/80 border-slate-200 text-slate-500"
                          : "bg-white border-slate-200 hover:border-blue-400 hover:shadow-xs"
                      )}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 pr-2">
                        <span
                          className={cn(
                            "w-2.5 h-2.5 rounded-full shrink-0",
                            locked ? "bg-amber-500" : "bg-emerald-500"
                          )}
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 truncate">
                            {s.name}
                          </p>
                          <p className="text-[10px] text-slate-500">
                            {locked ? "Calificaciones bloqueadas" : "Disponible para captura y edición"}
                          </p>
                        </div>
                      </div>

                      {locked ? (
                        <span className="px-2.5 py-1 bg-amber-50 text-amber-700 border border-amber-200 rounded-lg text-[10px] font-black uppercase tracking-wider flex items-center gap-1 shrink-0">
                          <Lock size={10} />
                          Finalizada
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleFinalize(s)}
                          disabled={isLocking || isSaving}
                          className="px-3 py-1.5 bg-blue-900 hover:bg-blue-950 text-white rounded-lg text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer disabled:opacity-50 shrink-0 flex items-center gap-1.5"
                        >
                          <Lock size={12} />
                          Finalizar
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Botones inferiores */}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setIsFinalizeModalOpen(false)}
                  disabled={isLocking}
                  className="px-3.5 py-2 text-xs font-bold text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl transition-all cursor-pointer disabled:opacity-50"
                >
                  Cancelar
                </button>

                {isSpecificTeacher && activeLevelSubjects.filter(s => !isSubjectLockedInPeriod(selectedBimestre, s.id, s.name)).length > 1 && (
                  <button
                    type="button"
                    onClick={() => handleFinalize('ALL')}
                    disabled={isLocking || isSaving}
                    className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs active:scale-95 cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
                  >
                    <Lock size={13} />
                    Finalizar todas mis materias
                  </button>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
