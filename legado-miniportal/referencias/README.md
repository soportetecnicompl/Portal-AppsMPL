# Referencias del mini-portal legado

Material del portal original, de antes de este repositorio. Está acá como registro de lo que
existía, no como algo que el proyecto importe o ejecute: ningún archivo de `lib/`, `app/` o
`components/` lee nada de esta carpeta.

## Qué se sacó, y por qué

**2026-11-20 — el correo del destinatario en `MPL-Flujo-Reclamo-Gastos-Medicos.json`.**
El nodo de aviso (`sendTo`) llevaba la dirección personal de quien recibe la alerta de reclamo
médico. Ahora dice `destinatario-real-en-n8n@ejemplo.invalid`. **El valor real vive en la instancia
de n8n, no acá**, y si alguien vuelve a importar este flujo tiene que ponerlo a mano. El dominio
`.invalid` está reservado justamente para esto: no resuelve nunca, así que una importación
descuidada no manda correo a ningún lado.

Se conserva `soportetecnico@mpl.hn` en el `ccList`: es un buzón funcional de IT, no la dirección
personal de nadie.

**2026-11-20 — `DRN - MPL 01 2026.docx` (6,1 MB), borrado.**
Era el documento de requerimientos de **otro proyecto** (IA en Conciliación de Comisiones, Cobros,
marzo de 2026), que entró en el commit inicial como «referencia» y que ningún archivo de este
repositorio nombra. Llevaba adentro tres correos reales de MPL, uno de ellos de una persona que ni
siquiera está en el padrón del portal. Los llevaba **dentro del `.docx`**, que es un zip: un
`grep -I` sobre el árbol nunca los iba a ver, y por eso las verificaciones de privacidad daban
limpio con el archivo entero ahí.

Sale de aquí porque no es material de este producto y porque cargaba datos personales invisibles
para los controles del repositorio. Sigue en la historia de git hasta que corra la tarea A5 del
plan maestro, que lo saca en la misma pasada que el resto.

## Lo que se dejó a propósito

- **El `path` del webhook y los `webhookId`** del flujo de n8n. Sacarlos de este archivo no esconde
  nada: el mismo `path` está en `lib/reclamos/sync-sf.ts`, en `legado-miniportal/sitio-original/js/app.js`
  y en seis documentos de `docs/`. Además, desde el 2026-08-06 el webhook va autenticado con la
  cabecera `x-mpl-webhook-secret`. Si igual se quiere rotar, es un trabajo aparte y no de privacidad.
- **El dominio de Salesforce Lightning y el nombre de la aseguradora.** No son datos personales y
  están vivos en archivos actuales del proyecto.
- **Las plantillas del correo** con `{{ $json.Diagnostico__c }}` y compañía: son expresiones de n8n,
  no datos de nadie.
- **`Manual-de-Marca-MPL.pdf` (20 MB).** Es el manual de marca de MPL y no tiene datos personales
  que se puedan extraer. Una advertencia honesta: su texto está en imágenes, así que la extracción
  de texto devuelve 34 caracteres y **no sirve como prueba** de que no haya un correo impreso en
  alguna página. Lo que sí es cierto es que no hay razón para que lo tenga. Su tamaño —20 de los
  28 MB del `.git`— es un problema aparte, de peso, no de privacidad.

## Cómo se verifica

`node scripts/privacidad/binarios-declarados.mjs` exige que todo archivo binario versionado esté
declarado en su inventario con qué es y qué se sabe de su contenido. Un binario nuevo sin declarar
pone la verificación en rojo, que es la única forma de que nadie vuelva a meter un documento con
datos personales adentro sin que se note.
