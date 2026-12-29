# Relais du poker

Petit Worker Cloudflare qui garde la clé API Claude et ne sait faire qu'une chose : demander à Claude une décision de poker.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ngmks/poker/tree/main/relay)

Deux secrets sont demandés à l'installation :

- `ANTHROPIC_API_KEY` : clé créée dans la [Claude Console](https://platform.claude.com/keys/api-keys), limitée à un workspace réservé au poker.
- `ACCESS_CODE` : code généré par l'application, écran « Connecter Claude ».

`ALLOWED_ORIGINS`, dans `wrangler.jsonc`, liste les adresses web autorisées.
