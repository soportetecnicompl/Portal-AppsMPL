# Analítica de RRHH — listas por persona y exportación a Excel

Fecha: 2026-10-11 · Continúa [B1, el tablero de analítica](2026-10-10-analitica-rrhh-design.md) (ya en `main`).

## 1. Objetivo

Dos cosas que el tablero de B1 no hace y se pidieron al verlo:

1. **Poder llegar a la persona.** Hoy el tablero muestra cifras ("3 contratos vencen en 30 días") pero no dice **quiénes**. Cada cifra con personas detrás debe abrir su lista, con un enlace a la ficha del colaborador y un buscador para encontrarlo fácil.
2. **Exportar a Excel con una hoja por tema.** El CSV actual es un solo texto con cifras. Se necesita un libro de Excel con una pestaña de altas (con nombre e información), otra de bajas, otra de ausentismo, y así con el resto.

Éxito:

- Desde cualquiera de las cuatro pestañas se llega, con un clic, a la lista de personas de esa cifra y desde ahí a su ficha.
- El `.xlsx` abre en Excel con las hojas y columnas descritas en §6, con fechas reales y filtros.
- Nada de lo nuevo muestra más de lo que la persona ya puede ver (alcance, ámbito, compensación, datos clínicos).

## 2. Decisiones tomadas

| Tema | Decisión |
|---|---|
| Formato de exportación | **Un solo archivo `.xlsx`** con una hoja por tema (un CSV no puede tener pestañas) |
| Alcance de las listas | **Las cuatro pestañas**, con un mismo componente |
| Presentación | Al pulsar una cifra se despliega debajo la lista de esas personas, con buscador por nombre; cada nombre enlaza a `/portales/rrhh/colaboradores/{id}` |
| Dónde se genera el Excel | **En el servidor**, en una ruta propia, con la misma guarda y la misma consulta que la pantalla |
| Librería | `exceljs` (MIT, solo servidor) |
| Privacidad | Alcance de equipo: tipos de ausencia sensibles velados y sin hoja de incapacidades; nunca salario, diagnóstico ni texto libre |

## 3. Lo que ya existe y se reutiliza (verificado 2026-10-11)

- `getAnalitica` y `armarAnalitica` (`lib/rrhh/analitica/`): ya leen con alcance y ámbito y filtran por el conjunto de ids de `getColaboradores`; ese conjunto trae, por persona, `first_name`, `last_name`, `sede`, `dept`, `departamento_id`, `puesto_id`, `tipo_contrato`, `estado_laboral`, `start_date`, `end_date` y `empresa_id` (`lib/rrhh/types.ts`).
- `velarSegunAlcance` (`lib/rrhh/analitica/velo.ts`) para los tipos de ausencia sensibles; `filasDeCsv` (`csv.ts`) con las cifras de cada pestaña; `leerParametros`, `construirQuery` (`parametros.ts`).
- `getPuestos(ámbito, false)` (`lib/rrhh/catalogos.ts`): nombres de puesto **sin** la banda salarial (el `false` excluye la compensación).
- La ficha `/portales/rrhh/colaboradores/[id]` ya comprueba el alcance y da 404 si la persona no se alcanza.
- `Button`, `clasesBoton`, `EstadoVacio` y `usePestanas`.
- El `proxy` solo protege las rutas bajo `/portales`; las rutas bajo `/api` **no** pasan por él.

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

## 5. Pantalla

- Cada tarjeta o barra cuya cifra tiene personas detrás pasa a ser un **botón** (`aria-expanded`), con el mismo aspecto de hoy y una señal de que se puede abrir.
- Al pulsar, se despliega debajo del tablero el panel **Lista**: título ("Contratos que vencen en 30 días"), número de personas, buscador por nombre (filtra en el navegador), y una tabla con **Nombre** (enlace a la ficha) más las columnas propias de la lista. Un botón "Cerrar".
- Una sola lista abierta a la vez; cambiar de pestaña la cierra.
- Estado vacío con `EstadoVacio` ("Nadie en esta lista"); si la lista está recortada, el aviso de §4.
- Mapa cifra → lista: plantilla (Plantilla al cierre → `plantilla`; Altas → `altas`; Bajas → `bajas`; aviso de datos incompletos → `incompletos`), ausentismo (Días de ausencia, barra por tipo → `ausencias` filtradas; Fuera hoy → `fueraHoy`; Incapacidades registradas → `incapacidades`), vacaciones (Con más de 30 días y Por vencer → `saldos` filtrados), contratos y desempeño (cada cubeta → `contratos` filtrado; evaluaciones por estado y sin firmar → `evaluaciones` filtradas; altas y bajas en curso → `procesos` filtrados).

## 6. Excel

Una ruta `GET /portales/rrhh/analitica/exportar?desde=&hasta=&comparar=` (bajo `/portales`, para que el `proxy` redirija a quien no tiene sesión) que:

1. Llama a `requireRrhhPerms()` y a `alcanceVe(alcance.tipo, 'analitica')`; si falla responde **401** (no autenticado) o **403** (sin acceso), nunca una redirección.
2. Lee los parámetros con `leerParametros` (un rango inválido vuelve al mes en curso, igual que la pantalla) y llama a `getAnalitica` con el mismo contexto: el archivo no puede mostrar más de lo que la pantalla permite.
3. Arma el libro con una función pura `libroDeAnalitica(datos)` y responde con `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `Content-Disposition: attachment; filename="analitica-rrhh-{desde}-a-{hasta}.xlsx"` y `Cache-Control: no-store`.

La vista reemplaza el botón "Exportar CSV" por **Exportar a Excel**, un enlace `<a href download>` (no una navegación del cliente) con el rango y `comparar` actuales.

**Hojas** (nombres de menos de 31 caracteres, sin caracteres especiales): `Resumen`, `Plantilla`, `Altas`, `Bajas`, `Datos incompletos`, `Ausentismo`, `Incapacidades`, `Fuera hoy`, `Vacaciones`, `Contratos`, `Evaluaciones`, `Procesos`. `Resumen` reutiliza las cifras que hoy salen en el CSV (`filasDeCsv`, renombrada `filasDeResumen`) con las razones como porcentaje. Cada hoja: encabezado en negrita, primera fila fija, filtro automático, anchos de columna razonables, **fechas como fechas reales** de Excel (no texto) y números como números.

El botón y la ruta del CSV se retiran: `csvDeAnalitica` y su test dejan de usarse y se borran; `filasDeCsv` pasa a ser `filasDeResumen`.

## 7. Privacidad y alcance

- Todo sale de `getAnalitica`, así que hereda los dos cerrojos (alcance en cada consulta y filtro por el conjunto de ids). Las listas nuevas se construyen **solo** con filas ya filtradas.
- **Alcance de equipo (jefatura):** el tipo de ausencia `incapacidad` y `falta_injustificada` de otras personas sale velado (`velarSegunAlcance`) en la lista de ausencias, en `Fuera hoy` y en el Excel, y **no** se incluye la hoja `Incapacidades` ni la lista `incapacidades`. Con alcance `todos` salen con el tipo real, sin diagnóstico.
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
- **Ruta:** responde 401/403 sin permiso y el tipo de contenido y el nombre de archivo correctos; la guarda usa `alcanceVe`.
- **Cada PR:** worktree limpio fuera de OneDrive (`npm ci`), `npm run lint`, `npx vitest run` y `npm run build` después del último commit. Los 4 tests de `rrhh/edicion` que ya fallan en `main` no cuentan como regresión.

## 10. Entrega en tres PRs

| PR | Contenido | Riesgo |
|---|---|---|
| 1. Filas por persona | `detalle.ts` y su test, lecturas ampliadas del servidor, tests de alcance | Medio: es donde se puede filtrar de más |
| 2. Listas en pantalla | Cifras clicables, panel de lista con buscador y enlaces, `recortarDetalle` | Medio |
| 3. Excel | `exceljs`, `libroDeAnalitica`, ruta de descarga, botón; se retira el CSV | Medio: dependencia nueva |

## 11. Fuera de alcance

Editar o crear nada desde las listas, enviar el Excel por correo, programar exportaciones, gráficos dentro del Excel, exportar salarios o compensación, filtros por departamento en pantalla, y paginar el detalle de pantalla (solo se recorta).

## 12. Riesgos

- **Fuga por filas por persona:** pasar de cifras a nombres endurece el riesgo del cerrojo de alcance. Mitigación: las listas se construyen solo desde datos ya filtrados y hay tests con filas ajenas en cada lectura.
- **Datos clínicos por la puerta de atrás:** la lista de ausencias con tipo `incapacidad` es dato de salud. Mitigación: velado para equipo y sin diagnóstico ni médico en ningún caso.
- **Peso de la página:** miles de filas de ausencia en rangos largos. Mitigación: recorte a 1000 en pantalla; el Excel trae todo.
- **Tiempo de generación:** un libro grande tarda en el servidor. Con el tamaño actual (decenas de personas) es de milisegundos; si crece, se mide.
- **Dependencia con mantenimiento lento:** ver §8.
- **Brecha previa de ámbito en RRHH:** sigue siendo latente (ACC y AISA con 0 personas); esta función no la empeora porque filtra por el conjunto de ids.

## 13. Preguntas abiertas

1. ¿Una jefatura debe poder exportar? Este spec dice que sí, con ausencias veladas y sin hoja de incapacidades.
2. ¿El tope de 1000 filas en pantalla es razonable? Con la plantilla actual (15 personas) no se nota.
3. ¿La hoja `Plantilla` debe traer la lista completa de personas activas? Este spec dice que sí, porque es la que más se usa para cruzar datos en Excel.
