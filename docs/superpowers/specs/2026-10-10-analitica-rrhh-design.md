# Paquete B1 — Tablero de analítica de RRHH

Fecha: 2026-10-10 · Origen: [brainstorm RRHH frente a PeopleForce](2026-10-10-rrhh-peopleforce-brainstorm.md), paquete B. B2 (encuestas Pulse) va en su propio spec.

## 1. Objetivo

Que RRHH, las jefaturas y la dirección vean en una sola pantalla cuántas personas hay, cuánta gente entra y sale, cuánto se ausenta, cuántos días de vacaciones se acumulan y qué contratos o evaluaciones requieren atención. Cada quien ve solo lo que su alcance y su ámbito ya le permiten ver en el resto del módulo.

Éxito:

- Un indicador por pestaña que se pueda leer sin explicación y comparar con el periodo anterior.
- Ninguna cifra revela más de lo que la persona ya puede ver (alcance, ámbito, compensación, diagnósticos).
- Cada indicador es una función pura con tests; el servidor solo consulta y arma los datos.
- Se puede exportar lo que se ve a CSV.

## 2. Decisiones tomadas

| Tema | Decisión |
|---|---|
| Quién lo usa | RRHH y auditoría (alcance `todos`), jefaturas (alcance `equipo`) y dirección con vista consolidada (`puede_ver_consolidado`) |
| Indicadores | Los cuatro grupos: plantilla y movimiento, ausentismo, vacaciones y saldos, contratos y desempeño |
| Periodo | Rango libre de fechas con botones rápidos de mes, trimestre y año; comparación contra el periodo anterior de igual duración; exportación a CSV |
| Enfoque | Agregar en el servidor, en TypeScript, con funciones puras; sin tablas ni migraciones nuevas |
| Compensación | Ningún indicador usa salarios |
| Incapacidades | Solo cantidades de casos y días; nunca diagnóstico, médico ni motivo |

## 3. Lo que ya existe y se reutiliza (verificado 2026-10-10)

- **Consultas con alcance y ámbito:** `getColaboradores(ambito, alcance)` (`lib/rrhh/queries.ts`), `getAusenciasDelRango(alcance, desde, hasta)` y `getFeriados()` (`lib/rrhh/solicitudes.ts`), `getSaldo(...)` (`lib/rrhh/saldo-server.ts`).
- **Cálculo puro:** `diasDelRango`, `construirMes`, `velarAjenas` (`lib/rrhh/calendario.ts`); `sumarDias`, `diferenciaEnDias`, `ausentesHoy` (`lib/rrhh/tablero.ts`); `antiguedad` (`lib/rrhh/organigrama.ts`); `calcularSaldo`, `proximoVencimiento` (`lib/rrhh/saldo.ts`).
- **Fechas:** `fechaEnHonduras()` en `lib/it-manager/fechas.ts`. Convención del repo: ISO `YYYY-MM-DD`, nunca la hora local del servidor (Vercel corre en UTC).
- **CSV:** `generarCsv` y `descargarCsv` en `lib/csv.ts`.
- **Pestañas y botones:** `usePestanas` en `components/it-manager/ui.tsx`; `Button`, `EstadoVacio`, `EsqueletoPagina` y `ErrorDeSeccion` del paquete A.
- **Tablas:** `employees` (con `estado_laboral`, `start_date`, `end_date`, `departamento_id`, `empresa_id`), `rrhh_departamentos` (con `empresa_id` y `sede`), `rrhh_ausencias` (una fila por día), `rrhh_incapacidades`, `rrhh_periodos_vacaciones`, `rrhh_contratos`, `rrhh_evaluaciones`, `rrhh_procesos`, `rrhh_feriados`.

## 4. Acceso y alcance

- Ruta `/portales/rrhh/analitica` y entrada "Analítica" en el menú de RRHH, visible solo para quien no tenga alcance `propio`. Un colaborador sin cargo no la ve ni entra por URL.
- Todo dato pasa por `requireRrhhPerms()` y por las consultas con `(ámbito, alcance)`. Los indicadores se calculan **solo** sobre lo que esas consultas devuelven, de modo que no hay camino para ver filas ajenas.
  - `todos`: administración, analista y auditoría.
  - `equipo`: jefaturas, su cadena de mando.
  - El consolidado entre empresas aparece solo con `puede_ver_consolidado` (o super admin) y suma un desglose por empresa. Sin esa marca, el ámbito es una sola empresa.
- **Compensación:** ningún indicador la usa, aunque la persona tenga `canSeeCompensation`. Los cálculos no leen `salario_base` ni columnas de compensación (la consulta de contratos pide solo `id`, `employee_id`, `fecha_fin`, `vigente`, `tipo`).
- **Incapacidades:** la analítica no lee `diagnostico`, `medico` ni `centro_medico`.
- **Un solo origen de días de ausencia:** `rrhh_ausencias` (una fila por día y tipo). `rrhh_incapacidades` aporta únicamente el conteo de casos por tipo.

## 5. Indicadores

Notación: `P` = el periodo elegido `[desde, hasta]`; `P-1` = el periodo anterior inmediato de igual duración en días.

### 5.1 Plantilla y movimiento

- **Plantilla a una fecha `f`:** colaboradores con `start_date ≤ f` y (`end_date` vacío o `end_date > f`).
- **Datos incompletos:** un colaborador con `estado_laboral = 'inactivo'` y sin `end_date` no se puede ubicar en el tiempo. Se excluye de la plantilla y se cuenta aparte en un aviso del tablero ("N personas inactivas sin fecha de baja"), para que RRHH lo corrija. No se inventa una fecha.
- **Desgloses:** por empresa (solo consolidado), departamento y sede.
- **Altas de P:** `start_date` dentro de P. **Bajas de P:** `end_date` dentro de P.
- **Rotación de P:** `bajas ÷ plantilla promedio`, con `plantilla promedio = (plantilla al desde + plantilla al hasta) ÷ 2`. Si el promedio es 0, la rotación es "—", no 0 ni infinito.
- **Antigüedad promedio** a la fecha `hasta`, reutilizando `antiguedad`.
- **Comparación:** altas, bajas, rotación y plantilla se muestran con su valor de `P-1` y la variación.

### 5.2 Ausentismo

- **Cuenta como ausencia:** los tipos `permiso_con_sueldo`, `permiso_sin_sueldo`, `incapacidad` y `falta_injustificada`. **No cuentan** `vacaciones` ni `home_office` (son planeadas o no son ausencia); sí se muestran en un desglose aparte para contexto.
- **Días hábiles:** se cuentan los días de `P` que no son sábado, domingo ni feriado (`rrhh_feriados`).
- **Tasa de ausentismo de P:** `días de ausencia ÷ (plantilla promedio × días hábiles de P)`. Si el denominador es 0, la tasa es "—".
- **Desgloses:** por mes dentro de P (serie), por departamento y por tipo de ausencia.
- **Fuera hoy:** quién está ausente hoy (`ausentesHoy`), con motivos sensibles velados (`velarAjenas`) para quien tenga alcance de equipo.
- **Incapacidades:** casos y días por tipo (`enfermedad`, `maternidad`, `riesgo_profesional`), sin ningún dato clínico.
- **Comparación:** la tasa se muestra con su valor de `P-1`.

### 5.3 Vacaciones y saldos

- **Saldo total y por departamento:** suma de `getSaldo` por colaborador del alcance, a la fecha `hasta` (acotada a hoy si `hasta` es futura).
- **Saldos por vencer:** reutiliza `proximoVencimiento`; se listan las personas con días que vencen en los próximos 90 días.
- **Umbral de acumulación:** personas con más de **30 días** de saldo (valor por defecto; constante en el código, fácil de cambiar).
- No usa `P-1`: el saldo es una foto, no un flujo.

### 5.4 Contratos y desempeño

- **Contratos por vencer:** `vigente = true` con `fecha_fin` entre hoy y hoy+30, +60 y +90 días, en tres cubetas.
- **Evaluaciones:** conteo por estado (`borrador`, `enviada`, `firmada`) del periodo `P`, y las que llevan más de 30 días sin firmar.
- **Procesos en curso:** onboarding y offboarding con estado `abierto` o `bloqueado`.
- Contratos y procesos son una foto de hoy; las evaluaciones respetan `P`.

## 6. Pantalla

- Barra superior: botones **Mes**, **Trimestre** y **Año** (`Button`: el activo en `primario`, los demás en `secundario`), dos fechas **Desde** y **Hasta**, el interruptor **Comparar con el periodo anterior** (activo por defecto) y **Exportar CSV**.
- Los botones rápidos fijan el rango al mes, trimestre o año calendario que contiene a **hoy**. Un rango libre los apaga.
- Cuatro pestañas, una por grupo de indicadores. El estado vive en la URL (`?desde=&hasta=&comparar=&pestana=`): se puede recargar, compartir y volver atrás.
- Tarjetas con la cifra grande y la variación frente a `P-1` (flecha y porcentaje, con texto, no solo color); series y desgloses con barras en CSS o SVG, sin librería de gráficos nueva; listas para "fuera hoy", "por vencer" y "sobre el umbral".
- Aviso visible de datos incompletos (5.1) cuando aplique.
- Estados: `loading.tsx` con esqueleto de tablero, `error.tsx` heredado del portal y `EstadoVacio` cuando el alcance no tiene datos en el periodo.
- Validación del rango en la URL: fechas inválidas, `desde > hasta` o más de 5 años se corrigen al valor por defecto (mes en curso) y se avisa, en lugar de fallar.

## 7. Estructura de código

| Pieza | Archivo | Responsabilidad |
|---|---|---|
| Periodos | `lib/rrhh/analitica/periodos.ts` | Validar el rango, presets de mes/trimestre/año, periodo anterior, días hábiles |
| Plantilla | `lib/rrhh/analitica/plantilla.ts` | Plantilla a una fecha, altas, bajas, rotación, antigüedad, datos incompletos |
| Ausentismo | `lib/rrhh/analitica/ausentismo.ts` | Tasa, series por mes, desgloses, incapacidades por tipo |
| Vacaciones | `lib/rrhh/analitica/vacaciones.ts` | Saldos por departamento, por vencer, umbral |
| Contratos y desempeño | `lib/rrhh/analitica/contratos.ts` | Cubetas de vencimiento, evaluaciones, procesos |
| CSV | `lib/rrhh/analitica/csv.ts` | Convertir cada pestaña a filas y columnas para `generarCsv` |
| Servidor | `lib/rrhh/analitica/analitica-server.ts` | Consultar con ámbito y alcance y armar los datos de la pantalla |
| Página | `app/portales/rrhh/analitica/page.tsx` + `loading.tsx` | Leer el rango de la URL, llamar al servidor, pintar la vista |
| Vista | `components/rrhh/analitica/analitica-view.tsx` | Barra, pestañas, tarjetas y gráficos (cliente solo para la interacción) |
| Menú | `lib/rrhh/menu.ts` (`menuDeAlcance`) y el mapa de iconos de `components/rrhh/sidebar.tsx` | Entrada "Analítica" para alcance distinto de `propio`; el test de `menu.test.ts` se amplía |

Las funciones puras reciben datos ya cargados y devuelven números; no importan Supabase ni `server-only`. `analitica-server.ts` es el único que toca la base y el único donde el alcance se aplica.

## 8. Pruebas

- **Puras (node):** para cada indicador, casos normales y de borde.
  - Periodos: rango invertido, de un día, de más de 5 años, febrero bisiesto, cambio de año, periodo anterior de un rango que cruza meses.
  - Plantilla: alta y baja el mismo día, `end_date` igual al `hasta`, sin `end_date`, inactivo sin `end_date` (aviso), plantilla promedio 0.
  - Ausentismo: denominador 0, rango sin días hábiles, feriado en fin de semana, vacaciones y `home_office` excluidas, una incapacidad que cruza el límite del periodo.
  - Vacaciones: saldo exacto en el umbral, vencimiento justo a 90 días, `hasta` en el futuro.
  - Contratos: `fecha_fin` hoy, a 30, 31, 60 y 90 días; contrato no vigente.
- **Alcance (el punto delicado):** una jefatura no ve nada fuera de su cadena de mando; sin `puede_ver_consolidado` el desglose por empresa no aparece ni se calcula; el CSV tiene exactamente las columnas esperadas y **ninguna** de compensación ni de diagnóstico (el test lista las columnas y compara).
- **CSV:** escape de comas y comillas, BOM para que Excel abra bien los acentos, rango y filtros en el nombre del archivo.
- **Componentes (jsdom):** los botones rápidos fijan el rango correcto, el rango libre apaga los botones, el interruptor "Comparar" oculta las variaciones, la URL conserva el estado.
- **Cada PR:** worktree limpio (`git worktree add --detach` fuera de OneDrive, `npm ci`), `npm run lint`, `npx vitest run` y `npm run build` **después del último commit**. Los 4 tests de `rrhh/edicion` que fallan en `main` no cuentan como regresión.

## 9. Entrega en cuatro PRs

| PR | Contenido | Riesgo |
|---|---|---|
| 1. Cálculo | Los seis módulos puros de `lib/rrhh/analitica/` con todos sus tests | Bajo: solo agrega |
| 2. Servidor | `analitica-server.ts` con ámbito y alcance, y los tests de alcance | Medio: es donde se puede filtrar de más |
| 3. Pantalla | Página, vista, pestañas, barra de periodo, entrada de menú, `loading.tsx` | Medio |
| 4. CSV y pulido | Exportación, aviso de datos incompletos, revisión de accesibilidad y recorrido visual | Bajo |

## 10. Fuera de alcance

Encuestas Pulse (B2), indicadores de compensación o costo, gráficos con librería, alertas o correos automáticos, snapshots históricos, predicciones, y analítica para el colaborador sin cargo.

## 11. Riesgos

- **Fuga entre equipos o empresas:** un cálculo hecho fuera de las consultas con alcance saltaría el control. Mitigación: las funciones puras solo reciben lo que `analitica-server.ts` ya filtró, y hay tests de alcance dedicados.
- **Datos sucios que falsean la plantilla:** inactivos sin `end_date`, altas con `start_date` futura. Mitigación: se excluyen y se muestran como aviso, no se corrigen en silencio.
- **Definiciones discutibles:** la rotación como `bajas ÷ plantilla promedio` y el ausentismo sin vacaciones ni `home_office` son decisiones de este spec; se documentan en la pantalla (texto de ayuda en cada tarjeta) para que nadie las lea distinto.
- **Rendimiento:** `getSaldo` por colaborador es una consulta por persona. Con cientos de colaboradores es aceptable; si pesa, se agrupa la consulta sin cambiar la pantalla.
- **`rrhh_ausencias` y días no hábiles:** se asume una fila por día de ausencia y que no se duplica con las incapacidades; el plan debe verificarlo con datos reales antes de fiarse de la tasa.

## 12. Preguntas abiertas

1. ¿Los permisos con sueldo deben contar como ausentismo? Este spec dice que sí (lo hace la mayoría de las definiciones de RRHH); se puede cambiar por una lista en el código.
2. ¿Qué rol o persona concreta hará de "dirección" con el consolidado? No hace falta crearlo: es la marca `puede_ver_consolidado` sobre un rol de RRHH, pero hay que decidir a quién se le da.
3. ¿El umbral de 30 días de saldo es el correcto para MPL, o la política interna dice otra cosa?
