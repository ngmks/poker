# Poker contre l'IA

PWA de Texas Hold'em sans limite, en jetons fictifs : https://ngmks.github.io/poker/. Chaque adversaire prédéfini a un niveau et un style fixes d'une partie à l'autre (`src/cast.ts`), jamais montrés au joueur. À l'accueil, on choisit de un à cinq adversaires parmi les 18 prédéfinis, ou un inconnu à qui on donne un nom. Un inconnu reçoit un niveau et un style au hasard, puis les garde sur l'appareil. Il ne connaît que ses cartes et ce que toute la table a vu.

« Jouer sans IA » utilise des adversaires programmés.

## Comment jouent les adversaires

Deux modèles de [Workers AI](https://developers.cloudflare.com/workers-ai/) se partagent les décisions :

- **Coups importants, tant que le joueur humain est dans la main :** [Gemma 4 26B](https://developers.cloudflare.com/workers-ai/models/gemma-4-26b-a4b-it/) écrit un raisonnement de 50 mots, puis choisit. Il reçoit le caractère et le niveau du joueur, le déroulé de la main et les habitudes observées de chaque adversaire (`src/ai/habits.ts`). Un débutant ne reçoit pas les habitudes. Un coup est important s'il est serré, cher, ou si le pot est déjà gros (`matters` dans `src/ai/agent.ts`).
- **Autres coups :** [Clef-flash](https://developers.cloudflare.com/workers-ai/models/clef-flash/) renvoie une probabilité par action ; le niveau et le style sont appliqués sur le téléphone. Il joue aussi à la place de Gemma si celui-ci échoue ou dépasse 12 secondes.

Le relais renvoie aussi le texte du raisonnement, montré seulement derrière le bouton « Décisions » (voir Interface). L'app corrige les coups absurdes : se coucher alors que la parole est gratuite, coucher une main presque imbattable, miser hors limites.

Mesures du 30/12/2026 : environ 4 neurones par coup raisonné, 0,5 par coup rapide. Au-delà de 90 % de `DAILY_NEURONS`, tous les coups sont joués par Clef-flash.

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
- Le bouton « Décisions » sous chaque adversaire (`src/ui/insight.ts`) montre, même pendant la main, tout ce qui a mené à ses coups : cartes, niveau, style, calculs, textes échangés avec le modèle. C'est le seul endroit où l'app les révèle. Il est absent entre amis, où l'organisateur aurait un avantage. Les étapes sont notées là où le calcul se fait (`src/ai/trace.ts`).
- Si le téléphone demande de réduire les animations, elles sont supprimées.
- Polices Yeseva One et Barlow Semi Condensed, sous licence OFL (`src/fonts/`), servies par l'app.
- Pendant une partie, toucher un adversaire permet de lui poser des marqueurs (`src/marks.ts`), gardés par nom sur l'appareil. Ce sont les notes du joueur : l'app ne dit jamais si elles sont justes et ne les envoie nulle part.

## Tournoi

- 18 joueurs, 3 tables de 6, 1 000 jetons chacun ; les blinds montent toutes les 8 mains. En solo seulement.
- Seule la table du joueur utilise l'IA. À chaque main jouée, les autres tables en jouent une en pilote automatique, sur le téléphone, sans consommer de quota. Si le joueur est éliminé, elles continuent de la même façon jusqu'au vainqueur, et le classement évolue à l'écran.
- Le classement s'affiche en tableau, comme une phase finale : une colonne par étape (3 tables, 2 tables, finale), avec les qualifiés et les éliminés de chaque table. Un joueur déplacé pour équilibrer reste à sa table de départ, avec sa destination (`src/ui/bracket.ts`). Un onglet donne la liste de 1 à 18.
- `src/tournament.ts` place les joueurs, ferme et égalise les tables d'après les [règles Poker TDA 2026](https://www.pokertda.com/view-poker-tda-rules/) (8, 11 et 12). Différence assumée : le bouton saute les places vides, comme dans une partie simple, au lieu du « bouton mort » de la règle 34.

## Entre amis

- « Inviter des amis » ouvre une table et donne un code de cinq caractères (ou un lien `?table=CODE`). L'invité le saisit dans « Rejoindre une table ». Six joueurs au plus ; les adversaires IA occupent les chaises restantes.
- L'appareil de l'organisateur distribue, arbitre et appelle l'IA par son propre relais. L'invité n'a besoin d'aucun compte et ne reçoit ni l'adresse du relais, ni son code d'accès, ni les cartes des autres.
- Les appareils se parlent directement (WebRTC). Le serveur public de [PeerJS](https://peerjs.com) ne sert qu'à les mettre en relation, comme dans [Lettres](https://github.com/ngmks/lettres).
- Un invité coupé retrouve sa place et la main en cours. S'il ne revient pas en 30 secondes, son tour passe. Si l'organisateur quitte, la partie est enregistrée et la table se rouvre avec le même code.
- `src/net/room.ts` arbitre, `src/net/guest.ts` suit la partie chez l'invité, `src/net/peer.ts` gère la connexion. Augmenter `PROTOCOL` si les messages changent.

## Paramètres

Le menu Paramètres s'ouvre depuis l'accueil et pendant la partie. Il règle l'apparence, le rythme, les aides à la table, les règles de la prochaine partie et la fenêtre « Décisions », dont le bouton est masqué par défaut. Tout est gardé sur l'appareil (`src/settings.ts`).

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
