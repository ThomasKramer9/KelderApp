const state = {
  inventoryId: null,
  items: [],
  eventSource: null,
  scanning: false,
  scanPaused: false,
  barcodeDetector: null,
  videoStream: null,
  scanLoopId: null,
  currentScan: null,
  scanElements: null,
  inventoryList: null,
  inventoryFeedback: null,
};

const API_BASE = '';

window.addEventListener('DOMContentLoaded', () => {
  renderInventorySelector();
});

function renderInventorySelector(message) {
  stopScanner();
  closeStream();
  state.scanElements = null;
  state.inventoryList = null;
  state.inventoryFeedback = null;

  const app = document.getElementById('app');
  app.innerHTML = '';
  const template = document.getElementById('inventory-selector-template');
  const view = template.content.firstElementChild.cloneNode(true);
  const result = view.querySelector('.inventory-result');

  if (message) {
    result.textContent = message;
    result.hidden = false;
  }

  view.querySelector('[data-action="join"]').addEventListener('click', async () => {
    const input = view.querySelector('#inventory-id-input');
    const id = input.value.trim().toUpperCase();
    if (!id) {
      showResult(result, 'Vul een voorraad-ID in om verder te gaan.');
      return;
    }
    try {
      const items = await fetchItems(id);
      enterInventory(id, items);
    } catch (error) {
      showResult(result, error.message || 'Voorraad niet gevonden.');
    }
  });

  view.querySelector('[data-action="create"]').addEventListener('click', async () => {
    try {
      const id = await createInventory();
      const items = await fetchItems(id);
      showResult(result, `Nieuwe voorraad aangemaakt: ${id}`);
      enterInventory(id, items);
    } catch (error) {
      showResult(result, error.message || 'Kon geen nieuwe voorraad maken.');
    }
  });

  const appFragment = document.createDocumentFragment();
  appFragment.appendChild(view);
  app.appendChild(appFragment);
}

function showResult(element, message) {
  element.textContent = message;
  element.hidden = false;
}

async function enterInventory(id, items) {
  state.inventoryId = id.toUpperCase();
  state.items = items;
  renderMainApp();
  openStream();
}

function renderMainApp() {
  const app = document.getElementById('app');
  app.innerHTML = '';
  const template = document.getElementById('app-template');
  const view = template.content.firstElementChild.cloneNode(true);
  const inventoryIdDisplay = view.querySelector('[data-inventory-id]');
  inventoryIdDisplay.textContent = state.inventoryId;

  const scanTab = view.querySelector('#scan-tab');
  const inventoryTab = view.querySelector('#inventory-tab');
  renderScanTab(scanTab);
  renderInventoryTab(inventoryTab);

  const tabs = view.querySelectorAll('.tab');
  tabs.forEach((tabButton) => {
    tabButton.addEventListener('click', () => {
      tabs.forEach((btn) => btn.classList.toggle('active', btn === tabButton));
      const selected = tabButton.dataset.tab;
      for (const section of view.querySelectorAll('.tab-content')) {
        section.classList.toggle('hidden', section.dataset.tab !== selected);
      }
    });
  });

  view.querySelector('[data-action="change"]').addEventListener('click', () => {
    state.inventoryId = null;
    state.items = [];
    renderInventorySelector('Kies een andere voorraad.');
  });

  app.appendChild(view);
}

function renderScanTab(container) {
  container.innerHTML = '';

  const status = document.createElement('div');
  status.className = 'alert hidden';

  const video = document.createElement('video');
  video.setAttribute('playsinline', '');
  video.setAttribute('autoplay', '');
  video.setAttribute('muted', '');

  const controls = document.createElement('div');
  controls.className = 'scan-controls';

  const startButton = document.createElement('button');
  startButton.className = 'primary';
  startButton.textContent = 'Start scanner';
  controls.appendChild(startButton);

  const stopButton = document.createElement('button');
  stopButton.className = 'secondary';
  stopButton.textContent = 'Stop';
  stopButton.disabled = true;
  controls.appendChild(stopButton);

  const resultContainer = document.createElement('div');
  resultContainer.className = 'scan-result';
  resultContainer.hidden = true;

  const manualSection = renderManualEntrySection();

  container.appendChild(status);
  container.appendChild(video);
  container.appendChild(controls);
  container.appendChild(resultContainer);
  container.appendChild(manualSection);

  startButton.addEventListener('click', () => startScanner({ video, status, startButton, stopButton, resultContainer }));
  stopButton.addEventListener('click', () => stopScanner({ video, status, startButton, stopButton, resultContainer }));

  state.scanElements = { video, status, startButton, stopButton, resultContainer };

  if (!('BarcodeDetector' in window)) {
    showStatus('Je apparaat ondersteunt geen live barcode scanning. Gebruik de handmatige invoer hieronder.', 'warning');
    startButton.disabled = true;
  } else {
    try {
      state.barcodeDetector = new BarcodeDetector({
        formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'upc_e'],
      });
      showStatus('Druk op "Start scanner" om te beginnen.', 'info');
    } catch (error) {
      console.warn('BarcodeDetector kon niet worden gestart', error);
      state.barcodeDetector = null;
      startButton.disabled = true;
      showStatus('Barcode scanning is niet beschikbaar op dit apparaat. Gebruik handmatige invoer.', 'warning');
    }
  }
}

function renderManualEntrySection() {
  const section = document.createElement('section');
  section.className = 'scan-result';

  const title = document.createElement('h3');
  title.textContent = 'Handmatig bijwerken';
  section.appendChild(title);

  const barcodeInput = document.createElement('input');
  barcodeInput.type = 'text';
  barcodeInput.placeholder = 'Barcode';
  section.appendChild(barcodeInput);

  const nameInput = document.createElement('input');
  nameInput.type = 'text';
  nameInput.placeholder = 'Productnaam (voor nieuwe producten)';
  section.appendChild(nameInput);

  const buttons = document.createElement('div');
  buttons.className = 'scan-controls';

  const addButton = document.createElement('button');
  addButton.className = 'primary';
  addButton.textContent = 'Handmatig +1';
  buttons.appendChild(addButton);

  const removeButton = document.createElement('button');
  removeButton.className = 'secondary';
  removeButton.textContent = 'Handmatig -1';
  buttons.appendChild(removeButton);

  const feedback = document.createElement('p');
  feedback.className = 'inventory-result';
  feedback.hidden = true;

  addButton.addEventListener('click', async () => {
    const item = await handleManualAdjustment({
      barcode: barcodeInput.value,
      name: nameInput.value,
      delta: 1,
      feedback,
    });
    if (item) {
      barcodeInput.value = '';
      nameInput.value = '';
    }
  });

  removeButton.addEventListener('click', async () => {
    const item = await handleManualAdjustment({
      barcode: barcodeInput.value,
      name: nameInput.value,
      delta: -1,
      feedback,
    });
    if (item) {
      barcodeInput.value = '';
    }
  });

  section.appendChild(buttons);
  section.appendChild(feedback);
  return section;
}

async function handleManualAdjustment({ barcode, name, delta, feedback }) {
  if (!state.inventoryId) {
    return;
  }
  const trimmedBarcode = (barcode || '').trim();
  const trimmedName = (name || '').trim();
  if (!trimmedBarcode) {
    feedback.textContent = 'Vul een barcode in om door te gaan.';
    feedback.hidden = false;
    return;
  }
  try {
    const item = await upsertItem({ barcode: trimmedBarcode, name: trimmedName || undefined, delta });
    feedback.textContent = `${item.name} (${item.barcode}) bijgewerkt: ${item.quantity}`;
    feedback.hidden = false;
    updateLocalItems(item);
    return item;
  } catch (error) {
    feedback.textContent = error.message || 'Kon het product niet bijwerken.';
    feedback.hidden = false;
    return null;
  }
}

async function startScanner(elements = state.scanElements) {
  if (!elements || !state.barcodeDetector || state.scanning) {
    return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showStatus('Scanner niet beschikbaar op dit apparaat. Gebruik handmatige invoer.', 'error');
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false,
    });
    state.videoStream = stream;
    elements.video.srcObject = stream;
    state.scanning = true;
    state.scanPaused = false;
    state.currentScan = null;
    elements.resultContainer.hidden = true;
    elements.startButton.disabled = true;
    elements.stopButton.disabled = false;
    showStatus('Scanner actief. Richt de camera op een barcode.', 'info');
    requestAnimationFrame(scanFrame);
  } catch (error) {
    showStatus('Kon de camera niet openen. Geef cameratoegang en probeer opnieuw.', 'error');
  }
}

function stopScanner(elements = state.scanElements) {
  if (!elements) {
    return;
  }
  state.scanning = false;
  state.scanPaused = false;
  state.currentScan = null;
  if (state.scanLoopId) {
    cancelAnimationFrame(state.scanLoopId);
    state.scanLoopId = null;
  }
  if (state.videoStream) {
    for (const track of state.videoStream.getTracks()) {
      track.stop();
    }
  }
  elements.video.srcObject = null;
  elements.startButton.disabled = false;
  elements.stopButton.disabled = true;
  elements.resultContainer.hidden = true;
  state.videoStream = null;
  showStatus('Scanner gestopt.', 'info');
}

async function scanFrame() {
  if (!state.scanning || !state.scanElements) {
    return;
  }
  if (!state.scanPaused && state.barcodeDetector && state.scanElements.video.readyState >= 2) {
    try {
      const barcodes = await state.barcodeDetector.detect(state.scanElements.video);
      if (barcodes.length > 0) {
        const barcode = barcodes[0].rawValue;
        state.scanPaused = true;
        showStatus(`Barcode gevonden: ${barcode}`, 'info');
        handleDetectedBarcode(barcode);
      }
    } catch (error) {
      console.warn('Scan fout:', error);
    }
  }
  state.scanLoopId = requestAnimationFrame(scanFrame);
}

async function handleDetectedBarcode(barcode) {
  if (!state.scanElements) {
    return;
  }
  const { resultContainer } = state.scanElements;
  resultContainer.hidden = false;
  resultContainer.innerHTML = '';

  const header = document.createElement('h3');
  header.textContent = `Gescande barcode: ${barcode}`;
  resultContainer.appendChild(header);

  const status = document.createElement('p');
  status.textContent = 'Zoeken naar productinformatie...';
  resultContainer.appendChild(status);

  const resumeButton = document.createElement('button');
  resumeButton.className = 'secondary';
  resumeButton.textContent = 'Verder scannen';
  resumeButton.addEventListener('click', () => {
    resumeScanning();
  });
  resultContainer.appendChild(resumeButton);

  try {
    const item = await fetchItem(barcode);
    state.currentScan = { barcode, item };
    status.textContent = `${item.name} (op voorraad: ${item.quantity})`;

    const buttons = document.createElement('div');
    buttons.className = 'scan-controls';

    const addButton = document.createElement('button');
    addButton.className = 'primary large';
    addButton.textContent = 'Scan IN (+1)';
    addButton.addEventListener('click', async () => {
      addButton.disabled = true;
      await adjustItemQuantity(barcode, 1, status);
      addButton.disabled = false;
    });

    const removeButton = document.createElement('button');
    removeButton.className = 'danger large';
    removeButton.textContent = 'Scan UIT (-1)';
    removeButton.addEventListener('click', async () => {
      removeButton.disabled = true;
      await adjustItemQuantity(barcode, -1, status);
      removeButton.disabled = false;
    });

    buttons.appendChild(addButton);
    buttons.appendChild(removeButton);
    resultContainer.insertBefore(buttons, resumeButton);
  } catch (error) {
    if (error && error.message === 'Item niet gevonden') {
      status.textContent = 'Nieuw product! Geef een naam op om het toe te voegen.';

      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.placeholder = 'Productnaam';

      const saveButton = document.createElement('button');
      saveButton.className = 'primary large';
      saveButton.textContent = 'Opslaan en +1';
      saveButton.addEventListener('click', async () => {
        const name = nameInput.value.trim();
        if (!name) {
          status.textContent = 'Vul een productnaam in.';
          return;
        }
        saveButton.disabled = true;
        try {
          const item = await upsertItem({ barcode, name, delta: 1 });
          state.currentScan = { barcode, item };
          status.textContent = `${item.name} toegevoegd (op voorraad: ${item.quantity}).`;
          updateLocalItems(item);
        } catch (err) {
          status.textContent = err.message || 'Kon het product niet opslaan.';
        } finally {
          saveButton.disabled = false;
        }
      });

      resultContainer.insertBefore(nameInput, resumeButton);
      resultContainer.insertBefore(saveButton, resumeButton);
    } else {
      status.textContent = 'Kon geen verbinding maken met de server. Probeer opnieuw.';
    }
  }
}

function resumeScanning() {
  if (!state.scanElements) {
    return;
  }
  state.scanPaused = false;
  state.currentScan = null;
  state.scanElements.resultContainer.hidden = true;
  showStatus('Scanner hervat. Richt de camera op de volgende barcode.', 'info');
}

async function adjustItemQuantity(barcode, delta, statusElement) {
  if (!state.inventoryId) {
    return;
  }
  try {
    const item = await upsertItem({ barcode, delta });
    state.currentScan = { barcode, item };
    if (statusElement) {
      statusElement.textContent = `${item.name} bijgewerkt (op voorraad: ${item.quantity}).`;
      statusElement.hidden = false;
    }
    updateLocalItems(item);
    return item;
  } catch (error) {
    if (statusElement) {
      statusElement.textContent = error.message || 'Bijwerken mislukt.';
      statusElement.hidden = false;
    }
    throw error;
  }
}

function renderInventoryTab(container) {
  container.innerHTML = '';
  const feedback = document.createElement('p');
  feedback.className = 'inventory-result';
  feedback.hidden = true;
  const list = document.createElement('div');
  list.className = 'inventory-list';
  container.appendChild(feedback);
  container.appendChild(list);
  state.inventoryList = list;
  state.inventoryFeedback = feedback;
  updateInventoryList();
}

function updateInventoryList() {
  if (!state.inventoryList) {
    return;
  }
  state.inventoryList.innerHTML = '';
  if (!state.items.length) {
    const empty = document.createElement('p');
    empty.textContent = 'Nog geen producten in deze voorraad. Scan of voeg handmatig toe!';
    state.inventoryList.appendChild(empty);
    return;
  }
  for (const item of state.items) {
    const entry = document.createElement('div');
    entry.className = 'inventory-item';

    const info = document.createElement('div');
    info.className = 'info';

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = item.name;
    info.appendChild(name);

    const barcode = document.createElement('span');
    barcode.className = 'barcode';
    barcode.textContent = `Barcode: ${item.barcode}`;
    info.appendChild(barcode);

    entry.appendChild(info);

    const actions = document.createElement('div');
    actions.className = 'actions';

    const minus = document.createElement('button');
    minus.className = 'secondary';
    minus.textContent = '-';
    minus.addEventListener('click', async () => {
      minus.disabled = true;
      try {
        const updated = await adjustItemQuantity(item.barcode, -1, state.inventoryFeedback);
        quantity.textContent = updated.quantity;
      } catch (error) {
        console.warn('Kon item niet verminderen', error);
      }
      minus.disabled = false;
    });

    const quantity = document.createElement('span');
    quantity.className = 'quantity';
    quantity.textContent = item.quantity;

    const plus = document.createElement('button');
    plus.className = 'primary';
    plus.textContent = '+';
    plus.addEventListener('click', async () => {
      plus.disabled = true;
      try {
        const updated = await adjustItemQuantity(item.barcode, 1, state.inventoryFeedback);
        quantity.textContent = updated.quantity;
      } catch (error) {
        console.warn('Kon item niet verhogen', error);
      }
      plus.disabled = false;
    });

    actions.appendChild(minus);
    actions.appendChild(quantity);
    actions.appendChild(plus);

    entry.appendChild(actions);
    state.inventoryList.appendChild(entry);
  }
}

function updateLocalItems(item) {
  const existingIndex = state.items.findIndex((entry) => entry.barcode === item.barcode);
  if (existingIndex >= 0) {
    state.items[existingIndex] = item;
  } else {
    state.items.push(item);
  }
  state.items.sort((a, b) => a.name.localeCompare(b.name));
  updateInventoryList();
}

function showStatus(message, type = 'info') {
  if (!state.scanElements) {
    return;
  }
  const { status } = state.scanElements;
  status.classList.remove('hidden');
  status.textContent = message;
  status.dataset.type = type;
}

function closeStream() {
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }
}

function openStream() {
  closeStream();
  if (!state.inventoryId) {
    return;
  }
  const source = new EventSource(`${API_BASE}/api/inventories/${encodeURIComponent(state.inventoryId)}/stream`);
  source.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      if (Array.isArray(data.items)) {
        state.items = data.items;
        updateInventoryList();
      }
    } catch (error) {
      console.warn('Kon streambericht niet verwerken', error);
    }
  };
  source.onerror = () => {
    if (state.inventoryFeedback) {
      state.inventoryFeedback.textContent = 'Verbinding met de server verbroken. Vernieuw de pagina om opnieuw te verbinden.';
      state.inventoryFeedback.hidden = false;
    }
    showStatus('Verbinding met voorraadstream verbroken. Probeer te verversen.', 'error');
  };
  state.eventSource = source;
}

async function fetchItems(inventoryId) {
  const response = await fetch(`${API_BASE}/api/inventories/${encodeURIComponent(inventoryId)}/items`);
  if (!response.ok) {
    throw new Error('Voorraad niet gevonden.');
  }
  const data = await response.json();
  return data.items || [];
}

async function fetchItem(barcode) {
  const response = await fetch(`${API_BASE}/api/inventories/${encodeURIComponent(state.inventoryId)}/items/${encodeURIComponent(barcode)}`);
  if (!response.ok) {
    throw new Error('Item niet gevonden');
  }
  const data = await response.json();
  return data.item;
}

async function createInventory() {
  const response = await fetch(`${API_BASE}/api/inventories`, {
    method: 'POST',
  });
  if (!response.ok) {
    throw new Error('Kon geen voorraad aanmaken.');
  }
  const data = await response.json();
  return data.inventoryId;
}

async function upsertItem({ barcode, name, delta }) {
  const response = await fetch(`${API_BASE}/api/inventories/${encodeURIComponent(state.inventoryId)}/items`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ barcode, name, delta }),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Serverfout');
  }
  const data = await response.json();
  return data.item;
}
