# Poker contre l'IA

PWA de Texas Hold'em sans limite, en jetons fictifs : https://ngmks.github.io/poker/. Chaque adversaire est une IA distincte, avec sa propre conversation, son niveau et son style. Elle ne reçoit que ses cartes et ce que toute la table a vu.

| Niveau | Modèle | Aides reçues |
| --- | --- | --- |
| Débutant | Llama 4 Scout | aucune |
| Intermédiaire | Mistral Small 3.1 | main actuelle, cote du pot |
| Avancé | GPT-OSS 120B, réflexion courte | + équité, tendances des adversaires |
| Expert | GPT-OSS 120B, réflexion moyenne | + équité, tendances des adversaires |

Styles : serré, large, prudent, payeur, bluffeur, équilibré. « Jouer sans IA » utilise des adversaires programmés.

## Connexion à l'IA

```
PWA (GitHub Pages)  --code d'accès-->  relais (Cloudflare Worker)  -->  Workers AI
```

- Pas de clé de modèle : le relais utilise le [quota gratuit](https://developers.cloudflare.com/workers-ai/platform/pricing/) du compte Cloudflare où il est installé.
- Le relais s'arrête avant la limite gratuite (`DAILY_NEURONS`) ; l'app propose alors le pilote automatique.
- La page publique ne contient aucune adresse de relais ni aucun code. Chaque personne installe son propre relais sur son propre compte, ou joue sans IA.
- L'adresse et le code sont gardés dans le navigateur. Si le code fuite, il ne permet que de consommer le quota du jour ; il suffit de le changer sur Cloudflare.

Installation : voir [relay/README.md](relay/README.md), ou l'écran « Connecter l'IA » de l'application.

## Mises à jour

Le numéro de version est le nombre de commits : rien à incrémenter à la main. L'app lit `version.json` au démarrage, à chaque retour dans l'app et toutes les 30 minutes. Si une version plus récente est en ligne, un bandeau propose de mettre à jour ; pendant une main, il attend la fin de la main.

## Développement

```sh
npm ci && npm ci --prefix relay
npm run dev
npm test
npm run build
```

Pour lancer le relais en local, copier `relay/.dev.vars.example` en `relay/.dev.vars`, y ajouter `ALLOWED_ORIGINS=http://localhost:5173`, se connecter avec `npx wrangler login`, puis `npm run dev --prefix relay`.
