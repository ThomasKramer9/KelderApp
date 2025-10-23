const http = require('http');
const { URL } = require('url');
const { randomUUID } = require('crypto');
const fs = require('fs');
const path = require('path');

const inventories = new Map();
const streams = new Map();
const CLIENT_DIR = path.join(__dirname, '..', 'client');

const server = http.createServer(async (req, res) => {
  const origin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const requestPath = requestUrl.pathname;

  try {
    if (!requestPath.startsWith('/api/')) {
      if (req.method === 'GET') {
        serveStatic(requestPath, res);
        return;
      }
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    if (req.method === 'POST' && requestPath === '/api/inventories') {
      await handleCreateInventory(req, res);
      return;
    }

    const inventoryMatch = requestPath.match(/^\/api\/inventories\/([^/]+)(.*)$/);
    if (!inventoryMatch) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }

    const inventoryId = decodeURIComponent(inventoryMatch[1]);
    const subPath = inventoryMatch[2];

    if (req.method === 'GET' && subPath === '/items') {
      await handleListItems(req, res, inventoryId);
      return;
    }

    if (req.method === 'GET' && subPath.startsWith('/items/')) {
      const barcode = decodeURIComponent(subPath.split('/')[2] || '');
      await handleGetItem(req, res, inventoryId, barcode);
      return;
    }

    if (req.method === 'POST' && subPath === '/items') {
      await handleUpsertItem(req, res, inventoryId);
      return;
    }

    if (req.method === 'GET' && subPath === '/stream') {
      handleStream(req, res, inventoryId);
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  } catch (error) {
    console.error('Unexpected error', error);
    sendJson(res, 500, { error: 'Internal server error' });
  }
});

function generateInventoryId() {
  return randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
}

function ensureInventory(inventoryId) {
  if (!inventories.has(inventoryId)) {
    inventories.set(inventoryId, new Map());
  }
  return inventories.get(inventoryId);
}

async function parseBody(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (!chunks.length) {
    return {};
  }
  const raw = Buffer.concat(chunks).toString('utf-8');
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error('Invalid JSON body');
  }
}

function getItemsArray(inventoryId) {
  const inventory = inventories.get(inventoryId);
  if (!inventory) {
    return [];
  }
  return Array.from(inventory.values()).sort((a, b) => a.name.localeCompare(b.name));
}

async function handleCreateInventory(req, res) {
  const id = generateInventoryId();
  inventories.set(id, new Map());
  sendJson(res, 201, { inventoryId: id });
}

async function handleListItems(req, res, inventoryId) {
  if (!inventories.has(inventoryId)) {
    sendJson(res, 404, { error: 'Inventory not found' });
    return;
  }
  sendJson(res, 200, { items: getItemsArray(inventoryId) });
}

async function handleGetItem(req, res, inventoryId, barcode) {
  const inventory = inventories.get(inventoryId);
  if (!inventory) {
    sendJson(res, 404, { error: 'Inventory not found' });
    return;
  }
  const item = inventory.get(barcode);
  if (!item) {
    sendJson(res, 404, { error: 'Item not found' });
    return;
  }
  sendJson(res, 200, { item });
}

async function handleUpsertItem(req, res, inventoryId) {
  if (!inventories.has(inventoryId)) {
    sendJson(res, 404, { error: 'Inventory not found' });
    return;
  }
  let body;
  try {
    body = await parseBody(req);
  } catch (error) {
    sendJson(res, 400, { error: error.message });
    return;
  }
  const { barcode, name, delta } = body;
  if (!barcode) {
    sendJson(res, 400, { error: 'Barcode is required' });
    return;
  }
  const inventory = ensureInventory(inventoryId);
  const existing = inventory.get(barcode);
  const change = Number(delta || 0);

  if (!existing) {
    if (!name) {
      sendJson(res, 400, { error: 'Name is required for new items' });
      return;
    }
    const quantity = Number.isFinite(change) ? change : 0;
    const item = { barcode, name, quantity };
    inventory.set(barcode, item);
    broadcastInventory(inventoryId);
    sendJson(res, 201, { item });
    return;
  }

  if (!Number.isFinite(change) || change === 0) {
    sendJson(res, 400, { error: 'Delta must be a non-zero number' });
    return;
  }
  const updated = { ...existing, quantity: existing.quantity + change };
  if (name) {
    updated.name = name;
  }
  inventory.set(barcode, updated);
  broadcastInventory(inventoryId);
  sendJson(res, 200, { item: updated });
}

function handleStream(req, res, inventoryId) {
  ensureInventory(inventoryId);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });
  res.write('\n');
  const payload = JSON.stringify({ items: getItemsArray(inventoryId) });
  res.write(`data: ${payload}\n\n`);

  const listeners = streams.get(inventoryId) || new Set();
  listeners.add(res);
  streams.set(inventoryId, listeners);

  req.on('close', () => {
    listeners.delete(res);
    if (!listeners.size) {
      streams.delete(inventoryId);
    }
  });
}

function broadcastInventory(inventoryId) {
  const listeners = streams.get(inventoryId);
  if (!listeners || !listeners.size) {
    return;
  }
  const payload = JSON.stringify({ items: getItemsArray(inventoryId) });
  for (const res of Array.from(listeners)) {
    res.write(`data: ${payload}\n\n`);
  }
}

function serveStatic(requestPath, res) {
  let relativePath = requestPath;
  if (relativePath === '/' || !relativePath) {
    relativePath = 'index.html';
  }
  relativePath = path.normalize(relativePath).replace(/^([/\\])+/, '');
  if (relativePath.includes('..')) {
    sendNotFound(res);
    return;
  }
  const absolutePath = path.join(CLIENT_DIR, relativePath);

  fs.stat(absolutePath, (error, stats) => {
    if (error || !stats.isFile()) {
      if (stats && stats.isDirectory()) {
        const indexFile = path.join(absolutePath, 'index.html');
        fs.stat(indexFile, (indexError, indexStats) => {
          if (indexError || !indexStats.isFile()) {
            sendNotFound(res);
            return;
          }
          streamFile(indexFile, res);
        });
        return;
      }
      sendNotFound(res);
      return;
    }
    streamFile(absolutePath, res);
  });
}

function streamFile(filePath, res) {
  const ext = path.extname(filePath).toLowerCase();
  const type =
    ext === '.html'
      ? 'text/html'
      : ext === '.js'
      ? 'application/javascript'
      : ext === '.css'
      ? 'text/css'
      : ext === '.json'
      ? 'application/json'
      : ext === '.png'
      ? 'image/png'
      : ext === '.jpg' || ext === '.jpeg'
      ? 'image/jpeg'
      : 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': type });
  fs.createReadStream(filePath).pipe(res);
}

function sendNotFound(res) {
  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found');
}

function sendJson(res, statusCode, data) {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json',
  });
  res.end(body);
}

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
