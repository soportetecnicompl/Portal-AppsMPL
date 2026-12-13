import { Header } from '@/components/header'

/** Soporte comparte la barra superior de la plataforma, como el resto de los módulos. */
export default function SoporteLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Header />
      {children}
    </>
  )
}
