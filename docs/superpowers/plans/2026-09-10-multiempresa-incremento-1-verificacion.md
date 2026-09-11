# Incremento 1 — verificación de aislamiento

Fecha:
Quien probó:
Commit:

## ⚠️ Antes de empezar: lo que TODAVÍA se ve del grupo entero

**Leé esto primero.** El §9.3 del diseño manda recorrer "las nueve pantallas de RRHH y las once de
IT Manager" esperando "ni una fila de MPL Asesores". En este incremento eso **no se cumple en
ocho de ellas**, y es el plan, no un fallo. Si no lo tenés a mano mientras probás, vas a reportar
como bug algo que el Incremento 1 nunca prometió arreglar.

**Todo lo que sigue es resultado ESPERADO. No lo anotes como falla.**

### RRHH — cinco pantallas muestran personas de todo el grupo, con nombre y apellido

| Pantalla | Qué se ve de MPL Asesores | Consulta |
| --- | --- | --- |
| `/portales/rrhh/incapacidades` (y el bloque de la ficha) | las incapacidades, con el nombre | `lib/rrhh/incapacidades-server.ts` |
| `/portales/rrhh/vacaciones` — bandeja y calendario | las solicitudes y las ausencias, con el nombre | `lib/rrhh/solicitudes.ts` (`getSolicitudes`, `getAusenciasDelRango`) |
| `/portales/rrhh/desempeno` | evaluaciones y amonestaciones, con el nombre | `lib/rrhh/desempeno-server.ts` |
| `/portales/rrhh/procesos` | altas y bajas en curso, con el nombre | `lib/rrhh/procesos-server.ts` |
| documentos del expediente | los documentos, con el nombre | `lib/rrhh/documentos-server.ts` |

Las cinco filtran **solo por Alcance** (de qué personas) y **nunca por Ámbito** (de qué empresas).
Un `admin_rrhh` de AISA tiene alcance `todos`, así que ve las cinco cosas de MPL. **Por qué es lo
esperado:** esas cinco tablas son del grupo 1 de RRHH (§4 del diseño) y todavía no tienen
`empresa_id` — se la agrega el **Incremento 3**, que es también donde se encadena Ámbito ∩ Alcance.
No se puede filtrar por una columna que no existe.

### IT Manager — tres tablas sin filtrar

`assets`, `licenses`, `tickets` y `activity_log` no tienen `empresa_id` todavía (Incremento 2): el
inventario, las licencias, la cola de tickets y la bitácora se ven de todo el grupo. También la
vista `license_assignment_counts`, que agrega sobre todas las empresas.

### Lo que SÍ tiene que estar aislado en este incremento

El padrón (`employees`) y los tres catálogos organizacionales (`rrhh_departamentos`,
`rrhh_puestos`, `rrhh_centros_costo`). Es lo que recorre el resto de este documento, y **ahí sí,
una sola fila de MPL Asesores es un fallo.**

## Preparación
- [ ] Crear "AISA Asistencias" (código AISA) en /portales/admin/empresas
- [ ] Crear un colaborador de prueba en AISA
- [ ] Crear un usuario de portal de prueba, con acceso SOLO a AISA y a los dos módulos

## Un usuario solo de AISA
- [ ] RRHH → Colaboradores: ve solo al de AISA, ninguno de MPL Asesores
- [ ] RRHH → Organigrama: no aparece nadie de MPL
- [ ] RRHH → Catálogos: los departamentos y puestos son solo de AISA
- [ ] IT Manager → Empleados: solo el de AISA
- [ ] La franja dice "AISA Asistencias" y NO hay desplegable (tiene una sola empresa)

## Catálogos: alcance y alta
- [ ] RRHH → Catálogos → Departamentos: la lista muestra solo los de AISA (ninguno de MPL
      Asesores ni de otra empresa)
- [ ] RRHH → Catálogos → Puestos: idem, solo los de AISA
- [ ] RRHH → Catálogos → Centros de costo: idem, solo los de AISA
- [ ] Crear un departamento nuevo (o puesto, o centro de costo) con el usuario de AISA
- [ ] Ese registro nuevo queda con `empresa_id` de AISA, NO de la empresa principal (MPL
      Asesores) — confirmarlo entrando con un usuario de MPL y comprobando que NO lo ve

## Escrituras cruzadas: asignar equipo o licencia a otra empresa
- [ ] Con un usuario que vea AISA (o con el super admin en modo consolidado si aplica), intentar
      asignar un equipo del inventario a la persona de prueba de AISA mientras el equipo o la
      persona destino pertenece a MPL Asesores (mezclar empresas a propósito en el intento)
- [ ] La asignación queda BLOQUEADA, con un mensaje que explica el motivo — no un error crudo ni
      un éxito silencioso
- [ ] Repetir el mismo intento con una licencia en vez de un equipo: también bloqueado
- [ ] Confirmar que la asignación NO quedó registrada en ninguna tabla (el intento bloqueado no
      dejó rastro a medias)

## Avisos de vencimiento (RRHH)
- [ ] Con el usuario admin de AISA, ir a RRHH y disparar el botón de avisos de vencimiento
      (vacaciones u otro aviso que liste personas)
- [ ] El resultado que vuelve a la pantalla (fallidos, omitidos, contadores) menciona SOLO
      nombres de gente de AISA — ningún nombre de un empleado de MPL Asesores aparece en la
      respuesta

## Selector con una sola empresa
- [ ] Con el usuario de prueba (acceso solo a AISA), la franja de contexto muestra el nombre de
      la empresa como texto fijo
- [ ] NO aparece ningún desplegable ni control para cambiar de empresa — ni en RRHH ni en IT
      Manager

## Un usuario solo de MPL Asesores
- [ ] No ve al colaborador de AISA en ninguna de las pantallas de arriba

## Consolidado (super admin)
- [ ] El desplegable ofrece "Todas las empresas (2)"
- [ ] En consolidado se ven las dos, y la franja cambia de color
- [ ] Cambiar de empresa recarga y los datos cambian

## Cookie manipulada
- [ ] Con el usuario de AISA, cambiar a mano la cookie `mpl_empresa` al id de MPL Asesores
- [ ] Recargar: sigue viendo AISA, NO MPL. (Es el test de que el guard no le cree a la cookie.)

## Un usuario sin empresas
- [ ] Quitarle todas las empresas al usuario de prueba
- [ ] Entrar a RRHH: sale la pantalla de configuración incompleta con su correo, no un error crudo
- [ ] Entrar a IT Manager: idem
