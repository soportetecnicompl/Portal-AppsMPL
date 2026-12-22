# Aplicar plantillas a personas desde el módulo (parte 2a) — diseño

**Fecha:** 2026-12-09
**Estado:** aprobado por el usuario en conversación («Sí, 2a primero»)
**Antecedentes:** `2026-12-09-modulo-plantillas-documentos-design.md` (decisión 3.4 y parte 2), PR #133 (cimientos).

## 1. Intención

Desde la pantalla **Plantillas** se elige una plantilla activa y a quién pedirle la firma; sale por el
flujo de firma que ya existe (token de un solo uso, ventana de 7 días, sellado, expediente).

## 2. Metas y no-metas

**Metas**
- Botón «Aplicar» en cada plantilla **libre** de texto y en cada **PDF subido** (los PDF se siguen
  subiendo en Firmas; aquí solo se aplican).
- Se eligen personas de la empresa activa dentro del alcance del usuario; sale una solicitud por
  persona, al correo personal. Cada persona muestra su resultado: pedida, ya tenía una pendiente, sin
  correo personal, correo falló (la solicitud queda y se reenvía desde Firmas), error.
- Un solo permiso (el de gestor de plantillas: `admin_rrhh` o gestor habilitado) cubre editar y aplicar.

**No-metas (2b y siguientes):** selector de plantillas en las tareas de proceso; plantillas de sistema
(la hoja de equipos se dispara sola con equipos; no se aplica a mano); la devolución de equipos y el
contrato; vista consolidada (aplicar exige UNA empresa activa).

**Anti-metas:** pedir firma a alguien de otra empresa o fuera del alcance del usuario; mandar dos veces
el mismo documento a una persona que ya tiene uno pendiente; que lo ya emitido cambie si luego se edita
el texto (el PDF generado es la copia congelada: nombre, ruta, hash y versión van en la solicitud).

## 3. Decisiones

1. **Texto → PDF por persona.** Una plantilla libre no tiene PDF: se renderiza uno por persona con
   `renderizarHoja` (marcadores `{{fecha}} {{persona_nombre}} {{empresa_nombre}}`; `{{equipos}}` está
   prohibido en las libres), se sube a `rrhh-firmas` en `plantillas-aplicadas/<empresa>/<uuid>.pdf` y se
   emite con `emitir` (igual que la hoja de equipos). Si la solicitud no llega a crearse, el PDF subido
   se borra.
2. **Un PDF subido** se aplica sin renderizar: se copian nombre, ruta, hash y versión de la plantilla
   activa (como `crearSolicitudFirma` sin tarea).
3. **Duplicados.** El índice único de pendientes se apoya en la ruta del PDF; como el PDF de un texto es
   nuevo cada vez, el control es explícito: antes de renderizar, si la persona ya tiene una solicitud
   `pendiente` vigente SIN tarea con ese mismo nombre de plantilla, se informa «ya existía» y no se crea
   nada. Una pendiente ya vencida por fecha se marca `vencida` (como `liberarPendientes`) y no bloquea.
4. **Permiso y alcance.** `exigirGestorPlantillas()` y empresa activa única van primero. Cada persona
   pasa `alcanzaA(alcance, id)` y se lee por el ámbito: una persona de otra empresa o fuera del alcance
   da un mismo mensaje. Tope de 50 personas por pedido.
5. **Sin migración.** Todo usa tablas y columnas existentes.

## 4. Enfoques considerados

1. **Una acción nueva que emite directo con `emitir` (elegido):** el permiso es el de gestor, una sola
   puerta, y se reutiliza lo ya probado (`emitir`, `liberarPendientes`).
2. **Llamar `crearSolicitudFirma` por persona:** exigiría además `canEdit` y solo sirve a PDF subidos;
   un gestor habilitado sin `canEdit` fallaría persona por persona. Descartada.
3. **Un trabajo en segundo plano:** innecesario con tope de 50 personas.

## 5. Lo que queda al constructor

Forma exacta del panel, textos de los avisos y el orden de las personas.
