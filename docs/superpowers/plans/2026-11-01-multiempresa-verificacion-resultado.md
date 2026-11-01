# Multiempresa — resultado de la prueba de aislamiento

**Fecha:** 2026-11-01
**Quién probó:** Claude (sesión de soportetecnico@mpl.hn)
**Commit:** `06b4faa` (main, con los Incrementos 1 y 2 completos)
**Dónde:** entorno local de pruebas (`npm run pruebas:db` + `pruebas:dev`), base reconstruida desde
cero con las 60 migraciones del repo. **Nada se tocó en producción.**

Responde al checklist de `2026-09-10-multiempresa-incremento-1-verificacion.md`, actualizado:
ese documento se escribió cuando IT Manager todavía no tenía `empresa_id`, y el Incremento 2 ya
cerró esa parte. Lo que ahí figuraba como "fuga esperada de IT Manager" hoy **no se cumple**, y se
verificó que no se cumple.

## Montaje

| Qué | Cómo quedó |
| --- | --- |
| Empresas | MPL Asesores (principal), AISA Asistencias, ACC |
| Usuario de una sola empresa | `analista@prueba.local`, con acceso **solo a AISA** y a los dos módulos |
| Padrón | 6 personas en MPL, 1 en AISA, 1 en ACC |
| Inventario sembrado a propósito | 1 equipo y 1 licencia en MPL, 1 y 1 en AISA |

El equipo y la licencia de MPL se crearon para que la prueba tuviera filo: el seed viene con el
inventario vacío, y contra una tabla vacía un "no ves nada de la otra empresa" no prueba nada.

## Lo que tiene que estar aislado — TODO PASA

| Comprobación | Resultado |
| --- | --- |
| RRHH → Colaboradores | 1 persona, la de AISA. Ninguna de MPL ✅ |
| RRHH → Organigrama | solo la persona de AISA ✅ |
| RRHH → Catálogos: departamentos | solo "Asistencias (PRUEBA)"; no aparecen los dos de MPL ✅ |
| RRHH → Catálogos: puestos | solo el de AISA; no aparecen los cuatro de MPL ✅ |
| RRHH → Catálogos: centros de costo | vacío, como corresponde a AISA ✅ |
| Franja de empresa | dice "AISA Asistencias" y **no** hay desplegable ✅ |
| IT Manager → Equipos | solo la laptop de AISA. La de MPL no aparece ✅ |
| IT Manager → Licencias | solo la licencia de AISA ✅ |
| **Alta en el catálogo** | se creó un departamento con el usuario de AISA y quedó con `empresa_id` de **AISA**, no de la empresa principal ✅ |

El alta es la que más importaba: la Task 3 del Incremento 2 dejó un `DEFAULT` temporal apuntando a
la empresa principal, y el riesgo era que una fila nueva quedara atribuida a MPL en silencio. No
pasa.

## Consolidado (usuario con las tres empresas)

| Comprobación | Resultado |
| --- | --- |
| Lista de equipos | muestra los dos, con columna **EMPRESA** que dice de quién es cada uno ✅ |
| Barrera de escritura | banner "Consolidado del grupo: solo lectura. Elegí una empresa para crear o modificar" ✅ |
| Botón de alta | reemplazado por "Elegí una empresa para crear" ✅ |

Es el §7 del diseño funcionando: en consolidado se mira, no se escribe.

## Escrituras cruzadas entre empresas

**No se pueden provocar desde la interfaz**, y esa es la primera respuesta: con una empresa activa,
el portal nunca ofrece filas de otra; en consolidado, toda escritura está bloqueada de entrada.

El corte del servidor —la comparación `empresa de la licencia ≠ empresa de la persona`, que es el
único que vale cuando las dos filas SÍ están en el ámbito— está cubierto por 15 pruebas automáticas
en `lib/it-manager/actions-consolidado.test.ts`, todas en verde, incluidos exactamente los casos
que pedía el checklist: equipo de B para persona de A, licencia de B para persona de A, vincular
equipos de dos empresas, repartir un conjunto, y revocar cruzando.

## Lo que SIGUE sin aislar — esperado, es el Incremento 3

El usuario de AISA entra a **RRHH → Vacaciones** y ve **las tres solicitudes de gente de MPL**, con
nombre y apellido. Comprobado en vivo, no deducido.

Es lo que el plan dice: esas tablas todavía no tienen `empresa_id` y se filtran solo por Alcance.
Las otras cuatro pantallas del mismo grupo (incapacidades, desempeño, procesos, documentos) no se
pudieron ejercitar porque el seed no trae datos en esas tablas, pero comparten la causa.

**No se pudo concluir:** los avisos de vencimiento. El botón no devuelve resultado porque en el
seed no hay nadie cerca de un vencimiento, así que la casilla "los avisos mencionan solo nombres de
AISA" queda sin responder.

## HALLAZGO — la pantalla de Catálogos filtraba el registro de empresas del grupo (ARREGLADO acá)

**`app/portales/rrhh/catalogos/page.tsx:68` llama a `getEmpresas({ incluirInactivas: true })`, que
no lleva ámbito**: lee `rrhh_empresas` entera. El resultado viaja completo a `CatalogosView`, que
es un componente de cliente.

Verificado en el navegador del usuario que **solo** tiene AISA: el HTML de la página contiene la
razón social de **MPL Asesores** y de **ACC**, y el **RTN** de MPL.

En pantalla solo se ve el número ("Empresas 3", que ya de por sí le dice a una empresa cuántas otras
hay), pero los datos están en la página.

- **Gravedad:** baja-media. No son datos personales; es el registro mercantil de las otras empresas
  del grupo. Pero el diseño dice aislamiento duro entre empresas, y esto es justo lo que no debería
  cruzar.
- **Arreglado en esta misma rama.** La vista nunca necesitó más que el conteo, así que ahora
  recibe `cantidadEmpresas: number` en vez de `Empresa[]`: se cuentan las del ámbito, y un número
  no puede filtrar nada. Lo cierra `lib/empresas/getempresas-sin-ambito.test.ts`, que prohíbe esa
  lectura en cualquier página fuera de `/portales/admin` y exige un motivo escrito por exención.
  El conteo además pasa a decir la verdad: un usuario de AISA ve "Empresas 1", no 3.
- Los otros dos llamadores sin ámbito son legítimos: `/portales/admin/empresas` y
  `/portales/admin/usuarios` son de super admin, que administra todas. Y
  `lib/rrhh/casos/avisos-casos-server.ts:136` es la corrida diaria, que por definición recorre el
  grupo y avisa por empresa.

## Veredicto

El aislamiento que los Incrementos 1 y 2 prometieron **se cumple**: padrón, catálogos, equipos,
licencias, el alta en la empresa correcta y la barrera del consolidado. El único hallazgo propio de
esta prueba quedó arreglado acá mismo, con su guardián. Queda el hueco conocido de las cinco
pantallas de RRHH, que es el Incremento 3.

## Una pulga, anotada por honestidad

En una de las corridas de la suite completa falló
`lib/rrhh/embebidos.test.ts > ningún embebido usa un par de tablas con más de una llave foránea`.
Pasa sola y pasó en la corrida siguiente, así que es intermitente, no una rotura. No se
investigó más: queda dicho para que a quien le vuelva a salir no le parezca suyo.
