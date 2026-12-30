# Poker contre Claude

PWA de Texas Hold'em sans limite, en jetons fictifs. Chaque adversaire est une instance de Claude distincte, avec sa propre conversation, son niveau et son style. Elle ne reçoit que ses cartes et ce que toute la table a vu.

| Niveau | Modèle | Aides reçues |
| --- | --- | --- |
| Débutant | Claude Haiku 5.5 | aucune |
| Intermédiaire | Claude Haiku 5.5 | main actuelle, cote du pot |
| Avancé | Claude Sonnet 5.6 | + équité, tendances des adversaires |
| Expert | Claude Opus 5.6 | + équité, tendances des adversaires |

Styles : serré, large, prudent, payeur, bluffeur, équilibré. Le mode « Essayer sans Claude » utilise des adversaires programmés, sans IA.

## Connexion à Claude

```
PWA (GitHub Pages)  --code d'accès-->  relais (Cloudflare)  --clé API-->  API Claude
```

- Un abonnement claude.ai ne peut pas servir directement : Anthropic [n'autorise pas](https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use) les applications tierces à utiliser la connexion ou les limites d'un abonnement. Il faut une clé API. Les abonnements Max, Ultra et Team incluent des [crédits API mensuels](https://platform.claude.com/docs/en/about-claude/api-credits-for-subscribers).
- La clé ne va jamais dans le navigateur, comme [le demande Anthropic](https://platform.claude.com/docs/en/manage-claude/authentication#browser-based-applications). Elle reste un secret du relais.
- Le relais choisit lui-même le modèle, les consignes et le format de réponse. Le code d'accès est gardé dans le navigateur ; s'il fuite, il permet de dépenser du crédit via le relais, mais ne révèle pas la clé. Il suffit de le changer sur Cloudflare.
- Le vrai garde-fou des coûts est le [plafond de dépense](https://platform.claude.com/docs/en/manage-claude/workspaces#setting-workspace-limits) du workspace.
- Claude Opus 5.6 impose une [conservation des données de 30 jours](https://platform.claude.com/docs/en/models/opus-5-6/migration-guide#data-retention) par Anthropic.

Installation : voir [relay/README.md](relay/README.md), ou l'écran « Connecter Claude » de l'application.

## Mises à jour

Le numéro de version est le nombre de commits : rien à incrémenter à la main. L'app lit `version.json` au démarrage, à chaque retour dans l'app et toutes les 30 minutes. Si une version plus récente est en ligne, un bandeau propose de mettre à jour ; pendant une main, il attend la fin de la main.

## Développement

```sh
npm ci && npm ci --prefix relay
npm run dev
npm test
npm run build
```

Pour lancer le relais en local, copier `relay/.dev.vars.example` en `relay/.dev.vars`, y ajouter `ALLOWED_ORIGINS=http://localhost:5173`, puis `npm run dev --prefix relay`.
