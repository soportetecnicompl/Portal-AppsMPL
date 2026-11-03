import { fechaEnHonduras } from '@/lib/fechas'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import {
  getAusenciasDelDepartamento, getAusenciasDelRango, getFeriados,
} from '@/lib/rrhh/solicitudes'
import { describirAlcance } from '@/lib/rrhh/alcance'
import {
  construirMes, desplazarMes, mesDe, mesValido, nombreMes, rangoDelMes, rangoVisible,
  resumenPorGrupo,
} from '@/lib/rrhh/calendario'
import { CalendarioView } from '@/components/rrhh/calendario-view'
import { Migaja } from '@/components/migaja'

/**
 * El calendario de ausencias: quién está fuera y cuándo.
 *
 * Es la pantalla que evita aprobar tres vacaciones simultáneas en un equipo de cuatro, y lo hace
 * MOSTRANDO, no prohibiendo: acá no se decide nada, se hace visible.
 *
 * La rejilla se arma en el servidor porque el mes es una URL —`?mes=2026-09`— y así el enlace se
 * comparte y se abre en el mes correcto. La consulta pide el RANGO VISIBLE, no el mes: la primera
 * y la última semana tienen días de agosto y de octubre, y si no vinieran sus ausencias esos días
 * aparecerían vacíos, que se lee como "no falta nadie".
 */
export default async function CalendarioPage({
  searchParams,
}: {
  searchParams: Promise<{ mes?: string }>
}) {
  const { alcance, ambito } = await requireRrhhPerms()
  const { mes: mesPedido } = await searchParams

  // El "hoy" se resuelve UNA vez acá y viaja como dato. Ninguna función del calendario llama a
  // `new Date()` por su cuenta, así que la rejilla del servidor y la del cliente coinciden.
  const hoy = fechaEnHonduras()
  const mes = mesPedido !== undefined && mesValido(mesPedido) ? mesPedido : mesDe(hoy)

  const visible = rangoVisible(mes)

  // ── Qué ausencias trae, según quién mira ──
  //
  // Con alcance 'propio' este calendario mostraba UNA persona: quien lo abre. Una rejilla con sus
  // propios días y el resto en blanco, que se lee como "no falta nadie" — justo el error que la
  // pantalla existe para evitar. Para poder elegir fechas hay que ver con quién se coincide.
  //
  // Así que el colaborador ve su DEPARTAMENTO. De las ausencias ajenas se velan SÓLO las dos
  // sensibles —incapacidad y falta injustificada—; vacaciones, permisos y home office se muestran
  // con su nombre, porque son coordinación del equipo y no un dato de nadie. Velar las seis, que
  // fue la primera versión, dejaba un calendario donde todo decía "Ausente".
  //
  // Es la ÚNICA lectura del módulo que sale del alcance, y por eso es una función aparte con su
  // propio conjunto explícito de personas (ver getAusenciasDelDepartamento). Todo lo demás —el
  // padrón, las solicitudes, el expediente— sigue pasando por `aplicarAlcance`.
  const velado = alcance.tipo === 'propio'
  const [ausencias, feriados] = await Promise.all([
    velado
      ? getAusenciasDelDepartamento(ambito, alcance.employeeId, visible.desde, visible.hasta)
      : getAusenciasDelRango(ambito, alcance, visible.desde, visible.hasta),
    getFeriados(),
  ])

  const semanas = construirMes(mes, ausencias, { feriados: feriados.fechas, hoy })

  // Los grupos se resumen sobre el MES, no sobre el rango visible: "qué equipo está más
  // descubierto en septiembre" no debe contar los días de agosto que la rejilla muestra de relleno.
  const delMes = rangoDelMes(mes)
  const soloDelMes = ausencias.filter(a => a.fecha >= delMes.desde && a.fecha <= delMes.hasta)
  const porSede = resumenPorGrupo(soloDelMes, 'sede')
  const porDepartamento = resumenPorGrupo(soloDelMes, 'departamento')

  const anioSinFeriados = !feriados.aniosConMoviles.has(Number(mes.slice(0, 4)))

  return (
    <div className="p-6 space-y-5">
      <Migaja />
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-title text-brand-100">Calendario de ausencias</h1>
          <p className="text-sm text-ink-60 mt-1">
            {nombreMes(mes)} · {soloDelMes.length} días de ausencia ·{' '}
            {velado ? 'tu departamento' : describirAlcance(alcance).toLowerCase()}
          </p>
        </div>
        <a href="/portales/rrhh/vacaciones"
           className="text-sm font-medium text-brand-100 hover:text-brand-hover underline decoration-brand-30">
          Solicitudes
        </a>
      </header>
      <CalendarioView
        mes={mes}
        etiquetaMes={nombreMes(mes)}
        semanas={semanas}
        porSede={porSede}
        porDepartamento={porDepartamento}
        anioSinFeriados={anioSinFeriados}
        mesAnterior={desplazarMes(mes, -1)}
        mesSiguiente={desplazarMes(mes, 1)}
        mesDeHoy={mesDe(hoy)}
        velado={velado}
      />
    </div>
  )
}
