// SSH session layer for the fixing bot.
//
// SECURITY MODEL (non-negotiable, see ARCHITECTURE.md "Fixer"):
// - Private key + passphrase live ONLY in the in-memory map below, keyed by a
//   random sessionId. They are NEVER written to disk, NEVER logged, NEVER
//   serialized, and NEVER included in any thrown error or return value.
// - getSession() returns a redacted view only.

import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { NodeSSH } from 'node-ssh';

const SESSION_TTL_MS = 60 * 60 * 1000; // 60 minutes, lazily enforced

/** @type {Map<string, {host,port,username,privateKey,passphrase,conn,stack,home,createdAt}>} */
const sessions = new Map();

/** Shell single-quote. */
function shq(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

/** Remove any trace of key material from a message. */
function redact(msg, s) {
  let out = String(msg == null ? '' : msg);
  for (const secret of [s?.privateKey, s?.passphrase]) {
    if (typeof secret === 'string' && secret.length > 0) {
      while (out.includes(secret)) out = out.replace(secret, '[redacted]');
      // also redact individual key lines in case only fragments leaked
      const firstLine = secret.split('\n').find((l) => l.trim().length > 8);
      if (firstLine && out.includes(firstLine)) out = out.split(firstLine).join('[redacted]');
    }
  }
  return out;
}

function getRecord(sessionId) {
  const s = sessions.get(sessionId);
  if (!s) throw new Error('Unknown or expired SSH session — reconnect');
  if (Date.now() - Date.parse(s.createdAt) > SESSION_TTL_MS) {
    try { if (s.conn) s.conn.dispose(); } catch { /* ignore */ }
    sessions.delete(sessionId);
    throw new Error('SSH session expired (60 minute limit) — reconnect');
  }
  return s;
}

function withTimeout(promise, ms, message) {
  let timer = null;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function createSession({ host, port = 22, username, privateKey, passphrase } = {}) {
  if (!host || !username || !privateKey) {
    throw new Error('host, username and privateKey are required');
  }
  const sessionId = crypto.randomUUID();
  sessions.set(sessionId, {
    host: String(host).trim(),
    port: Number(port) || 22,
    username: String(username).trim(),
    privateKey,
    passphrase: passphrase || undefined,
    conn: null,
    stack: null,
    home: null,
    createdAt: new Date().toISOString(),
  });
  return { sessionId };
}

export async function connect(sessionId) {
  const s = getRecord(sessionId);
  if (s.conn && typeof s.conn.isConnected === 'function' && s.conn.isConnected()) {
    return { connected: true };
  }
  const ssh = new NodeSSH();
  try {
    await ssh.connect({
      host: s.host,
      port: s.port,
      username: s.username,
      privateKey: s.privateKey,
      passphrase: s.passphrase,
      readyTimeout: 15000,
    });
  } catch (err) {
    const raw = String((err && err.message) || err || '');
    if (/authenticat|privatekey|private key|passphrase|encrypted|permission denied|no matching|signature|cannot parse/i.test(raw)) {
      throw new Error('Authentication failed — check the private key/passphrase');
    }
    if (/timed?\s?out|timeout|econnrefused|refused|ehostunreach|enetunreach|enotfound|handshake|econnreset/i.test(raw)) {
      throw new Error('Connection refused/timeout — check host/port/firewall');
    }
    throw new Error(`SSH connection failed: ${redact(raw, s)}`);
  }
  s.conn = ssh;
  return { connected: true };
}

async function ensureConnected(sessionId) {
  const s = getRecord(sessionId);
  if (!(s.conn && typeof s.conn.isConnected === 'function' && s.conn.isConnected())) {
    await connect(sessionId);
  }
  return getRecord(sessionId);
}

export async function exec(sessionId, cmd, { cwd, timeoutMs = 60000 } = {}) {
  const s = await ensureConnected(sessionId);
  let res;
  try {
    res = await withTimeout(
      s.conn.execCommand(cmd, cwd ? { cwd } : {}),
      timeoutMs,
      `Command timed out after ${timeoutMs}ms`
    );
  } catch (err) {
    throw new Error(redact((err && err.message) || err, s));
  }
  return {
    code: typeof res.code === 'number' ? res.code : -1,
    stdout: res.stdout == null ? '' : String(res.stdout),
    stderr: redact(res.stderr == null ? '' : String(res.stderr), s),
  };
}

/** Resolve and cache the remote $HOME (used for backup paths). */
async function remoteHome(sessionId) {
  const s = getRecord(sessionId);
  if (s.home) return s.home;
  try {
    const r = await exec(sessionId, 'echo "$HOME"', { timeoutMs: 15000 });
    const home = r.stdout.split(/\r?\n/)[0].trim();
    s.home = home && home.startsWith('/') ? home : `/home/${s.username}`;
  } catch {
    s.home = `/home/${s.username}`;
  }
  return s.home;
}

/** Run a command; if it fails and sudo is known to be available, retry with sudo -n. */
async function execMaybeSudo(sessionId, cmd, opts = {}) {
  const first = await exec(sessionId, cmd, opts);
  if (first.code === 0) return first;
  const s = getRecord(sessionId);
  if (s.stack && s.stack.sudo) {
    const second = await exec(sessionId, `sudo -n ${cmd}`, opts);
    if (second.code === 0) return second;
    return second;
  }
  return first;
}

export async function readFile(sessionId, filePath) {
  const s = await ensureConnected(sessionId);
  const tmp = path.join(os.tmpdir(), `seo-audit-read-${crypto.randomBytes(8).toString('hex')}`);
  try {
    await withTimeout(s.conn.getFile(tmp, filePath), 30000, 'sftp read timed out');
    return await fs.readFile(tmp, 'utf8');
  } catch {
    // cat fallback (also covers sftp-restricted setups and sudo-readable files)
    try {
      const r = await execMaybeSudo(sessionId, `cat ${shq(filePath)}`, { timeoutMs: 30000 });
      if (r.code === 0) return r.stdout;
      return null;
    } catch {
      return null;
    }
  } finally {
    try { await fs.unlink(tmp); } catch { /* ignore */ }
  }
}

export async function writeFile(sessionId, filePath, content, { backup = true } = {}) {
  const s = await ensureConnected(sessionId);
  let backupPath = null;

  if (backup) {
    const exists = await exec(sessionId, `test -f ${shq(filePath)} && echo yes || echo no`, { timeoutMs: 15000 });
    if (exists.stdout.includes('yes')) {
      const home = await remoteHome(sessionId);
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      backupPath = path.posix.join(home, '.seo-audit-backups', stamp, filePath);
      const backupDir = path.posix.dirname(backupPath);
      const b = await execMaybeSudo(
        sessionId,
        `mkdir -p ${shq(backupDir)} && cp -a ${shq(filePath)} ${shq(backupPath)}`,
        { timeoutMs: 30000 }
      );
      if (b.code !== 0) {
        throw new Error(`Backup failed for ${filePath}: ${b.stderr || b.stdout || 'unknown error'}`);
      }
    }
  }

  // Write via sftp putFile from a local temp file; sudo-cp fallback for
  // root-owned destinations (e.g. /etc/nginx) when connected as a plain user.
  const tmp = path.join(os.tmpdir(), `seo-audit-write-${crypto.randomBytes(8).toString('hex')}`);
  await fs.writeFile(tmp, content, 'utf8');
  try {
    const remoteDir = path.posix.dirname(filePath);
    await execMaybeSudo(sessionId, `mkdir -p ${shq(remoteDir)}`, { timeoutMs: 15000 });
    try {
      await withTimeout(s.conn.putFile(tmp, filePath), 30000, 'sftp write timed out');
    } catch (err) {
      // Fallback: sftp into $HOME then cp into place (sudo-aware).
      const home = await remoteHome(sessionId);
      const staging = path.posix.join(home, `.seo-audit-stage-${crypto.randomBytes(6).toString('hex')}`);
      try {
        await withTimeout(s.conn.putFile(tmp, staging), 30000, 'sftp write timed out');
      } catch (err2) {
        throw new Error(`Write failed for ${filePath}: ${redact((err2 && err2.message) || err2, s)}`);
      }
      const mv = await execMaybeSudo(sessionId, `cp ${shq(staging)} ${shq(filePath)}`, { timeoutMs: 30000 });
      await exec(sessionId, `rm -f ${shq(staging)}`, { timeoutMs: 15000 }).catch(() => {});
      if (mv.code !== 0) {
        throw new Error(`Write failed for ${filePath}: ${mv.stderr || mv.stdout || redact((err && err.message) || err, s)}`);
      }
    }
  } finally {
    try { await fs.unlink(tmp); } catch { /* ignore */ }
  }
  return { backupPath };
}

export function closeSession(sessionId) {
  const s = sessions.get(sessionId);
  if (s) {
    try { if (s.conn) s.conn.dispose(); } catch { /* ignore */ }
    sessions.delete(sessionId);
  }
  return { closed: true };
}

/** Redacted view only — key material never leaves the map. */
export function getSession(sessionId) {
  const s = getRecord(sessionId);
  return {
    host: s.host,
    username: s.username,
    port: s.port,
    stack: s.stack,
    connected: !!(s.conn && typeof s.conn.isConnected === 'function' && s.conn.isConnected()),
  };
}

/** Used by detect.js to cache the detected stack on the session. */
export function setSessionStack(sessionId, stack) {
  const s = getRecord(sessionId);
  s.stack = stack;
  return getSession(sessionId);
}

/**
 * The object fix modules receive as `session`. Keeping modules coupled only to
 * this tiny surface makes them testable with a stub facade.
 */
export function makeFacade(sessionId) {
  const s = getRecord(sessionId);
  return {
    host: s.host,
    exec: (cmd, opts = {}) => exec(sessionId, cmd, opts),
    readFile: (p) => readFile(sessionId, p),
    writeFile: (p, content, opts = {}) => writeFile(sessionId, p, content, opts),
  };
}
