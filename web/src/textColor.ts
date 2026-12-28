// Solo se admite este formato concreto cuando el HTML general está desactivado.
export const colorSpan = /<span style="color: (#[0-9a-fA-F]{6});">((?:(?!<span\b|<\/span>)[^\n])*)<\/span>/g;
export const colorAtStart = new RegExp('^' + colorSpan.source);
const closeLength = '</span>'.length;
const wrap = (text: string, color: string | null) =>
  color && text ? `<span style="color: ${color};">${text}</span>` : text;

// Divide los tramos que cruzan los límites de la selección para no anidar colores.
export function colorRange(line: string, from: number, to: number, color: string | null, placeholder: string) {
  let left = line.slice(0, from);
  let right = line.slice(to);
  let text = '';
  let pos = from;
  for (const match of line.matchAll(colorSpan)) {
    const start = match.index!;
    const end = start + match[0].length;
    if (end <= from || start >= to) continue;
    const body = end - closeLength - match[2].length;
    if (from === to) {
      from = body;
      to = body + match[2].length;
      pos = from;
    }
    const a = Math.max(0, from - body);
    const b = Math.max(0, to - body);
    if (start < from) left = line.slice(0, start) + wrap(match[2].slice(0, a), match[1]);
    if (end > to) right = wrap(match[2].slice(b), match[1]) + line.slice(end);
    text += line.slice(pos, Math.max(pos, start)) + match[2].slice(a, b);
    pos = end;
  }
  text += line.slice(pos, to);
  if (!text && from === to && color) text = placeholder;
  const marked = wrap(text, color);
  const anchor = left.length + (marked === text ? 0 : marked.length - text.length - closeLength);
  return { value: left + marked + right, anchor, head: anchor + text.length };
}
