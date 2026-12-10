# Módulo de plantillas de documentos para firma — diseño

**Fecha:** 2026-12-09
**Estado:** borrador para aprobación
**Antecedentes:** módulo de firma (`lib/firma/*`, spec `2026-12-04-firma-documentos-onboarding-design.md`), hoja de responsabilidad de equipos (spec `2026-12-04-descargos-equipo-design.md`, PR #131), contrato como documento (`lib/rrhh/contrato-documento.ts`).

---

## 1. Intención y por qué

Hoy cada documento que se firma tiene su propia plantilla en un sitio distinto y ninguna tiene editor:
los PDF subidos viven en `rrhh_plantillas_firma` (por empresa), el texto de la hoja de equipos en
`rrhh_plantillas_documento` (global, se carga por SQL) y el contrato en `rrhh_plantillas_contrato`.
Cambiar una palabra de la hoja exige una migración. Agregar la política de TI o la devolución de
equipos exigiría repetir el trabajo.

Lo que se quiere: **un módulo aparte en RRHH donde se crean o suben las plantillas y desde el cual
se aplican las firmas**, sin pasar por el desarrollador cada vez que cambia un texto o llega un
documento nuevo.

## 2. Metas, no-metas y anti-metas

**Metas**
- Una pantalla «Plantillas» con un catálogo por empresa: se sube un PDF o se redacta un texto con
  marcadores, con vista previa en PDF.
- Cada cambio de texto es una **versión nueva**; la anterior se desactiva y nunca se edita (lo ya
  firmado conserva su texto).
- Desde la misma pantalla se **aplica** una plantilla: se elige a quién pedirle la firma y sale por
  el flujo de firma existente.
- **Plantilla por empresa**, tanto de texto como de PDF.
- **Permiso por usuario**: se habilita o deshabilita a cada persona desde el módulo.
- Primera tanda de contenido: la hoja de equipos (pasa a editarse desde el módulo), la **devolución
  de equipos** (nueva) y la **política de uso de TI** (la carga MPL desde el editor).

**No-metas (primera versión)**
- Unificar las tres tablas en una sola: no se migran datos firmados.
- Firmas de clientes externos.
- Editor visual tipo Word: el texto lleva `**negrita**`, marcadores y párrafos separados por línea en
  blanco, igual que la hoja.
- Redactar textos legales: el módulo no trae contenido legal propio salvo el de la hoja ya
  aprobada y un borrador de devolución marcado como tal.

**Anti-metas:** que cambiar una plantilla altere un documento ya firmado o ya emitido; que un usuario
sin permiso vea o aplique plantillas de otra empresa.

## 3. Decisiones

**3.1 Plantillas por empresa.** `rrhh_plantillas_documento` hoy es global (sin `empresa_id`). Se le
agrega `empresa_id not null`, y las restricciones únicas pasan a `(empresa_id, codigo, version)` y,
para la activa, `(empresa_id, codigo) where activa`. La migración copia la versión 1 de la hoja a
cada empresa existente y retira la fila global. *Llamada mía:* no hay texto de respaldo global; una
empresa sin plantilla activa de un tipo simplemente no genera ese documento (la asignación de equipos
nunca se bloquea, como ya está decidido).

**3.2 Dos clases de plantilla en el catálogo.**
- **De sistema** (`hoja_responsabilidad_equipos`, `devolucion_equipos`): el código las dispara solas
  y rellenan marcadores propios (`{{equipos}}`, `{{departamento_cobro}}`…). Se pueden editar pero no
  borrar ni cambiar de código.
- **Libres** (política de TI, NDA, lo que venga): texto con marcadores generales (`{{fecha}}`,
  `{{persona_nombre}}`, `{{empresa_nombre}}`) o un PDF subido. Se aplican a mano a personas.

**3.3 Permiso por usuario.** Los permisos de RRHH hoy son por rol (`portal_roles`). Se agrega una
tabla `rrhh_plantillas_gestores (empresa_id, email, habilitado)`. `admin_rrhh` siempre puede y no se
puede quitar (no hay bloqueo posible); el resto, solo si está habilitado en su empresa. Los
habilita y deshabilita `admin_rrhh` desde el propio módulo. Un permiso cubre editar y aplicar.

**3.4 Aplicar.** Elegir plantilla activa → elegir personas del alcance de la empresa → crear la
solicitud de firma con el flujo actual (token de un solo uso, ventana, sellado, expediente). Las
tareas de proceso con `clase firma` siguen eligiendo plantilla; ahora la lista sale del catálogo.

**3.5 Lo congelado no cambia.** La solicitud ya copia nombre, ruta, hash y versión de la plantilla;
no se toca. El módulo solo agrega versiones.

## 4. Enfoques considerados

1. **Módulo sobre las tablas existentes (elegido).** Menor riesgo y se entrega por partes.
2. **Tabla única de plantillas.** Más limpia, pero migra evidencia firmada. Descartada.
3. **Solo un editor de textos dentro de Firmas.** No es el módulo apartado que se pidió. Descartada.

## 5. Partes (cada una es un PR)

1. **Cimientos:** migración (empresa_id en plantillas de texto, tabla de gestores, verificador),
   guard de permiso, pantalla de catálogo con subir PDF, redactar texto con vista previa y
   versionar. La hoja lee su plantilla por empresa.
2. **Aplicar firmas** desde el módulo a personas elegidas, y selector de plantillas en las tareas
   de proceso desde el catálogo. Estado: 2a hecha (aplicar desde Plantillas); 2b hecha
   (selector y checklist de firmas); 2c pendiente (plantillas de texto en las tareas de proceso).
3. **Devolución de equipos:** plantilla de sistema y flujo igual al de la hoja, disparado al
   devolver el equipo.
4. **Contrato a firma remota:** conectar el documento de contrato ya generado al flujo de firma.

## 6. Lo que queda al constructor

Nombres de rutas, la forma exacta de la pantalla, el texto del borrador de devolución (marcado
«borrador, a revisar por Legal») y los mensajes de error. Los textos legales (contrato, política de
TI, NDA) los aporta MPL desde el editor.
