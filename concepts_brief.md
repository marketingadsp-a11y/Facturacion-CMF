# Respaldo y Restauración Integral de Base de Datos (Cloud Firestore)

* **Document Version:** 2.0.0
* **Author:** marketingadsp-a11y
* **Date:** 2026-11-14
* **Status:** Ideation & Multi-Lens Brainstorm Synthesized
* **Target Audience:** Superadministrador, Dirección y Equipo de Ingeniería

---

## 1. Overview & Problem Statement

El sistema escolar requiere un mecanismo autónomo, confiable y seguro para la exportación completa del estado operativo de Cloud Firestore en un archivo JSON descargable con marca temporal (`Control_Integral_Escolar_Respaldo_YYYY-MM-DD_HH-mm-ss.json`), así como un motor de restauración interactivo que permita recuperar la base de datos bajo dos modalidades operativas:
1. **Reemplazo Total (Estado Exacto):** Limpieza previa de las colecciones activas y sobreescritura exacta con el contenido del respaldo.
2. **Fusión Incremental (Merge):** Inserción de documentos inexistentes y actualización de registros coincidentes sin eliminar documentos creados con posterioridad.

Para prevenir desastres por error humano o pérdida de datos accidental, el módulo implementa una **política de seguridad de 3 compuertas**:
- Respaldo de seguridad mandatorio y automático del estado actual previo a cualquier alteración (`Control_Integral_Escolar_Respaldo_Seguridad_PreRestauracion_...json`).
- Selector explícito y diferenciado por colores del modo de restauración con advertencias de impacto.
- Validación de identidad y confirmación de seguridad escribiendo la palabra clave obligatoria `RESTAURAR`.

---

## 2. Multi-Lens Brainstorming Synthesis & Key Findings

### A. UX & Ergonomía (`egm-design`)
* **Ubicación en Navegación:** El módulo debe integrarse en la sección **Seguridad / Zona Crítica** de `Settings.tsx`, ya sea como un Card de alta visibilidad o como una pestaña dedicada "Respaldo y Restauración" exclusiva para el rol `Superadministrador`.
* **Asistente de Restauración en 3 Fases (Stepper Modal):**
  1. *Fase 1: Inspección y Carga:* Dropzone para archivo `.json`. Lectura instantánea de metadatos (fecha de creación, versión de esquema, conteo por colección y tamaño en KB). Previsualización de discrepancias.
  2. *Fase 2: Selección de Modo:* Tarjetas interactivas con código cromático:
     - 🔴 **Reemplazo Total:** Rojo de advertencia con badge "Destructivo". Explica que documentos ausentes en el archivo serán borrados.
     - 🟡 **Fusión Incremental:** Ámbar de precaución con badge "Conservativo". Explica que documentos nuevos se mantendrán y solo se actualizarán registros existentes.
  3. *Fase 3: Compuerta de Seguridad & Descarga Forzada:* Disparo del respaldo de seguridad automático. El botón de restauración permanece deshabilitado hasta que:
     - La descarga del respaldo previo haya iniciado y concluido satisfactoriamente.
     - El usuario marque el checkbox de verificación *"He verificado que el respaldo de seguridad previo se descargó"*.
     - El usuario escriba con exactitud `RESTAURAR` en mayúsculas.
* **Telemetría de Progreso Visual:** Barra de progreso interactiva con porcentaje global, indicador de colección en curso (`grades: 240/1200`), tiempo estimado y protección con `window.onbeforeunload` para impedir que el usuario cierre la pestaña o recargue el navegador mientras la transacción por lotes se ejecuta.

### B. Detalles del Codebase & Hallazgos Críticos (`egm-codebase-details`)
* **Conflicto en Reglas de Seguridad (`firestore.rules` - Pagos):**
  En `firestore.rules` línea 102:
  ```firestore
  match /payments/{paymentId} {
    allow delete: if false; // No physical deletes for payments
  }
  ```
  *Bloqueador detectado:* Si el usuario selecciona "Reemplazo Total", la ejecución cliente de `batch.delete()` sobre la colección `payments` fallará con `permission-denied` incluso siendo `Superadministrador`.
  *Solución:* Actualizar la regla a:
  ```firestore
  allow delete: if isAuthenticated() && isSuperAdmin();
  ```
* **El Problema del Auto-Bloqueo de Sesión (`users`):**
  Si "Reemplazo Total" borra la colección `users`, el documento del Superadministrador activo (`users/{uid}`) se destruiría temporalmente. Esto invalidaría instantáneamente las reglas de seguridad de Firestore y el hook `usePermissions`, bloqueando la restauración a la mitad del proceso.
  *Solución:* Lista de documentos inmunes (`immuneDocuments`): El documento `users/{currentUserUid}` y `settings/general` jamás se eliminan en la purga previa; se actualizan vía upsert (`setDoc(..., { merge: true })`).
* **Preservación de Tipos Nativos (Firestore `Timestamp`):**
  En Firestore, fechas como `createdAt` o `date` son instancias de `Timestamp`. Si se serializan en JSON plano y luego se restauran como objetos genéricos `{ seconds, nanoseconds }` o strings ISO, todas las funciones como `.toDate()`, filtros de ordenamiento `orderBy('createdAt')` y comparaciones fallarán.
  *Solución:* Protocolo de serialización/deserialización tipado:
  - Al exportar: Si `val instanceof Timestamp`, codificar como `{ __type: "Timestamp", seconds: val.seconds, nanoseconds: val.nanoseconds }`.
  - Al importar: Revivir automáticamente usando `new Timestamp(val.seconds, val.nanoseconds)`.

### C. Arquitectura Escéptica & Escala (`egm-zoom-out`)
* **Límites de Memoria en Navegador:** Para bases de datos escolares medianas/grandes, generar un archivo JSON monolítico en la memoria RAM del navegador puede alcanzar 15-40 MB. Se debe implementar lectura por colecciones con pausas de microtarea (`await new Promise(r => setTimeout(r, 10))`) para evitar el bloqueo del event loop del DOM.
* **Archivos Binarios (Storage vs Firestore):** Se delimita claramente que las fotografías de credenciales (almacenadas en Cloud Storage o ImgBB) y comprobantes PDF no viajan dentro del JSON; se preservan sus URLs relativas/absolutas. El brief debe comunicar explícitamente esta delimitación en la UI.
* **Firma de Integridad (Checksum):** El JSON contendrá un hash SHA-256 generado sobre el bloque de colecciones para verificar que el archivo no fue manipulado externamente antes de iniciar la restauración.

### D. Comprensión Semántica de Modos (`egm-comprehension`)
* **Modo A (Reemplazo Total):**
  - Fase de Purga: Se eliminan todos los documentos de las colecciones excepto documentos protegidos de sesión.
  - Fase de Inserción: Se recrean exactamente los documentos presentes en el JSON con sus IDs originales.
* **Modo B (Fusión Incremental - Merge):**
  - No hay fase de purga.
  - Si un documento del JSON existe en Firestore: se sobrescribe mediante `setDoc(docRef, data, { merge: true })` para respetar campos adicionales no contemplados.
  - Si un documento del JSON no existe en Firestore: se crea con su ID original.
  - Si un documento existe en Firestore pero no en el JSON: se mantiene completamente intacto.

### E. Preparación de Implementación (`egm-implementation-readiness`)
* **Corrección Inmediata de Zona Crítica:** En `Settings.tsx`, habilitar la pestaña de Respaldo y Restauración para usuarios `Superadministrador`.
* **Manejo de Lotes Firestore (`writeBatch`):**
  El límite por lote de Firestore es de 500 operaciones. El motor de importación debe agrupar en trozos de 350 a 400 escrituras por lote para garantizar margen de seguridad y estabilidad de red.
* **Recarga de Estado Post-Restauración:**
  Una vez finalizada la restauración, se debe invalidar cualquier caché local de React/Firestore y ejecutar un refresco controlado (`window.location.reload()`) para asegurar que todos los listeners activos carguen la información actualizada.

### F. Estructura y Canonicidad (`egm-structural`)
* **Inventario Completo de Colecciones a Respaldar:**
  1. `students`
  2. `payments`
  3. `expenses`
  4. `cycles`
  5. `announcements`
  6. `grades`
  7. `attendance`
  8. `reception_visits`
  9. `bimestreLocks`
  10. `enrollments`
  11. `teacherActivities`
  12. `attendance_logs`
  13. `substitutions`
  14. `courses`
  15. `chargeCatalogs`
  16. `schedules`
  17. `schedule_contracts`
  18. `employees`
  19. `settings`
  20. `users`

### G. Resolución de Contradicciones TRIZ (`egm-inventive-catalyst`)
* *Contradicción 1: Velocidad vs. Seguridad Operativa:*
  - *Principio 10 (Acción Previa):* Forzar la descarga del snapshot de seguridad previo antes de desbloquear el botón destructivo.
* *Contradicción 2: Integridad del Respaldo vs. Persistencia de Sesión:*
  - *Principio 2 (Extracción / Aislamiento):* Inmunidad del Superadmin activo durante la purga para evitar orfandad del token JWT en Firebase Auth.
* *Contradicción 3: Flexibilidad del Formato JSON vs. Rigidez de Tipos Firestore:*
  - *Principio 22 (Convertir daño en beneficio / Contenedor semántico):* Envoltorio tipado (`__type: "Timestamp"`) que convierte la limitación de JSON en un canal de fidelidad estricto.

---

## 3. Especificación del Formato de Respaldo (JSON Schema v1.0)

```json
{
  "system": "Control Integral Escolar",
  "schemaVersion": "1.0",
  "exportedAt": "2026-11-15T06:30:00.000Z",
  "exportedBy": {
    "uid": "SUPERADMIN_UID",
    "email": "cramonmb@gmail.com",
    "name": "Super Administrador"
  },
  "schoolInfo": {
    "schoolName": "Colegio México Franciscano",
    "currentCycleId": "cycle_id_activo"
  },
  "stats": {
    "collectionsCount": 20,
    "totalDocuments": 3840,
    "checksumSha256": "hash..."
  },
  "collections": {
    "students": [ ... ],
    "payments": [ ... ],
    "grades": [ ... ],
    "settings": [ ... ]
  }
}
```

---

## 4. Matriz de Riesgos y Salvaguardas

| Riesgo Técnico / Operativo | Severidad | Mitigación Implementada |
| :--- | :---: | :--- |
| Pérdida accidental de datos por restauración errónea | 🔴 Crítico | Generación forzosa del backup previo `Control_Integral_Escolar_Respaldo_Seguridad_PreRestauracion_...json` antes de ejecutar cambios. |
| Falla de permisos al borrar recibos (`payments`) | 🔴 Crítico | Ajuste en `firestore.rules` para habilitar `delete` condicionado a `isSuperAdmin()`. |
| Cierre accidental de pestaña a mitad de la restauración | 🔴 Crítico | Enlace de evento `beforeunload` y bloqueo del modal con backdrop opaco y spinner no descartable. |
| Corrupción de tipos de datos `Timestamp` | 🟡 Mayor | Deserializador recursivo que convierte objetos `{ __type: 'Timestamp' }` en `Timestamp` reales. |
| Inyección de JSON malicioso o archivo ajeno al sistema | 🟡 Mayor | Validación de encabezado `schemaVersion: "1.0"` y clave `system: "Control Integral Escolar"`. |
| Cierre de sesión del superadmin por purga de `users` | 🟡 Mayor | Regla de exclusión: el UID del Superadministrador activo nunca se borra en el proceso. |

---

## 5. Arquitectura de Componentes Propuesta

```
src/
├── services/
│   ├── databaseBackupService.ts # Métodos de exportación (getDocs) y serialización tipada
│   └── databaseRestoreService.ts# Motor de restauración por lotes (writeBatch) con telemetría
├── lib/
│   └── firestoreSerializer.ts   # Sanitizador y conversor bidireccional de Timestamps
├── components/settings/
│   ├── DatabaseBackupManager.tsx# UI principal: Sección en Configuración con estadísticas y acciones
│   └── RestoreModalWizard.tsx   # Modal de 3 compuertas (Inspección -> Modo -> Seguridad/Ejecución)
└── pages/
    └── Settings.tsx             # Integración del tab de Respaldo y Restauración
```
