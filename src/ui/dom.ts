type Child = Node | string | null | false | undefined;
type Props = Record<string, unknown>;

/** Crée un élément. Le texte passe toujours par des nœuds texte : aucune réponse d'un modèle n'est lue comme du HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'value') (el as HTMLInputElement).value = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...children.filter((c): c is Node | string => c !== null && c !== false && c !== undefined));
  return el;
}

export const formatChips = (n: number) => n.toLocaleString('fr-FR');

export function dialog(title: string, body: Child[], actions: { label: string; primary?: boolean; value: string }[]): Promise<string> {
  return new Promise((resolve) => {
    const d = h('dialog', { 'aria-label': title },
      h('h2', { tabindex: -1, autofocus: true }, title), ...body,
      h('div', { class: 'dialog-actions' }, ...actions.map((a) =>
        h('button', { class: a.primary ? 'btn primary' : 'btn', onclick: () => d.close(a.value) }, a.label))));
    d.addEventListener('cancel', (e) => e.preventDefault());
    d.addEventListener('close', () => {
      d.remove();
      resolve(d.returnValue);
    });
    document.body.append(d);
    d.showModal();
  });
}
