# Selector de plantillas en la checklist de procesos (parte 2b) — diseño

**Fecha:** 2026-12-10
**Estado:** a aprobar. El usuario eligió el alcance («Pantalla de checklist completa») y la opción 1
(«solo PDF por nombre; texto en un 2c»).
**Antecedentes:** `2026-12-09-modulo-plantillas-documentos-design.md` (roadmap, parte 2),
`2026-12-09-plantillas-aplicar-firmas-design.md` (2a), `docs/operacion/firma-configurar-tareas.md`
(cómo se configuran hoy las tareas con SQL).

## 1. Intención

Hoy agregar una tarea de firma al onboarding u offboarding exige SQL a mano. RRHH debe poder verlas,
agregarlas, reordenarlas y desactivarlas desde el portal, eligiendo el documento del catálogo de
plantillas PDF.

## 2. Metas y no-metas

**Metas**
- Pantalla en RRHH para las tareas de **firma** de `onboarding` y `offboarding`: lista, alta, cambio de
  título, orden, obligatoria, bloquea-cierre, cambio de documento y desactivar/reactivar.
- El documento se elige de un selector con los **nombres** de las plantillas PDF activas del catálogo.
- Mismo comportamiento de firma que hoy: la tarea apunta a un documento por nombre y cada empresa usa
  su plantilla activa de ese nombre.

**No-metas:** plantillas de texto en tareas (2c); editar tareas de clase `ticket`, `subida` o
`derivada`; cambiar procesos ya abiertos; borrar tareas (solo desactivar); devolución de equipos y
contrato (3 y 4).

**Anti-metas:** que un cambio de checklist altere procesos en curso; que alguien sin ser `admin_rrhh`
cambie una checklist que afecta a todas las empresas; que una tarea quede apuntando a un nombre que ya
no existe en ninguna empresa sin que la pantalla lo diga.

## 3. Cómo es hoy (lo que se cambia)

- `rrhh_plantilla_tareas` es **global** (sin `empresa_id`) y guarda `plantilla_firma_id`, el id de una
  plantilla de UNA empresa. Un CHECK exige `plantilla_firma_id` en clase `firma`.
- `rrhh_proceso_tareas` copia ese `plantilla_firma_id` al iniciar el proceso (`asegurarChecklist`).
- `crearSolicitudFirma(employeeId, plantillaId, procesoTareaId?)` resuelve el nombre de la plantilla
  de la tarea y busca la activa de ese nombre en la empresa de la persona (`tareaDeFirma`,
  `nombreDePlantilla`). Solo el **nombre** importa; el id es un rodeo.
- `pedirFirmasDelProceso` y `components/firma/tarea-firma.tsx` pasan `plantilla_firma_id`.

## 4. Decisiones

1. **La tarea guarda el nombre.** Columna nueva `plantilla_firma_nombre text` en
   `rrhh_plantilla_tareas` y en `rrhh_proceso_tareas`. La migración rellena el nombre de las filas
   existentes desde su `plantilla_firma_id`. El id queda como columna heredada (no se borra, no se
   escribe más); el CHECK pasa a exigir el **nombre** en clase `firma`.
2. **`crearSolicitudFirma` con tarea** toma el documento del nombre de la tarea y ya no compara contra
   un `plantillaId` externo: la tarea decide. El parámetro `plantillaId` se sigue aceptando (la
   bandeja sin tarea lo usa) pero con tarea se ignora. `pedirFirmasDelProceso` y `TareaFirma` dejan de
   exigir `plantilla_firma_id`; usan el nombre.
3. **Catálogo para el selector:** nombres distintos de `rrhh_plantillas_firma` con `activa`, de **todas**
   las empresas, y por cada nombre en cuántas empresas existe. Un nombre que no está en alguna empresa
   se avisa («falta en: X, Y»): ahí la firma de esa tarea no se podrá pedir (hoy el mismo aviso sale al
   iniciar el proceso).
4. **Permiso:** solo `admin_rrhh` (la checklist es global). Lo valida cada acción; la página no
   renderiza el editor a otros roles.
5. **Ubicación:** página nueva `app/portales/rrhh/procesos/checklist`, enlazada desde la pantalla de
   Procesos solo para `admin_rrhh`. No se toca el menú lateral.
6. **Desactivar, no borrar.** `activo=false` deja de ofrecer la tarea en procesos NUEVOS; los abiertos
   conservan su copia. La clave (`clave`) de una tarea nueva se genera del título y no cambia después.
7. **Aviso fijo en pantalla:** «Los cambios aplican a los procesos que se inicien después».
8. **Reordenar** con campo numérico `orden` (sin arrastrar), único dentro de (tipo, carril) no se exige:
   igual que hoy, el orden solo ordena.

## 5. Enfoques considerados

- **A (elegida): nombre en la tarea, solo PDF.** Cambio chico y sin riesgo sobre lo que ya firma gente.
- **B: referencia tipo+valor con texto incluido.** Cubre el catálogo completo pero obliga a generar el
  PDF por persona al iniciar el proceso y a reabrir `crearSolicitudFirma` y la regla de duplicados.
  Queda como 2c.
- **C: mantener el id y migrar solo la UI.** Obliga a elegir una plantilla de una empresa concreta y
  dejaría la tarea ligada a ese id; es el rodeo actual.

## 6. Riesgos y verificación

- Migración sobre tablas con datos de producción: idempotente, relleno por `update … from`, CHECK
  nuevo agregado y validado después del relleno; verificador `verificar-20261210-*.sql`.
- Compatibilidad: un despliegue con el código nuevo y sin migración rompe las tareas de firma; el orden
  es migración primero, luego merge (como en el PR 1).
- Pruebas: acciones (permiso, validación, duplicados de clave), selector y avisos, regresión de
  `crearSolicitudFirma`, `asegurarChecklist` y `TareaFirma` con el nombre.
- Producción a comprobar después: crear una tarea de firma desde la pantalla, iniciar un onboarding de
  prueba y ver la solicitud en Firmas.

## 7. Queda para quien construya

Textos exactos de la pantalla, estructura de componentes, nombre de archivos y el SQL del verificador,
siguiendo los patrones de `lib/plantillas/*` y `app/portales/rrhh/plantillas`.
