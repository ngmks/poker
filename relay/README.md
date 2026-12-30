# Relais du poker

Petit Worker Cloudflare qui demande des décisions de poker aux modèles Gemma 4 26B et Clef-flash de [Workers AI](https://developers.cloudflare.com/workers-ai/). Aucune clé de modèle n'est nécessaire : le relais utilise le quota gratuit de ton compte Cloudflare.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ngmks/poker/tree/main/relay)

Un seul secret est demandé : `ACCESS_CODE`, généré par l'application (écran « Connecter l'IA »). Sans ce code, le relais refuse tout.

- `DAILY_NEURONS` : plafond quotidien d'unités de calcul, 9 000 par défaut. Workers AI en offre [10 000 par jour](https://developers.cloudflare.com/workers-ai/platform/pricing/), remis à zéro à minuit UTC. Le relais réserve le coût maximal de chaque demande avant de l'envoyer, donc il ne dépasse pas ce plafond, même sur une offre payante. Il ne voit pas ce que d'autres projets du même compte consomment.
- `ALLOWED_ORIGINS` : adresses web autorisées.

Un relais installé avant le 30/12/2026 ne connaît pas `/reflexion` : l'app joue alors tous les coups avec Clef-flash. Il suffit de le redéployer.
