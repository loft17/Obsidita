// Módulos pesados que solo se usan en acciones puntuales (exportar a PDF, descargar un ZIP):
// se cargan la primera vez que hacen falta en lugar de al arrancar, así el servidor ocupa
// menos memoria mientras no se usan. El render de PDF (markdown-it) se carga en printMarkdown.js

// Archiver 7 exporta una fábrica. Cada descarga necesita su propio flujo ZIP.
export async function createZipArchive() {
  const { default: archiver } = await import('archiver');
  return archiver('zip', { zlib: { level: 6 } });
}

// Cliente de IA (server/ai.js): solo se carga con la primera edición, y solo si hay proveedores
let aiPromise;
export const loadAi = () => (aiPromise ??= import('./ai.js'));
