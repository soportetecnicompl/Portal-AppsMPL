# Configurar tareas de firma y de subida en los procesos

**No hay pantalla para editar la checklist de los procesos.** `rrhh_plantilla_tareas` se siembra por
migración o a mano, así que agregar una tarea de **firma** (la persona firma un PDF por enlace) o de
**subida** (alguien sube un documento al expediente) se hace con SQL en el SQL Editor de Supabase.

Antes: las migraciones `20261204000000_rrhh_tareas_documento.sql` y `20261204000001_rrhh_firma.sql`
tienen que estar corridas (con sus `verificar-*.sql` en OK), y la variable `FIRMA_URL_BASE` puesta en
el entorno.

## Cómo funciona

- La checklist se **copia al crear el proceso**: una tarea nueva en la plantilla solo aparece en los
  procesos que se inicien DESPUÉS. Los procesos ya abiertos no la reciben.
- `clave` identifica la tarea dentro de su tipo de proceso (`unique (tipo_proceso, clave)`).
- Una tarea de **firma** se cumple cuando la solicitud MÁS RECIENTE de esa tarea queda `firmada`. Al
  iniciar el proceso se le manda el enlace al correo personal de la persona; si no se pudo (falta el
  correo, falla el envío), el proceso se crea igual y la tarea queda pendiente con el botón
  «Reemitir».
- Una tarea de **subida** se cumple cuando se sube al expediente un documento del `tipo_documento`
  que pide.
- Ninguna de las dos se marca a mano (`completada` tiene que seguir en `false`: lo exige un CHECK).

## 1. Ver qué plantillas PDF hay

Se suben desde **Recursos Humanos → Firmas → Plantillas** (hace falta alcance sobre toda la empresa).
Para saber el `id` que va en la tarea:

```sql
select id, nombre, version, activa, empresa_id
  from rrhh_plantillas_firma
 where activa
 order by nombre;
```

La tarea guarda el `id` de UNA versión, pero al pedir la firma el sistema usa la versión **activa**
del mismo `nombre`: subir una versión nueva no obliga a tocar la tarea.

## 2. Agregar una tarea de firma

«Contrato firmado» del onboarding ya no se configura como tarea de firma por plantilla: es un paso derivado del contrato vigente y su firma (migración `20261222000000`).

```sql
insert into rrhh_plantilla_tareas
  (tipo_proceso, carril, clase, clave, titulo, descripcion, orden, obligatoria, bloquea_cierre,
   ticket_type, tipo_documento, plantilla_firma_id)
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
   '',                           -- tipo_documento: vacío en las de firma que crees a mano (el paso sembrado contrato_firmado del onboarding lleva 'contrato')
   '<id de la plantilla>'::uuid  -- OBLIGATORIO en clase 'firma' (lo exige un CHECK)
  );
```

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

## 4. Cambiar el documento de una tarea de firma, o quitar una tarea

```sql
-- Apuntar la tarea a otra plantilla (otro nombre):
update rrhh_plantilla_tareas
   set plantilla_firma_id = '<id de la plantilla nueva>'::uuid
 where tipo_proceso = 'onboarding' and clave = '<clave>';

-- Dejar de ofrecerla en procesos NUEVOS (no toca los que ya la tienen copiada):
update rrhh_plantilla_tareas
   set activo = false
 where tipo_proceso = 'onboarding' and clave = '<clave>';
```

## Dos limitaciones a tener presentes

1. **Las plantillas PDF son por empresa; la checklist no.** `rrhh_plantilla_tareas` es global (no tiene
   `empresa_id`) y `rrhh_plantillas_firma.empresa_id` sí. La tarea guarda el `id` de la plantilla de una
   empresa, pero al pedir la firma el sistema solo usa su **nombre** y busca la plantilla ACTIVA con ese
   mismo nombre en la empresa de la persona. Por eso la tarea funciona en todas las empresas, **siempre
   que cada una tenga subida una plantilla con exactamente el mismo nombre**. Si una empresa no la tiene,
   la solicitud no se crea y el aviso dice «No hay una plantilla de firma «X» en esta empresa»: se sube
   desde Firmas → Plantillas con ese nombre y se usa «Reemitir».
2. **La checklist no se re-copia sola.** Agregar una tarea a la plantilla no la agrega a procesos ya
   abiertos, y la pantalla no ofrece «iniciar» un proceso que ya está en curso. Si hace falta, se
   agrega a mano la fila equivalente en `rrhh_proceso_tareas` de ese proceso (con su `empresa_id`, y
   `plantilla_firma_id` o `tipo_documento` según la clase) y en una tarea de firma se usa «Reemitir».
