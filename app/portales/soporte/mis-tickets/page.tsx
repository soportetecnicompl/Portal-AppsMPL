import { redirect } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import { auth } from '@/auth'
import { getTicketsDeUsuario } from '@/lib/it-manager/ticket-queries'
import { MisTicketsView } from '@/components/soporte/mis-tickets-view'

export default async function MisTicketsPage() {
  const session = await auth()
  const email = session?.user?.email
  if (!email) redirect('/')

  const tickets = await getTicketsDeUsuario(email)

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-page">
      <div className="max-w-3xl mx-auto px-4 py-10">
        <Link
          href="/portales/soporte"
          className="inline-flex items-center gap-1.5 text-sm text-ink-60 hover:text-brand mb-6"
        >
          <ArrowLeft className="w-4 h-4 flex-shrink-0" strokeWidth={2} aria-hidden />
          Reportar una solicitud
        </Link>

        <h1 className="text-2xl font-bold text-brand-100">Mis solicitudes</h1>
        <p className="text-sm text-ink-60 mt-1 mb-8">
          {tickets.length === 0
            ? 'Todavía no has reportado ninguna solicitud.'
            : `${tickets.length} solicitud${tickets.length === 1 ? '' : 'es'} reportada${tickets.length === 1 ? '' : 's'} con ${email}`}
        </p>

        <MisTicketsView tickets={tickets} />
      </div>
    </div>
  )
}
