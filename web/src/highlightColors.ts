const colors = new Map([
  ['🔴', 'red'],
  ['🟠', 'orange'],
  ['🟡', 'yellow'],
  ['🟢', 'green'],
  ['🔵', 'blue'],
  ['🟣', 'purple'],
]);

// Los seis círculos ocupan dos unidades UTF-16. Si están solos son contenido.
export function highlightColor(prefix: string, length: number) {
  return length > 2 ? colors.get(prefix) : undefined;
}
