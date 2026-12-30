type Attrs = Record<string, string | number>;

/** Élément SVG. Comme `h`, ne lit jamais de texte comme du HTML. */
export function s(tag: string, attrs: Attrs = {}, ...children: (Node | false)[]): SVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...children.filter((c): c is Node => c !== false));
  return el;
}
