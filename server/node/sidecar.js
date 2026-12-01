import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DATA_DIR, ApiError } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SIDECAR_PORT = Number(process.env.NAVIGATION_SIDECAR_PORT || 8001);
const SIDECAR_HOST = '127.0.0.1';
const SIDECAR_URL = `http://${SIDECAR_HOST}:${SIDECAR_PORT}`;
const TOKEN = process.env.NAVIGATION_SIDECAR_TOKEN || crypto.randomBytes(24).toString('hex');
const READY_TIMEOUT_MS = 15000;

let child = null;
let readyPromise = null;

export function sidecarToken() {
  return TOKEN;
}

function spawnSidecar() {
  const script = path.join(__dirname, '..', 'sidecar.py');
  if (!fs.existsSync(script)) return null;
  const env = {
    ...process.env,
    NAVIGATION_DATA_DIR: DATA_DIR,
    NAVIGATION_SIDECAR_PORT: String(SIDECAR_PORT),
    NAVIGATION_SIDECAR_TOKEN: TOKEN,
  };
  const pythonBin = process.env.NAVIGATION_PYTHON
    || (process.platform === 'win32' ? 'python' : 'python3');
  const proc = spawn(pythonBin, [script], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  proc.stdout.on('data', chunk => process.stdout.write(`[sidecar] ${chunk}`));
  proc.stderr.on('data', chunk => process.stderr.write(`[sidecar] ${chunk}`));
  proc.on('exit', code => {
    if (child === proc) child = null;
    readyPromise = null;
    console.error(`Imaging sidecar exited with code ${code}.`);
  });
  return proc;
}

async function waitForSidecar() {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${SIDECAR_URL}/health`, {
        headers: { 'X-Sidecar-Token': TOKEN },
        signal: AbortSignal.timeout(1000),
      });
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new ApiError(503, 'Imaging sidecar did not become ready.');
}

export function ensureSidecar() {
  if (!readyPromise) {
    child = spawnSidecar();
    if (!child) {
      readyPromise = Promise.reject(new ApiError(503, 'Python imaging sidecar is unavailable.'));
      return readyPromise;
    }
    readyPromise = waitForSidecar().catch(error => {
      readyPromise = null;
      throw error;
    });
  }
  return readyPromise;
}

export async function sidecarRequest(routePath, { method = 'GET', body, expect = 'json' } = {}) {
  await ensureSidecar();
  const response = await fetch(`${SIDECAR_URL}${routePath}`, {
    method,
    headers: {
      'X-Sidecar-Token': TOKEN,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
  if (expect === 'bytes') {
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new ApiError(response.status, payload.error || 'Imaging sidecar request failed.');
    }
    return Buffer.from(await response.arrayBuffer());
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const status = response.status === 422 ? 422 : response.status === 503 ? 503 : response.status;
    throw new ApiError(status, payload.error || 'Imaging sidecar request failed.');
  }
  return payload;
}

export function shutdownSidecar() {
  if (child) {
    child.kill();
    child = null;
  }
  readyPromise = null;
}
