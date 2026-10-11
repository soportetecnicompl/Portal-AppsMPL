# Analítica de RRHH — listas por persona y exportación a Excel

Fecha: 2026-10-11 · Continúa [B1, el tablero de analítica](2026-10-10-analitica-rrhh-design.md) (ya en `main`).

## 1. Objetivo

Tres cosas que el tablero de B1 no hace y se pidieron al verlo:

1. **Poder llegar a la persona.** Hoy el tablero muestra cifras ("3 contratos vencen en 30 días") pero no dice **quiénes**. Cada cifra con personas detrás debe abrir su lista, con un enlace a la ficha del colaborador y un buscador para encontrarlo fácil.
2. **Exportar a Excel con una hoja por tema.** El CSV actual es un solo texto con cifras. Se necesita un libro de Excel con una pestaña de altas (con nombre e información), otra de bajas, otra de ausentismo, y así con el resto.
3. **Que sea de admin y RRHH, y lo primero que ven.** Solo el rol de administración de RRHH y el de analista de RRHH pueden ver el tablero y exportarlo, y es la **primera pantalla** al entrar al portal de RRHH.

Éxito:

- Desde cualquiera de las cuatro pestañas se llega, con un clic, a la lista de personas de esa cifra y desde ahí a su ficha.
- El `.xlsx` abre en Excel con las hojas y columnas descritas en §6, con fechas reales y filtros.
- Nada de lo nuevo muestra más de lo que la persona ya puede ver (alcance, ámbito, compensación, datos clínicos).
- Una jefatura, un colaborador o un auditor no ven la entrada, no abren la página escribiendo la URL ni descargan el Excel.
- Al entrar al portal de RRHH, admin y analista aterrizan en el tablero; los demás roles aterrizan donde aterrizaban.

## 2. Decisiones tomadas

| Tema | Decisión |
|---|---|
| Formato de exportación | **Un solo archivo `.xlsx`** con una hoja por tema (un CSV no puede tener pestañas) |
| Alcance de las listas | **Las cuatro pestañas**, con un mismo componente |
| Presentación | Al pulsar una cifra se despliega debajo la lista de esas personas, con buscador por nombre; cada nombre enlaza a `/portales/rrhh/colaboradores/{id}` |
| Dónde se genera el Excel | **En el servidor**, en una ruta propia, con la misma guarda y la misma consulta que la pantalla |
| Librería | `exceljs` (MIT, solo servidor) |
| Quién | **Solo `admin_rrhh` y `analista_rrhh`** (el super admin cuenta como `admin_rrhh`). Jefatura, colaborador y auditor quedan fuera: ni menú, ni página, ni Excel |
| Dónde | **Primera pantalla del portal de RRHH** para esos dos roles. El catálogo, que hoy ocupa la raíz, pasa a `/portales/rrhh/catalogos` |
| Tope en pantalla | 1000 filas por lista (confirmado) |
| Hoja Plantilla | Lista completa de personas activas (confirmado) |
| Privacidad | Nunca salario, diagnóstico ni texto libre. Los tipos de ausencia salen con su valor real (sin diagnóstico) porque solo los ven roles de RRHH; el velado por alcance queda como defensa en profundidad |

## 3. Lo que ya existe y se reutiliza (verificado 2026-10-11)

- `getAnalitica` y `armarAnalitica` (`lib/rrhh/analitica/`): ya leen con alcance y ámbito y filtran por el conjunto de ids de `getColaboradores`; ese conjunto trae, por persona, `first_name`, `last_name`, `sede`, `dept`, `departamento_id`, `puesto_id`, `tipo_contrato`, `estado_laboral`, `start_date`, `end_date` y `empresa_id` (`lib/rrhh/types.ts`).
- `velarSegunAlcance` (`lib/rrhh/analitica/velo.ts`) para los tipos de ausencia sensibles (se conserva como defensa en profundidad); `filasDeCsv` (`csv.ts`) con las cifras de cada pestaña; `leerParametros`, `construirQuery` (`parametros.ts`).
- `getPuestos(ámbito, false)` (`lib/rrhh/catalogos.ts`): nombres de puesto **sin** la banda salarial (el `false` excluye la compensación).
- La ficha `/portales/rrhh/colaboradores/[id]` ya comprueba el alcance y da 404 si la persona no se alcanza.
- `Button`, `clasesBoton`, `EstadoVacio` y `usePestanas`.
- El `proxy` solo protege las rutas bajo `/portales`; las rutas bajo `/api` **no** pasan por él.
- `/portales/rrhh` es la URL del portal en el catálogo (`lib/portales.ts`) y hoy su página es **Catálogos** (solo para alcance `todos`); las jefaturas se redirigen a `/colaboradores` y los colaboradores a `/inicio`. El super admin usa el rol `admin_rrhh` (`ROL_SUPER_ADMIN` en `lib/rrhh/guard.ts`).
- Varias acciones refrescan la ruta `/portales/rrhh` (`revalidatePath`); las que refrescan la pantalla de Catálogos deberán apuntar a la ruta nueva.

## 4. Datos: el bloque `detalle`

`armarAnalitica` devuelve hoy solo cifras. Se agrega `detalle`, un objeto con una lista por tema, calculado por funciones puras nuevas en `lib/rrhh/analitica/detalle.ts` a partir de los mismos datos ya filtrados por el conjunto de ids. Cada fila lleva `id` (el del colaborador, para el enlace) y se ordena por lo más urgente primero y luego por nombre.

Columnas comunes de persona: **Nombre** (nombre y apellido), **Departamento**, **Sede**, **Puesto**. La columna **Empresa** aparece solo en el consolidado.

| Lista | Quiénes | Columnas propias |
|---|---|---|
| `plantilla` | En plantilla a `hasta` | Tipo de contrato, fecha de ingreso, antigüedad (meses) |
| `altas` | `start_date` dentro del periodo | Tipo de contrato, fecha de ingreso |
| `bajas` | `end_date` dentro del periodo | Fecha de ingreso, fecha de baja, antigüedad al salir (meses) |
| `incompletos` | Personas con fechas incompletas o incoherentes | Estado laboral, fecha de ingreso, fecha de baja, **qué falta** ("Sin fecha de ingreso", "Inactivo sin fecha de baja", "Baja anterior al ingreso") |
| `ausencias` | Cada día de ausencia del periodo | Fecha, tipo (velado si procede), si cuenta como ausentismo |
| `incapacidades` | Casos `registrada` que tocan el periodo (solo alcance `todos`) | Tipo, desde, hasta, días dentro del periodo |
| `fueraHoy` | Fuera hoy | Tipo(s) (velados si procede) |
| `saldos` | Cada persona con su saldo | Saldo (días), próximo vencimiento (fecha y días), marcas "Más de 30 días" y "Por vencer" |
| `contratos` | Vigentes con fin ≤ hoy + 90 días y vigentes ya vencidos | Tipo de contrato, fecha de fin, días restantes (negativo = vencido), cubeta |
| `evaluaciones` | Creadas en el periodo o enviadas sin firmar hace más de 30 días | Periodo (texto), estado, creada, enviada el, días desde el envío, "Sin firmar > 30 días" |
| `procesos` | Altas y bajas en curso | Tipo (alta o baja), estado, fecha objetivo |

Lecturas nuevas o ampliadas en el servidor (todas con alcance y filtradas por el conjunto de ids): `periodo` en evaluaciones, `fecha_objetivo` en procesos, y los nombres de puesto con `getPuestos(ámbito, false)`. `COLUMNAS_PROHIBIDAS` y su test siguen vigentes: no entran salarios, moneda, diagnóstico, médico, centro médico ni texto libre.

**Peso en pantalla:** en un rango largo la lista `ausencias` puede tener miles de filas. La **página** recorta cada lista a **1000 filas** antes de pasarla a la vista (`recortarDetalle`), conservando el total, y la vista avisa "Mostrando 1000 de N; el Excel trae todas". La ruta de Excel usa el detalle completo.

## 5. Acceso, portada y pantalla

**Acceso.** Una función pura `puedeVerAnalitica(role)` en `lib/rrhh/permissions.ts` (verdadera solo para `admin_rrhh` y `analista_rrhh`) es la única fuente: la usan el menú, la página y la ruta de Excel. El menú recibe esa bandera y solo entonces incluye **Analítica** (como primera entrada, en una sección **Resumen**). Esto **quita** el acceso que B1 dio a las jefaturas y a los auditores.

**Portada.** `/portales/rrhh` pasa a ser un enrutador por rol, sin pantalla propia (función pura `destinoDePortada(role, alcance)`): `admin_rrhh` y `analista_rrhh` → `/portales/rrhh/analitica`; el resto de alcance `todos` (auditor) → `/portales/rrhh/catalogos` (donde aterrizaba); alcance `equipo` → `/portales/rrhh/colaboradores`; alcance `propio` → `/portales/rrhh/inicio`. La pantalla de Catálogos se mueve **sin cambios** a `app/portales/rrhh/catalogos/page.tsx`; la entrada **Catálogos** del menú apunta a ella y las acciones que la refrescan (catálogos, políticas, plantillas de contrato, parámetros legales) pasan a refrescar `/portales/rrhh/catalogos`.

**Pantalla.**

- Cada tarjeta o barra cuya cifra tiene personas detrás pasa a ser un **botón** (`aria-expanded`), con el mismo aspecto de hoy y una señal de que se puede abrir.
- Al pulsar, se despliega debajo del tablero el panel **Lista**: título ("Contratos que vencen en 30 días"), número de personas, buscador por nombre (filtra en el navegador), y una tabla con **Nombre** (enlace a la ficha) más las columnas propias de la lista. Un botón "Cerrar".
- Una sola lista abierta a la vez; cambiar de pestaña la cierra.
- Estado vacío con `EstadoVacio` ("Nadie en esta lista"); si la lista está recortada, el aviso de §4.
- Mapa cifra → lista: plantilla (Plantilla al cierre → `plantilla`; Altas → `altas`; Bajas → `bajas`; aviso de datos incompletos → `incompletos`), ausentismo (Días de ausencia, barra por tipo → `ausencias` filtradas; Fuera hoy → `fueraHoy`; Incapacidades registradas → `incapacidades`), vacaciones (Con más de 30 días y Por vencer → `saldos` filtrados), contratos y desempeño (cada cubeta → `contratos` filtrado; evaluaciones por estado y sin firmar → `evaluaciones` filtradas; altas y bajas en curso → `procesos` filtrados).

## 6. Excel

Una ruta `GET /portales/rrhh/analitica/exportar?desde=&hasta=&comparar=` (bajo `/portales`, para que el `proxy` redirija a quien no tiene sesión) que:

1. Llama a `requireRrhhPerms()` y comprueba `puedeVerAnalitica(perms.role)`; si falla responde **401** (no autenticado) o **403** (sin acceso o sin el rol), nunca una redirección.
2. Lee los parámetros con `leerParametros` (un rango inválido vuelve al mes en curso, igual que la pantalla) y llama a `getAnalitica` con el mismo contexto: el archivo no puede mostrar más de lo que la pantalla permite.
3. Arma el libro con una función pura `libroDeAnalitica(datos)` y responde con `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="analitica-rrhh-{desde}-a-{hasta}.xlsx"` y `Cache-Control: no-store`.

La vista reemplaza el botón "Exportar CSV" por **Exportar a Excel**, un enlace `<a href download>` (no una navegación del cliente) con el rango y `comparar` actuales.

**Hojas** (nombres de menos de 31 caracteres, sin caracteres especiales): `Resumen`, `Plantilla`, `Altas`, `Bajas`, `Datos incompletos`, `Ausentismo`, `Incapacidades`, `Fuera hoy`, `Vacaciones`, `Contratos`, `Evaluaciones`, `Procesos`. `Resumen` reutiliza las cifras que hoy salen en el CSV (`filasDeCsv`, renombrada `filasDeResumen`) con las razones como porcentaje. Cada hoja: encabezado en negrita, primera fila fija, filtro automático, anchos de columna razonables, **fechas como fechas reales** de Excel (no texto) y números como números.

El botón y la ruta del CSV se retiran: `csvDeAnalitica` y su test dejan de usarse y se borran; `filasDeCsv` pasa a ser `filasDeResumen`.

## 7. Privacidad y alcance

- Todo sale de `getAnalitica`, así que hereda los dos cerrojos (alcance en cada consulta y filtro por el conjunto de ids). Las listas nuevas se construyen **solo** con filas ya filtradas.
- **Solo los roles `admin_rrhh` y `analista_rrhh`** llegan al tablero y al Excel; ambos tienen alcance `todos`, así que la hoja `Incapacidades` existe siempre y los tipos de ausencia salen con su valor real, **sin** diagnóstico ni médico. El velado por alcance de equipo (`velarSegunAlcance`) se conserva como defensa en profundidad: ya no es alcanzable desde la interfaz, pero si un cambio futuro abriera el tablero a otro rol, seguiría fallando cerrado.
- Nunca: salario, moneda, banda salarial, diagnóstico, médico, centro médico, notas, motivos ni comentarios. No se exporta el correo de las personas.
- El enlace a la ficha no abre nada nuevo: la ficha ya devuelve 404 a quien no alcanza a esa persona.
- Un valor de texto que empiece por `=`, `+`, `-` o `@` (un nombre, por ejemplo) se escribe como texto, nunca como fórmula.

## 8. Librería

`exceljs` 4.4.0, licencia MIT, **solo en el servidor** (no entra en el paquete del navegador). Su último release es de diciembre de 2024 y arrastra dependencias antiguas (`archiver`, `fast-csv`, `uuid` 8): se ejecuta `npm audit` al instalarla y el resultado se anota en el PR. Se descarta `xlsx` (SheetJS) porque su versión publicada en npm está sin mantener y con vulnerabilidades conocidas. Si el audit de `exceljs` trae algo explotable en este uso (solo se escribe un libro propio, nunca se lee uno ajeno), se vuelve a decidir antes de mergear.

## 9. Pruebas

- **Puras (`detalle.ts`):** cada lista con casos de borde (periodo de un día, alta y baja el mismo día, persona sin departamento ni puesto, contrato que vence hoy, 30 y 31 días, vencido, evaluación enviada hace 30 y 31 días, saldo exactamente en el umbral, orden por urgencia y luego por nombre).
- **Alcance (el punto delicado):** en `analitica-server.test.ts`, filas de una persona ajena en todas las lecturas no entran en ninguna lista ni en `nombresDePersonas`; con equipo y `miEmployeeId` nulo, las listas de ausencias salen veladas y no hay `incapacidades`; una lectura que falla hace fallar la consulta.
- **Componentes (jsdom):** pulsar una cifra abre su lista, el buscador filtra, el nombre enlaza a `/portales/rrhh/colaboradores/{id}`, solo hay una lista abierta, cambiar de pestaña la cierra, el aviso de recorte aparece, el botón de Excel apunta a la ruta con el rango y `comparar`.
- **Excel:** el libro generado se **lee de vuelta con `exceljs`** y se comprueba: nombres de las hojas, encabezados de cada una, filas esperadas, fechas como fechas, ninguna columna de `COLUMNAS_PROHIBIDAS`, un nombre que empieza por `=` queda como texto, la hoja `Incapacidades` no existe para la jefatura y los tipos van velados.
- **Ruta:** responde 401/403 sin permiso y el tipo de contenido y el nombre de archivo correctos; la guarda usa `puedeVerAnalitica`.
- **Acceso y portada:** `puedeVerAnalitica` es verdadera solo para `admin_rrhh` y `analista_rrhh` (probado con los cinco roles); el menú incluye **Analítica** solo con la bandera; `destinoDePortada` se prueba con los cinco roles y los tres alcances; un test de fuente comprueba que las acciones de catálogos, políticas, plantillas y parámetros refrescan `/portales/rrhh/catalogos` y no la raíz.
- **Cada PR:** worktree limpio fuera de OneDrive (`npm ci`), `npm run lint`, `npx vitest run` y `npm run build` después del último commit. Los 4 tests de `rrhh/edicion` que ya fallan en `main` no cuentan como regresión.

## 10. Entrega en cuatro PRs

| PR | Contenido | Riesgo |
|---|---|---|
| 1. Acceso y portada | `puedeVerAnalitica`, menú, página y portada por rol, Catálogos a `/catalogos` con sus revalidaciones | **Alto en producción**: cambia quién ve el módulo (quita a jefaturas y auditores) y mueve una pantalla |
| 2. Filas por persona | `detalle.ts` y su test, lecturas ampliadas del servidor, tests de alcance | Medio: es donde se puede filtrar de más |
| 3. Listas en pantalla | Cifras clicables, panel de lista con buscador y enlaces, `recortarDetalle` | Medio |
| 4. Excel | `exceljs`, `libroDeAnalitica`, ruta de descarga, botón; se retira el CSV | Medio: dependencia nueva |

El PR 1 va primero porque corrige un acceso que hoy está abierto a las jefaturas.

## 11. Fuera de alcance

Editar o crear nada desde las listas, enviar el Excel por correo, programar exportaciones, gráficos dentro del Excel, exportar salarios o compensación, filtros por departamento en pantalla, y paginar el detalle de pantalla (solo se recorta).

## 12. Riesgos

- **Fuga por filas por persona:** pasar de cifras a nombres endurece el riesgo del cerrojo de alcance. Mitigación: las listas se construyen solo desde datos ya filtrados y hay tests con filas ajenas en cada lectura.
- **Datos clínicos por la puerta de atrás:** la lista de ausencias con tipo `incapacidad` es dato de salud. Mitigación: velado para equipo y sin diagnóstico ni médico en ningún caso.
- **Peso de la página:** miles de filas de ausencia en rangos largos. Mitigación: recorte a 1000 en pantalla; el Excel trae todo.
- **Tiempo de generación:** un libro grande tarda en el servidor. Con el tamaño actual (decenas de personas) es de milisegundos; si crece, se mide.
- **Dependencia con mantenimiento lento:** ver §8.
- **Mover Catálogos:** la raíz del portal deja de ser Catálogos. Riesgo de enlaces rotos o pantallas que no se refrescan tras editar; mitigación: la raíz solo la referencian el sidebar y el catálogo de portales (verificado) y ambas siguen válidas porque la raíz redirige, y un test de fuente fija las revalidaciones.
- **Quitar el acceso a las jefaturas:** quien ya usaba el tablero lo pierde; es lo pedido, pero conviene avisarlo.
- **Brecha previa de ámbito en RRHH:** sigue siendo latente (ACC y AISA con 0 personas); esta función no la empeora porque filtra por el conjunto de ids.

## 13. Preguntas abiertas

Ninguna bloquea. Quedaron resueltas: la jefatura no exporta ni ve el módulo, el tope de 1000 filas sirve y la hoja Plantilla trae a todas las personas activas. Una decisión de implementación para confirmar al revisar: el **auditor** (alcance `todos`, solo lectura) **no** ve el tablero, porque se pidió "solo admin y el rol de RRHH"; abrírselo sería cambiar una línea de `puedeVerAnalitica`.
