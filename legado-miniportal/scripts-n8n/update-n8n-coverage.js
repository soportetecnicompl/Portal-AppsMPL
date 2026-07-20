const https = require('https');
const API_KEY = process.env.N8N_API_KEY;
if (!API_KEY) { console.error('Falta la variable de entorno N8N_API_KEY'); process.exit(1); }
const WF_ID = '8rYnGI07hUpsROLNFdZsP';

function apiReq(method, path, body) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const opts = {
      hostname: 'n8n.mplasesores.com', path, method,
      headers: { 'X-N8N-API-KEY': API_KEY, 'Content-Type': 'application/json',
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}) }
    };
    const r = https.request(opts, res => {
      const c = []; res.on('data', d => c.push(d));
      res.on('end', () => resolve(JSON.parse(c.join(''))));
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

// Procesar Lógica: añadir Suma_Asegurada__c y Deducible__c al SELECT
const PROC_CODE = `const records = $node["Buscar Cliente Account"].json.records || [];

if (records.length === 0) {
    return { json: { error_tipo: "NO_CLIENTE" } };
}

const accountIds = records.map(a => "'" + a.Id + "'").join(",");
const fields = "SELECT Id, Name, Nombre_Titular__c, Certificado__c, Identidad_texto__c, Suma_Asegurada__c, Deducible__c, Poliza_Principal__r.Name, Poliza_Principal__r.Nombre_Completo_Cliente__c, Poliza_Principal__r.Etapa__c, Poliza_Principal__r.Ramo_Texto__c, Poliza_Principal__r.Compania_Seguro_Texto__c, Poliza_Principal__r.Vigencia_Desde__c, Poliza_Principal__r.Vigencia_Hasta__c, Poliza_Principal__r.Cliente__r.Name FROM Poliza_Detalle__c";

const soql = fields + " WHERE Poliza_Principal__r.Cliente__c IN (" + accountIds + ") AND Poliza_Principal__r.Etapa__c NOT IN ('Cancelación', 'No_Renovada', 'Perdida') AND Poliza_Principal__r.Ramo_Texto__c = 'Gastos Médicos Individual' AND Poliza_Principal__r.Vigencia_Hasta__c >= LAST_N_DAYS:60";

return {
    json: {
        error_tipo: "NINGUNO",
        soql: soql
    }
};`;

// Mapeo Final: añadir suma_asegurada y deducible
const MAPEO_CODE = `const polizasDetalle = $node["SOQL Query Polizas SF"].json.records || [];
const reclamos = $node["Consultar Reclamos"].json.records || [];
const deps = $node["Consultar Dependientes"].json.records || [];

if (polizasDetalle.length === 0) {
    return [{ json: { mensaje: "El cliente no tiene pólizas vigentes." } }];
}

const hoy = new Date(new Date().toISOString().split('T')[0]);

return polizasDetalle.map(p => {
    const principal = p.Poliza_Principal__r || {};
    const fechaHasta = principal.Vigencia_Hasta__c ? new Date(principal.Vigencia_Hasta__c) : null;
    const permite_reclamo = fechaHasta ? fechaHasta >= hoy : false;

    return {
        json: {
            detalle_id: p.Id,
            numero_poliza: p.Name || 'N/D',
            nombre_titular: p.Nombre_Titular__c || principal.Nombre_Completo_Cliente__c || 'N/D',
            certificado: p.Certificado__c || 'N/A',
            identidad: p.Identidad_texto__c || '',
            poliza_maestra: principal.Name || 'N/A',
            ramo: principal.Ramo_Texto__c || 'N/D',
            aseguradora: principal.Compania_Seguro_Texto__c || 'N/D',
            cliente_principal: principal.Cliente__r?.Name || principal.Nombre_Completo_Cliente__c || 'N/D',
            vigencia_desde: principal.Vigencia_Desde__c || 'N/D',
            vencimiento: principal.Vigencia_Hasta__c || 'N/D',
            estado: principal.Etapa__c || 'Vigente',
            permite_reclamo: permite_reclamo,
            suma_asegurada: p.Suma_Asegurada__c || null,
            deducible: p.Deducible__c || null,
            reclamos: reclamos.filter(r => r.Nombre_Asegurado__c === p.Id).map(r => ({
                numero: r.CaseNumber,
                estado: r.Status,
                diagnostico: r.Diagnostico__c || '',
                monto: r.Total_Reclamado__c || r.Valor_Reclamado__c || 0,
                total_reclamado: r.Total_Reclamado__c || 0,
                valor_reclamado: r.Valor_Reclamado__c || 0,
                importe_pago: r.Importe_Pago__c || 0,
                deducible: r.Deducible__c || 0,
                coaseguro: r.Coaseguro__c || 0,
                fecha: r.CreatedDate,
                asegurado: r.Nombre_Asegurado__r?.Name || 'N/D',
                nombre_paciente: r.Nombre_Completo_Asegurado__c || r.Nombre_Asegurado__r?.Name || 'N/D',
                nombre_dependiente: r.Nombre_Dependiente__c || '',
                tipo_asegurado: r.Tipo_Asegurado__c || ''
            })),
            dependientes: deps.filter(d => d.Poliza_Detalle__c === p.Id).map(d => ({
                id: d.Id,
                nombre: d.Nombre_Familiar__c || d.Nombre__c || 'Desconocido',
                estatus: d.Estatus__c || 'N/A',
                parentesco: d.Parentesco__c || 'N/A',
                certificado: d.Certificado__c || ''
            }))
        }
    };
});`;

(async () => {
  const w = await apiReq('GET', `/api/v1/workflows/${WF_ID}`);

  w.nodes.find(n => n.name === 'Procesar Lógica').parameters.jsCode = PROC_CODE;
  w.nodes.find(n => n.name === 'Mapeo Final').parameters.jsCode = MAPEO_CODE;

  const s = w.settings || {};
  const allowedSettings = {};
  ['executionOrder','saveManualExecutions','callerPolicy','errorWorkflow','timezone']
    .forEach(k => { if (s[k] !== undefined) allowedSettings[k] = s[k]; });

  const result = await apiReq('PUT', `/api/v1/workflows/${WF_ID}`, {
    name: w.name, nodes: w.nodes, connections: w.connections,
    settings: allowedSettings, staticData: w.staticData
  });

  console.log(result.id ? '✅ OK: ' + result.updatedAt : '❌ ERROR: ' + JSON.stringify(result));
})();
