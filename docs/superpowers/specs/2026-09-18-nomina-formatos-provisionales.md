# Nómina — formatos provisionales de los archivos de salida

> ## ⚠️ TODOS LOS FORMATOS DE ESTE DOCUMENTO SON INVENTADOS
>
> Ninguno fue confirmado con Davivienda, el IHSS, el RAP, el INFOP, el SAR ni con el QuickBooks de
> MPL. Están acá para **desbloquear la construcción**, no para presentarlos a nadie.
>
> **Un archivo generado con estos formatos no se le manda al banco ni a una institución.** Antes de
> la primera entrega real hay que conseguir cada formato oficial y reemplazar el módulo que lo
> produce. El §13 del [diseño](2026-09-18-nomina-design.md) lista cuáles hacen falta.

**Fecha:** 2026-09-18
**Sirve a:** el Plan 3 de Nómina, que sin esto no se puede ni empezar.

---

## 1. Por qué existe este documento

El Plan 3 —comprobante, archivo bancario, archivos de gobierno, asiento contable e importación del
reloj— depende de formatos que define un tercero y que todavía no tenemos. Esperarlos con los brazos
cruzados cuesta semanas; inventarlos y escribirlos como si fueran ciertos cuesta un archivo rechazado
por el banco el día del pago.

La salida es una tercera: **inventar formatos explícitamente provisionales, y construir de modo que
reemplazarlos sea barato.** Todo lo difícil del Plan 3 —qué datos van, de dónde salen, cómo se
validan, qué pasa si falta una cuenta bancaria— es independiente del formato exacto. Lo que cambia
cuando llegue el formato real es una función y su test.

## 2. La regla de diseño que hace barato el reemplazo

Cada archivo se produce con **una función pura por formato**, en su propio módulo:

```
lib/rrhh/planilla/archivos/
  davivienda.ts      generarDavivienda(datos): string
  ihss.ts            generarIHSS(datos): string
  rap.ts             generarRAP(datos): string
  isr.ts             generarISR(datos): string
  infop.ts           generarINFOP(datos): string
  quickbooks.ts      generarAsientoQuickBooks(datos): string
  marcajes.ts        interpretarMarcajes(texto): Marcaje[]
```

Tres condiciones que hacen que el cambio de formato no arrastre nada más:

1. **La función recibe datos ya calculados y devuelve texto.** No lee la base, no consulta la
   planilla, no decide montos. Lo que entra es el resultado del motor; lo que sale es una cadena.
2. **Cada módulo exporta su `VERSION_FORMATO`**, y la planilla guarda con cuál se generó cada
   archivo. El día que cambie el formato real, los archivos viejos siguen explicándose.
3. **Los tests son de FORMA, no de valores de ley**: que el ancho de cada campo sea el declarado, que
   los totales del encabezado cuadren con el detalle, que un monto negativo o una cuenta faltante
   hagan fallar. Esos tests sobreviven al cambio de formato con retoques mínimos.

Y una regla de operación: **el generador valida antes de escribir.** Si a alguien le falta la cuenta
bancaria, el archivo no se emite a medias — se emite un error que **nombra a quién le falta**.

## 3. Convenciones comunes a todos

| Aspecto | Valor provisional |
|---|---|
| Codificación | UTF-8 sin BOM |
| Fin de línea | `\r\n` (CRLF), que es lo que esperan la mayoría de los bancos |
| Fecha | `AAAAMMDD` |
| Montos | Enteros en **centavos**, sin punto ni coma. L 1,234.56 → `123456` |
| Identidad | 13 dígitos, sin guiones |
| Relleno | Texto a la izquierda con espacios a la derecha; números con ceros a la izquierda |
| Nombre de archivo | `<clave>_<empresa>_<AAAAMMDD>_<n>.txt`, con `n` = correlativo del día |

---

## 4. Davivienda — dispersión de pagos (ancho fijo)

**Archivo:** `DISP_<empresa>_<AAAAMMDD>_<n>.txt`

Registro de encabezado, uno:

| Pos | Largo | Campo | Ejemplo |
|---|---|---|---|
| 1 | 1 | Tipo de registro, siempre `1` | `1` |
| 2 | 8 | Fecha de proceso | `20260930` |
| 10 | 20 | Cuenta de origen | `00120034567890123456` |
| 30 | 15 | Monto total, centavos | `000000063452100` |
| 45 | 5 | Cantidad de registros de detalle | `00045` |
| 50 | 30 | Nombre de la empresa | `MPL ASESORES` + espacios |

Registro de detalle, uno por colaborador:

| Pos | Largo | Campo | Ejemplo |
|---|---|---|---|
| 1 | 1 | Tipo de registro, siempre `2` | `2` |
| 2 | 20 | Cuenta destino | `00120099887766554433` |
| 22 | 13 | Identidad | `0801199012345` |
| 35 | 40 | Nombre del colaborador | `JUAN PEREZ` + espacios |
| 75 | 15 | Monto a acreditar, centavos | `000000001402500` |
| 90 | 3 | Moneda, `HNL` | `HNL` |
| 93 | 20 | Referencia (nº de planilla) | `PL-2026-09-Q2` |

**Validaciones antes de emitir:** ninguna cuenta vacía; ningún monto menor o igual a cero; el total
del encabezado igual a la suma del detalle; la cantidad de registros igual a las líneas reales.

---

## 5. IHSS — planilla de cotizaciones (CSV)

**Archivo:** `IHSS_<empresa>_<AAAAMM>.csv` · separador `;` · con fila de encabezado

```
identidad;nombre;salario_ordinario;base_cotizable;cuota_trabajador_em;cuota_trabajador_ivm;cuota_patronal_em;cuota_patronal_ivm;dias_trabajados
0801199012345;JUAN PEREZ;3000000;1100000;27500;27500;55000;55000;30
```

`base_cotizable` es el salario topado al techo vigente. Los dos regímenes van separados —
enfermedad-maternidad e invalidez-vejez-muerte— porque tienen techos distintos.

---

## 6. RAP — aportaciones (CSV)

**Archivo:** `RAP_<empresa>_<AAAAMM>.csv` · separador `;` · con encabezado

```
identidad;nombre;salario_ordinario;base_excedente;aporte_trabajador;aporte_patronal
0801199012345;JUAN PEREZ;3000000;1900000;28500;28500
```

`base_excedente` es lo que pasa del techo del IHSS. Quien no llega al techo va con `0` en las tres
últimas columnas, pero **va igual**: la ausencia de una persona en el archivo no es lo mismo que un
cero.

---

## 7. ISR — retenciones (CSV)

**Archivo:** `ISR_<empresa>_<AAAAMM>.csv` · separador `;` · con encabezado

```
identidad;nombre;ingreso_bruto;deducciones_ley;base_gravable;retencion_periodo;retencion_acumulada
0801199012345;JUAN PEREZ;3000000;115000;2885000;42375;381375
```

`retencion_acumulada` es del año fiscal en curso, y sale de las planillas cerradas: es el número que
permite el ajuste anual.

---

## 8. INFOP — aporte patronal (CSV)

**Archivo:** `INFOP_<empresa>_<AAAAMM>.csv` · separador `;` · con encabezado

Una sola fila: es un aporte de la empresa, no una retención por persona.

```
rtn_empresa;periodo;total_planilla_ordinaria;tasa;aporte
08019999123456;202609;12500000;0.010000;125000
```

---

## 9. QuickBooks — asiento contable (CSV)

**Archivo:** `ASIENTO_<empresa>_<AAAAMMDD>.csv` · separador `,` · con encabezado

Una línea por combinación de cuenta y centro de costo. **Los números de cuenta son inventados** y hay
que reemplazarlos por el catálogo contable real de MPL.

```
fecha,cuenta,descripcion,centro_costo,debito,credito,memo
20260930,6100,Sueldos y salarios,COMERCIAL,4500000,0,Planilla 2026-09 Q2
20260930,6100,Sueldos y salarios,ADMINISTRATIVO,8000000,0,Planilla 2026-09 Q2
20260930,2110,IHSS por pagar,,0,220000,Planilla 2026-09 Q2
20260930,2120,RAP por pagar,,0,57000,Planilla 2026-09 Q2
20260930,2130,ISR retenido por pagar,,0,423750,Planilla 2026-09 Q2
20260930,2100,Sueldos por pagar,,0,11799250,Planilla 2026-09 Q2
```

**Validación antes de emitir:** la suma de débitos igual a la de créditos. Un asiento descuadrado no
se escribe.

---

## 10. Reloj biométrico — importación de marcas (CSV)

Es el único que se **lee**, no se escribe. **Archivo:** lo que exporte el reloj · separador `,` ·
con encabezado

```
id_dispositivo,codigo_empleado,fecha,hora,tipo
RELOJ-01,0042,20260916,07:58:12,entrada
RELOJ-01,0042,20260916,17:31:40,salida
```

`codigo_empleado` es el número con el que el colaborador está dado de alta **en el reloj**, que no
tiene por qué ser su identidad ni su id en el portal: hace falta una tabla de equivalencia, o una
columna nueva en `employees`. Es la decisión que hay que tomar antes de escribir el importador.

La importación es **idempotente** por `(codigo_empleado, fecha, hora)`: subir dos veces el mismo
archivo no duplica marcas. Y recordar el principio del módulo: **las marcas proponen, la persona
dispone** — de acá salen horas extra y llegadas tarde *sugeridas*, que alguien confirma antes de que
se conviertan en novedades.

---

## 11. Qué hacer cuando llegue un formato real

1. Reemplazar la función del módulo correspondiente y sus tests de forma.
2. Subir su `VERSION_FORMATO`.
3. Borrar la sección de este documento y anotar en el §13 del diseño que esa dependencia se cerró.
4. **Antes de la primera entrega real**, emitir un archivo de prueba y que la institución o el banco
   lo acepten. Un formato "confirmado por documentación" no es un formato confirmado.
