# Rediseño de la plataforma de RRHH — diseño

Fecha: 2026-12-14 · Estado: **pendiente de aprobación**

## Por qué

Las funciones de RRHH hacen lo que deben, pero la plataforma se siente antigua y complicada. Lo que el
usuario nombró: no se sabe cómo empieza cada flujo, varios módulos se llaman casi igual y la vista del
colaborador y la de administración están mezcladas.

Lo que confirmó la lectura del código (`lib/rrhh/menu.ts`):

- El rol admin ve **20 entradas en 9 secciones**; el colaborador, 13.
- Nombres que se confunden: «Vacaciones» (bandeja de RRHH) y «Vacaciones y Permisos» (lo propio);
  «Trámites» (los atiende RRHH) y «Mis trámites» (los pide uno); «Desempeño», «Mis evaluaciones» y
  «Evaluaciones» (tres cosas distintas).
- Lo propio y lo administrativo viajan en la misma lista; una jefatura ve «Incapacidades» y «Mis
  incapacidades» juntas.
- Los flujos que RRHH inicia (alta, trámite, caso) y los que inicia el colaborador están dentro de
  pantallas distintas, sin un punto de partida visible.

Quién la usa: **sobre todo colaboradores y jefaturas**. RRHH es **una sola persona**; el trabajo de RRHH
llega a través de las jefaturas y tiene que terminar en RRHH.

## Metas

1. Que cualquier persona sepa por dónde empezar lo que quiere hacer (pedir, aprobar, dar de alta).
2. Que cada palabra signifique una sola cosa en toda la plataforma.
3. Separar con claridad lo propio (**Mi espacio**) de lo administrativo (**Administrar RRHH**).
4. Que el colaborador y la jefatura vean en qué etapa va cada solicitud y a quién le toca.
5. Un menú corto que no obligue a ver 20 entradas a la vez.
6. Entregar en piezas que se prueban, se fusionan y se revierten solas.

## No metas

- No cambia ninguna regla de negocio, permiso, alcance ni cálculo (saldos, vencimientos, firmas,
  incapacidades, evaluaciones). Es presentación, nombres, rutas de navegación y orden de flujos.
- No se construye un portal paralelo.
- No se rediseña la identidad visual: ya está fijada (paleta MPL, tokens `brand`/`accent`/`ink`).
- Sin filtros ni asignaciones por responsable dentro de RRHH: hay una sola persona.

## Anti-metas (sería un fracaso aunque «funcione»)

- Que el menú nuevo siga teniendo dos entradas con el mismo nombre.
- Que una persona sin rol de RRHH vea, aunque sea un enlace, algo de Administrar.
- Que un cambio de nombre rompa un enlace guardado o un correo ya enviado (las URLs actuales siguen vivas).

## Restricciones

- Next.js 16, Tailwind 3.4, componentes y tokens existentes; vitest con pruebas estructurales que leen
  fuentes (sensibles a CRLF en Windows).
- El menú se decide por **alcance y rol**, y esa decisión (`menuDeAlcance`, `alcanceVe`) también protege
  rutas: lo que se oculte del menú no debe poder abrirse escribiendo la URL.
- Móvil: ya existe barra inferior (`barra-inferior.tsx`); debe seguir funcionando.
- Las URLs existentes no cambian de significado. Solo se agregan rutas nuevas donde hace falta.

## Enfoques considerados

1. **Todo de golpe.** Un solo cambio con menú, rutas y pantallas. Consistente, pero enorme, difícil de
   probar y de revertir con el portal en uso. Descartado.
2. **Primero el armazón, luego pantalla por pantalla.** *(Elegido por el usuario.)* El menú nuevo va
   primero; después cada flujo se rediseña y se entrega por separado. Cada entrega se prueba y se
   revierte sola. Costo: por un tiempo conviven pantallas nuevas y viejas.
3. **Portal nuevo en paralelo.** No toca lo actual, pero duplica el trabajo y deja de corregirse lo
   que se arregle mientras tanto en el portal vivo. Descartado.

## Decisiones tomadas con el usuario

### Navegación
- **Dos espacios** con un interruptor arriba del menú: **Mi espacio** (igual para todos) y
  **Administrar RRHH** (solo con rol). El interruptor «Administrar» no existe para quien no tiene rol.
- El menú es un **acordeón**: al abrir una sección se cierran las demás; la sección de la página actual
  se abre sola; un botón ‹ contrae todo el menú a iconos.
- Celular: barra inferior con 4 accesos y el resto bajo «Más» (ya existe, se adapta).

### Mi espacio (5 secciones)
| Sección | Contiene (nombre nuevo) | Ruta actual |
|---|---|---|
| Inicio | Inicio | `/inicio` |
| Mis ausencias | Vacaciones y permisos · Incapacidades · Calendario del equipo | `/mis-vacaciones` · `/incapacidades` · `/vacaciones/calendario` |
| Mi expediente | Mis datos · Mis documentos y firmas · Mi desempeño · Mis evaluaciones | `/mi-expediente` · `/desempeno` · `/mis-evaluaciones` |
| La empresa | Directorio · Organigrama · Archivos y políticas | `/directorio` · `/organigrama` · `/archivos` |
| Ayuda | Mis trámites · Casos confidenciales | `/mis-tramites` · `/casos` |

Jefatura: se suma la sección **Mi equipo** (aprobaciones, quién está fuera, evaluaciones del equipo).

### Inicio del colaborador: «acciones primero»
Saludo, aviso de lo que le falta (firmas, evaluaciones), cuatro botones grandes (pedir vacaciones, pedir un
permiso, reportar incapacidad, pedir una constancia), sus días disponibles con fecha de vencimiento y sus
solicitudes con estado. Sin tarjetas por tema (repetirían el menú).

### Inicio de la jefatura
Igual, con una franja arriba **«Por resolver de tu equipo»**: solicitudes con botones Aprobar y Rechazar en la
misma fila, evaluaciones del equipo sin responder, y quién está fuera hoy y mañana. Si la persona no tiene
equipo, la franja no aparece.

### Administrar RRHH (8 secciones)
Por atender (Inicio) · Personas · Ausencias (Solicitudes, Incapacidades, Calendario, Saldos) · Ingresos y
salidas · Desempeño y clima · Documentos (archivos, firmas, plantillas) · Casos · Configuración y Analítica.

**Por atender** reúne en una bandeja lo que hoy está repartido en Vacaciones, Trámites, Incapacidades,
Firmas y Altas y bajas. Cada fila dice qué es, de quién y si va atrasada. Debajo: **➕ Nuevo colaborador**,
**➕ Nuevo trámite**, **➕ Abrir caso**.

### El recorrido de una solicitud (igual en todas)
**Enviada → Con tu jefe → Con RRHH → Lista.**
- El colaborador ve el paso actual, con quién está y desde cuándo.
- La jefatura tiene un botón **«Aprobar y pasar a RRHH»**; RRHH la recibe sola.
- RRHH ve tres grupos: **Para RRHH**, **Con jefatura**, **Listas**.
- Una solicitud con la jefatura **más de 3 días** se marca *Atrasada* y RRHH tiene un botón
  **«Recordarle a [jefe]»** (un correo). No sube sola a RRHH ni se resuelve sin la jefatura.

## Orden de entregas (cada una es un PR que se prueba y se fusiona sola)

0. **Armazón.** Menú de dos espacios con acordeón y nombres nuevos, interruptor, barra inferior adaptada.
   Cambia `lib/rrhh/menu.ts`, el sidebar y el layout. Las URLs no cambian; las páginas siguen igual.
1. **Mi espacio: Inicio** (acciones primero) y **Mis ausencias**: pedir vacaciones, permiso e
   incapacidad con el recorrido de 4 pasos visible.
2. **Jefatura: Mi equipo**, con aprobar y pasar a RRHH desde Inicio.
3. **Administrar: Por atender y Ausencias/Solicitudes**, con los tres grupos, atraso a 3 días y recordatorio.
4. **Personas y la ficha del colaborador**, y **Mi expediente** (ficha propia).
5. **Ingresos y salidas** (altas, bajas, firmas, plantillas), con los botones «Nuevo…».
6. **Desempeño y clima, Documentos, Casos.**
7. **Configuración y Analítica.**

Cada entrega se diseña con muestras antes de escribirse (una pantalla a la vez), como esta.

## Lo que queda al constructor

- Iconos, espaciados, textos de ayuda y estados vacíos dentro de la paleta existente.
- Cómo calcula «atrasada» (días corridos vs hábiles) y qué correo se manda: la propuesta es días
  corridos y la plantilla de avisos que ya existe; se confirma al llegar a la entrega 3.
- Si «Por atender» reutiliza la ruta `/pendientes` existente (probable) o crea una nueva.
- Pruebas: mantener las estructurales existentes y agregar las de menú nuevo (`menu.test.ts`).

## Riesgos

- **Convivencia nueva/vieja** durante varias entregas: se mitiga con que cada entrega deje coherente la
  sección que toca y con que el menú ya esté ordenado desde la entrega 0.
- **Resend sin dominio verificado** (`mplasesores.com`): el recordatorio por correo no saldrá hasta que se
  verifique. La entrega 3 debe funcionar sin correo (la marca de atraso y el botón existen igual).
- **Pruebas estructurales con CRLF**: ya hay fallas heredadas en `main`; no se arreglan aquí.

## Decisiones del constructor (entrega 0)

Surgieron de la revisión del diseño; son llamadas mías, no del usuario. Ninguna cambia permisos.

1. **Quién ve «Administrar RRHH».** Quien hoy tiene menú de gestión: alcance distinto de `propio`
   (jefatura, analista, auditor, admin). Es el mismo criterio de hoy, así que nadie gana ni pierde
   acceso. La jefatura ve en Administrar solo las entradas que ya veía.
2. **Dónde va cada entrada hoy.** Se reparten por `clave` con una tabla única (ver el plan). Pulse y
   Evaluaciones, en *Desempeño y clima*; Catálogos y Analítica, en *Configuración y analítica*;
   Firmas y Plantillas, en *Documentos*; la bandeja Trámites, en *Personas* como «Trámites
   recibidos». **«Mi equipo» no existe en la entrega 0** (llega con la 2). «Por atender» enlaza a
   `/pendientes`, que ya existe.
3. **Rutas que están en los dos espacios.** El espacio activo sale de la ruta si solo está en uno;
   si está en los dos, manda la última elección, guardada en una cookie (`mpl_rrhh_espacio`).
4. **Claves.** Se conservan todas las `clave` actuales; `menuDeAlcance` y `alcanceVe` no cambian. El
   menú nuevo es una capa que reagrupa y renombra lo que esas funciones ya deciden.
5. **Celular.** La barra inferior no cambia sus botones; el panel «Menú» suma el interruptor de
   espacio arriba y muestra las secciones del espacio activo.
6. **Casos.** La entrada sigue siendo igual para todos los roles (en *Ayuda* y en *Administrar*);
   no depende de nada.
7. **Calendario.** Se llama «Calendario» en los dos espacios (misma página, mismo nombre).
