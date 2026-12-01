import { Router } from 'express';
import { readFileSync } from 'fs';
import { join } from 'path';
import { sessionCookie } from '../sessions.js';
import { verifyPassword } from '../password.js';
import { otpEnabled, checkSecondFactor } from '../otp.js';
import { updateConfig } from '../dataFiles.js';
import { createLogger } from '../logger.js';
const log = createLogger('Auth');

export default (dataDir, sessions, limiter) => {
  const router = Router();
  const configPath = join(dataDir, 'config.json');

  // Con la verificación en dos pasos activada, el login va en dos peticiones: primero la
  // contraseña (si es correcta responde { otpRequired: true }) y luego contraseña + código.
  // Un paso sin código no reinicia el contador de fallos (release, no succeed) para que
  // quien conozca la contraseña no pueda alternar intentos de código sin límite
  router.post('/login', async (req, res) => {
    const attempt = limiter.begin(req.ip);
    const { wait } = attempt;
    if (wait) {
      res.set('Retry-After', String(wait));
      return res.status(429).json({ error: `Demasiados intentos. Prueba de nuevo en ${Math.ceil(wait / 60)} min` });
    }

    const { password, code } = req.body ?? {};
    if (!password || typeof password !== 'string') {
      attempt.release();
      return res.status(400).json({ error: 'Missing password' });
    }

    try {
      const initial = JSON.parse(readFileSync(configPath, 'utf8'));

      if (!(await verifyPassword(password, initial.passwordHash))) {
        attempt.fail();
        return res.status(401).json({ error: 'Contraseña incorrecta' });
      }

      // Releemos config.json de forma síncrona tras el scrypt para evitar condiciones de
      // carrera (TOCTOU) con códigos de recuperación de un solo uso o cambios de contraseña
      const outcome = updateConfig(dataDir, (config) => {
        if (!config || config.passwordHash !== initial.passwordHash) {
          return { value: { status: 'bad_password' } };
        }
        if (!otpEnabled(config)) {
          return { value: { status: 'ok' } };
        }
        if (typeof code !== 'string' || !code.trim()) {
          return { value: { status: 'otp_required' } };
        }
        const check = checkSecondFactor(config, dataDir, code);
        if (!check.ok) {
          return { value: { status: 'bad_code' } };
        }
        // Un código de recuperación se gasta: se guarda la lista sin él
        return { cfg: check.cfg, value: { status: 'ok' } };
      });

      if (outcome.status === 'bad_password') {
        attempt.fail();
        return res.status(401).json({ error: 'Contraseña incorrecta' });
      }
      if (outcome.status === 'otp_required') {
        return res.json({ otpRequired: true });
      }
      if (outcome.status === 'bad_code') {
        attempt.fail();
        return res.status(401).json({ error: 'Código incorrecto' });
      }
      attempt.succeed();

      // Set signed cookie with a fresh, revocable session token
      res.cookie('token', sessions.create(), sessionCookie(req));

      res.json({ success: true });
    } catch (err) {
      log.error('Login error:', err);
      res.status(500).json({ error: 'Error al iniciar sesión' });
    } finally {
      attempt.release();
    }
  });

  router.post('/logout', (req, res) => {
    sessions.destroy(req.signedCookies.token);
    res.clearCookie('token', { httpOnly: true, sameSite: 'strict', secure: req.secure });
    res.json({ success: true });
  });

  return router;
};
