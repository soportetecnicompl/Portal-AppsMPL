import { FichaDePersona } from '@/components/rrhh/ficha-de-persona'

export default async function FichaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  return <FichaDePersona id={id} />
}
