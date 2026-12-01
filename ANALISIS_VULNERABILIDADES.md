# 🔒 Análisis de Vulnerabilidades — Obsidita

> **Versión analizada:** `1.2.5` (`package.json`)  
> **Fecha del análisis:** 2026-12-01  
> **Alcance:** Auditoría estática de `server/` (Express / Node.js) y `web/src/` (React / TypeScript / Vite)  
> **Objetivo:** Documento de trabajo con checklist paso a paso para ir corrigiendo cada hallazgo de mayor a menor prioridad.

---

## 📋 Resumen ejecutivo y hoja de ruta

| ID | Severidad | Hallazgo | Archivo principal | Estado |
| :--- | :---: | :--- | :--- | :---: |
| **VULN-01** | 🔴 **Alta** | Exfiltración de claves API/env y SSRF en proveedores de IA | `server/routes/ai.js`, `server/ai.js`, `server/aiNet.js` | [x] |
| **VULN-02** | 🟠 **Media** | Condición de carrera (TOCTOU) en códigos de recuperación 2FA y `config.json` | `server/routes/auth.js`, `server/routes/settings.js` | [x] |
| **VULN-03** | 🟠 **Media** | Falta de re-autenticación con contraseña en `otp/enable` y `download-vault?data=1` | `server/routes/settings.js` | [x] |
| **VULN-04** | 🟠 **Media** | Omisión de `remoteImages` en la CSP de exportación a PDF (fuga de IP) | `server/routes/files.js` | [x] |
| **VULN-05** | 🟡 **Baja** | Evasión de la lista blanca `uploadExtensions` al subir adjuntos por nota | `server/routes/files.js` | [x] |
| **VULN-06** | 🔵 **Endurecimiento** | Limitador de login en memoria y ruta `/api/setup/init` sin límite | `server/sessions.js`, `server/routes/setup.js` | [x] |
| **VULN-07** | 🔵 **Endurecimiento** | Directivas ejecutables en `.git/config` preexistente durante `sync` | `server/sync.js` | [ ] |
| **VULN-08** | 🔵 **Endurecimiento** | Acceso a `.trash` en `guardPath`, colisión de `id` en DOM y `/convert-image` | `server/vault.js`, `web/src/customCss.ts`, `server/index.js` | [x] |

---

## 🛡️ Controles de seguridad ya presentes (no romper al parchear)

Antes de aplicar cambios, conviene tener presentes las defensas que ya están bien implementadas en el proyecto:

- **Autenticación y sesiones:** Contraseñas con `scrypt` + sal aleatoria de 16 bytes y comparación en tiempo constante (`server/password.js`); tokens de sesión de 32 bytes almacenados como hash SHA-256 y revocables (`server/sessions.js`); cookies `signed`, `httpOnly`, `sameSite: 'strict'` y `secure` cuando `req.secure` es `true`.
- **CSRF y cabeceras HTTP:** Validación de `Sec-Fetch-Site === 'cross-site'` y `Origin` en `csrfGuard` (`server/security.js`), más `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin` y CSP estricta con hashes SHA-256 calculados al arrancar.
- **Aislamiento de bóveda:** `guardPath` (`server/vault.js`) bloquea `..`, rutas fuera de `vaultPath`, `.obsidian` y `.git`, y resuelve enlaces simbólicos mediante `realpathSync` tanto en rutas existentes como en ancestros al crear archivos.
- **XSS en cliente:** `markdown-it` corre con `html: false` por defecto (`mdPlain`); con `renderHtml` activo (`mdHtml`), la salida pasa por `DOMPurify` (`ALLOW_DATA_ATTR: false`, lista blanca estricta en `web/src/htmlBlocks.ts`) y `trustedSlots` usa un nonce aleatorio por renderizado (`crypto.getRandomValues`). Los archivos servidos en `/api/files/raw/:filePath` llevan `sandbox` en CSP (salvo PDFs, protegidos con `nosniff` y `frame-ancestors 'self'`).
- **Cifrado en reposo:** Las claves de IA, el secreto TOTP y el token de GitHub se cifran con AES-256-GCM en `server/secretBox.js` (y admiten clave externa mediante `SECRETS_KEY`).

---

## 🔴 VULN-01 — Exfiltración de claves API/env y SSRF en proveedores de IA

- **Severidad:** Alta
- **Categoría:** CWE-918 (SSRF) · CWE-200 / CWE-522 (Exposición de credenciales)
- **Archivos afectados:**
  - `server/routes/ai.js` (líneas `22`, `70-114`, `177-188`, `203-245`)
  - `server/ai.js` (líneas `30-35`, `63-98`)

### Descripción técnica

1. **Reutilización de `apiKeyEnc` al cambiar `baseUrl`:**
   En `buildAiSection` (`server/routes/ai.js:102-112`), al editar un proveedor mediante `POST /api/ai/settings`, si no se envía un nuevo valor en `p.apiKey` (y `p.apiKey !== null`), se conserva automáticamente el campo cifrado previo (`prev.apiKeyEnc`) incluso si `baseUrl` ha cambiado a un dominio completamente distinto:
   ```js
   const prev = old[typeof p.from === 'string' && old[p.from] ? p.from : name];
   const entry = { baseUrl, model };
   ...
   } else if (p.apiKey !== null && prev?.apiKeyEnc) {
     entry.apiKeyEnc = prev.apiKeyEnc;
   }
   ```
   Cuando posteriormente se invoca `POST /api/ai/edit`, `resolveKeys` descifra `apiKeyEnc` y `callProvider` (`server/ai.js:76-78`) envía `Authorization: Bearer ${apiKey}` hacia `${provider.baseUrl}/chat/completions`. Una sesión comprometida o con acceso web puede redirigir la `baseUrl` de un proveedor existente hacia un servidor externo y recibir la clave de API en claro.

2. **Exfiltración de variables de entorno arbitrarias (`*KEY` / `*TOKEN`):**
   La comprobación en `server/routes/ai.js:22` y `98-100`:
   ```js
   const INTERNAL_SECRET_ENV = /^(COOKIE_SECRET|SECRETS_KEY|AI_KEYS_SECRET)$/i;
   ...
   if (apiKeyEnv && (!/(KEY|TOKEN)$/i.test(apiKeyEnv) || INTERNAL_SECRET_ENV.test(apiKeyEnv))) {
     fail(...);
   }
   ```
   Solo bloquea 3 nombres internos. Cualquier otra variable de entorno del proceso que termine en `KEY` o `TOKEN` (como `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, `GITHUB_TOKEN`, `AWS_SECRET_ACCESS_KEY`, claves de otros servicios en el mismo VPS, etc.) puede asignarse a `apiKeyEnv` junto con un `baseUrl` controlado desde la web y ser enviada en la cabecera `Authorization: Bearer`.

3. **SSRF sin protección frente a servicios internos / metadatos cloud:**
   `buildAiSection` (`server/routes/ai.js:84-90`) solo valida que `baseUrl` sea una URL `http:` o `https:` válida de hasta 500 caracteres. No bloquea direcciones de metadatos cloud (`169.254.169.254`, `169.254.170.2`, `fd00:ec2::254`, `metadata.google.internal`) ni servicios internos arbitrarios. Además, `providerReason` (`server/ai.js:30-35`) devuelve hasta 300 caracteres del error JSON recibido en `detail`.

### Impacto
- Fuga de claves de API de IA almacenadas en `config.json` aunque el cliente web nunca debería poder leerlas (`publicSettings` las oculta deliberadamente).
- Fuga de otras variables de entorno sensibles del servidor terminadas en `KEY` o `TOKEN`.
- Sondeo de servicios internos o acceso a endpoints de metadatos en entornos cloud.

### Plan de remediación
- [x] **Invalidar `apiKeyEnc` si cambia el origen de `baseUrl`:** Comparar `new URL(prev.baseUrl).origin !== url.origin`; si cambia y no se envió una nueva `apiKey`, eliminar `apiKeyEnc`.
- [x] **Restringir `apiKeyEnv` mediante lista blanca o verificación:**
  - Lista blanca opcional `AI_ALLOWED_ENV` + ampliación de `BLOCKED_ENV_NAME` en `server/routes/ai.js`.
  - Confirmación de contraseña actual (con `loginLimiter`) en `POST /api/ai/settings` al añadir/modificar `apiKeyEnv`, cambiar el origen de `baseUrl` de un proveedor con `apiKeyEnv`, o añadir/cambiar una URL local/privada/HTTP.
- [x] **Mitigar SSRF en `server/ai.js` y `server/aiNet.js`:**
  - Resolución DNS con `dns.lookup` antes de conectar y fijación de la IP validada (`lookup` en `http.request`/`https.request`) sin seguir redirecciones `3xx`.
  - Bloqueo permanente de metadatos cloud (`169.254.0.0/16`, `100.100.100.200`, `fe80::/10`, `fd00:ec2::254`, `metadata.google.internal`...), `0.0.0.0/8`, `::`, multicast y credenciales en URL.
  - Variable `AI_ALLOW_PRIVATE_URLS` en `server/limits.js` (y `.env.example`) para bloquear también loopback/RFC1918 si se pone a `0`.
- [x] **Actualizar `web/src/components/AiSettings.tsx`:** Aviso cuando cambia el origen de `baseUrl` sobre una clave guardada y campo de contraseña actual cuando el cambio requiere confirmación.

---

## 🟠 VULN-02 — Condición de carrera (TOCTOU) en códigos de recuperación 2FA y `config.json`

- **Severidad:** Media
- **Categoría:** CWE-362 (Concurrent Execution using Shared Resource with Improper Synchronization)
- **Archivos afectados:**
  - `server/routes/auth.js` (líneas `33-58`)
  - `server/routes/settings.js` (líneas `99-136`, `222-253`)

### Descripción técnica

En Node.js, la ejecución entre dos `await` es síncrona, pero cualquier lectura hecha **antes** de un `await` queda potencialmente obsoleta tras reanudar la función.

1. **Reutilización concurrente de códigos de recuperación en login (`server/routes/auth.js:34-52`):**
   ```js
   const config = JSON.parse(readFileSync(configPath, 'utf8'));

   if (!(await verifyPassword(password, config.passwordHash))) { // <-- punto de suspensión
     ...
   }

   if (otpEnabled(config)) {
     ...
     const check = checkSecondFactor(config, dataDir, code);
     ...
     if (check.cfg !== config) writeFileAtomic(configPath, JSON.stringify(check.cfg, null, 2));
   }
   ```
   Si dos peticiones `POST /api/auth/login` llegan concurrentemente con el mismo código de recuperación de un solo uso:
   - Ambas leen `config` con el código aún sin usar antes de suspenderse en `await verifyPassword(...)`.
   - Ambas pasan `verifyPassword` y reanudan con su copia local de `config`.
   - Ambas ejecutan `checkSecondFactor` sobre esa copia obsoleta, aceptando el mismo código dos veces y creando dos sesiones (además, la segunda petición o una concurrente puede sobrescribir `config.json` con códigos ya consumidos por la primera).

2. **Mismo patrón en `withOtpConfirmation` (`server/routes/settings.js:222-253`) y `POST /api/settings/vault` (`server/routes/settings.js:99-136`):**
   - `withOtpConfirmation` lee `cfg = getConfig()` en la línea `223` antes de `await verifyPassword(...)` (línea `234`), y luego ejecuta `checkSecondFactor(cfg, ...)` y `writeFileAtomic(configPath, ...)` sobre esa copia previa.
   - `POST /api/settings/vault` lee `cfg = getConfig()` en la línea `100` antes de `await verifyPassword(...)` (línea `109`), y en la línea `131` escribe `{ ...cfg, vaultPath: full }`, pudiendo pisar cambios ocurridos durante el `scrypt` (a diferencia de `POST /api/settings/password` en la línea `161`, que sí relee `getConfig()`).

### Impacto
- Un atacante con la contraseña y un código de recuperación robado/interceptado puede obtener múltiples sesiones o invalidar el consumo de un código de un solo uso.
- Pérdida silenciosa de cambios concurrentes en `config.json` (como códigos gastados, cambios de título, ajustes de IA, etc.).

### Plan de remediación
- [x] **Releer `config.json` después del `await verifyPassword`:**
  - En `server/routes/auth.js`: leer `config` antes del `scrypt` solo para obtener `passwordHash` (o releer `config` justo antes de `if (otpEnabled(config))` y volver a comprobar que `passwordHash` no haya cambiado mientras tanto).
  - En `server/routes/settings.js`: en `withOtpConfirmation` y en `POST /api/settings/vault`, volver a llamar a `getConfig()` tras el `await verifyPassword(...)` antes de validar el segundo factor y construir el objeto a persistir.
- [x] **Añadir un bloqueo/cola en memoria para escrituras a `config.json`:** En un helper compartido (p. ej. `updateConfig(dataDir, updater)`), garantizar que lectura + validación síncrona de 2FA + `writeFileAtomic` no se intercalen ni trabajen sobre copias viejas.
- [x] **Probar concurrencia:** Enviar dos `POST /api/auth/login` simultáneos con el mismo código de recuperación y verificar que exactamente uno responde `200` y el otro `401`.

---

## 🟠 VULN-03 — Falta de re-autenticación con contraseña en `otp/enable` y `download-vault?data=1`

- **Severidad:** Media
- **Categoría:** CWE-306 / CWE-620 (Missing Authentication for Critical Function / Unverified Password Change)
- **Archivos afectados:**
  - `server/routes/settings.js` (líneas `183-217`, `511-584`)
  - `web/src/components/settings/SecuritySection.tsx` (líneas `51-67`, `141-161`)
  - `web/src/components/settings/FilesSection.tsx` (líneas `271-273`, `340-357`)

### Descripción técnica

1. **Activación de 2FA sin confirmar contraseña (`POST /api/settings/otp/setup` y `POST /api/settings/otp/enable`):**
   El servidor ya exige contraseña actual para acciones críticas sobre la cuenta:
   - `POST /api/settings/vault` → exige `password` + `limiter`
   - `POST /api/settings/password` → exige `currentPassword` + `limiter`
   - `POST /api/settings/otp/disable` → exige `password` + `code` + `limiter`
   - `POST /api/settings/otp/recovery` → exige `password` + `code` + `limiter`
   
   Sin embargo, `POST /api/settings/otp/setup` (`server/routes/settings.js:183-198`) y `POST /api/settings/otp/enable` (`server/routes/settings.js:200-217`) solo verifican la cookie de sesión. Si alguien accede momentáneamente a un navegador desbloqueado o roba una cookie de sesión (vigente hasta 30 días), puede activar su propio TOTP sin conocer la contraseña y bloquear al dueño legítimo.

2. **Descarga conjunta de secretos cifrados y su clave de descifrado (`GET /api/settings/download-vault?data=1`):**
   En `server/routes/settings.js:570-576`:
   ```js
   if (includeData) {
     // Solo los archivos sueltos de data/: se omiten las copias de seguridad (data/backups) y los temporales
     for (const entry of readdirSync(dataDir, { withFileTypes: true })) {
       if (!entry.isFile() || entry.name.endsWith('.tmp')) continue;
       archive.file(join(dataDir, entry.name), { name: `data/${entry.name}` });
     }
   }
   ```
   Con una única petición `GET` (sin pedir contraseña ni 2FA), cualquiera con sesión abierta descarga un ZIP que contiene simultáneamente:
   - `data/.secrets-key` (clave maestra AES-256-GCM en claro)
   - `data/.secret` (secreto HMAC de firma de cookies)
   - `data/config.json` (hash de contraseña + `otp.secretEnc` + `ai.providers.*.apiKeyEnc`)
   - `data/sync.json` (`github.tokenEnc`, PAT de GitHub cifrado)
   - `data/sessions.json`

   Al empaquetar `.secrets-key` junto con los valores cifrados, el cifrado en reposo pierde todo efecto frente a un robo temporal de sesión: el atacante obtiene al instante en claro el token de GitHub, las claves de IA y el secreto TOTP (además de `.secret`).

### Impacto
- Secuestro/bloqueo de cuenta (*denial of access*) mediante activación no autorizada de 2FA.
- Compromiso total de credenciales externas (GitHub PAT, API keys de IA, semilla TOTP) desde una sesión sin conocer la contraseña del usuario.

### Plan de remediación
- [x] **Proteger `POST /api/settings/otp/enable` (y opcionalmente `/otp/setup`) con contraseña actual:**
  - Usar `limiter.begin(req.ip)` y `verifyPassword(req.body?.password, cfg.passwordHash)` igual que en `POST /vault` y `POST /password`.
  - Añadir el campo de contraseña actual en el formulario de activación de `TwoFactorSection` (`web/src/components/settings/SecuritySection.tsx`).
- [x] **Proteger `download-vault?data=1`:**
  - Exigir confirmación de contraseña (y código OTP si 2FA está activo) mediante un endpoint `POST` (por ejemplo, generando un token de descarga de un solo uso y corta duración tras verificar credenciales, o enviando el ZIP como respuesta a un `POST` tras confirmar la contraseña en un diálogo de `FilesSection.tsx`).
  - Evaluar **excluir `.secrets-key` y `.secret`** por defecto de `?data=1` (o exigir una casilla explícita con advertencia) si el usuario usa `SECRETS_KEY`/`COOKIE_SECRET` o backups en disco separados.

---

## 🟠 VULN-04 — Omisión de `remoteImages` en la CSP de exportación a PDF (fuga de IP)

- **Severidad:** Media
- **Categoría:** CWE-200 / CWE-359 (Privacy Violation / Bypass de política de privacidad)
- **Archivos afectados:**
  - `server/routes/files.js` (líneas `50-53`, `56-77`, `137`)
  - `server/security.js` (líneas `27-29`, `46-49`)

### Descripción técnica

En `server/security.js:27-29`, Obsidita bloquea intencionadamente las imágenes externas cuando `cfg.remoteImages` es `false` para evitar que enlaces `![](https://...)` actúen como píxeles de rastreo y filtren la IP del usuario a servidores externos:
```js
`img-src 'self' data: blob:${remoteImages ? ' https:' : ''}`
```
Sin embargo, en `server/routes/files.js:52`:
```js
const PRINT_CSP = `default-src 'none'; script-src ${scriptHash(PRINT_SCRIPT)}; style-src 'unsafe-inline'; img-src 'self' data: https:; frame-ancestors 'none'`;
```
`PRINT_CSP` es una constante estática que **siempre** permite `https:` en `img-src`, sin consultar `cfg?.remoteImages === true`. Al abrir una nota para imprimir/exportar a PDF (`GET /api/files/export-pdf/:filePath` o `GET /pdf/:name`), el navegador realiza peticiones HTTP hacia cualquier imagen `https://` de la nota.

### Impacto
- Un tercero que haya incluido una imagen remota en una nota compartida/sincronizada puede registrar la IP y momento de lectura del usuario al exportar a PDF, eludiendo la configuración de privacidad.

### Plan de remediación
- [x] Reemplazar la constante `PRINT_CSP` por una función `printCsp(remoteImages)` en `server/routes/files.js` que solo incluya `https:` en `img-src` cuando `cfg?.remoteImages === true`.
- [x] Verificar con una nota que contenga `![test](https://example.com/pixel.png)`: con `remoteImages: false`, la cabecera `Content-Security-Policy` de `/api/files/export-pdf/...` y `/pdf/...` debe bloquear la petición en el navegador.

---

## 🟡 VULN-05 — Evasión de la lista blanca `uploadExtensions` al subir adjuntos por nota

- **Severidad:** Baja
- **Categoría:** CWE-434 (Unrestricted Upload of File with Dangerous Type)
- **Archivos afectados:**
  - `server/routes/files.js` (líneas `154-170`)
  - `server/uploads.js` (líneas `1-26`)

### Descripción técnica

En `POST /api/files/upload` (`server/routes/files.js:161-168`):
```js
let folder;
if (req.query.folder !== undefined) {
  if (!isUploadable(cfg, name)) throw new Error('Tipo de archivo no permitido');
  folder = String(req.query.folder).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
} else {
  folder = vault.attachmentFolder(cfg.vaultPath, note);
}
res.json({ path: vault.saveAttachment(cfg.vaultPath, folder, name, req.body) });
```
La función `isUploadable(cfg, name)` únicamente se comprueba cuando se proporciona `req.query.folder`. Si un cliente omite `folder` y envía `?note=...&name=payload.html` (o `.sh`, `.exe`, `.js`), el servidor guarda el archivo sin validar su extensión.

> **Nota mitigadora:** En el servidor web, `GET /api/files/raw/:filePath` (`server/routes/files.js:123-131`) responde con `X-Content-Type-Options: nosniff` y `Content-Security-Policy: ...; sandbox` para todo lo que no sea `.pdf`, lo que impide la ejecución de scripts en el origen de Obsidita. No obstante, sí invalida el control administrativo `uploadExtensions` y permite introducir ficheros arbitrarios si la bóveda se sincroniza con equipos de escritorio.

### Plan de remediación
- [x] Decidir el criterio deseado para adjuntos pegados en notas:
  - Si deben respetar la misma política `uploadExtensions` (o una lista específica de adjuntos seguros como imágenes/PDF/audio/vídeo), comprobar `isUploadable(cfg, name)` también en la rama `else` de `POST /api/files/upload`.
- [x] Asegurar que en el frontend (`web/src/imageUpload.ts`) las extensiones por defecto de subida de adjuntos sigan funcionando sin errores si se activa esta validación.

---

## 🔵 VULN-06 — Endurecimiento del limitador de login y ruta de setup

- **Severidad:** Baja / Informativa
- **Categoría:** CWE-307 (Improper Restriction of Excessive Authentication Attempts)
- **Archivos afectados:**
  - `server/sessions.js` (líneas `116-203`)
  - `server/index.js` (líneas `62-80`, `310-321`)
  - `server/routes/setup.js` (líneas `20-32`, `56-121`)

### Descripción técnica

1. **Estado del `loginLimiter` volátil:** Los intentos fallidos y bloqueos (`attempts`, `global`) viven solo en memoria RAM (`new Map()`). Un reinicio del servicio (crash, despliegue, `systemctl restart`) borra los bloqueos activos.
2. **Riesgo de spoofing si `TRUST_PROXY` se usa sin aislar `HOST`:** Si el administrador configura `TRUST_PROXY=1` pero deja `HOST` sin definir (escuchando en `0.0.0.0`), cualquier atacante que conecte directo al puerto `3000` saltándose el proxy inverso puede falsificar `X-Forwarded-For` para rotar la IP vista por `req.ip` y sortear el límite por IP (`MAX_FAILS = 5`), quedando solo el límite global (`GLOBAL_MAX_FAILS = 50`). *(Nota: `server/index.js` ya emite avisos útiles cuando falta `HOST=127.0.0.1` o `TRUST_PROXY`.)*
3. **Sin rate limiting en `POST /api/setup/init`:** Aunque `setupToken` tiene 96 bits de entropía (`crypto.randomBytes(12).toString('hex')`), `POST /api/setup/init` no usa `limiter`, permitiendo realizar múltiples peticiones antes de que el servidor esté configurado.

### Plan de remediación
- [x] Aplicar `loginLimiter` también a `POST /api/setup/init` (`server/routes/setup.js`) para bloquear rápidamente intentos repetidos con `setupToken` incorrecto.
- [x] Emitir una advertencia específica al arrancar en `server/index.js` si `TRUST_PROXY` está definido pero `HOST` no es loopback (`!host || !isLoopback(host)`), ya que en esa combinación `X-Forwarded-For` sería falsificable desde fuera del proxy.
- [ ] *(Opcional)* Persistir bloqueos activos en `data/` o invalidar/regenerar `setupToken` tras *N* intentos fallidos consecutivos.

---

## 🔵 VULN-07 — Directivas ejecutables en `.git/config` preexistente durante la sincronización

- **Severidad:** Baja / Defensa en profundidad
- **Categoría:** CWE-78 / CWE-426 (Untrusted Search Path / Command Execution via Git Config)
- **Archivos afectados:**
  - `server/sync.js` (líneas `74-92`, `184-185`, `218-220`)

### Descripción técnica

`gitEnv` (`server/sync.js:74-92`) ya desactiva `core.hooksPath` (`/dev/null`) y `core.fsmonitor` (`false`), y `noteAtCommit` añade `--no-ext-diff --no-textconv`.  
Sin embargo, si una bóveda ya contenía un directorio `.git/` previo en disco (por ejemplo, descargada o copiada de una fuente no confiable) con un `.git/config` malicioso, otras directivas de configuración de Git como `filter.<nombre>.clean`, `filter.<nombre>.smudge`, `core.sshCommand`, `core.askPass`, `credential.helper`, `core.pager` o `protocol.*.allow` no están neutralizadas en `gitEnv`.

> **Alcance real:** Git no descarga `.git/config` desde el repositorio remoto en GitHub, por lo que esto solo aplica si el `.git/config` local en disco ya venía manipulado antes de activar la sincronización.

### Plan de remediación
- [ ] Añadir en `gitEnv` (`server/sync.js:75-85`) variables de entorno / pares `GIT_CONFIG_*` defensivos adicionales, por ejemplo:
  - `GIT_ASKPASS=/bin/false` y `SSH_ASKPASS=/bin/false`
  - `GIT_PAGER=cat` y `core.pager=cat`
  - `credential.helper=` (vacío)
  - `protocol.ext.allow=never` y `protocol.file.allow=never`
  - `core.sshCommand=false`

---

## 🔵 VULN-08 — Endurecimiento menor (`.trash`, colisión de `id` en DOM y `/convert-image`)

- **Severidad:** Baja / Calidad de seguridad
- **Archivos afectados:**
  - `server/vault.js` (líneas `20-44`)
  - `web/src/htmlBlocks.ts` (líneas `93-122`)
  - `web/src/customCss.ts` (línea `13`)
  - `web/src/serverFonts.ts` (línea `43`)
  - `server/index.js` (línea `222`)

### Detalles y remediación

1. **Acceso directo a `.trash` en `guardPath` (`server/vault.js:32`):**
   - `guardPath` bloquea `.obsidian` y `.git`, pero no `.trash`. Como resultado, rutas como `/api/files/read/.trash%2F.index.json` o `/api/files/write/.trash%2F...` son aceptadas por `guardPath` (aunque `restoreFromTrash` vuelve a validar las rutas extraídas de `.index.json`).
   - [x] Evaluar incluir `.trash` en `['.obsidian', '.git', '.trash']` dentro de `guardPath`, ya que la papelera tiene su propia API dedicada (`/api/files/trash*`). *(Nota: comprobar antes si `convert-image` o alguna otra ruta usa `guardPath` sobre `.trash` — no parece el caso, pues todas usan `trashDir`.)*

2. **Posible colisión de `id` en `customCss.ts` y `serverFonts.ts` (`web/src/htmlBlocks.ts:104`):**
   - `BASE_ALLOWED_ATTR` permite el atributo `id` en el HTML de las notas cuando `renderHtml` está activo. Si una nota contiene `<div id="custom-css">` o `<div id="server-fonts">` y el elemento `<style>` correspondiente aún no estaba en `<head>`, `document.getElementById('custom-css')` (`web/src/customCss.ts:13`) o `document.getElementById('server-fonts')` (`web/src/serverFonts.ts:43`) seleccionaría el nodo dentro de la nota. No produce XSS (usan `.textContent`), pero rompe la aplicación del estilo.
   - [x] Cambiar `document.getElementById(STYLE_ID)` por `document.head.querySelector(\`style#${STYLE_ID}\`)` en `customCss.ts` y `serverFonts.ts`.

3. **Middleware `noteJson` en `/api/files/convert-image` (`server/index.js:222`):**
   - En `server/index.js:222`, `noteJson` solo se salta para `req.path.toLowerCase() === '/upload'`, pero `/convert-image` también usa `express.raw({ type: () => true })` en `server/routes/files.js:177`. Si llegase una petición con `Content-Type: application/json`, el middleware previo consumiría el cuerpo.
   - [x] Saltar `noteJson` tanto para `/upload` como para `/convert-image` en `server/index.js:222`.

---

## ✅ Orden sugerido de ejecución

1. **Fase 1 (Crítica / Alta):** `VULN-01` (proteger `apiKeyEnc`, lista blanca/protección de `apiKeyEnv` y bloqueo de metadatos SSRF).
2. **Fase 2 (Autenticación y secretos):** `VULN-02` (TOCTOU en `config.json`) y `VULN-03` (pedir contraseña en `otp/enable` y proteger `download-vault?data=1`).
3. **Fase 3 (Privacidad y uploads):** `VULN-04` (`PRINT_CSP` según `remoteImages`) y `VULN-05` (`isUploadable` en adjuntos de notas).
4. **Fase 4 (Endurecimiento):** `VULN-06`, `VULN-07` y `VULN-08`.
