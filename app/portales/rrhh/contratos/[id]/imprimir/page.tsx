import { notFound } from 'next/navigation'
import { requireRrhhPerms } from '@/lib/rrhh/guard'
import { getContratoDocumento } from '@/lib/rrhh/contratos-documento-server'
import { BotonImprimir } from '@/components/rrhh/boton-imprimir'

/**
 * El contrato, solo, para imprimirlo o guardarlo como PDF.
 *
 * ── Por qué una ruta y no un `window.print()` sobre la ficha ──
 * La ficha tiene menú, pestañas, tarjetas y tablas. Imprimirla exigiría una hoja de estilos de
 * impresión que oculte todo eso, y esa hoja se rompe en silencio cada vez que alguien agrega una
 * sección. Acá no hay nada que ocultar: la página ES el documento.
 *
 * El PDF lo hace el navegador. No hay ninguna librería de PDF en el repo y agregar una para esto
 * sería una dependencia nueva —y una segunda forma de que el papel diga algo distinto del texto
 * guardado— para llegar al mismo resultado que "Guardar como PDF" del diálogo de impresión.
 *
 * ── El permiso ──
 * `getContratoDocumento` exige ámbito, alcance Y compensación: el texto lleva el salario adentro
 * y la razón social de la empresa. Sin los tres, esta ruta sería la puerta de atrás al sueldo que
 * el resto del módulo protege por columnas — y hasta el 2026-11-21 lo fue: faltaba el ámbito, y
 * `alcanzaA` con alcance 'todos' devuelve true para cualquier id, así que con el UUID de un
 * contrato de otra empresa salía el documento entero.
 */
export default async function ImprimirContratoPage({
  params,
}: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { perms, alcance, ambito } = await requireRrhhPerms()

  const documento = await getContratoDocumento(ambito, alcance, perms.canSeeCompensation, id)
  // notFound y no un mensaje de "sin permiso": para quien está fuera de su alcance, ese contrato
  // no existe. Distinguir "no existe" de "existe y no podés verlo" filtra información.
  if (!documento) notFound()

  return (
    <main className="mx-auto max-w-3xl px-8 py-10 bg-ink-0 text-ink-100">
      <div className="print:hidden mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-brand-10 pb-4">
        <p className="text-sm text-ink-60">
          {documento.estado === 'firmado'
            ? `Firmado por ${documento.nombre_firmante || documento.firmado_por_email} el ${documento.firmado_el?.slice(0, 10)}`
            : 'Pendiente de firma'}
        </p>
        <BotonImprimir />
      </div>

      <article className="whitespace-pre-wrap text-[15px] leading-relaxed">
        {documento.cuerpo}
      </article>

      {/*
        El pie de la firma se imprime CON el documento: un papel que dice quién firmó y cuándo vale
        como constancia; uno que sólo tiene el texto no se distingue de un borrador.
      */}
      <footer className="mt-10 pt-4 border-t border-brand-10 text-xs text-ink-60 leading-relaxed">
        {documento.estado === 'firmado' ? (
          <p>
            Firmado electrónicamente por{' '}
            <strong>{documento.nombre_firmante || documento.firmado_por_email}</strong>{' '}
            ({documento.firmado_por_email}) el {documento.firmado_el?.slice(0, 10)}, desde el portal
            de Recursos Humanos de MPL.
          </p>
        ) : (
          <p>Documento emitido y pendiente de firma.</p>
        )}
        <p className="mt-1">
          Emitido por {documento.enviado_por_email} el {documento.enviado_el.slice(0, 10)}.
        </p>
        {/*
          La huella, impresa. Es lo que permite tomar este papel y preguntar "¿es el que se firmó?".
          No prueba inviolabilidad —quien controle la base podría cambiar texto y huella a la vez—
          y por eso la frase dice qué hace, no que sea infalsificable.
        */}
        <p className="mt-1 font-mono text-[10px] break-all">
          Huella del documento (SHA-256): {documento.hash}
        </p>
      </footer>
    </main>
  )
}
