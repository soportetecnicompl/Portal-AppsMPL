# Nómina — diseño

**Fecha:** 2026-09-18
**Estado:** diseño aprobado en conversación, pendiente de revisión escrita
**Antecedente:** [2026-08-21-rrhh-brainstorm.md](2026-08-21-rrhh-brainstorm.md) §7 a §9, donde esto
vive como "Incremento 5 — Planilla y liquidaciones"

---

## 1. Por qué ahora, y qué cambió desde el brainstorm

La nómina se dejó para el final a propósito: **todos sus insumos los produce lo anterior**. Hoy esos
insumos están construidos y en producción, y es lo que hace que el módulo se pueda encarar.

| La planilla necesita | Lo produce | Estado |
|---|---|---|
| Salario vigente e historial | `rrhh_contratos` | en producción |
| Días de ausencia y su tipo | `rrhh_ausencias` | en producción |
| Días de incapacidad y a cargo de quién | `rrhh_incapacidades` | en producción |
| Antigüedad exacta | `employees.start_date` + períodos | en producción |
| Departamento y centro de costo | `rrhh_departamentos` | en producción |
| Parámetros legales versionados | `rrhh_parametros_legales` | la tabla y su pantalla existen |
| Empresa por fila | multiempresa Incremento 1 | en producción |

Lo único que falta es el motor. Eso es este documento.

Dos cosas que el brainstorm daba por abiertas y acá quedan cerradas: el cálculo se construye **en el
portal** (no se compra ni se delega a un sistema externo), y el catálogo de conceptos es
**configurable por tipos de fórmula cerrados**, no por reglas en código.

---

## 2. Decisiones tomadas

| Decisión | Valor | Consecuencia |
|---|---|---|
| Construir o comprar | **Construir en el portal** | El motor, los archivos de gobierno y el comprobante son nuestros |
| Corte de la entrega | **El Incremento 5 entero** | Nada usable hasta el final. Recomendé cortarlo en tres; la decisión fue entregarlo completo y así está diseñado |
| Validación de los números | **El contador de MPL**, y todo editable desde la interfaz | Ningún parámetro legal vive en el código |
| Conceptos variables | Captura manual **+** préstamos con amortización **+** horas extra desde el reloj | El reloj entra por importación de archivo, no por integración en red |
| Ubicación | **Sección dentro de RRHH** | Reusa guard, roles, alcance por persona y ámbito por empresa |
| Forma del catálogo | **Tipos de fórmula cerrados y parametrizados** | Agregar un concepto es una fila; agregar un tipo de fórmula es código |
| Viáticos | **Solo el concepto de "no liquidado"** | El módulo de gastos es un proyecto aparte, con su propio spec |

---

## 3. Alcance

**Entra:** catálogo de conceptos, motor de cálculo, planilla quincenal con base de sueldo mensual,
décimo tercero, décimo cuarto, liquidaciones, comprobante de pago firmable, préstamos con
amortización, importación de marcas del reloj, archivo bancario de Davivienda, archivos de RAP, ISR,
IHSS e INFOP, asiento contable por centro de costo para QuickBooks, pasivo laboral por centro de
costo, y la pantalla de comparación contra el Excel para la corrida en paralelo.

**No entra:** el módulo de gastos y viáticos (proyecto aparte); la integración en red con el reloj
biométrico; el cálculo de turnos y tolerancias más allá de lo que haga falta para proponer horas
extra; cualquier cosa que hoy no esté en `rrhh_parametros_legales` y no se pueda parametrizar.

---

## 4. Arquitectura

Vive en `/portales/rrhh/planilla`, bajo `requireRrhhPerms()`. No es un portal nuevo: hereda alcance
por persona, ámbito por empresa y el permiso `canPayroll`, que **ya existe** en
`lib/rrhh/permissions.ts` y hoy solo tiene el rol admin. La tarjeta "Nómina" del catálogo de
`lib/portales.ts`, que hoy apunta a `#`, pasa a apuntar a esta sección.

```
lib/rrhh/planilla/
  motor/            PURO, sin IO. Los seis tipos de fórmula y la evaluación del catálogo.
  motor/*.test.ts   Los casos de la ley, calculados a mano.
  queries.ts        Lectura con ámbito.
  actions.ts        Las transiciones de estado.
  archivos/         Los generadores: banco, gobierno, contable.
```

El motor es puro por la misma razón que `lib/rrhh/alcance.ts` y `lib/empresas/ambito.ts` lo son: es
la parte que decide, tiene que poder probarse sin base, y acá además toca dinero.

**El cortafuegos de compensación se mantiene.** Las tablas nuevas son satélite, igual que
`rrhh_contratos`: IT Manager hace `select('*')` sobre `employees` y no debe poder llegar a un neto
por ninguna vía.

**Todas las tablas nuevas llevan `empresa_id` y entran en `TABLAS_CON_EMPRESA`.** El guardián de
aislamiento (`lib/empresas/tablas.test.ts`) va a exigir que se consulten con ámbito. Escribirlas con
el `clienteConAmbito` del Incremento 2 de multiempresa lo resuelve de entrada.

---

## 5. Modelo de datos

| Tabla | Qué guarda |
|---|---|
| `rrhh_conceptos` | Clave, nombre, naturaleza (`devengado` / `deduccion` / `aporte_patronal`), tipo de fórmula, sus parámetros, orden de evaluación, empresa y vigencia |
| `rrhh_concepto_bases` | Qué conceptos integran la base de cálculo de otro concepto |
| `rrhh_concepto_tramos` | Los tramos del ISR y de cualquier concepto progresivo, con vigencia propia |
| `rrhh_concepto_escalas` | Los escalones por antigüedad: vacaciones, preaviso, cesantía. Tabla propia y no reusando la de tramos, porque un escalón es `(años, valor)` y un tramo es `(desde, hasta, tasa, cuota fija)`: meterlos en la misma tabla obliga a leer un campo como si fuera otro |
| `rrhh_grupos_pago` | Frecuencia, base salarial y días hábiles. Distinto del contrato laboral |
| `rrhh_planillas` | Empresa, grupo de pago, tipo, período, estado, numeración propia por empresa |
| `rrhh_planilla_lineas` | Una por colaborador: devengado, deducido, neto, y el **snapshot** JSON |
| `rrhh_planilla_linea_conceptos` | El detalle concepto a concepto. Es lo que se imprime en el comprobante |
| `rrhh_novedades` | La captura manual del período: bonos, comisiones, horas extra aprobadas |
| `rrhh_prestamos` y `rrhh_prestamo_cuotas` | El plan de amortización y la cuota que vence en cada período |
| `rrhh_marcajes` | Las marcas importadas del reloj, con su interpretación humana encima |

La pantalla de parámetros legales que ya existe se amplía: hoy solo admite las unidades
`dias_calendario` y `dias_habiles`, y hay que habilitar `porcentaje` y `lempiras` —que la tabla ya
acepta— más la edición de tramos, que no es un escalar y por eso vive en su propia tabla.

---

## 6. El motor

```
entrada:  contrato vigente + novedades del período + cuotas de préstamo
          + ausencias e incapacidades + catálogo de conceptos vigentes
          + parámetros a la fecha del período
salida:   una línea por concepto, con su base y su monto, más los totales
```

### 6.1 Los seis tipos de fórmula

Cada uno es una función pura con sus tests. **Agregar un concepto es una fila en el catálogo;
agregar un tipo de fórmula es código.** Esa frontera es deliberada: un evaluador de expresiones
libres daría más flexibilidad, pero una fórmula mal escrita pagaría mal sin que nadie lo note, y
estos seis tipos cubren el marco hondureño completo.

| Tipo | Para qué | Parámetros |
|---|---|---|
| `monto_fijo` | Bonos, deducciones fijas | monto |
| `porcentaje_sobre_base` | IHSS, INFOP | tasa, techo, piso |
| `porcentaje_sobre_excedente` | RAP, sobre lo que pasa del techo del IHSS | tasa, umbral |
| `tramos_progresivos` | ISR | tabla de tramos con vigencia |
| `proporcional_por_dias` | Décimos, y quien entra o sale a mitad de período | base, días causados |
| `tabla_por_antiguedad` | Vacaciones, preaviso, cesantía | escala por años |

### 6.2 La base, que es lo que hace configurable al catálogo

Cada concepto declara **sobre qué se calcula**, y la base se arma sumando los conceptos marcados
como parte de ella en `rrhh_concepto_bases`. Si mañana las horas extra entran a la base del IHSS,
es un cambio de configuración y no de código.

El motor evalúa en el orden del catálogo y **detecta ciclos antes de calcular**: un concepto cuya
base se refiera, directa o indirectamente, a sí mismo rechaza la corrida en vez de colgarla.

### 6.3 Tres reglas que en dinero no son detalles

1. **El redondeo se aplica por concepto, no al final**, a dos decimales y con criterio explícito.
   Redondear solo el total hace que la suma de las líneas no cuadre con el neto, y es la clase de
   diferencia de un centavo que nadie puede explicar tres meses después.
2. **El motor es determinista.** No lee la fecha de hoy por dentro: la fecha del período entra como
   dato. La misma entrada da el mismo resultado hoy y dentro de dos años.
3. **Cada corrida guarda con qué versión del motor se calculó.** Sin eso, un recálculo que difiere
   del original no se puede explicar.

### 6.4 El snapshot

Al cerrar, cada línea congela un JSON con el salario, los conceptos aplicados, los parámetros
exactos y la versión del motor. **Recalcular nunca reescribe una planilla cerrada.** Un aumento
retroactivo se paga como ajuste en el período siguiente, con su propio concepto.

Sin esto, un cambio de salario con fecha pasada altera silenciosamente la historia contable y el
módulo deja de ser auditable, que es justo lo que se le pide a un sistema que toca dinero.

---

## 7. Los dos cierres

```
borrador ──> calculada ──> cerrada ──> contabilizada
    ^            │            │
    └─ recalcular┘        (inmutable)
                 │
              anulada
```

| Estado | Qué significa |
|---|---|
| `borrador` | Se capturan novedades, se importan marcas, se revisan préstamos |
| `calculada` | El motor corrió. Se puede recalcular las veces que haga falta |
| `cerrada` | Las líneas congelan su snapshot. Recién acá se emiten comprobantes y el archivo del banco |
| `contabilizada` | El asiento por centro de costo salió a QuickBooks |
| `anulada` | Solo desde `calculada`. Una cerrada no se anula: se ajusta |

**El cierre contable es independiente del cierre de nómina.** Son dos, no uno: contabilidad puede ir
atrasada sin trabar el pago de la quincena.

Cerrar exige `canPayroll` y pasa las validaciones que hoy se hacen a ojo sobre el Excel: nadie sin
contrato vigente, nadie con neto negativo, ningún préstamo descontado dos veces, y la suma de las
líneas cuadrando con los totales.

---

## 8. Las entradas

**Novedades del período.** Una grilla sobre la planilla en borrador, colaborador × concepto, con
pegado desde Excel para que no sea peor que lo que hacen hoy. Cada carga deja rastro completo —quién,
cuándo, y el motivo si es una corrección— siguiendo la regla que el módulo ya aplica en las
solicitudes: el rastro va entero o no va.

**Préstamos.** Se registran una vez —monto, número de cuotas, fecha de inicio— y el sistema genera el
plan. La planilla toma la cuota que vence en el período, y el colaborador ve su saldo en su
expediente sin llamar a RRHH.

Tres casos se modelan como **política configurable**, no cableados, y hay que definirlos con el
contador antes de la primera corrida: qué pasa cuando el neto no alcanza para la cuota (descontar
parcial, posponer o forzar), el pago anticipado y la refinanciación.

**Marcas del reloj.** Importación del archivo que exporta el reloj, **idempotente** por colaborador y
marca: el mismo patrón de deduplicación que ya usan los webhooks de reclamos, para que subir dos
veces el mismo archivo no duplique nada.

Y el principio que dejó el demo: **las marcas proponen, la persona dispone.** El reloj sugiere horas
extra o una llegada tarde, alguien lo confirma, y recién entonces se convierte en novedad. Un motor
que descontara solo sería un retroceso frente al Excel, donde hoy hacen interpretación humana de
cada marca.

---

## 9. Las salidas

| Salida | Cómo se resuelve |
|---|---|
| **Comprobante firmable** | El detalle concepto a concepto, visible en el expediente del colaborador. Se congela al firmarse, con el mismo molde que `rrhh_contratos_documento` |
| **TXT de Davivienda** | `rrhh_expediente` ya tiene `banco` y `cuenta_bancaria`, pero con default vacío: la generación valida primero y **nombra a quién le falta la cuenta** en vez de emitir un archivo incompleto |
| **RAP, ISR, IHSS, INFOP** | Un generador por archivo, con el formato como dato del módulo |
| **Asiento para QuickBooks** | Agrupado por centro de costo, que ya existe en `rrhh_departamentos` |
| **Pasivo laboral** | Reporte por centro de costo: la provisión acumulada de vacaciones, décimos y cesantía a una fecha. Se calcula, no se guarda |

El archivo bancario lo emite **RRHH y no el pagador**: el TXT lleva el monto por trabajador, así que
generarlo es una acción de nivel compensación.

---

## 10. Permisos

`canPayroll` ya existe y separa "corre planilla" de "ve sueldos" (`canSeeCompensation`). No hace
falta un rol nuevo:

| Quién | Ve la planilla | La corre | Ve su propio comprobante |
|---|---|---|---|
| Admin de RRHH | sí | sí | sí |
| Analista de RRHH | según `canSeeCompensation` | no | sí |
| Jefatura | no | no | sí |
| Colaborador | no | no | sí |

El colaborador llega a su comprobante por el autoservicio que ya existe, con alcance `propio`.

---

## 11. Cómo se prueba

1. **El motor puro**, contra casos de la ley calculados a mano: cada tipo de fórmula, cada concepto
   del marco hondureño, y los bordes —quien entra a mitad de quincena, quien tiene incapacidad
   parcial, quien llega al techo del IHSS, el neto que no alcanza para la cuota del préstamo.
2. **La corrida en paralelo contra el Excel**, dos períodos como mínimo antes de sustituir el proceso
   actual. La comparación línea por línea es **una pantalla del módulo**, no un script suelto: va a
   haber que repetirla cada vez que el contador toque un parámetro.
3. **Las migraciones**, con el procedimiento que ya usa el repo: fixture, tres corridas y camino de
   datos sucios.

---

## 12. Riesgos

| Riesgo | Mitigación |
|---|---|
| **Cálculo equivocado** — toca dinero real y sueldos de personas | Parámetros versionados y validados por el contador; corrida en paralelo de dos períodos antes de sustituir el Excel |
| **Historia contable alterada** por un recálculo retroactivo | Planilla cerrada inmutable con snapshot; los ajustes van en el período siguiente |
| **Fuga de salarios** por una consulta nueva | Tablas satélite que IT nunca consulta, más el guardián de aislamiento que ya corre en los tests |
| **Los formatos de gobierno no llegan a tiempo** | Ver §13: es la dependencia que más probablemente atrase la entrega |
| **La entrega completa se hace muy larga** | Asumido explícitamente al elegir entregar el Incremento 5 entero |
| **Un concepto real no entra en ningún tipo de fórmula** | Se agrega el tipo, con sus tests. Si pasa seguido, se reconsidera el evaluador de expresiones |

---

## 13. Dependencias externas

Son el único punto del diseño que no se puede cerrar desde el repositorio, porque los define un
tercero. Conviene conseguirlos antes de llegar a la parte de salidas:

1. **El formato del TXT de dispersión de Davivienda**, vigente.
2. **Los formatos de los archivos de RAP, ISR, IHSS e INFOP.**
3. **El formato de importación que acepta el QuickBooks de MPL** para el asiento.
4. **El formato del archivo que exporta el reloj biométrico.**
5. **Los parámetros legales vigentes**, confirmados por el contador: tasas y techos de IHSS por
   régimen, tasa y base del RAP, tasa del INFOP, y la tabla de tramos del ISR del año.

---

## 14. Preguntas abiertas

1. **Política de cuota impagable**: cuando el neto no alcanza para la cuota del préstamo, ¿se
   descuenta parcial, se pospone, o se fuerza? Define un parámetro, no código.
2. **Tratamiento del viático no liquidado**: ¿descuento al colaborador, ingreso gravable, o ambos
   según el caso? Hay que confirmarlo con el contador antes de modelar el concepto.
3. **Numeración de planillas por empresa**: ¿correlativo por empresa y por tipo, o uno solo por
   empresa? Afecta el diseño de la numeración, no el motor.
4. **Retención del ISR**: ¿mensual proyectada con ajuste anual, o retención directa por quincena?
   El brainstorm asumía proyectada; conviene confirmarlo.

---

## 15. Lo que este diseño NO resuelve

- **No reemplaza al contador.** El motor calcula con los parámetros que le carguen; si un parámetro
  está mal, paga mal. Por eso la corrida en paralelo no es opcional.
- **No integra el reloj en red.** Importa el archivo que el reloj exporta, y si mañana el reloj
  cambia de modelo cambia el importador.
- **No cubre viáticos ni gastos.** Solo el concepto de "viático no liquidado", que es el único punto
  donde un gasto toca la planilla. El módulo de gastos es un proyecto aparte.
