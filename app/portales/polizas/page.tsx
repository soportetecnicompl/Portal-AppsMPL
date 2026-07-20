export default function PolizasPage() {
  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-8">
        <h1 className="text-2xl font-bold text-gray-900">Pólizas</h1>
        <p className="text-gray-500 mt-1 text-sm">Prima, vigencia, condiciones de pago y dependientes</p>
      </div>

      <div className="bg-white border border-gray-100 rounded-2xl p-10 text-center">
        <p className="text-4xl mb-3">🚧</p>
        <p className="text-gray-700 font-semibold">Módulo en construcción</p>
        <p className="text-gray-400 text-sm mt-1 max-w-md mx-auto">
          Consulta y gestión de pólizas — datos confirmados en Salesforce: Prima_Total__c, Vigencia_Desde__c, Vigencia_Hasta__c.
        </p>
      </div>
    </main>
  )
}
