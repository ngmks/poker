# Poker contre l'IA

PWA de Texas Hold'em sans limite, en jetons fictifs : https://ngmks.github.io/poker/. Chaque adversaire a un niveau et un style tirés au sort au début de la partie et jamais montrés au joueur. Il ne connaît que ses cartes et ce que toute la table a vu.

« Jouer sans IA » utilise des adversaires programmés.

## Consommation

Un seul modèle joue tous les adversaires : [Clef-flash](https://developers.cloudflare.com/workers-ai/models/clef-flash/), un modèle de décision. Il ne rédige rien : il renvoie une probabilité pour chaque action permise, et seuls les jetons d'entrée sont comptés.

- Le message envoyé tient en une ligne : `Pair. Win 48%, need 30%.` Il fait environ 135 jetons, dont 113 incompressibles, soit environ 0,5 neurone.
- Les chances de gagner sont calculées sur le téléphone.
- Le niveau (erreur d'estimation, constance, méfiance face aux relances) et le style (goût pour se coucher, suivre ou relancer) sont appliqués sur le téléphone aux probabilités reçues. Ils ne coûtent aucun jeton.

## Connexion à l'IA

```
PWA (GitHub Pages)  --code d'accès-->  relais (Cloudflare Worker)  -->  Workers AI
```

- Pas de clé de modèle : le relais utilise le [quota gratuit](https://developers.cloudflare.com/workers-ai/platform/pricing/) du compte Cloudflare où il est installé.
- Le relais s'arrête avant la limite gratuite (`DAILY_NEURONS`) ; l'app propose alors le pilote automatique.
- La page publique ne contient aucune adresse de relais ni aucun code. Chaque personne installe son propre relais sur son propre compte, ou joue sans IA.
- L'adresse et le code sont gardés dans le navigateur. Si le code fuite, il ne permet que de consommer le quota du jour ; il suffit de le changer sur Cloudflare.

Installation : voir [relay/README.md](relay/README.md), ou l'écran « Connecter l'IA » de l'application.

## Interface

- `src/ui/table.ts` crée la table une seule fois, puis déplace et met à jour ses éléments : c'est ce qui permet les animations (`src/ui/motion.ts`).
- Toutes les tailles de la scène sont en `--u` (voir `src/style.css`) : la table tient en entier sur tout écran, sans défilement.
- Une carte cachée ne contient pas sa valeur dans la page avant d'être retournée. Le portrait dépend du nom, jamais du niveau ni du style.
- Si le téléphone demande de réduire les animations, elles sont supprimées.
- Polices Yeseva One et Barlow Semi Condensed, sous licence OFL (`src/fonts/`), servies par l'app.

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
