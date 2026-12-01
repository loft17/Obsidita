import express, { Router } from 'express';
import { statSync, readdirSync } from 'fs';
import { join } from 'path';
import * as vault from '../vault.js';
import { prepareLinkUpdate } from '../links.js';
import { remapBookmarks } from '../bookmarks.js';
import { remapLinks } from '../shortLinks.js';
import { publicError, scriptHash } from '../security.js';
import { MAX_UPLOAD_MB } from '../limits.js';
import { isUploadable } from '../uploads.js';
import { loadZipArchive, ZIP_LEVEL } from '../lazy.js';
import { renderPrintMarkdown } from '../printMarkdown.js';
import { createLogger } from '../logger.js';
const log = createLogger('Files');

// Frontmatter YAML al inicio de la nota (se omite en la exportación)
const FRONTMATTER = /^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/;

const PRINT_STYLES = `
  body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; line-height: 1.6; color: #222; max-width: 900px; margin: 0 auto; padding: 32px; }
  h1 { font-size: 28px; margin: 0 0 0.6em; }
  h2 { font-size: 22px; margin: 1em 0 0.5em; border-bottom: 1px solid #ddd; padding-bottom: 0.3em; }
  h3 { font-size: 18px; margin: 0.8em 0 0.4em; }
  code { background: #f3f3f3; padding: 2px 5px; border-radius: 3px; font-family: Consolas, 'Courier New', monospace; font-size: 0.9em; }
  pre { background: #f3f3f3; padding: 12px; border-radius: 5px; white-space: pre-wrap; word-break: break-word; }
  pre code { background: transparent; padding: 0; }
  blockquote { border-left: 4px solid #ddd; margin: 1em 0; padding-left: 14px; color: #555; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; }
  th, td { border: 1px solid #ccc; padding: 6px 10px; text-align: left; }
  th { background: #f3f3f3; }
  img { max-width: 100%; }
  hr { border: none; border-top: 1px solid #ccc; margin: 2em 0; }
  img { display: block; margin: 0.8em auto; break-inside: avoid; }
  .missing-image { color: #888; font-style: italic; }
  .wikilink { color: inherit; }
  .callout { border: 1px solid #ddd; border-left: 4px solid #3b82f6; border-radius: 4px; background: #f5f9ff; padding: 10px 14px; margin: 1em 0; break-inside: avoid; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .callout[data-callout="tip"], .callout[data-callout="success"] { border-left-color: #16a34a; background: #f1faf4; }
  .callout[data-callout="question"], .callout[data-callout="warning"] { border-left-color: #d97706; background: #fdf8ef; }
  .callout[data-callout="failure"], .callout[data-callout="danger"], .callout[data-callout="bug"] { border-left-color: #dc2626; background: #fdf2f2; }
  .callout[data-callout="quote"], .callout[data-callout="example"], .callout[data-callout="abstract"] { border-left-color: #7c3aed; background: #f8f5fe; }
  .callout-title { font-weight: 600; margin-bottom: 0.3em; }
  .callout-content > :first-child { margin-top: 0; }
  .callout-content > :last-child { margin-bottom: 0; }
  @media print { body { padding: 0; } }
`;

const escapeHtml = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const PRINT_SCRIPT = "window.addEventListener('load', function () { setTimeout(function () { window.print(); }, 300); });";
// La página de exportación solo puede ejecutar su script de impresión y respeta remoteImages
const printCsp = (remoteImages) =>
  `default-src 'none'; script-src ${scriptHash(PRINT_SCRIPT)}; style-src 'unsafe-inline'; img-src 'self' data:${remoteImages ? ' https:' : ''}; frame-ancestors 'none'`;

// Página imprimible de la nota `filePath` (ruta dentro del vault). La usan la ruta de la API
// y la ruta corta /pdf/<nota>.md de index.js
export const sendPrintPage = async (cfg, filePath, res) => {
  const raw = vault.readFile(cfg.vaultPath, filePath);
  const body = raw.replace(FRONTMATTER, '');
  // Rutas de los adjuntos del vault (imágenes) para resolver ![[...]] como en la vista de lectura
  const files = vault.listTree(cfg.vaultPath).filter((item) => item.type !== 'folder').map((item) => item.path);
  const title = escapeHtml(filePath.split('/').pop().replace(/\.md$/i, ''));
  const html = await renderPrintMarkdown(body, filePath, files);
  res.set('Content-Security-Policy', printCsp(cfg?.remoteImages === true));
  res.type('html').send(`<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>${title}</title>
<style>${PRINT_STYLES}</style>
</head>
<body>
<h1>${title}</h1>
${html}
<script>${PRINT_SCRIPT}</script>
</body>
</html>`);
};

// Página imprimible de la nota cuyo nombre (sin carpetas) es `name`, p. ej. "Mi nota.md".
// Si hay varias notas con ese nombre en carpetas distintas no se adivina cuál: se responde 409
export const sendPrintPageByName = async (cfg, name, res) => {
  const matches = vault.listTree(cfg.vaultPath).filter((item) => item.type === 'file' && item.name === name);
  if (matches.length === 0) return res.status(404).type('text').send('Nota no encontrada');
  if (matches.length > 1) {
    return res
      .status(409)
      .type('text')
      .send(`Hay ${matches.length} notas llamadas "${name}" en distintas carpetas:\n${matches.map((m) => m.path).join('\n')}`);
  }
  return sendPrintPage(cfg, matches[0].path, res);
};

export default (dataDir, getConfig) => {
  const router = Router();

  // Ejecuta una operación sobre la bóveda configurada y responde JSON
  const withVault = (handler) => async (req, res) => {
    try {
      const cfg = getConfig();
      if (!cfg) return res.status(400).json({ error: 'Not configured' });
      await handler(cfg, req, res);
    } catch (err) {
      res.status(400).json({ error: publicError(err) });
    }
  };

  router.get('/tree', withVault((cfg, req, res) => res.json(vault.listTree(cfg.vaultPath))));

  // El sondeo de cambios externos de la web (cada 15 s) lee la nota abierta entera para saber si
  // sigue igual. Con la versión conocida (?version=) se compara contra la del servidor y, si
  // coincide, se responde 304 sin contenido: solo viaja el hash, no la nota
  router.get('/read/:filePath', withVault((cfg, req, res) => {
    res.set('Cache-Control', 'no-store');
    const content = vault.readFile(cfg.vaultPath, req.params.filePath);
    const version = vault.contentVersion(content);
    if (req.query.version === version) return res.status(304).end();
    res.json({ content, version });
  }));

  // Archivos binarios del vault (imágenes adjuntas a las notas)
  router.get('/raw/:filePath', withVault((cfg, req, res) => {
    const fullPath = vault.resolveFile(cfg.vaultPath, req.params.filePath);
    res.set('X-Content-Type-Options', 'nosniff');
    if (/\.pdf$/i.test(fullPath)) {
      // El visor de PDF nativo del navegador no funciona con `sandbox`; se permite incrustarlo
      // solo desde la propia web (el iframe de PdfViewer)
      res.set({ 'Content-Security-Policy': "frame-ancestors 'self'", 'X-Frame-Options': 'SAMEORIGIN' });
    } else {
      // Un SVG abierto directamente no debe poder ejecutar scripts
      res.set('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    }
    res.sendFile(fullPath, { dotfiles: 'allow' }, (err) => {
      if (err && !res.headersSent) res.status(err.statusCode || 404).json({ error: 'Not found' });
    });
  }));

  router.get('/export-pdf/:filePath', withVault((cfg, req, res) => sendPrintPage(cfg, req.params.filePath, res)));

  // 409 si la nota ha cambiado desde `baseVersion`: el cliente decide qué versión conservar
  router.post('/write/:filePath', withVault((cfg, req, res) => {
    const { content, baseVersion } = req.body;
    if (typeof content !== 'string') throw new Error('Contenido no válido');
    try {
      const version = vault.writeFile(cfg.vaultPath, req.params.filePath, content, baseVersion);
      res.json({ success: true, version });
    } catch (err) {
      if (!(err instanceof vault.ConflictError)) throw err;
      res.status(409).json({ error: 'conflict', content: err.content, version: err.version });
    }
  }));

  // Sube un adjunto de la nota `note` (cuerpo binario); la carpeta destino sale de los ajustes.
  // Con `folder` (arrastrar archivos al explorador) se guarda en esa carpeta, y solo con las extensiones permitidas
  router.post(
    '/upload',
    express.raw({ type: () => true, limit: MAX_UPLOAD_MB * 1024 * 1024 }),
    withVault((cfg, req, res) => {
      const note = String(req.query.note || '');
      const name = String(req.query.name || '');
      if (!name || !Buffer.isBuffer(req.body) || !req.body.length) throw new Error('Archivo vacío');
      if (!isUploadable(cfg, name)) throw new Error('Tipo de archivo no permitido');
      let folder;
      if (req.query.folder !== undefined) {
        folder = String(req.query.folder).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
      } else {
        folder = vault.attachmentFolder(cfg.vaultPath, note);
      }
      res.json({ path: vault.saveAttachment(cfg.vaultPath, folder, name, req.body) });
    })
  );

  // Convierte una imagen del vault: guarda `req.body` como `name` en la misma carpeta, reescribe
  // los enlaces de todo el vault hacia el archivo nuevo y manda el original a la papelera.
  // `path`: imagen original; `name`: nombre nuevo con su extensión (p. ej. "foto.webp")
  router.post(
    '/convert-image',
    express.raw({ type: () => true, limit: MAX_UPLOAD_MB * 1024 * 1024 }),
    withVault((cfg, req, res) => {
      const oldPath = String(req.query.path || '');
      const name = String(req.query.name || '');
      if (!oldPath || !name || !Buffer.isBuffer(req.body) || !req.body.length) throw new Error('Archivo vacío');
      if (!/\.(png|jpe?g|webp|bmp)$/i.test(name)) throw new Error('Formato de imagen no válido');
      if (!/\.(png|jpe?g|webp|bmp|gif|svg|avif|ico)$/i.test(oldPath)) throw new Error('No es una imagen');
      try {
        if (statSync(vault.resolveFile(cfg.vaultPath, oldPath)).isDirectory()) throw new Error();
      } catch {
        throw new Error('El archivo no existe');
      }
      const slash = oldPath.lastIndexOf('/');
      const folder = slash < 0 ? '' : oldPath.slice(0, slash);
      // La ruta se calcula antes de escribir: así el cambio de enlaces ve el archivo nuevo como destino
      const newPath = vault.newAttachmentPath(cfg.vaultPath, folder, name);
      const updateLinks = prepareLinkUpdate(cfg.vaultPath, oldPath, newPath);
      vault.writeAttachment(cfg.vaultPath, newPath, req.body);
      const updated = updateLinks();
      vault.deleteFile(cfg.vaultPath, oldPath);
      remapBookmarks(dataDir, oldPath, newPath);
      remapLinks(dataDir, oldPath, newPath);
      res.json({ success: true, path: newPath, updated });
    })
  );

  // Papelera: listar, restaurar a la ruta original, borrar definitivamente y vaciar.
  // Van por POST para no chocar con DELETE /:filePath (una nota llamada "trash")
  router.get('/trash', withVault((cfg, req, res) => res.json(vault.listTrash(cfg.vaultPath))));

  router.post('/trash/restore', withVault((cfg, req, res) => {
    res.json({ success: true, path: vault.restoreFromTrash(cfg.vaultPath, req.body.id) });
  }));

  router.post('/trash/delete', withVault((cfg, req, res) => {
    vault.purgeFromTrash(cfg.vaultPath, req.body.id);
    res.json({ success: true });
  }));

  router.post('/trash/empty', withVault((cfg, req, res) => {
    vault.emptyTrash(cfg.vaultPath);
    res.json({ success: true });
  }));

  router.delete('/:filePath', withVault((cfg, req, res) => {
    vault.deleteFile(cfg.vaultPath, req.params.filePath);
    res.json({ success: true });
  }));

  // `updated`: notas cuyos enlaces se han reescrito para seguir apuntando al archivo movido
  router.post('/rename', withVault((cfg, req, res) => {
    const { oldPath, newPath } = req.body;
    const updateLinks = prepareLinkUpdate(cfg.vaultPath, String(oldPath), String(newPath));
    vault.renameFile(cfg.vaultPath, oldPath, newPath);
    // Los marcadores de la nota (o de la carpeta y lo que contiene) siguen a la nueva ruta
    remapBookmarks(dataDir, String(oldPath), String(newPath));
    remapLinks(dataDir, String(oldPath), String(newPath));
    res.json({ success: true, updated: updateLinks() });
  }));

  router.post('/copy', withVault((cfg, req, res) => {
    res.json({ success: true, path: vault.copyFile(cfg.vaultPath, req.body.path) });
  }));

  router.post('/create-note', withVault((cfg, req, res) => {
    const { path, content = '' } = req.body;
    if (typeof content !== 'string') throw new Error('Contenido no válido');
    vault.createNote(cfg.vaultPath, path, content);
    res.json({ success: true });
  }));

  router.post('/create-folder', withVault((cfg, req, res) => {
    vault.createFolder(cfg.vaultPath, req.body.path);
    res.json({ success: true });
  }));

  // Descargar carpeta como ZIP
  router.get('/download-folder/:folderPath', withVault(async (cfg, req, res) => {
    const ZipArchive = await loadZipArchive();
    const folderPath = req.params.folderPath;
    const fullPath = vault.resolveFile(cfg.vaultPath, folderPath);
    const stat = statSync(fullPath);

    if (!stat.isDirectory()) {
      return res.status(400).json({ error: 'No es una carpeta' });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, -5);
    // Sin comillas ni caracteres raros: el nombre va dentro de la cabecera Content-Disposition
    const folderName = (folderPath.split('/').pop() || 'vault').replace(/[^\p{L}\p{N} ._-]/gu, '_') || 'vault';
    const filename = `${folderName}-${timestamp}.zip`;

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

    const archive = new ZipArchive({ zlib: { level: ZIP_LEVEL } });

    archive.on('error', (err) => {
      log.error('Archiver error:', err);
      if (!res.headersSent) {
        res.status(500).json({ error: publicError(err, 'No se pudo crear el archivo ZIP') });
      } else {
        res.destroy(err);
      }
    });

    res.on('close', () => {
      if (!res.writableFinished) archive.abort();
    });

    archive.pipe(res);

    const addDirToArchive = (dirPath, arcPath = '') => {
      const entries = readdirSync(dirPath, { withFileTypes: true });

      for (const entry of entries) {
        if (entry.isSymbolicLink()) continue;

        const entryPath = join(dirPath, entry.name);
        const archivePath = arcPath ? `${arcPath}/${entry.name}` : entry.name;

        if (entry.isDirectory()) {
          addDirToArchive(entryPath, archivePath);
        } else if (entry.isFile()) {
          archive.file(entryPath, { name: archivePath });
        }
      }
    };

    addDirToArchive(fullPath);
    archive.finalize();
  }));

  return router;
};
