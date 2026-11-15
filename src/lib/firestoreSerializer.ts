import { Timestamp } from 'firebase/firestore';

export interface SerializedTimestamp {
  __type: 'Timestamp';
  seconds: number;
  nanoseconds: number;
}

/**
 * Recursively converts Firestore Timestamps and special types into a serializable plain object format.
 */
export function serializeFirestoreData(value: any): any {
  if (value === null || value === undefined) {
    return value;
  }

  // Check if it's a Firestore Timestamp instance or has toDate/seconds structure
  if (value instanceof Timestamp) {
    return {
      __type: 'Timestamp',
      seconds: value.seconds,
      nanoseconds: value.nanoseconds
    } as SerializedTimestamp;
  }

  if (typeof value === 'object' && typeof value.toDate === 'function' && typeof value.seconds === 'number') {
    return {
      __type: 'Timestamp',
      seconds: value.seconds,
      nanoseconds: value.nanoseconds || 0
    } as SerializedTimestamp;
  }

  if (value instanceof Date) {
    const ts = Timestamp.fromDate(value);
    return {
      __type: 'Timestamp',
      seconds: ts.seconds,
      nanoseconds: ts.nanoseconds
    } as SerializedTimestamp;
  }

  if (Array.isArray(value)) {
    return value.map(serializeFirestoreData);
  }

  if (typeof value === 'object') {
    const serialized: Record<string, any> = {};
    for (const key of Object.keys(value)) {
      serialized[key] = serializeFirestoreData(value[key]);
    }
    return serialized;
  }

  return value;
}

/**
 * Recursively reconstructs native Firestore Timestamp instances from serialized objects.
 */
export function deserializeFirestoreData(value: any): any {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'object') {
    if (value.__type === 'Timestamp' && typeof value.seconds === 'number') {
      return new Timestamp(value.seconds, value.nanoseconds || 0);
    }

    if (Array.isArray(value)) {
      return value.map(deserializeFirestoreData);
    }

    const deserialized: Record<string, any> = {};
    for (const key of Object.keys(value)) {
      deserialized[key] = deserializeFirestoreData(value[key]);
    }
    return deserialized;
  }

  return value;
}
