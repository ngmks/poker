import { CHOICES, changeSettings, DEFAULTS, onSettings, settings, type ChoiceId, type SwitchId } from '../settings';
import { dialog, h } from './dom';
import { s } from './svg';

/** Apparence et affichages : tout passe par des attributs de la page, lus par style.css, donc changer un réglage agit aussitôt. */
function applySettings(): void {
  const { dataset } = document.documentElement;
  for (const k of ['felt', 'room', 'back', 'deck'] as const) dataset[k] = settings[k];
  dataset.insight = settings.insight ? settings.insightWhen : 'non';
  dataset.hide = (['motion', 'made', 'feed', 'marks', 'quota'] as const).filter((k) => !settings[k]).join(' ');
}
export function startSettings(): void {
  applySettings();
  onSettings(applySettings);
}

/** Un interrupteur ou un choix, et de quoi le remettre en accord avec les réglages. */
interface Row { el: HTMLElement; sync: () => void }

function toggle(id: SwitchId, label: string, hint?: string): Row {
  const el = h('button', { type: 'button', class: 'switch', role: 'switch', onclick: () => changeSettings({ [id]: !settings[id] }) },
    h('span', {}, h('strong', {}, label), !!hint && h('small', {}, hint)), h('i', { 'aria-hidden': 'true' }));
  return { el, sync: () => el.setAttribute('aria-checked', String(settings[id])) };
}

function choice(id: ChoiceId, label: string, { hint, swatch }: { hint?: string; swatch?: boolean } = {}): Row {
  const options = Object.entries(CHOICES[id]);
  const buttons = options.map(([value, text]) => h('button', { type: 'button', 'data-value': value, onclick: () => changeSettings({ [id]: value }) },
    swatch && h('i', { class: `swatch ${id}-${value}`, 'aria-hidden': 'true' }), h('span', {}, text)));
  const el = h('div', { class: 'choice', role: 'group', 'aria-label': label },
    h('strong', {}, label), !!hint && h('small', {}, hint), h('div', { class: swatch ? 'swatches' : 'segments' }, ...buttons));
  return { el, sync: () => buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.value === settings[id]))) };
}

async function reset(): Promise<void> {
  const answer = await dialog('Tout remettre par défaut ?', [h('p', {}, 'Tes réglages seront perdus. Tes parties, tes marqueurs et ta connexion ne changent pas.')],
    [{ label: 'Annuler', value: 'no' }, { label: 'Remettre', value: 'yes', primary: true }]);
  if (answer === 'yes') changeSettings(DEFAULTS);
}

/** Menu Paramètres : chaque changement s'applique et s'enregistre tout de suite. */
export async function settingsDialog(): Promise<void> {
  const rows: Row[] = [];
  const add = (...list: Row[]) => list.map((r) => (rows.push(r), r.el));
  const section = (title: string, hint: string, ...children: (Node | false)[]) => h('section', {}, h('h3', {}, title), !!hint && h('p', {}, hint), ...children);

  const inside = h('div', { class: 'inside' }, ...add(
    choice('insightWhen', 'Quand l’ouvrir'),
  ), h('h4', {}, 'Ce que la fenêtre affiche'), ...add(
    toggle('showCards', 'Ses cartes'),
    toggle('showProfile', 'Son niveau et son style'),
    toggle('showScene', 'La situation', 'Cartes du tableau, pot et montant à suivre'),
    toggle('showOdds', 'Ses chances de gagner', 'Le calcul et le prix à payer'),
    toggle('showRules', 'Le choix du coup', 'Règles suivies, modèle appelé, montant, corrections'),
    toggle('showTraits', 'L’effet de son caractère', 'Laisse deviner son niveau et son style'),
    toggle('showSent', 'Les textes envoyés à l’IA', 'Peuvent contenir ses cartes, son niveau et son style'),
    toggle('showReceived', 'Les réponses de l’IA', 'Le raisonnement peut citer ses cartes et son style'),
  ));

  const body = h('div', { class: 'settings' },
    section('Décisions des adversaires', 'Pour comprendre comment ils jouent. Absent des parties entre amis.',
      ...add(toggle('insight', 'Bouton « Décisions »', 'Près de chaque adversaire, à la table')), inside),
    section('Apparence', '', ...add(
      choice('felt', 'Tapis', { swatch: true }),
      choice('room', 'Salle', { swatch: true }),
      choice('back', 'Dos des cartes', { swatch: true }),
      choice('deck', 'Couleurs des cartes', { hint: 'Avec quatre, les carreaux sont bleus et les trèfles verts.' }),
    )),
    section('Rythme', '', ...add(
      choice('pace', 'Vitesse du jeu'),
      choice('next', 'Main suivante automatique'),
      toggle('motion', 'Animations'),
      toggle('awake', 'Garder l’écran allumé', 'Pendant la partie, si ton téléphone le permet'),
    )),
    section('À la table', '', ...add(
      toggle('confirmAllIn', 'Confirmer avant un tapis'),
      toggle('made', 'Nom de ta combinaison', 'Sous tes cartes'),
      toggle('feed', 'Récit de la main', 'En bas, pendant que les autres jouent'),
      toggle('marks', 'Tes marqueurs', 'Masqués, ils restent enregistrés'),
      toggle('quota', 'Quota ou code de la table', 'En haut à droite'),
    )),
    section('Prochaine partie', 'La partie en cours garde ses règles.', ...add(
      choice('stack', 'Jetons de départ'),
      choice('every', 'Hausse des blinds', { hint: 'En tournoi, « Jamais » devient 16 mains.' }),
    )),
    h('button', { type: 'button', class: 'link', onclick: () => void reset() }, 'Tout remettre par défaut'));

  const sync = () => {
    rows.forEach((r) => r.sync());
    inside.hidden = !settings.insight;
  };
  sync();
  const off = onSettings(sync);
  await dialog('Paramètres', [body], [{ label: 'Fermer', value: 'ok', primary: true }]);
  off();
}

const gear = () => s('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' },
  ...[0, 45, 90, 135].map((a) => s('rect', { x: 10, y: 1.5, width: 4, height: 21, rx: 1.4, fill: 'currentColor', transform: `rotate(${a} 12 12)` })),
  s('circle', { cx: 12, cy: 12, r: 5.4, fill: 'none', stroke: 'currentColor', 'stroke-width': 4.4 }));

export function settingsButton(): HTMLElement {
  return h('button', { type: 'button', class: 'icon gear', 'aria-label': 'Paramètres', onclick: () => void settingsDialog() }, gear());
}
