let currentPolizasLoaded = [];
let pendingCardTimers = [];
let currentFiles = [];
const MAX_FILES = 10;
const MAX_FILE_SIZE_MB = 10;

function validateFiles(files) {
    const arr = Array.from(files);
    if (arr.length > MAX_FILES) {
        showToast(`Máximo ${MAX_FILES} archivos permitidos.`, 'error');
        return false;
    }
    for (const file of arr) {
        if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
            showToast(`"${file.name}" supera el límite de ${MAX_FILE_SIZE_MB} MB.`, 'error');
            return false;
        }
    }
    return true;
}

function renderFilesDisplay() {
    const filesDisplay = document.getElementById('files-display');
    const fileInput = document.getElementById('form-adjunto');
    if (!filesDisplay) return;
    filesDisplay.innerHTML = '';
    currentFiles.forEach((file, index) => {
        const ext = file.name.split('.').pop().toUpperCase();
        const div = document.createElement('div');
        div.className = 'flex items-center gap-2 p-2 bg-white border border-gray-200 rounded text-xs font-medium text-slate-700 shadow-sm animate-fade-in-up';
        div.innerHTML = `
            <span class="text-brand-600 font-bold bg-brand-50 px-1.5 py-0.5 rounded shrink-0">${ext}</span>
            <span class="truncate flex-1">${file.name}</span>
            <button type="button" onclick="removeFile(${index})" class="shrink-0 text-slate-400 hover:text-rose-500 transition-colors" title="Quitar archivo">
                <svg class="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
            </button>`;
        filesDisplay.appendChild(div);
    });
    if (fileInput) {
        const dt = new DataTransfer();
        currentFiles.forEach(f => dt.items.add(f));
        fileInput.files = dt.files;
    }
}

function removeFile(index) {
    currentFiles.splice(index, 1);
    renderFilesDisplay();
}

function mergeFiles(existing, incoming) {
    const merged = [...existing];
    for (const file of incoming) {
        const isDuplicate = merged.some(f => f.name === file.name && f.size === file.size);
        if (!isDuplicate) merged.push(file);
    }
    return merged;
}

document.addEventListener('DOMContentLoaded', () => {
    const dropzone = document.getElementById('dropzone');
    const fileInput = document.getElementById('form-adjunto');
    const filesDisplay = document.getElementById('files-display');

    if (dropzone && fileInput && filesDisplay) {
        ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(ev =>
            dropzone.addEventListener(ev, e => { e.preventDefault(); e.stopPropagation(); }, false)
        );
        ['dragenter', 'dragover'].forEach(ev =>
            dropzone.addEventListener(ev, () => dropzone.classList.add('bg-brand-50', 'border-brand-300'), false)
        );
        ['dragleave', 'drop'].forEach(ev =>
            dropzone.addEventListener(ev, () => dropzone.classList.remove('bg-brand-50', 'border-brand-300'), false)
        );
        dropzone.addEventListener('drop', e => {
            const combined = mergeFiles(currentFiles, Array.from(e.dataTransfer.files));
            if (validateFiles(combined)) { currentFiles = combined; renderFilesDisplay(); }
        }, false);
        fileInput.addEventListener('change', () => {
            const combined = mergeFiles(currentFiles, Array.from(fileInput.files));
            if (validateFiles(combined)) { currentFiles = combined; renderFilesDisplay(); }
        }, false);
        document.addEventListener('click', function (e) {
            const btn = e.target.closest('.btn-copy');
            if (btn) copiarTextoIndividual(btn.dataset.copyValue || '', btn);
        });
    }
});

function showToast(message, type = 'success') {
    const toast = document.getElementById('toast-alert');
    const toastIcon = document.getElementById('toast-icon');
    const toastMessage = document.getElementById('toast-message');
    toast.className = `fixed bottom-6 right-1/2 translate-x-1/2 lg:right-6 lg:translate-x-0 transition-opacity duration-300 z-50 flex items-center gap-3 px-4 py-3 rounded-lg shadow-lg border font-medium text-sm w-[90%] sm:w-auto ${type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'}`;
    toastIcon.innerHTML = type === 'success'
        ? `<svg class="w-5 h-5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" /></svg>`
        : `<svg class="w-5 h-5 text-rose-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" /></svg>`;
    toastMessage.innerText = message;
    toast.classList.remove('opacity-0', 'pointer-events-none');
    toast.classList.add('opacity-100');
    setTimeout(() => {
        toast.classList.remove('opacity-100');
        toast.classList.add('opacity-0', 'pointer-events-none');
    }, 4500);
}

function volverVistaPrincipal() {
    document.getElementById('vista-formulario-reclamo').classList.add('hidden');
    document.getElementById('vista-error').classList.add('hidden');
    document.getElementById('vista-exito').classList.add('hidden');
    document.getElementById('vista-principal').classList.remove('hidden');
}

function iniciarReclamo(idDetalle, pacienteNombre, certificadoPaciente, dependienteId = '') {
    const poliza = currentPolizasLoaded.find(p => p.detalle_id === idDetalle);
    if (!poliza) return;

    document.getElementById('form-poliza-display').innerText = poliza.numero_poliza + ' - ' + pacienteNombre;
    document.getElementById('formReclamo').reset();
    document.getElementById('form-poliza').value = poliza.numero_poliza;
    document.getElementById('form-certificado').value = certificadoPaciente || poliza.certificado || '';
    document.getElementById('form-empresa').value = poliza.cliente_principal || '';
    document.getElementById('form-titular').value = poliza.nombre_titular || '';
    document.getElementById('form-identidad').value = poliza.identidad || '';
    document.getElementById('form-iddetalle').value = idDetalle || '';
    document.getElementById('form-dependienteid').value = dependienteId || '';
    document.getElementById('form-paciente').value = pacienteNombre;
    currentFiles = [];
    renderFilesDisplay();
    document.getElementById('vista-principal').classList.add('hidden');
    document.getElementById('vista-formulario-reclamo').classList.remove('hidden');
}

async function enviarReclamo(e) {
    e.preventDefault();
    const btnSubmit = document.getElementById('btnEnviarReclamo');

    if (!btnSubmit.dataset.confirming) {
        btnSubmit.dataset.confirming = '1';
        btnSubmit.innerHTML = 'Confirmar envío — clic de nuevo';
        btnSubmit.classList.add('bg-amber-500', 'hover:bg-amber-600');
        btnSubmit.classList.remove('bg-brand-600', 'hover:bg-brand-700');
        setTimeout(() => {
            if (btnSubmit.dataset.confirming) {
                delete btnSubmit.dataset.confirming;
                btnSubmit.innerHTML = 'Enviar Reclamo a Aseguradora';
                btnSubmit.classList.remove('bg-amber-500', 'hover:bg-amber-600');
                btnSubmit.classList.add('bg-brand-600', 'hover:bg-brand-700');
            }
        }, 10000);
        return;
    }
    delete btnSubmit.dataset.confirming;
    btnSubmit.classList.remove('bg-amber-500', 'hover:bg-amber-600');
    btnSubmit.classList.add('bg-brand-600', 'hover:bg-brand-700');
    btnSubmit.innerHTML = 'Enviar Reclamo a Aseguradora';

    const form = document.getElementById('formReclamo');
    const formData = new FormData(form);
    const originalHtml = btnSubmit.innerHTML;
    btnSubmit.disabled = true;
    btnSubmit.innerHTML = `Comprobando y Subiendo...`;

    const controller = new AbortController();
    const fetchTimeout = setTimeout(() => controller.abort(), 30000);

    try {
        const response = await fetch('https://webhook.mplasesores.com/webhook/reclamo-gastos-medicos', {
            method: 'POST', body: formData, signal: controller.signal
        });
        clearTimeout(fetchTimeout);

        const rawResult = await response.text();
        let jsonResult;
        try { jsonResult = JSON.parse(rawResult); } catch (_) { }

        if (response.ok) {
            document.getElementById('vista-formulario-reclamo').classList.add('hidden');
            document.getElementById('vista-exito').classList.remove('hidden');

            const pacienteInfo = formData.get('paciente');
            const valReclamado = formData.get('total');
            const caseNumber = jsonResult?.case_number || jsonResult?.CaseNumber || jsonResult?.numero_caso || null;

            let montoFormateado = 'N/A';
            try { montoFormateado = `L. ${parseFloat(valReclamado || 0).toLocaleString('en-US', { minimumFractionDigits: 2 })}`; } catch (_) { }

            const resumenParts = [];
            if (caseNumber) resumenParts.push(`Caso #${caseNumber}`);
            resumenParts.push(`Reclamo de L. ${parseFloat(valReclamado).toLocaleString('en-US', { minimumFractionDigits: 2 })} enviado para ${pacienteInfo}.`);
            document.getElementById('exito-resumen').innerText = resumenParts.join(' — ');

            const titularNombre = document.getElementById('form-titular').value || 'N/A';
            const esDependiente = pacienteInfo && titularNombre && pacienteInfo !== titularNombre;

            const seccionPoliza = [
                { label: 'No. de Póliza', value: document.getElementById('form-poliza').value || 'N/A' },
                { label: 'Inciso / Certificado', value: document.getElementById('form-certificado').value || 'N/A' },
                { label: 'Titular de la Póliza', value: titularNombre },
                { label: 'No. de Identidad', value: document.getElementById('form-identidad').value || 'N/A' },
            ];
            const seccionReclamo = [
                { label: 'Paciente Reclamante', value: pacienteInfo || 'N/A', badge: esDependiente ? 'Dependiente' : 'Titular' },
                { label: 'Diagnóstico', value: document.getElementById('form-diagnostico').value || 'N/A' },
                { label: 'Monto Total Reclamado', value: montoFormateado, highlight: true },
            ];
            if (caseNumber) seccionReclamo.unshift({ label: 'No. de Caso', value: caseNumber });

            const contenedorDatos = document.getElementById('datos-reclamo-lista');
            if (contenedorDatos) {
                contenedorDatos.innerHTML = '';
                contenedorDatos.innerHTML += `
                    <div class="flex items-center gap-2 mb-1">
                        <svg class="w-4 h-4 text-brand-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                        <span class="text-xs font-bold text-slate-500 uppercase tracking-wider">Datos de la Póliza</span>
                    </div>`;
                const polizaGrid = document.createElement('div');
                polizaGrid.className = 'grid grid-cols-1 sm:grid-cols-2 gap-2 mb-5';
                seccionPoliza.forEach(c => { polizaGrid.innerHTML += buildCampoCard(c); });
                contenedorDatos.appendChild(polizaGrid);
                contenedorDatos.innerHTML += `
                    <div class="flex items-center gap-2 mb-1 pt-4 border-t border-gray-200">
                        <svg class="w-4 h-4 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-3 7h3m-3 4h3m-6-4h.01M9 16h.01" /></svg>
                        <span class="text-xs font-bold text-slate-500 uppercase tracking-wider">Datos del Reclamo</span>
                    </div>`;
                const reclamoContainer = document.createElement('div');
                reclamoContainer.className = 'space-y-2';
                seccionReclamo.forEach(c => { reclamoContainer.innerHTML += buildCampoCard(c); });
                contenedorDatos.appendChild(reclamoContainer);
            }
            form.reset();
        } else {
            document.getElementById('vista-formulario-reclamo').classList.add('hidden');
            document.getElementById('vista-error').classList.remove('hidden');
            const errorList = document.getElementById('error-list');
            errorList.innerHTML = '';
            if (jsonResult?.message) errorList.innerHTML += `<li>${jsonResult.message}</li>`;
            else if (jsonResult?.error) errorList.innerHTML += `<li>${jsonResult.error}</li>`;
            else errorList.innerHTML += `<li>Error al procesar la solicitud en el servidor.</li>`;
        }
    } catch (error) {
        clearTimeout(fetchTimeout);
        document.getElementById('vista-formulario-reclamo').classList.add('hidden');
        document.getElementById('vista-error').classList.remove('hidden');
        document.getElementById('error-list').innerHTML = error.name === 'AbortError'
            ? `<li>La solicitud tardó demasiado tiempo. Por favor intenta de nuevo.</li>`
            : `<li>Error de conectividad de red.</li>`;
    } finally {
        btnSubmit.disabled = false;
        btnSubmit.innerHTML = originalHtml;
    }
}

function copiarTextoIndividual(texto, btn) {
    navigator.clipboard.writeText(texto).then(() => {
        const span = btn.querySelector('span');
        const icono = btn.querySelector('svg');
        const textoOriginal = span.innerText;
        span.innerText = 'Copiado!';
        btn.classList.add('bg-emerald-50', 'text-emerald-700', 'border-emerald-200');
        btn.classList.remove('text-brand-600', 'hover:bg-brand-50', 'border-transparent');
        icono.innerHTML = `<path stroke-linecap="round" stroke-linejoin="round" d="M5 13l4 4L19 7" />`;
        setTimeout(() => {
            span.innerText = textoOriginal;
            btn.classList.remove('bg-emerald-50', 'text-emerald-700', 'border-emerald-200');
            btn.classList.add('text-brand-600', 'hover:bg-brand-50', 'border-transparent');
            icono.innerHTML = `<path stroke-linecap="round" stroke-linejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />`;
        }, 2000);
    }).catch(() => showToast("Error al copiar dato", "error"));
}

function volverDesdeExito() { enviarOtroReclamo(); }

function enviarOtroReclamo() {
    document.getElementById('vista-exito').classList.add('hidden');
    document.getElementById('vista-principal').classList.remove('hidden');
    setTimeout(() => {
        const resultados = document.getElementById('resultados');
        if (resultados && resultados.children.length > 0)
            resultados.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
}

function nuevaConsulta() {
    currentPolizasLoaded = [];
    document.getElementById('resultados').innerHTML = '';
    document.getElementById('identidad').value = '';
    document.getElementById('vista-exito').classList.add('hidden');
    document.getElementById('vista-principal').classList.remove('hidden');
    document.getElementById('identidad').focus();
}

function toggleReclamos(detalleId) {
    const container = document.getElementById('reclamos-' + detalleId);
    const chevron = document.getElementById('chevron-' + detalleId);
    if (!container) return;
    const isHidden = container.classList.toggle('hidden');
    if (chevron) chevron.style.transform = isHidden ? '' : 'rotate(180deg)';
}

// Expandir sección Grupo Asegurado en pólizas no vigentes
function togglePolizaInfo(detalleId) {
    const info = document.getElementById('poliza-info-' + detalleId);
    const chevron = document.getElementById('chevron-info-' + detalleId);
    if (!info) return;
    const isHidden = info.classList.toggle('hidden');
    if (chevron) chevron.style.transform = isHidden ? '' : 'rotate(180deg)';
}

// Mostrar reclamos adicionales (paginación #19)
function verMasReclamos(detalleId) {
    ['reclamos-extra-mobile-' + detalleId, 'reclamos-extra-table-' + detalleId].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.remove('hidden');
    });
    const btn = document.getElementById('vermas-btn-' + detalleId);
    if (btn) btn.classList.add('hidden');
}

function toggleDetalle(numeroReclamo) {
    const fila = document.getElementById('detalle-' + numeroReclamo);
    if (fila) fila.classList.toggle('hidden');
}

const inputIdentidad = document.getElementById('identidad');

inputIdentidad.addEventListener('input', function () {
    const digits = this.value.replace(/\D/g, '').slice(0, 13);
    let formatted = digits.slice(0, 4);
    if (digits.length > 4) formatted += '-' + digits.slice(4, 8);
    if (digits.length > 8) formatted += '-' + digits.slice(8, 13);
    this.value = formatted;
});

document.getElementById('searchForm').addEventListener('submit', async function (e) {
    e.preventDefault();

    const btnBuscar = document.getElementById('btnBuscar');
    const originalContent = btnBuscar.innerHTML;
    const identidadValue = inputIdentidad.value.trim();

    if (!identidadValue) {
        showToast("Por favor ingresa tu número de identidad", "error");
        inputIdentidad.focus();
        return;
    }
    if (!/^\d{4}-\d{4}-\d{5}$/.test(identidadValue)) {
        showToast("Formato inválido. Ejemplo: 0801-1990-12345", "error");
        inputIdentidad.focus();
        return;
    }

    pendingCardTimers.forEach(t => clearTimeout(t));
    pendingCardTimers = [];

    const resContainer = document.getElementById('resultados');
    const loading = document.getElementById('loading');
    resContainer.innerHTML = '';
    loading.classList.remove('hidden');
    loading.classList.add('flex');
    loading.classList.remove('opacity-0');
    btnBuscar.disabled = true;
    btnBuscar.innerHTML = `Consultando...`;

    const searchController = new AbortController();
    const searchTimeout = setTimeout(() => searchController.abort(), 30000);

    try {
        const response = await fetch('https://webhook.mplasesores.com/webhook/consultar-polizas', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identidad: identidadValue }),
            signal: searchController.signal
        });
        clearTimeout(searchTimeout);

        const data = await response.json();
        loading.classList.add('opacity-0');
        setTimeout(() => { loading.classList.add('hidden'); loading.classList.remove('flex'); }, 300);
        btnBuscar.disabled = false;
        btnBuscar.innerHTML = originalContent;

        if (!Array.isArray(data) || data.length === 0 || data[0]?.mensaje) {
            let errMessage = 'No se encontraron pólizas de Gastos Médicos Individuales para esta identidad.';
            if (!Array.isArray(data)) errMessage = data.message || 'Error al conectar con la base de datos de pólizas.';
            else if (data[0]?.mensaje) errMessage = data[0].mensaje;
            showError(errMessage);
            return;
        }

        currentPolizasLoaded = data;
        data.sort((a, b) => {
            if (a.permite_reclamo !== b.permite_reclamo) return a.permite_reclamo ? -1 : 1;
            return new Date(b.vencimiento) - new Date(a.vencimiento);
        });

        data.forEach((poliza, index) => {
            const t = setTimeout(() => {
                const estadoColor = getEstadoColor(poliza.estado);
                const esVigente = poliza.permite_reclamo === true;
                const esGMI = (poliza.ramo || '').toLowerCase().includes('médico') || (poliza.ramo || '').toLowerCase().includes('medico') || (poliza.ramo || '').toLowerCase().includes('salud');

                // ── Cobertura (#18) ──────────────────────────────────────────
                const coberturaHtml = (poliza.suma_asegurada || poliza.deducible) ? `
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                        ${poliza.suma_asegurada ? `
                        <div class="border border-brand-100 bg-brand-50/40 rounded-lg p-3">
                            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Suma Asegurada</p>
                            <p class="text-sm font-semibold text-slate-800">L. ${parseFloat(poliza.suma_asegurada).toLocaleString('en-US', { minimumFractionDigits: 2 })}</p>
                        </div>` : ''}
                        ${poliza.deducible ? `
                        <div class="border border-gray-200 rounded-lg p-3">
                            <p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Deducible</p>
                            <p class="text-sm font-semibold text-slate-800">${poliza.deducible}</p>
                        </div>` : ''}
                    </div>` : '';

                // ── Grupo Asegurado content ───────────────────────────────────
                const titularBtn = esVigente
                    ? `<button onclick="iniciarReclamo('${poliza.detalle_id.replace(/'/g, "\\'")}', '${poliza.nombre_titular.replace(/'/g, "\\'")}', '${(poliza.certificado || '').replace(/'/g, "\\'")}', '')" class="bg-brand-600 text-white hover:bg-brand-700 px-4 py-2 rounded-md text-xs font-medium transition-colors mt-3 sm:mt-0 shadow-sm whitespace-nowrap">Reclamar Titular</button>`
                    : `<span class="text-xs text-gray-400 font-medium italic mt-2 sm:mt-0">No disponible</span>`;

                const dependientesHtml = (poliza.dependientes || []).map(dep => {
                    const depBtn = esVigente
                        ? `<button onclick="iniciarReclamo('${poliza.detalle_id.replace(/'/g, "\\'")}', '${dep.nombre.replace(/'/g, "\\'")}', '${(dep.certificado || '').replace(/'/g, "\\'")}', '${(dep.id || '').replace(/'/g, "\\'")}')" class="bg-white border border-brand-600 text-brand-700 hover:bg-brand-50 px-4 py-2 rounded-md text-xs font-medium transition-colors mt-3 sm:mt-0 shadow-sm whitespace-nowrap">Reclamar Dependiente</button>`
                        : `<span class="text-xs text-gray-400 font-medium italic mt-2 sm:mt-0">No disponible</span>`;
                    return `
                        <div class="flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-lg border border-gray-200 hover:border-gray-300 transition-colors">
                            <div>
                                <div class="flex items-center gap-2">
                                    <span class="w-2 h-2 rounded-full ${dep.estatus === 'Vigente' ? 'bg-emerald-500' : 'bg-rose-500'}"></span>
                                    <span class="text-sm font-medium text-slate-700">${dep.nombre} <span class="text-slate-500 text-xs ml-1">(${dep.parentesco || 'Dependiente'})</span></span>
                                </div>
                                <div class="text-xs font-medium text-slate-600 mt-1 ml-4">Inciso: ${dep.certificado || 'N/A'}</div>
                            </div>
                            ${depBtn}
                        </div>`;
                }).join('');

                const grupoContent = `
                    ${!esVigente ? `
                    <div class="flex items-center gap-2 bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium px-3 py-2 rounded-lg mb-3">
                        <svg class="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>
                        Póliza no vigente. No es posible enviar reclamos.
                    </div>` : `<p class="text-xs text-slate-500 mb-3">Selecciona al paciente para iniciar su reclamo:</p>`}
                    <div class="space-y-2">
                        <div class="flex flex-col sm:flex-row sm:items-center justify-between p-3 rounded-lg border border-gray-200 bg-gray-50">
                            <div>
                                <span class="text-sm font-semibold text-slate-800">${poliza.nombre_titular} <span class="text-slate-500 font-normal text-xs ml-1">(Titular)</span></span>
                                <div class="text-xs font-medium text-slate-600 mt-1">Inciso: ${poliza.certificado || 'N/A'}</div>
                            </div>
                            ${titularBtn}
                        </div>
                        ${dependientesHtml}
                    </div>`;

                // Pólizas no vigentes: Grupo Asegurado colapsado por defecto
                const grupoSection = !esVigente ? `
                    <div class="border-t border-gray-100 pt-5">
                        <button type="button" onclick="togglePolizaInfo('${poliza.detalle_id}')"
                            class="w-full flex items-center justify-between py-1 text-left group">
                            <h3 class="text-sm font-semibold text-slate-700 group-hover:text-slate-900 transition-colors">Grupo Asegurado</h3>
                            <svg id="chevron-info-${poliza.detalle_id}" class="w-4 h-4 text-slate-400 transition-transform duration-200" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                                <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                            </svg>
                        </button>
                        <div id="poliza-info-${poliza.detalle_id}" class="hidden mt-3">
                            ${grupoContent}
                        </div>
                    </div>` : `
                    <div class="border-t border-gray-100 pt-5">
                        <h3 class="text-sm font-semibold text-slate-800 mb-3">Grupo Asegurado</h3>
                        ${grupoContent}
                    </div>`;

                // ── Reclamos con paginación (#19) ─────────────────────────────
                let reclamosHtml = '';
                if (!poliza.reclamos || poliza.reclamos.length === 0) {
                    reclamosHtml = `
                        <div class="border-t border-gray-200 px-6 py-5 bg-gray-50 flex items-center gap-2 text-sm text-slate-500">
                            <svg class="w-4 h-4 shrink-0 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" /></svg>
                            Sin reclamos previos registrados para esta póliza.
                        </div>`;
                } else {
                    const PAGE_SIZE = 10;
                    const reclamosData = poliza.reclamos.map(r => {
                        let nombreRealPaciente;
                        let esDependienteR = false;
                        let parentescoDep = '';
                        const tipoSF = (r.tipo_asegurado || '').toLowerCase();

                        if (tipoSF.includes('dependiente') || tipoSF.includes('familiar')) {
                            esDependienteR = true;
                            nombreRealPaciente = r.nombre_dependiente || r.nombre_paciente || r.asegurado || 'N/A';
                            const depMatch = (poliza.dependientes || []).find(d => d.nombre === nombreRealPaciente || d.id === r.asegurado);
                            parentescoDep = depMatch?.parentesco || 'Dependiente';
                        } else if (r.nombre_paciente && r.nombre_paciente !== 'N/D') {
                            nombreRealPaciente = r.nombre_paciente;
                        } else {
                            const depMatch = (poliza.dependientes || []).find(d => d.id === r.asegurado || d.nombre === r.asegurado);
                            if (depMatch) {
                                nombreRealPaciente = depMatch.nombre;
                                esDependienteR = true;
                                parentescoDep = depMatch.parentesco || 'Dependiente';
                            } else {
                                nombreRealPaciente = poliza.nombre_titular || poliza.cliente_principal || 'N/A';
                            }
                        }

                        const etiquetaPaciente = esDependienteR
                            ? `${nombreRealPaciente} <span class="text-[10px] font-semibold text-indigo-600 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded ml-1">${parentescoDep}</span>`
                            : `${nombreRealPaciente} <span class="text-[10px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-100 px-1.5 py-0.5 rounded ml-1">Titular</span>`;

                        const estadoColorR = getReclamoEstadoColor(r.estado);
                        const isClosed = r.estado === 'Cerrado' || r.estado === 'Pagado'
                            || estadoColorR.includes('emerald') || estadoColorR.includes('blue') || estadoColorR.includes('rose');

                        const montoReclamado = parseFloat(r.monto || r.valor_reclamado || 0);
                        const montoPagado = parseFloat(r.importe_pago || 0);
                        const deducibleCoaseguro = parseFloat(r.deducible || 0) + parseFloat(r.coaseguro || 0);

                        let detalleHtml = '';
                        let accionHtml = '<span class="text-xs text-gray-400 font-medium whitespace-nowrap">Pendiente</span>';
                        if (esGMI && isClosed) {
                            detalleHtml = `<tr id="detalle-${r.numero}" class="bg-gray-50 border-b border-gray-200 hidden"><td colspan="7" class="px-5 py-4"><div class="grid grid-cols-1 md:grid-cols-3 gap-6 text-xs max-w-3xl mx-auto"><div class="bg-white p-3 rounded border border-gray-100"><span class="block text-slate-500 mb-1 uppercase text-[10px] tracking-wide font-bold">Valor Presentado</span><span class="text-slate-800 font-semibold">${r.valor_reclamado ? 'L. ' + parseFloat(r.valor_reclamado).toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'N/A'}</span></div><div class="bg-white p-3 rounded border border-gray-100"><span class="block text-slate-500 mb-1 uppercase text-[10px] tracking-wide font-bold">Suma Pagada Oficial</span><span class="text-emerald-700 font-black">${r.importe_pago ? 'L. ' + parseFloat(r.importe_pago).toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'N/A'}</span></div><div class="bg-white p-3 rounded border border-gray-100"><span class="block text-slate-500 mb-1 uppercase text-[10px] tracking-wide font-bold">Deducible / Coaseguro</span><span class="text-slate-700 font-semibold">L. ${deducibleCoaseguro.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span></div></div></td></tr>`;
                            accionHtml = `<button onclick="toggleDetalle(&quot;${r.numero}&quot;)" class="text-xs font-semibold text-brand-600 hover:text-brand-800 underline underline-offset-2 transition-colors">Ver Detalles</button>`;
                        }

                        return { r, etiquetaPaciente, isClosed, montoReclamado, montoPagado, deducibleCoaseguro, detalleHtml, accionHtml };
                    });

                    const visibles = reclamosData.slice(0, PAGE_SIZE);
                    const extras = reclamosData.slice(PAGE_SIZE);

                    const buildMobileCard = ({ r, etiquetaPaciente, isClosed, montoReclamado, montoPagado, deducibleCoaseguro }) => `
                        <div class="p-4 space-y-2 border-b border-gray-100 last:border-0 bg-white">
                            <div class="flex items-center justify-between gap-2 flex-wrap">
                                <span class="font-semibold text-brand-600 text-sm">${r.numero}</span>
                                <span class="inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold tracking-wide ${getReclamoEstadoColor(r.estado)}">${r.estado || 'Activo'}</span>
                            </div>
                            <div class="text-sm text-slate-800">${etiquetaPaciente}</div>
                            <div class="text-xs text-slate-500">${r.diagnostico || 'N/A'}</div>
                            <div class="grid grid-cols-2 gap-3 text-xs pt-1">
                                <div>
                                    <span class="text-slate-400 uppercase tracking-wide text-[10px] block font-bold">Reclamado</span>
                                    <span class="font-semibold text-slate-800">L. ${montoReclamado.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                                </div>
                                <div class="text-right">
                                    <span class="text-slate-400 uppercase tracking-wide text-[10px] block font-bold">Pagado Cía</span>
                                    <span class="font-bold text-emerald-600">L. ${montoPagado.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                                </div>
                                ${isClosed && esGMI ? `
                                <div>
                                    <span class="text-slate-400 uppercase tracking-wide text-[10px] block font-bold">Val. Presentado</span>
                                    <span class="font-medium text-slate-700">${r.valor_reclamado ? 'L. ' + parseFloat(r.valor_reclamado).toLocaleString('en-US', { minimumFractionDigits: 2 }) : 'N/A'}</span>
                                </div>
                                <div class="text-right">
                                    <span class="text-slate-400 uppercase tracking-wide text-[10px] block font-bold">Deducible+Coas.</span>
                                    <span class="font-medium text-slate-700">L. ${deducibleCoaseguro.toLocaleString('en-US', { minimumFractionDigits: 2 })}</span>
                                </div>` : ''}
                            </div>
                        </div>`;

                    const buildTableRow = ({ r, etiquetaPaciente, montoReclamado, montoPagado, detalleHtml, accionHtml }) => `
                        <tr class="hover:bg-gray-50 transition-colors">
                            <td class="px-5 py-3 font-medium text-brand-600">${r.numero}</td>
                            <td class="px-5 py-3 text-slate-800">${etiquetaPaciente}</td>
                            <td class="px-5 py-3 text-slate-700 font-medium truncate max-w-[150px]" title="${r.diagnostico || 'N/A'}">${r.diagnostico || 'N/A'}</td>
                            <td class="px-5 py-3">
                                <span class="inline-flex items-center px-2 py-0.5 rounded border text-[11px] font-semibold tracking-wide ${getReclamoEstadoColor(r.estado)}">${r.estado || 'Activo'}</span>
                            </td>
                            <td class="px-5 py-3 text-right font-medium text-slate-700">L. ${montoReclamado.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                            <td class="px-5 py-3 text-right font-semibold text-emerald-600">L. ${montoPagado.toLocaleString('en-US', { minimumFractionDigits: 2 })}</td>
                            <td class="px-5 py-3 text-center">${accionHtml}</td>
                        </tr>${detalleHtml}`;

                    const extraBtnHtml = extras.length > 0 ? `
                        <div id="vermas-btn-${poliza.detalle_id}" class="px-5 py-3 text-center border-t border-gray-100 bg-gray-50">
                            <button onclick="verMasReclamos('${poliza.detalle_id}')"
                                class="text-sm font-medium text-brand-600 hover:text-brand-800 transition-colors">
                                Ver ${extras.length} reclamo${extras.length !== 1 ? 's' : ''} anterior${extras.length !== 1 ? 'es' : ''}
                            </button>
                        </div>` : '';

                    reclamosHtml = `
                        <div class="border-t border-gray-200 bg-gray-50">
                            <button type="button" onclick="toggleReclamos('${poliza.detalle_id}')"
                                class="w-full px-6 py-4 flex items-center justify-between hover:bg-gray-100 transition-colors text-left">
                                <div class="flex items-center gap-2">
                                    <h3 class="text-sm font-semibold text-slate-800">Historial de Reclamos</h3>
                                    <span class="text-xs font-semibold text-brand-600 bg-brand-50 border border-brand-100 px-2 py-0.5 rounded-full">${poliza.reclamos.length}</span>
                                </div>
                                <svg id="chevron-${poliza.detalle_id}" class="w-4 h-4 text-slate-400 transition-transform duration-200" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                                    <path stroke-linecap="round" stroke-linejoin="round" d="M19 9l-7 7-7-7" />
                                </svg>
                            </button>
                            <div id="reclamos-${poliza.detalle_id}" class="hidden border-t border-gray-200">
                                <!-- Mobile -->
                                <div class="md:hidden">
                                    <div class="divide-y divide-gray-100">${visibles.map(buildMobileCard).join('')}</div>
                                    ${extras.length > 0 ? `<div id="reclamos-extra-mobile-${poliza.detalle_id}" class="hidden divide-y divide-gray-100">${extras.map(buildMobileCard).join('')}</div>` : ''}
                                </div>
                                <!-- Desktop -->
                                <div class="hidden md:block overflow-x-auto bg-white">
                                    <table class="w-full text-left text-sm text-slate-600">
                                        <thead class="bg-gray-50 text-xs text-slate-500 font-medium border-b border-gray-200">
                                            <tr>
                                                <th class="px-5 py-3">Req. #</th>
                                                <th class="px-5 py-3">Paciente</th>
                                                <th class="px-5 py-3">Diagnóstico</th>
                                                <th class="px-5 py-3">Estado</th>
                                                <th class="px-5 py-3 text-right">Reclamado</th>
                                                <th class="px-5 py-3 text-right">Pagado Cía</th>
                                                <th class="px-5 py-3 text-center">Acción</th>
                                            </tr>
                                        </thead>
                                        <tbody class="divide-y divide-gray-100">${visibles.map(buildTableRow).join('')}</tbody>
                                        ${extras.length > 0 ? `<tbody id="reclamos-extra-table-${poliza.detalle_id}" class="hidden divide-y divide-gray-100">${extras.map(buildTableRow).join('')}</tbody>` : ''}
                                    </table>
                                </div>
                                ${extraBtnHtml}
                            </div>
                        </div>`;
                }

                // ── Card final ────────────────────────────────────────────────
                const card = document.createElement('div');
                card.className = "bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden mb-6 animate-fade-in-up";
                card.innerHTML = `
                    <div class="p-6 sm:p-8">
                        <div class="flex-1 w-full space-y-5">
                            <div class="flex flex-wrap items-center gap-3">
                                <span class="inline-flex items-center px-2.5 py-1 rounded text-xs font-medium ${estadoColor.badge}">${poliza.estado || 'Indefinido'}</span>
                                <span class="text-xs font-medium text-gray-500 uppercase tracking-wide bg-gray-100 px-2 py-1 rounded">Ramo: ${poliza.ramo || 'S/D'}</span>
                            </div>
                            <div>
                                <p class="text-sm font-medium text-slate-500 mb-1">Aseguradora</p>
                                <p class="text-lg font-semibold text-slate-900">${poliza.aseguradora}</p>
                                <h2 class="text-2xl font-bold text-slate-900 mt-1">Póliza #${poliza.poliza_maestra && poliza.poliza_maestra !== 'N/A' ? poliza.poliza_maestra : poliza.numero_poliza}</h2>
                            </div>
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div class="border border-gray-200 rounded-lg p-3">
                                    <p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Cliente</p>
                                    <p class="text-sm font-semibold text-slate-800">${poliza.cliente_principal || poliza.numero_poliza}</p>
                                </div>
                                <div class="border border-gray-200 rounded-lg p-3">
                                    <p class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Vigencia</p>
                                    <p class="text-sm font-semibold text-slate-800">${formatFecha(poliza.vigencia_desde)} <span class="text-slate-400 font-normal">→</span> ${formatFecha(poliza.vencimiento)}</p>
                                </div>
                            </div>
                            ${coberturaHtml}
                            ${grupoSection}
                        </div>
                    </div>
                    ${reclamosHtml}`;

                resContainer.appendChild(card);
            }, 100 + (index * 100));
            pendingCardTimers.push(t);
        });

    } catch (error) {
        clearTimeout(searchTimeout);
        loading.classList.add('opacity-0');
        setTimeout(() => { loading.classList.add('hidden'); loading.classList.remove('flex'); }, 300);
        btnBuscar.disabled = false;
        btnBuscar.innerHTML = originalContent;
        if (error.name === 'AbortError') showError("La consulta tardó demasiado tiempo. Por favor intenta de nuevo.");
        else showError("No se pudo conectar con el servidor. Intenta de nuevo más tarde.");
    }
});

function showError(message) {
    document.getElementById('resultados').innerHTML = `
        <div class="w-full bg-rose-50 border border-rose-200 p-6 rounded-xl flex items-start gap-4 text-left">
            <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6 text-rose-600 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                <path stroke-linecap="round" stroke-linejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <div>
                <h3 class="text-rose-900 font-semibold mb-1">Error de Consulta</h3>
                <p class="text-rose-700 text-sm">${message}</p>
            </div>
        </div>`;
}

function getEstadoColor(estado) {
    const s = (estado || '').toLowerCase();
    if (s.includes('vigente') || s.includes('activ') || s.includes('al día'))
        return { badge: 'bg-emerald-100 text-emerald-800 border border-emerald-200' };
    if (s.includes('vencid') || s.includes('cancelad') || s.includes('inactiv'))
        return { badge: 'bg-rose-100 text-rose-800 border border-rose-200' };
    if (s.includes('pendiente') || s.includes('mora'))
        return { badge: 'bg-amber-100 text-amber-800 border border-amber-200' };
    return { badge: 'bg-gray-100 text-gray-800 border border-gray-200' };
}

function getReclamoEstadoColor(estado) {
    const s = (estado || '').toLowerCase();
    if (s.includes('finiquitado') || s.includes('cerrado') || s.includes('pagado'))
        return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    if (s.includes('devolucion') || s.includes('devolución'))
        return 'bg-blue-100 text-blue-800 border-blue-200';
    if (s.includes('rechazado'))
        return 'bg-rose-100 text-rose-800 border-rose-200';
    return 'bg-amber-100 text-amber-800 border-amber-200';
}

function formatFecha(fechaString) {
    if (!fechaString) return 'N/A';
    try {
        const parts = fechaString.split('-');
        if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
        const date = new Date(fechaString);
        if (!isNaN(date.getTime())) return date.toLocaleDateString('es-HN', { day: '2-digit', month: '2-digit', year: 'numeric' });
    } catch (_) { }
    return fechaString;
}

function buildCampoCard(campo) {
    const valorAttr = (campo.value || '').replace(/"/g, '&quot;');
    const badgeHtml = campo.badge
        ? ` <span class="text-[10px] font-semibold ${campo.badge === 'Dependiente' ? 'text-indigo-600 bg-indigo-50 border-indigo-100' : 'text-emerald-700 bg-emerald-50 border-emerald-100'} border px-1.5 py-0.5 rounded ml-1">${campo.badge}</span>`
        : '';
    const valorClass = campo.highlight ? 'text-base font-black text-emerald-700' : 'text-sm font-semibold text-slate-800';
    return `
        <div class="flex flex-col sm:flex-row sm:justify-between sm:items-center bg-white p-3 rounded border border-gray-100 shadow-sm gap-2">
            <div class="flex flex-col">
                <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-0.5">${campo.label}</span>
                <span class="${valorClass} break-all">${campo.value}${badgeHtml}</span>
            </div>
            <button type="button" data-copy-value="${valorAttr}" class="btn-copy text-brand-600 hover:text-brand-700 hover:bg-brand-50 px-3 py-1.5 rounded transition-colors flex items-center justify-center gap-1.5 text-xs font-medium border border-transparent w-full sm:w-auto shrink-0 select-none group" title="Copiar ${campo.label}">
                <svg class="w-3.5 h-3.5 group-hover:scale-110 transition-transform" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2">
                    <path stroke-linecap="round" stroke-linejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                <span>Copiar</span>
            </button>
        </div>`;
}
