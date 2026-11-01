# Paquete C1: móvil, buscador (Ctrl+K) y campana — diseño

Fecha: 2026-10-16. Alcance: portal RRHH (`app/portales/rrhh`, `components/rrhh`) y el shell compartido (`components/portal-sidebar.tsx`).

## Por qué

La persona que administra el portal es de outsourcing y necesita **aprobar desde el celular**; los colaboradores también lo usarán sobre todo desde el celular para pedir cosas (Mis trámites, ausencias, Pulse). Hoy el portal no está pensado para pantallas pequeñas y quien aprueba no se entera de lo pendiente sin entrar a cada pantalla.

Éxito: desde un celular de ~375px, una persona con permiso de aprobar abre el portal, ve cuántas cosas le esperan, aprueba o rechaza sin error de toque, y un colaborador puede pedir un trámite y responder Pulse cómodamente. En computador sigue todo igual, más buscador y campana.

## Lo que dijo la persona (decisiones)

- Móvil: **barra inferior de 4 botones** (Inicio, Pendientes con contador, Buscar, Menú). Arriba solo el título. Elegido sobre la alternativa de barra superior con cajón.
- Ctrl+K busca **pantallas, personas y solicitudes**.
- Campana **dentro del portal** y **también correo, uno por cada solicitud nueva**, con **datos y enlace**.
- Orden de entrega: tres piezas independientes, cada una con su PR.

## Hallazgos del código que condicionan el diseño (leídos, no probados en dispositivo)

- Menú: `lib/rrhh/menu.ts` (módulo puro, `menuDeAlcance`, `alcanceVe`), renderizado por `components/rrhh/sidebar.tsx` sobre `components/portal-sidebar.tsx` (compartido con IT Manager), fijo en 220px sin versión móvil. `lib/rrhh/menu.test.ts` fija con regex la llamada literal a `menuDeAlcance(...)` en `sidebar.tsx` y los props de `app/portales/rrhh/layout.tsx`: cualquier cambio debe mantenerlas o actualizar esos tests en el mismo commit.
- `components/ui/button.tsx` `tamano="sm"` mide ~30px; acciones por fila en `solicitudes-view.tsx` son íconos de ~28px pegados (riesgo de aprobar/rechazar por error).
- Varios modales sin `max-h`/`overflow-y-auto`; `min-w-[12–16rem]` en filas; 10 archivos con tablas con scroll horizontal y sin tarjetas.
- No existe buscador global, campana, tabla de notificaciones ni PWA. Existen: `lib/correo.ts` (Resend; requiere `RESEND_API_KEY` y `CORREO_REMITENTE`, devuelve error si faltan), `lib/rrhh/avisos*.ts`, y la lógica de "quién puede resolver" (`puedeResolverTramites`, `alcanceVe`, alcance del guard).

## Objetivos

1. Portal RRHH usable en 375px para las pantallas de aprobar y de pedir.
2. Una vista "Pendientes" que junta todo lo que le toca resolver a cada persona.
3. Buscador global rápido, con Ctrl+K en computador y botón Buscar en móvil.
4. Campana con contador y correo por solicitud nueva.

## No objetivos / anti-objetivos

- No rediseñar el computador ni cambiar el menú lateral allí.
- No PWA, ni notificaciones push al celular, en este paquete.
- No resumen diario de correos.
- Anti-objetivo: que el buscador o la campana muestren **algo que la persona no podía ver ya** (sueldo, nombres fuera de su alcance, trámites ajenos). Un buscador que filtra información es peor que no tenerlo.
- Anti-objetivo: que el correo incluya datos sensibles.

## Diseño por pieza

### Pieza 1 — Base móvil
- Bajo `md`: el menú lateral se oculta; aparece la barra inferior (Inicio, Pendientes, Buscar, Menú). "Menú" abre un panel con las entradas de `menuDeAlcance` (misma fuente única, sin duplicar la lista). Colaboradores de alcance 'propio' ven el mismo patrón; "Pendientes" para ellos muestra el estado de lo suyo (ver pieza 3).
- Botones de acción (Aprobar, Rechazar y equivalentes) de ≥44px con texto, separados entre sí, en las pantallas de aprobación: solicitudes (vacaciones/ausencias), incapacidades, bandeja de Trámites.
- Modales con `max-h` y desplazamiento interno; quitar `min-w` que desborda.
- Las tablas de las pantallas donde se aprueba o se pide pasan a tarjetas bajo `md`; el resto conserva el scroll horizontal.
- `theme-color` en el layout raíz.
- Los tests que leen el fuente (menú) se actualizan en el mismo commit; tests de componente de la barra con jsdom.

### Pieza 2 — Buscador
- Cmd/Ctrl+K abre un cuadro; en móvil, el botón Buscar. Un solo endpoint de servidor (server action con el guard de RRHH) que devuelve tres grupos: **pantallas** (de `menuDeAlcance`, así solo las que la persona ve), **personas** (colaboradores dentro de su alcance/empresa), **solicitudes y trámites** (los que la persona puede ver: los propios, o los de su alcance si resuelve).
- Resultados con tope (p. ej. 8 por grupo) y mínimo de 2 caracteres. Las consultas pasan por `clienteConAmbito` (multiempresa) y respetan `max_rows`.
- Nunca devuelve sueldo, motivo médico ni texto de constancias; solo etiquetas (nombre, tipo, estado, fechas).
- Sin librería nueva si basta un diálogo propio accesible (rol `dialog`/`combobox`, teclado ↑↓ Enter Esc); decisión del constructor.

### Pieza 3 — Pendientes, campana y correo
- **Qué cuenta como pendiente:** por persona y según quién puede resolver: solicitudes de ausencia/vacaciones pendientes, incapacidades pendientes, trámites pendientes. El cálculo vive en un módulo puro + servidor único, reutilizando `puedeResolverTramites`, `alcanceVe` y el alcance del guard; no se duplican reglas de permisos. Para el colaborador, "Pendientes" muestra el estado de sus propias solicitudes (pendiente/aprobada/rechazada) y las encuestas Pulse por responder.
- **Campana y contador:** el contador de la barra inferior (móvil) y la campana (computador) muestran el total; ambos se calculan en servidor al cargar el layout y se refrescan al navegar. Sin tiempo real en esta versión.
- **Notificaciones persistentes:** tabla nueva `rrhh_notificaciones` (empresa, destinatario, tipo, referencia, creada, leída). Se crea una fila para cada persona que puede resolver cuando entra una solicitud nueva, y para el solicitante cuando se resuelve la suya. Entrar al detalle o marcar leída la apaga. Migración idempotente con verificador, sin permisos para anon/authenticated, `service_role` solo con los permisos necesarios; entra en `TABLAS_CON_EMPRESA`.
- **Correo:** uno por solicitud nueva, enviado a cada persona que puede resolverla (según alcance), y uno al solicitante cuando se resuelve. Contenido: tipo, nombre del solicitante, fechas o resumen corto y un **enlace** a la pantalla. **Nunca** sueldo, diagnóstico o motivo médico, ni el texto de la constancia ni el comentario libre (esto es decisión del autor del diseño, a confirmar). Envío con `lib/correo.ts`; un fallo de correo **no** debe impedir crear la solicitud ni la notificación en el portal; se registra y se sigue.
- **Dependencia externa:** el correo requiere Resend configurado (dominio verificado, `RESEND_API_KEY`, `CORREO_REMITENTE`). Sin eso, la campana funciona y el correo queda deshabilitado con mensaje claro; no es un bloqueo del PR.

## Restricciones

- Next.js 16 App Router, React 19, TypeScript, zod 4, Vitest + Testing Library; fechas con `fechaEnHonduras()`; nada exportado que no sea async desde archivos `'use server'`.
- Multiempresa: toda lectura nueva con `clienteConAmbito`/`alcanceEmpresa`; guardián `lib/empresas/tablas.test.ts`.
- Migraciones: se corren a mano en Supabase; se prueban en Docker Postgres y traen verificador que falla si se debilita.
- PRs apilados o independientes, abiertos y **nunca mergeados sin autorización**.

## Orden de entrega

1. Base móvil (sin migración; solo código).
2. Buscador (sin migración).
3. Pendientes + campana + correo (con migración; avisar orden de despliegue: migración antes del código).

## Pendiente de decidir por el constructor (sensato por defecto)

- Librería o componente propio para el cuadro de búsqueda.
- Umbral exacto del breakpoint (se propone `md` = 768px).
- Cantidad de resultados por grupo y política de purga de notificaciones leídas (se propone conservarlas 90 días).
- Textos exactos del correo.

## Riesgos y cosas a confirmar con la persona

- Datos en el correo: ver arriba; se propone omitir sensibles.
- Resend aún sin configurar: sin él no hay correo.
- Auditor y jefatura: si la analítica vuelve a ellos queda fuera de este paquete.
- Sin recorrido manual en dispositivo real hasta que se pruebe con la persona.

## Decisiones del autor tras la revisión (son llamadas mías, a confirmar)

- **Destinatarios:** la lista se calcula al crear la solicitud: quienes hoy pueden resolverla (RRHH/analistas, y jefatura donde su alcance ya les permite resolver), de la misma empresa. Una fila de `rrhh_notificaciones` y un correo por destinatario. Si nadie en alcance puede resolverla, va a `admin_rrhh`. Quien pide no se notifica a sí mismo aunque pueda resolver. Cubre las tres clases: ausencias/vacaciones, incapacidades y trámites.
- **Contador vs. tabla:** el **número** de la barra inferior y de la campana son los *pendientes reales* calculados en vivo (si otra persona resuelve, baja solo). La tabla `rrhh_notificaciones` alimenta la **lista** de la campana y el rastro de correos; una fila se marca leída al abrirla. Una única función de servidor `notificar(...)` crea la fila y envía el correo; se llama desde las acciones que crean y resuelven cada tipo (el constructor localiza los puntos de entrada; un fallo de correo nunca bloquea la acción).
- **Pulse:** ya está en main. "Pendientes" del colaborador reutiliza lo que `inicio` ya calcula (`getRondasPendientes`); no se añade ninguna marca nueva de "ya respondió" que rompa el anonimato.
- **Alcance y empresa:** las mismas reglas que las listas existentes de RRHH; los correos y la búsqueda nunca cruzan empresas. Quien no puede resolver nada (p. ej. auditor) ve campana y Pendientes vacíos de "por resolver", y el buscador solo con lo que ya puede ver.
- **Correo de incapacidades:** solo "Nueva incapacidad pendiente" + nombre y enlace, sin tipo ni fechas ni motivo. Ausencias/vacaciones y trámites llevan tipo y fechas.
- **Pantallas con tarjetas (pieza 1):** solicitudes, incapacidades, bandeja de Trámites, Mis trámites, Mis vacaciones y Nuevo trámite. El resto conserva scroll horizontal.
- **Alcance del shell:** barra inferior y ocultar el menú solo en el layout de RRHH; IT Manager no cambia.
