# Hoja de responsabilidad de equipos con datos del IT Manager — diseño

**Fecha:** 2026-12-04
**Estado:** borrador para aprobación
**Antecedentes:** módulo de firma (`lib/firma/*`, `docs/superpowers/specs/2026-12-04-firma-documentos-onboarding-design.md`), equipos del IT Manager (`assets`, `lib/it-manager/actions.ts`), correo (`lib/correo.ts`).
**Formato de origen:** «Hoja de Responsabilidad para la Entrega de Equipos de IT» (Word y PDF de ejemplo, Silvia Pineda), el que la empresa usa hoy.

---

## 1. Intención y por qué

Hoy esa hoja se llena a mano en Word para cada entrega: se copian marca, modelo, serie, accesorios y
estado del equipo, se imprime y se firma. Un dato mal copiado invalida justo lo que el documento
prueba, y la firma en papel no deja evidencia que se pueda consultar.

Lo que se quiere: **que la hoja se genere sola con los datos del equipo asignado en el IT Manager y
que la persona la firme a distancia** con el enlace de siempre, sin cambiar el texto que la empresa
ya usa.

## 2. Metas, no-metas y anti-metas

**Metas**
- La hoja de la empresa, con su texto, generada con los datos del IT Manager.
- Al asignar un equipo, la solicitud de firma sale sola; además hay un botón para pedirla o
  reenviarla a mano.
- Los datos del equipo quedan **congelados** en el documento que la persona firma.
- Reusar el flujo de firma tal como está (enlace de un solo uso, ventana de firma, sellado,
  evidencia inmutable, documento en el expediente).

**No-metas (primera versión)**
- Pantalla para editar el texto (se edita con SQL; la pantalla es una segunda etapa).
- Plantillas distintas por empresa o por tipo de equipo: hay una sola hoja y el nombre de la empresa
  es un marcador.
- Firma dibujada del encargado dentro del portal (ver 5.6; se puede agregar después).
- Constancia de devolución cuando el equipo se libera.
- Enviar hojas de los equipos ya asignados antes de esta función.
- Tarea de onboarding que exija la hoja firmada (idea posterior).

**Anti-metas**
- Que asignar un equipo falle o se bloquee porque la hoja no se pudo crear o enviar.
- Que un cambio posterior en el IT Manager altere lo que alguien ya firmó.
- Que la migración dispare correos para las 9 laptops y el teléfono ya asignados.
- Que se cambie el texto legal de la empresa sin que RRHH lo decida.

## 3. Restricciones

- Mismo modelo multiempresa que el resto (`empresa_id` de la PERSONA, `clienteConAmbito`).
- El PDF generado se firma con la maquinaria existente: `CopiaPlantilla` → `emitir` →
  `rrhh_solicitudes_firma`. La solicitud conserva la copia, así que cambiar el texto después no
  altera lo ya pedido.
- Las fuentes estándar de `pdf-lib` codifican solo WinAnsi (tildes y ñ sí): el texto y los datos
  pasan por el mismo saneado que `sellar.ts` (`textoSeguro`).
- Resend no envía hasta verificar el dominio (pendiente decidido por el usuario): todo envío tiene
  que degradar con el aviso «se creó, pero no se pudo enviar», como ya hace `emitir`.
- El IT Manager no guarda hoy el «estado» (Nueva, usada…) de un equipo: `assets` tiene `status`
  (disponible/asignado/mantenimiento/retirado), que es otra cosa.

## 4. Enfoques considerados

Dónde vive el texto:

- **A. En el código.** Texto fijo. Simple; cambiar una coma pide un deploy.
- **B. En la base de datos, con marcadores (`{{marca}}`).** Se siembra por migración, se edita con
  SQL, cada cambio es una versión nueva y las solicitudes ya enviadas conservan la suya. Permite
  agregar una pantalla de edición después. **← elegido por el usuario.**
- **C. PDF con campos rellenables.** Conserva el diseño de Word, pero es frágil: depende de cada PDF
  y no acomoda una cantidad variable de equipos.

Cuándo nace la solicitud: **automática al asignar Y botón manual** (elegido por el usuario).

Cómo firma el encargado (quien entrega):

- **A. Queda registrado, sin firma dibujada** ← elegido por el usuario: el documento imprime su
  nombre y quién lo emitió y cuándo; el empleado firma por enlace.
- B. El encargado firma dibujando o escribiendo dentro del portal, antes de que firme el empleado.
- C. Dos enlaces por correo, uno para cada firmante.

## 5. Diseño

### 5.1 La plantilla de texto

Tabla `rrhh_plantillas_documento` (global, sin `empresa_id`, como `rrhh_plantilla_tareas`):

| Columna | Qué es |
|---|---|
| `id` | uuid |
| `codigo` | `hoja_responsabilidad_equipos` (deja la puerta abierta a otras hojas sin tabla nueva) |
| `version` | entero ≥ 1; `unique (codigo, version)` |
| `titulo` | «Hoja de Responsabilidad para la Entrega de Equipos de IT» |
| `texto` | cuerpo con marcadores, párrafos separados por línea en blanco |
| `activa` | una sola activa por `codigo` (índice único parcial) |
| `created_at` | |

Sin acceso para `anon`/`authenticated`; solo `service_role`. Cambiar el texto = insertar versión
nueva y pasar la anterior a `activa = false`; nunca se hace UPDATE del `texto` de una versión usada.

**Marcadores** (lista cerrada; uno desconocido en el texto hace fallar la generación con un error
claro, no se imprime el literal):

`{{fecha}}` (emisión, dd/mm/aaaa, hora de Honduras), `{{persona_nombre}}`, `{{empresa_nombre}}`,
`{{departamento_cobro}}` (siempre «Departamento de IT»), `{{equipos}}` (bloque numerado, ver 5.2) y
`{{encargado_nombre}}`.

### 5.2 Datos de cada equipo

Cada equipo del documento muestra, igual que la hoja actual:

1. **Marca:** tipo + marca (p. ej. «Laptop Lenovo»; tipos: `laptop` → Laptop, `desktop` → Computadora
   de escritorio, `monitor` → Monitor, `phone` → Teléfono, `accessory` → Accesorio, `other` → Equipo).
2. **Modelo:** `assets.model`.
3. **Serie:** `assets.serie`.
4. **Accesorios:** los activos hijos (`parent_id`) del equipo, como texto («Cargador Dell, Mouse»);
   «Ninguno» si no tiene.
5. **Estado:** la **condición** del equipo (ver 5.3), o «Sin especificar».

Además cada equipo imprime la etiqueta de IT y «asignado el dd/mm/aaaa» (`assigned_date`). Un
accesorio con `parent_id` viaja dentro de su principal; un accesorio suelto, sin principal, se trata
como un equipo más.

### 5.3 Condición del equipo (campo nuevo)

`assets.condicion text null`, con los valores `nueva`, `buena`, `usada`, `reacondicionada` (CHECK).
Selector opcional en el formulario de equipos del IT Manager. Los equipos existentes quedan en
`null` y se imprimen como «Sin especificar» hasta que IT los complete. No se inventa un valor.

### 5.4 Generación del PDF

`lib/firma/hoja-equipos-pdf.ts` (función pura, sin base ni Storage):
`renderizarHoja({ titulo, texto, datos }) → Uint8Array`. Con `pdf-lib`: título centrado en negrita,
párrafos justificados con salto automático, bloque de equipos numerado (se continúa en otra página si
no cabe), y al final dos columnas como la hoja actual:

- **Empleado:** nombre impreso y «Firma electrónica en la hoja final» (la hoja final la agrega
  `sellarPdf` con la firma real).
- **Encargado:** nombre del encargado y «Emitido por {correo} el {fecha y hora}».

El estilo imita el Word de la empresa (Arial/Helvetica, negrita en el nombre de la empresa y en el
departamento de cobro).

### 5.5 Qué entra en un documento y datos congelados

- Un documento por **persona** y por asignación: asignar una laptop con su cargador genera una hoja;
  una asignación masiva (`actions.ts` ~586-626) se agrupa por persona, así salen N hojas y N
  correos como máximo, no uno por equipo.
- Tabla `rrhh_solicitud_equipos` (`solicitud_id`, `asset_id`, `empresa_id`, `datos jsonb`): una fila
  por equipo incluido, con la foto de marca, modelo, serie, accesorios, condición, etiqueta y fecha de
  asignación al pedir la firma. `solicitud_id` con `on delete restrict`.
- El PDF se sube a `rrhh-firmas` en `descargos/<empresa_id>/<uuid>.pdf` y se pasa a `emitir` como
  `CopiaPlantilla { nombre, path, sha256, version }`. `nombre` incluye el equipo principal («Hoja de
  responsabilidad — Laptop Lenovo V15 G4 (serie PF9XB5A31278)») para que la bandeja y el correo digan
  de qué trata; `version` es la del texto usado.

### 5.6 El encargado (opción A)

`{{encargado_nombre}}` es la persona de IT que asignó el equipo o pulsó el botón: se resuelve por su
correo en `employees` y, si no se encuentra, se imprime el correo. No hay firma dibujada del
encargado; la trazabilidad es «emitido por {correo} el {fecha y hora}» impreso en el documento y la
fila de la solicitud (`creada_por_email`). Si más adelante se quiere firma dibujada del encargado, se
agrega como un segundo firmante sobre este mismo documento (opción B del apartado 4).

### 5.7 Disparadores

**Automático.** Al terminar bien una asignación (de uno y en lote), si el equipo no tiene ya una
solicitud viva, se pide la firma. Es «mejor esfuerzo»: la asignación nunca se revierte; la respuesta
trae un campo `descargo` con el estado (`solicitado`, `sin_correo`, `no_enviado`, `ya_existia`) que la
pantalla muestra como aviso.

**Manual.** Botón «Pedir hoja de responsabilidad» / «Reenviar» en el detalle del equipo y en la
pestaña de equipos de la ficha. Con una pendiente, reenvía (anula la vigente y emite enlace nuevo,
como `reenviarSolicitudFirma`); sin ella, la pide.

**Cierre de ciclo.** Reasignar o liberar un equipo anula la solicitud PENDIENTE que lo cubre
(entera); la firmada nunca se toca.

### 5.8 Destinatario

**Solo al correo corporativo** (`employees.email`), por decisión del usuario: la persona ya trabaja
en la empresa y la hoja se firma desde su buzón de trabajo. `correo_personal` no se usa para este
documento y la regla «el personal no puede ser el corporativo» no interviene. Si la persona no
tiene un correo corporativo válido, no se crea la solicitud y el aviso lo dice (`sin_correo`).

### 5.9 Permisos

El disparo automático y el botón corren con los permisos del **IT Manager** (quien asigna el equipo),
no con los de RRHH: permiso de editar equipos, persona dentro de su ámbito, empresa de la solicitud
= la de la persona. El núcleo de `lib/firma/actions.ts` hoy exige permiso de RRHH; hay que extraer
la parte «crear solicitud con copia y enviar» para llamarla con contexto de IT, sin abrir la bandeja
de firmas ni las plantillas de subida a quien no es de RRHH.

### 5.10 Reglas de detalle

1. **Una solicitud viva por equipo.** Un equipo cubierto por una solicitud pendiente o firmada no
   genera otra (`ya_existia`); la clave es el equipo (`asset_id`), no la fecha de asignación. Un equipo
   nuevo para la misma persona recibe su propia hoja.
2. **Salida de un equipo.** Se anula la pendiente que lo cubre, entera; si otros equipos siguen con
   la persona, el botón manual vuelve a pedir una hoja con lo que quedó. La firmada prueba la
   entrega en esa fecha y no se toca.
3. **Fecha.** `{{fecha}}` es la de emisión (hoy); cada equipo lleva su fecha de asignación, así
   pedirla hoy para un equipo asignado hace meses no la fecha mal.
4. **Orden y limpieza.** Se sube el PDF, se llama a `emitir` y, con la solicitud ya creada, se
   insertan las filas de `rrhh_solicitud_equipos`. Si falla algo después de subir el PDF se intenta
   borrar el archivo; un huérfano ocasional en Storage es aceptable.

### 5.11 Lo que NO cambia

La ventana de firma pública, el token, el límite por IP, el sellado, la evidencia inmutable, el
documento `descargo_firmado` en el expediente y la bandeja de firmas.

## 6. Texto de la hoja (sembrado como versión 1)

Es el texto del formato de la empresa, sin cambios de redacción. Solo se reemplazan los datos por
marcadores y el texto entre corchetes `[Departamento de IT/Equipo Administrativo]` por
`{{departamento_cobro}}`.

> **Hoja de Responsabilidad para la Entrega de Equipos de IT**
>
> Fecha: {{fecha}}
>
> Yo, {{persona_nombre}}, empleado de **{{empresa_nombre}}**, reconozco que he recibido los
> siguientes equipos de IT en préstamo para uso exclusivo en actividades relacionadas con las
> responsabilidades laborales asignadas:
>
> {{equipos}}
>
> Entiendo y acepto que estos equipos son propiedad exclusiva de **{{empresa_nombre}}** y solo deben
> utilizarse para fines laborales autorizados. Además, reconozco que cualquier daño causado a estos
> equipos debido a un mal uso, negligencia o accidente mientras estén bajo mi custodia será mi
> responsabilidad.
>
> En caso de que ocurra algún daño a los equipos mencionados anteriormente, entiendo que
> {{empresa_nombre}} se reserva el derecho de cobrar los costos asociados con la reparación o
> reemplazo de dichos equipos. Los costos de reparación o reemplazo serán determinados por
> **{{departamento_cobro}}** y se deducirán de mi salario o se cargarán a mi cuenta, según lo
> acordado por ambas partes.
>
> Firmo este documento como prueba de que he recibido y comprendido mis responsabilidades con
> respecto al uso y cuidado de los equipos de IT de la empresa.
>
> Firma del Empleado · Firma de Encargado
> Nombre del Empleado · Nombre de Encargado

## 7. Qué se deja al implementador

- Extraer el núcleo de creación de solicitudes (5.9) sin duplicar `emitir` ni las reglas de
  duplicados, y fijar el contrato exacto de `descargo` en la respuesta de la acción.
- Detectar «ya tiene solicitud viva» y el índice parcial que lo respalde.
- Maquetación del PDF (márgenes, tipografía, columnas de firma); partir del estilo de `sellar.ts`.
- Cómo resolver el nombre del encargado desde su sesión.
- SQL de apoyo en `docs/operacion/` para cambiar el texto (versión nueva + desactivar la anterior).
- Pruebas: marcadores faltantes o desconocidos, congelado de datos, agrupación por persona,
  reasignación y devolución, multiempresa, equipos de otra empresa, condición vacía, y que un fallo
  de la hoja no deshaga la asignación.
- Verificación en el navegador de punta a punta cuando Resend pueda enviar.

## 8. Decisiones mías para que las revises

1. Una sola plantilla global, no por tipo ni por empresa.
2. El departamento que decide los costos queda fijo como «Departamento de IT».
3. Condición del equipo como campo nuevo y opcional; «Sin especificar» si está vacío.
4. Accesorios dentro del equipo principal, impresos en la línea «Accesorios».
5. ~~Correo corporativo como respaldo~~ → **decisión del usuario: solo al correo corporativo.**
6. No enviar hojas de lo ya asignado; la migración no dispara nada.
7. Devolución **anula** pendientes pero no genera constancia de devolución.
