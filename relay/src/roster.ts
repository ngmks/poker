/** Niveaux et styles : partagés par l'application (affichage) et le relais (choix du modèle, consignes). */

export const LEVELS = {
  debutant: {
    label: 'Débutant',
    model: '@cf/meta/llama-4-scout-17b-16e-instruct',
    modelLabel: 'Llama 4 Scout',
    effort: null,
    brief:
      "Tu joues comme un amateur du dimanche. Tu regardes surtout tes deux cartes et tu ne calcules pas les cotes. Tu surestimes les as faibles, les figures dépareillées et les petites paires, tu paies souvent « pour voir », tes montants de relance sont approximatifs et tu oublies que l'adversaire peut avoir mieux. Commets ces erreurs naturellement, sans les signaler.",
  },
  intermediaire: {
    label: 'Intermédiaire',
    model: '@cf/mistralai/mistral-small-3.1-24b-instruct',
    modelLabel: 'Mistral Small 3.1',
    effort: null,
    brief:
      "Tu es un joueur régulier de parties entre amis. Tu choisis tes mains de départ avec bon sens, tu compares le prix à payer à tes chances, et tu mises tes bonnes mains. Tu penses peu à ce que les autres croient de ton jeu et tu ajustes rarement ta stratégie.",
  },
  avance: {
    label: 'Avancé',
    model: '@cf/openai/gpt-oss-120b',
    modelLabel: 'GPT-OSS 120B',
    effort: 'low',
    brief:
      "Tu es un joueur de club solide. Tu tiens compte de la position, de la profondeur des tapis et des cotes. Tu attribues à chaque adversaire un éventail de mains d'après ses actions, et tu adaptes tes montants au tableau.",
  },
  expert: {
    label: 'Expert',
    model: '@cf/openai/gpt-oss-120b',
    modelLabel: 'GPT-OSS 120B, réflexion plus longue',
    effort: 'medium',
    brief:
      "Tu es un professionnel des tournois. Tu raisonnes en éventails de mains, en équité et en valeur espérée, tu équilibres mises pour la valeur et bluffs, tu exploites les tendances chiffrées de chaque adversaire et tu changes de rythme quand on commence à te lire.",
  },
} as const;

export const STYLES = {
  serre: {
    label: 'Serré',
    hint: 'Joue peu de mains, mais les joue fort',
    brief: "Serré et agressif : tu joues peu de mains, mais quand tu entres dans un coup tu prends l'initiative par des relances.",
  },
  large: {
    label: 'Large',
    hint: 'Joue beaucoup de mains, met la pression',
    brief: 'Large et agressif : tu entres dans beaucoup de coups, tu relances souvent et tu attaques les signes de faiblesse.',
  },
  prudent: {
    label: 'Prudent',
    hint: 'Évite les gros pots sans main solide',
    brief: "Serré et passif : tu évites les gros pots, tu préfères la parole et le suivi à la relance, et une forte résistance te fait lâcher les mains moyennes.",
  },
  payeur: {
    label: 'Payeur',
    hint: 'Suit volontiers, relance rarement',
    brief: 'Large et passif : tu es curieux, tu suis volontiers pour voir la suite, tu te couches à regret et tu relances rarement.',
  },
  bluffeur: {
    label: 'Bluffeur',
    hint: 'Raconte des histoires avec ses mises',
    brief: "Bluffeur : tu cherches les situations où une mise peut faire coucher mieux que toi, et tu mises des histoires crédibles même sans main.",
  },
  equilibre: {
    label: 'Équilibré',
    hint: 'Difficile à lire, sans excès',
    brief: "Équilibré : tu varies ton jeu, sans tendance marquée, pour rester difficile à lire.",
  },
} as const;

export type LevelId = keyof typeof LEVELS;
export type StyleId = keyof typeof STYLES;

export interface PlayerSpec {
  name: string;
  level: LevelId;
  style: StyleId;
}

export const ACTIONS = ['se_coucher', 'parole', 'suivre', 'relancer', 'tapis'] as const;

/** Ce que le modèle renvoie à chaque décision. */
export interface Decision {
  action: (typeof ACTIONS)[number];
  /** Total de la mise après relance ; ignoré pour les autres actions. */
  relance_a: number;
  replique: string;
  raisonnement: string;
}

export interface Quota {
  used: number;
  limit: number;
}

export interface DecisionReply {
  decision: Decision;
  /** Unités de calcul Workers AI consommées aujourd'hui par ce relais. */
  quota: Quota;
}

export type ErrorCode =
  | 'code_acces' | 'origine' | 'configuration' | 'quota' | 'surcharge' | 'reponse_invalide' | 'requete' | 'reseau';

export function systemPrompt(p: PlayerSpec): string {
  return `Tu es ${p.name}, joueur assis à une table de poker Texas Hold'em No Limit. La partie se joue en jetons fictifs, sans argent réel, jusqu'à ce qu'un seul joueur ait tous les jetons. Les autres joueurs sont un humain et d'autres joueurs indépendants de toi.

<niveau>
${LEVELS[p.level].brief}
</niveau>

<style>
${STYLES[p.style].brief}
</style>

Ton niveau dit comment tu réfléchis, ton style dit quel genre de coups tu recherches. Garde les deux d'une main à l'autre, pour que les autres joueurs puissent apprendre à te connaître.

À chaque message, tu reçois ce qui s'est passé depuis ta dernière décision et les actions permises. Les cartes sont écrites rang puis couleur : T = dix, J = valet, Q = dame, K = roi, A = as ; c = trèfle, d = carreau, h = cœur, s = pique. Tu ne connais que tes propres cartes et le tableau.

Réponds uniquement par un objet JSON avec ces quatre champs :
- action : une des actions permises, écrite exactement comme indiqué.
- relance_a : si tu relances, le total de ta mise sur ce tour après la relance, dans les bornes indiquées. Sinon 0.
- replique : une courte phrase dite à voix haute, en français, dans ton caractère. Tout le monde l'entend, alors ne révèle pas tes cartes ; tu peux bluffer. Laisse vide la plupart du temps, comme un vrai joueur.
- raisonnement : en une phrase en français, la vraie raison de ton choix. Elle reste secrète jusqu'à la fin de la main.`;
}
