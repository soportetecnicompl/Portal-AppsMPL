import { Construction } from 'lucide-react'
import { VolverA } from '@/components/volver-a'

export default function PolizasPage() {
  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <VolverA href="/portales/seguros" label="Volver a Seguros" />
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-brand-100">Pólizas</h1>
        <p className="text-ink-60 mt-1 text-sm">Prima, vigencia, condiciones de pago y dependientes</p>
      </div>

      <div className="bg-ink-0 border border-brand-10 rounded-md p-10 text-center">
        <Construction className="w-10 h-10 text-brand-30 mx-auto mb-3" strokeWidth={1.75} aria-hidden />
        <p className="text-brand-100 font-semibold">Módulo en construcción</p>
        <p className="text-ink-40 text-sm mt-1 max-w-md mx-auto">
          Consulta y gestión de pólizas — datos confirmados en Salesforce: Prima_Total__c, Vigencia_Desde__c, Vigencia_Hasta__c.
        </p>
      </div>
    </main>
  )
}
