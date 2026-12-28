import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import express from 'express';
import { createSessionStore, createLoginLimiter } from '../server/sessions.js';
import { hashPassword } from '../server/password.js';
import settings from '../server/routes/settings.js';
import auth from '../server/routes/auth.js';
import { csrfGuard } from '../server/security.js';

test('La copia privada exige un permiso de la misma sesión y de un solo uso', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'obsidita-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const data = join(root, 'data');
  const vaultPath = join(root, 'vault');
  mkdirSync(data);
  mkdirSync(vaultPath);
  const password = 'contraseña de prueba';
  const cfg = { vaultPath, passwordHash: await hashPassword(password) };
  writeFileSync(join(data, 'config.json'), JSON.stringify(cfg));
  writeFileSync(join(data, '.secret'), 'prueba');
  writeFileSync(join(vaultPath, 'nota.md'), 'prueba');
  const sessions = createSessionStore(data);
  const limiter = createLoginLimiter();
  const a = sessions.create();
  const b = sessions.create();
  const app = express();
  app.use(csrfGuard, express.json(), (req, res, next) => {
    req.signedCookies = { token: req.get('X-Test-Session') };
    if (!sessions.isValid(req.signedCookies.token)) return res.sendStatus(401);
    next();
  });
  app.use(auth(data, sessions, limiter));
  app.use(settings(data, () => cfg, limiter, sessions));
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const base = 'http://127.0.0.1:' + server.address().port;
  const request = (session, path, options = {}) => fetch(base + path, {
    ...options, headers: { 'X-Test-Session': session, Origin: base, ...options.headers },
  });
  const authorize = async (includeSecrets = false) => {
    const res = await request(a, '/download-vault/authorize', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password, includeSecrets }),
    });
    assert.equal(res.status, 200);
    return (await res.json()).token;
  };
  const download = (session, token) => request(session, '/download-vault', {
    method: 'POST', body: new URLSearchParams({ token }),
  });
  const zip = async (res) => {
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/zip');
    return Buffer.from(await res.arrayBuffer());
  };
  const ordinary = await zip(await request(a, '/download-vault'));
  assert.ok(ordinary.includes('nota.md') && !ordinary.includes('data/config.json'));
  const token = await authorize();
  assert.equal((await request(a, '/download-vault?data=1&token=old')).status, 400);
  assert.equal((await download(b, token)).status, 403);
  const backup = await zip(await download(a, token));
  assert.ok(backup.includes('data/config.json') && !backup.includes('data/.secret'));
  assert.equal((await download(a, token)).status, 403);
  assert.ok((await zip(await download(a, await authorize(true)))).includes('data/.secret'));
  const pending = await authorize();
  assert.equal((await request(a, '/logout', { method: 'POST' })).status, 200);
  assert.equal((await download(a, pending)).status, 401);
  assert.equal((await download(b, pending)).status, 403);
  assert.equal(sessions.authorizeDownload(a, true), null);
  const fresh = sessions.authorizeDownload(b, false);
  const now = Date.now();
  t.mock.method(Date, 'now', () => now + 60_001);
  assert.equal(sessions.consumeDownload(b, fresh), null);
  const last = sessions.authorizeDownload(b, true);
  sessions.destroyAll();
  assert.equal(sessions.consumeDownload(b, last), null);
});
