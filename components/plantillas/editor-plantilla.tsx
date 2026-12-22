'use client'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CircleCheck, Eye, FilePlus2, Plus, Save, Send, TriangleAlert } from 'lucide-react'
import { crearPlantillaLibre, guardarVersionTexto, vistaPreviaTexto } from '@/lib/plantillas/actions'
import type { PlantillaTexto } from '@/lib/plantillas/server'
import type { PersonaAplicable } from '@/lib/plantillas/aplicar-server'
import { AplicarPlantilla } from './aplicar-plantilla'
import { MAX_TITULO, marcadoresDe, validarTexto } from '@/lib/plantillas/texto'
import { Button } from '@/components/ui/button'
import { EstadoVacio } from '@/components/ui/estado-vacio'

const ERROR_GENERICO = 'No se pudo completar la acción. Revisa tu conexión e inténtalo de nuevo.'
const CODIGO_NUEVA = 'libre_nueva' // solo para validar el texto antes de que exista el código real

const CLASE_CAMPO =
  'mt-1 w-full px-3 py-2 rounded-sm border border-brand-20 bg-page text-sm text-ink-100 font-normal outline-none focus:border-brand'

/**
 * Las plantillas de texto: la lista de la empresa, el editor de la elegida y el alta de una libre.
 *
 * Todo lo de acá es presentación: el permiso, el ámbito y la validación de verdad las hacen la página
 * y las acciones del servidor (`validarTexto` se repite aquí solo para avisar mientras se escribe).
 * Cada acción puede lanzar, así que todas van en try/catch y el error sale en un `role="alert"`.
 */
export function EditorPlantillas({
  plantillas, personas,
}: {
  plantillas: PlantillaTexto[]
  /** Las personas a quienes se puede pedir firma; sin ellas (o con error al leerlas) no hay botón «Aplicar». */
  personas?: PersonaAplicable[] | null
}) {
  const [seleccion, setSeleccion] = useState<string | null>(plantillas[0]?.codigo ?? null)
  const [creando, setCreando] = useState(false)
  const actual = plantillas.find(p => p.codigo === seleccion) ?? plantillas[0] ?? null

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variante="secundario" tamano="tactil" onClick={() => setCreando(true)} disabled={creando}
          icono={<Plus className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}>
          Nueva plantilla de texto
        </Button>
        <Link href="/portales/rrhh/firmas" className="text-sm text-brand-100 hover:text-brand-hover underline decoration-brand-30">
          PDF subidos: se administran en Firmas
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-[18rem_1fr] items-start">
        <section aria-label="Plantillas de texto" className="bg-ink-0 border border-brand-10 rounded-md">
          <header className="px-4 py-3 border-b border-brand-10">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-60">Plantillas de texto</h2>
          </header>
          {plantillas.length === 0 ? (
            <p className="px-4 py-4 text-sm text-ink-60">Todavía no hay plantillas de texto.</p>
          ) : (
            <ul className="divide-y divide-brand-10">
              {plantillas.map(p => {
                const elegida = !creando && p.codigo === actual?.codigo
                return (
                  <li key={p.codigo}>
                    <button type="button" aria-pressed={elegida}
                      onClick={() => { setCreando(false); setSeleccion(p.codigo) }}
                      className={`w-full text-left px-4 py-3 min-h-11 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                        elegida ? 'bg-brand-10' : 'hover:bg-brand-10/50'}`}>
                      <span className="block text-sm font-medium text-ink-100">{p.titulo}</span>
                      <span className="block text-xs text-ink-60 mt-0.5">
                        {p.version === 0 ? 'Sin texto' : `Versión ${p.version}`}
                        {' · '}{p.deSistema ? 'De sistema' : 'Libre'}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <div className="min-w-0">
          {creando ? (
            <NuevaPlantilla
              onCancelar={() => setCreando(false)}
              onCreada={codigo => { setSeleccion(codigo); setCreando(false) }}
            />
          ) : actual ? (
            <Editor key={actual.codigo} plantilla={actual} personas={personas ?? null} />
          ) : (
            <EstadoVacio icono={FilePlus2} titulo="No hay plantillas"
              texto="Crea la primera con «Nueva plantilla de texto»." />
          )}
        </div>
      </div>
    </div>
  )
}

/** El textarea y los botones que insertan un marcador donde está el cursor. */
function AreaTexto({
  codigo, valor, onCambio, deshabilitado,
}: {
  codigo: string
  valor: string
  onCambio: (v: string) => void
  deshabilitado: boolean
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const cursor = useRef<number | null>(null)

  // Tras insertar, el valor controlado manda el cursor al final: se vuelve a poner tras el marcador.
  useLayoutEffect(() => {
    if (cursor.current !== null && ref.current) {
      ref.current.focus()
      ref.current.setSelectionRange(cursor.current, cursor.current)
      cursor.current = null
    }
  })

  function insertar(marcador: string) {
    const el = ref.current
    const inicio = el?.selectionStart ?? valor.length
    const fin = el?.selectionEnd ?? valor.length
    const pieza = `{{${marcador}}}`
    cursor.current = inicio + pieza.length
    onCambio(valor.slice(0, inicio) + pieza + valor.slice(fin))
  }

  return (
    <div>
      <label className="block text-xs font-semibold text-ink-60">
        Texto de la plantilla
        <textarea ref={ref} value={valor} rows={14} disabled={deshabilitado}
          onChange={e => onCambio(e.target.value)}
          className={`${CLASE_CAMPO} font-mono leading-relaxed`} />
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label="Marcadores disponibles">
        <span className="text-xs text-ink-60">Datos que se rellenan solos:</span>
        {marcadoresDe(codigo).map(mk => (
          <Button key={mk} variante="terciario" tamano="sm" disabled={deshabilitado} onClick={() => insertar(mk)}
            aria-label={`Insertar {{${mk}}} en el cursor`}>
            {`{{${mk}}}`}
          </Button>
        ))}
      </div>
    </div>
  )
}

function Errores({ errores }: { errores: string[] }) {
  if (errores.length === 0) return null
  return (
    <ul className="flex flex-col gap-1 text-sm text-error-150 bg-error-10 border border-error-150/25 rounded-sm px-4 py-3" role="alert">
      {errores.map(e => <li key={e}>{e}</li>)}
    </ul>
  )
}

function Aviso({ msg, ok }: { msg: string; ok: boolean }) {
  return (
    <p className={`flex items-start gap-2 px-4 py-2.5 rounded-sm text-sm border ${
      ok ? 'bg-success-10 text-success-200 border-success-150/25' : 'bg-error-10 text-error-150 border-error-150/25'
    }`} role={ok ? 'status' : 'alert'}>
      {ok ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
          : <TriangleAlert className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />}
      <span className="leading-relaxed">{msg}</span>
    </p>
  )
}

function Editor({ plantilla, personas }: { plantilla: PlantillaTexto; personas: PersonaAplicable[] | null }) {
  const router = useRouter()
  const [aplicando, setAplicando] = useState(false)
  const puedeAplicar = personas !== null && !plantilla.deSistema && plantilla.version > 0
  const [titulo, setTitulo] = useState(plantilla.titulo)
  const [texto, setTexto] = useState(plantilla.texto)
  // Lo último guardado: el texto «sin cambios» se compara contra esto, no contra las props, que se
  // actualizan recién cuando termina el `router.refresh()`.
  const [base, setBase] = useState({ titulo: plantilla.titulo, texto: plantilla.texto })
  const [ocupada, setOcupada] = useState<'guardar' | 'vista' | null>(null)
  const [aviso, setAviso] = useState<{ msg: string; ok: boolean } | null>(null)
  const [pdfUrl, setPdfUrl] = useState<string | null>(null)

  const errores = useMemo(() => validarTexto(plantilla.codigo, titulo, texto), [plantilla.codigo, titulo, texto])
  const sinCambios = titulo === base.titulo && texto === base.texto
  const puedeGuardar = errores.length === 0 && !sinCambios && ocupada === null

  // Libera el blob al cambiar de vista previa y al salir.
  useEffect(() => () => { if (pdfUrl) URL.revokeObjectURL(pdfUrl) }, [pdfUrl])

  async function guardar() {
    setOcupada('guardar')
    setAviso(null)
    try {
      const r = await guardarVersionTexto(plantilla.codigo, titulo, texto)
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      setBase({ titulo, texto })
      setAviso({ msg: `Guardada como versión ${r.version}.`, ok: true })
      router.refresh()
    } catch {
      setAviso({ msg: ERROR_GENERICO, ok: false })
    } finally {
      setOcupada(null)
    }
  }

  async function vistaPrevia() {
    setOcupada('vista')
    setAviso(null)
    try {
      const r = await vistaPreviaTexto(plantilla.codigo, titulo, texto)
      if (!r.ok) { setAviso({ msg: r.error, ok: false }); return }
      const bytes = Uint8Array.from(atob(r.pdfBase64), c => c.charCodeAt(0))
      // `blob:` y no `data:`: la CSP del portal solo deja iframes de 'self' y blob:.
      setPdfUrl(URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })))
    } catch {
      setAviso({ msg: ERROR_GENERICO, ok: false })
    } finally {
      setOcupada(null)
    }
  }

  return (
    <section aria-label={`Editar ${plantilla.titulo}`} className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-4">
      <p className="text-xs text-ink-60">
        {plantilla.deSistema ? 'Plantilla de sistema: su nombre interno no cambia.' : 'Plantilla libre.'}
        {' '}Guardar crea la versión {plantilla.version + 1}; la anterior queda en el historial.
      </p>

      <label className="block text-xs font-semibold text-ink-60">
        Título
        <input type="text" value={titulo} maxLength={MAX_TITULO} onChange={e => setTitulo(e.target.value)}
          disabled={ocupada !== null} className={`${CLASE_CAMPO} min-h-11 md:min-h-0`} />
      </label>

      <AreaTexto codigo={plantilla.codigo} valor={texto} onCambio={setTexto} deshabilitado={ocupada !== null} />

      <Errores errores={errores} />
      {aviso && <Aviso msg={aviso.msg} ok={aviso.ok} />}

      <div className="flex flex-wrap items-center gap-2">
        <Button variante="secundario" tamano="tactil" onClick={vistaPrevia}
          disabled={errores.length > 0 || ocupada !== null} cargando={ocupada === 'vista'}
          icono={<Eye className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}>
          Vista previa
        </Button>
        <Button tamano="tactil" onClick={guardar} disabled={!puedeGuardar} cargando={ocupada === 'guardar'}
          icono={<Save className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}>
          Guardar nueva versión
        </Button>
        {puedeAplicar && (
          <Button variante="secundario" tamano="tactil" onClick={() => setAplicando(true)} disabled={aplicando}
            icono={<Send className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}>
            Aplicar
          </Button>
        )}
        {sinCambios && errores.length === 0 && <span className="text-xs text-ink-60">No hay cambios por guardar.</span>}
      </div>
      {puedeAplicar && aplicando && (
        <>
          {!sinCambios && (
            <p className="text-xs text-ink-60">
              Se aplica la última versión guardada (versión {plantilla.version}), no los cambios sin guardar.
            </p>
          )}
          <AplicarPlantilla origen={{ tipo: 'texto', codigo: plantilla.codigo }} nombre={plantilla.titulo}
            personas={personas!} onCerrar={() => setAplicando(false)} />
        </>
      )}

      {pdfUrl && (
        <iframe src={pdfUrl} title={`Vista previa de ${titulo}`}
          className="w-full h-[70vh] border border-brand-10 rounded-sm bg-page" />
      )}
    </section>
  )
}

function NuevaPlantilla({ onCancelar, onCreada }: { onCancelar: () => void; onCreada: (codigo: string) => void }) {
  const router = useRouter()
  const [nombre, setNombre] = useState('')
  const [texto, setTexto] = useState('')
  const [ocupada, setOcupada] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)

  const errores = useMemo(() => validarTexto(CODIGO_NUEVA, nombre, texto), [nombre, texto])

  async function crear() {
    setOcupada(true)
    setAviso(null)
    try {
      const r = await crearPlantillaLibre(nombre, texto)
      if (!r.ok) { setAviso(r.error); return }
      router.refresh()
      onCreada(r.codigo)
    } catch {
      setAviso(ERROR_GENERICO)
    } finally {
      setOcupada(false)
    }
  }

  return (
    <section aria-label="Nueva plantilla de texto" className="bg-ink-0 border border-brand-10 rounded-md p-4 space-y-4">
      <h2 className="text-sm font-semibold text-brand-100">Nueva plantilla de texto</h2>
      <label className="block text-xs font-semibold text-ink-60">
        Nombre de la plantilla
        <input type="text" value={nombre} maxLength={MAX_TITULO} onChange={e => setNombre(e.target.value)}
          disabled={ocupada} className={`${CLASE_CAMPO} min-h-11 md:min-h-0`} />
      </label>
      <AreaTexto codigo={CODIGO_NUEVA} valor={texto} onCambio={setTexto} deshabilitado={ocupada} />
      <Errores errores={errores} />
      {aviso && <Aviso msg={aviso} ok={false} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button tamano="tactil" onClick={crear} disabled={errores.length > 0 || ocupada} cargando={ocupada}
          icono={<FilePlus2 className="w-3.5 h-3.5" strokeWidth={2} aria-hidden />}>
          Crear plantilla
        </Button>
        <Button variante="terciario" tamano="tactil" onClick={onCancelar} disabled={ocupada}>Cancelar</Button>
      </div>
    </section>
  )
}
