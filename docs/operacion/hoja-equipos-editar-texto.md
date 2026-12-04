# Editar el texto de la hoja de responsabilidad de equipos

**No hay pantalla para editar el texto.** Vive en la tabla `rrhh_plantillas_documento` (global: una
sola para todas las empresas) y se cambia con SQL en el SQL Editor de Supabase. Cada cambio es una
**versión nueva**: nunca se hace `UPDATE` del `texto` de una versión que ya se usó.

Antes: la migración `20261205000000_hoja_equipos.sql` tiene que estar corrida (ver
`migraciones-corridas.md`). Ella siembra la versión 1 de `hoja_responsabilidad_equipos`.

## Cómo está guardada

`rrhh_plantillas_documento`: `codigo`, `version`, `titulo`, `texto`, `activa`, `created_at`.

- `codigo = 'hoja_responsabilidad_equipos'`.
- `unique (codigo, version)` y un índice único parcial: **solo una versión activa por código**.
- El generador toma la fila con `activa = true` al momento de pedir la hoja. Si no hay ninguna activa,
  la hoja no se crea y el IT Manager muestra «No hay un texto activo de la hoja de responsabilidad».
- `titulo` es el título del PDF. Las líneas de firma y la tabla de equipos las maqueta el generador,
  no van en el texto.

## Reglas del texto

- Párrafos separados por **una línea en blanco**.
- Negrita con `**así**`. Cada `**` tiene que cerrarse dentro de su párrafo; si no, la hoja da error
  («negrita sin cerrar»).
- Los marcadores se escriben `{{nombre}}` (se toleran espacios: `{{ fecha }}`).

| Marcador | Qué imprime |
|---|---|
| `{{fecha}}` | Fecha de emisión, `dd/mm/aaaa`, hora de Honduras |
| `{{persona_nombre}}` | Nombre y apellido de la persona |
| `{{empresa_nombre}}` | Nombre de la empresa de la persona |
| `{{departamento_cobro}}` | «Departamento de IT» (fijo en el código) |
| `{{encargado_nombre}}` | Nombre de quien pidió la hoja (su correo si no está en `employees`). Es válido pero **no está en el texto por defecto**: el PDF ya lo usa en el bloque de firmas |
| `{{equipos}}` | La tabla de equipos (ver abajo) |

**Cualquier otro marcador (o `{{}}` vacío) hace fallar la generación** con «Marcador desconocido en la
plantilla». Un typo no sale en el PDF: bloquea la hoja, así que probar después de cambiar.

**`{{equipos}}` va solo en su párrafo**: una línea con únicamente `{{equipos}}`, con línea en blanco
antes y después. Si comparte párrafo con otro texto, error «El marcador {{equipos}} debe ir solo en su
párrafo». En ese lugar se dibuja la tabla de equipos.

## Publicar una versión nueva (N+1)

Una sola transacción. **El orden importa**: primero se desactiva la actual y después se inserta; al
revés, el índice único parcial rechaza la segunda fila activa.

El `insert` lee la versión más alta y copia el título de esa versión (cámbialo en el `select` si
también cambia). Pega el texto completo entre `$texto$ … $texto$` (no hace falta escapar comillas).

```sql
begin;

update rrhh_plantillas_documento
   set activa = false
 where codigo = 'hoja_responsabilidad_equipos' and activa;

insert into rrhh_plantillas_documento (codigo, version, titulo, texto, activa)
select codigo,
       version + 1,
       titulo,   -- o un título nuevo entre comillas simples
       $texto$Fecha: {{fecha}}

Yo, {{persona_nombre}}, empleado de **{{empresa_nombre}}**, ... (texto completo nuevo) ...

{{equipos}}

... resto del texto ...$texto$,
       true
  from rrhh_plantillas_documento
 where codigo = 'hoja_responsabilidad_equipos'
 order by version desc
 limit 1;

commit;

-- Comprobar: una sola fila activa, y es la nueva.
select version, activa, titulo, created_at
  from rrhh_plantillas_documento
 where codigo = 'hoja_responsabilidad_equipos'
 order by version;
```

Si el `commit` falla, no queda nada a medias (puede quedar sin versión activa solo si se ejecuta cada
sentencia por separado: corre el bloque entero de una vez).

## Qué versión firmó cada persona

La solicitud de firma guarda la versión del texto con que se generó su hoja en
`rrhh_solicitudes_firma.plantilla_version` (el nombre real de la columna). Esa columna es común a todas
las plantillas de firma, por eso se filtra por el nombre de la solicitud.

```sql
select e.first_name || ' ' || e.last_name as persona,
       s.plantilla_nombre                 as hoja,
       s.plantilla_version                as version_del_texto,
       s.estado,
       s.created_at                       as pedida_el
  from rrhh_solicitudes_firma s
  join employees e on e.id = s.employee_id
 where s.plantilla_nombre like 'Hoja de responsabilidad%'
 order by s.created_at desc;
```

Para ver el texto exacto de una versión: `select texto from rrhh_plantillas_documento where codigo =
'hoja_responsabilidad_equipos' and version = <N>;`. Los equipos de cada hoja están en
`rrhh_solicitud_equipos` (`solicitud_id`, `asset_id`, `datos` con la foto de marca, modelo, serie,
accesorios y condición).

## Volver a la versión anterior

No se borra ni se edita nada: se cambia cuál está activa. Primero se desactiva la actual y después se
activa la anterior (mismo motivo del índice único). Ejemplo, de la 3 a la 2:

```sql
begin;

update rrhh_plantillas_documento
   set activa = false
 where codigo = 'hoja_responsabilidad_equipos' and activa;

update rrhh_plantillas_documento
   set activa = true
 where codigo = 'hoja_responsabilidad_equipos' and version = 2;

commit;
```

La versión mala queda guardada (inactiva) para historial. La siguiente versión nueva usará
`max(version) + 1`, o sea la 4, no la 3.

## Qué NO cambia

- **Los documentos ya firmados no se alteran.** El PDF se genera y se sube al pedir la firma, y el
  firmado queda sellado; cambiar el texto no lo toca. La solicitud conserva su copia del PDF y su
  `plantilla_version`.
- Tampoco cambian las hojas **pendientes** ya emitidas: su PDF ya está hecho con la versión vieja. Si
  se quiere que salgan con el texto nuevo, hay que reenviarlas desde el IT Manager («Reenviar»), que
  anula la pendiente y genera otra.
- El texto nuevo solo aplica a las hojas que se generen **después** de activarlo.
- Un equipo que ya tiene hojas de responsabilidad emitidas o firmadas **no se puede eliminar** del inventario (las hojas son evidencia): el sistema lo dice y lo correcto es darlo de baja.
