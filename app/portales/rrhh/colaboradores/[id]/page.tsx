import { FichaDePersona } from '@/components/rrhh/ficha-de-persona'

export default async function FichaPage({ params, searchParams }: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ pestania?: string | string[] }>
}) {
  const { id } = await params
  const { pestania } = await searchParams
  return <FichaDePersona id={id} pestania={Array.isArray(pestania) ? pestania[0] : pestania} />
}
