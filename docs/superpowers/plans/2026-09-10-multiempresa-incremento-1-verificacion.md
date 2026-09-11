# Incremento 1 — verificación de aislamiento

Fecha:
Quien probó:
Commit:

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
