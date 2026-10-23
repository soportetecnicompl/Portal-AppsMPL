# Vacaciones y Permisos: solicitud guiada y calendario de Google

Fecha: 2026-10-22 · Estado: borrador para aprobar · Módulo: RRHH

## 1. Intención y por qué

Hoy pedir un permiso es lento y confuso: hay dos pantallas distintas (`/vacaciones` y `/mis-tramites`), el formulario pide el nombre del colaborador aunque ya está en su perfil, y varias situaciones reales no tienen dónde registrarse (salir unas horas, reportar una salida por trabajo). Además, nada de esto aparece en el Google Calendar de la gente.

Se quiere una **sola pantalla guiada, rápida y pensada para el celular** con cuatro casos, y que lo aprobado se vea en Google Calendar.

## 2. Los cuatro casos

| Caso | Quién aprueba | Con/sin sueldo | Calendario |
|---|---|---|---|
| **Vacaciones** | Jefe, luego RRHH | Siempre con sueldo (consume saldo) | Al quedar aprobada del todo |
| **Home Office** | Jefe, luego RRHH | El jefe propone, RRHH confirma (por defecto "con sueldo") | Al quedar aprobada del todo |
| **Diligencia personal** (por horas, hoy o mañana) | Solo el jefe; RRHH recibe el registro | El jefe propone, RRHH confirma después (no cambia el estado) | Al aprobarla el jefe |
| **Salgo por trabajo** (visita, cliente, caso) | Nadie: es un aviso | No aplica | Al instante |

Reglas comunes: nadie resuelve su propia solicitud; el rechazo exige motivo; el colaborador puede cancelar una solicitud propia mientras no esté resuelta; una aprobada solo la cancela quien aprueba (regla actual).

## 3. Objetivos, no objetivos y anti-objetivos

**Objetivos**
1. Pedir cualquiera de los cuatro casos en menos de 30 segundos desde el celular.
2. Cero datos repetidos: el nombre, el jefe, el saldo y la empresa salen del perfil.
3. Lo aprobado aparece en el Google Calendar personal y en un calendario compartido "Ausencias MPL".
4. El jefe aprueba rápido; RRHH confirma con un toque.

**No objetivos**
- No cambia el cálculo de nómina ni descuenta sueldo: "con/sin sueldo" queda registrado; su efecto lo define RRHH fuera de este cambio.
- No toca Incapacidades, Constancias ni el permiso especial por política (`/mis-tramites`): siguen como están.
- No reemplaza la bandeja de aprobación de `/vacaciones` para quien aprueba; la adapta a la cadena de dos etapas.

**Anti-objetivos (sería un fracaso aunque funcione)**
- Que el colaborador pueda marcarse un permiso con sueldo por su cuenta.
- Que el calendario compartido muestre motivos personales.
- Que un evento aparezca en el calendario y después la solicitud se caiga sin que el evento se borre.

## 4. Pantalla guiada (mobile-first, 375 px)

- Entrada: el menú "Mis vacaciones" pasa a llamarse **"Vacaciones y Permisos"** (misma ruta `mis-vacaciones`, sin redirecciones; cambia el `label` en `lib/rrhh/menu.ts` y `NOMBRES` en `lib/navegacion.ts`).
- La pantalla conserva el saldo y el historial propios, y suma el botón **"Nueva solicitud"** que abre el flujo en `/portales/rrhh/mis-vacaciones/nueva`.
- **Paso 1: "¿Qué necesitas?"** cuatro tarjetas grandes con ícono de línea sin fondo (Vacaciones, Home Office, Diligencia personal, Salgo por trabajo), cada una con una línea de ayuda.
- **Paso 2**, formulario corto sin el nombre del colaborador:
  - Vacaciones: desde, hasta, días hábiles y saldo restante calculados al vuelo, nota opcional.
  - Home Office: desde, hasta, motivo opcional.
  - Diligencia personal: botones Hoy/Mañana, hora de inicio y fin, motivo.
  - Salgo por trabajo: botones Hoy/Mañana, hora de inicio y fin, "¿a dónde o por qué?".
- Texto de interfaz en español con "tú"; botones `min-h-11 md:min-h-0`; tarjetas, sin tablas; errores con `role="alert"` y lo escrito se conserva.
- Debajo del botón de enviar, una línea dice quién lo aprueba ("Lo aprueba tu jefe y luego RRHH").

## 5. Modelo de datos (reutiliza `rrhh_solicitudes`)

- `tipo` suma `diligencia_personal` y `salida_trabajo`. Los tipos `vacaciones` y `home_office` ya existen. `permiso_con_sueldo` y `permiso_sin_sueldo` siguen existiendo para lo ya cargado y para quien registra una ausencia directa; la pantalla nueva no los ofrece.
- Columnas nuevas: `hora_desde time`, `hora_hasta time` (solo en los dos casos por horas; `hasta` = `desde`, un solo día), `destino text` (salida por trabajo), `sueldo_propuesto text` y `sueldo_confirmado text` con CHECK en (`con_sueldo`,`sin_sueldo`), `jefe_aprobo_email`, `jefe_resolvio_el`.
- Estados: se suma `pendiente_rrhh` entre `pendiente` y `aprobada` (vacaciones y Home Office) y `registrada` (salida por trabajo, sin aprobación). La diligencia pasa de `pendiente` a `aprobada` con el jefe; RRHH solo confirma el sueldo.
- `rrhh_ausencias` sigue siendo una fila por día; las ausencias por horas llevan `hora_desde`/`hora_hasta` y cuentan como medio día de aviso en el calendario interno, no descuentan saldo.
- Una tabla `rrhh_eventos_calendario` (solicitud_id, destino `personal|compartido`, `google_event_id`, `calendar_id`, estado, intentos) liga cada solicitud con sus eventos para poder borrarlos o reintentarlos.
- Zona horaria de las horas: `America/Tegucigalpa`; fechas con `fechaEnHonduras()`.

## 6. Flujo de aprobación

- **Vacaciones y Home Office:** el jefe (por `employees.jefe_id` y su cadena de mando) aprueba la primera etapa (`pendiente` → `pendiente_rrhh`); `admin_rrhh` aprueba la segunda (→ `aprobada`) y confirma con/sin sueldo en Home Office. Si el jefe rechaza, termina ahí. RRHH puede rechazar con motivo.
- **Diligencia personal:** el jefe aprueba (`pendiente` → `aprobada`) y propone sueldo; RRHH recibe un aviso y confirma el sueldo sin que eso sea una aprobación.
- **Salgo por trabajo:** se crea en estado `registrada`, avisa al jefe y queda como registro para RRHH. No requiere acción.
- Si quien solicita no tiene jefe asignado, la primera etapa la resuelve `admin_rrhh` directamente (no queda solicitud atascada).
- Las reglas actuales se mantienen: saldo y anticipación mínima para vacaciones, solapamientos, "nadie resuelve la propia".

## 7. Notificaciones

- Se reutiliza `notificar`/`destinatariosDe` con avisos genéricos (sin motivo ni detalle en el aviso).
- Tipos nuevos: `solicitud_paso_rrhh` (le toca a RRHH tras el jefe) y `salida_registrada` (aviso al jefe y registro a RRHH).
- Correo por Resend cuando esté configurado (hoy no lo está en producción).

## 8. Google Calendar

- Se agrega el scope `https://www.googleapis.com/auth/calendar.events` a `lib/google/llave.ts` como scope SEPARADO: el token de administración (suplantando a `admin_subject`, sin `subject`) sigue pidiendo solo los 3 de siempre (`SCOPES_ADMIN`), y el token de Calendar (con `subject`: el colaborador o el admin del tenant) pide solo `calendar.events`. Así, mientras Calendar no esté autorizado, IT Manager sigue andando. **El administrador de Google debe autorizarlo en la consola de administración (delegación de todo el dominio) EDITANDO la entrada del client ID de la cuenta de servicio con la lista COMPLETA de 4 scopes (`SCOPES`): pegar solo `calendar.events` reemplaza los 3 y tumba IT Manager. Lo hace una persona con ese rol, no el código.**
- Dos destinos:
  - **Calendario personal** del colaborador: título "Vacaciones", "Home Office", "Diligencia personal" o "Fuera: <destino>"; incluye el motivo.
  - **Calendario compartido "Ausencias MPL"**: "Ana Pérez, Vacaciones"; solo persona y tipo, sin motivo, salvo en "Salgo por trabajo", donde se ve el destino. El id del calendario se guarda como configuración.
- Vacaciones y Home Office: evento de día completo. Diligencia y Salgo por trabajo: evento con hora.
- Se crean solo cuando la solicitud queda aprobada del todo (la salida por trabajo, al instante). Si luego se cancela o se rechaza, los eventos se borran de los dos calendarios.
- Si Google falla, la solicitud sigue aprobada y el evento se reintenta (cola simple con `intentos` y un reintento diario); nunca bloquea al colaborador.
- Sin el scope autorizado, el módulo se apaga solo y avisa a RRHH; todo lo demás funciona.

## 9. Restricciones

- Fechas en Honduras (`fechaEnHonduras()`), nunca la hora local del servidor.
- `components/portal-sidebar.tsx` y los props de `RrhhSidebar` no se tocan.
- Lecturas de tablas de tenant con `clienteConAmbito`; se agregan tablas nuevas a `TABLAS_CON_EMPRESA`.
- Un archivo `'use server'` exporta solo funciones async.
- Migraciones con el procedimiento de Docker Postgres (fixture, 3 corridas, verificador) y SQL a correr a mano ANTES de desplegar.
- Probado con el acceso de pruebas local (colab1, jefatura, admin, analista).

## 10. Llamadas del autor (a confirmar)

1. Con/sin sueldo aplica a Home Office y Diligencia; en Home Office el valor por defecto es "con sueldo".
2. En la diligencia, RRHH confirma el sueldo sin aprobar.
3. Si no hay jefe asignado, aprueba `admin_rrhh` en la primera etapa.
4. Hoy una solicitud la resuelve el jefe **o** `admin_rrhh` en una sola etapa; el spec la cambia a dos etapas para Vacaciones y Home Office. Las solicitudes ya cargadas conservan su flujo actual.
5. La ruta se mantiene en `mis-vacaciones`; solo cambia el nombre en el menú.
6. Los permisos especiales por política y las constancias siguen en `/mis-tramites`.
7. Las ausencias por horas no descuentan saldo; solo se muestran.

## 10b. Calls resueltas tras la revisión del constructor (marcadas como decisión del autor)

1. **Primera etapa:** la resuelve cualquier jefe de la cadena de mando del solicitante (igual que hoy), no solo el jefe inmediato. Sin jefe vigente (sin jefe, jefe inactivo o sin cuenta del portal) resuelve `admin_rrhh`. Quien es jefe o RRHH no resuelve lo propio: pasa al nivel siguiente o a otro `admin_rrhh`.
2. **Solicitudes existentes:** una columna `flujo smallint not null default 1` en `rrhh_solicitudes`; las ya cargadas (incluidas las `pendiente` de hoy) quedan en `flujo = 1` (una etapa, como hoy) y las nuevas nacen con `flujo = 2`. El código soporta los dos; el verificador de la migración exige el valor por defecto.
3. **Cancelar:** el colaborador cancela la propia en `pendiente` y en `pendiente_rrhh`; el jefe no retira su aprobación (si se equivocó, RRHH rechaza en la segunda etapa). Una aprobada la cancela `admin_rrhh` (y el jefe en su diligencia). Al cancelar o rechazar se borran los eventos de calendario.
4. **Diligencia y RRHH:** `sueldo_confirmado` nulo es válido (pendiente de confirmar) y RRHH ve esas diligencias en su bandeja de Pendientes. RRHH puede cambiar lo propuesto y cancelar, pero no rechazar.
5. **Salgo por trabajo:** se registra aunque Google esté apagado (el evento queda en la cola); `hoy/mañana` con hora de Honduras; se permite registrar una salida cuya hora ya pasó el mismo día; no bloquea por solapamiento pero muestra un aviso si cae en vacaciones o Home Office aprobados.
6. **Calendario compartido:** `calendar_id` por empresa en una tabla de configuración (no variable de entorno); lo crea y lo comparte a mano el administrador de Google con quien corresponda; los eventos del compartido los escribe la cuenta de servicio suplantando a `admin_subject` del tenant, y los personales suplantando al colaborador.
7. **Días y solapamientos:** Home Office cuenta días hábiles (feriados de `rrhh_feriados`); una ausencia por horas no puede caer en un día aprobado de vacaciones (se rechaza al crear) y sí puede caer en un Home Office.
8. **Validaciones por caso:** Vacaciones conserva su anticipación mínima; Home Office, Diligencia y Salgo por trabajo no exigen anticipación; la diligencia tiene un máximo de horas por solicitud, **4 por defecto**, configurable en `rrhh_politicas` (`diligencia.max_horas`).

## 11. Lo que queda al constructor

Nombres de columnas y funciones SQL, la estructura de la cola de eventos, el texto exacto de las ayudas, la validación de horas (hora fin posterior a inicio, ventana "hoy o mañana"), y el manejo de solapamientos entre ausencias por horas y días completos.
