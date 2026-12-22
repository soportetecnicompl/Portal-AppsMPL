# Contrato firmado del onboarding: el paso se deriva de la firma del contrato

**Fecha:** 2026-12-21. **Tamaño:** cambio pequeño (diseño corto). **Estado:** pendiente de aprobación.

## Intención

El paso «Contrato firmado» del onboarding de RRHH es hoy una casilla que alguien marca a mano, sin ningún
soporte. Ya existe en el portal el contrato como documento: se registra con sus términos
(`rrhh_contratos`), se genera con la plantilla activa y los marcadores (`rrhh_contratos_documento`) y la
persona lo firma con su cuenta del portal (`firmarContrato`). Lo único que falta es unir los dos: que el
paso se cumpla cuando esa firma existe, no cuando alguien dice que existe. Es la misma tesis del resto de
la reforma: el avance no se declara, se deriva.

## Objetivos

- «Contrato firmado» pasa a ser un paso **derivado** del carril de RRHH, como «Expediente completo».
- El paso dice qué falta, en cuatro estados, leídos del contrato VIGENTE de la persona:
  - sin contrato registrado → «Falta registrar el contrato»;
  - con contrato, sin documento generado → «Falta generar el documento del contrato»;
  - con documento enviado, sin firmar → «Falta que la persona lo firme»;
  - documento firmado → «Contrato firmado» (paso cumplido).
- El detalle del proceso ofrece un enlace a la ficha de la persona, donde ya están el registro del
  contrato, su vista previa y «Generar».

## No objetivos

- No se redacta ni se toca el texto legal: la plantilla activa la cargó MPL (2026-10-11) y sigue siendo suya.
- No hay botón «Preparar contrato» dentro del proceso (opción B del brainstorming; queda para después).
- No se manda correo ni se usa el flujo de firma por enlace (`rrhh_solicitudes_firma`): la persona firma en
  el portal. Por eso no depende de Resend.
- Los onboardings ya abiertos no cambian: conservan su casilla.

## Anti-objetivos

- Que el salario llegue a quien no puede verlo. El motor solo recibe el ESTADO del contrato (cuatro
  valores), nunca términos ni cuerpo. IT no ve tareas de RRHH.
- Que un error de lectura figure como «falta el contrato»: igual que con la ficha, si no se puede leer, se lanza.

## Enfoque elegido

**A, derivar de la firma** (frente a B, un botón con formulario dentro del proceso, y C, dejar la casilla). A
reutiliza lo existente, no agrega pantallas de captura y mantiene la regla de que ninguna tarea derivada se marca.
El costo es que RRHH sale del proceso a la ficha para registrar y generar el contrato.

## Diseño

1. **Motor** (`lib/rrhh/procesos.ts`, puro): `contrato_firmado` entra en `CLAVES_DERIVADAS`;
   `Realidad.contrato: 'sin_contrato' | 'sin_documento' | 'sin_firmar' | 'firmado'`; su fila en
   `COMPROBACIONES` (cumplido solo con `'firmado'`) y en `TEXTO_COMPROBACION` con los cuatro textos.
2. **Lectura** (`getRealidad`, `lib/rrhh/procesos-server.ts`): lee el contrato vigente de la persona y el
   estado de su documento, con las mismas guardas de ámbito que la ficha. Solo el estado sale de ahí.
3. **Pantalla** (`proceso-detalle-view.tsx`): en la tarea derivada `contrato_firmado`, enlace «Ir a su
   contrato» a la ficha de la persona (misma pestaña/ancla donde está el panel del contrato).
4. **Migración** `20261222000000_rrhh_onboarding_contrato_derivado.sql` (idempotente, con verificador y
   reverso): `contrato_firmado` de la plantilla pasa a `derivada`, `tipo_documento = ''`,
   `plantilla_firma_id = null`. El editor de pasos acepta `contrato_firmado` como derivada de RRHH.
5. **Orden de despliegue (al revés de la migración anterior):** primero el código, después la migración. El
   código viejo reportaría «no comprobable» un paso derivado que no conoce.

## Lo que se deja al constructor

Nombres exactos de columnas del vigente (`rrhh_contratos.vigente`), el ancla de la ficha, y la forma de la
consulta (una con join o dos). Se resuelve leyendo el código; no cambia lo que se construye.

## Por verificar antes de dar por cerrado

- `getPlantillaActiva(empresaId)` se pide por empresa: comprobar que la plantilla de contrato aplique a las
  tres empresas (en producción hay una sola plantilla). Si no, «Generar» fallaría en las otras dos y habría
  que decidir si se duplica por empresa. No bloquea este cambio, pero sí que el paso se pueda cumplir allí.
- Quién puede generar: exige `canEdit` y `canSeeCompensation`. El paso se muestra a todos con acceso al
  proceso, pero lo corrige solo quien tiene ese permiso.
