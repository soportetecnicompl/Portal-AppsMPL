# Configurar tareas de firma y de subida en los procesos

Las tareas de **firma** (la persona firma un PDF por enlace) se administran desde la pantalla
**Recursos Humanos → Procesos → Checklist de firmas** (`/portales/rrhh/procesos/checklist`, solo
`admin_rrhh`). Las de **subida** (alguien sube un documento al expediente) todavía no tienen pantalla:
se agregan con SQL en el SQL Editor de Supabase (sección 3). El SQL de firma queda solo como respaldo.

Antes: las migraciones `20261204000000_rrhh_tareas_documento.sql`, `20261204000001_rrhh_firma.sql` y
`20261210000000_checklist_firma_nombre.sql` tienen que estar corridas (con sus `verificar-*.sql` en OK),
y la variable `FIRMA_URL_BASE` puesta en el entorno.

## Cómo funciona

- La checklist se **copia al crear el proceso**: una tarea nueva (o un cambio) solo aplica a los
  procesos que se inicien DESPUÉS. Los procesos ya abiertos no lo reciben; la pantalla lo avisa.
- `clave` identifica la tarea dentro de su tipo de proceso (`unique (tipo_proceso, clave)`). En la
  pantalla se genera a partir del título.
- Una tarea de **firma** guarda el **nombre** del documento (`plantilla_firma_nombre`), no un id. Se
  cumple cuando la solicitud MÁS RECIENTE de esa tarea queda `firmada`. Al iniciar el proceso se le
  manda el enlace al correo personal de la persona; si no se pudo (falta el correo, falla el envío), el
  proceso se crea igual y la tarea queda pendiente con el botón «Reemitir».
- Una tarea de **subida** se cumple cuando se sube al expediente un documento del `tipo_documento`
  que pide.
- Ninguna de las dos se marca a mano (`completada` tiene que seguir en `false`: lo exige un CHECK).

## 1. Ver qué documentos hay para elegir

Los PDF se suben desde **Recursos Humanos → Firmas → Plantillas** (hace falta alcance sobre toda la
empresa). El selector «Documento» de la pantalla de checklist ofrece el catálogo de nombres de
plantillas PDF **activas**. Si un nombre falta en alguna empresa activa, aparece como
«Nombre (Falta en: Empresa A, Empresa B)»: en esas empresas no se podrá pedir la firma de esa tarea
hasta subir un PDF con **exactamente ese nombre** en Firmas → Plantillas.

Al pedir la firma el sistema usa la versión **activa** del documento con ese nombre: subir una versión
nueva no obliga a tocar la tarea.

Las plantillas de **texto** redactadas también se pueden usar en tareas: ver «Tarea con plantilla de texto».

## 2. Agregar o editar una tarea de firma

«Contrato firmado» del onboarding ya no se configura como tarea de firma por plantilla: es un paso derivado del contrato vigente y su firma (migración `20261222000000`).

En **Procesos → Checklist de firmas**:

1. **Agregar tarea** (o **Editar** en una existente).
2. Elegir proceso (Onboarding u Offboarding) y carril (RRHH o IT), escribir título y descripción,
   elegir el **Documento** del selector, y fijar orden, «Obligatoria» y «Bloquea el cierre».
3. **Guardar.**

Notas:

- El **proceso** y la **clave** de una tarea no cambian después de crearla (al editar, el proceso
  aparece bloqueado).
- Si el documento de una tarea ya no existe en el catálogo, la pantalla muestra «Este documento ya no
  existe en el catálogo» y hay que elegir otro antes de guardar.
- Si el título genera una clave que ya existe en ese proceso, la acción lo rechaza: cambia el título.
- La **Descripción** es texto de referencia para la checklist: no se muestra dentro de cada proceso.

## Tarea con plantilla de texto

Además de un PDF subido, una tarea de firma puede apuntar a un **texto redactado** (los documentos
«libre_*» de Firmas → Plantillas). En lugar de un PDF fijo, el sistema genera **un PDF por persona** con
sus datos en el momento de pedir la firma.

- **Cómo se crea:** en **Procesos → Checklist de firmas**, **Agregar tarea** (o **Editar**) y en el
  selector «Documento» elige una opción del grupo **Textos redactados** (el grupo **PDF subidos** son
  los de siempre). Si el texto no está en alguna empresa activa, aparece como
  «Título (Falta en: Empresa A, Empresa B)».
- **Si una empresa no tiene copia activa de ese texto:** en esa empresa la solicitud no se crea y la
  tarea queda pendiente con el botón «Reemitir». Activa o crea el texto en esa empresa (Firmas →
  Plantillas) y usa «Reemitir».
- **Si el texto desaparece del catálogo:** la lista muestra «Este documento ya no existe en el catálogo»
  y al editar hay que elegir otro documento antes de guardar.
- **Antes de desplegar:** tiene que estar corrida la migración
  `20261210200000_checklist_firma_texto.sql` (agrega el tipo y el código del documento a las tareas de
  firma). Y las partes 2a y 2b (plantillas de texto y su generación) tienen que estar mergeadas antes
  que esta.
  Córrela ANTES de desplegar el código nuevo: sin la migración, los selects de `plantilla_firma_tipo`
  fallan y toda la página de la checklist falla (el código viejo de 2b, en cambio, sigue funcionando
  con las columnas nuevas por el `default 'pdf'`). Antes tienen que haber corrido `20261209000000` y
  `20261210000000` (2b): si se saltó la de 2b, esta migración se detiene con un error claro y no cambia
  nada.

## 3. Agregar una tarea de subida

```sql
insert into rrhh_plantilla_tareas
  (tipo_proceso, carril, clase, clave, titulo, descripcion, orden, obligatoria, bloquea_cierre,
   ticket_type, tipo_documento)
values
  ('onboarding',
   'rrhh',
   'subida',
   '<clave_unica>',              -- p. ej. 'subir_identidad'
   '<Título que ve RRHH>',       -- p. ej. 'Documento de identidad'
   '<Descripción>',
   <orden>,
   true,
   false,
   '',
   '<tipo_documento>'            -- OBLIGATORIO en clase 'subida' (lo exige un CHECK)
  );
```

`tipo_documento` es uno de: `contrato`, `identidad`, `rtn`, `antecedentes`, `titulo`, `certificado`,
`examen_medico`, `carnet_ihss`, `licencia_conducir`, `constancia`, `boleta_incapacidad`,
`amonestacion`, `evaluacion`, `otro`. **No uses `descargo_firmado`** en una tarea de subida: ese tipo
solo lo crea el flujo de firma (un PDF subido a mano no puede hacerse pasar por uno firmado), así que
la tarea no se podría cumplir.

### Respaldo por SQL: agregar una tarea de firma

Preferible usar la pantalla (sección 2). La columna `plantilla_firma_id` es legado: el SQL antiguo que
solo la llenaba ya no cumple el CHECK, que ahora exige `plantilla_firma_nombre` en la clase 'firma'.

```sql
insert into rrhh_plantilla_tareas
  (tipo_proceso, carril, clase, clave, titulo, descripcion, orden, obligatoria, bloquea_cierre,
   ticket_type, tipo_documento, plantilla_firma_nombre)
values
  ('onboarding',                 -- o 'offboarding'
   'rrhh',                       -- 'rrhh' o 'it' ('derivada' solo existe en 'it'; firma sirve en ambos)
   'firma',
   '<clave_unica>',              -- p. ej. 'firma_reglamento'
   '<Título que ve RRHH>',       -- p. ej. 'Firma del reglamento interno'
   '<Descripción>',
   <orden>,                      -- entero; define la posición dentro del carril
   true,                         -- obligatoria
   false,                        -- bloquea_cierre
   '',                           -- ticket_type: vacío salvo en las de clase 'ticket'
   '',                           -- tipo_documento: vacío en las de firma
   '<nombre exacto del documento>'  -- OBLIGATORIO en clase 'firma' (lo exige un CHECK)
  );
```

## 4. Desactivar, reactivar o cambiar el documento de una tarea de firma

Desde la pantalla: **Editar** para cambiar el documento u otros datos; **Desactivar** para dejar de
ofrecerla en procesos NUEVOS (no toca los que ya la tienen copiada) y **Reactivar** para volver a
ofrecerla. Las tareas **nunca se borran**, solo se desactivan.

Respaldo por SQL (solo si la pantalla no está disponible):

```sql
-- Apuntar la tarea a otro documento (por nombre, exacto como en el catálogo):
update rrhh_plantilla_tareas
   set plantilla_firma_nombre = '<nombre exacto del documento>'
 where tipo_proceso = 'onboarding' and clave = '<clave>';

-- Dejar de ofrecerla en procesos NUEVOS (no toca los que ya la tienen copiada):
update rrhh_plantilla_tareas
   set activo = false
 where tipo_proceso = 'onboarding' and clave = '<clave>';
```

## Dos limitaciones a tener presentes

1. **Las plantillas PDF son por empresa; la checklist no.** `rrhh_plantilla_tareas` es global (no tiene
   `empresa_id`) y `rrhh_plantillas_firma.empresa_id` sí. La tarea guarda el **nombre** del documento y,
   al pedir la firma, el sistema busca la plantilla ACTIVA con ese nombre en la empresa de la persona.
   Por eso la tarea funciona en todas las empresas **siempre que cada una tenga subida una plantilla con
   exactamente ese nombre** (el selector avisa con «Falta en: …»). Si una empresa no la tiene, la
   solicitud no se crea y el aviso dice «No hay una plantilla de firma «X» en esta empresa»: se sube
   desde Firmas → Plantillas con ese nombre y se usa «Reemitir».
2. **La checklist no se re-copia sola.** Agregar una tarea a la plantilla no la agrega a procesos ya
   abiertos, y la pantalla no ofrece «iniciar» un proceso que ya está en curso. Si hace falta, se
   agrega a mano la fila equivalente en `rrhh_proceso_tareas` de ese proceso (con su `empresa_id`, y
   `plantilla_firma_nombre` o `tipo_documento` según la clase) y en una tarea de firma se usa «Reemitir».
