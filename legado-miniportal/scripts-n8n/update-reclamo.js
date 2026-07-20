const https = require('https');
const API_KEY = process.env.N8N_API_KEY;
if (!API_KEY) { console.error('Falta la variable de entorno N8N_API_KEY'); process.exit(1); }
const RECLAMO_WF = 'BIKJ1yQQYQpWnIbK9DYd1';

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

(async () => {
  const w = await apiReq('GET', `/api/v1/workflows/${RECLAMO_WF}`);

  // #13 Dependiente__c: undefined → null
  const crearReclamo = w.nodes.find(n => n.name === 'Crear Reclamo Final');
  const depField = crearReclamo.parameters.additionalFields.customFieldsUi.customFieldsValues
    .find(f => f.fieldId === 'Dependiente__c');
  console.log('Dependiente__c ANTES:', depField.value);
  depField.value = "={{ $('Webhook').item.json.body.dependienteid || null }}";
  console.log('Dependiente__c DESPUÉS:', depField.value);

  // #15 Slack: habilitar mrkdwn y corregir formato
  const slack = w.nodes.find(n => n.name === 'Send a message');
  slack.parameters.text = `=🚨 *ALERTA DE RECLAMO MÉDICO*

*Caso:* \`{{ $json.CaseNumber }}\`
*Paciente:* {{ $json.Subject }}
*Diagnóstico:* {{ $json.Diagnostico__c }}

*Póliza:* {{ $json.Poliza_Formula__c }}
*Aseguradora:* {{ $json.Compania_Aseguradora__c }}
*Valor Reclamado:* \`L. {{ $json.Valor_Reclamado__c }}\`
*Estatus Inciso:* {{ $json.Estatus_Inciso__c }}

*Cliente:* {{ $('Obtener Datos de Poliza').item.json.Nombre_Completo_Cliente__c }}

🔗 <https://mpl.lightning.force.com/lightning/r/Case/{{ $json.Id }}/view|Ver en Salesforce>`;

  if (!slack.parameters.otherOptions) slack.parameters.otherOptions = {};
  slack.parameters.otherOptions.mrkdwn = true;
  console.log('\nSlack actualizado ✓');

  // #5 Agregar nodo "Responder Cliente" (Respond to Webhook) después de Crear Reclamo Final
  // Cambiar Webhook a responseMode: "responseNode"
  const webhookNode = w.nodes.find(n => n.name === 'Webhook');
  console.log('\nWebhook responseMode ANTES:', webhookNode.parameters.responseMode);
  webhookNode.parameters.responseMode = 'responseNode';
  console.log('Webhook responseMode DESPUÉS: responseNode');

  // Obtener posición de "Crear Reclamo Final" para ubicar el nuevo nodo cerca
  const posCrear = crearReclamo.position || [0, 0];

  // Nuevo nodo "Responder Cliente"
  const responderNode = {
    parameters: {
      respondWith: 'json',
      responseBody: `={{ JSON.stringify({ case_number: $json.CaseNumber, status: 'ok' }) }}`,
      options: {}
    },
    id: 'responder-cliente-001',
    name: 'Responder Cliente',
    type: 'n8n-nodes-base.respondToWebhook',
    typeVersion: 1,
    position: [posCrear[0] + 250, posCrear[1] - 150]
  };

  // Verificar que no exista ya
  if (!w.nodes.find(n => n.name === 'Responder Cliente')) {
    w.nodes.push(responderNode);
    console.log('\nNodo "Responder Cliente" agregado en posición', responderNode.position);
  } else {
    console.log('\nNodo "Responder Cliente" ya existe, actualizando parámetros...');
    const existing = w.nodes.find(n => n.name === 'Responder Cliente');
    existing.parameters = responderNode.parameters;
  }

  // Actualizar conexiones: "Crear Reclamo Final" → también conecta a "Responder Cliente"
  if (!w.connections['Crear Reclamo Final']) w.connections['Crear Reclamo Final'] = { main: [[]] };
  const crearConns = w.connections['Crear Reclamo Final'].main[0];
  if (!crearConns.find(c => c.node === 'Responder Cliente')) {
    crearConns.push({ node: 'Responder Cliente', type: 'main', index: 0 });
    console.log('Conexión "Crear Reclamo Final" → "Responder Cliente" agregada ✓');
  } else {
    console.log('Conexión ya existe ✓');
  }

  const s = w.settings || {};
  const allowedSettings = {};
  ['executionOrder','saveManualExecutions','callerPolicy','errorWorkflow','timezone']
    .forEach(k => { if (s[k] !== undefined) allowedSettings[k] = s[k]; });

  const result = await apiReq('PUT', `/api/v1/workflows/${RECLAMO_WF}`, {
    name: w.name, nodes: w.nodes, connections: w.connections,
    settings: allowedSettings, staticData: w.staticData
  });

  console.log('\n' + (result.id ? '✅ OK: ' + result.updatedAt : '❌ ERROR: ' + JSON.stringify(result)));
})();
