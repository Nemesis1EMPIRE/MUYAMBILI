# MUYAMBILI

MUYAMBILI est une plateforme de lecture en français. L'interface vanilla est compilée par Vite depuis `index.html`, avec ses styles et modules ES dans `css/` et `js/`. Les fonctions serveur Vercel en CommonJS se trouvent dans `api/` et `lib/`.

## Développement et tests

- Node.js 20 ou plus récent et npm sont recommandés.
- `npm install` installe Vite.
- `npm run dev` lance le serveur de développement Vite.
- `npm run build` compile le site dans `dist/` (les PDF locaux en sont exclus).
- `npm test` lance les tests unitaires.
- `vercel dev` permet d'exécuter les fonctions API localement ; connectez le CLI à un projet Vercel et configurez les variables ci-dessous dans l'environnement local/Vercel.

## Configuration des services

### Supabase

1. Créez un projet Supabase et exécutez [`supabase/schema.sql`](./supabase/schema.sql) dans l'éditeur SQL. Le catalogue public utilise les tables `works` et `chapters`; seules les œuvres et les chapitres publiés sont exposés par `/api/works`.
2. Dans **Authentication → Providers → Email**, activez la vérification d'adresse e-mail. Configurez un fournisseur SMTP pour la vérification et la récupération du mot de passe.
3. Configurez l'URL du site et les URL de redirection autorisées sur l'adresse de déploiement. La récupération utilise `SITE_URL/?reset=1`.
4. Le script SQL crée le bucket privé `muyambili-pdfs`. Téléversez les chapitres avec ces chemins avant le déploiement :
   - œuvre `b1`: `b1/chapter-1.pdf`
   - œuvre `b2`: `b2/chapter-1.pdf`
5. Ne rendez jamais ce bucket public et n'exposez jamais la clé `service_role`.

Les fichiers PDF locaux sous `assets/images/` sont ignorés par le déploiement Vercel grâce à `.vercelignore`; utilisez-les pour téléverser les fichiers vers le bucket privé. L'API remet le PDF au lecteur après vérification de la session et ne fournit qu'un lien signé à durée très courte au serveur.

### Variables d'environnement Vercel

Définissez les valeurs pour chaque environnement utilisé. Ces secrets ne doivent jamais être ajoutés au code source ou au navigateur.

| Variable | Usage |
| --- | --- |
| `SUPABASE_URL` | URL du projet Supabase |
| `SUPABASE_ANON_KEY` | Clé publique utilisée par l'API pour les opérations Auth |
| `SUPABASE_SERVICE_ROLE_KEY` | Clé serveur privée pour Postgres, Storage et suppression de compte |
| `RATE_LIMIT_SECRET` | Secret aléatoire privé utilisé pour hacher les clés de limitation |
| `SITE_URL` | Origine publique de MUYAMBILI, sans barre oblique finale |
| `RESEND_API_KEY` | Clé privée Resend pour le formulaire de contact |
| `CONTACT_FROM` | Expéditeur vérifié Resend, par exemple `MUYAMBILI <contact@domaine-verifie.com>` |

Ajoutez aussi l'URL de production et les URL de prévisualisation autorisées aux paramètres de redirection Supabase. Dans Resend, vérifiez le domaine expéditeur et configurez ses enregistrements DNS. L'adresse destinataire du formulaire est `contact@muyambili.com`.

## Déploiement

1. Renseignez les variables d'environnement sur Vercel et exécutez le schéma Supabase.
2. Téléversez les PDF dans le bucket privé avec les chemins indiqués ci-dessus.
3. Vérifiez le flux d'inscription, confirmez une adresse e-mail, testez la connexion, la récupération du mot de passe et la lecture d'un PDF.
4. Déployez. Vérifiez les en-têtes CSP/HSTS et que les anciens chemins statiques `assets/images/*.pdf` répondent `404`.

Les comptes et mots de passe stockés par l'ancienne version dans `localStorage` ne sont pas migrés : ils n'ont aucune preuve serveur et ne sont pas fiables. Les utilisateurs doivent créer un nouveau compte et confirmer leur adresse e-mail.

## Notes

- Les favoris, notes, historiques, progressions et vues sont stockés côté serveur. Les vues sont uniques par compte et par chapitre.
- Les pages historiques `pages/` et `inddex.html` ne sont pas liées depuis l'application principale et sont exclues du déploiement Vercel pour éviter de publier ces anciennes interfaces non maintenues.
- L'adresse `muyambili.vercel.app` reste utilisable. Pour l'e-mail de contact, configurez le domaine personnalisé `muyambili.com` sur Vercel et vérifiez-le chez Resend afin d'aligner le domaine du site et celui de l'adresse e-mail.
