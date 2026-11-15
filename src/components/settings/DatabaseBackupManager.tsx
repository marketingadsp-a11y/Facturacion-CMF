import React, { useState, useRef } from 'react';
import { 
  Database, 
  Download, 
  Upload, 
  AlertTriangle, 
  CheckCircle2, 
  ShieldCheck, 
  Clock, 
  FileText, 
  RefreshCw, 
  X, 
  Loader2, 
  ArrowRight,
  Layers,
  FileCheck,
  AlertCircle
} from 'lucide-react';
import { toast } from 'react-toastify';
import { AppUser } from '../../types';
import { 
  ALL_FIRESTORE_COLLECTIONS, 
  generateFullDatabaseBackup, 
  downloadBackupJsonFile, 
  BackupMetadata 
} from '../../services/databaseBackupService';
import { 
  RestoreMode, 
  RestoreProgress, 
  validateBackupFileContent, 
  executeDatabaseRestore 
} from '../../services/databaseRestoreService';

interface DatabaseBackupManagerProps {
  currentUser: AppUser;
}

export default function DatabaseBackupManager({ currentUser }: DatabaseBackupManagerProps) {
  // Export State
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{
    currentCollection: string;
    percent: number;
    documentsExtracted: number;
  } | null>(null);

  // Restore Wizard State
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<1 | 2 | 3>(1);
  const [parsedBackup, setParsedBackup] = useState<BackupMetadata | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string>('');
  const [selectedMode, setSelectedMode] = useState<RestoreMode>('replace_all');
  const [confirmationInput, setConfirmationInput] = useState('');
  const [hasVerifiedSafetyBackup, setHasVerifiedSafetyBackup] = useState(false);

  // In-flight restore state
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<RestoreProgress | null>(null);
  const [restoreFinished, setRestoreFinished] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // ========================================================
  // EXPORT ACTION
  // ========================================================
  const handleExportDatabase = async (isPreSafetyBackup = false): Promise<BackupMetadata | null> => {
    setIsExporting(true);
    setExportProgress({
      currentCollection: 'Iniciando...',
      percent: 0,
      documentsExtracted: 0
    });

    try {
      const backup = await generateFullDatabaseBackup(currentUser, (p) => {
        setExportProgress({
          currentCollection: p.currentCollection,
          percent: p.percent,
          documentsExtracted: p.documentsExtracted
        });
      });

      const prefix = isPreSafetyBackup 
        ? 'Control_Integral_Escolar_Respaldo_Seguridad_PreRestauracion' 
        : 'Control_Integral_Escolar_Respaldo';

      const fileName = downloadBackupJsonFile(backup, prefix);

      if (!isPreSafetyBackup) {
        toast.success(`¡Respaldo descargado con éxito! Archivo: ${fileName}`);
      }
      return backup;
    } catch (error: any) {
      console.error('Error al generar respaldo:', error);
      toast.error(`Error al generar el respaldo: ${error.message || 'Error de lectura'}`);
      return null;
    } finally {
      setIsExporting(false);
      setTimeout(() => setExportProgress(null), 2500);
    }
  };

  // ========================================================
  // FILE SELECTION FOR RESTORE
  // ========================================================
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFileName(file.name);
    const reader = new FileReader();

    reader.onload = (event) => {
      const content = event.target?.result as string;
      const validation = validateBackupFileContent(content);

      if (!validation.isValid || !validation.backup) {
        toast.error(validation.errorMessage || 'Archivo de respaldo inválido');
        setParsedBackup(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
        return;
      }

      setParsedBackup(validation.backup);
      setWizardStep(1);
      setConfirmationInput('');
      setHasVerifiedSafetyBackup(false);
      setIsWizardOpen(true);
      toast.info(`Archivo "${file.name}" cargado. Procediendo a validación.`);
    };

    reader.onerror = () => {
      toast.error('Error al leer el archivo seleccionado');
    };

    reader.readAsText(file);
  };

  // ========================================================
  // EXECUTE RESTORE WORKFLOW
  // ========================================================
  const handleStartRestore = async () => {
    if (!parsedBackup) return;

    if (confirmationInput.trim().toUpperCase() !== 'RESTAURAR') {
      toast.warning('Debes escribir la palabra RESTAURAR para autorizar.');
      return;
    }

    // 1. Mandatory Safety Backup
    setIsRestoring(true);
    setRestoreProgress({
      phase: 'backing_up',
      currentCollection: 'Generando respaldo previo de seguridad...',
      processedCollections: 0,
      totalCollections: ALL_FIRESTORE_COLLECTIONS.length,
      processedDocuments: 0,
      totalDocuments: 0,
      percent: 2,
      statusMessage: 'Descargando copia de seguridad del estado actual antes de modificar la base de datos...'
    });

    try {
      // Create and download safety backup
      const safetyBackup = await handleExportDatabase(true);
      if (!safetyBackup) {
        throw new Error('No se pudo completar el respaldo previo de seguridad.');
      }

      toast.info('Copia de seguridad previa guardada. Iniciando restauración de datos...');

      // 2. Execute Restore
      await executeDatabaseRestore(parsedBackup, selectedMode, currentUser.id, (p) => {
        setRestoreProgress(p);
      });

      setRestoreFinished(true);
      toast.success('¡Base de datos restaurada exitosamente!');
    } catch (err: any) {
      console.error('Fallo en la restauración:', err);
      toast.error(`Error en la restauración: ${err.message || 'Error desconocido'}`);
    } finally {
      setIsRestoring(false);
    }
  };

  const handleCloseWizard = () => {
    if (isRestoring) return;
    setIsWizardOpen(false);
    setParsedBackup(null);
    setSelectedFileName('');
    setRestoreFinished(false);
    setRestoreProgress(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 to-blue-950 text-white rounded-2xl p-6 sm:p-7 shadow-lg relative overflow-hidden border border-slate-800">
        <div className="absolute right-0 top-0 translate-x-12 -translate-y-8 w-64 h-64 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-blue-500/20 text-blue-200 border border-blue-400/30 text-[10px] font-black uppercase tracking-wider">
              <ShieldCheck size={12} className="text-blue-300" />
              Acceso Exclusivo Superadministrador
            </div>
            <h2 className="text-xl sm:text-2xl font-black uppercase tracking-tight text-white flex items-center gap-2.5">
              <Database className="text-blue-400" size={24} />
              Respaldo y Restauración del Sistema
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
              Exporta una copia íntegra de la base de datos de Cloud Firestore (calificaciones, alumnos, pagos, docentes, horarios, configuraciones) o regresa el sistema a un punto previo con control de versiones.
            </p>
          </div>
        </div>
      </div>

      {/* Main 2 Column Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* CARD 1: EXPORT */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 flex flex-col justify-between hover:shadow-md transition-shadow">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="p-3 bg-blue-50 text-blue-700 rounded-xl border border-blue-100">
                <Download size={22} />
              </div>
              <span className="text-[10px] font-black uppercase tracking-wider text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
                Seguro • Solo Lectura
              </span>
            </div>

            <div>
              <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
                Exportar Respaldo Completo
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Descarga un archivo JSON estructurado con el 100% de los datos de la escuela. Incluye metadatos de fechas nativas, ciclos, pagos y usuarios.
              </p>
            </div>

            <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/70 space-y-2">
              <p className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                <Layers size={13} className="text-blue-600" />
                Colecciones respaldadas ({ALL_FIRESTORE_COLLECTIONS.length}):
              </p>
              <p className="text-[10px] text-slate-500 font-medium leading-relaxed">
                Alumnos, Calificaciones, Asistencias, Pagos, Gastos, Ciclos Escolares, Materias, Docentes, Usuarios, Horarios, Credenciales, Bitácoras de Visitas y Candados de Evaluación.
              </p>
            </div>
          </div>

          <div className="pt-6 mt-4 border-t border-slate-100">
            {exportProgress ? (
              <div className="space-y-2">
                <div className="flex justify-between text-xs font-bold text-slate-700">
                  <span className="truncate pr-2">{exportProgress.currentCollection}</span>
                  <span>{exportProgress.percent}%</span>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                  <div 
                    className="bg-blue-600 h-2.5 rounded-full transition-all duration-300" 
                    style={{ width: `${exportProgress.percent}%` }}
                  />
                </div>
                <p className="text-[10px] text-slate-500 text-center font-medium">
                  {exportProgress.documentsExtracted} documentos extraídos
                </p>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => handleExportDatabase(false)}
                disabled={isExporting || isRestoring}
                className="w-full py-3 bg-blue-900 hover:bg-blue-950 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-50"
              >
                <Download size={15} />
                <span>Descargar Respaldo Completo</span>
              </button>
            )}
          </div>
        </div>

        {/* CARD 2: RESTORE */}
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-sm p-6 flex flex-col justify-between hover:shadow-md transition-shadow">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="p-3 bg-amber-50 text-amber-700 rounded-xl border border-amber-200">
                <Upload size={22} />
              </div>
              <span className="text-[10px] font-black uppercase tracking-wider text-rose-700 bg-rose-50 px-2.5 py-1 rounded-full border border-rose-200">
                Zona Crítica • Doble Confirmación
              </span>
            </div>

            <div>
              <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
                Restaurar Base de Datos
              </h3>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                Sube un archivo de exportación previamente generado para devolver el sistema al punto exacto o fusionar registros faltantes.
              </p>
            </div>

            <div className="bg-amber-50/70 rounded-xl p-3.5 border border-amber-200/80 space-y-1.5">
              <p className="text-[11px] font-bold text-amber-900 flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-amber-700" />
                Protección Automática Incluida:
              </p>
              <p className="text-[10px] text-amber-800 font-medium leading-relaxed">
                Antes de aplicar cualquier cambio, el sistema descargará en tu equipo un respaldo de seguridad del estado actual.
              </p>
            </div>
          </div>

          <div className="pt-6 mt-4 border-t border-slate-100">
            <input
              type="file"
              ref={fileInputRef}
              accept=".json"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isExporting || isRestoring}
              className="w-full py-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-50"
            >
              <Upload size={15} />
              <span>Seleccionar Archivo de Respaldo (.json)</span>
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================
          MODAL WIZARD: 3-STAGE RESTORE ASSISTANT
         ======================================================== */}
      {isWizardOpen && parsedBackup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div 
            onClick={handleCloseWizard}
            className="absolute inset-0 bg-slate-950/60 backdrop-blur-xs" 
          />
          <div className="relative w-full max-w-xl bg-white rounded-2xl shadow-2xl border border-slate-200/90 p-6 z-10 space-y-5 max-h-[90vh] overflow-y-auto">
            
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-slate-100 pb-4">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-amber-100 text-amber-800 rounded-xl border border-amber-200">
                  <Database size={20} />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 uppercase tracking-tight">
                    Asistente de Restauración de Base de Datos
                  </h3>
                  <p className="text-xs text-slate-500 font-semibold truncate max-w-sm">
                    Archivo: {selectedFileName}
                  </p>
                </div>
              </div>
              {!isRestoring && (
                <button
                  type="button"
                  onClick={handleCloseWizard}
                  className="p-1 text-slate-400 hover:text-slate-700 rounded-lg transition-colors cursor-pointer"
                >
                  <X size={20} />
                </button>
              )}
            </div>

            {/* Stepper Navigation (1 -> 2 -> 3) */}
            {!restoreFinished && !isRestoring && (
              <div className="grid grid-cols-3 gap-2 border-b border-slate-100 pb-3 text-center">
                <div className={`p-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${wizardStep === 1 ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'text-slate-400'}`}>
                  <span>1. Inspección</span>
                </div>
                <div className={`p-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${wizardStep === 2 ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'text-slate-400'}`}>
                  <span>2. Modo</span>
                </div>
                <div className={`p-2 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${wizardStep === 3 ? 'bg-blue-50 text-blue-700 border border-blue-200' : 'text-slate-400'}`}>
                  <span>3. Confirmación</span>
                </div>
              </div>
            )}

            {/* In-Flight Progress View */}
            {isRestoring && restoreProgress && (
              <div className="py-8 px-4 text-center space-y-4">
                <div className="w-14 h-14 border-4 border-blue-200 border-t-blue-600 rounded-full animate-spin mx-auto" />
                <div className="space-y-1">
                  <h4 className="text-sm font-black uppercase text-slate-900 tracking-wider">
                    {restoreProgress.currentCollection}
                  </h4>
                  <p className="text-xs text-slate-500 font-medium">
                    {restoreProgress.statusMessage}
                  </p>
                </div>
                <div className="w-full bg-slate-100 rounded-full h-3 overflow-hidden">
                  <div 
                    className="bg-blue-600 h-3 rounded-full transition-all duration-300"
                    style={{ width: `${restoreProgress.percent}%` }}
                  />
                </div>
                <p className="text-[11px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">
                  ⚠️ Por favor no cierres esta pestaña ni recargues la página mientras el proceso concluye.
                </p>
              </div>
            )}

            {/* Success Finished View */}
            {restoreFinished && (
              <div className="py-8 px-4 text-center space-y-4">
                <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto border border-emerald-200">
                  <CheckCircle2 size={32} />
                </div>
                <div className="space-y-1">
                  <h4 className="text-base font-black uppercase text-slate-900 tracking-tight">
                    ¡Restauración Concluida con Éxito!
                  </h4>
                  <p className="text-xs text-slate-600 max-w-md mx-auto">
                    Los datos de la base de datos han sido restablecidos. Es necesario recargar el sistema para actualizar las vistas y cachés locales.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="px-6 py-2.5 bg-blue-900 hover:bg-blue-950 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md cursor-pointer"
                >
                  Recargar Sistema Ahora
                </button>
              </div>
            )}

            {/* STEP 1: FILE INSPECTION */}
            {!isRestoring && !restoreFinished && wizardStep === 1 && (
              <div className="space-y-4">
                <div className="p-4 bg-slate-50 rounded-xl border border-slate-200/80 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <FileCheck size={16} className="text-emerald-600" />
                    <span>Metadatos del Respaldo Verificados:</span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Fecha de exportación:</span>
                      <span className="font-semibold text-slate-800">
                        {new Date(parsedBackup.exportedAt).toLocaleString('es-MX')}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Exportado por:</span>
                      <span className="font-semibold text-slate-800 truncate block">
                        {parsedBackup.exportedBy?.name || 'Administrador'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Total de Colecciones:</span>
                      <span className="font-semibold text-slate-800">
                        {parsedBackup.stats?.totalCollections || Object.keys(parsedBackup.collections).length}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block text-[10px] uppercase font-bold">Total de Documentos:</span>
                      <span className="font-black text-blue-900">
                        {parsedBackup.stats?.totalDocuments || 'Varios miles'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Collection breakdown preview */}
                <div className="space-y-1.5">
                  <label className="text-[11px] font-bold text-slate-700 uppercase">
                    Resumen por colección encontrada:
                  </label>
                  <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl p-2 space-y-1 bg-white">
                    {Object.keys(parsedBackup.collections || {}).map(col => (
                      <div key={col} className="flex items-center justify-between text-xs px-2 py-1 hover:bg-slate-50 rounded">
                        <span className="font-medium text-slate-700">{col}</span>
                        <span className="font-black text-slate-900 bg-slate-100 px-2 py-0.5 rounded text-[10px]">
                          {(parsedBackup.collections[col] || []).length} docs
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    type="button"
                    onClick={() => setWizardStep(2)}
                    className="px-5 py-2.5 bg-blue-900 hover:bg-blue-950 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <span>Continuar a Selección de Modo</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: MODE SELECTION */}
            {!isRestoring && !restoreFinished && wizardStep === 2 && (
              <div className="space-y-4">
                <p className="text-xs text-slate-600 font-medium">
                  Elige cómo deseas que el sistema aplique los datos de este respaldo sobre la base de datos actual:
                </p>

                <div className="space-y-3">
                  {/* Mode A: Replace All */}
                  <label 
                    onClick={() => setSelectedMode('replace_all')}
                    className={`block p-4 rounded-xl border-2 transition-all cursor-pointer ${
                      selectedMode === 'replace_all'
                        ? 'border-rose-500 bg-rose-50/40 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <input 
                            type="radio" 
                            name="restore_mode" 
                            checked={selectedMode === 'replace_all'} 
                            onChange={() => setSelectedMode('replace_all')}
                            className="text-rose-600 focus:ring-rose-500"
                          />
                          <span className="font-black text-slate-900 text-xs sm:text-sm uppercase tracking-tight">
                            Opción A: Reemplazo Total (Estado Exacto)
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 pl-6 leading-relaxed">
                          Limpia las colecciones activas y restablece exactamente lo que contenía el archivo. Cualquier registro creado con posterioridad al respaldo será eliminado.
                        </p>
                      </div>
                      <span className="text-[9px] font-black uppercase text-rose-700 bg-rose-100 border border-rose-200 px-2 py-0.5 rounded-full shrink-0">
                        Destructivo
                      </span>
                    </div>
                  </label>

                  {/* Mode B: Merge Incremental */}
                  <label 
                    onClick={() => setSelectedMode('merge_incremental')}
                    className={`block p-4 rounded-xl border-2 transition-all cursor-pointer ${
                      selectedMode === 'merge_incremental'
                        ? 'border-blue-500 bg-blue-50/40 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <input 
                            type="radio" 
                            name="restore_mode" 
                            checked={selectedMode === 'merge_incremental'} 
                            onChange={() => setSelectedMode('merge_incremental')}
                            className="text-blue-600 focus:ring-blue-500"
                          />
                          <span className="font-black text-slate-900 text-xs sm:text-sm uppercase tracking-tight">
                            Opción B: Fusión Incremental (Sobrescritura / Merge)
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 pl-6 leading-relaxed">
                          Sobrescribe los registros coincidentes y agrega los faltantes. No borra ningún documento nuevo que haya sido creado posteriormente.
                        </p>
                      </div>
                      <span className="text-[9px] font-black uppercase text-blue-700 bg-blue-100 border border-blue-200 px-2 py-0.5 rounded-full shrink-0">
                        Conservativo
                      </span>
                    </div>
                  </label>
                </div>

                <div className="flex justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => setWizardStep(1)}
                    className="px-4 py-2.5 text-slate-600 hover:text-slate-900 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    onClick={() => setWizardStep(3)}
                    className="px-5 py-2.5 bg-blue-900 hover:bg-blue-950 text-white rounded-xl text-xs font-black uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <span>Continuar a Confirmación</span>
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: MANDATORY SAFETY BACKUP & CONFIRMATION */}
            {!isRestoring && !restoreFinished && wizardStep === 3 && (
              <div className="space-y-4">
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-900">
                    <AlertTriangle size={16} className="text-amber-700 shrink-0" />
                    <span>Salvaguarda Automática Obligatoria</span>
                  </div>
                  <p className="text-xs text-amber-800 leading-relaxed">
                    Al confirmar, el sistema automáticamente generará y descargará en tu navegador un respaldo completo de seguridad con el nombre <strong>Control_Integral_Escolar_Respaldo_Seguridad_PreRestauracion_...json</strong> antes de aplicar cualquier cambio.
                  </p>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-black uppercase tracking-wider text-slate-700 block">
                    Modo Seleccionado:
                  </label>
                  <div className={`p-3 rounded-lg border font-bold text-xs ${selectedMode === 'replace_all' ? 'bg-rose-50 text-rose-900 border-rose-200' : 'bg-blue-50 text-blue-900 border-blue-200'}`}>
                    {selectedMode === 'replace_all' ? '🔴 Opción A: Reemplazo Total (Estado Exacto)' : '🟡 Opción B: Fusión Incremental (Merge)'}
                  </div>
                </div>

                <div className="space-y-2 pt-2">
                  <label className="text-xs font-black text-slate-900 uppercase tracking-tight block">
                    Para autorizar, escribe la palabra <span className="text-rose-700 font-mono">RESTAURAR</span> a continuación:
                  </label>
                  <input
                    type="text"
                    value={confirmationInput}
                    onChange={(e) => setConfirmationInput(e.target.value)}
                    placeholder="Escribe RESTAURAR"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 focus:border-rose-600 focus:ring-1 focus:ring-rose-600 text-sm font-bold tracking-wider"
                  />
                </div>

                <div className="flex justify-between pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setWizardStep(2)}
                    className="px-4 py-2.5 text-slate-600 hover:text-slate-900 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Volver
                  </button>
                  <button
                    type="button"
                    onClick={handleStartRestore}
                    disabled={confirmationInput.trim().toUpperCase() !== 'RESTAURAR'}
                    className="px-6 py-2.5 bg-rose-700 hover:bg-rose-800 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-md flex items-center gap-2 cursor-pointer disabled:opacity-40"
                  >
                    <RefreshCw size={14} />
                    <span>Autorizar y Restaurar</span>
                  </button>
                </div>
              </div>
            )}

          </div>
        </div>
      )}
    </div>
  );
}
