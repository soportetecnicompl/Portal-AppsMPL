'use client'
import { useEffect, useState } from 'react'
import { AccionesCuentaGoogle } from './acciones-cuenta'

export interface EstadoCuentaGoogle {
  conectado: boolean
  existe?: boolean
  dominio?: string
  correo?: string
  suspendido?: boolean
  esAdmin?: boolean
  tiene2FA?: boolean
  ultimoAcceso?: string | null
  ou?: string
  licencia?: string | null
  skuId?: string | null
  /** La Licensing API no contestó: `licencia` y `skuId` son `null` por falta de dato, no por falta de licencia. */
  licenciaNoLeida?: boolean
  skusDisponibles?: { skuId: string; skuName: string }[]
}

const fmt = new Intl.DateTimeFormat('es-HN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Tegucigalpa',
})

export function PanelCuentaGoogle({ employeeId }: { employeeId: string }) {
  const [datos, setDatos] = useState<EstadoCuentaGoogle | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  // "Reintentar" solo cambia este número. Así la consulta vive en un único lugar —el efecto de
  // abajo— y no hay una función intermedia invocada síncronamente desde un efecto: eso es lo que
  // el lint del proyecto rechaza (cascada de renders). El estado ya arranca en
  // `cargando=true`/`error=null`, así que el montaje no necesita reponerlos; `reintentar` sí,
  // porque corre desde un clic, no desde un efecto.
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    const controlador = new AbortController()
    fetch(`/api/it-manager/google/usuario?employeeId=${encodeURIComponent(employeeId)}`, { signal: controlador.signal })
      .then(async r => {
        const cuerpo = await r.json()
        if (!r.ok) throw new Error(cuerpo?.error ?? 'Sin detalle')
        setDatos(cuerpo as EstadoCuentaGoogle)
      })
      .catch((e: Error) => { if (e.name !== 'AbortError') setError(e.message) })
      .finally(() => setCargando(false))
    return () => controlador.abort()
  }, [employeeId, intento])

  function reintentar() {
    setCargando(true)
    setError(null)
    setIntento(i => i + 1)
  }

  // Solo en la PRIMERA carga. En un refresco la ficha se queda en pantalla: si se desmontara,
  // se llevaría consigo el estado de los hijos — que es exactamente el bug que borraba el secreto.
  if (cargando && !datos) return <p className="text-sm text-gray-500">Consultando Google…</p>

  // Google caído no puede dejar sin ficha al empleado: este bloque falla solo.
  if (error) {
    return (
      <div className="rounded border border-amber-200 bg-amber-50 p-3 text-sm">
        <p className="text-amber-800">No se pudo consultar Google: {error}</p>
        <button type="button" onClick={reintentar} className="mt-2 text-amber-900 underline">
          Reintentar
        </button>
      </div>
    )
  }

  if (!datos?.conectado) {
    return (
      <p className="text-sm text-gray-500">
        Esta empresa no tiene Google Workspace conectado.
      </p>
    )
  }

  if (!datos.existe) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-gray-600">Esta persona no tiene cuenta en {datos.dominio}.</p>
        <AccionesCuentaGoogle employeeId={employeeId} estado={datos} alRefrescar={reintentar} />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <dt className="text-gray-500">Cuenta</dt>
        <dd className="font-medium">{datos.correo}</dd>

        <dt className="text-gray-500">Estado</dt>
        <dd>{datos.suspendido ? 'Suspendida' : 'Activa'}</dd>

        <dt className="text-gray-500">Verificación en dos pasos</dt>
        <dd>{datos.tiene2FA ? 'Sí' : 'No'}</dd>

        <dt className="text-gray-500">Último acceso</dt>
        <dd>{datos.ultimoAcceso ? fmt.format(new Date(datos.ultimoAcceso)) : 'Nunca'}</dd>

        <dt className="text-gray-500">Unidad organizativa</dt>
        <dd>{datos.ou}</dd>

        <dt className="text-gray-500">Licencia</dt>
        <dd>
          {datos.licenciaNoLeida
            ? <span className="text-amber-800">No se pudo consultar la licencia</span>
            : (datos.licencia ?? 'Sin licencia asignada')}
        </dd>
      </dl>

      <AccionesCuentaGoogle employeeId={employeeId} estado={datos} alRefrescar={reintentar} />
    </div>
  )
}
