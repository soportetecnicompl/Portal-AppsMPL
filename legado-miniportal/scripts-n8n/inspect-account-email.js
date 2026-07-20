// inspect-account-email.js
// 1. Describe Salesforce Account object and find email-related fields
// 2. Check for Redis credential in n8n

const API_KEY = process.env.N8N_API_KEY;
if (!API_KEY) { console.error('Falta la variable de entorno N8N_API_KEY'); process.exit(1); }
const N8N_HOST = 'https://n8n.mplasesores.com';
const WEBHOOK_HOST = 'https://webhook.mplasesores.com';
const SF_CREDENTIAL_ID = 'QczLsmFBeID6m2Qz';
const WEBHOOK_PATH = 'temp-inspect-5';

const EMAIL_KEYWORDS = ['email', 'correo', 'contacto'];

async function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function createTempWorkflow() {
  const workflowPayload = {
    name: `_temp_inspect_account_email_${Date.now()}`,
    nodes: [
      {
        id: 'webhook-trigger',
        name: 'Webhook Trigger',
        type: 'n8n-nodes-base.webhook',
        typeVersion: 2,
        position: [250, 300],
        parameters: {
          httpMethod: 'GET',
          path: 'temp-inspect-5',
          responseMode: 'lastNode',
          options: {}
        }
      },
      {
        id: 'sf-describe',
        name: 'SF Describe Account',
        type: 'n8n-nodes-base.httpRequest',
        typeVersion: 4.2,
        position: [500, 300],
        parameters: {
          url: 'https://mpl.my.salesforce.com/services/data/v59.0/sobjects/Account/describe',
          authentication: 'predefinedCredentialType',
          nodeCredentialType: 'salesforceOAuth2Api',
          options: {}
        },
        credentials: {
          salesforceOAuth2Api: {
            id: SF_CREDENTIAL_ID,
            name: 'Salesforce account'
          }
        }
      }
    ],
    connections: {
      'Webhook Trigger': {
        main: [
          [{ node: 'SF Describe Account', type: 'main', index: 0 }]
        ]
      }
    },
    settings: { executionOrder: 'v1' }
  };

  const res = await fetch(`${N8N_HOST}/api/v1/workflows`, {
    method: 'POST',
    headers: {
      'X-N8N-API-KEY': API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(workflowPayload)
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to create workflow: ${res.status} ${text}`);
  }

  return await res.json();
}

async function activateWorkflow(id) {
  const res = await fetch(`${N8N_HOST}/api/v1/workflows/${id}/activate`, {
    method: 'POST',
    headers: {
      'X-N8N-API-KEY': API_KEY,
      'Content-Type': 'application/json'
    }
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to activate workflow: ${res.status} ${text}`);
  }
  return await res.json();
}

async function deleteWorkflow(id) {
  const res = await fetch(`${N8N_HOST}/api/v1/workflows/${id}`, {
    method: 'DELETE',
    headers: {
      'X-N8N-API-KEY': API_KEY,
      'Content-Type': 'application/json'
    }
  });
  if (!res.ok) {
    const text = await res.text();
    console.warn(`Warning: Failed to delete workflow ${id}: ${res.status} ${text}`);
  } else {
    console.log(`Temp workflow ${id} deleted successfully.`);
  }
}

async function triggerWebhook() {
  const url = `${WEBHOOK_HOST}/webhook/${WEBHOOK_PATH}`;
  console.log(`Triggering webhook: GET ${url}`);

  const res = await fetch(url, {
    method: 'GET',
    headers: { 'Content-Type': 'application/json' }
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Webhook call failed: ${res.status} ${text}`);
  }

  return await res.json();
}

async function checkCredentials() {
  console.log('\nChecking n8n credentials for Redis...');
  const res = await fetch(`${N8N_HOST}/api/v1/credentials`, {
    headers: {
      'X-N8N-API-KEY': API_KEY,
      'Content-Type': 'application/json'
    }
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to list credentials: ${res.status} ${text}`);
  }

  const data = await res.json();
  const credentials = data.data || data;
  return credentials;
}

function filterEmailFields(fields) {
  const lowerKeywords = EMAIL_KEYWORDS.map(k => k.toLowerCase());
  return fields.filter(f => {
    const name = (f.name || '').toLowerCase();
    const label = (f.label || '').toLowerCase();
    return lowerKeywords.some(kw => name.includes(kw) || label.includes(kw));
  });
}

async function main() {
  let workflowId = null;

  // ---- PART 1: Check Redis credentials ----
  try {
    const credentials = await checkCredentials();
    console.log(`\nTotal credentials found: ${credentials.length || (Array.isArray(credentials) ? credentials.length : 'unknown')}`);
    console.log('\n--- ALL CREDENTIALS ---');

    const credList = Array.isArray(credentials) ? credentials : (credentials.data || []);
    for (const cred of credList) {
      console.log(`  ID: ${cred.id} | Type: ${cred.type} | Name: ${cred.name}`);
    }

    const redisCreds = credList.filter(c =>
      (c.type || '').toLowerCase().includes('redis') ||
      (c.name || '').toLowerCase().includes('redis')
    );

    console.log(`\n--- REDIS CREDENTIALS ---`);
    if (redisCreds.length === 0) {
      console.log('  No Redis credentials found.');
    } else {
      for (const c of redisCreds) {
        console.log(JSON.stringify(c, null, 2));
      }
    }
  } catch (err) {
    console.error('Error checking credentials:', err.message);
  }

  // ---- PART 2: Salesforce Account describe ----
  console.log('\n\n=== SALESFORCE ACCOUNT DESCRIBE ===');
  try {
    console.log('Creating temp workflow...');
    const workflow = await createTempWorkflow();
    workflowId = workflow.id;
    console.log(`Temp workflow created: ${workflowId}`);

    console.log('Activating workflow...');
    await activateWorkflow(workflowId);
    console.log('Workflow activated. Waiting 2s...');
    await sleep(2000);

    console.log('Triggering webhook...');
    const result = await triggerWebhook();

    // The result may be the raw SF describe output or wrapped
    let sfData = result;
    if (Array.isArray(result) && result.length > 0) {
      sfData = result[0];
    }
    if (sfData && sfData.json) {
      sfData = sfData.json;
    }

    console.log('\n--- RAW SF DESCRIBE (truncated top-level keys) ---');
    const topKeys = Object.keys(sfData);
    console.log('Top-level keys:', topKeys);

    // Try to find fields
    let fields = [];
    if (sfData.fields) {
      fields = sfData.fields;
    } else if (sfData.json && sfData.json.fields) {
      fields = sfData.json.fields;
    } else if (Array.isArray(sfData)) {
      // Maybe it's directly an array of fields
      fields = sfData;
    }

    console.log(`\nTotal fields in Account object: ${fields.length}`);

    // All fields summary
    console.log('\n--- ALL ACCOUNT FIELDS (name | label | type) ---');
    for (const f of fields) {
      console.log(`  ${(f.name || '').padEnd(45)} | ${(f.label || '').padEnd(45)} | ${f.type || ''}`);
    }

    // Filter for email-related fields
    const emailFields = filterEmailFields(fields);
    console.log(`\n--- EMAIL-RELATED FIELDS (keywords: ${EMAIL_KEYWORDS.join(', ')}) ---`);
    console.log(`Found ${emailFields.length} matching fields:`);
    for (const f of emailFields) {
      console.log(`\n  Name:    ${f.name}`);
      console.log(`  Label:   ${f.label}`);
      console.log(`  Type:    ${f.type}`);
      console.log(`  Length:  ${f.length}`);
      console.log(`  Unique:  ${f.unique}`);
      console.log(`  Custom:  ${f.custom}`);
      console.log(`  Updateable: ${f.updateable}`);
      if (f.picklistValues && f.picklistValues.length > 0) {
        console.log(`  Picklist values: ${f.picklistValues.map(p => p.value).join(', ')}`);
      }
    }

    // Print full raw output for reference
    console.log('\n--- FULL RAW SF DESCRIBE OUTPUT ---');
    console.log(JSON.stringify(sfData, null, 2));

  } catch (err) {
    console.error('Error in SF describe:', err.message);
  } finally {
    if (workflowId) {
      try {
        await deleteWorkflow(workflowId);
      } catch (e) {
        console.warn('Could not delete temp workflow:', e.message);
      }
    }
  }
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
