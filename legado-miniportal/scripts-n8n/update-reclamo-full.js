// #2 (identity validation) + #3 (XFiles retry) + #6 (client email) + #14 (wait 10s)
const https = require('https');
const API_KEY = process.env.N8N_API_KEY;
if (!API_KEY) { console.error('Falta la variable de entorno N8N_API_KEY'); process.exit(1); }
const WF_ID = 'BIKJ1yQQYQpWnIbK9DYd1';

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

// ── #2: Validar que la identidad del webhook coincida con la póliza ────────
const VALIDAR_IDENTIDAD_CODE = `const webhookBody = $('Webhook').item.json.body;
const identidadIngresada = (webhookBody.identidad || '').replace(/-/g, '').trim().toLowerCase();
const identidadPoliza = ($json.Identidad_texto__c || '').replace(/-/g, '').trim().toLowerCase();
const esValida = identidadIngresada.length > 0 && identidadPoliza.length > 0 && identidadIngresada === identidadPoliza;
return [{ json: { ...$json, __identidadValida: esValida } }];`;

// ── #3: Preparar Archivos con detección de carpeta faltante ───────────────
const PREPARAR_ARCHIVOS_CODE = `const items = [];
const binaryData = $('Restaurar Archivos Adjuntos').first().binary;
const folderId = $input.item.json.id || null;

if (!folderId) {
    return [{ json: { __sinCarpeta: true } }];
}

if (binaryData) {
  for (const key of Object.keys(binaryData)) {
    items.push({
      json: { folderId, fileName: binaryData[key].fileName || key },
      binary: { data: binaryData[key] }
    });
  }
}

return items.length > 0 ? items : [{ json: { folderId, fileName: 'sin_adjuntos' } }];`;

// ── #6: Email de confirmación al cliente ──────────────────────────────────
const CLIENT_EMAIL_HTML = `=<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<style>
  body { font-family: Arial, sans-serif; background: #f0f4f7; margin: 0; padding: 20px; }
  .container { max-width: 600px; margin: 0 auto; background: #fff; border-radius: 8px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,.1); border: 1px solid #d1d9e0; }
  .header { background: #1a3a5a; color: #fff; padding: 24px; text-align: center; }
  .header h1 { margin: 0; font-size: 18px; letter-spacing: 1px; }
  .content { padding: 28px; }
  .greeting { color: #2d3748; font-size: 16px; margin-bottom: 20px; }
  .section-title { color: #5a67d8; font-size: 11px; font-weight: bold; text-transform: uppercase; margin: 18px 0 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
  .data-table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
  .data-table td { padding: 8px 4px; border-bottom: 1px solid #f7fafc; vertical-align: top; }
  .label { color: #718096; font-size: 13px; font-weight: 600; width: 40%; }
  .value { color: #2d3748; font-size: 13px; }
  .case-badge { display: inline-block; background: #ebf8ff; color: #2b6cb0; font-weight: bold; font-size: 16px; padding: 6px 16px; border-radius: 6px; border: 1px solid #bee3f8; }
  .footer { background: #f8fafc; padding: 20px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 12px; color: #718096; }
</style>
</head>
<body>
<div class="container">
  <div class="header">
    <h1>✅ Su Reclamo Médico Fue Recibido</h1>
  </div>
  <div class="content">
    <p class="greeting">Estimado/a <strong>{{ $json.Name }}</strong>,</p>
    <p style="color:#4a5568;font-size:14px">Hemos recibido su solicitud de reclamo médico. Nuestro equipo la revisará y le notificará sobre los próximos pasos.</p>

    <div class="section-title">Número de Caso</div>
    <p><span class="case-badge">{{ $('Datos del Reclamo').item.json.CaseNumber }}</span></p>

    <div class="section-title">Detalles del Reclamo</div>
    <table class="data-table">
      <tr><td class="label">Paciente:</td><td class="value">{{ $('Datos del Reclamo').item.json.Subject }}</td></tr>
      <tr><td class="label">Diagnóstico:</td><td class="value">{{ $('Datos del Reclamo').item.json.Diagnostico__c }}</td></tr>
      <tr><td class="label">Valor Reclamado:</td><td class="value"><strong>L. {{ $('Datos del Reclamo').item.json.Valor_Reclamado__c }}</strong></td></tr>
      <tr><td class="label">Aseguradora:</td><td class="value">{{ $('Datos del Reclamo').item.json.Compania_Aseguradora__c }}</td></tr>
    </table>

    <div class="section-title">Póliza</div>
    <table class="data-table">
      <tr><td class="label">Titular:</td><td class="value">{{ $('Obtener Datos de Poliza').item.json.Nombre_Completo_Cliente__c }}</td></tr>
      <tr><td class="label">Póliza:</td><td class="value">{{ $('Datos del Reclamo').item.json.Poliza_Formula__c }}</td></tr>
    </table>

    <p style="color:#718096;font-size:13px;margin-top:20px">Si tiene alguna consulta puede contactarnos respondiendo este correo o comunicándose con su ejecutivo de cuenta.</p>
  </div>
  <div class="footer">MPL Asesores &bull; Honduras &bull; Este es un mensaje automático, por favor no responder directamente.</div>
</div>
</body>
</html>`;

(async () => {
  const w = await apiReq('GET', `/api/v1/workflows/${WF_ID}`);

  // ── #14: Esperar XFiles: 15s → 10s ────────────────────────────────────
  const esperarNode = w.nodes.find(n => n.name === 'Esperar XFiles');
  console.log('Esperar XFiles amount ANTES:', esperarNode.parameters.amount);
  esperarNode.parameters.amount = 10;
  console.log('Esperar XFiles amount DESPUÉS:', esperarNode.parameters.amount);

  // ── #3: alwaysOutputData en Buscar Carpeta XFiles ─────────────────────
  const buscarCarpeta = w.nodes.find(n => n.name === 'Buscar Carpeta XFiles');
  buscarCarpeta.alwaysOutputData = true;
  console.log('Buscar Carpeta XFiles alwaysOutputData ✓');

  // ── #3: Actualizar código de Preparar Archivos ────────────────────────
  w.nodes.find(n => n.name === 'Preparar Archivos').parameters.jsCode = PREPARAR_ARCHIVOS_CODE;
  console.log('Preparar Archivos code actualizado ✓');

  // ── #3: Mover Subir a Google Drive (insertar IF entre Preparar y Subir) ─
  const subirNode = w.nodes.find(n => n.name === 'Subir a Google Drive');
  subirNode.position = [848, 756];

  // ── Agregar nodos nuevos (verificando que no existan ya) ──────────────
  const existing = name => w.nodes.find(n => n.name === name);

  // #2: Validar Identidad
  if (!existing('Validar Identidad')) {
    w.nodes.push({
      parameters: { jsCode: VALIDAR_IDENTIDAD_CODE, mode: 'runOnceForAllItems' },
      id: 'validar-identidad-001', name: 'Validar Identidad',
      type: 'n8n-nodes-base.code', typeVersion: 2,
      position: [-1050, 780]
    });
  }

  if (!existing('IF ¿Identidad Válida?')) {
    w.nodes.push({
      parameters: {
        conditions: { boolean: [{ value1: '={{ $json.__identidadValida }}', value2: true }] }
      },
      id: 'if-identidad-001', name: 'IF ¿Identidad Válida?',
      type: 'n8n-nodes-base.if', typeVersion: 1,
      position: [-830, 780]
    });
  }

  if (!existing('Responder Error Auth')) {
    w.nodes.push({
      parameters: {
        respondWith: 'json',
        responseBody: '={ "success": false, "error": "La identidad ingresada no coincide con la p\\u00f3liza seleccionada." }',
        options: { responseCode: 403 }
      },
      id: 'responder-error-auth-001', name: 'Responder Error Auth',
      type: 'n8n-nodes-base.respondToWebhook', typeVersion: 1,
      position: [-630, 780]
    });
  }

  // #6: Obtener email del cliente y enviar confirmación
  if (!existing('Obtener Email Cliente')) {
    w.nodes.push({
      parameters: {
        url: "=https://mpl.my.salesforce.com/services/data/v59.0/sobjects/Account/{{ $('Obtener Datos de Poliza').item.json.Cliente__c }}?fields=Correo_Electronico_para_Reclamos__pc,Name",
        authentication: 'predefinedCredentialType',
        nodeCredentialType: 'salesforceOAuth2Api',
        options: {}
      },
      id: 'obtener-email-cliente-001', name: 'Obtener Email Cliente',
      type: 'n8n-nodes-base.httpRequest', typeVersion: 4.2,
      continueOnFail: true,
      position: [-48, 1088],
      credentials: { salesforceOAuth2Api: { id: 'QczLsmFBeID6m2Qz', name: 'Salesforce account' } }
    });
  }

  if (!existing('Enviar Confirmacion Cliente')) {
    w.nodes.push({
      parameters: {
        sendTo: "={{ $json.Correo_Electronico_para_Reclamos__pc }}",
        subject: "✅ Su reclamo médico fue recibido — Caso {{ $('Datos del Reclamo').item.json.CaseNumber }}",
        message: CLIENT_EMAIL_HTML,
        options: {}
      },
      id: 'enviar-confirmacion-001', name: 'Enviar Confirmacion Cliente',
      type: 'n8n-nodes-base.gmail', typeVersion: 2.2,
      continueOnFail: true,
      position: [176, 1088],
      credentials: { gmailOAuth2: { id: 'AKBhItkGKq3uEoGN', name: 'Gmail SoporteIT' } }
    });
  }

  // #3: IF ¿Carpeta Lista? (detecta __sinCarpeta)
  if (!existing('IF ¿Carpeta Lista?')) {
    w.nodes.push({
      parameters: {
        conditions: { boolean: [{ value1: '={{ $json.__sinCarpeta }}', value2: true }] }
      },
      id: 'if-carpeta-lista-001', name: 'IF ¿Carpeta Lista?',
      type: 'n8n-nodes-base.if', typeVersion: 1,
      position: [624, 896]
    });
  }

  // #3: Retry nodes
  if (!existing('Esperar XFiles Retry')) {
    w.nodes.push({
      parameters: { amount: 12 },
      id: 'esperar-xfiles-retry-001', name: 'Esperar XFiles Retry',
      type: 'n8n-nodes-base.wait', typeVersion: 1.1,
      position: [848, 1056]
    });
  }

  if (!existing('Buscar Carpeta XFiles Retry')) {
    w.nodes.push({
      parameters: { ...buscarCarpeta.parameters },
      id: 'buscar-carpeta-retry-001', name: 'Buscar Carpeta XFiles Retry',
      type: 'n8n-nodes-base.googleDrive', typeVersion: 3,
      alwaysOutputData: true,
      position: [1072, 1056],
      credentials: buscarCarpeta.credentials
    });
  }

  if (!existing('Preparar Archivos Retry')) {
    w.nodes.push({
      parameters: { jsCode: PREPARAR_ARCHIVOS_CODE, mode: 'runOnceForEachItem' },
      id: 'preparar-archivos-retry-001', name: 'Preparar Archivos Retry',
      type: 'n8n-nodes-base.code', typeVersion: 2,
      position: [1296, 1056]
    });
  }

  if (!existing('IF ¿Carpeta Lista 2?')) {
    w.nodes.push({
      parameters: {
        conditions: { boolean: [{ value1: '={{ $json.__sinCarpeta }}', value2: true }] }
      },
      id: 'if-carpeta-lista-2-001', name: 'IF ¿Carpeta Lista 2?',
      type: 'n8n-nodes-base.if', typeVersion: 1,
      position: [1520, 1056]
    });
  }

  if (!existing('Subir Retry')) {
    w.nodes.push({
      parameters: { ...subirNode.parameters },
      id: 'subir-retry-001', name: 'Subir Retry',
      type: 'n8n-nodes-base.googleDrive', typeVersion: 3,
      position: [1744, 756],
      credentials: subirNode.credentials
    });
  }

  const slackNode = w.nodes.find(n => n.name === 'Send a message');
  if (!existing('Notificar Fallo Drive')) {
    w.nodes.push({
      parameters: {
        ...slackNode.parameters,
        text: "=⚠️ *FALLO SUBIDA A DRIVE*\n\nNo se encontró la carpeta XFiles después de dos intentos.\n\n*Caso:* `{{ $('Datos del Reclamo').item.json.CaseNumber }}`\n*Cliente:* {{ $('Obtener Datos de Poliza').item.json.Nombre_Completo_Cliente__c }}\n\nLos archivos adjuntos NO fueron cargados al expediente."
      },
      id: 'notificar-fallo-drive-001', name: 'Notificar Fallo Drive',
      type: 'n8n-nodes-base.slack', typeVersion: 2.4,
      position: [1744, 1056],
      credentials: slackNode.credentials
    });
  }

  // ── Actualizar conexiones ─────────────────────────────────────────────
  // #2: Buscar Poliza Detalle1 → Validar Identidad (antes iba a Obtener Datos de Poliza)
  if (w.connections['Buscar Poliza Detalle1']?.main?.[0]?.[0]?.node !== 'Validar Identidad') {
    w.connections['Buscar Poliza Detalle1'] = {
      main: [[{ node: 'Validar Identidad', type: 'main', index: 0 }]]
    };
  }
  w.connections['Validar Identidad'] = {
    main: [[{ node: 'IF ¿Identidad Válida?', type: 'main', index: 0 }]]
  };
  // IF TRUE → continuar, IF FALSE → error 403
  w.connections['IF ¿Identidad Válida?'] = {
    main: [
      [{ node: 'Obtener Datos de Poliza', type: 'main', index: 0 }],  // TRUE: válida
      [{ node: 'Responder Error Auth', type: 'main', index: 0 }]       // FALSE: inválida
    ]
  };

  // #6: Agregar Obtener Email Cliente a la rama paralela de Restaurar Archivos Adjuntos
  const raConn = w.connections['Restaurar Archivos Adjuntos'];
  if (raConn?.main?.[0]) {
    const yaConectado = raConn.main[0].some(t => t.node === 'Obtener Email Cliente');
    if (!yaConectado) {
      raConn.main[0].push({ node: 'Obtener Email Cliente', type: 'main', index: 0 });
    }
  }
  w.connections['Obtener Email Cliente'] = {
    main: [[{ node: 'Enviar Confirmacion Cliente', type: 'main', index: 0 }]]
  };

  // #3: Preparar Archivos → IF ¿Carpeta Lista? (antes iba a Subir a Google Drive)
  w.connections['Preparar Archivos'] = {
    main: [[{ node: 'IF ¿Carpeta Lista?', type: 'main', index: 0 }]]
  };
  // IF TRUE (sinCarpeta) → retry; IF FALSE (con carpeta) → subir
  w.connections['IF ¿Carpeta Lista?'] = {
    main: [
      [{ node: 'Esperar XFiles Retry', type: 'main', index: 0 }],  // TRUE: no encontrada
      [{ node: 'Subir a Google Drive', type: 'main', index: 0 }]   // FALSE: encontrada
    ]
  };
  w.connections['Esperar XFiles Retry'] = {
    main: [[{ node: 'Buscar Carpeta XFiles Retry', type: 'main', index: 0 }]]
  };
  w.connections['Buscar Carpeta XFiles Retry'] = {
    main: [[{ node: 'Preparar Archivos Retry', type: 'main', index: 0 }]]
  };
  w.connections['Preparar Archivos Retry'] = {
    main: [[{ node: 'IF ¿Carpeta Lista 2?', type: 'main', index: 0 }]]
  };
  w.connections['IF ¿Carpeta Lista 2?'] = {
    main: [
      [{ node: 'Notificar Fallo Drive', type: 'main', index: 0 }],  // TRUE: no encontrada
      [{ node: 'Subir Retry', type: 'main', index: 0 }]             // FALSE: encontrada
    ]
  };

  // ── Guardar ────────────────────────────────────────────────────────────
  const s = w.settings || {};
  const allowedSettings = {};
  ['executionOrder','saveManualExecutions','callerPolicy','errorWorkflow','timezone']
    .forEach(k => { if (s[k] !== undefined) allowedSettings[k] = s[k]; });

  const result = await apiReq('PUT', `/api/v1/workflows/${WF_ID}`, {
    name: w.name, nodes: w.nodes, connections: w.connections,
    settings: allowedSettings, staticData: w.staticData
  });

  console.log('\n' + (result.id ? '✅ Reclamo WF OK: ' + result.updatedAt : '❌ ERROR: ' + JSON.stringify(result).slice(0, 400)));
})();
