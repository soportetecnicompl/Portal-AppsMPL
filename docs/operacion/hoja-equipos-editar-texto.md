# Editar el texto de la hoja de responsabilidad de equipos

**La forma normal es la pantalla: RRHH → Plantillas.** Ahí se edita el texto de la hoja, se ve una
vista previa en PDF con datos de muestra y se guarda. No se usa SQL para el día a día.

## Quién puede y cómo funciona

- Pueden editar el **admin de RRHH** y los **analistas o jefaturas de RRHH habilitados** como gestores
  de esa empresa (el admin los habilita en el panel de gestores de la misma pantalla).
- **El texto es por empresa.** Cada empresa tiene el suyo; se edita eligiendo la empresa activa. En
  el consolidado (varias empresas a la vez) se puede ver, pero no guardar: hay que elegir una.
- **Cada guardado crea una versión nueva** y la deja activa. Las versiones son **inmutables**: nunca
  se edita una ya usada; la anterior queda guardada como historial.
- El generador toma la versión activa de la empresa **al pedir la hoja**. Si la empresa no tiene
  ninguna activa, la hoja no se crea y el IT Manager muestra «No hay un texto activo de la hoja de
  responsabilidad». Una empresa creada después de la migración empieza sin texto hasta que alguien lo
  cargue aquí.
- `titulo` es el título del PDF (máximo 120 caracteres). Las líneas de firma y la tabla de equipos las
  maqueta el generador, no van en el texto.

Antes de la primera vez: la migración `20261209000000_plantillas_modulo.sql` tiene que estar corrida
(ver `migraciones-corridas.md`).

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

## Qué versión firmó cada persona

La solicitud de firma guarda la versión del texto con que se generó su hoja en
`rrhh_solicitudes_firma.plantilla_version`. Esa columna es común a todas las plantillas de firma, por
eso se filtra por el nombre de la solicitud. **Las versiones se numeran por empresa**, así que la
versión 2 de una empresa no es la versión 2 de otra: siempre se mira junto con la empresa.

```sql
select emp.nombre                         as empresa,
       e.first_name || ' ' || e.last_name as persona,
       s.plantilla_nombre                 as hoja,
       s.plantilla_version                as version_del_texto,
       s.estado,
       s.created_at                       as pedida_el
  from rrhh_solicitudes_firma s
  join employees e on e.id = s.employee_id
  join rrhh_empresas emp on emp.id = s.empresa_id
 where s.plantilla_nombre like 'Hoja de responsabilidad%'
   and s.empresa_id = '<uuid de la empresa>'
 order by s.created_at desc;
```

Para ver el texto exacto de una versión (en la pantalla Plantillas también aparece el historial):

```sql
select texto from rrhh_plantillas_documento
 where codigo = 'hoja_responsabilidad_equipos'
   and empresa_id = '<uuid de la empresa>' and version = <N>;
```

Los equipos de cada hoja están en `rrhh_solicitud_equipos` (`solicitud_id`, `asset_id`, `datos` con la
foto de marca, modelo, serie, accesorios y condición).

## Emergencia: hacerlo con SQL (solo si la pantalla no está disponible)

**Con varias empresas, todo `update` o `insert` SIN `empresa_id` es peligroso**: desactiva la hoja de
todas las empresas, falla por `NOT NULL` o toca una fila ambigua. **Cada sentencia lleva
`and empresa_id = '<uuid>'`.** El uuid sale de `select id, nombre from rrhh_empresas;`.

El trigger de la tabla **rechaza cualquier cambio salvo `activa`**: no se puede editar el `texto`, el
`titulo` ni borrar una versión; tampoco vaciar la tabla (`TRUNCATE`).

### Publicar una versión nueva

Usa la función, que numera, desactiva la anterior e inserta de forma atómica para esa empresa. Pega el
texto completo entre `$texto$ … $texto$` (no hace falta escapar comillas).

```sql
select rrhh_plantilla_nueva_version(
  '<uuid de la empresa>',
  'hoja_responsabilidad_equipos',
  '<titulo>',
  $texto$Fecha: {{fecha}}

Yo, {{persona_nombre}}, empleado de **{{empresa_nombre}}**, ... (texto completo nuevo) ...

{{equipos}}

... resto del texto ...$texto$
);   -- devuelve el número de versión creada

-- Comprobar: una sola fila activa, y es la nueva.
select version, activa, titulo, created_at
  from rrhh_plantillas_documento
 where codigo = 'hoja_responsabilidad_equipos' and empresa_id = '<uuid de la empresa>'
 order by version;
```

### Volver a la versión anterior

No se borra ni se edita nada: se cambia cuál está activa. Primero se desactiva la actual y después se
activa la anterior (el índice único parcial solo admite una activa por empresa y código). Ejemplo,
de la 3 a la 2, **en una sola transacción**:

```sql
begin;

update rrhh_plantillas_documento
   set activa = false
 where codigo = 'hoja_responsabilidad_equipos'
   and empresa_id = '<uuid de la empresa>' and activa;

update rrhh_plantillas_documento
   set activa = true
 where codigo = 'hoja_responsabilidad_equipos'
   and empresa_id = '<uuid de la empresa>' and version = 2;

commit;
```

La versión mala queda guardada (inactiva) para historial. La siguiente versión nueva usará
`max(version) + 1` de esa empresa, o sea la 4, no la 3.

## Qué NO cambia

- **Los documentos ya firmados no se alteran.** El PDF se genera y se sube al pedir la firma, y el
  firmado queda sellado; cambiar el texto no lo toca. La solicitud conserva su copia del PDF y su
  `plantilla_version`.
- Tampoco cambian las hojas **pendientes** ya emitidas: su PDF ya está hecho con la versión vieja. Si
  se quiere que salgan con el texto nuevo, hay que reenviarlas desde el IT Manager («Reenviar»), que
  anula la pendiente y genera otra.
- El texto nuevo solo aplica a las hojas que se generen **después** de activarlo.
- Un equipo que ya tiene hojas de responsabilidad emitidas o firmadas **no se puede eliminar** del inventario (las hojas son evidencia): el sistema lo dice y lo correcto es darlo de baja.
