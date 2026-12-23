/**
 * El inventario de archivos binarios versionados.
 *
 * ── Por qué existe ──
 *
 * Las verificaciones de privacidad de este repositorio leen texto: `grep`, `readFile`, los
 * guardianes estructurales. Un `.docx` es un zip y un `.pdf` guarda su texto comprimido, así que
 * un binario puede llevar adentro correos, nombres o identidades y **todas** las comprobaciones
 * van a decir que el árbol está limpio.
 *
 * No es hipotético. El 2026-11-20 se encontró `legado-miniportal/referencias/DRN - MPL 01 2026.docx`
 * —el documento de requerimientos de OTRO proyecto, que nadie en este repositorio nombra— con tres
 * correos reales adentro. Estuvo desde el commit inicial, pasó la limpieza de datos reales del
 * 2026-09-06 sin que nadie lo mirara, y `grep -rI` nunca lo iba a ver.
 *
 * Parsear todos los formatos binarios para buscar datos personales no es realista. Lo que sí se
 * puede sostener en el tiempo es esto: **que cada binario versionado esté declarado**, con qué es y
 * qué se sabe de su contenido. Un binario nuevo sin declarar pone la verificación en rojo, y eso
 * obliga a que una persona lo mire en el momento en que entra, que es el único momento barato.
 *
 * ── Cómo se usa ──
 *
 *   node scripts/privacidad/binarios-declarados.mjs     → sale 0 si todo está declarado, 1 si no
 *
 * Lo corre además `scripts/privacidad/binarios-declarados.test.ts` en cada corrida de la suite.
 */

import { execFileSync } from 'node:child_process'
import { openSync, readSync, closeSync, statSync } from 'node:fs'

/**
 * Qué binario es cada uno y qué se sabe de lo que lleva adentro.
 *
 * `revisado` es una afirmación con fecha, no una impresión: dice cómo se miró. Si no se pudo mirar
 * —un PDF cuyo texto son imágenes— se escribe eso, no «limpio».
 */
export const BINARIOS_DECLARADOS = {
  'legado-miniportal/referencias/MPL_MiniPortal_Plan.pdf': {
    que: 'El plan del mini-portal original, de antes de este repositorio.',
    revisado:
      '2026-11-20, con pdftotext: 6.934 caracteres de texto, 0 correos, 0 identidades hondureñas.',
  },
  'legado-miniportal/referencias/Manual-de-Marca-MPL.pdf': {
    que: 'El manual de marca de MPL. 20 de los 28 MB del .git son este archivo.',
    revisado:
      '2026-11-20, con pdftotext: devuelve 34 caracteres porque su texto está en imágenes. ' +
      'Eso NO prueba que no haya un correo impreso en alguna página; lo que se afirma es que no ' +
      'hay motivo para que lo tenga, no que se haya comprobado.',
  },
  // La presentación de /presentacion es PÚBLICA: todo lo que entre acá lo ve cualquiera con el enlace.
  'public/presentacion/dm-sans.woff2': {
    que: 'La letra DM Sans, subconjunto latino, descargada de Google Fonts.',
    revisado: '2026-12-22, por su firma woff2 y viéndola en pantalla. No lleva datos.',
  },
  'public/presentacion/i/analitica.png': {
    que: 'Captura de Analítica: plantilla y movimiento, solo cifras agregadas.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/ausentismo.png': {
    que: 'Captura de Analítica: ausentismo por mes, solo cifras agregadas.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/caso.png': {
    que: 'Captura del formulario vacío para reportar un caso confidencial.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/clima.png': {
    que: 'Captura de los resultados agregados de una encuesta de clima.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/costos.png': {
    que: 'Captura del reporte de costos de licencias de IT Manager.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/equipos.png': {
    que: 'Captura del inventario de equipos, con series DEMO y correos mpl.example.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/eval-shot.png': {
    que: 'Captura de una evaluación comparada, de una persona ficticia.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/evaluaciones2.mp4': {
    que: 'Video del recorrido de evaluaciones 360, de 97 segundos.',
    revisado: '2026-12-23, viendo 24 cuadros repartidos en todo el video, no cuadro a cuadro: solo datos de demostración.',
  },
  'public/presentacion/i/ficha.png': {
    que: 'Captura de la ficha de una persona ficticia, con identidad en ceros.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/inicio.png': {
    que: 'Captura del inicio de una colaboradora ficticia.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/onboarding.png': {
    que: 'Captura del ingreso de una persona ficticia.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/poster-eval.jpg': {
    que: 'Portada del video de evaluaciones, solo texto y logo.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/poster-vac.jpg': {
    que: 'Portada del video de vacaciones, solo texto y logo.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/procesos.png': {
    que: 'Captura de la lista de ingresos y salidas, con personas ficticias.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/salida-bloqueo.png': {
    que: 'Captura del bloqueo de una baja, con una persona ficticia.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/salida-carriles.png': {
    que: 'Captura de las tareas de una baja, sin nombre del colaborador.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/soporte.png': {
    que: 'Captura del formulario vacío de soporte de IT.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/tramites.png': {
    que: 'Captura de los trámites recibidos, con personas ficticias.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/vacaciones2.mp4': {
    que: 'Video del recorrido de vacaciones, de 69 segundos.',
    revisado: '2026-12-23, viendo 24 cuadros repartidos en todo el video, no cuadro a cuadro: solo datos de demostración.',
  },
  'public/presentacion/i/z-cal.png': {
    que: 'Recorte del calendario de ausencias, con personas ficticias.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/z-colab.png': {
    que: 'Recorte del inicio de una colaboradora ficticia.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/z-estado.png': {
    que: 'Recorte del estado de una solicitud de vacaciones, sin nombres.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/z-form.png': {
    que: 'Recorte del formulario de vacaciones, sin nombres.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/z-jefe.png': {
    que: 'Recorte de la bandeja de la jefatura, con una persona ficticia.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
  'public/presentacion/i/z-rrhh.png': {
    que: 'Recorte de Analítica, solo cifras agregadas.',
    revisado: '2026-12-23, abriéndola y buscando metadatos: solo datos de demostración, sin metadatos.',
  },
}

/**
 * Firmas de formatos cuyo contenido un `grep` no puede leer: contenedores y documentos que
 * guardan su texto comprimido o empaquetado.
 */
const FIRMAS = [
  { nombre: 'pdf', bytes: [0x25, 0x50, 0x44, 0x46] }, // %PDF
  { nombre: 'zip (docx, xlsx, pptx, jar…)', bytes: [0x50, 0x4b, 0x03, 0x04] }, // PK..
  { nombre: 'zip vacío', bytes: [0x50, 0x4b, 0x05, 0x06] },
  { nombre: 'png', bytes: [0x89, 0x50, 0x4e, 0x47] },
  { nombre: 'jpeg', bytes: [0xff, 0xd8, 0xff] },
  { nombre: 'gif', bytes: [0x47, 0x49, 0x46, 0x38] },
  { nombre: 'gzip', bytes: [0x1f, 0x8b] },
  { nombre: 'woff', bytes: [0x77, 0x4f, 0x46, 0x46] },
  { nombre: 'woff2', bytes: [0x77, 0x4f, 0x46, 0x32] },
  { nombre: 'ttf/otf', bytes: [0x00, 0x01, 0x00, 0x00] },
  { nombre: 'otf', bytes: [0x4f, 0x54, 0x54, 0x4f] },
]

/**
 * ¿Un `grep` sobre este archivo puede leer lo que lleva adentro?
 *
 * ── Por qué NO alcanza con buscar bytes NUL ──
 *
 * Esa es la heurística obvia, y es la que usa git. Falla acá, en este mismo repositorio:
 * `legado-miniportal/referencias/MPL_MiniPortal_Plan.pdf` **no tiene un solo byte NUL** en sus
 * 17.857 bytes, así que `git ls-files --eol` lo reporta como `i/lf`, es decir, texto. Y sin
 * embargo su contenido va comprimido y ningún grep lo lee.
 *
 * Por eso el criterio no es «binario» sino «opaco para un grep», y se decide por la firma del
 * formato, con el barrido de NUL como red de atrás para lo que no esté en la lista.
 */
export function esOpaco(ruta, muestra = 8000) {
  let fd
  try {
    const tam = statSync(ruta).size
    if (tam === 0) return false
    fd = openSync(ruta, 'r')
    const buf = Buffer.alloc(Math.min(muestra, tam))
    readSync(fd, buf, 0, buf.length, 0)
    for (const f of FIRMAS) {
      if (f.bytes.every((b, i) => buf[i] === b)) return true
    }
    return buf.includes(0)
  } catch {
    return false
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/** Los archivos que git tiene versionados. */
export function archivosVersionados(cwd = process.cwd()) {
  return execFileSync('git', ['ls-files', '-z'], { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\0')
    .filter(Boolean)
}

/**
 * Compara el árbol contra el inventario.
 *
 * Devuelve las dos formas de estar mal, por separado, porque se arreglan distinto:
 * `sinDeclarar` es un binario que entró y nadie miró; `sobrantes` es una declaración que quedó
 * apuntando a un archivo que ya no está, y que si se deja termina dando permiso a un nombre vacío.
 */
export function revisar(cwd = process.cwd()) {
  const binarios = archivosVersionados(cwd).filter(f => esOpaco(`${cwd}/${f}`))
  const declarados = Object.keys(BINARIOS_DECLARADOS)
  return {
    binarios,
    sinDeclarar: binarios.filter(f => !(f in BINARIOS_DECLARADOS)),
    sobrantes: declarados.filter(f => !binarios.includes(f)),
  }
}

// Como CLI.
if (process.argv[1] && process.argv[1].endsWith('binarios-declarados.mjs')) {
  const { binarios, sinDeclarar, sobrantes } = revisar()
  if (sinDeclarar.length === 0 && sobrantes.length === 0) {
    console.log(`PASA — ${binarios.length} binario(s) versionado(s), todos declarados.`)
    process.exit(0)
  }
  for (const f of sinDeclarar) {
    console.error(
      `SIN DECLARAR  ${f}\n` +
        `  Un binario puede llevar correos, nombres o identidades que ningún grep del repositorio ve.\n` +
        `  Miralo, y agregalo a BINARIOS_DECLARADOS en scripts/privacidad/binarios-declarados.mjs\n` +
        `  diciendo qué es y cómo lo miraste. Si no se puede mirar, escribí eso.`,
    )
  }
  for (const f of sobrantes) {
    console.error(`DECLARACIÓN SOBRANTE  ${f}\n  Ya no está versionado: sacá su entrada del inventario.`)
  }
  process.exit(1)
}
