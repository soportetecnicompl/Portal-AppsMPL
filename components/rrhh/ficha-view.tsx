'use client'
import { useState, type ReactNode } from 'react'
import {
  Banknote, Briefcase, CalendarOff, EyeOff, FileText, FolderTree, History, IdCard, Laptop, Lock,
  Monitor, Package, Phone, Plug, Smartphone, Target, TriangleAlert,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { ContratoVisible, ExpedienteVisible, MovimientoVisible } from '@/lib/rrhh/compensacion'
import type { Colaborador } from '@/lib/rrhh/types'
import type { EquipoAsignado, LicenciaAsignada } from '@/lib/rrhh/ficha'
import { ANIOS_AMORTIZACION, lempiras, type Costo } from '@/lib/rrhh/costo'
import type { Documento } from '@/lib/rrhh/documentos-server'
import { agruparPorVencimiento } from '@/lib/rrhh/documentos'
import { DocumentosDrop } from './documentos-drop'
import type { Dependiente, Educacion, EmpleoAnterior } from '@/lib/rrhh/detalle-server'
import { DetalleView } from './detalle-view'
import { pestaniaInicial as resolverPestaniaInicial, pestaniasDeLaFicha, type Pestania } from '@/lib/rrhh/pestanias-ficha'
import { CampoCatalogoFicha } from '@/components/rrhh/campo-catalogo-ficha'
import { BloqueEditableFicha } from '@/components/rrhh/bloque-editable-ficha'
import { ContratoDocumentoPanel } from '@/components/rrhh/contrato-documento-panel'
import type { ContratoDocumento } from '@/lib/rrhh/contratos-documento-server'
import type { Resolucion } from '@/lib/rrhh/contrato-documento'
import { asignarDepartamento, asignarPuesto } from '@/lib/rrhh/actions'
import { guardarContacto, guardarCorreoPersonal, guardarIdentidad } from '@/lib/rrhh/expediente-actions'

const ICONO_EQUIPO: Record<string, LucideIcon> = {
  laptop: Laptop, desktop: Monitor, monitor: Monitor,
  phone: Smartphone, accessory: Plug, other: Package,
}

interface Props {
  /**
   * Los bloques que antes iban apilados ARRIBA de la ficha, ahora cada uno donde corresponde. Los arma
   * el servidor (son componentes de servidor) y la ficha solo los coloca: `procesos` bajo el
   * encabezado, `ausencias` y `desempeno` en su pestaña.
   */
  procesos?: ReactNode
  ausencias?: ReactNode
  desempeno?: ReactNode
  /** Cuántas incapacidades y cuántas evaluaciones y amonestaciones, para el número de la pestaña. */
  cuentaAusencias?: number
  cuentaDesempeno?: number
  colaborador: Colaborador
  /** Los catálogos activos, para poder cambiar los de esta persona desde el encabezado. */
  departamentos: { id: string; nombre: string }[]
  puestos: { id: string; nombre: string }[]
  expediente: ExpedienteVisible | null
  contratos: ContratoVisible[]
  movimientos: MovimientoVisible[]
  equipos: EquipoAsignado[]
  licencias: LicenciaAsignada[]
  documentos: Documento[]
  dependientes: Dependiente[]
  educacion: Educacion[]
  empleos: EmpleoAnterior[]
  /** Fecha de referencia del servidor: el navegador no decide qué día es hoy. */
  hoy: string
  costo: Costo
  puedeVerCompensacion: boolean
  puedeEditar: boolean
  /**
   * Si esta persona puede cambiar el teléfono, la dirección y el contacto de emergencia de la
   * ficha. Es `puedeEditar` O que la ficha sea la SUYA: el autoservicio del colaborador. Va
   * aparte y no como un `||` acá adentro porque quién es dueño de un expediente lo resuelve el
   * servidor contra el padrón, no una pantalla.
   */
  puedeEditarContacto: boolean
  /** El correo personal guardado (`employees.correo_personal`); va a donde se mandan los accesos. */
  correoPersonal: string
  puedeEliminar: boolean
  /** El documento del contrato VIGENTE, si se generó. */
  contratoDocumento: ContratoDocumento | null
  /** Cómo quedaría el contrato vigente con los datos de hoy. null sin permiso de compensación. */
  contratoVistaPrevia: Resolucion | null
  hayPlantillaContrato: boolean
  /** Si quien mira ES esta persona. Lo resuelve el servidor contra el padrón, no la URL. */
  esPropio: boolean
  /** Vista de varias empresas a la vez (ámbito 'varias'): ahí no se puede subir documentos. */
  consolidado: boolean
  /** `?pestania=` de la URL, sin validar: la ficha lo valida contra las pestañas que la persona ve. */
  pestaniaInicial?: string
}

export function FichaView({
  colaborador: c, departamentos, puestos, expediente, contratos, movimientos,
  equipos, licencias, documentos, dependientes, educacion, empleos, hoy, costo,
  puedeVerCompensacion, puedeEditar, puedeEditarContacto, correoPersonal, puedeEliminar,
  contratoDocumento, contratoVistaPrevia, hayPlantillaContrato, esPropio, consolidado,
  procesos, ausencias, desempeno, cuentaAusencias = 0, cuentaDesempeno = 0, pestaniaInicial,
}: Props) {
  const [pestania, setPestania] = useState<Pestania>(() => resolverPestaniaInicial(
    pestaniaInicial,
    pestaniasDeLaFicha({ esPropio, puedeVerCompensacion }).map(p => p.k),
  ))

  const ICONOS: Record<Pestania, LucideIcon> = {
    datos: IdCard, contrato: Banknote, ausencias: CalendarOff, desempeno: Target,
    documentos: FileText, equipos: Laptop, historial: History,
  }
  const CUENTAS: Partial<Record<Pestania, number>> = {
    contrato: contratos.length, ausencias: cuentaAusencias, desempeno: cuentaDesempeno,
    documentos: documentos.length, equipos: equipos.length + licencias.length, historial: movimientos.length,
  }
  // Los nombres y el orden los decide `pestaniasDeLaFicha` (puro y con tests). La de contrato solo
  // existe con el permiso, y no es una decisión visual: sin él el salario NO LLEGÓ al servidor de
  // render, porque la consulta pidió la lista base.
  const PESTANIAS = pestaniasDeLaFicha({ esPropio, puedeVerCompensacion }).map(p => ({
    ...p, Icon: ICONOS[p.k], n: CUENTAS[p.k],
  }))

  const vigente = contratos.find(x => x.vigente)

  return (
    <div className="space-y-5">
      {/* Encabezado */}
      <header className="bg-ink-0 border border-brand-10 rounded-md shadow-2 p-5 flex flex-wrap items-start gap-4">
        <span className="w-14 h-14 rounded-full bg-accent-20 text-brand-100 text-lg font-semibold grid place-items-center shrink-0">
          {(c.first_name[0] ?? '') + (c.last_name[0] ?? '')}
        </span>
        <div className="min-w-0 flex-1">
          {/* Quien abre SU ficha ve «Mi expediente»; el nombre pasa a la línea de abajo. */}
          <h1 className="text-title text-brand-100 leading-tight">
            {esPropio ? 'Mi expediente' : `${c.first_name} ${c.last_name}`}
          </h1>
          <p className="text-sm text-ink-60 mt-0.5">
            {esPropio ? `${c.first_name} ${c.last_name} · ` : ''}{c.email}
          </p>
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-xs text-ink-60">
            {/*
              El departamento y el puesto se editan ACÁ y no en Catálogos: allá se administra la
              LISTA, y quién ocupa cuál es un dato de la persona.
              
              Ninguno de los dos se podía cambiar antes. `puesto_id` sólo se ponía al dar de alta, y
              el departamento sólo se podía ASIGNAR desde la sección "Sin departamento", que por
              definición lista únicamente a quien no tiene ninguno — a quien ya tenía uno no había
              forma de moverlo.
            */}
            <CampoCatalogoFicha
              valorId={c.departamento_id}
              opciones={departamentos}
              Icono={FolderTree}
              etiquetaVacia="Sin departamento"
              ariaLabel="el departamento"
              puedeEditar={puedeEditar}
              onGuardar={id => asignarDepartamento(c.id, id)}
            />
            <CampoCatalogoFicha
              valorId={c.puesto_id}
              opciones={puestos}
              Icono={Briefcase}
              etiquetaVacia="Sin puesto"
              ariaLabel="el puesto"
              puedeEditar={puedeEditar}
              onGuardar={id => asignarPuesto(c.id, id)}
            />
            {c.sede && <span>{c.sede}</span>}
            {c.start_date && <span>Desde {c.start_date}</span>}
          </div>
        </div>
        <div className="flex flex-col items-end gap-3 ml-auto">
          <BarraEstado activo={c.status === 'active'} />
          {/* El costo para la empresa es de IT y RRHH; quien mira su propio expediente sin poder editar no lo ve. */}
          {!(esPropio && !puedeEditar) && <CostoTarjeta costo={costo} />}
        </div>
      </header>

      {/* Procesos de alta o baja: bajo el encabezado, no encima de él. Sin nada que decir, no pinta. */}
      {procesos}

      {/* Pestañas */}
      <nav className="flex md:flex-wrap gap-1 border-b border-brand-10 overflow-x-auto" aria-label="Secciones del expediente">
        {PESTANIAS.map(p => (
          <button
            key={p.k}
            onClick={() => setPestania(p.k)}
            aria-current={pestania === p.k ? 'page' : undefined}
            className={`flex items-center gap-1.5 shrink-0 whitespace-nowrap min-h-11 md:min-h-0 px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              pestania === p.k
                ? 'border-accent text-accent font-semibold'
                : 'border-transparent text-ink-60 hover:text-ink-100'
            }`}
          >
            <p.Icon className="w-4 h-4" strokeWidth={2} aria-hidden />
            {p.label}
            {p.n !== undefined && <span className={`text-xs tabular-nums px-1.5 rounded-full ${pestania === p.k ? 'bg-accent-10 text-accent' : 'bg-ink-10 text-ink-60'}`}>{p.n}</span>}
          </button>
        ))}
      </nav>

      {pestania === 'datos' && (
        <div className="space-y-5">
          <Expediente
            employeeId={c.id}
            expediente={expediente}
            puedeVerCompensacion={puedeVerCompensacion}
            puedeEditar={puedeEditar}
            puedeEditarContacto={puedeEditarContacto}
            correoPersonal={correoPersonal}
          />
          {/* Familia, estudios y empleos anteriores: antes una pestaña aparte, ahora una sección de «Datos». */}
          <DetalleView
            employeeId={c.id}
            dependientes={dependientes}
            educacion={educacion}
            empleos={empleos}
            hoy={hoy}
            puedeEditar={puedeEditar}
            puedeEliminar={puedeEliminar}
          />
        </div>
      )}
      {pestania === 'contrato' && (
        <Contratos
          contratos={contratos}
          vigente={vigente}
          nombre={`${c.first_name} ${c.last_name}`.trim()}
          documento={contratoDocumento}
          vistaPrevia={contratoVistaPrevia}
          hayPlantilla={hayPlantillaContrato}
          puedeGenerar={puedeEditar && puedeVerCompensacion}
          esPropio={esPropio}
        />
      )}
      {pestania === 'ausencias' && ausencias}
      {pestania === 'desempeno' && desempeno}
      {pestania === 'documentos' && (
        <div className="space-y-3">
          <Vencimientos documentos={documentos} hoy={hoy} />
          <DocumentosDrop
            employeeId={c.id}
            documentos={documentos}
            hoy={hoy}
            puedeEditar={puedeEditar}
            puedeEliminar={puedeEliminar}
            consolidado={consolidado}
          />
        </div>
      )}
      {pestania === 'equipos' && <EquiposYLicencias equipos={equipos} licencias={licencias} />}
      {pestania === 'historial' && <Trayectoria movimientos={movimientos} />}
    </div>
  )
}

/**
 * El estado de la persona como la barra segmentada del mockup. Solo MUESTRA: cambiar el estado
 * (dar de baja, reactivar) es un proceso con sus pasos, que se inicia desde `ProcesosDeLaFicha`.
 * El padrón solo conoce dos estados (activo / inactivo), así que no se inventan más segmentos.
 */
function BarraEstado({ activo }: { activo: boolean }) {
  const segmento = (encendido: boolean) =>
    `px-4 py-1.5 text-xs font-semibold ${encendido ? 'bg-accent text-ink-0' : 'text-ink-60'}`
  return (
    <div
      role="img"
      aria-label={`Estado: ${activo ? 'Activo' : 'Inactivo'}`}
      className="inline-flex overflow-hidden rounded-full border border-brand-20 bg-ink-0"
    >
      <span aria-hidden className={segmento(activo)}>Activo</span>
      <span aria-hidden className={segmento(!activo)}>Inactivo</span>
    </div>
  )
}

/** El costo total. Sin el permiso muestra solo lo de IT y lo dice, en vez de mostrar un total falso. */
function CostoTarjeta({ costo }: { costo: Costo }) {
  return (
    <div className="bg-page border border-brand-10 rounded-sm px-4 py-3 min-w-[13rem]">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-brand-60">
        {costo.parcial ? 'Costo anual de IT' : 'Costo anual total'}
      </p>
      <p className="text-xl font-semibold text-brand-100 tabular-nums mt-0.5">{lempiras(costo.total)}</p>
      <dl className="text-[11px] text-ink-60 mt-1.5 space-y-0.5">
        {costo.salarioAnual !== null && (
          <div className="flex justify-between gap-3"><dt>Salario</dt><dd className="tabular-nums">{lempiras(costo.salarioAnual)}</dd></div>
        )}
        <div className="flex justify-between gap-3"><dt>Licencias</dt><dd className="tabular-nums">{lempiras(costo.licenciasAnual)}</dd></div>
        <div className="flex justify-between gap-3">
          <dt>Equipo ({ANIOS_AMORTIZACION} años)</dt>
          <dd className="tabular-nums">{lempiras(costo.equipoAnual)}</dd>
        </div>
      </dl>
      {costo.parcial && (
        <p className="text-[10px] text-warning-150 mt-1.5 flex items-start gap-1 leading-snug">
          <EyeOff className="w-3 h-3 shrink-0 mt-px" strokeWidth={2} aria-hidden />
          No incluye salario: sin permiso de compensación
        </p>
      )}
      <p className="text-[10px] text-ink-40 mt-1 leading-snug">
        Amortización a {ANIOS_AMORTIZACION} años: supuesto a confirmar con contabilidad
      </p>
    </div>
  )
}

const GENEROS = [
  { valor: 'F', label: 'Femenino' },
  { valor: 'M', label: 'Masculino' },
  { valor: 'otro', label: 'Otro' },
]

const ESTADOS_CIVILES = [
  { valor: 'soltero', label: 'Soltero/a' },
  { valor: 'casado', label: 'Casado/a' },
  { valor: 'union_libre', label: 'Unión libre' },
  { valor: 'divorciado', label: 'Divorciado/a' },
  { valor: 'viudo', label: 'Viudo/a' },
]

function Expediente({
  employeeId, expediente, puedeVerCompensacion, puedeEditar, puedeEditarContacto, correoPersonal,
}: {
  employeeId: string
  expediente: ExpedienteVisible | null
  puedeVerCompensacion: boolean
  puedeEditar: boolean
  puedeEditarContacto: boolean
  correoPersonal: string
}) {
  if (!expediente) {
    return (
      <Aviso>
        Este colaborador todavía no tiene expediente. Se crea al guardar sus datos personales por
        primera vez.
      </Aviso>
    )
  }
  return (
    <div className="space-y-2">
    <div className="grid gap-4 md:grid-cols-2">
      {/*
        Identidad: SÓLO RRHH, aunque sean los datos más personales de la ficha. Son los
        identificadores con los que se cotiza y se liquida, y un dígito cambiado sin que RRHH se
        entere manda una planilla al lugar equivocado. La lista y el porqué viven en
        lib/rrhh/autoservicio.ts.
      */}
      <BloqueEditableFicha
        titulo="Identidad"
        Icon={IdCard}
        puedeEditar={puedeEditar}
        nota="Estos datos los actualiza Recursos Humanos: son los identificadores con los que se cotiza al IHSS y al RAP."
        onGuardar={datos => guardarIdentidad(employeeId, datos)}
        campos={[
          { clave: 'identidad', etiqueta: 'Identidad', valor: expediente.identidad ?? '' },
          { clave: 'rtn', etiqueta: 'RTN', valor: expediente.rtn ?? '' },
          { clave: 'num_ihss', etiqueta: 'IHSS', valor: expediente.num_ihss ?? '' },
          { clave: 'num_rap', etiqueta: 'RAP', valor: expediente.num_rap ?? '' },
          { clave: 'fecha_nacimiento', etiqueta: 'Nacimiento', valor: expediente.fecha_nacimiento ?? '', tipo: 'date' },
          { clave: 'genero', etiqueta: 'Género', valor: expediente.genero, tipo: 'select', opciones: GENEROS },
          { clave: 'estado_civil', etiqueta: 'Estado civil', valor: expediente.estado_civil, tipo: 'select', opciones: ESTADOS_CIVILES },
        ]}
      />

      {/*
        Contacto: lo edita el propio colaborador. Es lo que sólo él sabe y no cambia ningún hecho
        legal ni de planilla — su teléfono, su dirección, a quién llamar en una emergencia.
      */}
      <BloqueEditableFicha
        titulo="Contacto"
        Icon={Phone}
        puedeEditar={puedeEditarContacto}
        nota="Cada quien actualiza su propio contacto desde su expediente."
        onGuardar={async ({ correo_personal, ...datos }) => {
          // El correo vive en `employees` y el resto en el expediente: dos escrituras. Se toca el
          // correo sólo si cambió, así quien no tiene uno cargado puede corregir su teléfono sin
          // que el campo vacío le bloquee el guardado.
          if (puedeEditar && (correo_personal ?? '').trim() !== correoPersonal.trim()) {
            const r = await guardarCorreoPersonal(employeeId, correo_personal ?? '')
            if ('error' in r) return r
          }
          return guardarContacto(employeeId, datos)
        }}
        campos={[
          { clave: 'telefono_personal', etiqueta: 'Teléfono', valor: expediente.telefono_personal },
          // Sólo RRHH lo ve y lo cambia: es a donde se mandan las credenciales (ver guardarCorreoPersonal).
          ...(puedeEditar ? [{
            clave: 'correo_personal', etiqueta: 'Correo personal', valor: correoPersonal,
            ayuda: 'A donde se envían los accesos; no puede ser el correo corporativo',
          }] : []),
          { clave: 'direccion', etiqueta: 'Dirección', valor: expediente.direccion },
          { clave: 'contacto_emergencia_nombre', etiqueta: 'Emergencia', valor: expediente.contacto_emergencia_nombre,
            ayuda: 'A quién llamar si te pasa algo en el trabajo' },
          { clave: 'contacto_emergencia_telefono', etiqueta: 'Tel. emergencia', valor: expediente.contacto_emergencia_telefono },
          { clave: 'contacto_emergencia_parentesco', etiqueta: 'Parentesco', valor: expediente.contacto_emergencia_parentesco },
        ]}
      />

      {/*
        El discriminante es lo que hace legible el cortafuegos: `expediente.compensacion` no es un
        booleano cualquiera, es la prueba de que estos dos campos EXISTEN en el objeto. Sin el
        `&&`, TypeScript rechaza leerlos.
      */}
      {expediente.compensacion ? (
        <Bloque titulo="Datos bancarios" Icon={Banknote}>
          <Dato k="Banco" v={expediente.banco} />
          <Dato k="Cuenta" v={expediente.cuenta_bancaria} />
        </Bloque>
      ) : (
        !puedeVerCompensacion && (
          <Bloque titulo="Datos bancarios" Icon={Lock}>
            <p className="text-xs text-ink-40 leading-relaxed">
              Requiere permiso de compensación. Estos datos no se cargaron en esta pantalla.
            </p>
          </Bloque>
        )
      )}
    </div>
    {/*
      Quién guardó por última vez. Con el autoservicio, "esto lo escribió RRHH" dejó de ser la
      única respuesta posible, así que la pantalla lo dice. Es una sola columna para toda la fila:
      responde quién tocó el expediente, NO qué campo cambió — para los hechos del expediente
      laboral (un traslado, un aumento, un cambio de jefatura) está la pestaña Trayectoria.
    */}
    {expediente.actualizado_por_email && (
      <p className="text-[10px] text-ink-40 leading-snug">
        Última actualización guardada por {expediente.actualizado_por_email}
      </p>
    )}
    </div>
  )
}

function Contratos({
  contratos, vigente, nombre, documento, vistaPrevia, hayPlantilla, puedeGenerar, esPropio,
}: {
  contratos: ContratoVisible[]
  vigente?: ContratoVisible
  nombre: string
  documento: ContratoDocumento | null
  vistaPrevia: Resolucion | null
  hayPlantilla: boolean
  puedeGenerar: boolean
  esPropio: boolean
}) {
  if (contratos.length === 0) return <Aviso>Este colaborador todavía no tiene contratos registrados.</Aviso>
  return (
    <div className="space-y-4">
      {/*
        El documento va con el contrato VIGENTE y no con cada fila del historial. Un contrato
        cerrado ya cumplió su función; el que se firma es el que rige. Los cerrados que tengan
        documento se imprimen desde su propia ruta si hace falta.
      */}
      {vigente && (
        <ContratoDocumentoPanel
          contratoId={vigente.id}
          documento={documento}
          vistaPrevia={vistaPrevia}
          hayPlantilla={hayPlantilla}
          nombreDelColaborador={nombre}
          puedeGenerar={puedeGenerar}
          esElTitular={esPropio}
        />
      )}
      {vigente?.compensacion && (
        <div className="bg-ink-0 border border-brand-10 rounded-md p-4 flex flex-wrap gap-x-8 gap-y-2">
          <Metrica k="Salario base mensual" v={lempiras(vigente.salario_base)} />
          <Metrica k="Moneda" v={vigente.moneda} />
          <Metrica k="Tipo" v={vigente.tipo} />
          <Metrica k="Jornada" v={vigente.jornada} />
          <Metrica k="Desde" v={vigente.fecha_inicio} />
        </div>
      )}
      <div className="bg-ink-0 border border-brand-10 rounded-md overflow-hidden">
        <div className="px-4 py-2.5 border-b border-brand-10 text-xs font-semibold uppercase tracking-wide text-brand-60">
          Historial salarial
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[34rem]">
            <thead>
              <tr className="bg-page text-left text-[10px] uppercase tracking-wide text-brand-60">
                <th className="px-4 py-2 font-semibold">Desde</th>
                <th className="px-4 py-2 font-semibold">Hasta</th>
                <th className="px-4 py-2 font-semibold">Tipo</th>
                <th className="px-4 py-2 font-semibold text-right">Salario</th>
                <th className="px-4 py-2 font-semibold">Estado</th>
              </tr>
            </thead>
            <tbody>
              {contratos.map(x => (
                <tr key={x.id} className="border-t border-brand-10">
                  <td className="px-4 py-2 text-ink-100">{x.fecha_inicio}</td>
                  <td className="px-4 py-2 text-ink-60">{x.fecha_fin ?? '—'}</td>
                  <td className="px-4 py-2 text-ink-60">{x.tipo}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-ink-100">
                    {x.compensacion ? lempiras(x.salario_base) : '—'}
                  </td>
                  <td className="px-4 py-2">
                    <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                      x.vigente ? 'bg-success-10 text-success-150' : 'bg-ink-10 text-ink-40'
                    }`}>
                      {x.vigente ? 'Vigente' : 'Cerrado'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/** Aquí se ve la conexión: estos datos son de IT Manager, leídos en vivo del mismo employees.id. */
function EquiposYLicencias({ equipos, licencias }: { equipos: EquipoAsignado[]; licencias: LicenciaAsignada[] }) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-ink-40 flex items-center gap-1.5">
        <Laptop className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
        Leído en vivo de IT Manager. Se administra desde ahí, no desde acá.
      </p>
      <Bloque titulo={`Equipos (${equipos.length})`} Icon={Laptop}>
        {equipos.length === 0 ? <Vacio>Sin equipos asignados.</Vacio> : (
          <ul className="space-y-2">
            {equipos.map(e => {
              const Icon = ICONO_EQUIPO[e.type] ?? Package
              return (
                <li key={e.id} className="flex items-start gap-2.5">
                  <Icon className="w-4 h-4 text-brand-60 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-sm text-ink-100">{e.brand} {e.model}</span>
                    <span className="block text-xs text-ink-60">
                      {[e.serie && `Serie ${e.serie}`, e.it_tag, e.assigned_date && `Asignado ${e.assigned_date}`]
                        .filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </Bloque>
      <Bloque titulo={`Licencias (${licencias.length})`} Icon={Briefcase}>
        {licencias.length === 0 ? <Vacio>Sin licencias asignadas.</Vacio> : (
          <ul className="space-y-2">
            {licencias.map(l => (
              <li key={l.license_id} className="flex items-baseline gap-2 flex-wrap">
                <span className="text-sm text-ink-100">{l.name}</span>
                {l.plan && <span className="text-xs text-ink-60">{l.plan}</span>}
                {l.provider && <span className="text-xs text-ink-40">{l.provider}</span>}
                {l.renewal_date && <span className="text-xs text-ink-40 ml-auto">Renueva {l.renewal_date}</span>}
              </li>
            ))}
          </ul>
        )}
      </Bloque>
    </div>
  )
}

function Trayectoria({ movimientos }: { movimientos: MovimientoVisible[] }) {
  if (movimientos.length === 0) return <Aviso>Sin movimientos registrados todavía.</Aviso>
  return (
    <ol className="bg-ink-0 border border-brand-10 rounded-md divide-y divide-brand-10">
      {movimientos.map(m => (
        <li key={m.id} className="px-4 py-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="text-sm font-medium text-ink-100 capitalize">{m.tipo.replace(/_/g, ' ')}</span>
            <span className="text-xs text-ink-40 tabular-nums">{m.fecha}</span>
            {m.compensacion && m.salario_anterior !== null && m.salario_nuevo !== null && (
              <span className="text-xs text-success-150 font-medium tabular-nums">
                {lempiras(m.salario_anterior)} → {lempiras(m.salario_nuevo)}
              </span>
            )}
          </div>
          {m.motivo && <p className="text-xs text-ink-60 mt-0.5">{m.motivo}</p>}
          {(m.valor_anterior || m.valor_nuevo) && (
            <p className="text-xs text-ink-40 mt-0.5">{m.valor_anterior || '—'} → {m.valor_nuevo || '—'}</p>
          )}
          {m.registrado_por_email && (
            <p className="text-[10px] text-ink-40 mt-1">Registrado por {m.registrado_por_email}</p>
          )}
        </li>
      ))}
    </ol>
  )
}

/**
 * Aviso de lo que requiere atención: vencido más lo que vence en 30 días. Solo aparece cuando hay
 * algo que hacer — un tablero que siempre está en pantalla deja de leerse.
 */
function Vencimientos({ documentos, hoy }: { documentos: Documento[]; hoy: string }) {
  const g = agruparPorVencimiento(documentos, hoy)
  if (g.requierenAtencion === 0) return null
  return (
    <div className="bg-warning-10 border border-warning-150/25 rounded-md px-4 py-3 flex items-start gap-2">
      <TriangleAlert className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
      <p className="text-sm text-ink-60 leading-relaxed">
        {g.vencidos.length > 0 && (
          <><strong className="text-warning-200">{g.vencidos.length}</strong>{' '}
          {g.vencidos.length === 1 ? 'documento vencido' : 'documentos vencidos'}</>
        )}
        {g.vencidos.length > 0 && g.porVencer30.length > 0 && ' · '}
        {g.porVencer30.length > 0 && (
          <><strong className="text-warning-200">{g.porVencer30.length}</strong>{' '}
          {g.porVencer30.length === 1 ? 'vence' : 'vencen'} en los próximos 30 días</>
        )}
      </p>
    </div>
  )
}

// ── Piezas compartidas ──────────────────────────────────────────────────────────

function Bloque({ titulo, Icon, children }: { titulo: string; Icon: LucideIcon; children: React.ReactNode }) {
  return (
    <section className="bg-ink-0 border border-brand-10 rounded-md shadow-2 p-4">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-brand-100 flex items-center gap-1.5 mb-3">
        <Icon className="w-3.5 h-3.5 shrink-0" strokeWidth={2} aria-hidden />
        {titulo}
      </h2>
      {children}
    </section>
  )
}

function Dato({ k, v }: { k: string; v: string | null | undefined }) {
  return (
    <div className="flex justify-between gap-4 py-1 border-b border-brand-10/60 last:border-0">
      <dt className="text-xs text-ink-60 shrink-0">{k}</dt>
      <dd className="text-sm text-ink-100 text-right min-w-0 break-words">{v || '—'}</dd>
    </div>
  )
}

function Metrica({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-brand-60">{k}</p>
      <p className="text-sm text-ink-100 mt-0.5 tabular-nums">{v}</p>
    </div>
  )
}

function Aviso({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-warning-10 border border-warning-150/25 rounded-md p-4 flex items-start gap-2">
      <TriangleAlert className="w-4 h-4 text-warning-150 shrink-0 mt-0.5" strokeWidth={2} aria-hidden />
      <p className="text-sm text-ink-60 leading-relaxed">{children}</p>
    </div>
  )
}

function Vacio({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-ink-40">{children}</p>
}
