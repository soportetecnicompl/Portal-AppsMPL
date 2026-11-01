# Acciones de cuenta y licencias de Google — diseño

Fecha: 2026-10-02
Base: `0fc01e9` (main, con el Incremento 1 de Google Workspace y el Incremento 2 de multiempresa)
Estado: diseño aprobado en conversación, pendiente de plan de implementación

---

## 1. El problema

El Incremento 1 puso Google Workspace en IT Manager y anda. Al usarlo aparecieron cuatro huecos, todos del mismo tipo: **el portal decide por el operador cosas que la consola de Google le deja decidir a él.**

- **La contraseña siempre es automática y siempre fuerza el cambio.** La consola te deja escribirla y te deja no forzar el cambio. El portal no.
- **Suspender dispara al toque, sin nota y sin confirmación.** Un clic por error deja a alguien sin correo, y después nadie sabe por qué se suspendió.
- **Cerrar sesiones no tiene botón.** La acción existe desde la Task 8, probada, pero nunca se expuso.
- **Las licencias solo se miran.** No se pueden asignar ni quitar, y el módulo de Licencias no sabe cuántas están realmente en uso.

El cuarto es el que más cuesta, y por una razón que no era evidente: **una cuenta suspendida conserva su licencia y se cobra igual que una activa.** Suspender a alguien y dejarlo así es pagar indefinidamente por una cuenta que nadie usa. El panel de huérfanas ya lo marca; lo que falta es poder hacer algo al respecto desde el portal.

---

## 2. Decisiones tomadas

| Pregunta | Decisión |
|---|---|
| ¿Contraseña escrita a mano? | Sí, con "generar automáticamente" como opción por defecto |
| ¿Se puede no forzar el cambio? | Sí. Paridad con la consola; la decisión es del operador |
| ¿La nota al suspender sale del offboarding? | **No se puede hoy**: el offboarding no tiene ese campo ni toca Google. Ver §5 |
| ¿Quién manda en las licencias de Google? | **Google**, para quién tiene qué. El portal nunca inventa asignaciones |
| ¿Y lo que Google no expone? | **Lo carga el operador**: puestos comprados, costo, ciclo, renovación |
| ¿Dónde se administran? | En las dos pantallas: el módulo de Licencias y la ficha del empleado |
| ¿Cómo se enlaza una licencia con su SKU? | **Elección manual** al editar la licencia. Adivinar por nombre falla en silencio |
| ¿Plan de Google? | **Anual.** Solo se puede asignar hasta lo comprometido |

---

## 3. Alcance

**Entra:** las opciones de contraseña, el formulario de suspensión con nota y confirmación, el botón de cerrar sesiones, y la administración de licencias de Google (asignar, quitar, y el consumo real en el módulo de Licencias).

**No entra:**
- **Los dispositivos** — ver en cuáles inició sesión alguien y cerrar sesión por dispositivo. Es la Cloud Identity Devices API, o sea el Incremento 2 de Google Workspace, con su propio diseño.
- **Conectar el offboarding con Google.** Ver §5.
- **Eliminar cuentas.** Sigue fuera: la baja es suspensión.

---

## 4. Contraseñas

### 4.1 Lo que cambia

`resetearGoogle` y `altaGoogle` pasan a recibir dos datos más:

```ts
{ employeeId: string
  contrasena?: string           // ausente o vacía ⇒ la genera el servidor
  cambiarAlIngresar?: boolean }  // ausente ⇒ el servidor asume true
```

Los dos defaults los pone **el servidor**, no el formulario. Un cliente que omita `cambiarAlIngresar` obtiene el comportamiento seguro; para no forzar el cambio hay que mandar `false` explícito.

La pantalla abre un formulario —como ya hace el alta— con la elección entre **generar automáticamente** (marcada) y **escribir una**, el campo de texto que aparece solo en el segundo caso, y la casilla **"pedir que la cambie al iniciar sesión"** (marcada).

### 4.2 Los valores por defecto son los seguros, a propósito

Automática y con cambio obligatorio. Salirse de ahí es una elección deliberada cada vez, no el estado de reposo. Es la única defensa que queda cuando alguien hace esto diez veces por semana sin leer.

### 4.3 Validación

El servidor rechaza una contraseña vacía o de puros espacios. **No duplica la política de complejidad del dominio**: esa la aplica Google y su 400 ya se traduce en `lib/google/errores.ts` a "La contraseña no cumple la política del dominio". Reimplementarla acá sería tener dos reglas que se pueden desincronizar.

### 4.4 El secreto y el registro

`SecretoUnaVez` **solo aparece cuando la generó el portal**. Si la escribió el operador, ya la sabe: mostrársela con el aviso de que no se vuelve a ver es ruido que entrena a ignorar el aviso.

El registro de actividad anota **el modo**, nunca la contraseña:

> `Contraseña de Google restablecida: ana.paz@mpl.hn (escrita a mano, sin cambio obligatorio)`

Esa es la elección que importa auditar: es la que deja al operador conociendo una contraseña que la persona va a seguir usando.

---

## 5. Suspender

### 5.1 El formulario

Tres cosas antes de ejecutar:

- **Nota, obligatoria.** Texto libre. Entra en la descripción del renglón de actividad.
- **Confirmación explícita.** Hoy un clic por error deja a alguien sin correo sin ninguna fricción.
- **Casilla "liberar la licencia"**, marcada por defecto. Ver §5.3.

### 5.2 La nota NO sale del offboarding, y por qué

El pedido original era que, viniendo de un offboarding, la observación se trajera de ahí. **No se puede: `components/it-manager/offboarding-wizard.tsx` no tiene campo de observación, y el offboarding no suspende la cuenta de Google.** Esa conexión no existe.

Conectarlos es trabajo aparte, y encaja con la coreografía que el diseño del Incremento 1 ya había dejado para n8n: suspender, transferir el Drive, quitar licencias, avisar por Slack. Son varios pasos que pueden fallar y reintentarse por separado, que es exactamente lo que un webhook asíncrono hace mejor que una Server Action.

Por ahora: la nota se escribe en el formulario.

### 5.3 Suspender no libera la licencia

Verificado contra la documentación de Google: **un usuario suspendido se cobra al mismo precio que uno activo.** La licencia se libera solo quitando la asignación o eliminando la cuenta.

Por eso la casilla viene marcada: el caso normal es querer el puesto de vuelta. Al marcarla, la acción hace dos cosas —suspende y quita la asignación— y deja **dos renglones separados** en la bitácora, porque son dos hechos distintos y uno puede fallar sin el otro.

**Qué licencia quita:** la que Google reporta para esa persona, leída del mapa de asignaciones. Si no tiene ninguna, la casilla no hace nada y el resultado lo dice —no es un error—. Si el quite falla después de una suspensión exitosa, el mensaje tiene que decir que **la cuenta sí quedó suspendida**, igual que ya hace el cierre de sesiones fallido: una falla parcial no puede leerse como falla total.

El formulario lo dice en texto, no solo en la casilla: *suspender por sí solo no libera la licencia; se sigue cobrando igual que una cuenta activa.*

### 5.4 Reactivar avisa

Al reactivar, el portal advierte que **la licencia no vuelve sola**. Es la contrapartida de acoplar las dos acciones, y es mejor verla en pantalla que descubrirla cuando alguien vuelve y no puede entrar a su correo.

---

## 6. Cerrar sesiones

`cerrarSesionesGoogle` existe desde la Task 8, con sus tests, y nunca tuvo botón. Se expone.

**Es una sola operación, no dos.** `users.signOut` de Google cierra todas las sesiones web y de dispositivo **y resetea las cookies de inicio**. Lo que en la consola parecen dos botones acá es uno.

**Avisa del retardo.** Google documenta hasta **10 minutos** de propagación, y **hasta una hora** para las sesiones de Gmail. Sin ese aviso el operador aprieta, prueba, ve que la sesión sigue viva y concluye que no funcionó.

---

## 7. Licencias

La parte grande, y la que cambia un límite del diseño anterior: **`apps.licensing` pasa de lectura a escritura.**

### 7.1 El reparto: quién sabe qué

Google y el portal saben cosas distintas, y ninguno sabe las dos:

| Dato | Quién lo tiene |
|---|---|
| Quién tiene asignada cada licencia | **Google**, siempre. El portal nunca lo inventa ni lo guarda |
| Cuántos puestos se compraron | **El operador**, a mano. No hay API que lo diga |
| Cuánto cuesta cada puesto, ciclo, renovación | **El operador**. Google no expone precios |

Con las dos mitades el portal puede decir **"12 de 15 asignadas"**: el 15 lo declaró el operador, el 12 lo contó de Google.

### 7.2 Por qué el total es declarado, y qué se rompe

La Licensing API informa asignaciones, no inventario. Lo que diga cuántos puestos compraste vive en la Reseller API, que es para revendedores y no aplica.

Entonces el `total_units` del portal puede quedar viejo. Si el operador declara 15 y compró 12, el portal va a mostrar "quedan 3", el operador va a asignar, y **Google va a rechazar** — en plan anual solo se puede asignar hasta lo comprometido.

**Eso no es un bug, es el precio de poder ver la disponibilidad.** Lo que sí se hace es que el rechazo sea legible: cuando Google rechace por falta de puestos, el mensaje dice que *el total declarado en el portal puede estar desactualizado*, en vez de dejar un error crudo.

> El código de error exacto de ese rechazo **se escribe leyendo la respuesta real**, no adivinándolo. Hasta tenerlo, cae en la rama final de `errores.ts`, que imprime el status y el mensaje de Google — que es informativo aunque no sea amable. Es la misma regla con la que se escribió ese módulo.

### 7.3 El enlace con el SKU

`licenses` gana una columna:

```sql
alter table licenses add column if not exists google_sku_id text;
```

Nullable: una licencia de Adobe no tiene SKU de Google. Y única por empresa **solo cuando no es nula**, con un índice parcial — un `unique` común trataría a todos los nulos como colisión en algunos motores y acá la mayoría de los renglones van a ser nulos:

```sql
create unique index if not exists licenses_google_sku_por_empresa
    on licenses (empresa_id, google_sku_id)
 where google_sku_id is not null;
```

Sin eso, dos renglones de la misma empresa podrían apuntar al mismo SKU y el conteo de asignadas se duplicaría contra un total declarado que no se duplica.

**El producto no se guarda**, se asume `Google-Apps`. Es el único producto en juego hoy. Si mañana hace falta enlazar almacenamiento de Drive o Vault, se agrega la columna entonces: hoy sería una columna con un solo valor posible.

El SKU se **elige al editar la licencia**, de una lista con los SKUs que Google reporta en uso. Se permite además escribir uno a mano, para el caso de un SKU que todavía no tiene a nadie asignado.

### 7.4 Un cambio necesario en `lib/google/licencias.ts`

`asignacionesDeTenant` hoy devuelve `Map<correo, skuName>` y **descarta el `skuId`**, que es justo lo que hace falta para contar por SKU y para asignar. Pasa a devolver el id además del nombre.

Es un cambio de forma en una función que ya tiene consumidores (la ficha y el panel de huérfanas); los dos se actualizan.

### 7.5 Las dos pantallas

**El módulo de Licencias** muestra, en los renglones enlazados a un SKU, el consumo real: `total_units` declarado contra las asignaciones contadas en Google. Ahí es donde se responde *"¿cómo vamos con esta licencia?"*.

**La ficha del empleado**, en la pestaña Google, gana asignar y quitar. Ahí es donde se responde *"¿qué tiene esta persona?"*.

No es duplicar: son dos preguntas distintas y cada una ya tiene su pantalla.

### 7.6 Las dos operaciones

- **Asignar:** `POST /apps/licensing/v1/product/Google-Apps/sku/{skuId}/user` con `{ userId }`.
- **Quitar:** `DELETE /apps/licensing/v1/product/Google-Apps/sku/{skuId}/user/{userId}`.

Las dos pasan por el guard de acciones. **Quitar una licencia es escritura fuerte** —deja a alguien sin servicio— así que va con `admin`, no con `tecnico`, igual que suspender. Asignar también: es gasto.

Las dos registran en la bitácora, con el SKU y la persona.

---

## 8. Seguridad

Lo que ya existe y no cambia: los tres scopes, el candado que impide tocar cuentas que son admin en Google, el ámbito de empresa en toda lectura y escritura, y que la contraseña no se persiste en ningún lado.

Lo que esta ronda agrega:

- **`apps.licensing` pasa a escritura.** El scope ya estaba autorizado —se pidió desde el principio— así que no hay que volver a la consola de ningún tenant. Lo que cambia es que ahora el portal lo usa para escribir.
- **Dos acciones nuevas restringidas a `admin`:** asignar y quitar licencias. El `tecnico` las ve, no las ejecuta.
- **Poder no forzar el cambio de contraseña** debilita a propósito una garantía que el Incremento 1 daba por sentada. Es una decisión tomada con el usuario, con los valores por defecto puestos del lado seguro y el modo registrado en la bitácora.

---

## 9. Pruebas

**Puro, con tests:** la elección de modo de contraseña (generada vs. escrita) y su validación; el conteo de asignaciones por SKU a partir del mapa de Google.

**Con `fetch` mockeado:** asignar y quitar arman bien las rutas; el rechazo por falta de puestos se traduce; `asignacionesDeTenant` devuelve id y nombre.

**Server Actions:** que la contraseña escrita llegue intacta; que la vacía se rechace; que `cambiarAlIngresar: false` se propague; que el modo quede en la bitácora **y la contraseña no**; que suspender con la casilla marcada deje dos renglones; que asignar y quitar estén cerradas al `tecnico`.

**Componentes:** el formulario de contraseña muestra el campo solo al elegir "escribir una"; el de suspender exige la nota; el aviso de la licencia aparece al reactivar.

**A mano, una vez:** asignar una licencia real, quitarla, y forzar el rechazo por falta de puestos declarando un `total_units` mayor al real — que es el único modo de ver el error verdadero y escribir su traducción.

---

## 10. Continuación

**Incremento 2 de Google Workspace:** los dispositivos. Ver en cuáles inició sesión una persona y cerrar sesión por dispositivo, con la Cloud Identity Devices API. De ahí sale también el cruce contra el inventario de equipos por número de serie, que era el pedido original de ese incremento.

**El offboarding conectado a Google:** suspender, transferir el Drive, quitar licencias y avisar, como coreografía de n8n. Es donde la nota de la suspensión sí podría venir del flujo.
