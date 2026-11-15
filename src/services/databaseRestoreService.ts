import { 
  collection, 
  getDocs, 
  doc, 
  writeBatch, 
  WriteBatch 
} from 'firebase/firestore';
import { db } from '../firebase';
import { deserializeFirestoreData } from '../lib/firestoreSerializer';
import { ALL_FIRESTORE_COLLECTIONS, BackupMetadata } from './databaseBackupService';

export type RestoreMode = 'replace_all' | 'merge_incremental';

export interface RestoreProgress {
  phase: 'idle' | 'validating' | 'backing_up' | 'purging' | 'restoring' | 'completed' | 'error';
  currentCollection: string;
  processedCollections: number;
  totalCollections: number;
  processedDocuments: number;
  totalDocuments: number;
  percent: number;
  statusMessage: string;
}

export interface RestoreProgressCallback {
  (progress: RestoreProgress): void;
}

export interface ValidationResult {
  isValid: boolean;
  errorMessage?: string;
  backup?: BackupMetadata;
}

const BATCH_SIZE = 350;

/**
 * Validates the uploaded file to ensure it matches the Control Integral Escolar backup schema
 */
export function validateBackupFileContent(jsonText: string): ValidationResult {
  try {
    const data = JSON.parse(jsonText);

    if (!data || typeof data !== 'object') {
      return { isValid: false, errorMessage: 'El archivo no contiene un JSON válido.' };
    }

    if (data.system !== 'Control Integral Escolar') {
      return { 
        isValid: false, 
        errorMessage: `El archivo no pertenece al sistema Control Integral Escolar (sistema reportado: ${data.system || 'Desconocido'}).` 
      };
    }

    if (!data.collections || typeof data.collections !== 'object') {
      return { isValid: false, errorMessage: 'El archivo no contiene la estructura de colecciones requerida.' };
    }

    return { isValid: true, backup: data as BackupMetadata };
  } catch (err: any) {
    return { isValid: false, errorMessage: `Error al procesar el archivo: ${err.message || 'JSON corrupto'}` };
  }
}

/**
 * Executes a list of batch operations in chunks to respect Firestore limits
 */
async function commitBatches(batches: Array<(b: WriteBatch) => void>, onChunkCommitted?: (count: number) => void) {
  for (let i = 0; i < batches.length; i += BATCH_SIZE) {
    const chunk = batches.slice(i, i + BATCH_SIZE);
    const batch = writeBatch(db);
    chunk.forEach(op => op(batch));
    await batch.commit();
    if (onChunkCommitted) {
      onChunkCommitted(chunk.length);
    }
    // Yield to event loop to allow UI updates
    await new Promise(r => setTimeout(r, 20));
  }
}

/**
 * Executes the database restoration workflow
 */
export async function executeDatabaseRestore(
  backup: BackupMetadata,
  mode: RestoreMode,
  currentUserId: string,
  onProgress: RestoreProgressCallback
): Promise<void> {
  const collectionsInBackup = Object.keys(backup.collections || {});
  const totalCollections = collectionsInBackup.length;
  let totalDocsToInsert = 0;
  collectionsInBackup.forEach(col => {
    totalDocsToInsert += (backup.collections[col] || []).length;
  });

  // Protect window from accidental closure
  const handleBeforeUnload = (e: BeforeUnloadEvent) => {
    e.preventDefault();
    e.returnValue = 'La restauración de la base de datos está en curso. Si sales, la base de datos quedará incompleta.';
    return e.returnValue;
  };
  window.addEventListener('beforeunload', handleBeforeUnload);

  try {
    // ========================================================
    // FASE 1: PURGA (Solo en Reemplazo Total)
    // ========================================================
    if (mode === 'replace_all') {
      onProgress({
        phase: 'purging',
        currentCollection: 'Iniciando limpieza...',
        processedCollections: 0,
        totalCollections: ALL_FIRESTORE_COLLECTIONS.length,
        processedDocuments: 0,
        totalDocuments: totalDocsToInsert,
        percent: 5,
        statusMessage: 'Limpiando datos actuales para restablecer el punto exacto...'
      });

      const purgeBatches: Array<(b: WriteBatch) => void> = [];

      for (let i = 0; i < ALL_FIRESTORE_COLLECTIONS.length; i++) {
        const colName = ALL_FIRESTORE_COLLECTIONS[i];
        
        onProgress({
          phase: 'purging',
          currentCollection: colName,
          processedCollections: i,
          totalCollections: ALL_FIRESTORE_COLLECTIONS.length,
          processedDocuments: 0,
          totalDocuments: totalDocsToInsert,
          percent: Math.min(25, Math.round((i / ALL_FIRESTORE_COLLECTIONS.length) * 20) + 5),
          statusMessage: `Limpiando colección: ${colName}...`
        });

        const snap = await getDocs(collection(db, colName));
        snap.docs.forEach(d => {
          // Documentos inmunes para no romper sesión de administrador ni configuración institucional durante el borrado
          if (colName === 'users' && d.id === currentUserId) return;
          if (colName === 'settings' && d.id === 'general') return;

          purgeBatches.push(batch => batch.delete(doc(db, colName, d.id)));
        });

        await new Promise(r => setTimeout(r, 10));
      }

      if (purgeBatches.length > 0) {
        onProgress({
          phase: 'purging',
          currentCollection: 'Aplicando purga en base de datos...',
          processedCollections: ALL_FIRESTORE_COLLECTIONS.length,
          totalCollections: ALL_FIRESTORE_COLLECTIONS.length,
          processedDocuments: 0,
          totalDocuments: totalDocsToInsert,
          percent: 28,
          statusMessage: `Eliminando ${purgeBatches.length} registros anteriores...`
        });
        await commitBatches(purgeBatches);
      }
    }

    // ========================================================
    // FASE 2: INSERCIÓN / RESTAURACIÓN DE DOCUMENTOS
    // ========================================================
    onProgress({
      phase: 'restoring',
      currentCollection: 'Iniciando restauración...',
      processedCollections: 0,
      totalCollections,
      processedDocuments: 0,
      totalDocuments: totalDocsToInsert,
      percent: mode === 'replace_all' ? 30 : 10,
      statusMessage: 'Preparando inserción de documentos del respaldo...'
    });

    const restoreBatches: Array<(b: WriteBatch) => void> = [];
    let docsPrepared = 0;

    for (let cIdx = 0; cIdx < totalCollections; cIdx++) {
      const colName = collectionsInBackup[cIdx];
      const docList = backup.collections[colName] || [];

      for (const item of docList) {
        const docId = item._id;
        if (!docId) continue;

        const cleanData = { ...item };
        delete cleanData._id;

        const deserializedData = deserializeFirestoreData(cleanData);

        restoreBatches.push(batch => {
          const docRef = doc(db, colName, docId);
          // If in merge mode or if it's the protected admin user/settings, use merge: true
          if (mode === 'merge_incremental' || (colName === 'users' && docId === currentUserId) || (colName === 'settings' && docId === 'general')) {
            batch.set(docRef, deserializedData, { merge: true });
          } else {
            batch.set(docRef, deserializedData);
          }
        });

        docsPrepared++;
      }
    }

    let docsCommitted = 0;
    const basePercent = mode === 'replace_all' ? 30 : 10;
    const percentRange = 100 - basePercent - 5;

    await commitBatches(restoreBatches, (chunkCount) => {
      docsCommitted += chunkCount;
      const progressRatio = totalDocsToInsert > 0 ? (docsCommitted / totalDocsToInsert) : 1;
      const currentPercent = Math.min(95, Math.round(basePercent + (progressRatio * percentRange)));

      onProgress({
        phase: 'restoring',
        currentCollection: `Escribiendo registros (${docsCommitted}/${totalDocsToInsert})`,
        processedCollections: totalCollections,
        totalCollections,
        processedDocuments: docsCommitted,
        totalDocuments: totalDocsToInsert,
        percent: currentPercent,
        statusMessage: `Restaurando datos: ${docsCommitted} de ${totalDocsToInsert} documentos guardados...`
      });
    });

    onProgress({
      phase: 'completed',
      currentCollection: 'Finalizado',
      processedCollections: totalCollections,
      totalCollections,
      processedDocuments: totalDocsToInsert,
      totalDocuments: totalDocsToInsert,
      percent: 100,
      statusMessage: '¡Restauración completada exitosamente!'
    });

  } catch (error: any) {
    console.error('Error durante la restauración de la base de datos:', error);
    onProgress({
      phase: 'error',
      currentCollection: 'Error',
      processedCollections: 0,
      totalCollections: 0,
      processedDocuments: 0,
      totalDocuments: 0,
      percent: 0,
      statusMessage: `Error crítico en la restauración: ${error.message || 'Error desconocido'}`
    });
    throw error;
  } finally {
    window.removeEventListener('beforeunload', handleBeforeUnload);
  }
}
