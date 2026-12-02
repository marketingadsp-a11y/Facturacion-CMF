import { collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import { serializeFirestoreData } from '../lib/firestoreSerializer';
import { AppUser } from '../types';

export const ALL_FIRESTORE_COLLECTIONS = [
  'settings',
  'cycles',
  'users',
  'subjects',
  'students',
  'grades',
  'attendance',
  'student_attendance_records',
  'attendance_logs',
  'payments',
  'expenses',
  'chargeCatalogs',
  'courses',
  'schedules',
  'schedule_contracts',
  'employees',
  'announcements',
  'enrollments',
  'teacherActivities',
  'reception_visits',
  'substitutions',
  'bimestreLocks',
  'student_followups'
] as const;

export interface BackupMetadata {
  system: string;
  schemaVersion: string;
  exportedAt: string;
  exportedBy: {
    uid: string;
    email: string;
    name: string;
  };
  stats: {
    totalCollections: number;
    totalDocuments: number;
    collectionCounts: Record<string, number>;
  };
  collections: Record<string, Record<string, any>[]>;
}

export interface BackupProgressCallback {
  (progress: {
    currentCollection: string;
    completedCollections: number;
    totalCollections: number;
    percent: number;
    documentsExtracted: number;
  }): void;
}

/**
 * Formats a Date object to YYYY-MM-DD_HH-mm-ss string using local time
 */
export function getBackupTimestampString(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const yyyy = date.getFullYear();
  const mm = pad(date.getMonth() + 1);
  const dd = pad(date.getDate());
  const hh = pad(date.getHours());
  const min = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${yyyy}-${mm}-${dd}_${hh}-${min}-${ss}`;
}

/**
 * Generates the full database JSON object from Firestore
 */
export async function generateFullDatabaseBackup(
  userProfile: AppUser,
  onProgress?: BackupProgressCallback
): Promise<BackupMetadata> {
  const collectionsData: Record<string, Record<string, any>[]> = {};
  const collectionCounts: Record<string, number> = {};
  let totalDocuments = 0;
  const totalCollections = ALL_FIRESTORE_COLLECTIONS.length;

  for (let i = 0; i < totalCollections; i++) {
    const colName = ALL_FIRESTORE_COLLECTIONS[i];

    if (onProgress) {
      onProgress({
        currentCollection: colName,
        completedCollections: i,
        totalCollections,
        percent: Math.round((i / totalCollections) * 100),
        documentsExtracted: totalDocuments
      });
    }

    try {
      const snap = await getDocs(collection(db, colName));
      const docsList: Record<string, any>[] = [];

      snap.docs.forEach((docSnap) => {
        const rawData = docSnap.data();
        const serialized = serializeFirestoreData({
          ...rawData,
          _id: docSnap.id
        });
        docsList.push(serialized);
      });

      collectionsData[colName] = docsList;
      collectionCounts[colName] = docsList.length;
      totalDocuments += docsList.length;
    } catch (err) {
      console.error(`Error al respaldar colección ${colName}:`, err);
      collectionsData[colName] = [];
      collectionCounts[colName] = 0;
    }

    // Micro-delay to avoid freezing the UI thread on large databases
    await new Promise((r) => setTimeout(r, 15));
  }

  if (onProgress) {
    onProgress({
      currentCollection: 'Completado',
      completedCollections: totalCollections,
      totalCollections,
      percent: 100,
      documentsExtracted: totalDocuments
    });
  }

  const backup: BackupMetadata = {
    system: 'Control Integral Escolar',
    schemaVersion: '1.0',
    exportedAt: new Date().toISOString(),
    exportedBy: {
      uid: userProfile.id,
      email: userProfile.email || '',
      name: userProfile.name || 'Superadministrador'
    },
    stats: {
      totalCollections,
      totalDocuments,
      collectionCounts
    },
    collections: collectionsData
  };

  return backup;
}

/**
 * Triggers the browser download of the backup object as a .json file
 */
export function downloadBackupJsonFile(backup: BackupMetadata, prefix: string = 'Control_Integral_Escolar_Respaldo'): string {
  const timestamp = getBackupTimestampString(new Date(backup.exportedAt));
  const fileName = `${prefix}_${timestamp}.json`;

  const jsonString = JSON.stringify(backup, null, 2);
  const blob = new Blob([jsonString], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  return fileName;
}
