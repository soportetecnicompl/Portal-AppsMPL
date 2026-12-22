# Plantillas de texto en las tareas de proceso (parte 2c) — diseño

**Fecha:** 2026-12-10
**Estado:** a aprobar. El usuario eligió el caso («la política de TI, al iniciar el onboarding») y el
enfoque 1 (la tarea guarda tipo y código).
**Antecedentes:** `2026-12-09-modulo-plantillas-documentos-design.md` (roadmap, parte 2),
`2026-12-09-plantillas-aplicar-firmas-design.md` (2a: aplicar a personas),
`2026-12-10-plantillas-checklist-firmas-design.md` (2b: la tarea guarda el nombre de un PDF).
**Base:** esta rama sale de `feat/plantillas-checklist-firmas` (2b, sin PR). Depende de 2a y 2b.

## 1. Intención y por qué

Hoy una tarea de firma del onboarding u offboarding solo puede apuntar a un PDF subido. La política de
TI se redacta en el editor del módulo como plantilla de texto libre, y no hay manera de pedirla de
forma automática al abrir un proceso. Se quiere que la tarea de firma pueda apuntar a una plantilla de
texto del catálogo: al iniciar el onboarding, cada persona recibe su política con sus datos, por el
flujo de firma de siempre.

## 2. Metas, no-metas y anti-metas

**Metas**
- La checklist de 2b permite elegir, para una tarea de firma, un PDF **o** una plantilla de texto libre.
- Al iniciar el proceso (y en «Reemitir»), la firma de una tarea de texto se genera por persona y sale
  al correo personal, igual que la de un PDF.
- Cada empresa usa **su** versión activa de ese texto; la versión usada queda congelada en la solicitud.

**No-metas:** plantillas de sistema (hoja, devolución) en tareas; marcadores nuevos; cambiar procesos ya
abiertos; pedir firmas en otro momento que no sea iniciar o «Reemitir»; contrato (parte 4).

**Anti-metas:** que cambiar el texto altere una solicitud ya emitida o firmada; que una tarea de texto
rompa lo que hoy funciona con PDF; que una empresa sin ese texto reciba otro por error.

## 3. Cómo es hoy

- `rrhh_plantilla_tareas` (global) y `rrhh_proceso_tareas` guardan `plantilla_firma_nombre`. Un CHECK
  exige nombre en clase `firma`. `plantilla_firma_id` es heredada.
- `crearSolicitudFirma(employeeId, plantillaId, procesoTareaId?)` con tarea resuelve el PDF activo de
  ese nombre en la empresa de la persona. `pedirFirmasDelProceso` la llama al iniciar el proceso.
- `aplicarAPersonas` (2a) ya renderiza una plantilla de texto a PDF por persona y lo guarda en
  `plantillas-aplicadas/<empresa>/<uuid>.pdf`, pero crea la solicitud **sin tarea**.
- El índice único de pendientes es por `(persona, tarea)` cuando hay tarea. Como el PDF de texto cambia
  de ruta en cada generación, la clave por tarea es la que evita duplicados: no hay choque con el
  documento.

## 4. Decisiones

1. **Dos columnas en las dos tablas** (`rrhh_plantilla_tareas`, `rrhh_proceso_tareas`):
   `plantilla_firma_tipo text not null default 'pdf'` con CHECK `in ('pdf','texto')` y
   `plantilla_firma_codigo text`. Para `texto`, el código es el `libre_*` de la plantilla del catálogo y
   `plantilla_firma_nombre` queda vacío. Las filas existentes quedan en `pdf` sin cambio.
2. **CHECK de clase `firma`:** exige (`tipo = 'pdf'` y nombre no vacío) **o** (`tipo = 'texto'` y código
   que empiece por `libre_`). Se reemplaza el de 2b con el mismo patrón (drop + add, después del
   relleno). Idempotente, una transacción, verificador `verificar-20261210c-*.sql`.
3. **Qué texto se genera.** La plantilla activa del código **en la empresa de la persona**
   (`rrhh_plantillas_documento`, `activa`), validada con `validarTexto`; sin ella la firma de esa
   persona no se pide y se avisa («esa empresa no tiene la plantilla»). La versión y el título
   quedan copiados en la solicitud (`plantilla_nombre` = título, versión), como en 2a.
4. **Reuso, no render nuevo.** Se extrae de `aplicarA` (2a) la pieza «renderizar el texto de una
   plantilla para una persona, subir el PDF y devolver ruta y hash» como función exportada de
   `lib/plantillas/aplicar-server.ts`; `aplicarA` y la rama de tarea de `crearSolicitudFirma` la
   usan. Marcadores permitidos: los de una plantilla libre (`fecha`, `persona_nombre`,
   `empresa_nombre`, `encargado_nombre`; sin `{{equipos}}`). El «encargado» es quien inicia el proceso.
5. **`crearSolicitudFirma` con tarea de texto:** lee tipo y código de la tarea, genera el PDF, llama a
   `liberarPendientes(..., tareaId)` y `emitir` con la tarea. Si falla después de subir el PDF, se
   borra el PDF huérfano (mismo cuidado que 2a). `tareaYaFirmada` y el índice por tarea siguen igual.
6. **«Reemitir» y reenvío.** Una tarea de texto sin solicitud, o con la anterior anulada, **genera
   de nuevo** con la versión activa de ese momento. Reenviar una pendiente copia el documento ya
   emitido, como hoy (no regenera).
7. **«La tarea tiene documento»** deja de ser «tiene nombre»: pasa a ser una sola función
   (`tareaTieneDocumento`: PDF con nombre, o texto con código). La usan `pedirFirmasDelProceso`,
   `TareaFirma` y la checklist. Tocar solo uno de esos sitios deja una tarea de texto con el aviso
   «no tiene un documento asignado».
8. **Selector de la checklist (2b).** Dos grupos: «PDF subidos» (como hoy) y «Textos redactados»
   (plantillas libres activas, por título), cada uno con el aviso «falta en: X, Y» por empresas. Cambiar
   de tipo limpia el otro campo. Los textos de sistema no se ofrecen.
9. **Permisos y alcance:** igual que 2b: solo `admin_rrhh` edita la checklist; la solicitud la crea
   quien inicia el proceso dentro de su ámbito y alcance.
10. **Orden de despliegue:** migración antes del merge, como en 2b; 2a y 2b deben estar mergeadas.

## 5. Enfoques considerados

- **1 (elegido): tipo y código en la tarea, render por persona.** Es el único donde un cambio de texto
  llega a las tareas y no hay dos copias.
- **2: convertir el texto a PDF y registrarlo como PDF.** Dos copias, y el versionado del módulo no
  llega a la tarea. Descartado.
- **3: código a mano para la política de TI.** Obliga a tocar el código con cada documento. Descartado.

## 6. Riesgos y verificación

- Tocar `crearSolicitudFirma`, `pedirFirmasDelProceso` y `TareaFirma`: regresión de la ruta PDF con las
  pruebas existentes, más casos de texto (empresa sin plantilla, sin correo personal, falla tras subir
  el PDF, Reemitir tras anular, nueva versión del texto entre dos emisiones).
- Migración: filas existentes en `pdf`, CHECK nuevo validado, verificador propio.
- No se prueba contra producción. A comprobar después con una persona de prueba: crear la tarea de
  texto desde la checklist, iniciar un onboarding y ver la solicitud en Firmas.

## 7. Queda para quien construya

Nombres de archivos y de la función extraída, textos exactos de la pantalla y los avisos, el SQL del
verificador, y el reparto de pruebas, siguiendo los patrones de 2a y 2b.
