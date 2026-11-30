# Plan maestro — detalle de ejecución

> Este archivo es el acompañante de `2026-11-20-plan-maestro.md`. No se lee de corrido:
> se abre en la tarea que se va a empezar. Trae los pasos, las correcciones completas de
> los escépticos y el riesgo de cada tarea.


---

# Etapa 1 — Día 1: las preguntas salen y el pedido de SQL se arma


## Task Z3: La pregunta urgente: ¿se entregó mpl-reclamos-handoff a alguien de afuera?

`chico` · bloqueado por: decisión de MPL

**Pasos:**

- [ ] Preguntar a Marcelo: ¿se construyó?, ¿se entregó?, ¿a quién, cuándo y por qué vía?
- [ ] Si la respuesta es sí: parar el Frente A y replanificarlo entero antes de tocar nada.


## Task Z1: Las seis cartas a MPL, agrupadas por destinatario

`chico` · bloqueado por: nada

**Pasos:**

- [ ] Armar una carta por destinatario: Marcelo; Jeffrey; RRHH; el contador; dirección; el ejecutivo de Davivienda y las instituciones.
- [ ] Pegar la pregunta de cada frente ÍNTEGRA, sin resumir: una pregunta resumida se contesta mal.
- [ ] Anotar en PENDIENTES.md fecha, destinatario y qué tarea desbloquea cada respuesta.


## Task Z2: UN archivo .sql de solo lectura que responde cinco preguntas de una vez

`chico` · bloqueado por: nada

**Pasos:**

- [ ] (1) Qué migraciones posteriores al 2026-09-04 están aplicadas, por objeto testigo.
- [ ] (2) Si corrió 20260918 y existen las cuatro tablas del catálogo de nómina.
- [ ] (3) Si existe audit_log en la nube — la casilla de PENDIENTES.md:187, abierta desde julio.
- [ ] (4) Si empresa_id quedó NOT NULL en rrhh_departamentos, rrhh_puestos y rrhh_centros_costo.
- [ ] (5) Qué cuelga de polizas y ordenes-trabajo en user_portal_access y portal_roles.
- [ ] Cada conteo en SU PROPIA sentencia y con to_regclass para las tablas cuya existencia es la pregunta: un UNION ALL se aborta entero si falta una tabla y no devuelve nada, que es justo el caso que se investiga.


## Task Z4: Acordar la gramática del acta y el comando de estado ANTES de que nadie escriba un script

`chico` · bloqueado por: nada

**Pasos:**

- [ ] Fijar las dos líneas: **Hecho cuando:** <comando> → <salida esperada> para lo que comprueba una máquina; **Acta:** Fecha | Quién | Commit | Qué se observó, para lo manual.
- [ ] Declarar en la cabecera que A8 y E3 pasan a ser comprobaciones que invoca estado-plan.sh, no scripts paralelos.


---

# Etapa 2 — Que verde signifique verde


## Task D1: Arreglar el test intermitente de seguimiento por código, en el test y no en el componente

`chico` · bloqueado por: nada

**Pasos:**

- [x] Reproducir primero, para tener el antes: `cd /home/user/Portal-AppsMPL && n=0; for i in $(seq 8); do npx vitest run components/rrhh/casos/seguimiento-por-codigo.test.tsx >/dev/null 2>&1 || n=$((n+1)); done; echo "rojas: $n de 8"`. Acá dio 8 de 8.
- [x] DECISIÓN, ya tomada y defendida: el arreglo va en el TEST. El componente está bien: mover el foco al encabezado tabIndex={-1} cuando la vista cambia es lo correcto para un lector de pantalla, y calmar un test apagando una ayuda de accesibilidad sería cambiar el producto por la prueba. Lo que está mal es la premisa del test: `entrar()` da por terminada la apertura cuando aparece el texto, y la apertura no terminó hasta que el foco se asentó. Una persona real no teclea en el cuadro 0.
- [x] En el helper `entrar()` (líneas 44-48 del test), después de `await screen.findByText('Conflicto entre personas')`, agregar la espera a que el foco se asiente, con su comentario en español: `await waitFor(() => expect(screen.getByRole('heading', { name: 'Tu caso' })).toHaveFocus())`. `waitFor` ya está importado en la línea 3; no hace falta importar nada.
- [x] No tocar nada más del archivo: los tres que fallan usan todos `entrar()`, y los otros dos que escriben después de abrir ('con un código válido…' y 'tras responder…') tienen el mismo peligro aunque hoy no caigan.
- [x] No agregar waits a `salir()`: la prueba 'Salir vuelve al campo vacío' ya espera con `await waitFor(() => expect(campo()).toHaveFocus())`, que es justo el patrón correcto y sirve de ejemplo en el mismo archivo.
- [x] Comprobar que el patrón no está en otro lado antes de cerrar: `grep -rln requestAnimationFrame --include=*.ts --include=*.tsx components app lib` tiene que devolver solo `seguimiento-por-codigo.tsx` como componente de producción. **Corregido al ejecutar (2026-11-20):** la segunda mitad del paso, tal como estaba escrita —«el mismo grep sobre `*.test.tsx` tiene que devolver vacío»— da un falso positivo, porque el comentario que explica el arreglo nombra `requestAnimationFrame`. Es la misma trampa que ya mordió dos veces en este repositorio (`esquema.test.ts` y `embebidos.test.ts`) y la razón de la convención de quitar comentarios antes de buscar. La comprobación correcta es contar las apariciones **fuera de comentarios**, y tiene que dar 0: `python3 -c "import re,sys; s=open(sys.argv[1]).read(); print(re.sub(r'//[^\n]*|/\*.*?\*/','',s,flags=re.S).count('requestAnimationFrame'))" components/rrhh/casos/seguimiento-por-codigo.test.tsx`. Comprobado: ningún otro componente de producción usa `requestAnimationFrame`, así que esta carrera no existe en otra pantalla.
- [x] Anotar en el cuerpo de la PR las dos cuentas de abajo (20 de 20 y 10 de 10), no 'ya no falla'.

**Hecha el 2026-11-21** (`f43d666`, `ddd5544`, `717684d` y el commit de C-A3). Las casillas quedan marcadas con CUATRO desviaciones, escritas acá para que el plan no diga algo distinto de lo que se hizo:

1. **Cinco tablas, no seis.** `rrhh_historial_laboral` quedó fuera: es el empleo que la persona tuvo ANTES de entrar al grupo, como `rrhh_expediente`, `rrhh_dependientes` y `rrhh_educacion`, que tampoco son de empresa. Es la decisión D2 resuelta en el sentido que la propia casilla preveía, y C-A5 lo refleja.
2. **Los números de migración corrieron uno.** `20261121000000` ya estaba tomado por la correctiva de RLS del catálogo de nómina (G1), así que el PR 2A es `20261121000001` y el quitar-default es `20261121000002`.
3. **Docker no estaba disponible** en el entorno (no hay demonio). Las migraciones se probaron contra un Postgres 16 local con las 63 migraciones del repositorio aplicadas desde cero, 0 fallas, y los cinco escenarios del molde corridos ahí. Hizo falta crear `publication supabase_realtime` en el arranque: sin ella `20240101000000_init.sql` aborta en su línea 96 y `set_updated_at()` nunca llega a existir.
4. **La frase del comentario cambió.** El guardián prohíbe declarar una exención temporal en prosa, así que las entradas llevan el campo `hasta: 'C-A3'` en vez de «lo migra la Task A… de este plan» — la frase literal que pedía la casilla pone la suite en rojo.

**Si sale mal.** Que el waitFor tape el síntoma sin quitar la carrera (por ejemplo si se pone un setTimeout fijo en vez de esperar el foco): quedaría verde en esta máquina y rojo en el corredor de GitHub, que es más lento. Por eso la verificación son 30 corridas y no una.


## Task D3: Dejar el lint en cero advertencias para que el CI pueda exigirlo

`chico` · bloqueado por: nada

**Pasos:**

- [x] Ver las dos: `cd /home/user/Portal-AppsMPL && npx eslint . | tail -8`.
- [x] directorio-view.tsx línea 3: `import Link from 'next/link'` no se usa. Confirmar con `grep -n '<Link' components/rrhh/directorio-view.tsx` (sin resultados) y borrar la línea.
- [x] solicitudes-view.tsx línea 16: `editarSolicitud` entra en el import y no se usa. ANTES de borrarlo, averiguar por qué: `grep -rn editarSolicitud --include=*.ts --include=*.tsx lib components app`. Si editar una solicitud se hace hoy por otro camino, se borra del import; si resulta que la pantalla perdió la capacidad de editar, eso es un hallazgo de producto y se anota en PENDIENTES.md en vez de taparlo borrando la línea.
- [x] No agregar un `eslint-disable`: el punto es que el contador quede en cero de verdad.

**Si sale mal.** Borrar `editarSolicitud` sin mirar puede esconder una funcionalidad caída. Por eso el paso 3 es averiguar antes de borrar.


## Task D6: Que las 10 pruebas estructurales que recorren carpetas filtren las copias de conflicto de OneDrive

`chico` · bloqueado por: nada

**Pasos:**

- [x] Sacar la lista exacta, que es la de archivos de esta tarea: `cd /home/user/Portal-AppsMPL && for f in $(grep -rln readdirSync --include=*.test.ts --include=*.test.tsx lib components app scripts); do grep -q esCopiaDeConflicto "$f" || echo "FALTA $f"; done`.
- [x] Copiar el patrón que ya usa el repo, no inventar otro: lib/rrhh/esquema.test.ts:116 hace `.filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts') && !esCopiaDeConflicto(f))`. Importar desde '@/lib/copias-de-conflicto'.
- [x] El caso de lib/rrhh/embebidos.test.ts es el que importa: su función `fuentes()` (líneas 95-102) recorre lib/ entera recursivamente y lee todo .ts que no termine en .test.ts. Ahí el filtro va en el mismo filter, y también en la rama de directorios (una carpeta copiada por OneDrive también se recorre).
- [x] Mutation testing obligatorio, que acá sale casi gratis: crear a mano lib/rrhh/zzz-NEFI-PC.ts con un embebido ambiguo (por ejemplo una cadena con `depto:rrhh_departamentos(` sobre el par employees↔rrhh_departamentos, que esquema.test.ts documenta con dos llaves foráneas), correr la suite SIN el filtro (tiene que salir roja), aplicar el filtro, correr otra vez (verde), y borrar el archivo. Dejar el procedimiento escrito en el comentario del test.
- [x] **Corregido al ejecutar:** en `scripts/pruebas/scripts-pruebas.test.ts` los dos `readdirSync` (líneas 23 y 33) recorren `supabase/migrations`, NO scripts/pruebas y el filtro vale igual, pero revisar si alguna afirmación cuenta archivos (un filtro nuevo cambiaría el conteo).

**Si sale mal.** Un filtro demasiado ancho (por ejemplo excluir cualquier archivo con guion) dejaría ciega a la prueba sobre código real. esCopiaDeConflicto ya exige el guion delante del nombre de máquina justamente por eso; usarla tal cual y no escribir un regex nuevo.

**Corrección del escéptico — rompe_la_tarea.** El `como_se_verifica` no verifica nada. Dice `touch lib/rrhh/zzz-NEFI-PC.ts && npx vitest run && rm lib/rrhh/zzz-NEFI-PC.ts` → 'tiene que seguir verde'. `touch` crea un archivo VACÍO, y un .ts vacío pasa las 12 pruebas estructurales con filtro y sin filtro: embebidos.test.ts busca patrones `alias:tabla(` en el contenido y no encuentra ninguno, las de lib/ui buscan cadenas que tampoco están. O sea, el comando sale verde HOY, antes de hacer la tarea, y seguiría verde si el filtro se aplicara mal. Es un verificador que no puede distinguir hecho de no hecho — exactamente la enfermedad que este frente dice venir a curar.

*Qué hacer:* Usar como verificación la que el propio paso 4 ya describe bien, con las dos mitades: (a) crear lib/rrhh/zzz-NEFI-PC.ts CON CONTENIDO que rompa —una cadena de select con un embebido ambiguo, p. ej. `const q = "id, depto:rrhh_departamentos(nombre)"` sobre el par employees↔rrhh_departamentos que esquema.test.ts documenta con dos llaves foráneas—, correr `npx vitest run lib/rrhh/embebidos.test.ts` SIN el filtro y exigir ROJA; (b) aplicar el filtro, correr otra vez y exigir VERDE; (c) borrar el archivo. Y dejar como verificación permanente la que sí sirve, que el plan ya tiene y es correcta: el bucle `for f in $(grep -rln readdirSync ...); do grep -q esCopiaDeConflicto "$f" || echo "FALTA $f"; done` sin salida (hoy imprime exactamente las 10 líneas que el plan lista, lo comprobé).

**Corrección del escéptico — imprecision.** El paso 5 dice: 'Ojo con scripts/pruebas/scripts-pruebas.test.ts: ahí el readdirSync es sobre scripts/pruebas'. Es falso. Los dos `readdirSync` de ese archivo (líneas 23 y 33) son sobre `supabase/migrations`, no sobre scripts/pruebas. La advertencia que acompaña sí es pertinente —hay una aserción que cuenta archivos, `expect(new Set(versiones).size).toBeLessThan(versiones.length)` en la línea 36, y otra que fija el primer elemento, `expect(plan[0]).toEqual({ origen: '20240101000000_init.sql', ... })`— pero está dirigida al directorio equivocado, y quien siga el paso va a abrir el archivo buscando algo que no está.

*Qué hacer:* Reescribir el paso: 'en scripts/pruebas/scripts-pruebas.test.ts los dos readdirSync (líneas 23 y 33) recorren supabase/migrations; el filtro va ahí y hay que revisar las dos aserciones que dependen del conteo y del orden (líneas 36 y 38) porque una copia de conflicto del tipo 0001_init-NEFI-PC.sql inflaría `versiones` y haría pasar por la razón equivocada la prueba que exige versiones repetidas'.


## Task D9: Decidir y documentar qué pasa con las pruebas que el CI corre y la máquina de Jeffrey no (y al revés)

`mediano` · bloqueado por: código


## Task D10: Hacer que el gancho pre-push de D5 corra solo lo que cambió, o medir de verdad cuánto cuesta

`mediano` · bloqueado por: código


## Task D11: Un paso que arranque el CI en modo informativo antes de que nadie dependa de él

`mediano` · bloqueado por: código


## Task D12: Acordar la gramática del acta con el frente de H20 ANTES de escribir D8, no después

`mediano` · bloqueado por: código


---

# Etapa 3 — HEAD sin datos personales


## Task A3: Sanear legado-miniportal/referencias/ en HEAD

`chico` · bloqueado por: nada

**Pasos:**

- [x] Reemplazar los dos correos reales del export de n8n (líneas 199 y 210) por los sintéticos que ya usa el árbol, y dejar una línea de comentario diciendo que el valor real vive en la instancia de n8n, no acá.
- [x] NO tocar el path del webhook ni los webhookId de ese JSON. Razones comprobadas: el mismo path ya está en lib/reclamos/sync-sf.ts, en legado-miniportal/sitio-original/js/app.js y en 6 documentos de docs/, así que sacarlo de un archivo no cambia nada; y desde el 2026-08-06 el webhook va autenticado con la cabecera x-mpl-webhook-secret (.env.local.example lo documenta). Si igual se quiere sacar, es un frente aparte, no este.
- [x] NO tocar el dominio Lightning del org ni el nombre de la aseguradora: no son datos personales y están vivos en archivos actuales (ver A5, paso 2).
- [x] Dejar en la carpeta un README corto que diga qué se sacó, por qué, y dónde vive ahora cada cosa.
- [x] Dejar anotado —y NO ejecutar acá— que la salida de los dos binarios de la historia se decide en A5 y se hace en la misma pasada de filter-repo, porque es la única ventana en que sale gratis.

**Si sale mal.** Dejar el JSON mal formado y perder el único registro escrito del flujo legado. Mitiga: editar con un script que cargue y vuelva a serializar el JSON, no a mano, y verificar con el comando de arriba.

**Corrección del escéptico — rompe_la_tarea.** La verificación no ve el archivo mas sucio de la carpeta. `grep -rohI ... legado-miniportal/` lleva -I, así que SALTEA los binarios: el .docx es un zip y sus correos son invisibles para ese comando. Lo abri en aislado y confirme los 3 correos reales (uno, proyectos@mpl.hn, no esta en seed.sql; los otros dos si). Hoy el comando devuelve limpio salvo karen.rodriguez@ y soportetecnico@, y seguira devolviendo eso aunque el .docx se quede entero. Y A3 no tiene NINGUN paso que toque el .docx en HEAD: lo delega a D3/A5. Si D3 sale que no, el frente se cierra con 3 correos reales en HEAD y las tres verificaciones (A3, A2, A8) en verde.

*Qué hacer:* Dos cosas. (1) Agregar a A3 un paso que decida el .docx en HEAD con independencia de D3: o sale de HEAD ahora (y de la historia después, en A5), o si se queda hay que decir por escrito que se queda con datos personales dentro. (2) Agregar a la verificación de A3 y a la comprobacion (1) de A8 una pasada que mire DENTRO de los binarios trackeados (descomprimir el .docx en un directorio aislado y grepear, como hice yo), o al menos una comprobacion de que los binarios con datos ya no están trackeados. Un `grep -I` jamas va a probar lo que esta tarea afirma.


## Task A7: Reclamos: sacar el nombre del adjunto médico de la auditoría y el error de PostgREST del log

`chico` · bloqueado por: nada

**Pasos:**

- [x] lib/reclamos/actions.ts:303 — dejar de poner `nombre` en el metadata del 'adjuntar': guardar el id del adjunto y los bytes. El nombre ya vive en la tabla de adjuntos, con el control de acceso del módulo.
- [x] lib/reclamos/actions.ts:348 — lo mismo para 'eliminar_adjunto' (`{ nombre: adjunto.nombre_original }`): el id del adjunto alcanza para auditar.
- [x] lib/reclamos/actions.ts:159 y :364 — `{ error: envio.error }` es el texto de error del webhook, armado a partir del payload: guardar la CLASE de error, no el texto.
- [x] lib/reclamos/audit.ts:18 — calcarlo de lib/rrhh/casos/registro.ts: imprimir la acción, de una lista cerrada, y nada más. Nunca `error.message`.
- [x] Extender el guardián de A1 (lib/rrhh/sin-datos-personales-en-logs.test.ts) para que cubra también lib/reclamos, o agregar su hermano. Quitar comentarios antes de buscar.
- [x] Validar con mutation testing: reponer cada una de las cuatro formas viejas; el guardián rojo 4 de 4.
- [x] NO construir acá la pantalla que LEA audit_log: eso es el resto de H13 y es otro frente. Esta tarea solo corta la fuga.

**Si sale mal.** Quedarse sin forma de diagnosticar una auditoría que no se graba. Mitiga: el mismo compromiso que ya tomó el módulo de casos y que está argumentado en la cabecera de registro.ts; si hace falta más, el detalle va a una tabla con control de acceso, no al log.

**Corrección del escéptico — rompe_la_tarea.** El como_se_verifica es inalcanzable con los pasos listados. Dice que `grep -n 'console\.' lib/reclamos/*.ts` «tiene que devolver solo la linea permitida de audit.ts». Hoy devuelve 8 lineas y los pasos de A7 solo tocan una (audit.ts:17): quedan actions.ts:98, :114, :119, :132, :202, busquedas.ts:31 y copiar-datos.ts:64. Cinco de ellas imprimen `.message` de PostgREST, el mismo riesgo «Failing row contains (...)» que A7 invoca. Y hay algo peor: actions.ts:114 y :119 imprimen `${a.nombre}` —el NOMBRE ORIGINAL DEL ADJUNTO MEDICO— directo a console.error. Es exactamente el dato que A7 saca del metadata de audit_log en el paso 1, y que sigue yendose a los logs de Vercel por otra puerta que el plan no vio.

*Qué hacer:* Agregar a A7 dos pasos: «actions.ts:114 y :119 — sacar ${a.nombre} del console.error; el id del reclamo y la clase de omision alcanzan» y «actions.ts:98, :132, :202 y busquedas.ts:31 — dejar de imprimir error.message, calcado de registro.ts». copiar-datos.ts:64 (un aviso de configuracion faltante, sin datos) puede quedar como excepcion declarada, igual que registro.ts en aislamiento.test.ts. Recien ahi el como_se_verifica es ejecutable, y conviene escribirlo como lo hace aislamiento.test.ts:414-420 (lista de archivos, soloCodigo, un único console permitido) en vez de como un grep a ojo.


## Task A1: Sacar nombres y correos de los logs del cron diario, con guardián estructural

`chico` · bloqueado por: nada

**Pasos:**

- [x] Leer lib/rrhh/casos/registro.ts entero: es el modelo ya aceptado en este repo (un solo console, una etapa de lista cerrada, nunca el error ni un id ni un correo) y su cabecera explica por qué un error.message de PostgREST puede traer la fila entera.
- [x] route.ts:91 — cambiar `console.error('[avisos] envíos fallidos', fallidos)` por un renglón que solo cuente: el total y el desglose por CLASE de error de una lista cerrada (SIN_EMPRESA, RESERVA_FALLIDA, envío), nunca nombre ni email. Las clases ya existen como constantes en lib/rrhh/avisos-server.ts.
- [x] route.ts:95 — cambiar `console.error('[avisos] la corrida falló', e)` por el mismo criterio: la etapa al log, el detalle al cuerpo de la respuesta.
- [x] Decidir si el CUERPO de la respuesta sigue llevando nombre y correo (hoy devuelve `vencimientos` y `firmas` enteros, y `omitidos` también trae nombre, lib/rrhh/avisos.ts:76-80). Recomendación: reducir también el cuerpo a conteos y clases, y dejar el detalle por persona solo en el botón de RRHH (lib/rrhh/avisos-actions.ts), que corre con sesión y se pinta en components/rrhh/solicitudes-view.tsx (está documentado en avisos-server.ts:43). Argumento: al cuerpo del cron no lo lee nadie, así que ahí el detalle es riesgo puro.
- [x] lib/rrhh/notificaciones-server.ts — :257 quitar `${destinatario}` del console.info; :261 separar los dos destinos de `registrar()` (:186): el texto con el correo se queda en `resultado.errores` (se lee en sesión) y al console va la versión sin correo.
- [x] Crear el guardián lib/rrhh/sin-datos-personales-en-logs.test.ts, calcado de lib/rrhh/casos/aislamiento.test.ts:400-431: sobre una lista cerrada de archivos del camino del cron, quitar comentarios con el mismo helper (`sinComentarios`/`soloCodigo`, obligatorio por convención del repo), buscar cada `console.` y exigir que su lista de argumentos no nombre ninguno de los identificadores prohibidos (fallidos, omitidos, nombre, email, destinatario, e, error).
- [x] Validar el guardián con mutation testing deliberado: reponer una por una las 4 llamadas viejas; el test tiene que ponerse rojo 4 de 4. Anotar el resultado en el cuerpo del PR.
- [x] Agregar a lib/rrhh/avisos-diarios-route.test.ts un caso con un envío fallido que espíe console.error y afirme que lo impreso no contiene '@'.

**Si sale mal.** Si se reduce también el cuerpo sin avisar a RRHH, la persona que hoy aprieta el botón de avisos pierde el detalle de a quién no le llegó el correo y lo nota tarde. Mitiga: el detalle por persona se conserva en lib/rrhh/avisos-actions.ts, que es el camino con sesión; confirmarlo en pantalla antes de mergear.

**Corrección del escéptico — imprecision.** El guardian del paso 6 no puede dar verde con los pasos 2-5 hechos, así que el mutation testing del paso 7 («rojo 4 de 4») no tiene linea base. La lista de identificadores prohibidos que propone (fallidos, omitidos, nombre, email, destinatario, e, error) matchea lineas que ninguna tarea toca: route.ts:108 (`e instanceof Error ? e.message : 'error desconocido'`), route.ts:119 (`console.error('[notificaciones] la purga devolvio error', purga.error)`), route.ts:125 (igual que :108) y notificaciones-server.ts:376 (`...como leida: ${error}`). Ademas route.ts:119 es la MISMA clase de riesgo que el plan invoca para audit.ts: `purga.error` viene de una funcion SQL via PostgREST y puede traer la fila entera. Así que A1 dice que cierra «H25 y los dos agujeros hermanos» pero deja un tercero en el mismo archivo, a 24 lineas del que si arregla.

*Qué hacer:* Dos opciones, hay que elegir una y escribirla. (a) Ampliar A1 a esas cuatro lineas (route.ts:108, :119, :125 y notificaciones-server.ts:376) y mantener la lista de prohibidos tal cual; el tamano deja de ser «chico» y pasa a mediano. (b) Acotar la regla a lo que de verdad importa —prohibir que un `console.` nombre un identificador que lleve nombre o correo (fallidos, omitidos, nombre, email, destinatario), y por separado prohibir `.message`/el objeto de error crudo— y declarar las excepciones una por una, con su motivo, como hace ARCHIVOS_EXENTOS en lib/empresas/tablas.ts. Recomiendo (a) para route.ts:119, porque es la misma fuga que el plan ya diagnostico.

**Corrección del escéptico — imprecision.** Si se adopta D2 (reducir también el cuerpo de la respuesta) se caen tests existentes que el plan no menciona, mientras el como_se_verifica promete que lib/rrhh/avisos-diarios-route.test.ts sigue dando 15 verdes. Las afirmaciones que se rompen son :59 y :60 (`expect(cuerpo.vencimientos).toBeDefined()` / `cuerpo.firmas`) y :69-:70 (`expect(cuerpo.vencimientos).toEqual({ enviados: 1, fallidos: [] })` y lo mismo para firmas). Corri el archivo: 15 tests, verde, 494 ms.

*Qué hacer:* Agregar un paso explicito: «actualizar las afirmaciones de lib/rrhh/avisos-diarios-route.test.ts:59, :60, :69 y :70 a la forma nueva del cuerpo», y cambiar el como_se_verifica para que no prometa 15 (van a ser mas, por el caso nuevo del paso 8). Conviene ademas decidir D2 ANTES de empezar A1, porque cambia que se toca.


## Task A2: Sintetizar el padrón real: supabase/seed.sql y apps/IT-Manager/MPL_IT_Manager.html

`grande` · bloqueado por: nada

**Pasos:**

- [x] Volver a armar el conjunto de referencia, para no trabajar de memoria: grep -oh "[A-Za-z0-9._%+-]\+@mpl\.hn" supabase/seed.sql apps/IT-Manager/MPL_IT_Manager.html | sort -u   (hoy da 45; 44 en cada archivo, con uno distinto de cada lado: esa divergencia es real y hay que resolverla al sintetizar).
- [x] Sintetizar las 44 filas de supabase/seed.sql conservando la FORMA y los conteos que el repo cita como línea base: 44 filas, 13 con `dept` y 31 sin (70,5%), 10 departamentos con 'Producción' y 'Producción TGA' separados, las cuatro sedes (TGU/SPS/OS/CHL), la fila inactiva y la que lleva nota. Esos números están en 20260821000001_rrhh_catalogos.sql:282 y en 2026-08-21-rrhh-incremento-0.md:43 y :255 como auditoría del backfill del Incremento 0.
- [x] Sintetizar con el MISMO generador el bloque de empleados de apps/IT-Manager/MPL_IT_Manager.html (líneas ~250-295), para que los dos padrones queden idénticos. Es un prototipo autónomo con su propia copia en localStorage y ningún archivo del proyecto Next lo referencia (lo dice 2026-08-21-rrhh-incremento-0.md:27 y lo confirmé con grep).
- [x] Sintetizar también el bloque de equipos de seed.sql (desde la línea 52): ata laptops a personas por correo y lleva número de serie, AnyDesk e it_tag. No son datos personales por sí mismos, pero identifican a la persona por la máquina.
- [x] Corregir el comentario de 20260821000001_rrhh_catalogos.sql:282 para que diga que los valores esperados salen del padrón REAL de producción, no de un archivo que ya no lo tiene.
- [x] Corregir las citas con número de línea en 2026-08-21-rrhh-incremento-0.md (:39, :591, :616 citan `seed.sql:36`) y PENDIENTES.md:274, que quedan colgando.
- [x] Agregar un guardián estructural (archivo nuevo, p. ej. supabase/sin-padron-real.test.ts): recorre los archivos trackeados, junta los correos @mpl.hn y falla si aparece alguno que no esté en una lista blanca cerrada (rrhh@, soportetecnico@ y los sintéticos). Quitar comentarios antes de buscar, como manda la convención.
- [x] Validarlo con mutation testing: reponer un correo real; el test tiene que ponerse rojo.

**Si sale mal.** Si se sintetiza cambiando los conteos, la auditoría del backfill del Incremento 0 deja de poder compararse con la nube y se pierde la única línea base que hay de ese paso. Mitiga: el paso 2 fija los conteos antes de generar nada.

**Corrección del escéptico — rompe_la_tarea.** El como_se_verifica no prueba lo que dice. `git ls-files -z | xargs -0 grep -ohI "[A-Za-z0-9._%+-]\+@mpl\.hn" | sort -u` devuelve HOY 150 direcciones distintas, no 45: el patron no distingue el padron real de los cientos de correos sinteticos de los 300 archivos de test (a@mpl.hn, ADMIN@mpl.hn, Ana.Paz@mpl.hn, Zoe@mpl.hn...). La afirmacion «hoy devuelve 45 reales» es falsa. Tomada al pie de la letra, la lista blanca tendria que tener ~150 entradas y cada test nuevo con un correo nuevo rompe el guardian del paso 7.

*Qué hacer:* Invertir el sentido de la comprobacion: en vez de lista blanca sobre todo lo que matchee @mpl.hn, usar lista NEGRA cerrada del padron real. Concretamente: congelar el conjunto de los 45 correos (union de seed.sql y del HTML) en un archivo de referencia ANTES de sintetizar, y verificar con `git ls-files -z | xargs -0 grep -lIF -f <referencia>` que no devuelva nada salvo los buzones funcionales. Lo comprobe y funciona: hoy, filtrando rrhh@ y soportetecnico@, los 43 correos personales caen en exactamente 4 archivos (supabase/seed.sql 63, apps/IT-Manager/MPL_IT_Manager.html 43, legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json 1, docs/superpowers/plans/2026-09-06-reescribir-historial-datos-reales.md 1). Mismo arreglo para la comprobacion (1) de A8.

**Corrección del escéptico — rompe_la_tarea.** El «porque» descansa en dos afirmaciones falsas que son las que justifican el alcance. (a) «los 44 nombres completos están en esos dos archivos y en ningún otro lado del código»: arme los 44 nombres completos de seed.sql y grepee todo lo trackeado — aparecen en 7 archivos MAS: lib/rrhh/guard.ts:171, lib/rrhh/tramites/constancia-pdf.test.ts (:21, :83, :240), lib/rrhh/tramites/constancia-server.test.ts (:76, :113), PENDIENTES.md, docs/superpowers/plans/2026-08-21-rrhh-incremento-0.md, docs/superpowers/plans/2026-10-15-tramites.md y docs/superpowers/specs/2026-08-21-rrhh-brainstorm.md. (b) «NINGUN test y NINGUN archivo de código depende de ellos»: es cierto para los CORREOS, pero constancia-pdf.test.ts usa el nombre completo de una persona real del padron como `emisor:` y lo afirma en tres expects. Resultado: se puede hacer A2 entera, sintetizar los dos archivos, y el objetivo declarado del frente («que ningún dato personal real sea recuperable del repositorio») sigue sin cumplirse, con el barrido de A8 imprimiendo PASA porque solo mira correos.

*Qué hacer:* Corregir el «porque» y ampliar el alcance: los correos están en 4 archivos, los NOMBRES en 9. Agregar a A2 (o como tarea hermana, ver tareas_faltantes) el saneo de lib/rrhh/guard.ts:171 y de los dos tests de constancia, y agregar al barrido de A8 una sexta comprobacion que busque los 44 nombres completos, no solo los correos. Sin eso el frente no puede declararse cerrado.


## Task Z5: Sacar los 44 nombres completos reales de los siete archivos fuera del padrón

`mediano` · bloqueado por: código

**Pasos:**

- [x] Sustituir por los sintéticos que ya usa el resto del árbol.
- [x] Ajustar las aserciones de los dos tests que fijan el nombre real.


## Task A9: Sacar del arbol los nombres completos reales del padron (código, tests y docs), no solo los correos

`mediano` · bloqueado por: código


## Task A10: Sanear docs/superpowers/plans/2026-09-06-reescribir-historial-datos-reales.md ANTES de A2

`mediano` · bloqueado por: código


## Task A11: Una comprobacion que mire dentro de los archivos binarios trackeados

`mediano` · bloqueado por: código


---

# Etapa 4 — EL PUNTO DE NO RETORNO: la reescritura de la historia


## Task A4: Quiescencia, poda de ramas y PUNTO DE NO RETORNO

`grande` · bloqueado por: un acceso · depende de A1, A2, A3, A7

**Pasos:**

- [ ] A mano en GitHub: Settings → Collaborators, y Settings → Deploy keys y GitHub Apps. Desde una sesión como esta la API de colaboradores devuelve 403, así que hay que mirarlo con los ojos. Anotar la lista: toda persona con un clon hay que avisarla ANTES.
- [ ] Borrar en origin las 8 ramas que no son main. Comprobé una por una con `git merge-base --is-ancestor` que las 8 están fusionadas en main: docs/nomina-design, feat/casos-rrhh, feat/casos-rrhh-atencion, feat/casos-rrhh-reportar, feat/permisos-calendario, feat/permisos-datos, feat/permisos-pantalla, feat/pulse-categorias.
- [ ] Cerrar todas las sesiones en la nube sobre el repositorio y dejar dicho que cualquier sesión abierta después de este punto se arranca del repo ya reescrito. Este contenedor es un ejemplo: clon completo con una rama local que no existe en origin.
- [ ] En NEFI-PC y Dell-29: terminar lo que haya, `git status` limpio, `git push`, y después DEJAR QUE ONEDRIVE TERMINE DE SINCRONIZAR .git (llega con horas de retraso, lo dice lib/copias-de-conflicto.ts:4). Comprobar que `git rev-parse origin/main` da lo mismo en las dos y que coincide con `git ls-remote origin refs/heads/main`.
- [ ] Hacer la copia de vuelta atrás: `git clone --mirror` del repo ACTUAL a un disco cifrado que NO sea OneDrive ni GitHub. Esa copia contiene los datos personales: es la única vuelta atrás y tiene fecha de caducidad. Escribir la fecha de destrucción en PENDIENTES.md. Recomendación: 30 días.
- [ ] PUNTO DE NO RETORNO. Todo lo de arriba se deshace. El force-push de A5 no: GitHub no restaura un ref sobrescrito, todo clon existente queda inservible, y los 111 PR quedan apuntando a SHA que ya no existen. SI SALE MAL: la única recuperación es empujar de vuelta el mirror del paso 5, lo que repone los datos personales — o sea que salir mal significa volver al problema, no al caos. Eso hay que decirlo en voz alta antes de apretar.

**Si sale mal.** Borrar una rama que no estaba fusionada y perderla. Mitiga: ya lo comprobé para las 8, pero el que ejecuta lo vuelve a comprobar con `git merge-base --is-ancestor origin/<rama> main` justo antes de cada borrado, porque entre hoy y la ejecución puede haber cambiado.


## Task A5: La reescritura con git filter-repo y su verificación

`grande` · bloqueado por: código · depende de A1, A2, A3, A4, A7

**Pasos:**

- [ ] Instalar git-filter-repo en la máquina del operador (en este contenedor NO está; `command -v git-filter-repo` vacío y el módulo de python tampoco).
- [ ] ARMAR EL --replace-text SIN TIPEAR NADA A MANO. Los valores se EXTRAEN con `git show 6622f42^:<archivo>` en estas coordenadas exactas, que verifiqué una por una. Once categorías: identidad hondureña → lib/reclamos/copiar-datos.test.ts:10 ; nombre del paciente → copiar-datos.test.ts:8 ; nombre del titular → copiar-datos.test.ts:9 ; los dos apellidos en minúscula → lib/reclamos/identidad.test.ts:32 ; diagnóstico → copiar-datos.test.ts:13 ; número de póliza numérico → copiar-datos.test.ts:11 ; póliza alfanumérica → lib/reclamos/termino-busqueda.test.ts:30 ; Id de Case de Salesforce → copiar-datos.test.ts:40 ; número de caso → copiar-datos.test.ts:7 ; correo de la empleada en forma completa → lib/reclamos/sync-sf.test.ts:11 ; correo de la empleada en forma corta → lib/reclamos/filtros.test.ts:39. Cada uno a una línea `literal:<valor>==><sustituto>`, usando como sustituto EL MISMO valor sintético que ya eligió 6622f42, para que la historia reescrita quede coherente con HEAD.
- [ ] DOS CATEGORÍAS DEL MISMO DIFF QUE NO VAN EN EL --replace-text, y es importante: (a) el nombre real de la aseguradora (copiar-datos.test.ts:12) es una empresa, no una persona, y está VIVO hoy en lib/rrhh/permisos-guiado/eventos.test.ts — ponerlo reescribiría en silencio un test actual que no tiene nada que ver; (b) el dominio Lightning del org (copiar-datos.test.ts:41 y lib/reclamos/copiar-datos.ts:46) es configuración, no dato personal, y está vivo en legado-miniportal/scripts-n8n/update-reclamo.js, en el export de n8n y en docs/superpowers/specs/2026-07-08-portal-reclamos-design.md.
- [ ] Agregar al mismo archivo los 43 correos personales del padrón, generados del seed.sql ANTERIOR a A2 (`grep -o ... supabase/seed.sql` sobre el commit previo), cada uno a su sintético.
- [ ] `git clone --mirror https://github.com/soportetecnicompl/Portal-AppsMPL` fresco, a una ruta fuera de OneDrive.
- [ ] Correr filter-repo con `--replace-text terminos.txt` y —si la decisión D3 sale que sí— además `--invert-paths --path 'legado-miniportal/referencias/Manual-de-Marca-MPL.pdf' --path 'legado-miniportal/referencias/DRN - MPL 01 2026.docx'`.
- [ ] VERIFICAR ANTES DE EMPUJAR, todo sobre el mirror reescrito: (a) para cada uno de los 13 términos, `git log --all --oneline -S'<término>' | wc -l` tiene que dar 0 (hoy dan entre 2 y 13); (b) `git rev-list --count --all` tiene que seguir dando 701 (--replace-text no borra commits); (c) los 71 commits anteriores a 06d5ca7 tienen que CONSERVAR su SHA; (d) `git diff <nuevo-HEAD> b266a903 --stat` tiene que mostrar SOLO los reemplazos esperados — cualquier otra diferencia significa que el replace-text pegó donde no debía; (e) `git count-objects -vH` para confirmar la caída del pack.
- [ ] EL FORCE-PUSH. Después de esto solo se vuelve con el mirror de A4 paso 5, que repone los datos.
- [ ] Volver a clonar en las dos máquinas. NO hacer `git pull` sobre los clones viejos: borrarlos.
- [ ] Dejar el plan 2026-09-06 marcado como ejecutado, con fecha, quién y el resultado de cada verificación, en vez de dejarlo «pendiente» como lleva 75 días.

**Si sale mal.** Un --replace-text con un término demasiado corto o genérico reescribe texto que no tiene nada que ver, en 630 commits, sin que nadie lo note. Por eso el paso 7(d) compara el árbol nuevo contra b266a903 ANTES del push: es la única red que hay, y es barata.

**Corrección del escéptico — rompe_la_tarea.** La verificación 7(c) —«los 71 commits anteriores a 06d5ca7 tienen que CONSERVAR su SHA»— es FALSA, y la frase de cierre («git cat-file -t 06d5ca7 tiene que FALLAR mientras que el commit anterior sigue resolviendo») tambien. El paso 4 mete en el --replace-text los 43 correos personales del padron, y supabase/seed.sql entro en el COMMIT RAIZ: `git log --all --diff-filter=A -- supabase/seed.sql` devuelve b99d6f7 (2026-07-20, «Commit inicial: Portal-AppsMPL»), y `git merge-base --is-ancestor b99d6f7 06d5ca7` es verdadero. De los 71 commits previos, 1 toca seed.sql y es justamente la raiz, así que al reescribirla cambian de SHA los 701, no 630. Un operador que corra 7(c) va a ver que fallo y puede abortar una reescritura CORRECTA, o peor, quitar el paso 4 para que «pase» y dejar los 43 correos en la historia.

*Qué hacer:* Reemplazar 7(c) por: «`git rev-list --count --all` sigue dando 701 y NINGUN commit conserva su SHA, empezando por la raiz: `git log --reverse --format=%H | head -1` tiene que ser distinto de b99d6f7». Y corregir el radio de explosion en estado_hoy: con el paso 4 incluido son 701 de 701, no 630. Si se quiere conservar los 71, hay que sacar los correos del padron del --replace-text y confiar solo en A2 — pero eso deja el padron vivo en la historia, así que lo correcto es corregir la verificación, no el alcance.

**Corrección del escéptico — rompe_la_tarea.** Contradiccion interna entre el paso 3 y la verificacion. El paso 3 excluye a proposito DOS de las 13 categorias del --replace-text (el nombre de la aseguradora y el dominio Lightning del org), con buen argumento. Pero el paso 7(a) y el como_se_verifica exigen que los 13 terminos den 0 en `git log --all -S`. Comprobado hoy: `git log --all --oneline -S'Seguros Atlantida' | wc -l` da 3 y el dominio Lightning da 12, y ambos están VIVOS en HEAD (lib/rrhh/permisos-guiado/eventos.test.ts; y docs/superpowers/specs/2026-07-08-portal-reclamos-design.md, legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json, legado-miniportal/scripts-n8n/update-reclamo.js). La verificación es imposible por diseno, y el modo de fallo es el peor: empuja al operador a agregar justo los dos terminos que el plan advierte que no hay que tocar.

*Qué hacer:* Cambiar el 13 por 11 en los dos lugares: «para cada uno de los ONCE terminos del --replace-text, `git log --all --oneline -S'<termino>' | wc -l` tiene que dar 0», y agregar la contraprueba explicita: «para los DOS excluidos, el conteo tiene que seguir siendo 3 y 12 — si bajo a 0, el replace-text pego donde no debia y hay que descartar el mirror».


---

# Etapa 5 — La puerta: integración continua, el gancho y el método


## Task D4: El workflow de GitHub Actions: tipos, lint y pruebas en cada PR y en cada push a main

`chico` · bloqueado por: nada · depende de D1, D3

**Pasos:**

- [ ] Crear .nvmrc con el contenido `22`. Esta máquina corre node v22.23.4 y Next 16 lo soporta. El workflow lo lee con node-version-file para que no haya dos verdades.
- [ ] Crear .github/workflows/verificacion.yml con exactamente esto:

name: Verificación
on:
  pull_request:
    branches: [main]
  push:
    branches: [main]
  workflow_dispatch:
concurrency:
  group: verificacion-${{ github.ref }}
  cancel-in-progress: true
permissions:
  contents: read
jobs:
  verificar:
    name: Tipos, lint y pruebas
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version-file: .nvmrc
          cache: npm
      - run: npm ci
      - name: Tipos
        run: npx tsc --noEmit
      - name: Lint
        run: npx eslint . --max-warnings 0
      - name: Pruebas
        run: npm test
- [ ] Por qué un solo job y no tres: los tres pasos juntos tardan 130 s medidos (28+29+72). Partirlos en jobs paralelos agrega un `npm ci` por job (más minutos facturados que los que ahorra) y parte el registro en tres pestañas. Si algún día la suite pasa de ~5 minutos, ahí sí se parte con --shard.
- [ ] Por qué NO va `next build`: Vercel ya lo corre en cada push (es la puerta de hoy), necesitaría variables de entorno que el CI no tiene que tener, y duplicaría el tiempo. Queda dicho en el plan para que nadie lo agregue por reflejo.
- [ ] Por qué no se fija TZ: las pruebas de fecha cambian process.env.TZ ellas mismas (lib/formato.test.ts:86, lib/it-manager/fechas.test.ts:72) y la suite pasa en UTC, que es como corrí las 7 corridas acá y como corre ubuntu-latest.
- [ ] PASOS DE PERSONA, en la interfaz de GitHub (esta sesión recibe 403 del proxy en .../actions/permissions y no tiene gh CLI autenticado para eso): (a) Settings → Actions → General → Actions permissions: 'Allow all actions and reusable workflows'; (b) en la misma página, Workflow permissions: 'Read repository contents and packages permissions'; (c) después del primer merge, abrir la pestaña Actions y ver la corrida.
- [ ] PASO DE PERSONA en Vercel: Settings → General → Node.js Versión, confirmar que dice 22.x para que el CI y el despliegue no corran versiones distintas. Esta sesión recibe 403 de Vercel y no lo puede mirar.
- [ ] Costo, con números: el repo es privado, así que los minutos se facturan contra los 2000/mes del plan Free. Cada corrida ≈ 3,5-4 min (checkout + npm ci con caché + 130 s de puertas). A ~30 PRs al mes con 3 pushes cada una son ~100 corridas ≈ 400 min. Entra holgado. Dónde mirarlo si crece: Settings → Billing and plans → Usage.

**Si sale mal.** Que la primera corrida salga roja por algo del entorno (versión de Node distinta, npm ci que no resuelve, una prueba que dependía del reloj local) y que la conclusión sea 'el CI no sirve'. Mitigación: entra después de D1 y D3, cuando las tres puertas ya dan verde en limpio, y la primera PR tiene que ser la del propio workflow, que no toca código.

**Corrección del escéptico — imprecision.** Falta el permiso que hace falta para PUSHEAR el workflow, no para correrlo. GitHub rechaza un push que crea o modifica archivos bajo .github/workflows/ si el token no tiene el scope `workflow` ('refusing to allow an OAuth App to create or update workflow without workflow scope'). Este repo se trabaja desde sesiones de agente con credenciales acotadas, así que es un modo de fallo probable y el plan no lo menciona en ninguno de sus 'PASOS DE PERSONA'.

*Qué hacer:* Agregar a los pasos de persona de D4: 'si el push de la PR del workflow se rechaza por falta de scope `workflow`, el archivo lo crea una persona desde la interfaz de GitHub (Actions → set up a workflow yourself, o Add file → Create new file sobre .github/workflows/verificacion.yml), o se re-autentica con `gh auth refresh -h github.com -s workflow`'. No cambia el contenido del YAML, solo evita que la primera PR del frente se trabe en un error que no se parece a un problema de permisos.


## Task D5: La puerta que sí se puede poner hoy: gancho pre-push, y la regla de rama solo si MPL aprueba GitHub Pro

`chico` · bloqueado por: nada · depende de D4

**Pasos:**

- [ ] Crear scripts/git-hooks/pre-push (bash, ejecutable) que corra las mismas tres puertas del CI, en el mismo orden, y aborte en la primera que falle: `npx tsc --noEmit && npx eslint . --max-warnings 0 && npx vitest run`. Que imprima al empezar cuánto va a tardar (~2,5 min) para que nadie crea que se colgó.
- [ ] Vive en el repo pero no se activa solo: cada clon lo enciende con `git config core.hooksPath scripts/git-hooks`. Documentarlo en el README (tarea D7) como el tercer comando del arranque. Funciona igual en Git para Windows, que trae su bash.
- [ ] Documentar la salida de emergencia y cuándo usarla: `git push --no-verify` para un push que solo toca .md. No esconderla: un gancho sin escape se termina desactivando entero.
- [ ] Probarlo a propósito antes de darlo por hecho: meter un error de tipos de mentira, intentar push a una rama de descarte, ver que lo rechaza, revertir y ver que pasa.
- [ ] SI MPL aprueba GitHub Pro (ver decisiones y lo_que_necesita_de_MPL): una persona entra a Settings → Rules → Rulesets → New branch ruleset, nombre 'main protegida', Target branches: main (Include default branch), y marca 'Require a pull request before merging' (1 aprobación no aplica trabajando solo: dejarlo en 0) y 'Require status checks to pass' eligiendo la comprobación 'Tipos, lint y pruebas', más 'Require branches to be up to date before merging'. Sin Pro esa pantalla no existe, no es que esté escondida.
- [ ] NO hacer el repo público para conseguir la regla gratis: supabase/seed.sql tiene 44 correos reales de MPL (H11) y la historia de git tiene datos personales reales (H10). Queda dicho acá para que a nadie le parezca un atajo razonable.

**Si sale mal.** Que 2,5 minutos por push empujen a usar --no-verify siempre, y la puerta quede de adorno. Si pasa, la respuesta no es acortar el gancho a mano sino pagar los US$4/mes y mover la puerta al servidor, donde no se puede saltar.

**Corrección del escéptico — imprecision.** El `como_se_verifica` y los pasos no dicen nada del bit de ejecución, y sin él el gancho no corre en Linux ni en macOS: git exige que el archivo en core.hooksPath sea ejecutable. Este repo se desarrolla en Windows dentro de OneDrive (lib/copias-de-conflicto.ts lo documenta), donde el bit de ejecución del sistema de archivos no existe y hay que fijarlo en el índice de git a mano, o el archivo llega al clon de Linux sin permiso de ejecución y el gancho se saltea EN SILENCIO — que es el peor modo de fallo posible para una puerta.

*Qué hacer:* Agregar un paso: `git add scripts/git-hooks/pre-push && git update-index --chmod=+x scripts/git-hooks/pre-push`, y agregar al `como_se_verifica` la comprobación `git ls-files -s scripts/git-hooks/pre-push` → tiene que empezar con 100755, no 100644. La prueba de que muerde que ya tiene el plan (el sed que mete el error de tipos) es buena y hay que conservarla, pero no distingue 'el gancho rechazó' de 'el gancho ni corrió' si el push falla por otra razón: conviene que el gancho imprima una primera línea identificable y buscarla en la salida.


## Task A8: Dejar el frente verificable desde afuera, con un comando

`chico` · bloqueado por: código · depende de A1, A2, A3, A5, A7

**Pasos:**

- [ ] Escribir scripts/privacidad/barrer.mjs (archivo nuevo): un solo comando que corre las cinco comprobaciones de este frente e imprime PASA/FALLA por cada una, y sale con código distinto de cero si alguna falla. Modelo de estilo: scripts/pruebas/verificar.mjs, que ya hace algo parecido para el acceso de pruebas.
- [ ] Las cinco comprobaciones: (1) ningún correo @mpl.hn fuera de la lista blanca en archivos trackeados; (2) ninguno de los 13 términos en `git log --all -S`; (3) ningún `console.` con un identificador de la lista prohibida en el camino del cron ni en lib/reclamos; (4) los dos binarios ausentes de `git rev-list --objects --all`, si se decidió sacarlos; (5) `git rev-list --count --all` y el tamaño del pack contra los valores esperados anotados.
- [ ] Escribir su test (scripts/privacidad/barrer.test.ts) y validarlo con mutation testing deliberado, como manda la convención: romper cada comprobación a propósito, una por una, y confirmar que el barrido la detecta 5 de 5.
- [ ] Abrir en PENDIENTES.md una sección «Frente A — datos personales» con un renglón por tarea: fecha, quién, commit y salida de barrer.mjs. No una casilla: un renglón con evidencia. Es lo que las plantillas de verificación de los Incrementos 1 y 2 nunca recibieron.
- [ ] Dejar escrito quién corre barrer.mjs y cuándo. Recomendación: engancharlo al frente de integración continua que el plan maestro cree para H3, y hasta entonces a mano antes de cada merge que toque seed, legado o los logs.

**Si sale mal.** Un barrido que dé PASA sin comprobar nada —el modo de fallo clásico de este tipo de script— y que pase a ser la prueba en la que todos se apoyan. Por eso el paso 3 es mutation testing sobre las cinco comprobaciones, no sobre el script en general.


## Task D8: La disciplina de seguimiento del plan maestro: el estado se calcula, no se declara

`mediano` · bloqueado por: nada · depende de D4

**Pasos:**

- [ ] Regla de forma del plan maestro: además de las casillas `- [ ]` que manda el formato del repo, CADA `### Task N` lleva una línea obligatoria `**Hecho cuando:**` con UN comando y su salida esperada. Si una tarea no se puede escribir así, está mal definida y se parte.
- [ ] Crear docs/superpowers/scripts/estado-plan.sh, en bash, copiando la semántica de fallo duro de docs/superpowers/scripts/verificar-saneamiento.sh (que fija la raíz con `git rev-parse --show-toplevel` y aborta con exit 2 cuando no se pudo verificar, para que 'no pude mirar' nunca se lea como 'limpio'). Una función por id de tarea, que corre su comprobación y imprime una línea: `D1 HECHO`, `D4 FALTA`, `A3 MANUAL-SIN-ACTA`. Admite un id como argumento para correr una sola. Siempre sale 0 salvo error duro: es un informe, no una puerta.
- [ ] Las tareas que terminan en la nube (migraciones corridas a mano en el SQL Editor, ajustes en la interfaz de GitHub o de Vercel) el script no las puede mirar. Para esas se declara MANUAL y la evidencia es un acta en PENDIENTES.md con gramática fija, que el script verifica con un grep: `- [x] D4 — corrido el 2026-11-24 por Jeffrey Martínez sobre el commit abc1234 — salida: <resumen del verificar-*.sql o de la pantalla>`. Sin esa línea, el script dice MANUAL-SIN-ACTA. Esto convierte las plantillas en blanco de H20 en algo que un grep contradice.
- [ ] Crear scripts/plan/estado-plan.test.ts (vitest ya incluye scripts/**/*.test.ts) que, quitando comentarios primero, afirme: (a) todo `### Task <id>` del plan maestro tiene su línea `**Hecho cuando:**`; (b) el conjunto de ids del plan y el conjunto de ids de estado-plan.sh son iguales, en los dos sentidos. Eso mata de raíz el plan con tareas sin verificador y el verificador con tareas fantasma. Mutation testing: borrar un `**Hecho cuando:**` → roja; agregar un id al script que no esté en el plan → roja.
- [ ] Quién marca y cuándo, escrito en CLAUDE.md: la casilla se marca en el MISMO commit que el código que la cierra, y solo después de que `bash docs/superpowers/scripts/estado-plan.sh <id>` imprima HECHO. La línea que imprimió se pega en el cuerpo de la PR. Marcar en un commit aparte 'de documentación' es justo lo que produjo los nueve planes en blanco: se posterga y no llega.
- [ ] En .github/workflows/verificacion.yml, agregar un último paso que NO bloquea (`continue-on-error: true`), solo en el disparador push a main: `bash docs/superpowers/scripts/estado-plan.sh | tee -a $GITHUB_STEP_SUMMARY`. Así, después de cada merge, el estado real del plan queda impreso por una máquina en un lugar que nadie tiene que acordarse de actualizar, y una sesión de agente nueva lo lee con un solo comando en vez de creerle a 711 casillas.
- [ ] Decir en el README y en CLAUDE.md que el primer comando de cualquier sesión que retoma el plan es `bash docs/superpowers/scripts/estado-plan.sh`. En Windows, desde Git Bash.

**Si sale mal.** Que escribir el verificador de cada tarea se sienta más caro que la tarea y el script se quede a medias, con la mitad de los ids devolviendo FALTA para siempre. Por eso la prueba estructural exige que los dos conjuntos de ids coincidan: un plan al que le falta un verificador no pasa el lint de sí mismo, y queda imposible fingir que está completo.

**Corrección del escéptico — rompe_la_tarea.** La tarea nunca nombra el archivo del plan maestro, y los tres entregables lo necesitan: estado-plan.sh tiene que recorrer sus `### Task N`, estado-plan.test.ts tiene que comparar el conjunto de ids del plan contra el del script, y el `como_se_verifica` dice 'imprime una línea por tarea del plan maestro' sin decir cuál es. En `archivos` aparecen estado-plan.sh, estado-plan.test.ts, verificar-saneamiento.sh, PENDIENTES.md y verificacion.yml, pero no el plan. Tal como está, la tarea no se puede empezar: el primer paso es abrir un archivo que no tiene nombre.

*Qué hacer:* Agregar el plan maestro a `archivos` con su ruta concreta (docs/superpowers/plans/AAAA-MM-DD-<nombre>.md, en ruta relativa como manda el formato del repo) y que estado-plan.sh lo tome de una constante en la cabecera del script —`PLAN="docs/superpowers/plans/..."`— resuelta contra `git rev-parse --show-toplevel`, como ya hace verificar-saneamiento.sh en su línea 16. estado-plan.test.ts tiene que leer esa misma constante del script en vez de repetir la ruta, o los dos se desincronizan y la prueba de igualdad de conjuntos deja de significar algo.


## Task D7: README.md y CLAUDE.md en la raíz, y qué hacer con los dos comandos de PowerShell

`mediano` · bloqueado por: nada · depende de D4

**Pasos:**

- [ ] README.md corto y honesto, en este orden: (1) qué es y para quién (portal interno de MPL Asesores, corretaje de seguros, Honduras); (2) qué módulos están vivos de verdad —RRHH, IT Manager, Reclamos— y cuáles son la pantalla 'Módulo en construcción' —Pólizas, Órdenes de Trabajo— y cuál no tiene ni ruta —Portal Cliente— (H12: que no se descubra navegando); (3) arranque en cuatro comandos, por el camino que NO necesita claves de producción: `npm ci`, `npm run pruebas:db`, `npm run pruebas:dev`, y abrir http://localhost:3100, remitiendo a docs/pruebas-local.md para el detalle; (4) las tres puertas antes de abrir PR: `npx tsc --noEmit`, `npx eslint . --max-warnings 0`, `npm test`, y que el CI corre esas tres; (5) `git config core.hooksPath scripts/git-hooks` como quinto paso del arranque (D5); (6) mapa de carpetas en seis líneas: app/ rutas, lib/ lógica y pruebas, components/ pantallas, supabase/migrations/ el SQL que se corre a mano, docs/superpowers/{specs,plans}/ diseño y planes, PENDIENTES.md la bitácora; (7) cómo se despliega: push a main → Vercel, y las migraciones a mano en el SQL Editor, el SQL ANTES del merge; (8) las variables de entorno: que el código usa 24 nombres de process.env y que .env.local.example documenta 14 y .env.example 2 — sin reescribirlas acá, porque el inventario completo es del frente de fallas silenciosas de configuración (H24): el README solo apunta.
- [ ] En el README, un apartado de tres líneas 'Esto se desarrolla en Windows': decir que `npm run pruebas:db:cerrar-red` y `npm run pruebas:db:abrir-red` son los únicos dos comandos que no corren fuera de Windows (son PowerShell), que son OPCIONALES (bloquean el puerto de la base local frente a la red de la oficina) y que todo lo demás —db.mjs, dev.mjs, comun.mjs, verificar.mjs— es multiplataforma, comprobado: no tienen ni una rama por plataforma. En Linux o macOS: apagar la pila al terminar con `npm run pruebas:db:parar`, que ya es el consejo principal de docs/pruebas-local.md.
- [ ] DECISIÓN, ya tomada: NO renombrar esos dos comandos a `:windows`. Cambiar el nombre obliga a tocar package.json, scripts/pruebas/scripts-pruebas.test.ts (dos afirmaciones que fijan el nombre, líneas 186-187), scripts/pruebas/db.mjs (y su prueba en la línea 168), los dos .ps1 y cinco líneas de docs/pruebas-local.md: seis archivos y una prueba por cosmética. El daño que evita es un mensaje de error claro ('powershell: command not found'). Se documenta, no se renombra.
- [ ] CLAUDE.md con las reglas que hoy solo viven en la cabeza, una por bloque, cada una con el archivo donde se hace cumplir: español en identificadores nuevos, comentarios, mensajes de interfaz y de commit; NO hay RLS y el filtro de empresa vive entero en TypeScript; clienteConAmbito (lib/empresas/cliente.ts) es la única puerta a una tabla con empresa_id, con sus verbos (tabla, insertar, insertarEnEmpresa, upsertarEnEmpresa, escribir, borrar, borrarDonde); toda escritura acotada cuenta filas y pasa por errorDeEscrituraAcotada (lib/empresas/escritura.ts) porque PostgREST devuelve error:null cuando no toca ninguna fila; el guardián lib/empresas/tablas.test.ts prohíbe .from() directo y las exenciones son por archivo y declaran cuántas apariciones tapan; Ámbito (qué empresas) y Alcance (qué personas) son dos filtros distintos y encadenados; las migraciones se aplican a mano en el SQL Editor, el SQL va antes del merge, son idempotentes (tres corridas seguidas) y llevan su verificar-*.sql; las pruebas estructurales quitan comentarios antes de buscar y filtran las copias de conflicto con esCopiaDeConflicto, y cada prueba nueva se valida rompiendo el código a propósito; nunca inventar hechos legales hondureños (días de incapacidad, repartos del IHSS, texto de contrato, tasas): si el dato lo da MPL, se marca bloqueado y se escribe la pregunta; nunca commitear datos reales de personas (correos, identidades, diagnósticos); y dónde vive el estado del plan (apunta a D8).
- [ ] Aclarar en una línea de CLAUDE.md por qué ese archivo existe a mano: next.config.ts lleva `agentRules: false` para que `next dev` NO lo escriba solo, y lib/auth/proveedores.test.ts:103 lo fija. El archivo es nuestro, no generado; que nadie lo borre creyendo que es basura de Next.
- [ ] Hacerlo verificable desde afuera con una prueba estructural, que es como este repo fija las cosas que importan (el precedente es proveedores.test.ts, que afirma sobre el contenido de next.config.ts): crear scripts/plan/documentos-de-entrada.test.ts —vitest ya incluye scripts/**/*.test.ts, comprobado en vitest.config.ts— que afirme que README.md existe y nombra las tres puertas, y que CLAUDE.md existe y nombra clienteConAmbito, errorDeEscrituraAcotada, lib/empresas/tablas.test.ts, esCopiaDeConflicto, 'sin RLS' y 'español'. Quitar comentarios antes de buscar, como manda la convención. Validarla borrando una de las reglas y viendo que sale roja.

**Si sale mal.** Un README que se escribe una vez y envejece. La prueba estructural evita lo peor (que desaparezcan las reglas), pero no que los comandos dejen de ser ciertos: por eso el arranque del README son los comandos que el CI y el gancho corren igual, no una lista aparte.


---

# Etapa 6 — Operación: qué corrió, cómo se vuelve atrás, qué falta configurar


## Task E1: El verificador único: una corrida dice qué migraciones están aplicadas en la nube

`grande` · bloqueado por: nada

**Pasos:**

- [ ] Copiar la forma de verificar-20261101-rrhh-ausencias.sql: un `with chequeos as (...)` de `select <orden>, '<chequeo>', <obtenido>, <esperado>, '<por_que>'` unidos con `union all`, y al final un `select` que traduce a OK / FALLA / informativo y ordena las FALLA primero. SOLO LECTURA: information_schema, pg_class, pg_constraint, pg_indexes, pg_proc, pg_trigger y `count(*)` sobre tablas. Ni un `alter`, ni un `insert`, ni un `update`.
- [ ] Una fila por migración, con el nombre del archivo en la columna `chequeo` (p. ej. '20260907000000_rrhh_politicas'), para que la salida se pueda copiar renglón por renglón al registro de E3. Cuando una migración necesita más de un testigo, van como filas `<nombre> (a)`, `(b)`, con el mismo prefijo.
- [ ] Grupo 1 — las 12 SIN verificador, que son las que de verdad no se saben. Testigos, leídos uno por uno del SQL: 20260905000000 → tablas `rrhh_carpetas_archivo` y `rrhh_archivos`, índice único `rrhh_carpetas_archivo_nombre_unico`, índice `rrhh_archivos_carpeta_idx`, y conteo de filas sembradas en `rrhh_carpetas_archivo` (>0). 20260905000001 → columnas `employees.telefono_trabajo` y `employees.extension`, las dos `is_nullable='NO'`. 20260906000000 → columna `rrhh_expediente.actualizado_por_email`, NOT NULL. 20260907000000 → tabla `rrhh_politicas`, trigger `rrhh_politicas_updated_at`, fila con `clave='vacaciones.anticipacion_minima'`, y columna `rrhh_solicitudes.excepcion_anticipacion`. 20260908000000 → tablas `rrhh_plantillas_contrato` y `rrhh_contratos_documento`, índice único `rrhh_plantillas_contrato_nombre_uq`, índice `rrhh_contratos_documento_estado_idx`, función `rrhh_contratos_documento_inmutable()` y sus dos triggers. 20260909000000 → columna `rrhh_evaluacion_respuestas.origen`, índice único `rrhh_evaluacion_respuestas_uq`, AUSENCIA de la constraint vieja `rrhh_evaluacion_respuestas_evaluacion_id_competencia_nombre_key`, columna `rrhh_evaluaciones.autoevaluacion_enviada_el`, índice `rrhh_evaluaciones_autoevaluacion_pendiente_idx` y las dos claves `desempeno.autoevaluacion` y `desempeno.autoevaluacion_visible_antes` en `rrhh_politicas`.
- [ ] Grupo 1, sigue: 20260910000000_employees_estado_laboral → constraint `employees_estado_laboral_valido` presente **y además `pg_constraint.convalidated = true`**; este es el único caso donde «corrió» no alcanza: su paso 3 la deja NOT VALID si encontró filas sucias, y entonces la migración corrió pero dejó trabajo abierto. Agregar una segunda fila con el conteo de `employees` cuyo `estado_laboral` no está en ('activo','periodo_prueba','suspendido','permiso_sin_sueldo','inactivo'), esperado 0. 20260911000001 (H9) → `licenses.company` con count 0 en information_schema.columns, Y count 0 de `column_default is not null` sobre `empresa_id` en assets, licenses, tickets, activity_log, license_assignments y ticket_comments. Escribir en `por_que` que el chequeo #10 de verificar-20260911-it-manager.sql exige lo contrario a propósito y no se puede usar para esto. 20260918000000 → tablas `rrhh_conceptos`, `rrhh_concepto_bases`, `rrhh_concepto_tramos`, `rrhh_concepto_escalas`, índice único `rrhh_conceptos_clave_vigente` y los 4 índices por concepto; y una fila INFORMATIVA aparte que reporte si esas cuatro tienen RLS habilitada y grant a service_role, porque hoy la migración no las pone (es H8, y conviene verlo en la misma salida). 20260927000000 → tablas `google_tenants` y `google_cuentas_esperadas`, índice `idx_google_cuentas_esperadas_empresa`, RLS habilitada y grant a service_role en las dos. 20261002000000 → columna `licenses.google_sku_id` e índice único `licenses_google_sku_por_empresa`. 20261023000001 → testigo NEGATIVO: la constraint `rrhh_ausencias_employee_id_fecha_tipo_key` NO existe (count 0).
- [ ] Grupo 2 — las 11 que sí tienen verificador. No copiar sus chequeos enteros: una sola fila por migración con el testigo más barato y más específico, y en `por_que` el nombre del verificador detallado al que ir si esa fila da FALLA. 20260910000000_multiempresa_cimientos → tabla `user_empresa_access` + `employees.empresa_id` NOT NULL (detalle en verificar-20260910-multiempresa.sql). 20260911000000 → los 6 índices `idx_<tabla>_empresa` + la vista `license_assignment_counts` con columna empresa_id (verificar-20260911-it-manager.sql). 20260911000002 y 20261011000000 comparten testigo y hay que decirlo: la 20261011 REEMPLAZÓ los cuerpos de `it_onboarding_confirmar` e `it_offboarding_confirmar`, así que el testigo vigente es el de la 20261011 → `pg_get_functiondef` de esas dos y de `reclamos_set_numero` sin `current_date` y con 'America/Tegucigalpa', más los defaults de `license_assignments.assigned_date` y `rrhh_movimientos.fecha` con 'America/Tegucigalpa' (verificar-20261011-fechas.sql). Para la 20260911000002 por separado: que esos cuerpos nombren `empresa_id` en sus inserts a `activity_log` y `license_assignments`. 20261012000000 → tabla `rrhh_pulse_rondas` + trigger `rrhh_pulse_rondas_corte_fijo`. 20261015000000 → tabla `rrhh_tramites` + función `rrhh_tramite_siguiente_numero`. 20261016000000 → función `rrhh_documentos_tramite_no_borrar()`. 20261017000000 → función `rrhh_ausencias_tramite_no_borrar()`. 20261018000000 → tabla `rrhh_notificaciones` + función `rrhh_notificaciones_purgar`. 20261022000000 → tabla `rrhh_casos` + índice único `rrhh_casos_codigo_hash_unico`. 20261023000000 → columna `rrhh_solicitudes.flujo` + constraint `rrhh_solicitudes_flujo_check`.
- [ ] Grupo 3 — las dos ya confirmadas (20261101000000 y 20261101000001), para que la salida sea el estado completo y no haya que acordarse de que esas dos van aparte: `empresa_id` NOT NULL en las seis tablas de ausencias, y count 0 de defaults en esas mismas seis.
- [ ] Grupo 4 — una fila fuera de la ventana, por H13 y por PENDIENTES.md:187: tabla `audit_log` existe, con su constraint de `modulo`. Es de 20260707_fase0 y es la casilla que lleva meses sin responder.
- [ ] Al final del archivo, filas INFORMATIVAS (esperado null): conteo de filas de `audit_log`, de `rrhh_plantillas_contrato` con `cuerpo` vacío (es H22, y se ve gratis acá), y `current_setting('TimeZone')`. No dicen OK ni FALLA; se leen.
- [ ] Escribir lib/operacion/verificador-estado.test.ts: un test estructural que lee supabase/migrations/ con readFileSync, **quita los comentarios `--` antes de buscar** (convención del repo: ver lib/rrhh/casos/migracion.test.ts:19), y exige que cada archivo de migración posterior al 2026-09-04 aparezca al menos una vez como `chequeo` en verificar-estado-base.sql. Así la mañana que alguien agregue la migración 63 sin su renglón, el test lo dice.
- [ ] Validar ese test con mutation testing deliberado: borrar a mano el renglón de 20260927000000 del verificador y confirmar que el test se pone rojo nombrando esa migración; después restaurarlo.

**Si sale mal.** Un testigo mal elegido da FALLA sobre una base sana y manda a alguien a re-correr una migración que ya estaba. Por eso la calibración contra el Docker es obligatoria antes de pegar nada en la nube. Riesgo bajo: el archivo es de solo lectura y no puede dañar la base aunque esté equivocado.

**Corrección del escéptico — rompe_la_tarea.** El verificador no puede responder la pregunta para la que existe. El plan lo arma como UNA sola sentencia (`with chequeos as (... union all ...)`) y autoriza explícitamente «`count(*)` sobre tablas». En Postgres los nombres de relación se resuelven en el análisis de la sentencia ENTERA, antes de ejecutar nada: si una sola de las tablas referenciadas no existe —que es justo el caso que se está investigando— la consulta aborta con `relation "x" does not exist` y no devuelve NINGUNA fila, ni siquiera las de information_schema que sí habrían funcionado. Quien lo pegue en el SQL Editor va a ver un error pelado en vez de 25 renglones. Casos concretos en los pasos del propio plan: `rrhh_carpetas_archivo` (>0), `rrhh_politicas` (clave='vacaciones.anticipacion_minima'), `rrhh_politicas` otra vez para las dos claves de desempeño, y las filas informativas de `audit_log` y `rrhh_plantillas_contrato`. Peor: la calibración contra Docker que el plan presenta como la red de seguridad NO puede detectarlo, porque en esa base están todas las tablas y la consulta corre perfecto.

*Qué hacer:* Todo testigo de existencia va por catálogos y nada más: information_schema.tables/columns, pg_class, pg_constraint, pg_indexes, pg_proc, pg_trigger. Ningún `count(*)` directo sobre una tabla cuya existencia es la pregunta. Los testigos que de verdad necesitan contar filas (siembra de rrhh_carpetas_archivo, claves de rrhh_politicas, audit_log, rrhh_plantillas_contrato) se sacan a un SEGUNDO archivo (`verificar-estado-base-datos.sql`) que se pega solo después de que el primero diga que esas tablas están; o, si se quiere una sola corrida, cada uno se envuelve en un `do $$ ... exception when undefined_table then ... end $$` o se accede con `to_regclass('public.x') is not null` + SQL dinámico. Agregar a la calibración una prueba que el Docker SÍ puede hacer: crear una base vacía con solo las migraciones hasta 2026-09-04 y comprobar que el verificador devuelve 25 renglones con FALLA, no un error.

**Corrección del escéptico — rompe_la_tarea.** Dos de los 25 testigos no distinguen «corrió» de «no corrió», que es lo único que el verificador tiene que decidir. El plan propone: 20261016000000 → función `rrhh_documentos_tramite_no_borrar()`, y 20261017000000 → función `rrhh_ausencias_tramite_no_borrar()`. Las dos funciones las crea YA `20261015000000_rrhh_tramites.sql` (líneas 403 y 423). 20261016 y 20261017 solo hacen `create or replace` del mismo nombre con otro cuerpo. Con el testigo propuesto, esas dos filas dicen OK en una base donde 20261016 y 20261017 nunca corrieron. Y la calibración contra Docker tampoco lo ve, porque ahí dan OK legítimamente.

*Qué hacer:* Testigo sobre el CUERPO, como el plan ya hace bien para 20261011000000. Para 20261016000000: `pg_get_functiondef` de `rrhh_documentos_tramite_no_borrar` contiene `constancia_sin_sueldo` (la versión de 20261015 no lo tiene). Para 20261017000000: `pg_get_functiondef` de `rrhh_ausencias_tramite_no_borrar` contiene `t.estado = 'aprobada'` (la de 20261015 dice `t.estado <> 'pendiente'`).


## Task E3: El registro único de qué corrió, con un guardián que no deja que se quede a medias

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] Crear docs/operacion/migraciones-corridas.md con UNA tabla y nada más: | Migración | Objeto testigo | Estado | Fecha | Quién | Commit | Cómo se comprobó |. `Estado` toma exactamente uno de tres valores: `corrió`, `falta`, `desconocido`. Una fila por cada .sql de supabase/migrations/ que no sea `verificar-*` ni `contar-*`: son 62.
- [ ] Sembrarlo con lo que YA está probado por escrito, sin inventar nada: las dos del 2026-11-01 van en `corrió` con fecha 2026-11-02 y commit f054108, citando PENDIENTES.md:1694-1700. Todas las demás posteriores al 2026-09-04 arrancan en `desconocido` hasta que E2 las responda. Las anteriores al 2026-09-04 arrancan en `corrió` solo si hay una línea en un .md que lo diga, y en `desconocido` si no.
- [ ] Escribir lib/operacion/registro-migraciones.test.ts, que es el guardián y lo que hace que esto no se pudra. Tres reglas: (a) cada .sql de supabase/migrations/ que no sea verificador tiene exactamente una fila en el registro; (b) ninguna fila dice `corrió` con Fecha, Quién o Commit vacío; (c) toda fila `corrió` nombra un commit de 7 caracteres hexadecimales. Leer el .md con readFileSync y quitar los comentarios antes de buscar, como el resto de los tests estructurales del repo.
- [ ] Validarlo con mutation testing: agregar una fila `corrió` con la fecha vacía y confirmar que el test se pone rojo nombrando esa migración; borrar la fila de 20261015000000 y confirmar que el test la reclama. Después restaurar.
- [ ] En las dos plantillas de verificación de los Incrementos 1 y 2, NO inventar la fecha ni el autor. Reemplazar las tres líneas en blanco por un puntero honesto: «Fecha/Quién/Commit: ver docs/operacion/migraciones-corridas.md — este documento es el guion de la prueba, no su registro». El registro de lo que sí se probó ya existe y es 2026-11-01-multiempresa-verificacion-resultado.md, que tiene las tres cosas llenas (líneas 3-5) y sirve de molde de cómo se escribe un resultado.
- [ ] Agregar al principio de PENDIENTES.md un enlace de una línea al registro, para que el archivo de 1835 líneas no sea el lugar donde se busca esto.

**Si sale mal.** Que alguien llene el registro de memoria en vez de con la salida del verificador, y quede un documento que dice `corrió` sobre algo que no corrió — peor que no tenerlo. La columna `Cómo se comprobó` existe para eso: si no dice «salida de verificar-estado-base.sql del <fecha>», la fila no vale.

**Corrección del escéptico — rompe_la_tarea.** El guardián de E3 se pone rojo el día que se mergea E4, y la comprobación que E3 ofrece deja de dar el número que dice. La regla (a) es «cada .sql de supabase/migrations/ que no sea verificador tiene exactamente una fila en el registro» y la comprobación es `ls supabase/migrations/*.sql | grep -v verificar- | grep -v contar- | wc -l` = 62. E4 crea `supabase/migrations/reverso-20261101000001_reponer_default_empresa.sql`, que no es `verificar-` ni `contar-`: a partir de ahí ese comando da 63 y `registro-migraciones.test.ts` reclama una fila de registro para un archivo que no es una migración. Es una tarea que rompe el test de otra.

*Qué hacer:* Definir «migración» por el mismo criterio que ya usa el repo en `scripts/pruebas/db.mjs` (`const CON_VERSION = /^(\d+)_.+\.sql$/`, el que hace que la CLI aplique solo esos archivos): una migración es un .sql cuyo nombre empieza con los 14 dígitos de versión y un guión bajo. Con eso `verificar-*`, `contar-*` y `reverso-*` quedan fuera solos, el conteo sigue dando 62 y el registro no reclama el reverso. Actualizar la comprobación a `ls supabase/migrations/*.sql | grep -cE '/[0-9]{8,14}_'`.


## Task E2: Correr el verificador en la nube y dejar escrito el resultado

`chico` · bloqueado por: un acceso · depende de E1, E3

**Pasos:**

- [ ] Entrar al SQL Editor del proyecto mssdtyludtbjdijexunr. Comprobé que el MCP de Supabase de esta cuenta NO alcanza ese proyecto (list_projects devuelve otros seis, de otra organización), así que esto lo hace una persona con acceso al panel: no hay forma de automatizarlo desde acá.
- [ ] Pegar verificar-estado-base.sql entero y ejecutarlo. Es de solo lectura; se puede correr las veces que haga falta.
- [ ] Copiar la salida completa a docs/operacion/migraciones-corridas.md, renglón por renglón, con la fecha, quién la corrió y el commit de main en ese momento.
- [ ] Por cada fila en FALLA: volver a correr ESA migración desde supabase/migrations/ (todas son idempotentes; las leí) y volver a correr el verificador hasta que quede en OK. No seguir de largo con una FALLA sin explicar.
- [ ] Caso especial 20260910000000_employees_estado_laboral: si la constraint existe pero `convalidated` es false, la migración corrió y lo que falta es limpiar filas. Eso NO se arregla re-corriendo la migración ni adivinando el estado correcto de nadie — anotarlo en el registro como pendiente y preguntarle a RRHH (ver lo_que_necesita_de_MPL).
- [ ] Caso especial 20260918000000 (nómina): si las cuatro tablas existen y la fila informativa dice que no tienen RLS ni grant, eso es H8 y queda anotado en el registro; no se arregla en este frente.
- [ ] Responder por fin la casilla de PENDIENTES.md:187 con lo que diga la fila de audit_log: marcarla [x] con fecha si la tabla está, o dejarla [ ] con la nota de que hay que correr 20260707_fase0 (que es `create table if not exists`, segura de re-correr).

**Si sale mal.** Re-correr una migración por una FALLA mal leída. El peligro real y único está en 20261101000000: su paso 6 REINSTALA el default de empresa_id y volvería a dejar que una consulta sin empresa escriba en MPL en silencio (PENDIENTES.md:1773-1782). Esa migración NO se re-corre nunca fuera de un rollback; si el verificador la marca, se para y se consulta antes de tocar nada.

**Corrección del escéptico — imprecision.** El caso especial de estado_laboral está contado a medias y deja la tarea sin cierre. El plan dice «Eso NO se arregla re-corriendo la migración ni adivinando el estado correcto de nadie», y el `sql_a_correr` repite «re-corrida no arregla una constraint que quedó NOT VALID». Es cierto que re-correrla sola no arregla nada, pero el propio archivo documenta el camino completo en su paso 4: «llevá esos valores a RRHH, decidí a qué estado va cada uno, hacé el `update` y volvé a correr esta migración — el paso 3 lo dejará validado». Tal como está escrito, la fila queda en el registro como pendiente para siempre, sin decir cómo se cierra.

*Qué hacer:* Escribir el ciclo entero: (1) el verificador marca `convalidated = false`; (2) se corre el select del paso 4 de la migración para sacar la lista de valores y personas; (3) RRHH decide; (4) se hace el `update`; (5) se vuelve a correr 20260910000000_employees_estado_laboral, que es idempotente y en el paso 3 agrega la constraint VALID; (6) se vuelve a correr el verificador y la fila pasa a OK. Con eso la fila del registro tiene un final.


## Task G3: Confirmar en producción que 20260918 corrió, y dejar la constancia escrita

`chico` · bloqueado por: un acceso · depende de G1

**Pasos:**

- [ ] Abrir el SQL Editor de Supabase del proyecto del portal (mssdtyludtbjdijexunr) con una cuenta que lo alcance — el MCP de Supabase de esta sesión NO llega a ese proyecto, así que esto lo hace una persona.
- [ ] Correr la sección (a) del verificador de G1 como consulta suelta: `select relname, relrowsecurity from pg_class where relname in ('rrhh_conceptos','rrhh_concepto_bases','rrhh_concepto_tramos','rrhh_concepto_escalas')`.
- [ ] Si devuelve menos de cuatro filas: correr primero supabase/migrations/20260918000000_nomina_catalogo_conceptos.sql entero, y recién después el de G1.
- [ ] Anotar en PENDIENTES.md, en el bloque de despliegue, una fila con Fecha / Quién / Commit / resultado para 20260918 y para 20261121. Es el formato que las plantillas de verificación de los Incrementos 1 y 2 dejaron en blanco; acá se llena.
- [ ] Marcar las casillas de la Task 1 del plan docs/superpowers/plans/2026-09-18-nomina-1-catalogo-y-motor.md (líneas 37, 152, 166, 176, 181), que están sin marcar aunque el código está mergeado desde septiembre.

**Si sale mal.** Correr 20260918 en producción si ya corrió es inocuo (todo es `create table if not exists` y `create index if not exists`). El riesgo es el contrario: dar por corrido lo que no corrió y planificar el Plan 2 sobre tablas inexistentes, que es cómo se llegó a este estado.

**Corrección del escéptico — imprecision.** La dependencia está invertida respecto de su propio texto y de `sql_a_correr`: `depende_de: ["G1"]`, pero el `porque` dice «Es la precondición de G1» y el SQL la numera ORDEN 0, antes de G1. La comprobación que de verdad desbloquea (`select relname, relrowsecurity from pg_class where relname in (...)`) no necesita absolutamente nada de G1.

*Qué hacer:* Partirla: G3a (comprobar en el SQL Editor si las cuatro tablas existen; correr 20260918 si no; `depende_de: []`, ORDEN 0) y G3b (correr el verificador de G1 y anotar las dos filas en PENDIENTES.md con Fecha/Quién/Commit; `depende_de: ["G1"]`). Así la precondición es verificable antes de que exista una línea de G1.


## Task H3: Confirmar que la Fase 0 corrió en la nube y que la auditoría de Reclamos está escribiendo de verdad

`chico` · bloqueado por: un acceso

**Pasos:**

- [ ] Escribir supabase/migrations/verificar-20261124-fase0-reclamos.sql con el molde de los once verificadores que ya existen (mirar supabase/migrations/verificar-20261022-casos.sql): comprobar que existen audit_log, tipo_endoso, adjuntos_temporales y usuarios; que portal_roles tiene la columna can_approve; que están las dos políticas de usuarios; y contar filas de audit_log con `modulo = 'reclamos'`, agrupadas por mes y por accion.
- [ ] Que una persona de MPL lo corra en el SQL Editor del proyecto mssdtyludtbjdijexunr y pegue la salida completa en PENDIENTES.md con Fecha / Quién / Commit, en la casilla de la línea 187 que lleva en blanco desde julio.
- [ ] Si audit_log NO existe: escribir una migración nueva e idempotente que la cree AL DÍA con la auditoría del 2026-08-20 — `enable row level security`, `revoke all ... from anon, authenticated`, `grant select, insert to service_role` — en vez de volver a correr el bloque de julio tal cual, que no lleva ninguna de las tres. Correrla antes de cualquier otra cosa de Reclamos. Lo mismo vale para tipo_endoso y adjuntos_temporales si sobreviven a la decisión H2.
- [ ] Si audit_log SÍ existe y tiene filas: anotar el conteo por mes. Un hueco de meses es un dato, no un detalle.
- [ ] Decidir y dejar escrito qué pasa con el error silencioso de logAudit. Propuesta a discutir en el PR: que un fallo de auditoría NO tumbe la acción (hoy es así y está bien), pero que deje de ser solo un console.error — como mínimo que el fallo se cuente y se vea en algún lado, porque hoy un error de auditoría es indistinguible de que no haya pasado nada.
- [ ] Probar el verificador contra el Postgres local en Docker (`npm run pruebas:db`) antes de pedir que se corra en la nube.

**Si sale mal.** Si se vuelve a correr el bloque de julio tal cual en vez de una versión corregida, audit_log queda sin RLS en producción. Hoy el revoke de default privileges del 2026-08-20 tapa el agujero práctico, pero se pierde la defensa en profundidad y se repite exactamente el patrón de H8.

**Corrección del escéptico — rompe_la_tarea.** El paso 6 dice 'Probar el verificador contra el Postgres local en Docker (`npm run pruebas:db`)' y el como_se_verifica dice que el .sql 'corre sin error contra el Postgres local'. `npm run pruebas:db` NO corre verificadores: scripts/pruebas/db.mjs lo dice en su encabezado, 'Los archivos de verificación que viven en la misma carpeta (verificar-*.sql, contar-*.sql) no tienen versión y se omiten', y scripts/pruebas/scripts-pruebas.test.ts:28 lo verifica con `expect(plan.some(p => /verificar|contar/.test(p.origen))).toBe(false)`. El comando existe pero no prueba lo que la tarea afirma.

*Qué hacer:* Cambiar el paso a dos comandos: `npm run pruebas:db` para levantar la pila, y después ejecutar el verificador a mano contra el contenedor (psql sobre el puerto 55321 del config de pruebas, o `docker exec` en el contenedor de la base, pasándole el archivo con -f). Y decir en el como_se_verifica cuál es la salida esperada en local, que por definición será 'existe' porque la migración de julio sí se aplica en el stack local: lo que importa es que el SQL no tenga errores de sintaxis, no que las tablas estén.


## Task E9: audit_log: confirmarla, que deje de tragarse el error, y que alguien la pueda leer

`mediano` · bloqueado por: nada · depende de E1

**Pasos:**

- [ ] Primero lo que no cuesta nada: la fila de audit_log ya está en el verificador de E1, así que la corrida de E2 responde si la tabla existe en la nube. Si no existe, se corre 20260707_fase0 (es `create table if not exists`, la leí: segura de re-correr) ANTES de tocar el código, porque hasta ese momento los diez llamadores están escribiendo contra una tabla que no está y el único rastro es un console.error en los logs de Vercel.
- [ ] Decidir qué hace logAudit cuando falla, y la respuesta no es «lanzar». Un insert de auditoría que falla no debe tumbar el reclamo que la persona acaba de presentar: perder el trámite es peor que perder el renglón. Pero tampoco puede seguir siendo invisible. Cambiar la firma de `Promise<void>` a `Promise<{ ok: true } | { ok: false; error: string }>` y que cada uno de los diez llamadores decida: en los que son el efecto principal (eliminar_adjunto, cambiar_estado) el fallo se devuelve a la interfaz; en los que acompañan a otra acción, se cuenta.
- [ ] Agregar el conteo visible: una métrica simple —cuántos renglones de auditoría fallaron desde que arrancó el proceso— expuesta en la pantalla de salud de E8. Es la diferencia entre un fallo que se descubre cuando alguien busca en la bitácora y uno que se ve el mismo día.
- [ ] Escribir lib/reclamos/audit.test.ts, que hoy no existe: que logAudit arma el renglón con los cinco campos (usuario_email, modulo='reclamos', accion, registro_ref, metadata), que un error de la base devuelve `ok:false` con el mensaje, que el llamador que debe cortar corta, y que el que no debe cortar no corta. Mockear el cliente de Supabase como hacen los demás tests del módulo.
- [ ] Escribir app/portales/admin/bitacora/page.tsx: la pantalla mínima que convierte audit_log en algo que se lee. Columnas: cuándo, quién, qué acción, sobre qué registro. Filtro por correo y por rango de fechas. Solo super admin, bajo /portales/admin, que ya tiene su layout y su guard. audit_log no tiene empresa_id y no está en TABLAS_CON_EMPRESA —lo comprobé—, así que el `.from()` directo no choca con el guardián estructural; dejarlo escrito en un comentario para que la próxima persona no se pregunte por qué no usa clienteConAmbito.
- [ ] Sobre `metadata`: es jsonb y los llamadores le meten `{ nombre, bytes }`, `{ sfId }` y mensajes de error. Puede traer nombres de archivo de un reclamo médico. La pantalla no lo muestra expandido por defecto: una columna que diga si hay metadata, y que se abra a pedido. Es la misma precaución que el módulo ya toma en otros lados.
- [ ] Responder PENDIENTES.md:187 con el resultado real, no con una suposición.

**Si sale mal.** Dos. Uno: hacer que logAudit lance y tumbar la presentación de un reclamo porque falló un renglón de bitácora — por eso la decisión es por llamador y no global. Dos: que la pantalla muestre metadata con nombres de archivo de expedientes médicos a quien no corresponda; va bajo super admin y con la metadata cerrada por defecto.

**Corrección del escéptico — rompe_la_tarea.** El paso 2 le miente al usuario. Dice: «en los que son el efecto principal (eliminar_adjunto, cambiar_estado) el fallo se devuelve a la interfaz». En los dos casos logAudit corre DESPUÉS de que el efecto ya se consumó: en `eliminarAdjunto` el archivo ya se borró de Storage (actions.ts:342) y la fila ya se borró (:345) antes del logAudit de la :348; en `cambiarEstado` el cambio ya está escrito antes del logAudit de la :203. Devolver `{ok:false}` o `{error}` ahí le dice a la persona que el borrado o el cambio de estado falló cuando sí ocurrió, y la invita a reintentar sobre algo que ya no existe. Contradice además el razonamiento de la propia tarea («perder el trámite es peor que perder el renglón»).

*Qué hacer:* Ninguno de los diez llamadores convierte un fallo de auditoría en un error de la acción. La firma cambia a `Promise<{ok:true}|{ok:false;error:string}>` como propone el plan, pero el resultado se usa para dos cosas: incrementar el contador que ve la pantalla de salud, y —donde la interfaz lo soporte— devolver un campo de aviso aparte del éxito (p. ej. `{ ok: true, avisoAuditoria: '...' }`), nunca un `error`. El test de audit.test.ts debe fijar exactamente eso: «un fallo de auditoría NO convierte la acción en error».

**Corrección del escéptico — imprecision.** Son nueve llamadores, no diez, y la comprobación que el plan propone es por eso insatisfacible. `grep -n 'await logAudit' lib/reclamos/actions.ts` devuelve exactamente 9 líneas: 136, 148, 159, 203, 225, 303, 348, 364, 379 — las mismas nueve que el plan enumera. El décimo acierto de `logAudit` en ese archivo es el `import` de la línea 6. El como_se_verifica dice «se cuenta a mano contra las 10», así que quien lo corra va a creer que le falta un llamador.

*Qué hacer:* Cambiar «diez llamadores» por «nueve llamadores» en el porqué, en la lista de archivos y en el como_se_verifica («se cuenta a mano contra las 9»).

**Corrección del escéptico — imprecision.** «Mockear el cliente de Supabase como hacen los demás tests del módulo» no tiene molde donde dice. Revisé los 16 `.test.ts` de lib/reclamos/: ninguno mockea `@/lib/supabase/server` ni `getSupabase`; son todos tests de funciones puras (estados, filtros, presentación, vigencia, schemas). Quien siga el paso va a buscar un ejemplo que no está.

*Qué hacer:* Apuntar al molde real, que sí existe en el repo: `lib/empresas/cliente.test.ts`, `lib/rrhh/solicitudes.test.ts` o `lib/rrhh/casos/bandeja.test.ts`, que son los que mockean el cliente de Supabase.

**Corrección del escéptico — imprecision.** El contador de fallos de auditoría, tal como se describe («cuántos renglones de auditoría fallaron desde que arrancó el proceso»), no va a servir en producción. El portal corre en Vercel: cada petición puede caer en una instancia distinta y las instancias se reciclan, así que una variable de módulo va a leer 0 casi siempre y nunca va a agregar lo que pasó en las otras. Es el mismo tipo de falla silenciosa que la tarea viene a cerrar.

*Qué hacer:* Si el número tiene que ser confiable, persistirlo (una fila contadora o un renglón propio en audit_log con `modulo='reclamos'` y una acción tipo `auditoria_fallida`), no una variable en memoria. Alternativa honesta y más barata: que la pantalla de salud no muestre un contador sino la última fecha de `audit_log` por módulo, que sí es una lectura real de la base.

**Corrección del escéptico — imprecision.** La tarea se declara `bloqueado_por: nada` y `depende_de: [E1]`, pero su primer paso y su último dependen de E2, que está bloqueada por acceso al panel. El paso 1 dice literalmente «la corrida de E2 responde si la tabla existe en la nube» y define lo que hay que hacer antes de tocar el código; el último paso es «responder PENDIENTES.md:187 con el resultado real, no con una suposición». Las dos cosas están bloqueadas y la tarea no lo dice.

*Qué hacer:* Partir E9: E9a (código) depende de E1 y no está bloqueada — firma de logAudit, audit.test.ts, pantalla de bitácora; E9b (confirmar audit_log en la nube y responder PENDIENTES.md:187) depende de E2 y hereda su `bloqueado_por: acceso`. Y aclarar que E9a se puede mergear antes de E9b solo porque 20260707_fase0 es `create table if not exists` y re-correrla es seguro.


## Task E4: El reverso del rollback: un archivo para pegar y un ROLLBACK.md en la raíz

`grande` · bloqueado por: nada

**Pasos:**

- [ ] Escribir supabase/migrations/reverso-20261101000001_reponer_default_empresa.sql: seis `alter table <tabla> alter column empresa_id set default (select id from rrhh_empresas where es_principal)` — con la forma exacta que use el paso 6 de 20261101000000, copiada de ahí, no reinventada — sobre rrhh_ausencias, rrhh_solicitudes, rrhh_incapacidades, rrhh_periodos_vacaciones, rrhh_comentarios y rrhh_avisos_enviados. Idempotente. La ventaja sobre volver a correr 20261101000000 entera es la que importa a las 11 de la noche: esto no hace backfill, no deshabilita triggers y no toma ACCESS EXCLUSIVE sobre seis tablas durante el rato en que producción ya anda mal.
- [ ] En la cabecera del archivo, en comentarios: que esto SOLO se corre dentro de un rollback, ANTES de revertir el deploy, y que cuando el código nuevo vuelva hay que correr el verificador, corregir lo que marquen los chequeos #4 y #5, y recién entonces 20261101000001 otra vez. Es el orden (a)(b)(c) de PENDIENTES.md:1715-1718, puesto donde se usa.
- [ ] Escribir ROLLBACK.md en la RAÍZ del repo, de una pantalla, sin prosa de contexto. Arriba de todo: «Antes de revertir el deploy de producción, pegá esto en el SQL Editor: supabase/migrations/reverso-20261101000001_reponer_default_empresa.sql». Después, en tres renglones, qué se rompe si no se hace: toda alta de vacaciones, ausencia, incapacidad, período, comentario y aviso falla con `null value in column "empresa_id" violates not-null constraint`. Después, el orden (a)(b)(c). Y al final, el punto de corte que E5 establece: desde qué deployment en adelante el rollback es seguro.
- [ ] Escribir lib/operacion/reversos.test.ts: por cada migración de supabase/migrations/ (sin comentarios), si su SQL contiene `set not null`, `drop column`, `drop constraint`, `drop table`, `drop index` o `drop view`, exigir que exista un `reverso-<nombre>.sql` hermano **o** una línea `-- SIN REVERSO:` con un motivo escrito de más de 20 caracteres. Las 62 migraciones de hoy se cierran con la línea de motivo donde corresponda; la regla rige de acá en adelante. Es la regla de vuelta atrás de H15(b), puesta como test y no como costumbre.
- [ ] Validar ese test con mutation testing: agregar un archivo de prueba con un `drop column` y sin reverso ni motivo, confirmar que el test lo nombra, y borrarlo.
- [ ] En PENDIENTES.md:1704-1721 dejar el aviso donde está —es historia y sirve— pero agregarle la primera línea: «El procedimiento vive en ROLLBACK.md, en la raíz. Esto es el registro de por qué».

**Si sale mal.** Que el reverso escriba un default distinto al que ponía 20261101000000 y las filas de la ventana queden atribuidas a otra empresa. Por eso el paso 1 dice copiar la expresión de esa migración, no escribirla de nuevo, y la prueba contra Docker comprueba la empresa de la fila resultante, no solo que el insert pase.

**Corrección del escéptico — rompe_la_tarea.** El SQL del reverso, tal como está escrito en el paso 1, no corre. El paso dice textualmente: seis `alter table <tabla> alter column empresa_id set default (select id from rrhh_empresas where es_principal)`. La migración que dice copiar advierte lo contrario en sus líneas 249-253: «Postgres NO admite una subconsulta en un DEFAULT ("cannot use subquery in DEFAULT expression"), así que el default tiene que ser un literal». El paso se contradice a sí mismo (manda copiar la forma exacta y a la vez escribe la forma que no existe), y el error aparecería a las 11 de la noche, con producción ya caída, que es el único momento en que ese archivo se usa.

*Qué hacer:* Copiar literalmente el bloque de 20261101000000_rrhh_ausencias_empresa.sql líneas 259-282: un `do $$ declare v_principal uuid; v_tabla text; begin select id into v_principal from rrhh_empresas where es_principal order by nombre limit 1; if v_principal is null then raise exception ...; end if; foreach v_tabla in array array[...] loop execute format('alter table %I alter column empresa_id set default %L', v_tabla, v_principal); end loop; end $$;`. Conservar el `order by nombre limit 1` (sin él, con más de una empresa marcada principal el reverso puede elegir otra que la migración original) y el `raise exception` cuando no hay principal.

**Corrección del escéptico — rompe_la_tarea.** El test de reversos no puede encontrar su propia válvula de escape. El paso dice: leer cada migración «(sin comentarios)» y exigir un `reverso-<nombre>.sql` hermano «o una línea `-- SIN REVERSO:` con un motivo». Si se quitan los comentarios antes de buscar —que hace falta, porque las cabeceras de estas migraciones discuten DDL en prosa (la de 20260911000001 habla de `drop column licenses.company` en su encabezado)—, la línea `-- SIN REVERSO:` desaparece junto con todo lo demás y ninguna migración puede cumplir la regla por esa vía. Además el tamaño está subestimado: hoy son 18 de las 62 migraciones las que contienen `set not null`, `drop column`, `drop constraint`, `drop table`, `drop index` o `drop view` (20260824000000, 20260824000001, 20260825000000, 20260903000002, 20260903000003, 20260903000004, 20260909000000, 20260910000000_employees_estado_laboral, 20260910000000_multiempresa_cimientos, 20260911000000, 20260911000001, 20261012000000, 20261015000000, 20261018000000, 20261022000000, 20261023000000, 20261023000001, 20261101000000), o sea 18 archivos históricos a editar, no «donde corresponda».

*Qué hacer:* Dos textos, no uno: detectar la DDL sobre el fuente SIN comentarios, y buscar el marcador `-- SIN REVERSO:` sobre el fuente CRUDO. Escribirlo así en el paso para que no se implemente al revés. Y declarar en la tarea que son 18 archivos los que hay que cerrar con su línea de motivo, lo que probablemente la mueve de «mediano» a «grande» o pide partirla en dos (el test + el reverso de 20261101000001 primero; el cierre de las 18 después).


## Task Z11: El reverso de la trampa gemela: 20260911000001, IT Manager

`mediano` · bloqueado por: código

**Pasos:**

- [ ] Escribir el reverso que repone los seis DEFAULT y la columna.
- [ ] Nombrarla en ROLLBACK.md junto a la de ausencias, con el deployment más viejo seguro de cada una.


## Task A6: Lo que la reescritura NO borra: las páginas de los PR, Vercel, el gc de GitHub y los clones sueltos

`mediano` · bloqueado por: un acceso · depende de A5

**Pasos:**

- [ ] PRIMERO, antes que nada: averiguar si el repo de entrega mpl-reclamos-handoff llegó a construirse y a entregarse a un desarrollador externo. El plan 2026-09-04-entrega-reclamos-dev-externo.md:42-43 lo describe en C:/Users/IT/mpl-reclamos-handoff. Si se armó de esta historia y salió de la empresa, los datos salieron de la empresa, y eso cambia el cuadro legal entero. Esta pregunta va antes de cualquier otra cosa de esta tarea.
- [ ] Abrir un ticket con GitHub Support pidiendo que corran `gc` sobre soportetecnicompl/Portal-AppsMPL, diciendo que es una eliminación de datos personales y nombrando los tres commits (06d5ca7, b087278, 2cc5c89) y los tres PR (#20, #21, #32). Guardar el número de ticket y la respuesta literal.
- [ ] Preguntar en el mismo ticket, explícitamente, qué pasa con los diffs que la API y las páginas de los PR siguen sirviendo. Si la respuesta es que no se pueden quitar sin recrear el repositorio, eso se escribe tal cual en PENDIENTES.md: es un hecho con el que hay que convivir o una decisión mayor que tomar, pero no se tapa.
- [ ] Vercel: borrar los deployments anteriores al 2026-09-06 (o todos salvo el de producción vigente). Vercel guarda el fuente de cada deployment y se lee del tablero; vercel.json confirma que el proyecto despliega de este repo.
- [ ] Buscar y borrar los clones y worktrees sueltos de las dos máquinas: C:\Users\IT\wt-permisos-verif (2026-10-22-vacaciones-permisos-guiado.md:248), C:/Users/IT/mpl-reclamos-build y C:/Users/IT/mpl-reclamos-handoff (2026-09-04:42-43), y cualquier worktree que los planes de octubre dejaron fuera de OneDrive.
- [ ] Destruir el mirror de vuelta atrás de A4 en la fecha anotada, y registrarlo.
- [ ] Anotar todo en PENDIENTES.md con fecha, quién y resultado — que es exactamente lo que las plantillas de verificación de los Incrementos 1 y 2 nunca recibieron (H20).

**Si sale mal.** Dar el frente por cerrado con los diffs de los PR todavía sirviendo los datos. Mitiga: el comando (c) de la verificación es la prueba, y mientras dé distinto de 0 el frente no está cerrado, por más que el force-push haya salido bien.

**Corrección del escéptico — imprecision.** La pregunta del paso 1 (si mpl-reclamos-handoff se construyo y se entrego a un desarrollador externo) esta puesta como primer paso de una tarea que depende de A5, es decir después del force-push. El propio plan dice que esa respuesta «cambia el cuadro legal completo y el orden de todo el plan maestro».

*Qué hacer:* Sacar esa pregunta de A6 y ponerla como precondicion de A4 (junto a la ventana que hay que pedirle a Marcelo), con su propio renglon en lo_que_necesita_de_MPL y marcada bloqueado_por: decision_de_MPL. Si la respuesta es que se entrego, hay que replanificar el frente antes de tocar nada, no despues.


## Task E5: Vercel: borrar los deployments a los que el rollback no debe poder llegar

`chico` · bloqueado por: un acceso · depende de E4

**Pasos:**

- [ ] Entrar al panel de Vercel del proyecto del portal con la cuenta dueña. Desde esta sesión no se puede: el informe del 2026-11-17 registró 403, y no tengo forma de abrirlo.
- [ ] Listar los deployments de producción y ubicar el del merge f054108 (el del 2026-11-02, el que dejó el código que sí escribe empresa_id). Todo lo anterior a ese es terreno peligroso: revertir ahí rompe toda alta de las seis tablas.
- [ ] Antes de borrar nada, confirmar que no se pierde nada útil: un rollback a cualquiera de esos deployments rompería igual, así que su valor como destino de rollback es cero. Lo único que se pierde es el historial de artefactos, que no es un respaldo de nada (el código está en git).
- [ ] Borrar los deployments de producción anteriores a f054108. Dejar los posteriores, que son los destinos seguros.
- [ ] Anotar en ROLLBACK.md y en el registro: fecha del corte, cuál es el deployment más viejo que queda, y que desde ahí hacia adelante el rollback no necesita SQL previo. Es el dato que hace que el procedimiento (a)(b)(c) solo haga falta si alguien restaura un deployment desde fuera del panel.
- [ ] Mientras se está ahí: en Settings → Environment Variables, exportar la lista de nombres configurados en Production (NO los valores) y guardarla para E8. Es el insumo que convierte la pantalla de salud en algo que se puede comparar antes de desplegarla.

**Si sale mal.** Borrar de más y quedarse sin ningún destino de rollback. Por eso el corte es exactamente f054108 y no 'los viejos': hay que confirmar el commit del deployment antes de borrar, no la fecha aproximada. Si no se puede identificar con certeza cuál es, se para y se deja el ROLLBACK.md como única defensa hasta que se pueda.


## Task E8: Las 23 variables de entorno y una pantalla que diga cuáles faltan

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] Escribir lib/operacion/variables.ts con el catálogo de las 23, cada una con: nombre, quién la lee (archivo real), si la pone una persona o la plataforma, qué se rompe si falta, y si su ausencia es fatal o degrada. Las 23 son las que grepeé: ACCESO_PRUEBAS, AUTH_DOMINIOS_PERMITIDOS, AUTH_SECRET, CONSULTAR_POLIZAS_URL, CORREO_REMITENTE, CRON_SECRET, GOOGLE_SA_EMAIL, GOOGLE_SA_PRIVATE_KEY, IT_MANAGER_WEBHOOK_TOKEN, IT_MANAGER_WEBHOOK_URL, N8N_WEBHOOK_SECRET, NEXTAUTH_URL, NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, NEXT_PUBLIC_SUPABASE_URL, NODE_ENV, RECLAMO_GM_WEBHOOK_URL, RESEND_API_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_URL, VERCEL, VERCEL_ENV, VERCEL_PROJECT_PRODUCTION_URL.
- [ ] Agregar al catálogo las DOS que ningún grep encuentra porque las lee NextAuth y no nuestro código: AUTH_GOOGLE_ID y AUTH_GOOGLE_SECRET. Sin ellas no entra nadie, y precisamente por eso no pueden faltar del catálogo. Marcar en el catálogo que NODE_ENV, VERCEL y VERCEL_ENV las pone la plataforma: nunca se reportan como faltantes. Quedan 22 que pone una persona.
- [ ] Leer cada variable en el catálogo **nombrándola literalmente** —`process.env.CRON_SECRET`, no `process.env[nombre]`— porque Next solo inlinea las que ve escritas. lib/correo.ts:43-48 ya tiene el comentario que explica esto; no es un detalle de estilo, es la diferencia entre que la pantalla funcione y que diga que falta todo.
- [ ] Escribir lib/operacion/variables.test.ts, el guardián que impide que el catálogo se atrase: grepea `process\.env\.[A-Z0-9_]+` sobre app, lib, components, auth.ts, proxy.ts y next.config.ts (quitando comentarios y descartando archivos `.test.`), y exige que cada nombre encontrado esté en el catálogo Y en .env.example. Que las dos de NextAuth estén en el catálogo aunque el grep no las vea va como caso declarado a mano, con su motivo escrito.
- [ ] Validarlo con mutation testing: agregar en un archivo de producción una lectura de `process.env.INVENTADA_PARA_PROBAR`, confirmar que el test la reclama nombrándola, y quitarla.
- [ ] Reescribir .env.example para que documente las 22 que pone una persona, cada una con una línea de qué pasa si falta. Hoy tiene 302 bytes y dos variables. Las 8 que no están documentadas en ningún archivo —ACCESO_PRUEBAS, AUTH_DOMINIOS_PERMITIDOS, CRON_SECRET, SUPABASE_URL, VERCEL_PROJECT_PRODUCTION_URL, NODE_ENV, VERCEL y VERCEL_ENV— entran acá. Quitar N8N_API_KEY de .env.local.example o marcarla como «solo para los scripts de legado-miniportal, el portal no la lee», que es la verdad.
- [ ] Escribir app/portales/admin/salud/page.tsx: una tabla con una fila por variable del catálogo, columna «configurada» (sí/no) y columna «qué se rompe si falta». **Nunca mostrar el valor, ni un prefijo, ni la longitud** — son llaves de servicio y una pantalla que muestra ocho caracteres de una service role key es una fuga. Va bajo /portales/admin, que ya es el área de super admin (hoy tiene empresas, usuarios y roles).
- [ ] Agregar a la misma pantalla las dos cosas que hoy solo se ven en el cuerpo de una respuesta que nadie lee: si RESEND_API_KEY falta, decirlo con las palabras «el correo está deshabilitado: nadie recibe avisos»; si falta CRON_SECRET, decir «los dos cron de vercel.json devuelven 503 todos los días» y nombrar las dos rutas.

**Si sale mal.** Que la pantalla muestre valores. Es una pantalla que lista exactamente dónde están las llaves del sistema: SUPABASE_SERVICE_ROLE_KEY, AUTH_SECRET, GOOGLE_SA_PRIVATE_KEY, N8N_WEBHOOK_SECRET, CRON_SECRET. Solo sí/no. El otro riesgo es leer con `process.env[nombre]` en un bucle: compila, pasa los tests en Node, y en el build de Next reporta que faltan todas.

**Corrección del escéptico — imprecision.** La tarea se contradice sobre NODE_ENV, VERCEL y VERCEL_ENV, y el guardián no cubre el mismo conjunto de archivos que su propia comprobación. El paso 2 dice que las pone la plataforma y «nunca se reportan como faltantes»; el paso 6 las mete entre «las 8 que no están documentadas en ningún archivo» que «entran acá», en el mismo .env.example que según ese paso documenta «las 22 que pone una persona». No puede ser las dos cosas. Además el test (paso 4) grepea `app, lib, components, auth.ts, proxy.ts, next.config.ts` y la comprobación del como_se_verifica grepea eso MÁS `scripts` y `apps`: hoy no rompe nada (las 23 tienen lector dentro del conjunto chico), pero el primer día que una variable se lea solo desde scripts/, el comando dirá 24 y el test seguirá en verde.

*Qué hacer:* Decidir una sola regla y escribirla: el catálogo lleva las 25 (23 grepeadas + AUTH_GOOGLE_ID + AUTH_GOOGLE_SECRET) con un campo `origen: 'persona' | 'plataforma'`; .env.example documenta solo las de origen persona (22) y el test exige presencia en .env.example SOLO para esas. Poner NODE_ENV en un archivo .env además es contraproducente: Next lo fija él y avisa. Y unificar los directorios: que el test y la comprobación grepeen exactamente la misma lista (incluyendo scripts y apps, o ninguno de los dos).


## Task Z6: Poner en Vercel las variables que faltan, empezando por CRON_SECRET

`chico` · bloqueado por: un acceso

**Pasos:**

- [ ] Comparar la lista configurada en Production contra el catálogo de las 23 variables.
- [ ] Poner las que falten.


## Task E6: El respaldo: que exista una copia de la base fuera de Supabase

`mediano` · bloqueado por: decisión de MPL

**Pasos:**

- [ ] Primero el dato que falta: entrar al panel de Supabase del proyecto mssdtyludtbjdijexunr y anotar en qué plan está y qué respaldo incluye hoy. No lo puedo ver desde acá (el MCP no alcanza ese proyecto) y no lo voy a suponer: el plan y el precio del complemento de PITR los dice el panel, y cambian. Ese dato decide si hace falta subir de plan o no (ver decisiones_abiertas).
- [ ] Independiente de esa decisión, escribir scripts/operacion/respaldo.mjs: un `pg_dump` con formato custom (`-Fc`) de la base de producción, nombre con fecha, y comprobación de que el archivo resultante no está vacío y se puede listar con `pg_restore -l`. Un dump que no se probó no es un respaldo. La cadena de conexión sale de una variable de entorno, nunca del repo.
- [ ] Decidir el destino con MPL y escribirlo en docs/operacion/respaldo.md: tiene que ser un lugar que no sea la misma cuenta de Supabase (si se pierde la cuenta, se pierden las dos cosas) y que no sea la laptop de una sola persona — el certificado de Salesforce de H14 ya enseñó cómo termina eso. Google Drive de la empresa es lo más probable dado que ya usan Google Workspace, pero lo decide MPL.
- [ ] Decidir la frecuencia y quién lo corre. Con el volumen de hoy (unas 15 personas, tablas chicas) un dump diario es barato. Si no hay dónde programarlo, un dump a mano antes de CADA sesión de migraciones es el mínimo irrenunciable, y eso sí se puede exigir desde el repo: agregarlo como primer paso del procedimiento de despliegue.
- [ ] Escribir docs/operacion/respaldo.md con las tres cosas que alguien va a necesitar en el peor momento: cómo se hace el dump, dónde está el último, y **cómo se restaura** paso a paso. La restauración hay que haberla hecho una vez contra el Docker local antes de escribirla; un procedimiento de restauración no probado es una suposición.
- [ ] Agregar al procedimiento de despliegue (ROLLBACK.md y docs/operacion/respaldo.md) la regla: no se pega una migración en el SQL Editor de producción sin un dump del día. Es la regla que vuelve innecesario adivinar si una migración se puede deshacer.

**Si sale mal.** Que el dump con datos reales termine en un lugar sin control de acceso, o quede olvidado en el Docker de pruebas que docs/pruebas-local.md dice que escucha en todas las interfaces de la máquina. El repo ya se impuso la regla de no mezclar datos reales con pruebas (es lo que H10 y H11 dicen que se incumplió dos veces); acá se cumple o el respaldo se vuelve una fuga.

**Corrección del escéptico — imprecision.** El viaje de ida y vuelta del respaldo cruza versiones mayores de Postgres y por eso el como_se_verifica puede no correr. `supabase/config.toml:18` fija el stack local en `major_version = 15`, mientras que los seis proyectos que esta cuenta sí alcanza en la misma organización corren Postgres 17. Si el proyecto del portal también está en 17 (dato que hay que leer del panel), un dump `-Fc` tomado con un cliente 17 no se restaura en un servidor 15: `pg_restore -d postgresql://...:55322/postgres --clean --if-exists <archivo>` falla, y con él la prueba que el plan llama «la que de verdad cuenta».

*Qué hacer:* Agregar al paso de panel de E6 la lectura de la versión mayor del proyecto, y una precondición explícita: subir `supabase/config.toml` (o el config generado por scripts/pruebas/db.mjs) al mismo major que producción antes de intentar la restauración, y fijar la versión del cliente de pg_dump/pg_restore igual que se fija `CLI_SUPABASE = 'supabase@2.121.0'` en scripts/pruebas/comun.mjs:22. Sin eso, ni la verificación de E6 ni el ensayo de E7 arrancan.


## Task E7: El entorno de ensayo: un dump anonimizado sobre el Docker que ya existe

`grande` · bloqueado por: nada · depende de E6

**Pasos:**

- [ ] Antes de escribir nada, dejar escrita la comparación de las tres opciones en docs/operacion/ensayo.md, porque la decisión la toma MPL y tiene que poder leerla: (1) **Rama de Supabase (Branching)** — es lo más parecido a producción y lo más caro: requiere plan de pago y que el proyecto esté atado a un repo de GitHub, que hoy no lo está (no hay .github, nunca lo hubo). Trabajo: medio día de configuración si el plan ya lo permite. Costo: el del plan, hay que mirarlo en el panel. (2) **Proyecto de staging aparte** — un segundo proyecto de Supabase al que se le aplican las 62 migraciones y se le carga un dump anonimizado. Trabajo: un día. Costo: el de un proyecto más; el Free alcanza para el volumen de hoy pero se pausa por inactividad, lo que es un problema justo el día que lo necesitás. Ventaja sobre (1): no necesita atar nada a GitHub. (3) **Dump anonimizado sobre el Docker que ya existe** — cero costo, cero servicios nuevos, y aprovecha scripts/pruebas/db.mjs que ya levanta la pila y aplica las migraciones. Trabajo: uno o dos días, casi todo en escribir bien la anonimización. Desventaja: no prueba nada de la plataforma Supabase (PostgREST, Storage, los grants de service_role en la nube). **Recomiendo la (3)**, y que la (2) se evalúe recién si alguna vez hace falta probar algo del lado de PostgREST o Storage.
- [ ] Escribir scripts/operacion/anonimizar.sql: un script que corre SOBRE EL DOCKER, nunca sobre producción, y reemplaza todo dato personal por uno falso con la misma forma. Mínimo: `employees` (nombre, apellido, correo, teléfono, identidad), `rrhh_expediente` (identidad, RTN, IHSS, RAP, fecha de nacimiento, dirección, contacto de emergencia), `portal_users` (correo), `rrhh_casos` (descripción y codigo_hash — es la tabla de quejas y acoso), `rrhh_caso_mensajes`, `rrhh_caso_involucrados` (nombre_libre), `audit_log` (usuario_email y metadata), y los contratos con salario de `rrhh_contratos_documento`. La regla: conservar longitudes, formatos y cardinalidades; no conservar ni una cadena de texto libre escrita por una persona.
- [ ] Escribir el guardián de la anonimización, que es lo que la hace confiable: un chequeo final en el mismo script que cuenta cuántas filas quedan con un correo que no termine en `.local` o `.prueba`, cuántas con una identidad que no sea de la forma falsa, etc., y **aborta** si alguno no da cero. Sin ese corte, el script es una lista de buenas intenciones.
- [ ] Escribir scripts/operacion/ensayo.mjs, que encadena: levantar el Docker (reusa scripts/pruebas/db.mjs), restaurar el dump de E6, correr anonimizar.sql, abortar si el guardián falla, y dejar la base lista. Que se niegue a correr si la URL de destino no es local, exactamente como hace scripts/pruebas/comun.mjs con `esUrlLocal` y como hace lib/auth/acceso-pruebas.ts con sus cuatro condiciones.
- [ ] Escribir en docs/operacion/ensayo.md el procedimiento de uso: ensayar una migración nueva acá ANTES de pegarla en producción, y correr después verificar-estado-base.sql sobre el ensayo para comprobar que el testigo de la migración nueva aparece. Es el ciclo completo: ensayo, verificador, producción, registro.
- [ ] Dejar escrito, con el mismo énfasis que docs/pruebas-local.md:52-70, que esta base contiene datos de producción hasta que el anonimizador termina, que la pila de Docker escucha en todas las interfaces de la máquina, y que al terminar se corre `npm run pruebas:db:parar`, que borra los volúmenes.

**Si sale mal.** Es la tarea con más riesgo del frente: mueve datos reales de personas a una máquina de desarrollo. Si el anonimizador se queda corto o el script se interrumpe antes de correr, queda una base con nombres, identidades hondureñas, salarios y reportes de acoso de gente real, en un Postgres que escucha en la red local con la clave postgres/postgres. El guardián que aborta y el `esUrlLocal` no son adornos: son lo que separa esta tarea de repetir H10 y H11 por tercera vez.

**Corrección del escéptico — rompe_la_tarea.** Los nombres de columna del anonimizador están inventados en español cuando las tablas viejas están en inglés, y por eso la verificación de la tarea no es ejecutable. `employees` tiene `email`, `first_name` y `last_name` (20240101000000_init.sql:7-21) — no `correo`, `nombre` ni `apellido` —, y `identidad` no está en employees sino en `rrhh_expediente` (20260822000000_rrhh_expediente.sql:36). `portal_users` tiene `email` y `full_name` (20240110000000_portal_users.sql:2-10), no `correo`. El comando del como_se_verifica, `psql ... -c "select count(*) from employees where correo not like '%.local'"`, falla con `ERROR: column "correo" does not exist`, y el guardián que aborta —la pieza de la que el plan dice que depende no repetir H10 y H11— se cae por el mismo motivo o, peor, se escribe sobre columnas que no existen y nunca comprueba nada.

*Qué hacer:* Reescribir la lista con los nombres reales, leídos del SQL: employees → `email`, `first_name`, `last_name`, `telefono_trabajo`, `extension`, `id_usuario`, `notes`; rrhh_expediente → `identidad`, `rtn`, `num_ihss`, `num_rap`, `fecha_nacimiento`, `direccion`, `telefono_personal`, los tres `contacto_emergencia_*`, `banco`, `cuenta_bancaria`; portal_users → `email`, `full_name`. Y el chequeo del guardián pasa a `select count(*) from employees where email not like '%@prueba.local'` (el seed usa `@prueba.local`, ver docs/pruebas-local.md y USUARIOS_PRUEBA en lib/auth/acceso-pruebas.ts).

**Corrección del escéptico — rompe_la_tarea.** La lista de anonimización deja afuera el módulo con los datos más sensibles del portal, que es justo el que el propio plan describe en E9 como «diagnósticos y pólizas de personas reales». No aparecen `reclamos` ni `reclamo_notas` (20260720000000_reclamos_incremento1.sql:27 y :53), ni `reclamo_adjuntos` (20260729000000:13), ni `reclamo_busquedas` (:31). Tampoco `rrhh_casos.resolucion` (20261022000000:95, texto libre sobre un caso de acoso), ni `rrhh_caso_documentos` (:228, nombres de archivo), ni `rrhh_documentos` (nombres de archivo de expedientes). Como el guardián solo aborta por lo que declara, un anonimizador con esta lista termina «en verde» dejando diagnósticos médicos y resoluciones de casos de acoso en claro, en un Postgres con clave postgres/postgres escuchando en toda la red local.

*Qué hacer:* Agregar a anonimizar.sql y a su guardián: `reclamos` (descripción y todo campo de texto libre), `reclamo_notas.contenido`, `reclamo_adjuntos.nombre_original`, `reclamo_busquedas`, `rrhh_casos.resolucion`, `rrhh_caso_documentos` (nombre de archivo) y `rrhh_documentos` (nombre de archivo). Y cerrar el hueco de raíz: que el guardián haga un barrido de `information_schema.columns` por tipo text/jsonb sobre las tablas no declaradas y ABORTE si aparece una columna de texto libre que nadie listó, en vez de confiar en que la lista esté completa.


## Task E10: El reverso y el aviso de rollback de IT Manager: la otra mitad de H6, que el plan no vio

`mediano` · bloqueado por: código


## Task E11: Qué pasa con las 36 filas del registro que nadie puede responder

`mediano` · bloqueado por: código


## Task E12: Poner en Vercel las variables que faltan: nadie cierra el 503 diario

`mediano` · bloqueado por: código


---

# Etapa 7 — Las fugas que se cierran esta semana


## Task B1: H2: el contrato impreso deja de salir por URL desde otra empresa

`chico` · bloqueado por: nada

**Pasos:**

- [ ] Leer el precedente antes de escribir nada: lib/rrhh/contratos-documento-actions.ts:154-157 (firmarContrato resuelve al dueno con clienteConAmbito(ámbito).tabla('employees',...).eq('id', dueno) y responde 'El colaborador del contrato no esta en el padron'). Ese es el patron que se copia, no se inventa uno nuevo.
- [ ] Decision de diseno, ya tomada: NO hace falta un patron reusable nuevo. Ya existe lib/rrhh/empresa-del-colaborador.ts (empresaDelColaborador(db, employeeId)), que lee employees con el cliente con ámbito y devuelve { ok:false, error:'Ese colaborador no existe o esta fuera de tu ámbito' }. Vive fuera de un archivo 'use server' a proposito. Reusarlo es una linea y suma un tercer consumidor al helper que ya usan solicitudes-actions, incapacidades-actions y guiadas-actions.
- [ ] En lib/rrhh/contratos-documento-server.ts cambiar la firma de getContratoDocumento (:213) a (ambito: Ámbito, alcance: Alcance, puedeVerCompensacion: boolean, contratoId: string). Ámbito va PRIMERO, igual que getDatosDelContrato (:105) y getVistaPreviaContrato (:193) en este mismo archivo: no hay que inventar un orden.
- [ ] Dentro de getContratoDocumento, después de resolver el dueno (:233-236) y ANTES de devolver el documento, agregar: const enAmbito = await empresaDelColaborador(clienteConAmbito(ámbito), dueno); if (!enAmbito.ok) return null. Devolver null y no un error: la ruta hace notFound, y el comentario que ya esta en la pagina (:29-30) explica por que 'no existe' y 'existe y no podes verlo' tienen que verse igual.
- [ ] Agregar al docstring de la funcion el porque, con la misma voz del archivo: el cuerpo es compensacion Y es de una empresa; el alcance recorta de que PERSONAS y el ámbito de que EMPRESAS, y un rol de alcance 'todos' pasa el primero con el id de cualquiera.
- [ ] En app/portales/rrhh/contratos/[id]/imprimir/page.tsx:26 destructurar también ámbito y pasarlo en la llamada de :28. Actualizar el bloque de comentario de :17-21, que hoy dice que la funcion exige 'alcance Y compensacion', para que diga ámbito, alcance y compensacion.
- [ ] En app/portales/rrhh/colaboradores/[id]/page.tsx:80 pasar ámbito a getContratoDocumento. Ahi ya esta en el scope (:27) y getVistaPreviaContrato de la linea siguiente ya lo recibe, así que no hay cambio de guard.
- [ ] NO tocar getContratosDocumentoDe (:242) ni getContratosPendientesDeFirma (:278) en esta tarea, y dejarlo DICHO en el cuerpo del PR: la segunda recibe siempre el employeeId de la propia sesion (lib/rrhh/pendientes-server.ts:37, dentro de getMisPendientes), y la primera no tiene ni un llamador en todo el repo (comprobado: grep -rn getContratosDocumentoDe devuelve solo su declaracion). Mezclar la limpieza de código muerto con el arreglo de una fuga hace el PR irrevisable.
- [ ] Crear lib/rrhh/contratos-documento-server.test.ts. El repo no tiene doble de Supabase para este archivo, así que el test es de comportamiento con el doble que filtra de verdad, copiado de lib/rrhh/saldo-server.test.ts:17-55 (una clase Consulta que aplica eq/in de verdad). Tres casos: (1) con ambitoUna(A) y alcanceTodos(), un contrato cuyo dueno es de la empresa B devuelve null; (2) mismo caso pero dueno de A devuelve el documento; (3) con ambitoVarias([A,B]) el de B SI sale, porque el consolidado es una lista explicita de empresas que la persona si tiene.
- [ ] Agregar un cuarto test estructural en el mismo archivo, al molde de lib/rrhh/contratos-documento-actions.test.ts:20-40 (readFileSync + funcion código() que quita comentarios antes de buscar, como manda la convencion del repo): leer app/portales/rrhh/contratos/[id]/imprimir/page.tsx y afirmar que el código (sin comentarios) contiene 'ámbito' en la llamada a getContratoDocumento. Ese test es el que impide que alguien vuelva a destructurar solo { perms, alcance }.
- [ ] Mutation testing deliberado antes de abrir el PR, como manda la convencion: borrar a mano la linea del enAmbito y comprobar que el caso (1) falla; volver a ponerla. Después quitar 'ámbito' de la llamada de la pagina y comprobar que el cuarto test falla.

**Si sale mal.** Una consulta de mas por impresion de contrato (una lectura de una columna de employees por un id exacto): irrelevante, es una pagina que se abre a mano. El riesgo real es el opuesto: si el enAmbito se pone ANTES de la comprobacion de compensacion, un rol sin canSeeCompensation empieza a pagar una lectura que hoy se ahorra; el orden actual (compensacion primero, :219) tiene que quedar igual.


## Task B5: H17: paginar getSaldosDelPadron y getClavesEnviadas contra el tope de 1000 filas de PostgREST

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] Leer el patron que ya existe y copiarlo en vez de inventar: lib/rrhh/padron-visible-server.ts:29-44 (const PAGINA = 1000, bucle for (let desde = 0; ; desde += PAGINA), .order(<columna única>).range(desde, desde + PAGINA - 1), y el corte if (filas.length < PAGINA) break). El mismo molde esta en lib/rrhh/casos/receptores-server.ts:121 y lib/rrhh/pulse/mezcla-server.ts:49.
- [ ] Extraer ese bucle a un helper reusable en lib/rrhh/padron-visible-server.ts o en un modulo nuevo lib/rrhh/paginar.ts (decision del implementador; si se extrae, leerPadronVisible pasa a usarlo y queda probado por sus tests actuales). Criterio: el helper recibe una funcion que construye el builder ya filtrado y la columna de orden, y devuelve todas las filas. Sin el helper son tres bucles copiados en saldo-server.ts y uno en avisos-server.ts, y la proxima lectura nueva vuelve a nacer sin paginar.
- [ ] Paginar las tres lecturas de getSaldosDelPadron (lib/rrhh/saldo-server.ts:190, :197, :201) con order por la columna única de cada tabla: employees.id, rrhh_periodos_vacaciones.id y rrhh_ausencias.id. Las tres existen como uuid primary key (comprobado: supabase/migrations/20260822000003_rrhh_vacaciones.sql:65 y :158). Conservar los filtros actuales tal cual (eq status active, eq tipo vacaciones) y conservar el throw por error: un saldo sin sus ausencias sale inflado, así que esa lectura no puede degradar a lista vacia.
- [ ] Paginar getClavesEnviadas (lib/rrhh/avisos-server.ts:198) con .order('clave'): rrhh_avisos_enviados no tiene columna id, su identidad es clave (lib/empresas/tablas.ts, IDENTIDAD_DE_LA_TABLA, con su parrafo explicando por que). Usar id ahi haria que PostgREST respondiera con error.
- [ ] Paginar también la lectura del padron de correrAvisosDeVencimiento (lib/rrhh/avisos-server.ts:113) y la de :418: son del mismo camino del cron y tienen el mismo techo. Si se deja una sin paginar, el cron sigue pudiendo omitir gente en silencio y la tarea no cierra H17.
- [ ] Agregar range() al doble de lib/rrhh/saldo-server.test.ts (su clase Consulta de :26-54 tiene select/eq/neq/in/order/limit pero NO range). El doble de ese archivo FILTRA de verdad a proposito (lo explica su cabecera :10-14), así que range tiene que recortar de verdad: this.filas().slice(desde, hasta + 1). El doble compartido lib/rrhh/pulse/doble-supabase.ts:115-122 ya anota range y order y no hace falta tocarlo.
- [ ] Escribir el test que prueba que con mas de 1000 filas no se pierde ninguna: sembrar en el doble 1001 ausencias de vacaciones de una misma persona (o 2001, para forzar tres paginas y atrapar un off-by-one que una sola pagina de sobra no atrapa), correr getSaldosDelPadron y afirmar que el saldo descuenta las 1001, no 1000. Afirmar ademas que se pidieron 2 (o 3) paginas y que todas llevan order: ese es el detalle que distingue 'pagina' de 'pagina estable'.
- [ ] Escribir el test gemelo de getClavesEnviadas: 1001 claves, afirmar que el Set devuelto tiene 1001 elementos.
- [ ] Mutation testing deliberado: quitar el .order() de la lectura de ausencias y comprobar que el test de paginacion se vuelve inestable o falla (si no falla, el test no esta probando la estabilidad, solo el conteo); poner PAGINA = 1000 pero devolver siempre la primera pagina en el doble y comprobar que el test lo detecta.

**Si sale mal.** Una pagina sin order único se SOLAPA y una fila se cuenta dos veces: en saldos eso es lo contrario del bug de hoy (descuenta de mas en vez de de menos) y tampoco avisa. El order por la PK es lo que lo impide, y el test tiene que afirmarlo explicitamente, no darlo por hecho. Segundo riesgo: mas viajes a la base en el cron diario (hoy 3 consultas, con 2000 ausencias serian 5). Es un cron, no una pantalla: aceptable, y el throw sigue existiendo si alguna pagina falla.

**Corrección del escéptico — rompe_la_tarea.** El paso 6 manda agregar range() al doble propio de lib/rrhh/saldo-server.test.ts y solo pide que 'recorte de verdad' (this.filas().slice(desde, hasta+1)). Falta lo esencial: ese doble NO simula el tope de 1000 filas de PostgREST (su clase Consulta, :26-54, devuelve todas las filas filtradas sin ningún slice). Con range pero sin tope, el test estrella del paso 7 ('sembrar 1001 ausencias y afirmar que el saldo descuenta las 1001') pasa VERDE sobre el código de hoy, sin paginar: la lectura sin range devuelve las 1001 igual. El test quedaria probando nada, que es exactamente lo que el repo prohibe (cada test nuevo se valida con mutation testing deliberado — y aca la mutacion 'quitar la paginacion' no lo haria fallar).

*Qué hacer:* Agregar al paso 6 que el doble de saldo-server.test.ts tiene que simular el tope ANTES que el range, igual que lib/rrhh/pulse/doble-supabase.ts:36 y :138-139: const MAX_FILAS_DOBLE = 1000; en filas(), aplicar primero el slice del rango y después slice(0, MAX_FILAS_DOBLE). Lo mas barato es importar MAX_FILAS_DOBLE de pulse/doble-supabase.ts, que ya esta exportado. Y agregar a la mutation testing del paso 9 el caso que de verdad importa: con el tope puesto y SIN paginar, el test tiene que dar 1000 y fallar.

**Corrección del escéptico — imprecision.** El paso 2 propone extraer el bucle de paginacion a un helper reusable (lib/rrhh/paginar.ts o dentro de padron-visible-server.ts) y lo deja como 'decision del implementador'. Hay un test estructural que lo acota y el plan no lo nombra: lib/rrhh/ambito-escrituras.test.ts:266-275 lee el cuerpo de getSaldosDelPadron y exige que contenga "db.tabla('employees'" y que NO contenga ".from('employees')" ni 'aplicarAmbito'. Si el helper se lleva la construccion de la consulta a otro modulo, ese literal sale del cuerpo y el test falla. Lo mismo con :257-265 para correrAvisosDeVencimiento, que exige "db.tabla('employees'" en su cuerpo.

*Qué hacer:* Fijar el criterio en el paso 2 en vez de dejarlo abierto: el helper recibe una FUNCION que construye el builder ya filtrado, así que la llamada db.tabla('employees', ...) se queda escrita en el cuerpo de getSaldosDelPadron y de correrAvisosDeVencimiento. Agregar lib/rrhh/ambito-escrituras.test.ts a los **Files** de B5 como test que hay que mirar (aunque no se toque) y agregar su corrida al como_se_verifica.


## Task B6: H7: Tramites deja de contradecir la franja del consolidado

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] DECISION TOMADA, con su defensa, que tiene que ir en el cuerpo del PR: se BLOQUEA la escritura, no se cambia lo que promete la franja. Tres razones. (1) la jefatura de RRHH (rrhh@mpl.hn), que es quien resuelve, YA tiene que elegir una empresa para aprobar una solicitud de vacaciones o una incapacidad: son su trabajo diario y bloquean desde el Incremento 3 PR 1. Bloquear Tramites no le agrega un paso nuevo, la deja hacer en Tramites lo mismo que ya hace al lado. (2) La funcion que se 'pierde' no la usa nadie, porque las hermanas nunca la tuvieron. (3) La franja (components/empresas/franja-empresa.tsx:74) es compartida con IT Manager; reescribirla para que sea cierta en Tramites la volveria mentirosa para solicitudes e incapacidades, que si bloquean updates. La alternativa (nivelar hacia arriba: dejar comentar en consolidado con insertarEnEmpresa) esta analizada y descartada en decisiones_abiertas.
- [ ] Agregar motivoSinEmpresaActiva(ctx.ambito) a crearTramite (lib/rrhh/tramites/tramites-actions.ts:123), crearUrlAdjuntoTramite (:201) y cancelarTramite (:219), DESPUES del guard y de las validaciones puras y ANTES de leer o escribir nada. Es la posicion que ya usan comentarTramite (:245) y las acciones de lib/rrhh/incapacidades-actions.ts (su cabecera :54 lo documenta como regla del modulo).
- [ ] Agregar motivoSinEmpresaActiva(g.ctx.ambito) a aprobarTramite (lib/rrhh/tramites/admin-actions.ts:81) y rechazarTramite (:120), después de exigirResolutor y del parseo del esquema, antes de getTramite. Importar motivoSinEmpresaActiva en ese archivo (hoy no lo importa).
- [ ] EL PUNTO FINO, y hay que escribirlo en el PR: el cerrojo va en la ACCION, no en la capa server. aprobarPermisoEn, borrarDiasDePermiso y emitirConstanciaEn siguen aceptando un ámbito consolidado y funcionando bien, porque sacan la empresa de la fila del tramite ya leida con ambito. Por eso lib/rrhh/tramites/permiso-server.test.ts:175 ('en consolidado aprueba igual') y :375 ('en consolidado borra, pero solo en la empresa del tramite') NO CAMBIAN Y NO SE BORRAN: siguen fijando que la capa server es correcta, que es la red por si el cerrojo de la accion se quita alguna vez. Agregar a cada uno de esos dos tests una linea de comentario que diga que la accion ya rechaza el consolidado antes de llegar ahi, para que nadie los lea como 'esto se puede hacer desde la pantalla'.
- [ ] TESTS EXISTENTES QUE SI CAMBIAN, nombrados: ninguno se rompe, pero hay que agregar los cinco casos nuevos al molde del que ya existe. El modelo exacto es lib/rrhh/tramites/tramites-actions.test.ts:396-403 ('en consolidado no se comenta: rechaza antes de leer nada'), que pone m.ambito = ambitoVarias([EMP, EMP_AISA]), espera el mensaje literal 'No se puede escribir en el consolidado: elegi una empresa antes de crear o modificar' y afirma doble.anotaciones toEqual([]) — o sea que no se leyo NADA. Copiar esa forma para crearTramite, crearUrlAdjuntoTramite y cancelarTramite en ese archivo, y para aprobarTramite y rechazarTramite en lib/rrhh/tramites/admin-actions.test.ts.
- [ ] Comprobar que descargarDocumentoTramite (:268) y vistaPreviaConstancia (admin-actions.ts:145) NO llevan cerrojo: son lecturas, y el consolidado es de lectura. Dejarlo dicho en la cabecera del archivo para que la proxima revision no lo lea como un olvido.
- [ ] Las dos acciones de plantillas (crearPlantillaConstancia :164, activarPlantillaConstancia :178) escriben plantillas de empresa, que no son tabla de tenant todavia (entran con el PR 2). No se tocan en esta tarea; anotarlo en el PR y en PENDIENTES.md como lo que queda.
- [ ] Actualizar la cabecera de lib/rrhh/tramites/tramites-actions.ts (:25-62) y la de admin-actions.ts (:18-40): hoy la primera dice que la asimetria 'queda anotada como pendiente, no se resuelve aca' (:243-244). Esa frase se borra y se reemplaza por la regla, ahora uniforme.
- [ ] Actualizar la cola de PENDIENTES.md (la entrada 'El modulo de Tramites escribe en consolidado'): marcarla hecha con la fecha y el commit, que es justo lo que las 711 casillas sin marcar de los nueve planes de septiembre y octubre no hicieron.

**Si sale mal.** El riesgo es de USO, no de datos: si en la practica RRHH resuelve tramites desde el consolidado todos los días, esto les agrega un clic por tramite y lo van a sentir. Es la pregunta de lo_que_necesita_de_MPL, y es barata de revertir (son siete lineas). El riesgo tecnico es poner el cerrojo en la capa server en vez de en la accion: eso SI romperia permiso-server.test.ts:175 y :375 y, peor, dejaria aprobarPermisoEn lanzando a mitad de camino sobre un tramite ya tocado. El cerrojo va en la puerta.

**Corrección del escéptico — imprecision.** El paso 7 dice que crearPlantillaConstancia y activarPlantillaConstancia 'escriben plantillas de empresa, que no son tabla de tenant todavia (entran con el PR 2)'. Es al reves: lib/rrhh/tramites/plantillas-server.ts:10-13 dice que las plantillas son 'Globales por diseno (la tabla no tiene empresa_id, como las políticas): el membrete de cada empresa sale de rrhh_empresas al emitir'. La tabla se llama rrhh_tramite_plantillas y no va a entrar en el PR 2. Anotarlo en PENDIENTES.md como el plan pide seria dejar escrito un dato falso en la bitacora operativa.

*Qué hacer:* Reescribir el paso: las dos acciones de plantillas NO llevan cerrojo porque la tabla es global por diseno, no de empresa; el consolidado solo promete 'solo lectura' sobre datos de empresa. Dejarlo dicho en la cabecera de admin-actions.ts junto a las lecturas (vistaPreviaConstancia, descargarDocumentoTramite), y NO anotarlo en PENDIENTES.md como deuda del PR 2.

**Corrección del escéptico — imprecision.** Dos pasos de la misma tarea se contradicen. El paso 8 manda reescribir la cabecera de tramites-actions.ts con la regla ahora uniforme, y los cinco modulos hermanos escriben esa regla NOMBRANDO la funcion en su cabecera (solicitudes-actions.ts:71, incapacidades-actions.ts:54, comentarios-actions.ts:37, etapas-actions.ts:30, guiadas-actions.ts:29). Pero el como_se_verifica exige grep -c 'motivoSinEmpresaActiva' = 5 exactos ('el import mas cuatro usos'). Si la cabecera nueva nombra la funcion, como hacen las hermanas, el grep da 6 y la verificación 'falla' sobre trabajo correcto.

*Qué hacer:* Cambiar la verificación por una que cuente usos y no menciones: grep -c 'motivoSinEmpresaActiva(' (con parentesis) o, mejor, grep -c 'const sinEmpresa = motivoSinEmpresaActiva(' — tiene que dar 4 en tramites-actions.ts y 2 en admin-actions.ts, que es la forma literal que usan los cinco modulos hermanos.


## Task B3: H18: los tres catalogos de RRHH entran a TABLAS_CON_EMPRESA y el guardian empieza a mirarlos

`grande` · bloqueado por: nada

**Pasos:**

- [ ] ANTES de escribir código, correr el verificador que ya existe (no hace falta SQL nuevo): supabase/migrations/verificar-20260910-multiempresa.sql, lineas 29, 36 y 43, que cuentan las filas con empresa_id null en las tres tablas. Tienen que dar 0. Si no corrio la migración en la nube, db.tabla() filtraria por una columna nula y los tres catalogos apareceran VACIOS en produccion. Ver sql_a_correr.
- [ ] Agregar las tres tablas a TABLAS_CON_EMPRESA (lib/empresas/tablas.ts:34-79) en un bloque propio con su parrafo, al molde de los bloques que ya estan: decir que vienen del Incremento 1 y que entran ahora porque el guardian no las miraba. Agregar las tres a IDENTIDAD_DE_LA_TABLA (:111-153) con ID: las tres tienen columna id (comprobado en 20260821000001_rrhh_catalogos.sql y 20260825000000_rrhh_centros_costo.sql). Sin esto no compila, que es justo lo que el Record<TablaConEmpresa, ...> existe para lograr.
- [ ] Migrar las 3 lecturas de lib/rrhh/catalogos.ts (:49, :67, :94): cambiar getSupabase().from('X').select(...) + aplicarAmbito(q, ámbito) por clienteConAmbito(ámbito).tabla('X', COLUMNAS). El filtro no cambia de semantica, solo de lugar: lo que cambia es que ahora el guardian lo ve. Mantener el order y el eq('activo', true) tal cual.
- [ ] Migrar las 2 de lib/rrhh/directorio-server.ts (:70-71) a db.tabla('rrhh_puestos','id,nombre') y db.tabla('rrhh_departamentos','id,nombre') sobre el db que ya existe en :59. CUIDADO, esta es la trampa de la tarea: NO volver a meter embebidos. La cabecera del archivo (:34-45) documenta que departamento:rrhh_departamentos(nombre) fallaba SIEMPRE con PGRST201 porque hay dos FKs entre employees y rrhh_departamentos (employees.departamento_id y rrhh_departamentos.jefe_id) y el directorio nunca cargo. Siguen siendo dos lecturas sueltas y el cruce en memoria de :81-84.
- [ ] Migrar las 2 de lib/rrhh/contratos-documento-server.ts (:149, :152) y las 2 de lib/rrhh/tramites/constancia-server.ts (:126-127). Las cuatro son la misma forma: eq('id', e.puesto_id).maybeSingle() sobre una fila cuyo employees ya se leyo con ámbito, así que pasarlas a db.tabla es mecanico. OJO con constancia-server.ts: ese archivo esta en ARCHIVOS_EXENTOS con 1 aparicion (la de nombreDelEmisor, que es deliberada y se queda); hay que migrar las dos de catalogo y dejar el número en 1, no subirlo.
- [ ] Migrar las 9 de lib/rrhh/actions.ts. Las seis de escritura ya aplican aplicarAmbito y errorDeEscrituraAcotada a mano, así que mapean uno a uno a los verbos: :178 y :246 (updates de rrhh_departamentos por id) y :519 (update de rrhh_puestos) y :648 (update de rrhh_centros_costo) a db.escribir; :553 (delete de rrhh_puestos) a db.borrar; :124 (insert de rrhh_departamentos) y :609 (insert de rrhh_centros_costo) a db.insertar, que ademas pone el empresa_id desde el ámbito y permite BORRAR la linea empresa_id: empresa.empresaId del objeto, porque el llamador deja de elegirla.
- [ ] Las dos que NO se migran, y hay que decir por que en el PR: :465 (insert de rrhh_puestos) necesita el error.code === '23505' crudo para su mensaje propio (:472-476), y db.insertar lo colapsa a texto; es exactamente la limitacion ya aceptada y documentada para lib/it-manager/actions.ts en ARCHIVOS_EXENTOS. Y :366 (lectura de activo en asignarPuesto) SI se puede migrar pero rompe un test, ver el paso siguiente.
- [ ] Migrar :366 a db.tabla('rrhh_puestos','activo').eq('id', puestoId).maybeSingle() Y actualizar lib/rrhh/puesto-banda.test.ts:36, que hoy busca el literal ".from('rrhh_puestos').select('activo')" para comprobar que el chequeo de activo va después del 'sin cambio' y antes de escribir. Cambiar ese literal por "tabla('rrhh_puestos', 'activo')". ESTE ES EL UNICO TEST EXISTENTE QUE CAMBIA EN ESTA TAREA y tiene que decirse en el cuerpo del PR: la propiedad que fija (el orden de las tres operaciones) no cambia, cambia como se escribe la consulta.
- [ ] Ajustar los numeros de ARCHIVOS_EXENTOS afectados: lib/rrhh/actions.ts sube de 3 a 4 (las 3 de employees y activity_log que ya tapaba, mas la insert de rrhh_puestos que se queda), con su parrafo explicando la nueva. lib/rrhh/analitica/analitica-server.ts sube de 0 a 1 por el literal de :209 (cliente.from('rrhh_departamentos')) — a menos que B4 ya lo haya migrado, ver depende_de.
- [ ] Mutation testing deliberado: quitar una de las tres tablas de TABLAS_CON_EMPRESA y comprobar que el guardian deja de contarla (el test 'cada exento tapa exactamente las consultas que declara' tiene que cambiar de número); dejar una consulta sin migrar y comprobar que el test 'ningún archivo no exento hace .from() directo sobre una tabla de tenant' la denuncia por nombre.

**Si sale mal.** El peor caso es de DESPLIEGUE, no de codigo: si 20260910000000 no corrio en la nube (H20 dice que 23 de 25 migraciones posteriores al 2026-09-04 no tienen confirmacion escrita), empresa_id seria nulo y los tres catalogos apareceran VACIOS en produccion — departamentos y puestos desaparecen de los desplegables y de la ficha. No rompe datos, pero se ve como una caida del modulo. Por eso el verificador va ANTES del merge y no despues. Segundo riesgo, menor: volver a meter un embebido en directorio-server.ts resucita el PGRST201 y el directorio deja de cargar entero.

**Corrección del escéptico — rompe_la_tarea.** El plan afirma: 'ESTE ES EL UNICO TEST EXISTENTE QUE CAMBIA EN ESTA TAREA' (por puesto-banda.test.ts:36). Es falso. lib/rrhh/ambito-escrituras.test.ts (313 lineas) lee lib/rrhh/actions.ts como fuente y B3 lo rompe en una docena de casos: (1) :72-85, it.each sobre actualizarDepartamento, fusionarDepartamentos, actualizarPuesto, eliminarPuesto y actualizarCentroCosto exige que cada cuerpo contenga ".select('id')" Y 'errorDeEscrituraAcotada(' — db.escribir/db.borrar hacen desaparecer las dos cadenas; (2) :87-89, el mismo it.each exige 'aplicarAmbito(' en esos cinco cuerpos — también desaparece; (3) :182-191, it.each sobre crearDepartamento, crearPuesto y crearCentroCosto exige que 'empresaDelAmbito(permitido.ambito)' vaya ANTES de '.insert({' y que el cuerpo contenga 'empresa_id: empresa.empresaId' — y el paso 6 de B3 manda BORRAR justo esa linea y el .insert(. Ese archivo ni siquiera figura en la lista de **Files** de B3.

*Qué hacer:* Agregar lib/rrhh/ambito-escrituras.test.ts a los archivos de B3 y un paso propio: reexpresar esas propiedades para las tablas migradas, con el molde que el MISMO archivo ya tiene en CASOS_CLIENTE (:97-110) y su comentario (:91-96): para lo que pasa por el cliente no se verifica '.select(id) + aplicarAmbito + errorDeEscrituraAcotada' sino 'usa db.escribir(' / 'db.borrar(' sobre la tabla correcta, porque la garantia de cero-filas-no-es-exito la verifica lib/empresas/cliente.test.ts. Subir el tamano de B3 de mediano a grande: son ~12 casos de prueba a reescribir, no un literal.

**Corrección del escéptico — rompe_la_tarea.** El como_se_verifica de B3 da numeros equivocados en los dos extremos. Corri el comando tal cual: hoy da 8 / 8 / 3 (departamentos / puestos / centros_costo), no '9/8/2' — el 9 es el conteo por ARCHIVO de actions.ts, no el de rrhh_departamentos. Y el destino '0/1/0' es imposible en el orden que el propio plan recomienda (B3 antes que B4): mientras analitica-server.ts:209 siga con el literal .from('rrhh_departamentos'), el primer número es 1, no 0. Quien siga la verificación va a creer que rompio algo sobre trabajo correcto.

*Qué hacer:* Corregir a: 'tiene que bajar de 8/8/3 a 1/1/0, donde el 1 de departamentos es analitica-server.ts:209 (tapado por la exencion de ese archivo, que sube de 0 a 1) y el 1 de puestos es la insert de crearPuesto en actions.ts (tapada por su exencion, que sube de 3 a 4)'. Alternativa mas limpia, y que el propio plan ya admite como gratis en el paso 7 de B4: migrar analitica-server.ts:209 DENTRO de B3, y entonces el destino es 0/1/0 y la exencion de analítica se queda en 0.

**Corrección del escéptico — imprecision.** El paso 7 justifica no migrar la insert de crearPuesto (:465) diciendo que 'necesita el error.code === 23505 crudo para su mensaje propio y db.insertar lo colapsa a texto'. Es falso hoy: db.insertar devuelve { error, código, data, empresa } y lib/empresas/cliente.ts:300 hace codigo: r.error?.code ?? null, con su docstring en :149-152 explicando que existe justamente para distinguir 'ya estaba' sin leer el texto. El motivo escrito es incorrecto, y ademas se apoya en el comentario de lib/it-manager/actions.ts en ARCHIVOS_EXENTOS, que quedo desactualizado. El motivo VERDADERO es otro, y es mas importante: db.insertar llama empresaParaEscribir, que LANZA en consolidado, mientras crearPuesto usa el helper local empresaDelAmbito (actions.ts:68) que devuelve { error } — y lib/rrhh/ambito-escrituras.test.ts:200-214 fija precisamente eso ('el consolidado llega a la pantalla como mensaje, no como excepcion').

*Qué hacer:* Reemplazar el motivo por el real: las tres altas de catalogo (crearDepartamento :124, crearPuesto :465, crearCentroCosto :609) pasan por empresaDelAmbito para que el consolidado sea un cartel y no una explosion; db.insertar lanza. O se quedan las tres como están (exencion de actions.ts: 3 -> 6, no 3 -> 4), o se migran las tres envolviendo db.insertar en el try que empresaDelAmbito ya tiene. Lo que NO se puede hacer es lo que dice el paso 6: migrar :124 y :609 a db.insertar borrando 'empresa_id: empresa.empresaId' y dejando :465 como esta, porque eso rompe ambito-escrituras.test.ts:182-191 en dos casos y reintroduce en RRHH la explosion generica que el propio plan le critica a IT Manager en decisiones_abiertas.

**Corrección del escéptico — imprecision.** La sql_a_correr afirma que confirmar el NOT NULL 'es lo que el verificador no comprueba' y manda correr a mano un select sobre information_schema. El verificador SI lo comprueba: supabase/migrations/verificar-20260910-multiempresa.sql, chequeo 8 ('columnas empresa_id en NOT NULL'), cuenta information_schema.columns con is_nullable = 'NO' para table_name in ('employees','rrhh_departamentos','rrhh_puestos','rrhh_centros_costo') y espera exactamente 4.

*Qué hacer:* Quitar el select manual y reemplazarlo por: 'mirar también el chequeo 8 del mismo verificador, que tiene que dar 4 (las tres tablas mas employees); si da menos, falta la columna o quedo nullable en alguna'. Un paso manual de menos para la persona que tiene el SQL Editor, y una afirmacion falsa de menos sobre el propio repo.

**Corrección del escéptico — imprecision.** La mutation testing del paso 10 ('quitar una de las tres tablas de TABLAS_CON_EMPRESA y comprobar que el test cada exento tapa exactamente las consultas que declara cambia de número') solo funciona para una de las tres. Después de B3, el único .from() de catalogo que queda en un archivo exento es la insert de rrhh_puestos en actions.ts. Para rrhh_centros_costo no queda ninguno, y para rrhh_departamentos tampoco si B4 ya migro :209: sacarlas de la lista no mueve ningún conteo y la mutacion no falla.

*Qué hacer:* Cambiar la mutacion a la que si discrimina las tres: dejar UNA consulta de cada tabla sin migrar y comprobar que el test 'ningún archivo no exento hace .from() directo sobre una tabla de tenant' la denuncia por nombre — eso recorre TABLAS_CON_EMPRESA y falla una vez por tabla. Reservar la mutacion del conteo para rrhh_puestos, que es la única con exencion.


## Task B4: H19: la analítica baja el cerrojo a la consulta y el guardian pasa a poder verlo

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] Decision de diseno, ya tomada y hay que defenderla en el PR: el ámbito de verdad (empresa_id en las tres tablas) es del PR 2 y no se adelanta aca. Lo que SI se hace es que el cerrojo que hoy es de memoria pase a ser de consulta, que es la diferencia entre 'la fila se descarto' y 'la fila nunca salio de la base'. El cerrojo en memoria se QUEDA, como segundo cerrojo: el archivo ya promete dos (:71-80) y esta tarea no afloja esa promesa.
- [ ] En el helper leer() (:108-116) agregar q = q.in('employee_id', [...ids]) antes de aplicarAlcance. ids ya existe en el scope (:91, idsDelConjunto(personas)). Cuidar el caso borde que conjunto.ts:10 ya documenta: un conjunto vacio deja pasar NADA — con .in('employee_id', []) PostgREST devuelve cero filas, que es lo correcto, pero hay que dejarlo escrito para que nadie lo 'arregle' saltandose el filtro cuando la lista esta vacia.
- [ ] Trocear la lista de ids para no desbordar la URL de PostgREST. Hay precedente exacto y probado en el repo: lib/rrhh/guard.ts:247-254 (getEmployeeIdsPorEmails) usa trozos de 80. Aca los ids son uuids sin comillas, así que no hace falta la rama de los valores raros; con el tope del padron en 2000 (LIMITE_PADRON) y trozos de 200 son 10 consultas en el peor caso, 1 en el caso real de ~60 personas.
- [ ] Decision de diseno para que el guardian pueda verlo pese a la variable: tipar el parametro tabla del helper como una union literal cerrada ('rrhh_contratos' | 'rrhh_evaluaciones' | 'rrhh_procesos') en vez de string. No lo ve el guardian textual, pero convierte 'agregar una cuarta tabla al helper' en un error de compilacion en vez de un cambio invisible. Es la misma idea que TablaConEmpresa en lib/empresas/tablas.ts:88.
- [ ] Crear lib/rrhh/analitica/analitica-server.test.ts (hoy no existe) con el doble que anota filtros de lib/rrhh/pulse/doble-supabase.ts: afirmar que cada una de las tres lecturas lleva un in:employee_id con los ids del conjunto, ademas del filtro de alcance. Es exactamente la forma de las aserciones de lib/rrhh/tramites/permiso-server.test.ts:168-172.
- [ ] Agregar en el mismo archivo un test estructural (con los comentarios quitados, convencion del repo) que afirme que el helper leer() aplica el in de employee_id ANTES de aplicarAlcance y que sus resultados siguen pasando por soloDelConjunto: eso es lo que fija los DOS cerrojos y lo que impide que alguien borre uno creyendo que el otro alcanza.
- [ ] Migrar el literal de :209 (cliente.from('rrhh_departamentos') dentro de nombresDeDepartamentos) a clienteConAmbito(ámbito).tabla('rrhh_departamentos','id,nombre').in('id', unicos). Esto hace falta si B3 ya entro (si no, rrhh_departamentos no es tabla de tenant todavia y el cambio es gratis igual). Ver depende_de: una de las dos tareas tiene que dejar la exencion de este archivo en el número correcto, y la que llegue segunda lo ajusta.
- [ ] Actualizar el parrafo de ARCHIVOS_EXENTOS de este archivo en lib/empresas/tablas.ts para que diga lo que ahora es cierto: que las tres lecturas llevan el conjunto en la consulta y no solo en memoria, y que la entrada sigue siendo TEMPORAL hasta el PR 2. Conservar la nota de que el número no son consultas.
- [ ] Mutation testing deliberado: borrar el .in('employee_id', ...) y comprobar que los tests de comportamiento fallan; borrar el soloDelConjunto y comprobar que el test estructural falla.

**Si sale mal.** Si el troceo se hace mal (un trozo que se pierde, un off-by-one en el slice) la analítica muestra MENOS de lo que hay y eso no se ve: un tablero con menos contratos parece un tablero correcto. Por eso el test tiene que incluir un caso con mas ids que el tamano de trozo y comprobar que el resultado es la union de las paginas, no la primera. Segundo riesgo: esta tarea y B3 se tocan en la misma entrada de ARCHIVOS_EXENTOS y en la linea :209, así que la segunda que se mergee va a tener un conflicto de una linea — trivial, pero hay que resolverlo mirando el número medido y no copiando el del PR viejo.

**Corrección del escéptico — rompe_la_tarea.** El plan dice textualmente: 'Crear lib/rrhh/analitica/analitica-server.test.ts (hoy no existe)'. SI EXISTE: son 351 lineas con unas 20 pruebas, y es el archivo que hoy defiende el cerrojo en memoria. Su cabecera (:8-21) dice que el doble de Supabase IGNORA los filtros a proposito y que por eso cada lectura siembra filas de una persona ajena (x9) en rrhh_contratos, rrhh_evaluaciones y rrhh_procesos: 'lo único que separa a x9 de las cifras es el filtro en memoria que este archivo defiende'. Un implementador que siga el paso al pie de la letra pisa 351 lineas de pruebas existentes.

*Qué hacer:* Cambiar el paso 5 de B4 por: MODIFICAR lib/rrhh/analitica/analitica-server.test.ts. (a) Reescribir su cabecera: ya no es cierto que el filtro en memoria sea 'lo único' que separa a x9. (b) Las aserciones nuevas van con el instrumento que ese archivo YA tiene, estado.llamadas, usado en filtrosDeIncapacidades() (:218-236) con la forma 'in:employee_id=["e1","e2"]' — no hace falta importar el doble de pulse/doble-supabase.ts, y mezclarlos en el mismo archivo es peor. (c) Los tests de x9 (:185-199) NO se borran: con el doble que ignora filtros siguen verdes y siguen fijando el segundo cerrojo.

**Corrección del escéptico — imprecision.** El riesgo_si_sale_mal dice que el test tiene que 'incluir un caso con mas ids que el tamano de trozo y comprobar que el resultado es la union de las paginas, no la primera'. Con el doble que el paso 5 propone (pulse/doble-supabase.ts) y con el que ya tiene analitica-server.test.ts, eso no se puede comprobar: los dos IGNORAN el .in(), así que cada trozo devuelve las MISMAS filas completas y el resultado de concatenar k trozos son k copias, no una union. El test no distinguiria 'union correcta' de 'duplicacion'.

*Qué hacer:* O el test afirma sobre lo que se PIDIO (que las llamadas registradas a cada tabla son k, y que la union de los arrays de ids pedidos es exactamente ids, sin solapes ni huecos) usando estado.llamadas, que es lo que ese archivo ya sabe hacer; o se usa un doble que filtre de verdad por .in, como el de saldo-server.test.ts. Escribir cual de las dos, porque son tests distintos.


## Task B2: H2bis: el censo de 'id de la peticion + tabla sin empresa_id + solo alcanzaA', verificado por un test

`mediano` · bloqueado por: nada · depende de B1

**Pasos:**

- [ ] Medir la linea base, para no estimarla: grep -ro 'alcanzaA(' --include=*.ts --include=*.tsx lib/rrhh app/portales/rrhh components/rrhh | grep -v '\.test\.' | cut -d: -f1 | sort | uniq -c. Hoy da 46, de las cuales 1 es la propia definicion en lib/rrhh/alcance.ts:174. O sea 45 sitios en 22 archivos. Los mas cargados: desempeno-actions.ts 7, incapacidades-actions.ts 5, expediente.ts 5, contratos-documento-server.ts 4 (3 después de B1).
- [ ] Crear lib/rrhh/alcance-sin-ambito.ts con una constante LECTURAS_SOLO_POR_ALCANCE: readonly { ruta: string; apariciones: number }[], copiando LITERALMENTE la forma y la disciplina de ARCHIVOS_EXENTOS (lib/empresas/tablas.ts:176-214): cada entrada declara CUANTAS tapa, con el motivo escrito al lado en prosa, y se compara con toBe y no con toBeGreaterThan para que una de menos también falle.
- [ ] Escribir el motivo de cada entrada en una de tres categorias, y que la categoria se vea: (a) 'el employeeId viene de una fila ya leida con ámbito' (p. ej. lib/rrhh/ficha.ts:61 y :89, que reciben Ámbito y lo usan); (b) 'el employeeId viene de la propia sesion' (lib/rrhh/pendientes.ts:83); (c) 'el employeeId viene de la peticion y la tabla no tiene empresa_id todavia: lo cierra el PR 2'. Solo la (c) es deuda, y el conteo de (c) es el número que el PR 2 tiene que llevar a cero.
- [ ] Crear lib/rrhh/alcance-sin-ambito.test.ts con el mismo recorrido de directorios y el mismo guardia contra la lista vacia que lib/empresas/tablas.test.ts:22-60 (la asercion separada de que cada directorio aporta al menos un archivo; el comentario de :47-52 explica por que va separada y hay que respetarlo).
- [ ] A diferencia del guardian de tablas, este test QUITA LOS COMENTARIOS antes de contar, que es la convencion del repo para tests estructurales (molde: la funcion código() de lib/rrhh/contratos-documento-actions.test.ts:32-38). Dejarlo escrito en el encabezado del test, y decir por que tablas.test.ts hace lo contrario a proposito (ahi la mencion en prosa de .from('employees') dentro de lib/empresas/cliente.ts ES la aparicion que se tapa).
- [ ] Agregar al encabezado de lib/rrhh/alcance.ts un parrafo corto que diga que alcanzaA NO es un filtro de empresa, con el ejemplo concreto: para alcance 'todos' devuelve true con el id de cualquiera del grupo, y por eso toda lectura por id que venga de la peticion necesita ademas una lectura con ambito. Es el comentario que le habria ahorrado H2 a quien escribio la ruta de impresion.
- [ ] Mutation testing deliberado: agregar un alcanzaA( de mentira en un archivo cualquiera de lib/rrhh y comprobar que el test falla nombrando el archivo y el número; borrar uno real y comprobar que también falla.

**Si sale mal.** Un test estructural mas que hay que mantener: cada alcanzaA nuevo obliga a tocar la lista. Es exactamente el costo que ARCHIVOS_EXENTOS ya paga y que el repo decidio que valia la pena. El riesgo de verdad es escribir los motivos a las apuradas y que la lista quede con 45 entradas que dicen 'legitimo': si un motivo no se puede escribir en dos lineas, esa entrada es categoria (c) y hay que marcarla asi.

**Corrección del escéptico — imprecision.** El paso 1 dice 'contratos-documento-server.ts 4 (3 después de B1)'. B1 no quita ningún alcanzaA: su paso 4 AGREGA la lectura con empresaDelColaborador y deja intacto el alcanzaA(alcance, dueno) de :236 (y tiene que dejarlo: el alcance sigue siendo un filtro distinto del ámbito). Después de B1 ese archivo sigue en 4 y la linea base sigue en 45, no en 44. Como el test de B2 compara con toBe, una entrada declarada en 3 falla.

*Qué hacer:* Borrar el '(3 después de B1)'. El archivo declara 4 y la suma declarada tiene que dar 45 después de B1, igual que antes. Si se quiere que B2 refleje a B1, lo que cambia es la CATEGORIA de esa entrada —pasa de (c) deuda a (a) 'el employeeId viene de una fila ya leida con ámbito'— no el numero.

**Corrección del escéptico — imprecision.** El estado_hoy clasifica completarTarea / desmarcarTarea (lib/rrhh/procesos-actions.ts:311, 345) como la misma clase por POST ('id de la peticion + tabla sin empresa_id + solo alcanzaA'). No lo son: las dos pasan por tareaDelAlcance (:275-299), que resuelve el proceso con getProceso(alcance, ámbito, fila.proceso_id, hoy) y corta con 'Esa tarea pertenece a un proceso fuera de tu alcance'. O sea que SI llevan ambito. Peor para el instrumento: esas dos funciones no contienen el literal 'alcanzaA(', así que el censo de B2 —que cuenta esa cadena— no las ve ni las veria. Eso contradice la nota final del plan ('ese número bajando es la única forma honesta de medir el avance del PR 2').

*Qué hacer:* Sacar completarTarea/desmarcarTarea del censo de la clase, y escribir en el encabezado de lib/rrhh/alcance-sin-ambito.ts el limite real del instrumento: cuenta llamadas DIRECTAS a alcanzaA, así que un chequeo envuelto en un helper (tareaDelAlcance, y la familia de detalle-actions/expediente-actions) no aparece — por eso el número es un piso, no el total del PR 2. Bajar la promesa de la nota final en consecuencia.


## Task G1: Migración correctiva: RLS, revoke y grant para las cuatro tablas del catálogo de nómina

`chico` · bloqueado por: nada

**Pasos:**

- [ ] Leer el patrón en sus dos formas: la vieja en 20260927000000_google_workspace.sql:49-55 (`grant all`), y la vigente desde trámites en 20261023000000_rrhh_permisos_guiado.sql:172-176 (`grant select, insert, update, delete` + `revoke truncate, trigger, references … from service_role`). Usar la VIGENTE: es la de las 11 tablas más nuevas y es la de menor privilegio.
- [ ] Crear supabase/migrations/20261121000000_nomina_catalogo_rls.sql con un encabezado que explique por qué existe (el plan 2026-09-18 omitió las sentencias en su Task 1; las tablas están vacías; la llave anon no llega hoy pero esto es defensa en profundidad) y, para cada una de rrhh_conceptos, rrhh_concepto_bases, rrhh_concepto_tramos y rrhh_concepto_escalas, las cuatro sentencias: enable row level security / revoke all from anon, authenticated / grant select, insert, update, delete to service_role / revoke truncate, trigger, references from service_role.
- [ ] Abrir la migración con un bloque que FALLE FUERTE si las tablas no existen: `do $$ begin if to_regclass('public.rrhh_conceptos') is null then raise exception 'Corré primero 20260918000000_nomina_catalogo_conceptos.sql'; end if; end $$;`. No usar `if exists` silencioso: nadie confirmó todavía que 20260918 haya corrido en la nube (ver G3), y una migración que no hace nada y no lo dice es exactamente el fallo silencioso que el repo prohíbe.
- [ ] No envolver en `begin/commit` si se usa el bloque `do`: revisar que el archivo corra tres veces seguidas sin error (todas las sentencias son idempotentes por naturaleza).
- [ ] Crear supabase/migrations/verificar-20261121-nomina-catalogo.sql, de SOLO LECTURA, con el molde de verificar-20261023-permisos.sql: (a) `select relname, relrowsecurity from pg_class where relname in (las cuatro)` esperando cuatro filas en true; (b) `select grantee, table_name, privilege_type from information_schema.role_table_grants where table_name in (las cuatro) and grantee in ('anon','authenticated')` esperando CERO filas; (c) la misma consulta para `service_role` esperando solo SELECT/INSERT/UPDATE/DELETE; (d) `select count(*)` de cada tabla, para dejar escrito que estaban vacías.
- [ ] Probar contra Postgres en Docker, con el procedimiento del repo: levantar postgres:17, correr todas las migraciones en orden tres veces seguidas, y después el verificador.

**Si sale mal.** Bajo. Las cuatro tablas están vacías y ningún código las consulta todavía, así que ni un grant de menos puede romper una pantalla. El único riesgo real es otorgar de más por copiar el `grant all` viejo: si el Plan 2 nunca necesita TRUNCATE sobre el catálogo, dárselo es conceder un borrado masivo del catálogo de conceptos de todas las empresas a una sola llamada mal escrita.

**Corrección del escéptico — rompe_la_tarea.** El `como_se_verifica` no puede dar nunca el resultado que declara ("esperado: ninguna línea FALLA"). Sobre un `postgres:17` recién levantado los roles `anon`, `authenticated` y `service_role` NO existen, y supabase/migrations/20240102000000_grants.sql abre con `GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;` → `ERROR: role "anon" does not exist`. Con `-v ON_ERROR_STOP=1` el archivo aborta, y a partir de ahí todas las migraciones con `revoke all on <t> from anon, authenticated` (más de 20 archivos, entre ellas 20260820000000_seguridad_revocar_anon.sql) fallan por lo mismo. Además el comando arranca el contenedor y entra directo al bucle, sin esperar a que Postgres acepte conexiones. Efecto secundario peor: el verificador de G1 consulta `role_table_grants where grantee in ('anon','authenticated')` esperando CERO filas, y sin esos roles devuelve cero filas SIEMPRE — verde falso.

*Qué hacer:* Copiar el procedimiento que el repo sí usa y que estos planes no copiaron: docs/superpowers/plans/2026-10-15-tramites.md:654-662 y docs/superpowers/plans/2026-10-11-pulse.md:672-680. Es decir: (a) esperar con `until docker exec pg-nomina-rls pg_isready -U postgres; do sleep 1; done`; (b) correr ANTES de toda migración un `do $$ begin if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if; if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if; if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if; end $$;`; (c) recién entonces el bucle de las tres pasadas. La misma corrección vale para los `como_se_verifica` de G5 y G6, que repiten el mismo procedimiento.


## Task G2: Guardián estructural: toda tabla creada desde el 2026-09-10 tiene que traer sus tres sentencias

`chico` · bloqueado por: nada · depende de G1

**Pasos:**

- [ ] Leer el molde: lib/rrhh/esquema.test.ts (lee supabase/migrations con readdirSync+readFileSync, filtra .sql, y busca con regex por sentencia) y la función `sinComentarios` de lib/rrhh/embebidos.test.ts:90. Reusar `esCopiaDeConflicto` de lib/copias-de-conflicto.ts, como hacen esquema.test.ts y motor/pureza.test.ts.
- [ ] Crear lib/empresas/rls-tablas-nuevas.test.ts. Quitar los comentarios ANTES de buscar (regla del repo): un `-- create table rrhh_x` comentado no puede contar como tabla creada, y un `-- revoke all on rrhh_x …` comentado no puede contar como cumplido.
- [ ] Extraer de cada migración las tablas que crea: /create\s+table\s+(?:if\s+not\s+exists\s+)?([a-z_0-9.]+)/gi, quedándose con la parte después del punto si viene calificada.
- [ ] Exigir, para cada tabla creada en una migración cuyo nombre de archivo sea >= '20260910' (la fecha en que el repo adoptó el patrón), las tres sentencias en el MISMO archivo: `alter table <t> enable row level security`, `revoke all on <t> from … anon`, y un `grant … on <t> to … service_role`. El mensaje de fallo tiene que nombrar archivo, tabla y cuál de las tres falta — es lo que alguien lee a las dos de la mañana.
- [ ] Declarar el corte por ARCHIVO y con número, como hace ARCHIVOS_EXENTOS en lib/empresas/tablas.ts: una constante TABLAS_CUBIERTAS_POR_EL_REVOKE_MASIVO con las 31 tablas creadas antes del 2026-09-10, cada una con el archivo que la crea, y un comentario que explique que están cubiertas por el `revoke all on all tables in schema public from anon, authenticated` de 20260820000000_seguridad_revocar_anon.sql:38-46. No usar un simple `if archivo < fecha`: una lista con número obliga a tocar el test cuando algo cambia, y un umbral mudo deja agregar tablas viejas sin que nadie se entere.
- [ ] Agregar el test de no-vacuidad que el repo usa siempre (motor/pureza.test.ts:38-40): que la cantidad de tablas examinadas sea mayor que cero, y además que sea >= 24, para que un regex que deja de matchear no pase por verde.
- [ ] Mutation testing deliberado, obligatorio: borrar la línea 50 de supabase/migrations/20260927000000_google_workspace.sql (`revoke all on google_tenants from anon, authenticated;`), correr el test y comprobar que falla NOMBRANDO ese archivo y esa tabla; restaurar con git checkout. Repetir borrando la 49 (el enable RLS) y la 51 (el grant).

**Si sale mal.** Un guardián demasiado estricto que falle con las 31 tablas viejas obliga a desactivarlo, y un test desactivado no protege nada (es el argumento literal del comentario de TABLAS_CON_EMPRESA). Un guardián demasiado laxo —por ejemplo buscar `revoke all` en cualquier parte del archivo sin atarlo al nombre de la tabla— pasa en verde con una tabla descubierta, que es peor que no tenerlo porque da confianza falsa.

**Corrección del escéptico — rompe_la_tarea.** Contradicción interna que deja el guardián en rojo para siempre. El paso 4 exige las tres sentencias «en el MISMO archivo» que el `create table`, pero G1 las pone en supabase/migrations/20261121000000_nomina_catalogo_rls.sql, mientras que los cuatro `create table` viven en 20260918000000_nomina_catalogo_conceptos.sql (líneas 13, 77, 107, 140 — comprobado). El `como_se_verifica` dice «esperado PASS una vez mergeado G1»: no va a pasar, porque mergear G1 no cambia una línea de 20260918.

*Qué hacer:* Elegir una de las dos y escribirla: (a) que el guardián junte el texto de TODAS las migraciones y exija que las tres sentencias para la tabla T aparezcan en cualquier archivo con fecha >= la del archivo que la crea (es lo que describe la realidad: una migración correctiva es legítima); o (b) mantener la regla de mismo-archivo y declarar 20260918 en una lista explícita de excepciones que nombre 20261121 como el archivo que la repara, con el conteo de 4 tablas. La opción (a) es la que no obliga a tocar el test cada vez que se corrija una tabla vieja.

**Corrección del escéptico — rompe_la_tarea.** El número está mal: «una constante TABLAS_CUBIERTAS_POR_EL_REVOKE_MASIVO con las 31 tablas creadas antes del 2026-09-10». Corrí el conteo sobre las 62 migraciones quitando comentarios: son 50 tablas distintas creadas antes de esa fecha (activity_log, adjuntos_temporales, assets, audit_log, employees, license_assignments, licenses, portal_roles, portal_users, reclamo_adjuntos, reclamo_busquedas, reclamo_notas, reclamo_tipos, reclamos, rrhh_amonestaciones, rrhh_archivos, rrhh_ausencias, rrhh_avisos_enviados, rrhh_carpetas_archivo, rrhh_centros_costo, rrhh_comentarios, rrhh_competencias, rrhh_contratos, rrhh_contratos_documento, rrhh_departamentos, rrhh_dependientes, rrhh_documentos, rrhh_educacion, rrhh_empresas, rrhh_evaluacion_respuestas, rrhh_evaluaciones, rrhh_expediente, rrhh_feriados, rrhh_historial_laboral, rrhh_incapacidades, rrhh_movimientos, rrhh_parametros_legales, rrhh_periodos_vacaciones, rrhh_plantilla_tareas, rrhh_plantillas_contrato, rrhh_politicas, rrhh_proceso_tareas, rrhh_procesos, rrhh_puestos, rrhh_solicitudes, ticket_comments, tickets, tipo_endoso, user_portal_access, usuarios), y 28 desde el 2026-09-10. Si alguien escribe la lista de 31 que el plan dicta, quedan 19 tablas viejas sin declarar y el test nace en rojo — o, peor, el conteo declarado es una cifra que nadie volvió a comprobar.

*Qué hacer:* Cambiar «31» por «50» y por «28» la otra mitad del par, y agregar al paso de no-vacuidad el conteo real: `expect(nuevas.length).toBe(28)` y `expect(viejas.length).toBe(50)` en lugar de `>= 24`. Un conteo exacto es lo que obliga a tocar el test cuando se crea una tabla; un `>=` deja pasar la que falte.


## Task B7: Reexpresar las propiedades de lib/rrhh/ambito-escrituras.test.ts para los tres catalogos migrados

`mediano` · bloqueado por: código


## Task B8: Decidir y escribir que pasa con las tres altas de catalogo en el consolidado

`mediano` · bloqueado por: código


## Task B9: Escribir el archivo del plan y la regla de marcado, con su propia verificación

`mediano` · bloqueado por: código


## Task B10: Anotar en PENDIENTES.md el resultado de B1 a B5, no solo el de B6

`mediano` · bloqueado por: código


---

# Etapa 8 — PR 2 del Incremento 3: las 14 tablas que faltan


## Task C-A1: PR 2A — La migración del expediente: empresa_id en seis tablas, con DEFAULT temporal

`mediano` · bloqueado por: nada

**Pasos:**

- [x] Leer 20261101000000_rrhh_ausencias_empresa.sql entero: es el molde, paso por paso (columna nullable → backfill → preflight que aborta → NOT NULL → DEFAULT temporal → índice), todo en una transacción y con if not exists para correr tres veces seguidas.
- [x] Escribir 20261121000000 con las SEIS tablas de este PR: rrhh_contratos, rrhh_documentos, rrhh_movimientos, rrhh_historial_laboral (las cuatro con employee_id NOT NULL → backfill `update t set empresa_id = e.empresa_id from employees e where e.id = t.employee_id and t.empresa_id is null`), rrhh_contratos_documento (backfill por contrato_id → rrhh_contratos.empresa_id, en un segundo update DESPUÉS del de contratos) y rrhh_plantillas_contrato (no tiene persona: va a la empresa principal).
- [x] Si la decisión D2 queda en «historial laboral viaja con la persona», sacar rrhh_historial_laboral de esta migración y dejar las cinco; la tarea A5 lo refleja.
- [x] Reemplazar el índice único global rrhh_plantillas_contrato_nombre_uq por uno por empresa: drop index if exists, y create unique index on rrhh_plantillas_contrato (empresa_id, rrhh_normalizar_nombre(nombre)). Sin esto AISA no puede tener su propia plantilla con el mismo nombre.
- [x] Preflight antes del NOT NULL: un do $$ que cuente por tabla las filas que quedaron en null y haga raise exception con los conteos. Abortar deja la base intacta; descubrirlo en el set not null la deja a medias.
- [x] Índice por empresa_id en las seis. NO tocar rrhh_contratos_uno_vigente (es por employee_id, y una persona está en una sola empresa): dejarlo explicado en un comentario para que nadie lo "arregle".
- [x] Escribir 20261121000001 (seis alter … drop default) con la cabecera que diga que corre DESPUÉS del merge y por qué el default existió.
- [x] Escribir verificar-20261121-rrhh-expediente.sql con el molde de verificar-20261101: una fila por chequeo con columna `resultado` OK/FALLA — la columna existe y es not null en las seis; cero nulos; cero filas cuyo empresa_id difiera del de su employee_id (las cuatro con persona); cero contrato-documento que difiera del de su contrato; los seis índices; el índice único de plantillas es el nuevo y no el viejo; el default está puesto (ese chequeo espera que ESTÉ, y pasa a dar FALLA a propósito después del paso de quitarlo); y los conteos informativos por empresa y tabla. Dejar la plantilla Fecha / Quién / Commit al pie, en blanco, para llenarla al correrla.
- [x] Probarlas en Docker: `npm run pruebas:db:reiniciar`, y comprobar los cinco escenarios del molde (tres corridas seguidas idempotentes; una fila con employee_id inexistente aborta el preflight; un contrato-documento sin contrato aborta; con el default puesto un insert sin empresa_id funciona y cae en la principal; después de quitar el default el mismo insert falla con null value in column "empresa_id"). Pegar la salida en el reporte del PR.

**Si sale mal.** Un backfill mal escrito deja filas atribuidas a la empresa equivocada sin que nada avise — por eso el verificador compara fila por fila contra el employee_id y contra el padre. Un NOT NULL aplicado sin preflight deja la base a medias en producción, donde no hay respaldo ni ensayo (H15).

**Corrección del escéptico — rompe_la_tarea.** Falta el paso de los triggers updated_at, que es justamente el paso que el molde que A1 manda copiar dedica un bloque entero a explicar. set_updated_at() (20240101000000_init.sql:105-108) hace `new.updated_at = now()` SIN condicion, y 20261101000000 deshabilita rrhh_solicitudes_updated_at y rrhh_periodos_updated_at alrededor del backfill por eso mismo, con las consecuencias escritas. La receta que A1 enumera («columna nullable -> backfill -> preflight que aborta -> NOT NULL -> DEFAULT temporal -> indice») omite ese paso. Siete de las 14 tablas llevan exactamente ese trigger: rrhh_contratos_updated_at (20260822000000:121), rrhh_historial_laboral_updated_at (20260822000002:100), rrhh_contratos_documento_updated_at y rrhh_plantillas_contrato_updated_at (20260908000000:114 y :49), rrhh_procesos_updated_at y rrhh_proceso_tareas_updated_at (20260823000000:168 y :258) y rrhh_politicas_updated_at (20260907000000:61). El backfill de A1, B1 y C1 le pone fecha de hoy al updated_at de TODO contrato, documento de contrato, plantilla, historial, proceso, tarea y política — en produccion, sin respaldo (H15) y sin vuelta atras. Tiene consecuencia visible: getPlantillaActiva ordena por esa columna (contratos-documento-server.ts:76) y politicas.ts la trae en COLUMNAS para mostrarla en Catalogos, así que la bitacora de «ultima actualizacion» pasa a mentir en las tres pantallas.

*Qué hacer:* Agregar a A1, B1 y C1 el paso del molde: `alter table <t> disable trigger <t>_updated_at` antes de cada backfill y `enable` después, dentro de la misma transaccion, para las siete tablas listadas. Y agregar al verificador un chequeo de que ninguna fila quedo con updated_at = la fecha de la corrida. Agregar también, como hace el molde con rrhh_ausencias_tramite_guard, la frase que dice por que los dos guardianes que SI quedan activos son inocuos — lo comprobe: rrhh_contratos_documento_inmutable solo lanza si cambian cuerpo, hash, firmado_el, firmado_por_email o estado, y rrhh_documentos_tramite_guard solo si cambian tramite_id, employee_id, storage_path, tipo, nombre_original o tamano_bytes; un update que solo toca empresa_id pasa por los dos.


## Task C-A2: PR 2A — Registrar las seis tablas en el guardián y anotar las exenciones temporales

`chico` · bloqueado por: nada · depende de C-A1

**Pasos:**

- [x] Escribir primero el test que falla en lib/empresas/tablas.test.ts, con el molde del bloque «las seis tablas del dominio de ausencias llevan ámbito»: un it que recorra rrhh_contratos, rrhh_contratos_documento, rrhh_documentos, rrhh_movimientos, rrhh_historial_laboral y rrhh_plantillas_contrato y exija que estén en TABLAS_CON_EMPRESA. Correrlo y verlo fallar.
- [x] Agregar las seis a TABLAS_CON_EMPRESA con un comentario de bloque que diga de qué dominio son y que entran en el Incremento 3, PR 2A, igual que los bloques de Pulse, Trámites y Ausencias que ya están.
- [x] Agregar las seis a IDENTIDAD_DE_LA_TABLA (todas con ID: las seis tienen columna id). Es un Record<TablaConEmpresa, …>: si falta una, no compila.
- [x] Correr el guardián y ver que denuncia los 13 archivos de este PR. Anotarlos en ARCHIVOS_EXENTOS con el conteo EXACTO y el comentario «lo migra la Task A… de este plan». Tres de esos archivos YA tienen exención permanente y se INCREMENTAN, no se duplican: lib/rrhh/expediente-actions.ts de 1 a 8, lib/rrhh/actions.ts de 3 a 5, lib/rrhh/tramites/constancia-server.ts de 1 a 4. Los otros diez entran nuevos: contratos-documento-server.ts 9, contratos-documento-actions.ts 7, documentos-actions.ts 4, expediente.ts 3, tramites/tramites-server.ts 3, documentos-server.ts 2, detalle-actions.ts 2, boleta-actions.ts 1, catalogos.ts 1, tramites/tramites-actions.ts 1.
- [x] No tocar la entrada de lib/rrhh/analitica/analitica-server.ts (apariciones: 0): su helper usa variable y el guardián no lo ve. Lo migra A6.

**Si sale mal.** Un conteo de exención mal puesto apaga el guardián sobre un archivo entero sin que se note; el test lo compara con toBe, así que un número de más o de menos falla — que es justamente para lo que sirve.

**Corrección del escéptico — rompe_la_tarea.** El como_se_verifica no puede dar verde, y el `&&` hace que tsc ni siquiera corra. lib/empresas/tablas.test.ts contiene `it('ninguna exencion temporal quedo sin cumplir')`, que lee lib/empresas/tablas.ts y exige `.not.toMatch(/lo migra la Task/i)` (ademas de /migra(n)? la Task/i y /Tasks N a M/). El paso 4 de A2 manda escribir en ese mismo archivo el comentario «lo migra la Task A… de este plan». O sea: el propio paso de la tarea pone rojo el archivo de test que la tarea usa como prueba de que quedo hecha. `npx vitest run lib/empresas/tablas.test.ts && npx tsc --noEmit` sale con código distinto de cero y tsc nunca se ejecuta. Lo mismo vale para B1 y, si se corrige el hueco de C1, para C1.

*Qué hacer:* En A2, B1 y C1, partir el gate en dos: (a) `npx vitest run lib/empresas/tablas.test.ts -t 'exento'` y `-t 'ambito'` para los tests que SI tienen que pasar; (b) `npx tsc --noEmit` como comando aparte, no encadenado con &&. Y decir explicitamente, en la tarea, que `ninguna exencion temporal quedo sin cumplir` queda ROJO a proposito desde A2 hasta A6 (y desde B1 hasta B4, desde C1 hasta C3): es el semaforo del PR, no un fallo. Sin eso, la primera persona que corra el gate va a aflojar el comentario de la exencion para ponerlo en verde, y ahi el test deja de atrapar exenciones huerfanas para siempre.


## Task C-A3: PR 2A — Contratos, su documento y la plantilla, con ámbito (cierra H2)

`grande` · bloqueado por: nada · depende de C-A1, C-A2

**Pasos:**

- [x] Empezar por el grep, y no por esta lista: grep -rn "from('rrhh_contratos')\|from('rrhh_contratos_documento')\|from('rrhh_plantillas_contrato')" lib/ app/ | grep -v '\.test\.' — al planificar daban 24 en 5 archivos (contratos-documento-server 9, contratos-documento-actions 7, expediente.ts 3 de las cuales 2 son contratos, expediente-actions 4, catalogos.ts 1). Si tu grep da más, migralas igual y decilo en el reporte.
- [x] Escribir los tests que fallan antes de tocar nada. El que cierra H2: getContratoDocumento con ámbito de la empresa A y un contrato-documento de la empresa B devuelve null (y la página hace notFound), aunque se pase el uuid exacto. Más: el ámbito se aplica ADEMÁS del alcance, no en vez de él; y crear o firmar en consolidado falla con el mensaje del guard.
- [x] Migrar las lecturas a clienteConAmbito(ámbito).tabla(...) y las escrituras a db.insertar / db.escribir / db.borrar. El ámbito va PRIMERO en la firma, como en todo el PR 1.
- [x] getContratoDocumento pasa a recibir ámbito y filtra rrhh_contratos_documento por empresa EN LA CONSULTA, no después: el chequeo de alcance contra rrhh_contratos se queda además, no en vez.
- [x] getPlantillaActiva() pasa a recibir el empresaId de la persona del contrato (getDatosDelContrato ya lee e.empresa_id para la razón social y el RTN) y deja de ser .limit(1).maybeSingle() sobre todo el grupo. Es el caso que NO falla ruidosamente: en consolidado elegía en silencio la plantilla de otra empresa e imprimía su razón social. Sus dos llamadores son contratos-documento-actions.ts:58 y getVistaPreviaContrato (contratos-documento-server.ts:201). OJO: el getPlantillaActiva de lib/rrhh/tramites/plantillas-server.ts es OTRA función, sobre rrhh_tramite_plantillas, y no se toca.
- [x] getPlantillasContrato() pasa a recibir ámbito; app/portales/rrhh/catalogos/page.tsx:83 deja de llamarla sin argumentos.
- [x] getResumenPuestos (lib/rrhh/catalogos.ts:144-157) deja de cruzar contra el padrón ya acotado y lee rrhh_contratos con db.tabla. Su comentario actual —que explica por qué el cruce bastaba— hay que REEMPLAZARLO, no borrarlo: decir que ahora la tabla tiene columna propia y que el cruce dejó de ser la defensa.
- [x] Actualizar a TODOS los llamadores en esta misma tarea (las firmas cambian): derivá la lista vos mismo con grep -rln "getContratos\|getContratoVigente\|getContratoDocumento\|getContratosDocumentoDe\|getContratosPendientesDeFirma\|getPlantillasContrato\|getResumenPuestos" lib/ app/ --include='*.ts' --include='*.tsx' | grep -v '\.test\.'. Al planificar daban, además de los de arriba, lib/rrhh/pendientes-server.ts y app/portales/rrhh/colaboradores/[id]/page.tsx.
- [x] Bajar de ARCHIVOS_EXENTOS las entradas de los archivos migrados (y decrementar expediente-actions.ts de 8 a 4, que le quedan los 3 de movimientos más 1 de employees, hasta que A5 lo cierre).

**Hecha el 2026-11-21.** Lo medido, que no es lo planificado:

- El grep dio **24 consultas en 6 archivos**, no en 5: la sexta es `lib/rrhh/tramites/constancia-server.ts`, exactamente como decía la corrección del escéptico. Se migró acá, así que el `como_se_verifica` de esta tarea da 0 y no 1. El reparto real fue contratos-documento-server 9, contratos-documento-actions 7, expediente.ts 2, expediente-actions 4, catalogos.ts 1, constancia-server 1.
- `rrhh_contratos`, `rrhh_contratos_documento` y `rrhh_plantillas_contrato` quedaron en **cero** `.from()` fuera de `clienteConAmbito`. Quedan 19 consultas de las otras dos tablas: 13 de `rrhh_documentos` (C-A4) y 6 de `rrhh_movimientos` (C-A5).
- `ARCHIVOS_EXENTOS`: se BORRARON las tres entradas cumplidas (`contratos-documento-server.ts`, `contratos-documento-actions.ts`, `catalogos.ts`) y bajaron `expediente-actions.ts` 8→4, `expediente.ts` 3→1 y `constancia-server.ts` 4→3. El `hasta` de las que quedan pasó a nombrar la tarea correcta: los movimientos los cierra **C-A5**, no C-A3.
- **Un corte que el plan no pedía.** Las tres acciones del contrato llaman ahora a `motivoSinEmpresaActiva` antes de leer nada. Hacía falta: a `generarContratoDocumento` le basta la empresa de la persona del contrato —que en consolidado está perfectamente definida— así que el insert habría FUNCIONADO en silencio desde una franja que dice «solo lectura». No lo cubría `empresaParaEscribir`, porque la escritura va por `insertarEnEmpresa`.
- **El guardián de la regla de marcado se puso rojo**, y tenía razón: el testigo de B1 nombraba la defensa que esta tarea acaba de reemplazar. Se movió el testigo y se explicó el cambio en `docs/superpowers/plans/2026-11-20-frente-b-fugas.md`.
- Mutation testing: 7 mutaciones deliberadas, 7 muertas por el test que les corresponde (quitar el freno de cada una de las tres acciones; devolver la plantilla sin filtro de empresa; pedirla en paralelo con el contrato; insertar el documento por `getSupabase()` sin `empresa_id`; y quitar el `alcanzaA` de `getContratoDocumento`).

**Si sale mal.** Si getPlantillaActiva queda sin empresa, un contrato de AISA se imprime con la razón social y el RTN de MPL Asesores y nadie lo nota hasta que alguien lo firma. Si el filtro de empresa se pone en el chequeo posterior en vez de en la consulta, el dato sale igual de la base y H2 sigue abierto con otra forma.

**Corrección del escéptico — imprecision.** El conteo del primer paso no cierra y la lista de Files deja afuera un archivo real, así que el como_se_verifica de A3 devuelve 1 y no 0. El paso dice «24 en 5 archivos (contratos-documento-server 9, contratos-documento-actions 7, expediente.ts 3 de las cuales 2 son contratos, expediente-actions 4, catalogos.ts 1)»: eso suma 23, no 24. La que falta es lib/rrhh/tramites/constancia-server.ts:130, que hace `sb.from('rrhh_contratos').select('salario_base,moneda,fecha_fin')` — y ese archivo no esta en los **archivos** de A3 ni sus pasos lo mencionan. La aritmetica del plan ya asume que esa lectura se migra (A4 baja constancia-server de 4 a 1, y el 1 que queda es employees), pero la tarea que tiene que migrarla no la nombra.

*Qué hacer:* Agregar lib/rrhh/tramites/constancia-server.ts a los **Files:** de A3 y corregir el paso a «24 en 6 archivos», con constancia-server 1. Si se prefiere dejarla en A4 (donde ya se toca por sus 2 de rrhh_documentos), entonces el como_se_verifica de A3 no puede decir 0: tiene que decir 1, y decir cual.


## Task C-A4: PR 2A — Documentos con ámbito (expediente, trámites, constancias y boletas)

`mediano` · bloqueado por: nada · depende de C-A1, C-A2

**Pasos:**

- [x] Grep primero: grep -rn "from('rrhh_documentos')" lib/ app/ | grep -v '\.test\.' — esperado 13, en 6 archivos (documentos-actions 4, tramites-server 3, constancia-server 2, documentos-server 2, tramites-actions 1, boleta-actions 1).
- [x] Tests que fallan primero: obtenerUrlDescarga con el id de un documento de otra empresa devuelve el mismo "no existe o está fuera de tu ámbito" que el resto, no un enlace firmado; registrarDocumento en consolidado no escribe; el documento nuevo lleva el empresa_id del ámbito aunque el llamador mande otro.
- [x] Migrar las 13 a db.tabla / db.insertar / db.escribir / db.borrar.
- [x] constancia-server.ts ya está en ARCHIVOS_EXENTOS por nombreDelEmisor (lee employees por correo, sin ámbito, a propósito): bajar su número de 4 a 1, no borrar la entrada — borrarla hace que el guardián denuncie esa consulta legítima.
- [x] tramites-actions.ts:283 y constancia-server.ts:347 escriben rrhh_documentos dentro del flujo de trámites, que hoy escribe en consolidado aunque la franja diga «solo lectura» (deuda declarada, H7). No se arregla acá: usar db.insertarEnEmpresa con la empresa del trámite —que sale de la fila ya leída con ámbito— y dejar anotado en PENDIENTES que la incoherencia del consolidado sigue viva y es de otro frente.

**Hecha el 2026-11-21.** El grep dio exactamente las 13 en los 6 archivos previstos. Lo que no estaba previsto:

- **Dos pasos del enunciado partían de un estado viejo.** (1) El paso 4 decía «bajar constancia-server de 4 a 1»: C-A3 ya lo había bajado a 3, así que C-A4 lo llevó de 3 a 1 — mismo destino. Y de paso corrigió el texto de esa entrada, que hablaba de «el registro del PDF y su lectura» cuando eran un INSERT y un DELETE: no había ninguna lectura de `rrhh_documentos` en ese archivo. (2) El paso 5 manda anotar en PENDIENTES que la incoherencia H7 «sigue viva»: **no sigue viva**, se cerró el mismo día en `9fcf00e`. Su prescripción —`insertarEnEmpresa` con la empresa del trámite— sigue siendo la correcta, pero por otro motivo: el cerrojo del consolidado vive en la ACCIÓN a propósito, así que la capa server tiene que seguir siendo correcta con un ámbito consolidado; si `insertar` lanzara ahí, lo haría con el PDF ya subido y el número de constancia ya consumido. El paso también ubica mal la escritura: `tramites-actions.ts` no inserta en `rrhh_documentos`, lo hace `registrarAdjuntoEn` en `tramites-server.ts`.
- **El tercer test que pide el paso 2 afirma lo contrario de lo correcto, y además no es escribible.** Pedía «el documento nuevo lleva el empresa_id del ÁMBITO aunque el llamador mande otro». La empresa de un documento es la de SU PERSONA, no la de la franja: es lo que exige el chequeo 4 del verificador y **nada en la base lo sostiene** (no hay clave foránea compuesta). Con `db.insertar`, una franja en AISA sobre una persona de MPL deja una fila que MPL no ve ni puede borrar y que AISA sí. Se reemplazó por «lleva la empresa del colaborador» más «un employeeId de otra empresa no escribe». La otra mitad —que el envoltorio pisa un `empresa_id` del llamador— se escribió, pasó, y la mutación que debía matarla la dejó en VERDE: `registrarDocumento` no hace spread de `datos`, así que ese campo no llega nunca. Se borró y se anotó por qué; la propiedad vive donde se decide, en `lib/empresas/cliente.test.ts`.
- **Faltaba un corte que ninguna consulta podía dar.** `exigir()` solo miraba permiso y `alcanzaA`, que con alcance `'todos'` pasa para cualquier id. Eso convierte a `crearUrlSubida` —que NO consulta ninguna tabla, solo firma una URL de subida— en una puerta a la carpeta de cualquiera del grupo. Ahora `exigir` resuelve la persona con `empresaDelColaborador` y devuelve su empresa, que es con la que nace el documento. Es el mismo defecto que C-A5 ya documenta para el `exigir()` de `detalle-actions.ts`, en el mismo PR, y el plan no lo nombraba acá.
- **Un verbo nuevo en `clienteConAmbito`: `borrarConCodigo`.** `db.borrar` colapsa el SQLSTATE a un mensaje y `eliminarDocumento` necesita el 23503 para explicar que un documento es la constancia de una amonestación. La alternativa era la primera exención permanente de pura conveniencia sobre una tabla del expediente — que además habría chocado con el guardián de dominio que C-A6 va a escribir, porque el molde de `lib/rrhh/ambito-ausencias.test.ts` NO lee `ARCHIVOS_EXENTOS`.
- **`adjuntoYaRegistrado` se migró, no se eximió.** Es una sonda sobre un UNIQUE GLOBAL, así que acotarla parecía debilitarla. No pierde ningún caso alcanzable hoy (el llamador ya exige que el path sea de la carpeta de la persona de la sesión, y no existe flujo de traslado: `asignarEmpresa` no tiene llamadores y fallaría siempre), y lo que la lectura no vea lo ve la base: el 23505 que `registrarAdjuntoEn` ahora traduce a un aviso que dice qué hacer. Queda anotado en PENDIENTES que la pregunta manda el `storage_path` en la URL, contra la invariante I2 que el módulo de Casos sí cumple por rpc.
- **Dos tests estructurales se habrían quedado VERDES sobre código migrado**, afirmando nada: uno comparaba `indexOf('.delete()')` (que pasa a −1, menor que cualquier cosa) y otro recorría efectos con `continue`. Los dos se reescribieron para exigir que el efecto EXISTA.
- **Cuentas:** `ARCHIVOS_EXENTOS` pierde 5 entradas enteras y constancia-server baja de 3 a 1; queda UNA temporal del PR 2A (las 6 de `rrhh_movimientos`, `hasta: 'C-A5'`). `DEUDA_DEL_PR_2` baja de 20 a 13 — y `LINEA_BASE` se queda en 44, que es la señal de que el `alcanzaA` no se quitó al migrar.
- Mutation testing: 17 mutaciones deliberadas, 17 muertas por el test que les corresponde.

**Si sale mal.** getVencimientos no tiene ningún llamador de producción hoy (solo lo usa lib/rrhh/tramites/expediente.test.ts): si se migra mal, nada lo detecta en pantalla. Migrarla igual y anotarlo; borrarla es otra discusión.


## Task C-A5: PR 2A — Movimientos, historial laboral, y las siete aserciones estructurales que esto rompe

`mediano` · bloqueado por: nada · depende de C-A1, C-A2

**Pasos:**

- [x] Grep primero: grep -rn "from('rrhh_movimientos')\|from('rrhh_historial_laboral')" lib/ app/ | grep -v '\.test\.' — esperado 8 (expediente-actions 3, actions.ts 2, expediente.ts 1, detalle-actions 2).
- [x] Migrar los movimientos con db.insertar (y db.insertarEnEmpresa donde la empresa sea la de la persona tocada y no la activa, como hace asignarJefe).
- [x] lib/rrhh/actions.ts baja de 5 a 3 en ARCHIVOS_EXENTOS (le quedan sus tres consultas de employees ya justificadas); lib/rrhh/expediente-actions.ts baja de 4 a 1 (le queda la detección de ciclos del organigrama).
- [x] rrhh_historial_laboral: aplicar lo que decida D2. Si lleva columna propia, migrar sus 2 consultas con db.* como las demás. Si viaja con la persona (mi recomendación), NO entra en TABLAS_CON_EMPRESA ni en la migración, y en cambio hay que CERRAR su guarda: `exigir()` de lib/rrhh/detalle-actions.ts:20-28 hoy solo comprueba alcanzaA(alcance, employeeId) y NO mira el ámbito, así que un admin_rrhh de otra empresa con alcance 'todos' puede escribir en la ficha de alguien que no debería ver. Resolver la persona con clienteConAmbito(ámbito).tabla('employees','id') antes de escribir, y dejarlo cubriendo también a rrhh_dependientes y rrhh_educacion, que comparten ese mismo `exigir` y están en el mismo archivo.
- [x] Arreglar las siete aserciones: edicion.test.ts:307 (adjuntarBoleta, documentos), 341 y 397 (asignarPuesto y asignarDepartamento, movimientos), 406 y 455; ambito-escrituras.test.ts:117 y 143. Cambiar la cadena buscada por la del verbo nuevo (p. ej. "db.insertar('rrhh_movimientos'") conservando la MISMA garantía: el orden de las dos escrituras, que es lo que el test protege. En solicitudes-actions.test.ts:115 la cadena ".from('rrhh_documentos')" está en la lista EFECTOS: reemplazarla, no quitarla — si se quita, mover el rechazo del consolidado detrás de esa escritura vuelve a pasar en verde.
- [x] Mientras estás ahí: el bloque de asignarPuesto/asignarDepartamento de edicion.test.ts (línea 331) recorta el fuente con fuente.slice(...) SIN quitar comentarios, al revés que sus vecinos de ese mismo archivo. Pasarlo por el mismo `codigo()` que ya existe arriba: si no, una mención de la tabla en un comentario hace pasar el test sin que el código haga nada.
- [x] Validar cada test tocado con mutation testing deliberado: invertir a mano el orden de las dos escrituras en el fuente y comprobar que el test se pone rojo; después deshacer.

**Si sale mal.** El modo de falla típico acá no es una fuga, es un test que se afloja: una aserción de orden reescrita como "contiene ambas cosas" deja pasar el offboarding que marca completado antes de dar de baja a la persona. Cada test tocado tiene que seguir rompiéndose al invertir el orden.

**Lo que se hizo, y las tres cosas que el plan no tenía.**

- **La tarea NO estaba bloqueada.** La decisión D2 ya estaba tomada cuando se corrió C-A1: `20261121000001` altera CINCO tablas y `rrhh_historial_laboral` no está entre ellas (línea 79 de este documento lo dice, y `lib/empresas/tablas.test.ts` lo fija con un test). Se aplicó la segunda rama del paso: la tabla no entra en `TABLAS_CON_EMPRESA` y lo que se cierra es su guarda.
- **Las aserciones eran OCHO, no siete, y una no estaba en la lista.** `edicion.test.ts:387` fija el literal `db.tabla('employees', 'departamento_id')`, y el paso de los movimientos lo cambia: la empresa del renglón sale de esa MISMA lectura acotada —`'departamento_id,empresa_id'`— en vez de costar un segundo viaje. Sin reponer ese literal, `npx vitest run` queda en rojo por un cambio que el plan declaraba medido entero. Su hermana `asignarPuesto` no tenía aserción gemela: ahora la tiene.
  Las otras dos de la lista del plan ya no aplicaban: `edicion.test.ts:307` (boleta) la arregló C-A4, y `solicitudes-actions.test.ts:115` quedó muerta en C-A4 junto con `rrhh_documentos` — su garantía la sostienen `.insertar(`/`.insertarEnEmpresa(`, que están en la misma lista `EFECTOS`.
- **`db.insertar` no servía, y la razón no es la que parece.** Con un ámbito de UNA empresa escribiría la empresa correcta; el problema es el consolidado, donde `empresaParaEscribir` LANZA y hoy estos flujos funcionan. Y el verificador (`verificar-20261121-rrhh-expediente.sql`, chequeo 4) exige que `rrhh_movimientos.empresa_id` sea la del `employee_id`, cosa que en la base no sostiene nada —ni FK compuesta ni trigger, a diferencia de `rrhh_tramites`—. Por eso las seis van por `insertarEnEmpresa` con la empresa de la PERSONA.
- **Tres tests se habrían aflojado en silencio, y el plan no los nombraba.** En `expediente-actions.test.ts` el bucle de «toda acción llama a un guard antes de escribir» hace `if (pos === -1) continue` sobre una lista de verbos que NO incluía los del cliente con ámbito: migrados los tres `.insert(`, `abrirContrato`, `registrarMovimiento` y `asignarJefe` se quedaban sin ninguna escritura que mirar, en verde. Lo mismo con `getSupabase()`, que desaparece de `registrarMovimiento`. La lista ahora cubre los once verbos del cliente, hay un test que compara esa lista contra la interfaz de `ClienteConAmbito`, y ningún bucle puede quedar vacío.
- **El quita-comentarios del paso 6 no era un no-op, y el helper que el paso nombraba no existía.** En `edicion.test.ts` el `codigo` de la línea 267 es una CONSTANTE de otro archivo (`boleta-actions.ts`) y está fuera del alcance de los bloques de `asignarPuesto`/`asignarDepartamento`; se escribió uno de módulo. Medido en los dos sentidos: borrando la escritura real y dejando sólo un comentario que la menciona, **sin** el filtro los 69 tests pasan en verde, y **con** el filtro caen cinco.
- **`detalle-actions.ts` no tenía NI UN test.** Siete acciones que escriben en la ficha de una persona, cero cobertura, y un `exigir()` que no miraba el ámbito. Ahora el guard resuelve la persona con `empresaDelColaborador` y hay cinco tests estructurales en `ambito-escrituras.test.ts`.

**Mutation testing (el paso 7), medido.** Once mutaciones deliberadas, once muertas por el test que les corresponde: invertir el orden de las dos escrituras en `asignarDepartamento` y en `asignarPuesto`; quitar la guarda `if (anterior !== null)`; quitar `empresa_id` del select; escribir la bitácora de `asignarJefe` antes de validar al colaborador; quitar el `empresaDelColaborador` de `detalle-actions`; escribir antes del guard en `agregarEducacion`; abrir el cliente antes del guard en `registrarMovimiento`; sacar un verbo de la lista de escrituras; pedir siempre el salario en `getMovimientos`; y quitarle el corte por alcance.

**Cuentas.** `ARCHIVOS_EXENTOS`: `expediente-actions.ts` 4→1, `actions.ts` 5→3, y la entrada de `expediente.ts` se BORRA (llegó a 0). No queda ninguna exención temporal del PR 2A: el campo `hasta` desapareció de las tres. `DEUDA_DEL_PR_2` 13→11 (`getMovimientos` y el `exigir` de `detalle-actions` pasan de (c) a (a)); `LINEA_BASE` sigue en 44, que es la señal de que el `alcanzaA` no se quitó al migrar. Suite 5902 → 5913, verde entera.

**Corrección del escéptico — rompe_la_tarea.** La suite NO tiene los 4 fallos preexistentes que el plan declara en estado_hoy §9 y usa como criterio de aceptacion. Corri `npx vitest run` entero en b266a90: 300 archivos pasados, 5727 tests pasados, CERO fallos. Corri también `npx vitest run lib/rrhh/edicion.test.ts lib/empresas/tablas.test.ts` por separado: 76/76 en verde. El como_se_verifica de A5 dice «la suite queda con los 4 fallos preexistentes de lib/rrhh/edicion* y ninguno mas»: tal como esta escrito, ese criterio AUTORIZA dejar cuatro tests rotos que hoy no existen, que es justo el modo de falla que la propia tarea A5 dice querer evitar («el modo de falla tipico aca no es una fuga, es un test que se afloja»).

*Qué hacer:* Cambiar el como_se_verifica de A5 por: «npx vitest run tiene que quedar en 5727 de 5727 en verde (ese es el estado de b266a90, medido). Cualquier fallo es de este cambio». Y borrar la frase de estado_hoy §9. Si alguien vio 4 fallos, fue en otro arbol o con archivos sin guardar: no es el estado del repo.

*Aplicada.* El criterio de cierre ya no autoriza ningún fallo. El número de b266a90 era 5727; en el commit del que arranca C-A5 (d506119, con lo que sumaron C-A1..C-A4) es **5902**, y C-A5 lo deja en **5913**.

**Corrección del escéptico — imprecision.** El conteo de aserciones no cierra y dos de ellas no son lo que el plan dice que son. El titulo y el porque hablan de «siete aserciones», pero los pasos tocan ocho: edicion.test.ts 307, 341, 397, 406 y 455 (cinco), ambito-escrituras.test.ts 117 y 143 (dos) y solicitudes-actions.test.ts 115 (una). El nueve de estado_hoy §7 si cierra sumando procesos-actions.test.ts:127, que hace B3. Ademas, el plan las describe todas como «el ORDEN de dos escrituras»: edicion.test.ts:406 no lo es (afirma que la guarda `if (anterior !== null)` va antes del movimiento), y edicion.test.ts:455 tampoco: ahi la cadena es el ANCLA de un slice dentro de bloqueMovimiento, con `expect(k, '<nombre> no escribe en la bitacora').toBeGreaterThan(-1)`. Si no se actualiza el ancla, el test falla con un mensaje que miente sobre la causa y manda a la proxima persona a buscar el bug en el código de produccion.

*Qué hacer:* Decir ocho en A5 (nueve contando la de B3). Y separar en el paso los tres casos: las cinco de orden de escritura, la guarda de 406, y el ancla de slice de 455 — esta ultima no se «adapta», se repone, o bloqueMovimiento deja de encontrar el bloque entero y los tres casos de CASOS fallan de golpe.

*Aplicada, y la cuenta seguía corta.* De las ocho, dos ya no existían al llegar acá (307 la cerró C-A4 y la de `solicitudes-actions.test.ts` quedó muerta con `rrhh_documentos`), y apareció una que el plan no tenía: el literal del SELECT en `edicion.test.ts:387`. El ancla de `bloqueMovimiento` se repuso, no se adaptó, y ahora el bloque pasa además por el quita-comentarios.


## Task C-A6: PR 2A — Cerrar el guardián, migrar la lectura de contratos de la analítica y escribir el despliegue

`mediano` · bloqueado por: nada · depende de C-A3, C-A4, C-A5

**Pasos:**

- [x] Crear lib/rrhh/ambito-expediente.test.ts con el molde de lib/rrhh/ambito-ausencias.test.ts (que el PR 1 dejó): por cada uno de los 13 archivos del dominio, que el fuente no contenga from('<tabla>') de las seis. Quitar comentarios antes de buscar, como manda la convención del repo, y validarlo con mutation testing (reponer un .from() y verlo fallar).
- [x] En lib/rrhh/analitica/analitica-server.ts cambiar SOLO la lectura de rrhh_contratos (línea 125) por clienteConAmbito(ámbito).tabla('rrhh_contratos', COLUMNAS_CONTRATO).eq('vigente', true), con el mismo aplicarAlcance y el mismo soloDelConjunto. Las de rrhh_evaluaciones y rrhh_procesos son del PR 2B: NO tocarlas, dejar el helper leer() para ellas y dejar la exención en 0 apariciones, actualizando su comentario para decir qué dos tablas le quedan.
- [x] Bajar de ARCHIVOS_EXENTOS todas las entradas temporales de este PR y comprobar que ninguna dice «lo migra la Task»: el test «ninguna exención temporal quedó sin cumplir» ya lo verifica sobre tablas.ts y cliente.ts.
- [x] Escribir en PENDIENTES.md el orden de despliegue del PR 2A con el mismo rigor que el del PR 1 (línea 1696): los cinco pasos, el aviso de bloqueo ACCESS EXCLUSIVE, y el aviso de vuelta atrás — pasado el paso 5 el default ya no existe y un rollback de Vercel deja al código viejo sin poder dar de alta nada, así que hay que reponer el default corriendo otra vez 20261121000000 ANTES de revertir.
- [x] Dejar en PENDIENTES, en el mismo bloque, la lista de lo que el PR 2A NO cierra todavía, con su consecuencia en una línea: desempeño y procesos siguen mostrando el grupo entero (PR 2B), archivos y políticas también (PR 2C).

**Si sale mal.** Si el test de dominio se escribe sin quitar comentarios, pasa a verde por una mención en prosa y deja de proteger. Si la exención de analitica-server se borra en vez de dejarse en 0, el guardián empieza a denunciar un archivo que todavía no se puede migrar y la próxima persona la vuelve a agregar sin entender por qué.

**Corrección medida — el «Si sale mal» era falso en su segunda mitad.** Borrar la entrada de `analitica-server.ts` de ARCHIVOS_EXENTOS NO hace que el guardián denuncie nada: ese guardián compara `texto.includes(".from('<tabla>')")` y en ese archivo la tabla viaja en una variable, así que el conteo es 0 con entrada o sin ella (comprobado borrando la línea y corriendo `tablas.test.ts`: 10 de 10 en verde). La entrada se conserva igual, pero por el motivo correcto: es el único sitio donde queda escrito por qué un archivo con lecturas de tenant declara 0. La PRIMERA mitad sí es cierta y se verificó al revés: ponerle `hasta` a esa entrada pone la suite en rojo el mismo día, porque el test «ninguna exención temporal sobrevivió a su tarea» cuenta `.from()` literales y da 0.

**Corrección medida — el paso 2, al pie de la letra, rompía cuatro garantías con test.** «Cambiar SOLO la lectura por `clienteConAmbito(…).tabla(…).eq('vigente', true)`» borra el troceo de ids que B4 había puesto en `leer()`, y con él los cuatro `it` del describe «el conjunto va en la CONSULTA, no solo en memoria (B4)». Se hizo distinto: `leer()` dejó de recibir el NOMBRE de la tabla para recibir CÓMO se arma su consulta base (`base: () => ConsultaRrhh`), así que el troceo, el `in('employee_id', …)` y el `soloDelConjunto` quedaron dentro del mismo helper y **ni una aserción de ese archivo cambió**. La variante que el plan pedía —y también la de «extraer el troceo a un helper compartido»— deja entre 3 y 4 tests rojos, porque el describe «el doble cerrojo, leído del fuente» recorta el fuente entre `const leer = async` y `const ventanas =` y esa ventana pasa a apuntar a otro código.

**Corrección medida — eran DOCE archivos de dominio, no trece.** El `git grep` del plan, corrido sobre `8b727d8`, devuelve trece rutas, pero una es `lib/rrhh/solicitudes-actions.test.ts`. El decimotercero real —`lib/rrhh/analitica/analitica-server.ts`— no aparece en ningún grep, porque ahí la tabla nunca estuvo escrita; va en el test, pero aparte y con el porqué dicho: su aserción pasa POR CONSTRUCCIÓN, pasaba antes de C-A6 y no prueba nada. Lo que sostiene ese archivo es la prueba de comportamiento sobre los filtros de la consulta.

**Lo que apareció de paso, y no estaba en el plan.** (1) En `solicitudes-actions.test.ts`, TRES entradas muertas de la lista EFECTOS —`".from('rrhh_documentos')"`, `getDisponible(` y `getIncapacidad`—, escondidas por un `if (pos === -1) continue`; la primera la mandaba reponer un paso de C-A5 que quedó marcado como hecho sin hacerse. Ahora una aserción falla si cualquier entrada deja de aparecer. (2) `lib/rrhh/detalle-server.ts` consultaba con `tabla: string` y `getSupabase()` crudo en la misma pantalla del expediente: su parámetro pasó a ser un tipo derivado, así que el día que Z8 le ponga `empresa_id` a cualquiera de sus tres tablas, la llamada deja de compilar. (3) El verificador del PR 2A no tenía el chequeo de triggers que el del PR 1 sí tiene: se agregó como chequeo 10 y los informativos pasaron a 11-16. (4) Cuatro sitios citaban mal los números de los chequeos del verificador.


## Task C-B1: PR 2B — Migración, verificador y guardián de desempeño y procesos

`mediano` · bloqueado por: nada

**Pasos:**

- [x] Misma estructura que A1, con cinco tablas: rrhh_evaluaciones, rrhh_amonestaciones y rrhh_procesos (employee_id NOT NULL → backfill desde employees), rrhh_evaluacion_respuestas (por evaluacion_id, en un update POSTERIOR al de evaluaciones) y rrhh_proceso_tareas (por proceso_id, posterior al de procesos).
- [x] No tocar rrhh_procesos_uno_abierto ni el unique (evaluacion_id, competencia_nombre): el primero es por employee_id y el segundo por el padre; ninguno cruza empresas. Dejarlo dicho en un comentario.
- [x] Preflight, NOT NULL, DEFAULT temporal e índices por empresa_id en las cinco. Verificador con los mismos chequeos, más uno por cada derivada: cero respuestas cuyo empresa_id difiera del de su evaluación, cero tareas cuyo empresa_id difiera del de su proceso.
- [x] Probar en Docker con npm run pruebas:db:reiniciar y los cinco escenarios. — **El comando de este paso NO se corrió, y la casilla no lo tapa:** no hay demonio de Docker en el entorno, y además `pruebas:db:reiniciar` está probablemente roto desde el 2026-11-21 por el freno de `20261121000002` (ver `docs/pruebas-local.md`). Lo que sí se hizo, igual que en C-A1, es un Postgres 16 local con las 65 migraciones anteriores corridas desde cero y los cinco escenarios del molde más cinco propios. La sustitución está declarada también en el plan maestro; acá se dice para que la casilla no afirme por su cuenta algo que no pasó.
- [x] Agregar las cinco a TABLAS_CON_EMPRESA y a IDENTIDAD_DE_LA_TABLA (las cinco con ID), con su test que falla primero, y anotar en ARCHIVOS_EXENTOS los 7 archivos del PR con su conteo: desempeno-actions 9, procesos-actions 8, procesos-server 5, desempeno-server 4, autoevaluacion-actions 4, autoevaluacion-server 2, avisos-server 1. OJO con avisos-server.ts: el PR 1 lo sacó de la lista a propósito, así que esta es una entrada NUEVA y temporal, y B4 la borra entera.

**Si sale mal.** El backfill de las dos derivadas tiene que correr DESPUÉS del de sus padres en el mismo script; al revés deja todo en null y el preflight aborta la migración entera (que es el comportamiento correcto, pero cuesta una ronda).

**Corrección medida — el paso 5 arrastra trabajo que el plan le da a C-B4, y no es opcional.** Meter las cinco tablas en `TABLAS_CON_EMPRESA` vuelve `never` al tipo derivado que C-A6 dejó en la analítica (`Exclude<TablaDeLaFoto, TablaConEmpresa>`) y `tsc` corta en el sitio de llamada: `Argument of type '"rrhh_evaluaciones"' is not assignable to parameter of type 'never'`. O se migran las dos lecturas de la analítica acá, o hay que aflojar el guardián que C-A6 puso para este momento exacto. Se migraron, con prueba de comportamiento sobre los filtros de cada consulta y cuatro mutaciones que la matan. C-B4 ya no tiene que «quitar el helper de la analítica»: lo que le queda es el despliegue.

**Corrección medida — el nombre del archivo que pedía el plan ya estaba tomado POR EL PLAN.** `20261122000000` es también el número que el plan maestro le reserva a `20261122000000_rrhh_parametros_maternidad.sql` (tarea G8). Dos archivos con la misma versión rompen la CLI de Supabase, que la usa como llave primaria de `supabase_migrations.schema_migrations` (cabecera de `scripts/pruebas/db.mjs`). Se usó `20261130`, la fecha real.

**Corrección medida — el índice del paso 2 ya no se llama así.** El plan manda no tocar «el unique (evaluacion_id, competencia_nombre)»; `20260909000000_rrhh_autoevaluacion.sql` lo reemplazó por `rrhh_evaluacion_respuestas_uq (evaluacion_id, competencia_nombre, origen)` al abrir la autoevaluación. La instrucción es correcta, el nombre no. Medido contra el catálogo de un Postgres con las 65 migraciones anteriores corridas, no leyendo el archivo de origen.

**Lo que faltaba en los cinco pasos.** (1) Los DOS registros estructurales que la suite exige por cada migración nueva: un testigo en `verificar-estado-base.sql` (`lib/operacion/verificador-estado.test.ts`) y una fila en `docs/operacion/migraciones-corridas.md` (`lib/operacion/registro-migraciones.test.ts`). Sin ellos la suite queda roja, y el plan no los nombra. (2) El chequeo del ESTADO de los triggers en el verificador —el que al PR 2A hubo que agregarle después, en C-A6— y el freno de la migración de quitar el default, que en el PR 2A se puso después de que el archivo se corriera por error. Los dos vienen de fábrica acá. (3) La cuarta trampa en `ROLLBACK.md`, escrita el día en que el archivo nace y no el día del deploy, que es la lección de la de IT Manager: existía desde el 2026-09-11 y estuvo sin escribir hasta el 2026-11-21.


## Task C-B2: PR 2B — Evaluaciones, respuestas y amonestaciones (cierra /portales/rrhh/desempeno)

`grande` · bloqueado por: nada · depende de C-B1

**Pasos:**

- [ ] Grep primero: grep -rn "from('rrhh_evaluaciones')\|from('rrhh_evaluacion_respuestas')\|from('rrhh_amonestaciones')" lib/ app/ | grep -v '\.test\.' — esperado 20 en 5 archivos.
- [ ] Tests que fallan primero. El de la pantalla es el criterio de aceptación y va explícito: getEvaluaciones y getAmonestaciones con ámbito de la empresa A no devuelven ni una fila de una persona de la empresa B, con alcance 'todos'. Más: el encadenado Ámbito ∩ Alcance registra los DOS filtros; crear o firmar en consolidado falla con el mensaje del guard; aprobar algo que ya no está en tu ámbito no reporta éxito.
- [ ] Migrar las 20 consultas. Las respuestas que vienen por join embebido (respuestas:rrhh_evaluacion_respuestas(...) en desempeno-server.ts:193 y 247) se quedan como están: cuelgan de una fila padre ya filtrada y el diseño las cubre por inducción (§9.1). Lo que se migra son las 3 lecturas/escrituras directas de respuestas en los dos archivos de acciones.
- [ ] Cambiar la página: getEvaluaciones(ámbito, alcance, email) y getAmonestaciones(ámbito, alcance), con el ámbito primero. El ámbito ya está en el destructuring de la línea 29; hoy solo se usa para getColaboradores.
- [ ] lib/rrhh/avisos-server.ts:461 lee rrhh_evaluaciones desde el cron, que no tiene empresa activa: arma su ámbito con las empresas activas, igual que ya hace el resto de ese archivo desde el PR 1 (ambitoVarias sobre getEmpresas()). No capturar la excepción de ambitoVarias con lista vacía: tiene que fallar fuerte y decir que es configuración.

**Si sale mal.** getPoliticaAutoevaluacion decide QUIÉN VE la nota que alguien se puso a sí mismo y hoy falla cerrado. Esa función es de rrhh_politicas y la migra el PR 2C: si acá se la toca de paso, se arriesga a invertir ese fallo cerrado sin querer. Dejarla como está y anotarlo.


## Task C-B3: PR 2B — Procesos y tareas (cierra /portales/rrhh/procesos)

`mediano` · bloqueado por: nada · depende de C-B1

**Pasos:**

- [ ] Grep primero: grep -rn "from('rrhh_procesos')\|from('rrhh_proceso_tareas')" lib/ app/ | grep -v '\.test\.' — esperado 13 (procesos-actions 8, procesos-server 5).
- [ ] Tests que fallan primero: getProcesos con ámbito de A no devuelve procesos de personas de B; getTareas(procesoId) de un proceso de B con ámbito de A devuelve []; completarTarea sobre una tarea de B no reporta éxito.
- [ ] Migrar las 13. getTareas(procesoId) pasa a recibir el ámbito —hoy no recibe nada más que el id— y getProcesosAbiertosParaIt (que la usa desde IT Manager) ya tiene uno.
- [ ] NO cambiar el orden de los parámetros de getProceso(alcance, ámbito, id, hoy): el docstring de procesos-server.ts:271 explica que el orden literal 'getProceso(alcance,' lo verifica procesos-actions.test.ts, y reordenar rompe esa aserción sin ganar nada.
- [ ] Arreglar la aserción de procesos-actions.test.ts:127, que busca from('rrhh_procesos') para comprobar que cerrarProceso da de baja a la persona ANTES de cerrar el proceso. Cambiar la cadena por la del verbo nuevo conservando la garantía, y validarla invirtiendo el orden a mano para verla fallar.

**Si sale mal.** cerrarProceso da de baja a la persona y cierra el proceso: si la aserción de orden se afloja al arreglarla, vuelve a ser posible un offboarding COMPLETADO de alguien que el sistema sigue considerando activo, que es justo lo que la planilla leería.


## Task C-B4: PR 2B — Cerrar el guardián, quitar el helper de la analítica y escribir el despliegue

`mediano` · bloqueado por: nada · depende de C-B2, C-B3

**Pasos:**

- [ ] Migrar las dos lecturas que quedan del helper (rrhh_evaluaciones y rrhh_procesos, analitica-server.ts:126-127) a clienteConAmbito(ámbito).tabla(...), con los mismos filtros, el mismo aplicarAlcance y el mismo soloDelConjunto.
- [ ] Borrar el helper leer() y, con él, la entrada { ruta: 'lib/rrhh/analitica/analitica-server.ts', apariciones: 0 } de ARCHIVOS_EXENTOS. Actualizar el docstring de getAnalitica (líneas 70-81), que hoy dice que contratos, evaluaciones y procesos «todavía NO» aplican el ámbito: pasa a ser el segundo cerrojo y no el único.
- [ ] Crear lib/rrhh/ambito-desempeno.test.ts con el molde de ambito-ausencias.test.ts, sobre los 7 archivos del PR, quitando comentarios antes de buscar y validado con mutation testing.
- [ ] Bajar las exenciones temporales (incluida la de avisos-server.ts, que se borra entera) y comprobar que ninguna dice «lo migra la Task».
- [ ] Escribir en PENDIENTES.md el orden de despliegue del PR 2B, con su aviso de vuelta atrás, y tachar de «Lo que falta» las dos filas de la tabla de las cinco pantallas que este PR cierra: desempeño y procesos.

**Si sale mal.** La analítica es la pantalla donde aterrizan admin_rrhh y analista_rrhh: si una de las dos lecturas migradas pierde el aplicarAlcance al reescribirla, una jefatura empieza a ver números de gente que no es de su equipo — el ámbito la protegería de la otra empresa pero no del resto de la suya.


## Task C-C1: PR 2C — Migración de archivos y políticas: PK compuesta, únicos por empresa y semillas replicadas

`mediano` · bloqueado por: decisión de MPL

**Pasos:**

- [ ] rrhh_carpetas_archivo y rrhh_archivos: columna, backfill a la empresa principal (carpetas) y desde la carpeta padre (archivos, en un update posterior), preflight, NOT NULL, DEFAULT temporal, índice.
- [ ] Reemplazar rrhh_carpetas_archivo_nombre_unico por uno sobre (empresa_id, rrhh_normalizar_nombre(nombre)): sin esto AISA no puede tener su carpeta «Formularios» porque MPL ya tiene una.
- [ ] rrhh_politicas: agregar empresa_id, backfillear a la principal, y CAMBIAR LA LLAVE PRIMARIA de (clave) a (empresa_id, clave) — drop constraint rrhh_politicas_pkey, add primary key (empresa_id, clave). Es el único cambio de PK de todo el Incremento 3; dejarlo escrito arriba del todo en la cabecera del archivo. Ninguna otra tabla la referencia por FK (lo verifiqué: grep "references rrhh_politicas" no devuelve nada), así que el cambio es local.
- [ ] REPLICAR las semillas por empresa activa, en la misma migración y con on conflict do nothing: insert into rrhh_politicas (empresa_id, clave, valor, unidad, etiqueta, descripcion) select e.id, p.clave, p.valor, p.unidad, p.etiqueta, p.descripcion from rrhh_empresas e cross join (las filas de la principal) p where e.activo. Lo mismo para las 3 carpetas sembradas y para la plantilla de contrato. Sin esto, una empresa nueva nace sin políticas (y guardarPolitica hace UPDATE, no upsert: devolvería «No existe la política» para siempre), sin carpetas y sin plantilla.
- [ ] Verificador: además de los chequeos de siempre, uno que diga que cada empresa activa tiene el MISMO conjunto de claves de política que la principal, y otro que diga que ninguna empresa activa se quedó sin carpetas ni sin plantilla. Ese chequeo es el que convierte la decisión D3 en algo comprobable.
- [ ] Probar en Docker, con dos empresas en el fixture, los cinco escenarios más uno propio: crear una tercera empresa y volver a correr la migración replica sus semillas sin duplicar las existentes.
- [ ] Agregar las tres a TABLAS_CON_EMPRESA, y en IDENTIDAD_DE_LA_TABLA poner rrhh_politicas con { columna: 'clave' } (como rrhh_avisos_enviados) — con la PK compuesta, db.escribir acota por clave Y por empresa, que es exactamente la llave. Actualizar en lib/empresas/tablas.test.ts la aserción que hoy dice toBe(tabla === 'rrhh_avisos_enviados' ? 'clave' : 'id'): ahora son dos tablas con columna 'clave'.

**Si sale mal.** Si las semillas no se replican, una empresa nueva nace rota de una forma que no avisa: getPoliticaAnticipacion falla ABIERTO (deja pedir vacaciones sin anticipación) y getPoliticaAutoevaluacion falla CERRADO (apaga la autoevaluación), las dos en silencio y cada una para el lado contrario.

**Corrección del escéptico — rompe_la_tarea.** A C1 le falta entero el paso de ARCHIVOS_EXENTOS que A2 y B1 si tienen. C1 agrega rrhh_politicas, rrhh_carpetas_archivo y rrhh_archivos a TABLAS_CON_EMPRESA, y en ese momento el guardian denuncia 5 archivos que nadie exento: lib/rrhh/archivos-actions.ts (6: lineas 64, 101, 137, 199, 234, 237), lib/rrhh/archivos-server.ts (3), lib/rrhh/politicas.ts (3), lib/rrhh/politicas-actions.ts (1: linea 50) y lib/rrhh/permisos-guiado/guiadas-server.ts (1: linea 43). Su como_se_verifica («npx vitest run lib/empresas/tablas.test.ts … en verde») falla. Y hay una trampa adicional que el plan si vio para constancia-server.ts pero NO para esta: guiadas-server.ts YA tiene una exencion PERMANENTE de 1 aparicion en tablas.ts (es `hayJefeVigente`, que lee employees sin ámbito a proposito). Con rrhh_politicas adentro de la lista, el guardian cuenta 2 en ese archivo.

*Qué hacer:* Agregar a C1 un paso simetrico al cuarto paso de A2: anotar en ARCHIVOS_EXENTOS las cinco entradas con su conteo exacto — archivos-actions 6, archivos-server 3, politicas.ts 3, politicas-actions 1 (nuevas), y guiadas-server.ts de 1 a 2 (INCREMENTO, no entrada nueva). Y en C3, al bajar las temporales, decir explicitamente que guiadas-server.ts vuelve a 1 y NO se borra: borrarla hace que el guardian denuncie la lectura legitima de employees que esa entrada cubre desde el Incremento 2.

**Corrección del escéptico — rompe_la_tarea.** La replicacion de semillas abre una ventana de caida en produccion que el plan no ve, y el DEFAULT temporal no la tapa. El sql_a_correr dice que 20261123000000 se corre ANTES del merge del PR 2C. Esa migración replica una fila de rrhh_politicas por empresa activa. Desde ese segundo, el código VIEJO sigue sirviendo trafico, y lib/rrhh/politicas.ts:62-69 hace `.eq('clave', CLAVE_ANTICIPACION).maybeSingle()` sin filtro de empresa: con 3 empresas activas eso devuelve el error de multiples filas de PostgREST, la funcion hace throw, y app/portales/rrhh/vacaciones/page.tsx:28 (que la llama directo) se cae para todo el mundo hasta que entre el merge. El plan describe esa caida como algo que C3 arregla en código, sin notar que la migración que la provoca corre ANTES de ese codigo. El DEFAULT temporal existe para el problema contrario (insert sin columna) y no hace nada aca.

*Qué hacer:* Partir 20261123000000 en dos. Antes del merge: columna, backfill a la principal, preflight, NOT NULL, DEFAULT, indices, cambio de PK a (empresa_id, clave) — pero UNA SOLA fila por clave, la de la principal, que es lo que el código viejo ya lee sin romperse. Después del merge y del deploy verde, un tercer script (20261123000002_rrhh_empresa_semillas.sql) que replica políticas, carpetas y plantilla por empresa activa, en el mismo paso donde hoy esta el quitar_default. Y mover a ese tercer script el chequeo del verificador «cada empresa activa tiene el mismo juego de claves», que antes del merge tiene que dar FALLA a proposito, igual que el chequeo del default lo hace al reves.

**Corrección del escéptico — imprecision.** depende_de: [] es falso, y la siembra de la plantilla esta en el PR equivocado. C1 manda replicar por empresa «las 3 carpetas sembradas y la plantilla de contrato», y su verificador comprueba que «ninguna empresa activa se quedo sin carpetas ni sin plantilla». Pero rrhh_plantillas_contrato recibe su empresa_id en A1, no en C1: la migración de C1 no puede escribir ni verificar esa columna si A1 no corrio. Peor: entre el merge del PR 2A y el del PR 2C, AISA y ACC tienen la columna pero ninguna fila propia (A1 solo backfillea las existentes a la principal), así que getPlantillaActiva reescrita por A3 —que el plan pide explicitamente SIN caida a la principal— devuelve null para esas empresas y la generacion de contratos queda muerta ahi durante semanas.

*Qué hacer:* Declarar depende_de: ['A1'] en C1, y mover la replicacion de la plantilla de contrato por empresa de C1 a A1 (en el paso de semillas que A1 hoy no tiene), junto con el chequeo correspondiente en verificar-20261121. C1 se queda con las semillas de políticas y carpetas, que si son suyas. O, si se prefiere no mover nada, decirlo en el plan como consecuencia aceptada y escribirlo en PENDIENTES: «desde el merge del PR 2A hasta el del PR 2C, AISA y ACC no pueden generar contrato».


## Task C-C2: PR 2C — Carpetas y archivos de empresa con ámbito (cierra /portales/rrhh/archivos)

`mediano` · bloqueado por: nada · depende de C-C1

**Pasos:**

- [ ] Grep primero: grep -rn "from('rrhh_carpetas_archivo')\|from('rrhh_archivos')" lib/ app/ | grep -v '\.test\.' — esperado 9 (archivos-actions 6, archivos-server 3).
- [ ] Tests que fallan primero: getArchivosDeEmpresa con ámbito de A no devuelve carpetas de B; urlDeArchivoDeEmpresa con el id de un archivo de B y ámbito de A devuelve null aunque su carpeta sea visible_para 'todos'; crear una carpeta en consolidado no escribe.
- [ ] Migrar las 9 a db.*. getArchivosDeEmpresa pasa a recibir (ámbito, alcanceTipo): el ámbito recorta de qué empresa son las carpetas, el TIPO de alcance sigue decidiendo qué carpetas ve esa persona — son dos filtros distintos y los dos se quedan. Actualizar el docstring del archivo, que hoy explica por qué no recibe Alcance, para que diga por qué sí recibe Ámbito.
- [ ] app/portales/rrhh/archivos/page.tsx:17 pasa a llamar getArchivosDeEmpresa(ámbito, alcance.tipo, …); el ámbito sale de requireRrhhPerms, que ya se llama en la línea 14.
- [ ] El .limit(2000) se queda: con el filtro de empresa el conjunto se achica, y bajarlo o quitarlo es otra decisión. Anotar en PENDIENTES que sigue siendo un techo sin order (la misma clase de problema que H17), para el frente que trate paginación.

**Si sale mal.** Si el filtro se aplica solo a las carpetas y no a los archivos, armarCarpetas los cruza en memoria por carpeta_id y el resultado parece correcto — hasta que urlDeArchivoDeEmpresa, que entra por el id del archivo, sirva el PDF igual.


## Task C-C3: PR 2C — Políticas por empresa, la siembra al crear una empresa, y cerrar el PR

`mediano` · bloqueado por: decisión de MPL · depende de C-C1

**Pasos:**

- [ ] Grep primero: grep -rn "from('rrhh_politicas')" lib/ app/ | grep -v '\.test\.' — esperado 5 (politicas.ts 3, politicas-actions.ts 1, permisos-guiado/guiadas-server.ts 1).
- [ ] Resolver el consolidado ANTES de migrar, porque es lo que decide la firma de las tres funciones: la política que aplica es la de la empresa de la PERSONA afectada, no la de la empresa activa. getPoliticaAnticipacion, getPoliticaAutoevaluacion y leerMaxHorasDiligencia pasan a recibir el empresaId de esa persona (sus llamadores ya lo tienen o lo pueden leer de la fila ya acotada), validado con alcanzaAEmpresa(ámbito, empresaId). Así maybeSingle vuelve a tener sentido: una fila por (empresa, clave).
- [ ] Tests que fallan primero, y el del consolidado es el importante: con ámbito { tipo: 'varias' }, getPoliticaAnticipacion de una persona de A devuelve la política de A y no lanza. Más: getPoliticas(ámbito) en consolidado lista las de las dos empresas con su columna de empresa; guardarPolitica no escribe en consolidado.
- [ ] getPoliticas() pasa a recibir ámbito; app/portales/rrhh/catalogos/page.tsx:81-83 pasa a llamar getPoliticas(ámbito) y getPlantillasContrato(ámbito) (esta última ya migrada por A3). La pantalla ya resuelve `empresaActiva` para el alta de catálogos: reutilizar ese mismo dato para rotular de qué empresa es cada política en consolidado.
- [ ] guardarPolitica sigue siendo UPDATE y no upsert (el comentario explica por qué: un upsert crearía una política con una clave inventada desde la pantalla), pero ahora acota por empresa: db.escribir('rrhh_politicas', clave, …), que lanza en consolidado y cuenta filas.
- [ ] Sembrar al crear una empresa: lib/portal-admin/empresas-actions.ts:20-27 hace un insert pelado en rrhh_empresas. Agregarle, en la misma acción, la copia de las políticas, las carpetas y la plantilla desde la empresa principal — la misma lógica que la migración, para que una empresa creada mañana no nazca rota. Test: crear una empresa deja exactamente el mismo juego de claves de política que tiene la principal.
- [ ] Dejar escrita la decisión sobre rrhh_parametros_legales: un comentario de bloque en lib/empresas/tablas.ts diciendo que NO lleva empresa_id porque son los días que fija la ley hondureña y valen igual para las tres razones sociales (§4, Grupo 5 del diseño), junto a rrhh_feriados, rrhh_competencias y rrhh_plantilla_tareas; y un test en lib/empresas/tablas.test.ts que afirme que esas cuatro NO están en TABLAS_CON_EMPRESA, con el motivo en el mensaje. Es lo que impide que el próximo informe lo vuelva a levantar como hallazgo.
- [ ] Crear lib/rrhh/ambito-empresa.test.ts sobre los 5 archivos del PR, bajar las exenciones temporales, y escribir en PENDIENTES.md el orden de despliegue del PR 2C más la nota de que desde ahora crear una empresa siembra sus políticas, carpetas y plantilla.

**Si sale mal.** Si las tres lecturas con maybeSingle se migran sin resolver la empresa de la persona, /portales/rrhh/vacaciones se cae en consolidado con un error de PostgREST que no dice nada útil — y el camino fácil de "arreglarlo" (poner .limit(1)) deja al portal aplicando en silencio la política de otra empresa, que es el mismo modo de falla de getPlantillaActiva.

**Corrección del escéptico — rompe_la_tarea.** El analisis del modo de falla nuevo es incorrecto en dos de las tres funciones, y las dos equivocadas son del tipo SILENCIOSO que el propio plan califica de peor. El plan dice (estado_hoy §6, el porque de C3 y el punto 2 del Review Focus) que «las tres lecturas hacen .eq('clave', …).maybeSingle()» y que las tres se caen ruidosamente. Abri las tres: (1) getPoliticaAnticipacion (politicas.ts:62-69) si: maybeSingle y throw. (2) leerMaxHorasDiligencia (permisos-guiado/guiadas-server.ts:41-50) usa maybeSingle PERO tiene `if (error) return null` en la linea 47: se traga el error de multiples filas y cae al valor por defecto de maxHorasDeDiligencia. No se cae: la política deja de aplicarse en silencio. (3) getPoliticaAutoevaluacion (politicas.ts:89-106) NO usa maybeSingle en absoluto: hace `.in('clave', [CLAVE_AUTOEVALUACION, CLAVE_AUTOEVALUACION_VISIBLE])` y después `filas.find(x => x.clave === clave)`. Con una fila por empresa, find se queda con la PRIMERA que devuelva PostgREST: elige en silencio la política de otra empresa. Es exactamente el modo de falla de getPlantillaActiva — y esa funcion decide QUIEN VE la nota que alguien se puso a si mismo, así que puede abrir el fallo-cerrado de una empresa con el valor de otra.

*Qué hacer:* Reescribir estado_hoy §6, el porque de C3 y el punto 2 del Review Focus: de las tres, UNA se cae ruidosamente (getPoliticaAnticipacion) y DOS fallan en silencio (leerMaxHorasDiligencia se traga el error y vuelve al default; getPoliticaAutoevaluacion elige una fila arbitraria con find). En los tests que fallan primero de C3, agregar el caso de getPoliticaAutoevaluacion: con dos empresas, una con la autoevaluacion apagada y otra encendida, la funcion tiene que devolver la de la persona y no la primera que llegue. Y sacar de leerMaxHorasDiligencia el `if (error) return null` o dejarlo escrito en el plan como deuda: una política que se apaga sin avisar no se distingue de una que no existe.


## Task Z8: rrhh_expediente, rrhh_dependientes y rrhh_educacion: la fuga que quedó fuera del inventario

`mediano` · bloqueado por: código

**Pasos:**

- [ ] Decidir el mecanismo: columna propia o acotado por employee_id contra el padrón ya leído con ámbito.
- [ ] Entra en el PR 2A o en un PR hermano; no se deja para después.


## Task C-X1: El reverso del cambio de llave primaria de rrhh_politicas

`mediano` · bloqueado por: código


## Task C-X2: Corregir PENDIENTES.md: las «108 consultas» del PR 2 son 92

`mediano` · bloqueado por: código


## Task C-X3: Decidir y escribir que pasa con el resto del expediente que viaja con la persona

`mediano` · bloqueado por: código


---

# Etapa 9 — Continuidad: que ningún acceso tenga un solo titular


## Task F1: Registro de accesos críticos con dos titulares por cada uno

`chico` · bloqueado por: decisión de MPL

**Pasos:**

- [ ] Crear docs/continuidad/accesos-criticos.md con una fila por acceso. El inventario ya está hecho desde el repositorio y es este, con su evidencia: (1) Supabase, proyecto mssdtyludtbjdijexunr, service role key — PENDIENTES.md:187 dice que el MCP no alcanza ese proyecto, o sea que vive en una cuenta sin compartir; (2) Vercel, proyecto del portal, 24 variables de entorno en tres entornos — los nombres salen de grep process.env sobre todo el código; (3) n8n en n8n.mplasesores.com: API key, credencial JWT 'Salesforce JWT account', credencial Header Auth 'Webhook Portal MPL' y los dos workflows; (4) Salesforce: org mpl.my.salesforce.com, External Client App 'n8n JWT MPL' (API n8n_JWT_MPL) y el usuario marcelo@mpl.hn; (5) el certificado JWT en C:\Users\IT\.mpl-certs\ (clave privada mpl_jwt.key y público mpl_jwt.crt, RUNBOOK_FASE0.md:26-30); (6) Google Cloud: el proyecto, la service account de GOOGLE_SA_EMAIL/GOOGLE_SA_PRIVATE_KEY y el cliente OAuth AUTH_GOOGLE_ID/AUTH_GOOGLE_SECRET con el que se loguea TODO el portal; (7) Google Workspace, super admin de mpl.hn, aisa.hn, acctpa.com y aisaasistencias.com, más el admin_subject de cada fila de google_tenants; (8) GitHub, la organización y el repositorio Portal-AppsMPL; (9) Hostinger hPanel y el FTP u270753484.localizadoc.com del mini-portal legado; (10) Resend y el dominio verificado mplasesores.com; (11) los DNS de mpl.hn y mplasesores.com; (12) el super administrador del portal (ver F2).
- [ ] Para cada fila escribir cuatro columnas y nada más: qué abre, quién es el titular hoy, quién es el SEGUNDO titular, y cuál es el camino de recuperación si los dos se pierden. Las dos últimas las contesta MPL: dejarlas con un '— pendiente, preguntado el AAAA-MM-DD' explícito en vez de vacías.
- [ ] Marcar cuáles de esos accesos NO tienen hoy forma de recuperarse sin la persona. Del repositorio salen tres seguros: el certificado JWT (RUNBOOK_FASE0.md:26 dice 'guárdalo en un lugar seguro' y PENDIENTES.md:190 dice que está fuera de OneDrive a propósito, o sea sin copia), el super admin del portal (F2), y el secreto N8N_WEBHOOK_SECRET, que solo existe en Vercel y en la credencial de n8n.
- [ ] NO copiar ningún valor de credencial al documento. Cada fila dice dónde está la credencial, no cuál es. El documento se commitea; las credenciales no.

**Si sale mal.** Que alguien pegue un valor de credencial en el documento y lo commitee: sería una fuga nueva en un repositorio que ya arrastra una (H10). Por eso el control del grep es parte de la verificación, no una recomendación.

**Corrección del escéptico — imprecision.** La evidencia de la fila (1) del inventario es inventada. El plan dice: «Supabase, proyecto mssdtyludtbjdijexunr, service role key — PENDIENTES.md:187 dice que el MCP no alcanza ese proyecto, o sea que vive en una cuenta sin compartir».

`grep -n MCP PENDIENTES.md` no devuelve NADA: la palabra no aparece en las 1835 líneas del archivo. Y la línea 187 dice otra cosa: «SQL corrido en Supabase (dice "Success") — la migración Fase 0 está aplicada en el stack **local**; falta confirmar que corrió en la Supabase nube (mssdtyludtbjdijexunr)». Eso habla de una migración sin confirmar, no de un acceso sin compartir. La inferencia «o sea que vive en una cuenta sin compartir» no se sostiene en ningún lado del repositorio.

En un plan cuyo propio apartado «LO QUE NO INVENTÉ» presume de no afirmar lo que no verificó, es el tipo de cita que hay que sacar.

*Qué hacer:* Borrar la cita a PENDIENTES.md:187 y la inferencia. La fila (1) se queda con lo que sí consta: el id del proyecto mssdtyludtbjdijexunr aparece en PENDIENTES.md:187, y la service role key la consume el portal vía SUPABASE_SERVICE_ROLE_KEY. Quién es el titular y quién más entra es una de las preguntas a MPL que la tarea ya tiene en lo_que_necesita_de_MPL — ahí es donde pertenece, no en una inferencia desde una línea que dice otra cosa.

**Corrección del escéptico — imprecision.** El control de cobertura de variables de entorno es necesario pero no suficiente, y el plan lo presenta como si cerrara el inventario. El grep de `process.env.X` sobre .ts/.tsx devuelve 24 nombres —lo corrí y da 24, el número es correcto— pero tres credenciales reales NO aparecen ahí:
- AUTH_GOOGLE_ID y AUTH_GOOGLE_SECRET: las lee NextAuth v5 por convención, nunca como process.env literal. Están en .env.local.example y son, como dice la propia fila (6) del inventario, «el cliente OAuth con el que se loguea TODO el portal».
- N8N_API_KEY: solo la usan los .js de legado-miniportal/scripts-n8n/ (inspect-workflows.js, update-n8n.js y ocho más) y .env.local.example. El grep la excluye por el --include=*.ts/*.tsx.
Así escrito, el control puede dar «cobertura completa» con tres accesos críticos sin fila.

*Qué hacer:* Ampliar el comando a las tres fuentes: el grep de process.env sobre .ts/.tsx, más `grep -ohE '^[A-Z0-9_]+=' .env.example .env.local.example | tr -d '='`, más `grep -rhoE 'process\.env\.[A-Z0-9_]+' legado-miniportal/scripts-n8n/*.js | sed 's/process\.env\.//'`, todo a un sort -u. Y corregir el dato de apoyo: .env.local.example documenta 16 nombres, no 14 (los conté: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET, AUTH_SECRET, NEXTAUTH_URL, N8N_API_KEY, CONSULTAR_POLIZAS_URL, RECLAMO_GM_WEBHOOK_URL, NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL, N8N_WEBHOOK_SECRET, IT_MANAGER_WEBHOOK_URL, IT_MANAGER_WEBHOOK_TOKEN, RESEND_API_KEY, CORREO_REMITENTE).


## Task F2: Un segundo super administrador del portal, con verificador

`chico` · bloqueado por: decisión de MPL

**Pasos:**

- [ ] Que MPL diga QUIÉN es el segundo super administrador (ver lo_que_necesita_de_MPL). No se inventa: dar super admin es dar el portal entero, incluidos los salarios por la vía de lib/rrhh/guard.ts:35.
- [ ] Crearlo desde /portales/admin/usuarios con el super admin actual, no por SQL. Si la pantalla no permite marcar super admin —comprobarlo abriéndola antes de escribir código—, hacerlo con un INSERT ... ON CONFLICT DO UPDATE idéntico al de 20260821000000_super_admin_guardrail.sql:12, que ya es idempotente.
- [ ] Escribir supabase/migrations/verificar-continuidad-super-admins.sql con el molde de supabase/migrations/verificar-20261101-rrhh-ausencias.sql: de SOLO LECTURA, una fila por chequeo con columna `resultado` OK/FALLA. Tres chequeos: (1) hay 2 o más filas con is_super_admin y active; (2) no hay dos super admins en el mismo dominio de correo —si los dos son @mpl.hn, perder el Workspace de mpl.hn los pierde a los dos, que es justo el escenario que esto cierra—; (3) el trigger portal_users_ultimo_super_admin sigue existiendo (pg_trigger).
- [ ] Agregar en app/portales/admin/usuarios/page.tsx un aviso visible cuando el conteo de super admins activos sea 1, con el texto de por qué importa. No es un bloqueo: es que el estado deje de ser invisible.
- [ ] Agregar el test del aviso junto a la pantalla, y validarlo con mutación deliberada: cambiar el `=== 1` por `=== 0` tiene que poner el test en rojo.

**Si sale mal.** Dar super admin a quien no corresponde abre el padrón de RRHH con salarios. Por eso la decisión es de MPL por escrito y no una elección técnica, y por eso el chequeo (2) obliga a pensar en el dominio y no solo en el número.

**Corrección del escéptico — rompe_la_tarea.** La verificación dice «Y `npx vitest run app/portales/admin` en verde». Lo corrí tal cual: devuelve «No test files found, exiting with code 1». No es que falte el test todavía — es que el comando no puede ponerse en verde ni después de escribirlo, porque vitest.config.ts declara include: ['lib/**/*.test.ts', 'components/**/*.test.tsx', 'app/**/*.test.ts', 'scripts/**/*.test.ts']. Bajo app/ solo entra `.test.ts`, NO `.test.tsx`. El paso 5 pide «agregar el test del aviso junto a la pantalla», y la pantalla es un componente: un `.test.tsx` en app/portales/admin/ quedaría excluido del `npx vitest run` completo y nadie se enteraría nunca de que no corre.

Agravante: el paso 4 dice poner el aviso en app/portales/admin/usuarios/page.tsx, que es un Server Component de 33 líneas que solo arma rolesByPortal y delega todo en <UsersPortalView>. La lógica del aviso y su test natural viven del lado del componente.

*Qué hacer:* El aviso va en components/portal-admin/users-view.tsx (o en un componente chico nuevo bajo components/portal-admin/), y el test en components/portal-admin/<nombre>.test.tsx, que vitest sí incluye. La verificación pasa a ser `npx vitest run components/portal-admin`. Si se insiste en dejar el cálculo del conteo en app/portales/admin/usuarios/page.tsx, entonces el test tiene que ser un `.test.ts` sobre una función pura extraída, no un render.


## Task F5: Respaldo real de los dos workflows de n8n, con guardián de frescura

`chico` · bloqueado por: un acceso

**Pasos:**

- [ ] Exportar los dos workflows vigentes desde n8n.mplasesores.com (MPL-Flujo-Reclamo-Gastos-Medicos y el de webhook path `consultar-polizas`) y reemplazar los dos archivos en legado-miniportal/referencias/.
- [ ] ANTES de commitear, revisar el export a ojo y con grep buscando secretos: un export de n8n trae la REFERENCIA a la credencial (id y nombre) pero no su valor, salvo que alguien haya escrito un token en un parámetro de nodo. Comprobarlo con `grep -nEi 'Bearer |api[_-]?key|secret|password|BEGIN PRIVATE KEY' <archivo>` y leer cada coincidencia.
- [ ] Escribir un test estructural, con el molde de lib/empresas/tablas.test.ts (leer el archivo, quitar comentarios no aplica aquí porque es JSON, pero sí parsear en vez de grepear a ciegas): para cada uno de los dos JSON, (1) todo nodo Salesforce y todo httpRequest contra salesforce.com usa un `nodeCredentialType`/`credentials` de tipo JWT, no `salesforceOAuth2Api`; (2) el nodo webhook tiene `authentication` distinto de `None`; (3) el conjunto de objetos de Salesforce que aparece en el export es exactamente el documentado en F3, para que agregar un objeto nuevo en n8n sin actualizar el permission set rompa el test en vez de romper producción.
- [ ] Validar el test con mutación deliberada: poner a mano `salesforceOAuth2Api` en una copia del JSON tiene que ponerlo en rojo; quitar el `authentication` del webhook, también.
- [ ] Dejar escrito en el registro de F1 cada cuánto se vuelve a exportar y quién lo hace. Un respaldo sin dueño vuelve a vencer.

**Si sale mal.** Commitear un export que sí traiga un secreto en un parámetro de nodo sería una fuga nueva. El grep del paso 2 no es opcional: es la verificación de que esta tarea no empeoró H10.

**Corrección del escéptico — rompe_la_tarea.** La verificación dice «`npx vitest run` incluye el test nuevo y está en verde», pero la tarea nunca dice DÓNDE vive ese test, y sus **Files:** son todos de legado-miniportal/ y lib/reclamos/. Si el test se escribe junto a los JSON que prueba —que es lo natural— no lo corre nadie: vitest.config.ts solo incluye lib/**, components/**, app/** y scripts/**, y legado-miniportal no está en ninguno. Además eslint.config.mjs:34 ignora 'legado-miniportal/**' entero. El test quedaría escrito, verde por no existir, y el respaldo volvería a vencer sin que nada avise.

*Qué hacer:* Nombrar el archivo en la tarea y ponerlo bajo un directorio que vitest recorra: lib/reclamos/workflows-n8n.test.ts, leyendo los dos JSON con readFileSync + JSON.parse por ruta relativa a la raíz (el molde de lectura de fuente es lib/empresas/tablas.test.ts). Agregar esa ruta a los **Files:** de la tarea.

Segundo, una precisión del criterio (2): el nodo webhook no tiene `authentication: 'None'` — lo parseé y la clave `authentication` sencillamente NO EXISTE en parameters (en el flujo de reclamos y en el de consultar-polizas). Una aserción escrita literal como `expect(p.authentication).not.toBe('None')` pasa en el archivo roto de hoy, y la mutación «quitar el authentication» tampoco la pondría en rojo. El criterio tiene que ser de presencia: `expect(p.authentication).toBeDefined()` y distinto de 'none'.


## Task F3: Salesforce: usuario de integración dedicado y permission set mínimo

`mediano` · bloqueado por: decisión de MPL

**Pasos:**

- [ ] Partir de la lista de objetos y permisos SACADA DEL CÓDIGO, que ya está medida y no hay que volver a adivinar. Lectura (Read + los campos que se consultan): Account (Id, Name, Identidad__c), Poliza_Detalle__c, Poliza__c, Dependiente__c, Case. Escritura (Create, nada más: ningún nodo hace update ni delete): Case, con el record type cuyo id es 012o0000000424bAAA y los campos Poliza__c, AccountId, Diagnostico__c, Nombre_Asegurado__c, Tipo_Reclamo__c, Valor_Reclamado__c, Fecha_Reclamacion__c, Dependiente__c. Lo demás del catálogo de camposreclamospolizaypolizadetalledelimitado.csv NO lo toca el portal.
- [ ] Escribir docs/continuidad/salesforce-integracion.md con esa tabla objeto→operación→campos, citando el nodo de n8n del que sale cada fila. Es lo que se le entrega a quien configure la org, para que el permission set no se arme de memoria.
- [ ] Pedir a MPL la decisión de licencia (ver lo_que_necesita_de_MPL). Si la respuesta es sí: crear el usuario de integración (p.ej. integraciones@mpl.hn), crearle un Permission Set con exactamente los permisos de la tabla y NADA de 'Modify All Data' ni 'View All Data', y asignárselo.
- [ ] Si la respuesta es no: la alternativa es pasar de la cuenta personal de marcelo@mpl.hn a la cuenta de servicio que YA existe en el Workspace para el portal, o a cualquier otra cuenta que no sea de una persona, y quitarle el perfil Administrador del sistema reemplazándolo por el permission set mínimo. Eso no cuesta una licencia nueva y quita los dos riesgos mayores (la salida de la persona y el privilegio total). Lo que no se puede hacer es dejarlo como está.
- [ ] ANTES de tocar la org, buscar y anotar —no asumir— tres cosas en la documentación vigente de Salesforce: (a) qué tipo de licencia de usuario admite el flujo JWT Bearer en una External Client App; (b) cómo se preautoriza a ese usuario en las Policies de una External Client App, que no son las mismas pantallas que las de un Connected App clásico (PENDIENTES.md:190 dice que los Connected Apps clásicos están deshabilitados en esta org); (c) si el record type 012o0000000424bAAA está disponible para el perfil del usuario nuevo, porque un record type no visible hace fallar el create con un error que no menciona el record type.
- [ ] Dejar escrito en PENDIENTES.md el estado REAL de la casilla :191, con fecha, en vez de la [x] que hoy afirma algo que no se hizo.

**Si sale mal.** Un permission set demasiado estrecho rompe la creación de reclamos en producción y el síntoma que llega al portal es solo 'El flujo respondió 500' (lib/reclamos/sync-sf.ts:110). Por eso el corte va con F4 y con una ejecución real antes de apagar la credencial vieja, nunca al revés.

**Corrección del escéptico — imprecision.** El paso 1 afirma que la lista de objetos y permisos «ya está medida y no hay que volver a adivinar», y enumera campos SOLO para Account. Un Permission Set de Salesforce se arma a nivel de campo (Field-Level Security): sin lectura sobre un campo que el SOQL pide, la consulta falla entera. Parseé los cuatro httpRequest del otro workflow y los campos que faltan en la tabla del plan son muchos y concretos:
- Dependiente__c: Id, Nombre__c, Estatus__c, Parentesco__c, Certificado__c, Nombre_Familiar__c, Poliza_Detalle__c.
- Case (lectura, nodo «Consultar Reclamos»): Id, CaseNumber, Subject, Status, CreatedDate, Nombre_Asegurado__c, Nombre_Asegurado__r.Name (relación, exige lectura del objeto relacionado), Nombre_Completo_Asegurado__c, Nombre_Dependiente__c, Tipo_Asegurado__c, Total_Reclamado__c, Diagnostico__c, Valor_Reclamado__c, Importe_Pago__c, Coaseguro__c, Deducible__c, Fecha_Reclamacion__c y más.
- Poliza__c se consulta por la relación Poliza_Principal__r, y Poliza_Detalle__c por el nodo «SOQL Query Polizas SF».
Dar por medida una lista que no está medida es exactamente lo que el riesgo_si_sale_mal de la tarea dice que rompe producción con el síntoma «El flujo respondió 500».

*Qué hacer:* Dos cosas. Primera: el paso 1 deja de afirmar que está medida y pasa a decir que se mide — con un script sobre el export FRESCO (el de F5), extrayendo de cada nodo Salesforce su customObject/resource y de cada httpRequest el texto del SOQL, y sacando de ahí la lista de campos por objeto. Es mecánico y es lo que hace que el permission set no se arme de memoria, que es el objetivo declarado del paso 2.
Segunda: declarar depende_de: ['F5'], por lo que explico en orden_mal.


## Task F4: Salesforce: copia del certificado JWT y rotación sin cortar el flujo de reclamos

`mediano` · bloqueado por: un acceso · depende de F3

**Pasos:**

- [ ] Decidir con MPL dónde vive la copia (ver lo_que_necesita_de_MPL). Tres condiciones que el plan sí fija, porque son del repositorio y no de MPL: NO va al repositorio (RUNBOOK_FASE0.md:30 ya lo dice), NO va por chat ni correo, y tienen que poder abrirla al menos dos personas. Recomendación: el gestor de contraseñas de la empresa, si existe; si no, un archivo cifrado en un Drive compartido del Workspace cuyo acceso esté en el registro de F1.
- [ ] Verificar la copia restaurándola: copiar mpl_jwt.key a otra máquina y comprobar que `openssl rsa -in mpl_jwt.key -check -noout` dice 'RSA key ok' y que `openssl x509 -in mpl_jwt.crt -noout -enddate` devuelve la fecha esperada (10 años desde 2026-07-08). Una copia que no se probó no es una copia.
- [ ] Anotar la fecha de vencimiento del certificado en el registro de F1 y crear el recordatorio: no hay nada en el portal que avise, y un certificado de 10 años vence un día en que ya nadie se acuerda de que existe.
- [ ] Escribir el procedimiento de rotación en docs/continuidad/salesforce-integracion.md, con este orden, que es el único que no corta reclamos: (1) generar el par nuevo con el mismo comando del runbook; (2) dar de alta el certificado nuevo SIN quitar el viejo —hay que BUSCAR y anotar primero si una External Client App admite dos certificados a la vez o si hace falta una segunda External Client App en paralelo: no lo doy por sabido—; (3) crear en n8n una credencial 'Salesforce JWT account (nueva)' en vez de editar la vigente; (4) cambiar la credencial en los cuatro nodos UNO POR UNO (Buscar Poliza Detalle1, Obtener Datos de Poliza, Crear Reclamo Final, Datos del Reclamo), ejecutando el workflow a mano entre cada cambio; (5) recién con los cuatro andando, borrar la credencial vieja y el certificado viejo. La vuelta atrás en cualquier punto es volver a poner la credencial vieja, que sigue existiendo hasta el paso 5.
- [ ] Dejar anotado el valor de Environment en la credencial de n8n: Production, nunca Sandbox (RUNBOOK_FASE0.md:50 documenta el bug de 2026 por el que n8n fuerza test.salesforce.com en modo sandbox y Salesforce lo rechaza). Es el error que más tiempo cuesta diagnosticar y ya está pagado una vez.

**Si sale mal.** Cambiar los cuatro nodos de golpe y descubrir después que el usuario nuevo no está preautorizado deja los reclamos caídos sin camino de vuelta rápido. El procedimiento por nodo con ejecución entre medio es exactamente lo que evita eso, y es la parte del plan que no se puede saltear por prisa.


## Task F6: Quinto paso del asistente de offboarding: la cuenta de Google

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] Agregar un quinto paso 'Cuenta de Google' entre 'Licencias' y 'Resumen'. La página (app/portales/it-manager/offboarding/page.tsx) tiene que pasarle al asistente dos datos nuevos: si la empresa del empleado tiene tenant (tenantDeEmpresa) y si el rol puede suspender (puedeGoogle(role,'suspender')) y liberar (puedeGoogle(role,'quitar_licencia')).
- [ ] Reusar `CasillaLiberarLicencia` de components/it-manager/google/formularios.tsx, que ya existe justamente para compartir esa casilla y su explicación entre la ficha y el panel de huérfanas. No duplicar el texto: es la tercera pantalla que lo muestra y tienen que decir lo mismo.
- [ ] El orden de ejecución en handleConfirm es: PRIMERO confirmOffboarding (el RPC, que es atómico y es la verdad local), DESPUÉS suspenderGoogle con `nota` fija —algo como 'Suspendida al completar el offboarding desde IT Manager'—, `cerrarSesiones: true` y `liberarLicencia` según la casilla. No al revés y no en la misma transacción: Google puede estar caído y la baja interna no puede quedarse sin hacer por eso. Si el RPC falla, no se toca Google.
- [ ] Tratar el fallo de Google como PARCIAL, con el mismo criterio que ya usa suspenderGoogle (google-actions.ts: acumula fallos y devuelve 'La cuenta quedó suspendida, pero ...'): si el RPC salió bien y Google no, el asistente NO puede decir que falló la baja; tiene que decir que la baja se hizo y que la cuenta de Google quedó pendiente, con el enlace a /portales/it-manager/google.
- [ ] El hueco de permisos, que es lo que no se puede dejar implícito: `confirmOffboarding` exige `perms.canEdit`, que el rol `tecnico` tiene (20240115000000_portal_roles.sql:27), mientras que `suspender` y `quitar_licencia` son solo de `admin` (lib/google/permisos.ts). Cuando quien hace la baja es `tecnico`, el paso se muestra en modo informativo —no se oculta— con el texto de que esa parte la tiene que hacer un administrador, la cuenta va a quedar en el panel de huérfanas y el aviso de F7 la va a levantar. Nunca se manda la Server Action que el servidor va a rechazar.
- [ ] Cuando la empresa no tiene tenant, el paso se salta y el resumen lo dice, para no inventar un bloqueo donde no hay integración.
- [ ] Tests junto al componente: (a) con rol admin y tenant, confirmar llama a las dos cosas en orden; (b) con rol tecnico, confirmar llama SOLO al RPC y la pantalla muestra el aviso; (c) RPC bien + Google mal muestra el mensaje parcial y no el de error; (d) sin tenant, el paso no aparece. Cada uno validado con mutación deliberada (invertir el orden de las dos llamadas tiene que poner (a) en rojo).

**Si sale mal.** Si el paso de Google se mete DENTRO del resultado del RPC, un fallo de Google haría parecer que la baja no se hizo y alguien la repetiría: la segunda corrida encuentra la persona ya inactiva y los equipos ya liberados, y el resultado es ruido en activity_log. El orden y el mensaje parcial son la tarea, no un detalle.

**Corrección del escéptico — imprecision.** El paso 1 dice que la página «tiene que pasarle al asistente dos datos nuevos: si la empresa del empleado tiene tenant (tenantDeEmpresa)». No se puede: app/portales/it-manager/offboarding/page.tsx renderiza el asistente con TODOS los empleados activos del ámbito (`employees={activeEmployees}`), y el empleado se elige en el paso 1 del asistente, que es un componente cliente ('use client', useState empId). En tiempo de render del servidor no existe «la empresa del empleado», así que tenantDeEmpresa(empresaId) no tiene qué recibir.

*Qué hacer:* Pasar un mapa, no un booleano: `const tenants = await tenantsDeEmpresas(empresaIds)` —la función ya existe en lib/google/tenants.ts y es la que usa el panel de huérfanas— y mandarle al asistente el Set de empresa_id que tienen tenant activo. El asistente decide mostrar u ocultar el quinto paso cuando ya sabe qué empleado se eligió. El permiso sí es un booleano y ese sí se resuelve en la página: puedeGoogle(perms.role, 'suspender') y puedeGoogle(perms.role, 'quitar_licencia'); requireITManagerPerms() devuelve perms, y app/portales/it-manager/google/page.tsx:15 ya usa perms.role así.


## Task F7: Aviso diario de cuentas de Google activas de personas que ya salieron

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] Escribir el trabajo nuevo en un módulo propio de lib/it-manager (p.ej. lib/it-manager/huerfanas-aviso-server.ts): para cada tenant de tenantsDeEmpresas, listarUsuarios + leer employees de esa empresa + google_cuentas_esperadas, pasar por cruzarCuentas, y quedarse con activasDeSalidos. Es exactamente lo que hace app/portales/it-manager/google/page.tsx:26-50; se extrae esa lectura a una función compartida en vez de duplicarla, para que la pantalla y el aviso no puedan divergir.
- [ ] NO hace falta migración. Reusar rrhh_avisos_enviados con una clave nueva `google_huerfana:<employeeId>`: la tabla es genérica (clave text primary key, employee_id con FK a employees, empresa_id not null desde 20261101000000), y la primitiva es `reservarClave(db, clave, employeeId, empresaId, email)` en lib/rrhh/avisos-server.ts:242. Hoy NO está exportada: exportarla es el único cambio que necesita ese archivo. La reserva es lo que impide que el mismo correo salga todos los días hasta que alguien atienda, que es la forma más rápida de que todo el mundo aprenda a ignorar los avisos del portal (el comentario de avisos.ts:86 ya lo dice).
- [ ] Enganchar el trabajo como un sexto paso del endpoint que ya existe, /api/rrhh/avisos-diarios, con el mismo aislamiento que los otros cinco: su fallo no cancela a los demás ni la respuesta. El endpoint ya tiene la puerta de CRON_SECRET con comparación de tiempo constante y ya falla cerrado sin el secreto. La alternativa —un tercer cron en vercel.json— está descrita en decisiones_abiertas: el comentario del propio endpoint (route.ts:21) dice que el plan de Vercel limita cuántos crons se pueden declarar, y hoy hay dos.
- [ ] Mandar el aviso por el canal que ya existe: notificarTicket de lib/it-manager/notificaciones.ts usa IT_MANAGER_WEBHOOK_URL y es opt-in —sin la variable no hace nada y no rompe—. Agregar un evento nuevo al tipo EventoTicket o un segundo exportador con el mismo molde. El cuerpo del aviso lleva la cantidad y el correo de cada cuenta, la empresa, y el enlace a /portales/it-manager/google. NO lleva nombre y apellido: H25 ya documenta que los avisos diarios dejan nombres y correos en los logs de Vercel, y esto no puede agregar leña.
- [ ] Tests del módulo puro y del endpoint: (a) una cuenta nueva en activasDeSalidos genera reserva y aviso; (b) la misma cuenta al día siguiente NO genera un segundo aviso (la reserva choca con la clave primaria y devuelve duplicada); (c) si Google falla para un tenant, los otros tenants se avisan igual; (d) sin IT_MANAGER_WEBHOOK_URL no se manda nada y el trabajo reporta su estado sin lanzar. Cada uno con mutación deliberada: quitar el `reservarClave` tiene que poner (b) en rojo.
- [ ] Antes de encender: correr el trabajo una vez y mirar cuántas cuentas hay acumuladas hoy. Si son muchas, el primer aviso va a ser un muro; atender ese backlog a mano desde el panel antes de dejar el cron corriendo.

**Si sale mal.** Dos riesgos concretos. Uno: un aviso que se repite a diario entrena a la gente a ignorarlo — lo cierra la reserva. Dos: el trabajo llama a la API de Google una vez por tenant en cada corrida; si un tenant no está autorizado (acctpa.com y aisaasistencias.com hoy no lo están, según docs/google-workspace-configuracion.md:272) devuelve 403 en cada corrida, así que ese caso tiene que contarse como 'no se pudo consultar' y no como 'ninguna huérfana', que es justo la mentira que haría inútil el aviso.

**Corrección del escéptico — rompe_la_tarea.** El paso 1 dice: «Es exactamente lo que hace app/portales/it-manager/google/page.tsx:26-50; se extrae esa lectura a una función compartida en vez de duplicarla». Esa lectura es `db.from('employees')` y `db.from('google_cuentas_esperadas')` sobre un getSupabase() crudo (page.tsx:33 y :36). Sacarla de ahí rompe el guardián estructural de DOS maneras, y ninguna aparece en la lista de archivos de la tarea ni en su verificación.

(a) El módulo nuevo `lib/it-manager/huerfanas-aviso-server.ts` cae dentro de DIRS del guardián (lib/empresas/tablas.test.ts:19 incluye 'lib/it-manager'), no está en ARCHIVOS_EXENTOS, y contendría `.from('employees')` — que SÍ está en TABLAS_CON_EMPRESA (lib/empresas/tablas.ts:31). El test «ningún archivo no exento hace .from() directo sobre una tabla de tenant» pasa a rojo.

(b) app/portales/it-manager/google/page.tsx está exento con `{ ruta: ..., apariciones: 1 }` (lib/empresas/tablas.ts:358). Ese 1 cuenta solo el `.from('employees')` (google_cuentas_esperadas NO está en TABLAS_CON_EMPRESA). Si la lectura se va del archivo, el conteo medido baja a 0 y el test «cada exento tapa exactamente las consultas que declara» compara con toEqual, no con toBeGreaterThan — una de MENOS también falla. Rojo otra vez.

Y la verificación de la tarea (`npx vitest run lib/it-manager/huerfanas-aviso-server app/api/rrhh/avisos-diarios`) no corre el guardián, así que la rotura solo aparece en el `npx vitest run` completo, después del merge.

*Qué hacer:* El módulo nuevo NO extrae el `.from()`: lee el padrón por la puerta del repo, igual que ya hace el cron hermano. lib/rrhh/avisos-server.ts:103-114 es el precedente exacto: `const delaCorrida = await ambitoDeLaCorrida(ambito); const db = clienteConAmbito(delaCorrida); db.tabla('employees', 'id,first_name,last_name,email,status,empresa_id')`. google_cuentas_esperadas no es tabla de tenant, así que esa sí se sigue leyendo con getSupabase() sin exención.

Si además se quiere compartir de verdad la lectura con la pantalla (que es lo deseable, para que no diverjan), entonces la tarea tiene que incluir explícitamente: migrar app/portales/it-manager/google/page.tsx a clienteConAmbito y BORRAR su entrada de ARCHIVOS_EXENTOS en lib/empresas/tablas.ts:358 — borrarla, no bajarla a 0, porque el propio comentario del guardián dice que una exención sin uso se borra. Agregar lib/empresas/tablas.ts a los **Files:** de la tarea, y agregar `npx vitest run lib/empresas/tablas` a su como_se_verifica.

**Corrección del escéptico — rompe_la_tarea.** El paso 2 dice que exportar `reservarClave` «es el único cambio que necesita ese archivo». No lo es, y la propia verificación de la tarea lo desmiente. `reservarClave` solo RESERVA (escribe la fila con enviado_el en null). Quien escribe `enviado_el` es `confirmar(db, clave)`, en lib/rrhh/avisos-server.ts:264, y quien borra una reserva cuyo envío falló es `liberar(db, clave)`, en :272. Las tres son privadas: el grep de `^export` sobre ese archivo devuelve ResultadoAvisos:54, correrAvisosDeVencimiento:103, getDestinatariosRrhh:291, avisarOnboardingARrhh:332, avisarEvaluacionEnviada:386, ResultadoRecordatorios:426 y correrRecordatoriosDeFirma:447, y ninguna más.

Consecuencia 1: la verificación SQL de la tarea («una fila por cuenta avisada, con enviado_el no nulo») no se puede cumplir, porque nada en el módulo nuevo puede escribir enviado_el.
Consecuencia 2, peor: sin `liberar`, un fallo del webhook deja la reserva puesta para siempre. La clave es PRIMARY KEY, así que esa cuenta huérfana NO se vuelve a avisar nunca. El aviso se pierde en silencio, que es justo el modo de fallo que la tabla existe para evitar (la cabecera de 20260904000000_rrhh_avisos_enviados.sql lo explica: se reserva antes y se libera si el envío falla, a propósito).

*Qué hacer:* Exportar las TRES: reservarClave (:242), confirmar (:264) y liberar (:272). Y escribir el ciclo completo en el módulo nuevo, en el mismo orden que el cron de vencimientos: reservar → notificar → si salió, confirmar; si no salió, liberar. Agregar un quinto caso a los tests de la tarea: «si notificarTicket lanza, la reserva se libera y al día siguiente la cuenta se vuelve a avisar», validado con mutación deliberada (quitar el liberar tiene que ponerlo en rojo).


## Task F8: Pantalla de diagnóstico de la configuración de Google, que distingue 'no usa Workspace' de 'falta configurar'

`grande` · bloqueado por: nada

**Pasos:**

- [ ] Migración chica e idempotente: `alter table rrhh_empresas add column if not exists usa_google_workspace boolean;` con su `comment on column`. Nullable a propósito y con tres valores que significan cosas distintas: null = nadie decidió todavía; true = esta empresa debe tener Workspace conectado; false = esta empresa no usa Workspace y está bien así. Es lo que convierte 'no hay fila' en dos estados distinguibles. Va ANTES del merge.
- [ ] Poblar la columna con lo que el repositorio ya sabe y MPL confirma: mpl.hn y aisa.hn aparecen como tenants en uso; docs/google-workspace-configuracion.md:272 registra que acctpa.com y aisaasistencias.com tienen cero empleados y siguen sin delegación autorizada.
- [ ] Pantalla nueva bajo /portales/admin (super admin, con requireSuperAdmin: muestra admin_subject, que es el nivel de privilegio con el que el portal actúa en cada tenant). Una fila por empresa con cinco columnas, todas leídas en vivo: (1) usa_google_workspace; (2) fila en google_tenants (ausente / presente con activo=false / presente y activa, con dominio y admin_subject); (3) sonda real contra Google —un listarUsuarios acotado por tenant—, clasificada con traducirError de lib/google/errores.ts, que ya traduce el 401/403 a 'La cuenta de servicio no está autorizada en <dominio>. Revisá la delegación de todo el dominio'; (4) google_calendarios: hay fila, y el estado de la cola que ya calcula getCalendarioCompartido (al_dia / con_errores / sin_permiso); (5) cuántas licencias de esa empresa tienen google_sku_id.
- [ ] Arriba, un bloque de entorno que diga SOLO presencia, nunca valores: GOOGLE_SA_EMAIL presente sí/no, y GOOGLE_SA_PRIVATE_KEY válida sí/no reusando normalizarLlavePrivada de lib/google/llave.ts, que ya distingue 'falta' de 'no parece una llave PEM' —el tropiezo clásico de los \n escapados—. Ese bloque solo puede hablar del entorno en el que corre: hay que decir en pantalla que Preview y Development se comprueban abriendo la pantalla en un deployment de cada uno, porque desde Production no se ven.
- [ ] Pintar en rojo exactamente una combinación, que es la que hoy es invisible: usa_google_workspace = true y sin fila activa en google_tenants, o con fila activa y sonda en 403. En ámbar: usa_google_workspace = null. En gris: false. Cambiar el texto de SIN_TENANT para que, cuando la empresa esté marcada true, diga que falta la configuración y remita a esta pantalla, en vez de afirmar que la empresa no tiene Workspace.
- [ ] Tests: el módulo que arma las filas es puro sobre datos ya leídos (mismo molde que cruzarCuentas) y se prueba con las cinco combinaciones. Validar con mutación deliberada: cambiar el rojo por ámbar en el caso (true, sin fila) tiene que poner el test en rojo.
- [ ] Escribir el verificador supabase/migrations/verificar-continuidad-google.sql con el molde de verificar-20261023-permisos.sql: (1) la columna usa_google_workspace existe; (2) ninguna empresa activa la tiene en null; (3) toda empresa con true tiene fila activa en google_tenants; (4) toda fila de google_tenants apunta a una empresa con true.

**Si sale mal.** La sonda en vivo llama a Google una vez por tenant cada vez que se abre la pantalla. Es una pantalla de administración que se abre poco, pero hay que acotarla (un solo usuario por tenant, no el directorio entero) para no gastar cuota, y hay que distinguir 'no pude consultar' de 'todo bien': un timeout pintado de verde sería peor que no tener la pantalla.


## Task F9: Correr una vez, contra un tenant real, la lista de verificación de Google que nunca se ejecutó

`mediano` · bloqueado por: un acceso

**Pasos:**

- [ ] Crear un empleado de PRUEBA en el padrón, no usar uno real: la lista incluye suspender, resetear contraseña y cerrar sesiones.
- [ ] Correr los siete pasos de la lista de :365-:387 y los nueve de :391-:420, en orden, con admin.google.com abierto en otra pestaña, y marcar cada casilla en el documento con el resultado observado. Las casillas se marcan de verdad: éste es el frente que estrena la regla de que un plan de este repositorio tiene que servir para saber qué se hizo.
- [ ] Ejecutar sí o sí el paso :396 (forzar el rechazo por falta de puestos) y anotar el mensaje crudo de Google tal cual. Si no es 412 con razón `conditionNotMet`, corregir STATUS_SIN_PUESTOS y RAZON_SIN_PUESTOS en lib/google/licencias-escritura.ts en el mismo PR y devolver el total_units a su valor real.
- [ ] Ejecutar el paso :385 (entrar con un usuario de rol `tecnico` e invocar a mano una Server Action que no le corresponde) y confirmar que el servidor la rechaza con el mensaje de permisos. Es la prueba de que lo que protege es requireAccionGoogle y no que el botón esté oculto — y es el mismo hueco de permisos que F6 tiene que mostrar bien en el asistente.
- [ ] Anotar en el documento la fecha, quién lo corrió y el commit, que es justo lo que las plantillas de verificación de los Incrementos 1 y 2 tienen en blanco (H20). Sin esas tres cosas, la lista vuelve a quedar en el mismo estado que hoy.
- [ ] Borrar la cuenta de prueba al terminar y dejarlo anotado.

**Si sale mal.** Correr la lista contra un empleado real suspende a una persona que trabaja. El empleado de prueba no es una formalidad. Y el paso de forzar el rechazo por puestos toca un total_units real: devolverlo a su valor es parte del paso, no una limpieza posterior.

**Corrección del escéptico — rompe_la_tarea.** La verificación externa dice: «`grep -c '^\s*- \[ \]' docs/google-workspace-configuracion.md` devuelve 0 en esas dos secciones». Lo corrí sobre el archivo entero HOY, antes de que nadie haga nada: devuelve 0.

Las dos listas de verificación no son casillas. Son listas numeradas de markdown: la primera va de `1.` a `7.` (líneas 367-387) y la segunda de `1.` a `9.` (líneas 395-420). No hay un solo `- [ ]` en las 423 líneas del documento. O sea que la única comprobación externa de esta tarea pasa igual se haya ejecutado la lista o no — es vacuamente cierta, y es precisamente el defecto de método que el frente dice estar corrigiendo.

*Qué hacer:* Agregar un paso previo explícito: convertir los 16 pasos numerados de las dos secciones a casillas `- [ ]` (manteniendo el texto), y recién entonces marcarlas. Con eso el grep empieza a significar algo. Y cambiar la verificación a dos comandos que no puedan pasar por casualidad: `grep -c '^\s*- \[x\]' docs/google-workspace-configuracion.md` tiene que devolver 16, y `grep -c '^\s*- \[ \]' ...` tiene que devolver 0. El conteo de 16 del plan es correcto (7 + 9); lo que falla es el formato que el grep busca.


## Task Z9: Dejar rastro de lo que hace el super administrador, antes de que sean dos

`mediano` · bloqueado por: código

**Pasos:**

- [ ] Registrar en activity_log las acciones del super admin: alta de usuario, cambio de rol, asignación de empresa.
- [ ] Pantalla mínima que lo lea.


## Task F10: La credencial de Gmail de n8n y el destinatario fijo del aviso de reclamos

`mediano` · bloqueado por: código


## Task F11: Terminar en el panel de IT la distinción que F8 abre solo en el panel de admin

`mediano` · bloqueado por: código


## Task F12: Una pantalla para google_cuentas_esperadas, que es la sexta configuración manual sin puerta

`mediano` · bloqueado por: código


---

# Etapa 10 — Producto: lo vacío, lo móvil y el acabado


## Task H1: Expediente de decisión: qué pasa con Pólizas, Órdenes de Trabajo y Portal Cliente

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] Levantar el inventario verificado en el spec nuevo, con el comando que lo prueba al lado de cada dato: las dos páginas Construction y su fecha (git log -1 --format=%ci), el archivo único de cada lib/, la ausencia de ruta de Portal Cliente, los 7 roles sembrados (20260707...sql:17-35), las 4 tablas huérfanas (tipo_endoso, usuarios, adjuntos_temporales, audit_log) y los dos layout.tsx con guard vivo. Añadir que `inventario` y `nomina` también tienen url '#' en lib/portales.ts, así que el catálogo tiene cinco entradas muertas, no tres.
- [ ] Correr en el SQL Editor de la nube las consultas del bloque sql_a_correr (SQL-1) y pegar el resultado en el spec con Fecha / Quién / Commit. Son solo SELECT. Sin ese resultado no se puede elegir (c): el razonamiento de 2026-07-29-agrupar-seguros-design.md:188-207 dice que los accesos hay que revocarlos ANTES de sacar el módulo del catálogo, porque después quedan invisibles en el admin.
- [ ] Escribir la Opción (a) ESCONDER: quitar `polizas` y `ordenes-trabajo` del array `portales` de lib/portales.ts (lo que también los saca del admin de usuarios y de roles, según el comentario del propio archivo), borrar los seis archivos de app/portales/seguros/{polizas,ordenes-trabajo}/ y los dos lib/*/permissions.ts, ajustar lib/portales.test.ts. Dejar el esquema y los roles en la base, intactos. Consecuencia: la promesa desaparece de la pantalla en un PR chico y reversible; la basura de datos sigue, pero invisible y sin costo. Estimar: chico, medio día.
- [ ] Escribir la Opción (b) CONSTRUIR, con el Incremento 1 de cada módulo dibujado pero NO planificado: Pólizas-1 = lectura de pólizas por cliente reusando el webhook `consultar-polizas` que Reclamos ya usa (lib/reclamos/polizas.ts), tablero + detalle de solo lectura, sin escritura y sin tabla nueva; OT-1 = alta de una OT con el catálogo `tipo_endoso` que ya existe sembrado, cola por estado y la aprobación que `can_approve` (ya en portal_roles) habilita, con una tabla `ordenes_trabajo` nueva CON empresa_id y pasando por clienteConAmbito; Portal-Cliente-1 = no entra, porque es identidad externa (la tabla `usuarios` apunta a auth.users y hoy el portal no usa Supabase Auth) y es un proyecto aparte. Estimar cada uno en semanas, no en días, y decir que cada uno necesita su propio spec y su propio plan antes de empezar. Consecuencia: grande, y choca de frente con el core externo del punto siguiente.
- [ ] Escribir la Opción (c) DAR DE BAJA: todo lo de (a) más la limpieza del esquema (SQL-2), más la nota en PENDIENTES.md. Consecuencia: queda una base sin tablas fantasma y un catálogo que dice la verdad; si mañana se construyen, se vuelve a crear el esquema desde un spec nuevo, que de todos modos haría falta. Estimar: mediano.
- [ ] Escribir la sección que condiciona todo: docs/superpowers/specs/2026-09-04-entrega-reclamos-dev-externo-design.md:6-20 dice que una empresa externa está construyendo un core para sustituir a Salesforce, y Pólizas y Órdenes de Trabajo son justo los objetos de ese core. Plantear sin rodeos que construirlos en el portal puede ser trabajo tirado, y que la respuesta de MPL a esa pregunta decide entre (b) y (a)/(c).
- [ ] Cerrar con una recomendación explícita y fechada: (a) ahora, (c) cuando el resultado de SQL-1 confirme que no hay accesos vivos, y (b) solo si MPL responde que el core externo NO va a cubrir pólizas ni órdenes de trabajo.
- [ ] Añadir el spec a PENDIENTES.md con la pregunta pendiente y a quién se le hizo.

**Si sale mal.** Que el expediente salga sin el resultado de SQL-1 y la decisión se tome a ciegas: si (c) se ejecuta con accesos vivos, esos accesos quedan en la base invisibles en el admin e imposibles de revocar desde la interfaz, que es exactamente el caso que 2026-07-29-agrupar-seguros-design.md:188 advierte.

**Corrección del escéptico — rompe_la_tarea.** SQL-1 es una sola sentencia con cinco UNION ALL. En Postgres, si tipo_endoso, usuarios o adjuntos_temporales no existen —que es exactamente el escenario que H3 quiere detectar— la sentencia entera aborta con 42P01 y NO devuelve nada: ni el conteo de user_portal_access ni el de portal_roles, que son los únicos dos que deciden si (c) es seguro. El plan dice 'si las tablas devuelven error de relación inexistente... eso ya responde H3 de paso', pero el resultado es un mensaje de error sin ningún conteo, y el como_se_verifica de H1 exige 'el resultado de SQL-1 está pegado con fecha y nombre, no en blanco'.

*Qué hacer:* Partir SQL-1 en dos consultas independientes: (1) el UNION ALL de user_portal_access y portal_roles solamente, que son tablas que existen seguro desde 20240110000000_portal_users.sql; (2) los tres conteos de tablas huérfanas, cada uno en su sentencia, o envueltos en `select to_regclass('public.tipo_endoso')` para que la ausencia sea un NULL y no un error. Pedir que se peguen las dos salidas.


## Task H2: Aplicar la decisión sobre los módulos vacíos

`chico` · bloqueado por: decisión de MPL · depende de H1

**Pasos:**

- [ ] Si el camino es (b) CONSTRUIR: esta tarea no se ejecuta. Se abre un spec y un plan por módulo, en el formato del repo, y este frente queda cerrado con esa constancia escrita en PENDIENTES.md.
- [ ] Camino (a) o (c), paso común — SQL primero si es (c): correr SQL-2 en el SQL Editor ANTES del merge, y anotar en PENDIENTES.md Fecha / Quién / Commit. Revoca los accesos y borra los roles mientras todavía se ven en el admin.
- [ ] Escribir primero el test que falla: en lib/portales.test.ts, afirmar que `portales.find(p => p.id === 'polizas')` y `'ordenes-trabajo'` son `undefined`, que `portalesDeSeguros()` devuelve solo `reclamos` y que `puedeVerSeguros(new Set(['polizas']), false)` es `false`. Correr `npx vitest run lib/portales.test.ts` y comprobar que falla.
- [ ] Quitar las dos entradas del array `portales` de lib/portales.ts. No tocar `GRUPO_SEGUROS` ni las funciones: siguen sirviendo para Reclamos solo. El comentario del archivo ya dice que sacar un módulo de esta lista lo saca también del admin.
- [ ] Borrar app/portales/seguros/polizas/ y app/portales/seguros/ordenes-trabajo/ enteros (6 archivos) y lib/polizas/ y lib/ordenes-trabajo/ (2 archivos).
- [ ] Revisar app/portales/seguros/page.tsx: con un solo módulo visible, la rejilla `grid-cols-1 sm:grid-cols-2 lg:grid-cols-3` queda con una tarjeta sola. Decidir en el PR si la pantalla de grupo sigue teniendo sentido o si `/portales/seguros` pasa a redirigir a `/portales/seguros/reclamos`; si se redirige, comprobar que `?sin_acceso=` sigue llegando a alguna pantalla que lo explique.
- [ ] Correr `npx vitest run lib/portales.test.ts` (verde), `npm run lint` y `rm -rf .next && npm run build` en un worktree limpio: el build es la única puerta que hay, y es la que detectaría un import colgado a `@/lib/polizas/permissions`.
- [ ] Si el camino es (c), correr supabase/migrations/verificar-20261124-baja-modulos.sql y pegar su salida en PENDIENTES.md.
- [ ] Commit en español y PR; nada se mergea sin autorización.

**Si sale mal.** Borrar el código antes de revocar los accesos deja filas de user_portal_access y portal_roles invisibles en el admin para siempre. Y si alguien en MPL tenía asignado 'polizas' como su único acceso, al quitarlo del catálogo deja de ver el grupo Seguros: SQL-1 lo detecta antes y hay que avisarle.

**Corrección del escéptico — rompe_la_tarea.** Borrar app/portales/seguros/polizas/layout.tsx y .../ordenes-trabajo/layout.tsx rompe lib/auth/acceso.test.ts:229-234, que hace readFileSync de los DOS archivos en un bucle (`for (const modulo of ['reclamos','polizas','ordenes-trabajo'])`) y falla con ENOENT, no con un expect. El plan no nombra ese archivo en ninguna parte y su como_se_verifica solo corre `npx vitest run lib/portales.test.ts` y `npm run build`: ninguno de los dos lo detecta, y no hay CI. La tarea se cierra 'verde' dejando la suite de 5727 tests en rojo.

*Qué hacer:* Añadir lib/auth/acceso.test.ts a los archivos de H2 y un paso: reducir el bucle de la línea 230 a `['reclamos']` y reescribir el docstring de :221-228, que hoy explica que Pólizas y OT no tienen guard. Añadir `npx vitest run lib/auth/acceso.test.ts` al como_se_verifica, y mejor aún `npm test` completo antes del PR.

**Corrección del escéptico — rompe_la_tarea.** lib/portales.test.ts ya contiene cuatro aserciones que afirman lo CONTRARIO de lo que H2 quiere: :20-25 ('sigue incluyendo los tres módulos de seguros', con toContain('polizas') y toContain('ordenes-trabajo')), :57-61 (portalesDeSeguros() toEqual ['reclamos','polizas','ordenes-trabajo']), :82-84 (puedeVerSeguros(new Set(['polizas']), false) toBe TRUE — justo el caso que el paso 3 pide afirmar como false) y :95-100, que itera portalesDeSeguros(). El paso 3 dice 'escribir primero el test que falla' sin decir que esas cuatro hay que rehacerlas; H1 solo dice 'ajustar lib/portales.test.ts' sin nombrarlas.

*Qué hacer:* Reescribir el paso 3 nombrando las cuatro aserciones por línea: sustituir el it de :20-25 por su inverso, cambiar el toEqual de :59 a ['reclamos'], invertir el de :83 y revisar que el de :96-100 no quede vacío de casos. Si no, el 'test que falla' y el test que ya existe se contradicen y la tarea no puede cerrarse.


## Task G9: La tarjeta 'Nómina' de la portada deja de apuntar a '#'

`chico` · bloqueado por: nada

**Pasos:**

- [ ] Agregar a la interfaz Portal (lib/portales.ts:12-24) una marca explícita `enConstruccion?: boolean`, con un comentario que diga que el módulo tiene permiso propio y accesos ya asignados, pero todavía no tiene pantalla.
- [ ] Marcar `nomina` e `inventario` con ella y dejarles la url en '#' (o quitarles la url del todo, que es más honesto: no hay a dónde ir).
- [ ] Filtrar en `portalesRaizVisibles()` (lib/portales.ts:143-146) para que un módulo en construcción no se pinte en la portada. NO filtrar en `portales` ni en `buscarPortalPorId`: el admin tiene que seguir viéndolos para administrar el permiso, y el aviso de acceso denegado tiene que seguir resolviendo el nombre.
- [ ] Escribir el test que fija la regla: ninguna tarjeta devuelta por portalesRaizVisibles tiene url '#' ni está marcada en construcción, y las dos siguen apareciendo en el array `portales` que consume el admin.
- [ ] Cuando G4 entregue la pantalla, el cambio es quitar la marca y poner `url: '/portales/rrhh/planilla'` — una línea, y el test de arriba es el que avisa si alguien pone la url sin quitar la marca.
- [ ] Coordinar con quien tome H12 (Pólizas, Órdenes de Trabajo y Portal Cliente): la misma marca les sirve, y conviene que exista una sola.

**Si sale mal.** Si se borra la entrada en vez de ocultarla, los accesos ya asignados al módulo 'nomina' quedan huérfanos: nadie los ve en el admin y nadie los puede quitar, y reaparecen el día que la tarjeta vuelva. Es el mismo problema que el esquema huérfano del Portal Cliente que describe H12.

**Corrección del escéptico — rompe_la_tarea.** La tarea rompe dos tests existentes que no están en su lista de **Files** y cuyo `como_se_verifica` declara «esperado PASS». En lib/portales.test.ts: la línea 109-110 afirma `portalesRaizVisibles(new Set(), true).map(p => p.id)` es `['rrhh','nomina','inventario','it-manager','seguros']`, y la línea 122 afirma que `portalesRaizVisibles(new Set(['inventario']), false)` devuelve `['inventario']`. Las dos se caen en cuanto `portalesRaizVisibles` filtre los módulos en construcción. Además, components/portal-sidebar.test.tsx —el único archivo de test que la tarea SÍ nombra— no prueba nada de lib/portales: monta `PortalSidebar` con un arreglo `SECCIONES` inyectado a mano (líneas 27+) y simula `usePathname`. Correrlo no demuestra nada sobre la portada.

*Qué hacer:* Agregar lib/portales.test.ts a **Files** como Modify, y escribir en los pasos qué pasa a afirmar cada uno de los dos tests que cambian (el super admin ve `['rrhh','it-manager','seguros']`; quien tiene sólo 'inventario' ve la lista vacía, que es el comportamiento nuevo y hay que decirlo). Sacar components/portal-sidebar.test.tsx de Files y del comando, y dejar el `como_se_verifica` en `npx vitest run lib/portales.test.ts`, más el test nuevo que fija la regla: ninguna tarjeta devuelta por `portalesRaizVisibles` tiene `url: '#'`, y 'nomina' e 'inventario' siguen en el arreglo `portales` que consumen app/portales/admin/usuarios/page.tsx:3 y roles/page.tsx:2.

**Corrección del escéptico — imprecision.** Incoherencia de permisos entre G4 y G9 que el plan no vio. G9 dice que cuando G4 entregue la pantalla «el cambio es quitar la marca y poner url: '/portales/rrhh/planilla'». Pero G4 monta esa pantalla bajo `requireRrhhPerms()`, que exige acceso al portal RRHH: lib/rrhh/guard.ts:113-115 hace `portalUser?.access?.find(a => a.portal_id === PORTAL_ID)` y lanza 'Sin acceso al portal de Recursos Humanos'. La tarjeta que G9 destaparía es la del módulo 'nomina', que tiene su propio portal_id y sus accesos ya sembrados en producción (es el argumento con el que G9 justifica ocultarla en vez de borrarla). Quien tenga sólo 'nomina' vería la tarjeta y se comería el rechazo.

*Qué hacer:* Decidir ahora, en G9, cuál de las dos: o la tarjeta 'Nómina' apunta a una ruta propia bajo /portales/nomina con su guard propio (y entonces G4 tiene que decir dónde monta la pantalla), o se acepta que nómina vive dentro de RRHH y la tarjeta 'nomina' no se destapa nunca — en cuyo caso hay una decisión pendiente sobre qué hacer con los accesos ya sembrados a ese módulo, que es justo el problema que G9 dice querer evitar.


## Task H4: Revisión de Reclamos como módulo de datos médicos: diseñarla y correrla

`mediano` · bloqueado por: nada · depende de H3

**Pasos:**

- [ ] Partir de los tres huecos ya verificados, para no empezar en blanco. (1) lib/reclamos/actions.ts:385 `urlDescargaAction` exige solo `requireReclamosPerms()`, sin comprobar ningún permiso y sin filtrar por reclamo: un `viewer` con el UUID de un adjunto descarga el expediente médico. (2) La misma función NO llama a `logAudit`; las nueve llamadas están todas antes de la línea 385, así que ver y bajar un adjunto médico es la única acción del módulo que no deja rastro. (3) lib/reclamos/busquedas.ts guarda identidad hondureña y nombre del titular de cada búsqueda en `reclamo_busquedas` y ninguna migración define purga ni caducidad.
- [ ] Recorrer las siete server actions de lib/reclamos/actions.ts una por una y anotar para cada una: qué permiso exige, qué datos devuelve y si audita. Hoy varias se apoyan solo en `requireReclamosPerms()`, que únicamente comprueba que la persona tenga acceso al portal.
- [ ] Anotar explícitamente, como decisión y no como hallazgo, el alcance de lectura: `getReclamos()` y `getReclamo(id)` en lib/reclamos/queries.ts no filtran por empresa ni por agente, así que todo rol de Reclamos ve todos los reclamos. Está fuera del diseño multiempresa a propósito. La pregunta que el spec tiene que dejar planteada es si eso sigue siendo aceptable ahora que hay cuatro empresas en el grupo, no si es un bug.
- [ ] Revisar qué sale del portal y hacia dónde: lib/reclamos/sync-sf.ts manda el reclamo a RECLAMO_GM_WEBHOOK_URL, lib/reclamos/polizas.ts consulta CONSULTAR_POLIZAS_URL, y el export del flujo (legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json) muestra que del otro lado esos datos siguen a Slack, a Gmail y a una carpeta de Google Drive. Listar en el spec cada destino y quién lo puede ver. Esto se cruza con H5.
- [ ] Anotar lo que SÍ está bien, para que la revisión no se lea como una lista de desastres y para no volver a mirarlo: las cinco tablas de Reclamos tienen RLS y solo service_role (20260720000000:92-96 y 20260729000000:44-47); el bucket `reclamos-adjuntos` es privado (20260729000000:51); la subida pasa por `createSignedUploadUrl` desde el servidor y la bajada por una URL firmada de 300 s; lib/reclamos/webhook-auth.ts falla cerrado si falta el secreto.
- [ ] Escribir la lista de cambios propuestos, cada uno con su tamaño: exigir un permiso real y auditar en `urlDescargaAction`; decidir la retención de `reclamo_busquedas`; decidir si `audit_log` se lee desde alguna pantalla o se admite por escrito que es un registro que nadie mira. No implementarlos en esta tarea: la revisión produce el spec, los cambios salen después con su propio PR.
- [ ] Cerrar el spec con las preguntas que solo MPL puede responder (ver lo_que_necesita_de_MPL) y con una fecha de próxima revisión.

**Si sale mal.** Que se arregle `urlDescargaAction` en el mismo PR sin pensar el permiso: endurecerlo de golpe puede dejar sin acceso a los adjuntos a un rol que hoy los necesita para trabajar, en un módulo que está en producción y sin pruebas de extremo a extremo.

**Corrección del escéptico — imprecision.** El paso 2 dice 'Recorrer las siete server actions de lib/reclamos/actions.ts'. Son 12, y el propio como_se_verifica de la tarea dice 12 ('comprobarlo con grep -c'). Comprobado: 12 `export async function` en las líneas 20, 38, 49, 173, 208, 236, 248, 272, 314, 332, 353 y 385. Además el estado_hoy dice que los 7 commits desde septiembre son 'todos de UI, fechas o limpieza' y que 'el motor no se tocó': 3a1dd7d es 'El guard de Reclamos no comprobaba active' y modifica lib/reclamos/guard.ts:19, que es el control de acceso del módulo, no UI.

*Qué hacer:* Cambiar 'siete' por 'doce' en el paso 2 para que coincida con la verificación. Y matizar el estado_hoy: de los 7 commits, 3a1dd7d sí tocó el guard (añadió el chequeo de `active`, que hoy lo fija lib/auth/acceso.test.ts:189-193); lo que lleva congelado es la lógica de negocio, no literalmente todo.


## Task Z7: urlDescargaAction: el expediente médico se descarga con el UUID, sin permiso y sin rastro

`mediano` · bloqueado por: código

**Pasos:**

- [ ] Comprobar permiso y filtrar por reclamo y agente antes de firmar la URL.
- [ ] Llamar a logAudit en la descarga.
- [ ] Poner caducidad a reclamo_busquedas, que guarda identidad hondureña y nombre del titular de cada búsqueda y hoy no caduca nunca.


## Task H5: Verificar que el flujo de n8n sigue vivo y que el export del repo coincide con lo que corre

`mediano` · bloqueado por: un acceso

**Pasos:**

- [ ] Entrar al panel de n8n y exportar los dos workflows que el portal usa: el de crear reclamo de gastos médicos y el de `consultar-polizas`. No hace falta la API key si se exporta a mano desde la interfaz; si se usan los scripts de legado-miniportal/scripts-n8n/, PENDIENTES.md:188 recuerda que la key nueva no está pegada en .env.local.
- [ ] Comparar el export nuevo contra legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json nodo por nodo. Mirar específicamente tres cosas, que son las que el spec del 2026-08-06 prometió: (1) el nodo Webhook tiene `authentication: headerAuth` con la credencial del header `x-mpl-webhook-secret`; (2) existen los nodos de la Data Table de dedup; (3) `allowedOrigins` ya no es `*`.
- [ ] Si el flujo que corre NO tiene Header Auth: ese es el hallazgo, y es grave — el webhook que crea Cases con datos médicos estaría abierto a cualquiera que sepa la URL. Escalarlo de inmediato y tratarlo como incidente, no como deuda.
- [ ] Si el flujo SÍ lo tiene: el problema es solo el export desfasado. Reemplazar el JSON del repo por el export nuevo, saneado (sin ids de credenciales, sin correos reales, sin tokens), y añadir en el mismo commit una línea en el encabezado del archivo diciendo de qué fecha es y de qué instancia salió.
- [ ] Comprobar que el flujo está activo y que corrió recientemente: en n8n, pestaña Executions del workflow, anotar la fecha de la última ejecución con éxito. Un flujo activo que no corre desde agosto es otro hallazgo.
- [ ] Confirmar que las cuatro variables están puestas en Vercel con valor no vacío: CONSULTAR_POLIZAS_URL, RECLAMO_GM_WEBHOOK_URL, N8N_WEBHOOK_SECRET y NEXT_PUBLIC_SALESFORCE_LIGHTNING_URL. En .env.local.example (líneas 22, 26, 31 y 35) dos de ellas están vacías. Si falta N8N_WEBHOOK_SECRET, lib/reclamos/webhook-auth.ts devuelve 'Configuración faltante' y el módulo no sincroniza nada.
- [ ] Anotar todo en PENDIENTES.md con Fecha / Quién, en la sección del Checklist que ya tiene las notas de n8n.

**Si sale mal.** Pegar el export nuevo sin sanear mete ids de credenciales, correos reales o URLs internas en el repo — el mismo error que H10 y H11 ya documentan en este proyecto. El JSON hay que leerlo entero antes de commitearlo.


## Task H9: Cerrar el lazo del panel de huérfanas de Google: dar de alta desde la lista y poder marcar una cuenta como esperada

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] Leer los dos specs de Google (2026-09-26 y 2026-10-02) y anotar qué prometía exactamente el botón de alta desde la lista: si era abrir el onboarding ya existente con la persona precargada o crear la cuenta directo. Lo primero es mucho más barato y no añade ninguna acción nueva contra Google.
- [ ] Añadir en cada `<li>` de la lista 'Empleados activos sin cuenta' (huerfanos-view.tsx:159-165) un botón que lleve al onboarding con el employee_id, respetando el permiso que `lib/google/permisos.ts` ya define: quien solo puede ver, no ve el botón.
- [ ] Para marcar una cuenta como esperada, añadir una server action nueva que escriba en `google_cuentas_esperadas`. Es una tabla CON empresa_id, así que la escritura va por `clienteConAmbito(ambito).insertarEnEmpresa(...)` o `upsertarEnEmpresa(...)` de lib/empresas/cliente.ts — nunca `.from()` directo — y si hay un borrado acotado, cuenta filas y pasa por `errorDeEscrituraAcotada` de lib/empresas/escritura.ts.
- [ ] Comprobar que `google_cuentas_esperadas` está en TABLAS_CON_EMPRESA de lib/empresas/tablas.ts; si no lo está, agregarla, porque si no el guardián estructural no mira la tabla.
- [ ] ARREGLAR DE PASO, y decirlo en el PR: app/portales/it-manager/google/page.tsx:36 hace `db.from('google_cuentas_esperadas')` y la línea anterior `db.from('employees')`, los dos directos sobre tablas de tenant, acotados a mano con `.eq('empresa_id', tenant.empresa_id)`. Funciona hoy porque el filtro está, pero es exactamente el patrón que el guardián existe para impedir. Pasarlos por clienteConAmbito, o si hay una razón para la excepción (el recorrido por tenant), declararla como exención por archivo con el número de apariciones que tapa, que es como el repo lo hace.
- [ ] Poner el botón de 'marcar como esperada' en la lista 'Cuentas sin empleado' (huerfanos-view.tsx:153-157), que es donde el falso positivo aparece.
- [ ] Tests: uno de la vista (jsdom) que compruebe que los botones aparecen con permiso y no sin él, y uno de la acción con el doble de Supabase que ya usa el repo, comprobando que la escritura lleva empresa_id y pasa por el cliente con ámbito. `npx vitest run lib/empresas/tablas.test.ts` tiene que seguir verde.

**Si sale mal.** Mover las dos lecturas de page.tsx a clienteConAmbito sin cuidado rompe el recorrido por tenant, que hoy resuelve una empresa a la vez dentro de un try por tenant para que una que falle no tumbe la página entera. Hay que conservar ese aislamiento.

**Corrección del escéptico — rompe_la_tarea.** El paso 4 ('si no está en TABLAS_CON_EMPRESA, agregarla') rompe dos cosas que el plan no menciona. Primero: IDENTIDAD_DE_LA_TABLA en lib/empresas/tablas.ts:111 es un `Record<TablaConEmpresa, Identidad>` y el propio comentario dice que una tabla nueva sin declarar NO COMPILA — `npm run build` falla. Segundo: app/portales/it-manager/google/page.tsx ya está en ARCHIVOS_EXENTOS con `apariciones: 1` (tablas.ts:358); en cuanto google_cuentas_esperadas entra en la lista, el test 'cada exento tapa exactamente las consultas que declara' (tablas.test.ts:171-188) mide 2 contra 1 declarado y falla con toBe. El como_se_verifica exige tablas.test.ts verde y no da la instrucción.

*Qué hacer:* Añadir al paso 4 dos sub-pasos explícitos: (1) agregar `google_cuentas_esperadas: ID` a IDENTIDAD_DE_LA_TABLA (la tabla sí tiene `id uuid primary key`, verificado en 20260927000000:23); (2) subir la exención de app/portales/it-manager/google/page.tsx de `apariciones: 1` a `2` y ampliar su comentario para cubrir también la lectura de esperadas — o, si la lectura se migra a clienteConAmbito, dejarla en 1. Si no, H9 no compila y no pasa su propio guardián.

**Corrección del escéptico — imprecision.** El paso 5 presenta las dos lecturas de app/portales/it-manager/google/page.tsx como una infracción sin declarar ('ARREGLAR DE PASO... es exactamente el patrón que el guardián existe para impedir'). Ya está declarada, con conteo y con razón escrita: lib/empresas/tablas.ts:347-358. Y ese comentario argumenta que migrarlas sería PEOR — 'Meter aplicarAmbito encima agregaría un segundo filtro sobre la misma columna: en el caso varias sería un .in() redundante y en el caso una un .eq() repetido'. El riesgo_si_sale_mal de la propia tarea repite ese mismo razonamiento sin darse cuenta de que ya está en el repo, y la nota final admite que no se comprobó ('habría que ver si el archivo está exento y con cuántas apariciones declaradas').

*Qué hacer:* Reescribir el paso 5: citar lib/empresas/tablas.ts:347-358, reconocer que la exención existe y que su condición explícita es 'el día que la página acepte una empresa por querystring, esta exención deja de ser cierta' —que hoy no pasa—, y limitar el paso a actualizar el comentario de la exención para que cubra también google_cuentas_esperadas y subir el conteo. Quitar la idea de migrarlas a clienteConAmbito.


## Task H10: Pantalla para la bitácora de receptores de casos

`chico` · bloqueado por: nada

**Pasos:**

- [ ] Decidir primero quién la ve. La lista de receptores la edita solo el super admin activo (app/portales/rrhh/catalogos/page.tsx:95-106, `esSuperAdminActivo`); lo más conservador y coherente es que la bitácora la vea exactamente el mismo. Dejarlo escrito en el PR.
- [ ] Añadir en lib/rrhh/casos/receptores-server.ts una lectura que pase por `clienteConAmbito(ambito).tabla('rrhh_caso_receptores_cambios', ...)`, con `order` por `creado_el` descendente y un `range` acotado — la tabla crece una fila por cada alta y baja, así que leerla entera repetiría el problema de paginación de H17 en pequeño.
- [ ] Resolver el nombre de la persona: la tabla guarda `employee_id`, no el nombre. Reusar el mismo camino que `getReceptores` ya usa para las fichas (lib/rrhh/casos/receptores-server.ts:71 y :121, que leen employees por trozos y con `range`), no inventar otro.
- [ ] Mostrarla en components/rrhh/casos/receptores-casos-view.tsx, debajo de la lista vigente: fecha, persona, acción (agregar/quitar), quién lo hizo (`por_email`) y empresa. Con `EstadoVacio` cuando no hay cambios, y el patrón tabla/tarjetas de H6 si la pantalla se usa desde el celular.
- [ ] Tests: uno de la vista (jsdom) con dos filas y con cero filas, y uno de la lectura con el doble de Supabase comprobando que va por ámbito y con `order` y `range`.
- [ ] Si la decisión fuera NO ponerle pantalla: entonces quitar el `grant select` de la migración y anotar en el spec de casos que es una tabla de solo escritura, consultable a mano. No dejarlo a medias como está.

**Si sale mal.** Enseñar la bitácora a quien no corresponde: es una lista de quién tuvo acceso a casos de acoso, y aunque no contiene ningún dato del caso, dice quién vio qué. El permiso tiene que ser el mismo que el de editar la lista, no uno más laxo.

**Corrección del escéptico — imprecision.** El último paso ('Si la decisión fuera NO ponerle pantalla: entonces quitar el grant select de la migración') rompe lib/rrhh/casos/migracion.test.ts:47, que fija `rrhh_caso_receptores_cambios: 'select, insert'` en su mapa PERMISOS y lo comprueba contra el fuente de la migración. Además, editar 20261022000000_rrhh_casos.sql —que ya está aplicada— contradice la convención del repo de que las migraciones son historia y no se tocan.

*Qué hacer:* Si se elige esa rama, el paso tiene que decir: nueva migración con `revoke select on rrhh_caso_receptores_cambios from service_role`, su verificador, y actualizar lib/rrhh/casos/migracion.test.ts:47 a 'insert' en el mismo commit. Nunca editar la migración de octubre.


## Task H6: IT Manager usable a 375px, con el patrón que RRHH ya tiene probado

`grande` · bloqueado por: nada

**Pasos:**

- [ ] Leer primero docs/superpowers/plans/2026-10-16-movil-buscador-campana.md, Parte 1. El patrón ya está decidido y probado: breakpoint `md` = 768px, barra lateral oculta bajo md, barra inferior con panel Menú, tamaño de botón `tactil` (min-h-11) en components/ui/button.tsx. Esta tarea lo repite en IT Manager, no inventa nada.
- [ ] REGLA DURA, heredada de ese plan: components/portal-sidebar.tsx NO se toca. Lo comparten los dos portales y el plan de octubre lo verificó con `git diff main -- components/portal-sidebar.tsx` vacío en cada cierre. Toda la adaptación va en components/it-manager/sidebar.tsx, igual que RRHH la puso en el suyo.
- [ ] Envolver `PortalSidebar` en `<div className="hidden md:flex">` dentro de components/it-manager/sidebar.tsx y montar al lado una `BarraInferiorIT` nueva, calcada de components/rrhh/barra-inferior.tsx: botones fijos, panel Menú como diálogo modal con trampa de foco, cierre con Esc, con el fondo y al navegar, y foco de vuelta al botón Menú. Las secciones salen de la misma constante SECCIONES que ya tiene el archivo, para que la barra lateral y el panel no puedan discrepar. IT Manager no tiene buscador ni campana, así que la barra lleva menos botones que la de RRHH: decidir cuáles en el PR (como mínimo Inicio y Menú).
- [ ] En app/portales/it-manager/layout.tsx cambiar `flex h-screen overflow-hidden` por `flex h-dvh overflow-hidden` y añadir al `<main>` el relleno inferior del patrón de RRHH: `pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0`, para que la barra inferior no tape la última fila.
- [ ] Las cuatro tablas: aplicar el patrón de components/rrhh/mis-vacaciones-view.tsx. La tabla pasa a `hidden md:block` sobre un contenedor con `overflow-x-auto` y la tabla con un `min-w-[...]` que impida que las columnas se aplasten; debajo, una `<ul className="md:hidden">` de tarjetas con los tres o cuatro campos que de verdad importan en cada vista. Empezar por employees-view.tsx:556 y assets-view.tsx:312, que son las dos que más se usan, y seguir con licenses-view.tsx:454 y costs-view.tsx:188.
- [ ] Revisar los tres contenedores con estilo inline `maxHeight: calc(100vh - N)` y `minHeight: 500px` (employees-view.tsx:658, assets-view.tsx:432, licenses-view.tsx:557): a 375px un minHeight de 500px fuerza una altura que no cabe. Sustituir por una regla que respete la pantalla, o desactivarla bajo md.
- [ ] Padding: cambiar los doce `<div className="p-6">` de las páginas de app/portales/it-manager/ por `p-4 md:p-6`, para recuperar 16px de ancho útil a 375px.
- [ ] Botones: pasar a `tamano="tactil"` los botones de acción de las vistas que se tocan desde el celular. El tamaño ya existe en components/ui/button.tsx desde el paquete móvil de RRHH.
- [ ] Escribir lib/ui/movil-it-manager.test.ts siguiendo la convención del repo (readFileSync, quitar comentarios ANTES de buscar, tolerante a CRLF): que app/portales/it-manager/layout.tsx contenga `h-dvh` y no `flex h-screen`; que components/it-manager/sidebar.tsx monte PortalSidebar dentro de `hidden md:flex`; que ninguna de las cuatro vistas con `<table>` tenga un `<table>` sin un ancestro con `overflow-x-auto` en el mismo bloque. Validar cada aserción con mutation testing deliberado: revertir a mano el cambio correspondiente y comprobar que el test se pone rojo.
- [ ] Mirarlo de verdad a 375px, no solo el test: las nueve pantallas del menú, con el menú contraído y expandido.

**Si sale mal.** Tocar components/portal-sidebar.tsx rompe el menú de RRHH, que es el portal que más gente usa. El otro riesgo es convertir las tablas en tarjetas y perder columnas por el camino: la tarjeta tiene que decir qué campos deja fuera, o llevar al detalle donde estén todos.

**Corrección del escéptico — imprecision.** El estado_hoy y el paso 7 dicen 'las 12 páginas de IT Manager' y 'los doce <div className="p-6">'. Son 11 page.tsx (`find app/portales/it-manager -name page.tsx | wc -l` = 11) y 10 `<div className="p-6">`. La undécima aparición de p-6 es `<p className="p-6 text-sm text-ink-60">` en google/page.tsx:16, que la verificación `grep -rn '"p-6"' ... | wc -l` NO cuenta: quedaría sin cambiar mientras el check reporta 0. La lista de archivos sí tiene las 11 correctas, es la prosa la que no cuadra.

*Qué hacer:* Corregir a 11 páginas y 10 contenedores. Decidir expresamente qué pasa con el `<p className="p-6 ...>` de google/page.tsx:16 (el mensaje de sin acceso) y, si también cambia, usar una verificación que lo cubra: `grep -rn 'className="p-6' app/portales/it-manager/*/page.tsx app/portales/it-manager/page.tsx | wc -l` devuelve 0.


## Task H7: La analítica de RRHH en el celular: la primera pantalla de admin_rrhh y analista_rrhh

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] Pestañas primero, que es lo que deja la pantalla inutilizable: en components/rrhh/analitica/analitica-view.tsx:241, el contenedor del tablist pasa a `flex gap-1 border-b border-brand-10 overflow-x-auto` y cada botón lleva `shrink-0 whitespace-nowrap`. Comprobar que `lib/pestanas.ts` (el helper que arma `tabs.tablist`, `tabs.tab` y `tabs.panel`) no pierde el manejo de flechas del teclado al añadir el scroll, y que la pestaña activa queda visible al cambiarla con teclado.
- [ ] Padding: `p-6 space-y-5` (línea 209) pasa a `p-4 md:p-6 space-y-5`, y en app/portales/rrhh/analitica/page.tsx los dos `px-6` pasan a `px-4 md:px-6`.
- [ ] Cabecera de filtros (línea 210): a 375px los cuatro presets, dos inputs de fecha, la casilla de comparar y el botón de Excel con `ml-auto` se apilan en una columna larga antes de llegar a los datos. Reordenar para el celular: los presets en una fila con scroll horizontal propio, las fechas en dos columnas, y el botón de Excel al final en vez de empujado a la derecha (`ml-auto` solo desde md).
- [ ] Rejillas de tarjetas: las de `grid-cols-2 lg:grid-cols-4` (líneas 263, 335, 341) y `grid-cols-2 lg:grid-cols-3` (282, 324) a 375px dan dos columnas muy estrechas para cifras con comparación. Comprobar una por una y bajar a una sola columna donde la cifra no quepa.
- [ ] Listas de detalle: components/rrhh/analitica/lista-detalle.tsx:69 ya tiene `overflow-x-auto`, así que la tabla de personas no necesita el tratamiento de tarjetas. Confirmarlo a 375px antes de darlo por bueno.
- [ ] Botones de acción táctiles donde los haya (`tamano="tactil"`, ya existe en components/ui/button.tsx).
- [ ] Añadir a components/rrhh/analitica/analitica-view.test.tsx (468 líneas, ya existe, jsdom) un test que afirme que el contenedor del tablist lleva `overflow-x-auto` y que los botones de pestaña llevan `shrink-0`. Validarlo con mutation testing: quitar la clase a mano y comprobar que se pone rojo.
- [ ] Mirarlo a 375px entrando como admin_rrhh y como analista_rrhh, desde la barra inferior, no solo por URL directa.

**Si sale mal.** Meterle `overflow-x-auto` al tablist sin revisar lib/pestanas.ts puede romper la navegación con flechas del teclado, que es un requisito de accesibilidad que el repo ya cumple y que ningún test visual detectaría.

**Corrección del escéptico — imprecision.** El paso 1 llama a lib/pestanas.ts 'el helper que arma tabs.tablist, tabs.tab y tabs.panel'. No lo es: lib/pestanas.ts exporta una sola función pura, `siguientePestana(ids, activa, tecla)`, que solo decide a qué id se mueve con ArrowLeft/ArrowRight/Home/End. El objeto tabs lo arma `usePestanas`, que vive en components/it-manager/ui.tsx:272-311 y que analitica-view.tsx importa en su línea 7. Ese archivo no está en los archivos de H7. Y el riesgo_si_sale_mal ('meterle overflow-x-auto al tablist sin revisar lib/pestanas.ts puede romper la navegación con flechas') es imposible: una clase CSS no puede afectar a una función pura sobre strings.

*Qué hacer:* Añadir components/it-manager/ui.tsx a los archivos (con la nota de que lo comparten IT Manager y la analítica de RRHH, así que no se toca sin mirar los dos). Reformular el riesgo: usePestanas hace `document.getElementById(...)?.focus()` en ui.tsx:286, así que con el contenedor desplazable hay que comprobar que la pestaña enfocada entra en vista (el scroll automático del foco suele bastar, pero hay que verlo a 375px), y que el tabIndex móvil sigue funcionando. lib/pestanas.ts no hace falta tocarlo.


## Task H8: Carga, error y vacío: lo que el paquete A no alcanzó

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] Leer primero lib/ui/loading-sin-layouts-anidados.test.ts: un loading.tsx NO puede estar por encima de un layout.tsx de un segmento de abajo, porque el Suspense taparía el guard y quien no tiene permiso vería un destello de esqueleto en vez del 307. Comprobado: en app/portales/rrhh no hay layouts anidados bajo la raíz, así que los loading.tsx por segmento son legales ahí; en Soporte y Admin tampoco hay layouts por debajo.
- [ ] Elegir a conciencia a cuáles de las 27 rutas de RRHH sin loading.tsx se les pone uno, en vez de ponérselo a todas. El criterio: las que hacen lecturas caras. Como mínimo colaboradores, vacaciones, vacaciones/calendario, incapacidades, desempeno, procesos, procesos/[id], tramites, mis-tramites, casos, archivos, directorio, organigrama y pulse. Cada uno es un envoltorio de tres líneas sobre `EsqueletoPagina` con la variante que corresponda, igual que app/portales/rrhh/analitica/loading.tsx.
- [ ] Decidir si RRHH necesita más de un error.tsx. Hoy hay uno en la raíz del portal y cubre todo; la alternativa es dejarlo así y anotarlo como decisión, en vez de dejarlo como olvido. Un error.tsx por sección solo vale la pena donde se pueda reintentar sin perder el contexto de la pantalla.
- [ ] Crear app/portales/soporte/loading.tsx y app/portales/soporte/error.tsx con los componentes compartidos (`EsqueletoPagina`, `ErrorDeSeccion`). El loading sirve sobre todo a mis-tickets, que es el que espera por la base; soporte/page.tsx es `'use client'` y no se beneficia, pero el error.tsx lo cubre igual.
- [ ] Crear app/portales/admin/error.tsx, que es el único portal con loading y sin error.
- [ ] En components/portal-admin/roles-view.tsx:383-390, sustituir el bloque a mano por `<EstadoVacio icono={Shield} titulo="No hay roles definidos para este portal" accion={...} />`, pasando el botón 'Crear el primer rol' por la prop `accion`, que ya existe en components/ui/estado-vacio.tsx.
- [ ] Correr `npx vitest run lib/ui/loading-sin-layouts-anidados.test.ts` después de añadir cada loading.tsx: es el guardián que impide ponerlo en el sitio equivocado.

**Si sale mal.** Poner un loading.tsx por encima de un layout.tsx de guard hace que una persona sin permiso vea un destello de esqueleto antes del redirect. El test lo atrapa, pero solo si se corre: hay que correrlo en cada commit de esta tarea, porque no hay CI.


## Task H11: Pulse: decidir y construir el canal de invitación

`chico` · bloqueado por: decisión de MPL

**Pasos:**

- [ ] Preguntar a MPL la pregunta 6 tal cual está escrita y anotar la respuesta con fecha en el spec de Pulse. Sin respuesta, esta tarea no se ejecuta: construir los dos canales por si acaso es trabajo tirado y uno de ellos (Slack) ni siquiera tiene integración en el portal hoy.
- [ ] Si la respuesta es CORREO: reusar `notificar(...)` de lib/rrhh/notificaciones-server.ts, que ya resuelve destinatarios, deduplica a la misma persona por dos caminos y deja rastro en `rrhh_notificaciones`. Añadir un tipo de aviso 'ronda de Pulse abierta' y engancharlo donde la ronda se abre. El correo lleva solo que hay una ronda abierta, la fecha de cierre y el enlace: NADA de preguntas ni de respuestas, por la regla de correos del paquete móvil.
- [ ] El recordatorio antes del cierre va por el cron que ya existe, app/api/rrhh/avisos-diarios/route.ts, que ya recorre todas las empresas y ya toca Pulse en su tercer paso (la mezcla). Añadir un paso, no un cron nuevo.
- [ ] Si la respuesta es SLACK o AMBOS: entonces no es una tarea, es un spec. El portal no tiene integración de Slack hoy (el único Slack del repo está dentro del flujo de n8n, legado-miniportal/referencias/MPL-Flujo-Reclamo-Gastos-Medicos.json). Abrir spec y volver.
- [ ] ANTES de enganchar nada al cron, comprobar lo de H24: sin RESEND_API_KEY el correo queda 'deshabilitado' y solo se ve en un campo del resultado del cron, y sin CRON_SECRET el cron devuelve 503 todos los días. Un canal de invitación montado sobre un cron que no corre es peor que no tenerlo, porque da la sensación de que se invitó.
- [ ] Tests: el de destinatarios con el doble que ya existe (quien responde no se invita a sí mismo dos veces, una sola fila y un solo correo por persona aunque llegue por dos caminos), y el del texto del correo (que no contenga ninguna pregunta ni respuesta).

**Si sale mal.** Un correo de Pulse que incluya el texto de una pregunta rompe el anonimato percibido de la encuesta y la hunde para siempre. La regla del paquete móvil es explícita: los correos no llevan contenido, solo el aviso y el enlace.


## Task Z10: Política de retención de datos personales en producción

`mediano` · bloqueado por: decisión de MPL

**Pasos:**

- [ ] Decidir con dirección cuánto se guarda cada cosa.
- [ ] Escribir la política.
- [ ] Implementar el purgado donde corresponda, por el camino del purgado de notificaciones que ya existe.


## Task H12: El reverso de SQL-2: cómo se vuelve atrás si el drop fue un error

`mediano` · bloqueado por: código


## Task H13: Decidir también qué pasa con `nomina` e `inventario`, las otras dos tarjetas muertas

`mediano` · bloqueado por: código


## Task H14: El PR que arregla urlDescargaAction: auditar la descarga de adjuntos médicos

`mediano` · bloqueado por: código


## Task H15: La purga de reclamo_busquedas: tarea, no solo recomendación

`mediano` · bloqueado por: código


## Task H16: Partir H6 en los dos PRs que el propio plan dice que hacen falta

`mediano` · bloqueado por: código


---

# Etapa 11 — Nómina: cuando lleguen los datos


## Task G7: La pantalla de parámetros legales admite porcentaje y lempiras, y deja de mirar solo `incapacidad.%`

`mediano` · bloqueado por: nada

**Pasos:**

- [ ] Ampliar UNIDADES_PARAMETRO (lib/rrhh/parametros.ts:34) a las cuatro que la tabla ya acepta (20260824000000_rrhh_incapacidades.sql:51-52) y agregar sus etiquetas en ETIQUETA_UNIDAD_PARAMETRO.
- [ ] Hacer la validación DEPENDIENTE DE LA UNIDAD en planDeCarga: entero y tope 365 solo para dias_calendario y dias_habiles; para porcentaje, una fracción entre 0 y 1 con el mismo argumento que ya está escrito en lib/rrhh/planilla/tipos.ts:70-77 (el 2.5% se escribe 0.025, y sin el tope de 1 alguien que escribe 25 genera una deducción de 375000 sobre un sueldo de 15000); para lempiras, un número finito no negativo con un tope holgado pero existente. Cambiar también el mensaje de error, que hoy dice literalmente 'tiene que ser días calendario o días hábiles'.
- [ ] LO MÁS IMPORTANTE, y es lo que evita un bug nuevo: las unidades OFRECIDAS tienen que depender de la clave. `repartir()` (lib/rrhh/incapacidades.ts:236-238) rechaza con motivo 'unidad_desconocida' cualquier unidad que no sea de días. Si la pantalla deja poner 'porcentaje' en `incapacidad.enfermedad.dias_patrono`, el reparto de todas las incapacidades de enfermedad se rompe. Las claves que terminan en `.dias_patrono` ofrecen solo unidades de días.
- [ ] Reemplazar o complementar `getParametrosIncapacidad()` por una lectura que traiga TODOS los parámetros legales (sin el `.like`), agrupados por prefijo de clave, y pasarla a la pantalla desde app/portales/rrhh/catalogos/page.tsx:87. Mantener `getParametrosIncapacidad()` como está para incapacidades-server, que lo usa en tres lugares más (líneas 259, 286, 309) y donde el filtro es correcto.
- [ ] Agrupar en la vista por prefijo (incapacidad, nomina, …) para que la pantalla no se vuelva una lista plana de treinta filas sin jerarquía.
- [ ] No tocar la lógica de corregir vs. versionar: ya está escrita, probada y es la parte que importa.

**Si sale mal.** Alto si se hace a medias: habilitar las unidades sin atarlas a la clave rompe el reparto de incapacidades de las 44 personas con un 'unidad_desconocida' que aparece recién cuando alguien registra una incapacidad. Y aceptar 25 donde va 0.025 es una deducción veinte veces mayor que nada detecta.

**Corrección del escéptico — rompe_la_tarea.** El `grep -n "like('clave'" lib/rrhh/incapacidades-server.ts — esperado: la lectura de la pantalla ya no pasa por ahí` no puede probar lo que dice. El paso 4 de la propia tarea ordena CONSERVAR `getParametrosIncapacidad()` tal cual porque incapacidades-server la usa en las líneas 259, 286 y 309 (confirmado), y esa función es la dueña del `.like('clave','incapacidad.%')` de la línea 139. O sea: el grep va a seguir devolviendo la línea 139 esté hecha o no la tarea.

*Qué hacer:* Reemplazarlo por dos comprobaciones que sí distinguen: (a) `grep -n "getParametrosIncapacidad" app/portales/rrhh/catalogos/page.tsx` — esperado cero resultados (hoy devuelve las líneas 15 y 87), porque la pantalla pasa a alimentarse de la lectura nueva; (b) una aserción en lib/rrhh/incapacidades-lecturas.test.ts, que es el archivo donde este repo afirma QUÉ FILTROS manda cada lectura (su línea 17 documenta que mockea `like` a propósito), de que la lectura nueva no manda ningún filtro `incapacidad.%`. Ese archivo tiene que entrar en **Files** de G7 y en el comando de verificación; hoy no está en ninguno de los dos.


## Task G8: La clave que maternidad necesita: el modelo de complemento, sin inventar un solo número

`mediano` · bloqueado por: nada · depende de G7

**Pasos:**

- [ ] Leer PENDIENTES.md:1219-1311 entero antes de escribir nada. Es la investigación ya hecha y dice qué NO se puede afirmar.
- [ ] Agregar a `Reparto` (lib/rrhh/incapacidades.ts:87-107) una segunda FORMA, no un segundo valor: hoy la única es 'N días a cargo del patrono' y devuelve {base, patrono, ihss}. La forma nueva es el complemento, y devuelve lo que el patrono completa sobre TODO el período, no un corte de días.
- [ ] Modelar la entrada honestamente: el subsidio que el IHSS efectivamente otorgó es un DATO QUE SE CAPTURA de la resolución, en lempiras, no un porcentaje que se asume. `patrono = salario del período − subsidio otorgado`. El parámetro porcentual sirve solo para ESTIMAR la provisión antes de que llegue la resolución, y la pantalla tiene que decir cuál de los dos está mostrando.
- [ ] Agregar la bandera 'sin derecho a subsidio IHSS': cuando la trabajadora no califica, el patrono paga el 100% y no hay nada que restar. Es un caso distinto de 'subsidio = 0 porque todavía no llegó la resolución', y confundirlos paga de menos.
- [ ] Sembrar las claves nuevas CON VALOR NULL y con la nota que dice qué hay que preguntar, exactamente como hizo 20260903000000_rrhh_parametros_incapacidad_nota.sql: la migración no carga ningún número y solo toca filas con `valor is null`.
- [ ] Dejar `incapacidad.maternidad.dias_patrono` en null y marcarla como NO APLICABLE a este tipo, para que nadie la complete con un 0 creyendo que ayuda. El motivo de rechazo nuevo ('forma_no_aplica') tiene que explicarlo en la pantalla.
- [ ] Tests: que un 0 en la clave vieja de maternidad NO produzca un reparto con patrono=0, que la forma de complemento sin subsidio capturado devuelva un motivo que nombra qué falta, y que enfermedad y riesgo profesional sigan funcionando igual (son las que hoy tienen tests).

**Si sale mal.** Si se modela como porcentaje fijo sobre el salario (el '34%' que repiten las guías), se paga mal a toda trabajadora cuyo salario esté por encima del techo de cotización — y PENDIENTES.md:1286-1294 advierte que en una correduría eso es buena parte de la planilla. El riesgo no es técnico: es pagarle de menos a una persona en licencia de maternidad.


## Task G4: Plan 2, PR A — el catálogo de conceptos se ve y se edita (sin tablas nuevas)

`grande` · bloqueado por: nada · depende de G1

**Pasos:**

- [ ] Leer lib/empresas/cliente.ts entero antes de escribir una línea: los verbos son tabla, insertar, insertarEnEmpresa, upsertarEnEmpresa, escribir, borrar, borrarDonde, y son la ÚNICA puerta a una tabla con empresa_id. Leer también lib/empresas/escritura.ts (errorDeEscrituraAcotada): un update/delete que no toca filas devuelve error:null en PostgREST, así que toda escritura cuenta filas.
- [ ] Escribir lib/rrhh/planilla/catalogo-server.ts: leer los conceptos vigentes a una fecha con `db.tabla('rrhh_conceptos')`, más sus bases, tramos y escalas, y armar el `EntradaMotor` que ya espera motor/index.ts (conceptos, bases, tramosPorConcepto, escalasPorConcepto). NO duplicar la validación de parámetros: `parametrosDe()` de lib/rrhh/planilla/tipos.ts ya la hace y LANZA con la clave del concepto.
- [ ] Escribir lib/rrhh/planilla/catalogo-actions.ts con las altas y bajas del catálogo, incluidas las de tramos y escalas. Cada escritura pasa por el cliente con ámbito y por errorDeEscrituraAcotada. Versionar y no editar: un concepto o un tramo cuya tasa cambia se cierra con `vigente_hasta` y se abre uno nuevo, igual que hace lib/rrhh/parametros-actions.ts:80-110 con los parámetros legales. Reusar la distinción corregir/versionar de lib/rrhh/parametros.ts, que ya está escrita y probada.
- [ ] Escribir la pantalla en app/portales/rrhh/planilla/conceptos/page.tsx bajo `requireRrhhPerms()`, exigiendo `canPayroll` (lib/rrhh/permissions.ts:41, hoy solo el rol admin lo tiene) para editar y `canSeeCompensation` para ver montos. Un concepto no es compensación de nadie en particular, pero sus tramos sí dicen cuánto se le retiene a quién.
- [ ] Incluir en esta pantalla la EDICIÓN DE TRAMOS y de escalas. Es acá y no en la pantalla de parámetros legales: `rrhh_concepto_tramos` y `rrhh_concepto_escalas` tienen empresa_id y FK compuesta contra (empresa_id, id) de rrhh_conceptos, mientras que rrhh_parametros_legales es una tabla de grupo sin empresa_id. Meter los tramos en la pantalla de parámetros obligaría a inventarle un ámbito que no tiene.
- [ ] Sembrar el catálogo CON CLAVES Y SIN NÚMEROS, exactamente como hizo 20260824000000_rrhh_incapacidades.sql:101 con los parámetros de incapacidad: los conceptos de sueldo, IHSS, RAP, INFOP e ISR existen con su tipo de fórmula y su orden, y sus `parametros` quedan vacíos hasta que llegue G12. Una fila sembrada sin valor es lo que hace que la pantalla AVISE en vez de calcular mal.
- [ ] Escribir lib/rrhh/planilla/catalogo-ambito.test.ts: que ninguna lectura ni escritura del catálogo use `.from()` directo, y que ninguna escritura acotada se saltee el conteo de filas. Correr además el guardián estructural del repo, que ya cubre las cuatro tablas.
- [ ] NO tocar lib/rrhh/planilla/motor/: su guardián de pureza (motor/pureza.test.ts) prohíbe que un archivo de motor/ mencione supabase. Todo lo nuevo va un nivel arriba, en lib/rrhh/planilla/.

**Si sale mal.** Si una lectura del catálogo se escapa del ámbito, una empresa configura las tasas de otra: no hay RLS que lo frene (y hasta G1, tampoco RLS activada en estas tablas). Si el seeding carga números de ejemplo en vez de claves vacías, el motor calcula con tasas inventadas y nadie lo nota, porque un número plausible no chilla.

**Corrección del escéptico — imprecision.** Contradicción entre el corte del PR y el paso 6. `sql_a_correr` dice «ORDEN 4 — (ninguna) El PR A del Plan 2 NO LLEVA MIGRACIÓN» y lo convierte en el argumento principal del corte («el único PR de nómina que se puede mergear sin pasar por el SQL Editor»). Pero el paso 6 ordena «Sembrar el catálogo CON CLAVES Y SIN NÚMEROS, exactamente como hizo 20260824000000_rrhh_incapacidades.sql:101», y esa siembra fue un `insert` dentro de una migración (confirmado en la línea 101). Además `rrhh_conceptos` lleva `empresa_id` con índice único `(empresa_id, clave) where vigente_hasta is null` (líneas 59-60), así que una siembra por SQL tendría que recorrer las empresas.

*Qué hacer:* Decidirlo y escribirlo. Si la siembra es una acción idempotente por empresa en catalogo-actions.ts (que es lo coherente con una tabla de tenant y con el `upsertarEnEmpresa` que ya existe en lib/empresas/cliente.ts:199), el PR A sigue sin migración y hay que decir que el paso 6 NO es SQL. Si es migración, hay que agregarla a **Files**, darle número, ponerla en `sql_a_correr` ANTES del merge —como manda la convención del repo— y borrar la frase de que el PR A no pasa por el SQL Editor, que es la mitad del argumento del corte.

**Corrección del escéptico — imprecision.** Faltan los archivos que hacen que la pantalla sea alcanzable. El menú de RRHH no se arma en la página: vive en lib/rrhh/menu.ts (módulo puro, 27 entradas `href:`, con su lib/rrhh/menu.test.ts que es «lo único que tiene tests» según su propio encabezado), y los iconos se mapean por `clave` en components/rrhh/sidebar.tsx. Ninguno de los tres está en **Files**. Tal como está escrita, G4 entrega /portales/rrhh/planilla/conceptos y no hay forma de llegar desde la navegación.

*Qué hacer:* Agregar a **Files** lib/rrhh/menu.ts (Modify), lib/rrhh/menu.test.ts (Modify) y components/rrhh/sidebar.tsx (Modify), y un paso que diga bajo qué alcance aparece la entrada nueva —el criterio del archivo es el ALCANCE, no el permiso: una pantalla que habla de un conjunto de personas no se le muestra a quien tiene alcance 'propio'. Lo mismo para la pantalla de G5 (/portales/rrhh/planilla) y la de comparación de G6.


## Task G14: Las cuatro preguntas abiertas del §14 — decisiones de MPL, no de quien programa

`chico` · bloqueado por: decisión de MPL

**Pasos:**

- [ ] Mandar las cuatro preguntas juntas, en una sola reunión con el contador y gerencia (texto exacto en `lo_que_necesita_de_MPL`): cuota impagable, viático no liquidado, numeración de planillas por empresa, y retención del ISR (mensual proyectada con ajuste anual, o directa por quincena).
- [ ] Dejar por escrito la respuesta de cada una en el §14 del diseño, con fecha y quién la dio. Una decisión que vive solo en la memoria de una conversación se vuelve a discutir en tres meses.
- [ ] La de la cuota impagable define un PARÁMETRO, no código (lo dice el propio §14.1): sea cual sea la respuesta, los tres valores tienen que seguir siendo configurables.
- [ ] La de la numeración afecta el diseño de la numeración de rrhh_planillas y por lo tanto a G5: conviene tenerla ANTES de escribir esa migración, porque cambiar un correlativo después de emitir planillas no se puede.
- [ ] La del ISR cambia la forma del cálculo, no solo un número: proyectada mensual con ajuste anual y retención directa por quincena dan resultados distintos y el motor tiene que saber cuál implementa.

**Si sale mal.** La numeración decidida tarde obliga a renumerar planillas ya emitidas, que en un sistema auditable no se hace. El ISR decidido por defecto hace que todo el año se retenga por un método que después hay que ajustar persona por persona.


## Task G5: Plan 2, PR B — las cuatro tablas de la corrida y el motor conectado, con la máquina de estados

`grande` · bloqueado por: nada · depende de G4

**Pasos:**

- [ ] Escribir supabase/migrations/20261128000000_nomina_corrida.sql con las cuatro tablas, TODAS con empresa_id not null references rrhh_empresas(id) on delete restrict, y las hijas con FK COMPUESTA contra (empresa_id, id) de la madre — el mismo recurso que ya usa 20260918000000_nomina_catalogo_conceptos.sql en sus tres tablas hijas, y por la misma razón: sin ella una línea de planilla de la empresa X puede colgar de una planilla de la empresa Y.
- [ ] Incluir en esa migración, para cada tabla, las tres sentencias de G1. El guardián de G2 va a fallar si faltan, que es exactamente para lo que existe.
- [ ] Agregar las cuatro claves a TABLAS_CON_EMPRESA en lib/empresas/tablas.ts y su entrada en IDENTIDAD_DE_LA_TABLA (el Record no admite claves de menos: si falta una, no compila).
- [ ] Escribir lib/rrhh/planilla/estados.ts como módulo PURO con la máquina de los dos cierres: borrador → calculada → cerrada → contabilizada, más anulada solo desde calculada, y recalcular solo desde calculada. Copiar el molde de lib/rrhh/estados-solicitud.ts, que ya separa la transición pura de la acción que escribe.
- [ ] Guardar el snapshot al CERRAR, con VERSION_MOTOR (hoy 1, motor/index.ts:38), los parámetros exactos y el salario. Una planilla cerrada es inmutable: el recálculo nunca la reescribe, y un aumento retroactivo va como ajuste del período siguiente.
- [ ] Las validaciones de cierre que hoy se hacen a ojo sobre el Excel, cada una con su test: nadie sin contrato vigente, nadie con neto negativo, ningún préstamo descontado dos veces, y la suma de las líneas cuadrando con los totales de la planilla.
- [ ] Leer los insumos con ámbito: rrhh_contratos (OJO: todavía NO está en TABLAS_CON_EMPRESA — entra en el PR 2 del Incremento 3, ver PENDIENTES.md:1800-1806, así que hay que coordinar o leerlo con exención declarada), rrhh_ausencias y rrhh_incapacidades (esas tres sí están, líneas 73-78 de lib/empresas/tablas.ts).
- [ ] Escribir el verificador supabase/migrations/verificar-20261128-nomina-corrida.sql y correrlo en Docker con las tres pasadas.

**Si sale mal.** Es el PR que toca dinero. Un snapshot que no se congela al cerrar hace que una planilla vieja se recalcule con parámetros nuevos y la historia contable deje de ser auditable. Una FK simple en vez de compuesta deja líneas de una empresa colgando de planillas de otra, y eso se descubre cuando alguien imprime un comprobante con el neto equivocado.

**Corrección del escéptico — imprecision.** `depende_de: ["G4"]` omite la decisión de numeración, aunque la propia G14 dice que «la numeración hay que decidirla ANTES de escribir la migración de G5, porque renumerar planillas ya emitidas no se hace». Quien ejecute siguiendo el grafo de dependencias escribe 20261128000000_nomina_corrida.sql con un correlativo inventado.

*Qué hacer:* O agregar G14 (al menos su pregunta 3) a `depende_de` de G5, o escribir en los pasos de G5 que el PR B NO define numeración de planillas y que esa columna entra en un PR posterior, una vez respondido el §14.3. Las dos son defendibles; dejarlo implícito no.


## Task G6: Plan 2, PR C — las entradas variables: novedades, préstamos con amortización y marcajes

`grande` · bloqueado por: nada · depende de G5

**Pasos:**

- [ ] Escribir la migración con las cuatro tablas, con empresa_id, FK compuestas y las tres sentencias de seguridad.
- [ ] lib/rrhh/planilla/prestamos.ts PURO: el plan de amortización se calcula sin base y sin fecha de hoy, como el motor. La cuota que vence en el período es una consulta; el plan es una función.
- [ ] La política de cuota impagable NO se cablea: es un parámetro del préstamo o de la empresa, con los tres valores que el diseño nombra (descontar parcial, posponer, forzar). Hasta que MPL la defina (G14), el valor por defecto es el que menos daño hace y la pantalla DICE cuál está aplicando. No elegir uno en silencio.
- [ ] La importación de marcajes es IDEMPOTENTE por colaborador y marca, con el mismo patrón de deduplicación de los webhooks de reclamos. Y el principio del diseño §8: las marcas PROPONEN, la persona dispone — una marca no se convierte en novedad sin que alguien la confirme.
- [ ] El parser del archivo del reloj queda detrás de una función pura `interpretarMarcajes(texto)`, con el formato como dato: hoy es el inventado de docs/superpowers/specs/2026-09-18-nomina-formatos-provisionales.md §2, y se reemplaza cuando llegue el real (G13).
- [ ] La pantalla de comparación contra el Excel (app/portales/rrhh/planilla/comparacion/page.tsx): es una pantalla del módulo y no un script suelto, porque hay que repetirla cada vez que el contador toque un parámetro. Es la que sostiene la corrida en paralelo de dos períodos que el diseño §11 exige antes de sustituir el proceso actual.

**Si sale mal.** Una importación de marcajes no idempotente duplica horas extra y paga de más. Una política de cuota impagable elegida en silencio descuenta a alguien más de lo que puede, o deja de descontar sin que nadie lo sepa, y las dos cosas se descubren en el recibo.


## Task G10: El cuerpo de la plantilla de contrato — pedírselo a MPL y cargarlo

`chico` · bloqueado por: dato de MPL

**Pasos:**

- [ ] Preparar el pedido con la lista EXACTA de los 17 marcadores disponibles, copiada de lib/rrhh/contrato-documento.ts:37-54: colaborador, identidad, direccion, empresa, razon_social, rtn_empresa, puesto, departamento, sede, tipo_contrato, jornada, salario, moneda, fecha_inicio, fecha_fin, fecha_emision. Cualquier dato que el contrato necesite y no esté en esa lista es trabajo de código adicional, no un detalle de redacción.
- [ ] Mandar el pedido (texto exacto en `lo_que_necesita_de_MPL`).
- [ ] Cuando llegue el texto: pegarlo en Catálogos → plantilla del contrato, en el portal (components/rrhh/plantilla-contrato-view.tsx, montada en app/portales/rrhh/catalogos/page.tsx:142). NO por SQL Editor: la acción guardarPlantillaContrato exige canEdit y alcance 'todos', y deja rastro de quién la actualizó.
- [ ] Generar una vista previa con un colaborador real y revisar que `resolverPlantilla` no reporte ningún marcador desconocido ni faltante: `generarContratoDocumento` se niega a enviar un contrato que los tenga, y es la validación que impide imprimir un `{{colaboradr}}` en medio de un contrato firmado.
- [ ] Resolver antes de cargar la pregunta de si la plantilla es una para todo el grupo o una por empresa (ver decisiones abiertas): `rrhh_plantillas_contrato` todavía no tiene empresa_id — entra en el PR 2 del Incremento 3 (PENDIENTES.md:1800-1806).

**Si sale mal.** Si se carga un texto redactado por nosotros en vez del que usa MPL, el portal emite contratos laborales con cláusulas que ningún abogado de MPL aprobó, y quedan firmados y congelados con su hash. Un contrato firmado no se puede editar (el trigger de la migración lo impide a propósito): corregirlo después es anularlo y volver a firmar con cada persona.


## Task G11: Los tres parámetros de incapacidad — las preguntas al contador y al IHSS por escrito

`chico` · bloqueado por: dato de MPL · depende de G8

**Pasos:**

- [ ] Mandar las tres preguntas (texto exacto en `lo_que_necesita_de_MPL`), por separado: enfermedad y riesgo profesional al contador; la pregunta de si el IHSS está pagando hoy, al IHSS POR ESCRITO.
- [ ] No aceptar como respuesta un número sin artículo citable: la pantalla exige la fuente y la rechaza vacía, y `loQueFalta()` (lib/rrhh/parametros.ts) muestra 'Cargado sin decir de qué norma sale' para la fila que llegue a medias.
- [ ] Cuando lleguen: cargarlos UNO POR VEZ desde Catálogos → Parámetros legales, eligiendo 'primera carga' (son filas con valor null, así que no hay nada que versionar). El SQL crudo equivalente está en PENDIENTES.md:1300-1307 por si hiciera falta, pero la pantalla es el camino: es la que obliga a distinguir corregir de versionar.
- [ ] Maternidad NO se carga con esta forma: va por la clave nueva de G8. Si el contador responde 'maternidad son 0 días', esa respuesta no se puede cargar — hay que volver a preguntar con la forma de complemento.

**Si sale mal.** Cargar el '3 días' que repite la literatura sin artículo citable: PENDIENTES.md:1246-1256 muestra que ese número descansa en un salto lógico (el Art. 70 dice que el IHSS empieza a pagar el cuarto día, no que el patrono pague los tres primeros) y que su origen más plausible es el Art. 48, que habla de otra cosa. Un parámetro mal cargado reparte mal todas las incapacidades y queda como hecho histórico versionado.


## Task G12: Las tasas reales — IHSS por régimen con su techo, RAP, INFOP y los tramos del ISR del año

`chico` · bloqueado por: dato de MPL · depende de G4

**Pasos:**

- [ ] Mandar el pedido al contador (texto exacto en `lo_que_necesita_de_MPL`), pidiendo cada número con su norma y su vigencia, no una tabla sin fuente.
- [ ] Recibir en el formato que el catálogo puede guardar: una fila por concepto con clave, naturaleza, tipo de fórmula y sus parámetros. Recordar que una tasa se guarda como FRACCIÓN (2.5% = 0.025): lib/rrhh/planilla/tipos.ts:70-77 lo exige con un `.max(1)` y explica por qué.
- [ ] Los tramos del ISR vienen como tabla con cuatro columnas por fila (desde, hasta, tasa, cuota fija) y su año de vigencia — no caben en un parámetro escalar, van a rrhh_concepto_tramos.
- [ ] Cargarlos desde la pantalla de G4, versionando: una tasa que cambia no se edita, se cierra con vigente_hasta y se abre una nueva. Así una planilla de marzo se sigue recalculando con la tasa de marzo.
- [ ] Después de cargarlos, correr la comparación contra el Excel de DOS períodos completos (diseño §11.2) antes de sustituir el proceso actual. No es opcional: el motor calcula con lo que le carguen, y si un parámetro está mal, paga mal.

**Si sale mal.** Es el riesgo más grande de todo el frente. Copiar las tasas de prueba de casos-ley.test.ts produce un catálogo con números plausibles que calculan sin error y pagan mal a 44 personas, y un IHSS o un ISR mal retenido es un problema con una institución, no un bug. El `.max(1)` del esquema atrapa un 25 escrito donde iba 0.25, pero no atrapa un 0.025 que debía ser 0.035.


## Task G13: Los cinco formatos externos del §13 — banco, gobierno, contabilidad y reloj

`mediano` · bloqueado por: dato de MPL

**Pasos:**

- [ ] Mandar los cuatro pedidos por separado, a cuatro destinatarios distintos (texto exacto en `lo_que_necesita_de_MPL`): Davivienda, las instituciones (RAP, ISR, IHSS, INFOP), el contador por QuickBooks, y el proveedor o el manual del reloj biométrico.
- [ ] Pedir en cada caso el DOCUMENTO del formato vigente, no una muestra: una muestra no dice qué es obligatorio, qué largo tiene cada campo ni qué pasa con un acento.
- [ ] Al recibir cada uno: reemplazar la función correspondiente y su VERSION_FORMATO, y dejar la versión vieja documentada para que los archivos ya generados se sigan explicando (regla 2 del §2 del documento de formatos).
- [ ] Antes del TXT de Davivienda, revisar la cobertura de datos: rrhh_expediente.banco y .cuenta_bancaria existen (20260822000000_rrhh_expediente.sql:56-57) pero con default cadena vacía. El generador tiene que validar primero y NOMBRAR a quién le falta la cuenta, en vez de emitir un archivo incompleto el día del pago.

**Si sale mal.** Un archivo bancario rechazado el día del pago: nadie cobra y nadie sabe por qué hasta abrir el TXT campo por campo. Y un archivo de gobierno mal formado puede aceptarse y declarar mal, que es peor porque no avisa.

**Corrección del escéptico — rompe_la_tarea.** `npx vitest run lib/rrhh/planilla/archivos` apunta a un directorio que no existe (lib/rrhh/planilla/ contiene sólo motor/, tipos.ts y tipos.test.ts) y que ninguna tarea de este frente crea: los **Files** de G13 son dos documentos de docs/superpowers/specs y una migración. Vitest termina con «No test files found» y código distinto de cero, así que el comando ni siquiera distingue hecho de no hecho.

*Qué hacer:* Separar las dos mitades. La parte que G13 sí puede verificar hoy es documental y se comprueba con un grep: que docs/superpowers/specs/2026-09-18-nomina-formatos-provisionales.md deje de abrir con «TODOS LOS FORMATOS DE ESTE DOCUMENTO SON INVENTADOS» para el formato que llegó, y que cada §4-§10 reemplazado cite el documento recibido con fecha y quién lo mandó. La parte de código (una función pura por formato con su VERSION_FORMATO y su test de forma) es del Plan 3 y hay que decirlo: nombrarla acá con un comando que no existe hace que la tarea parezca verificable cuando no lo es.


## Task G15: La columna y el formulario donde se captura el subsidio que el IHSS efectivamente otorgó

`mediano` · bloqueado por: código


## Task G16: rrhh_contratos: o entra en TABLAS_CON_EMPRESA, o se declara su exención con conteo

`mediano` · bloqueado por: código


## Task G17: La fila en PENDIENTES.md para las migraciones de G5 y G6

`mediano` · bloqueado por: código
