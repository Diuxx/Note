# Daily Notes — v0.1.1

Carnet de notes local, hors ligne, avec fenêtre **sans bordure, aux coins arrondis** et interface minimaliste. Importe les carnets JSON version 1 et 2 ; enregistre en version 2 pour inclure les tâches.

## Démarrer

Prérequis : Node.js et accès aux binaires Neutralinojs (une connexion initiale est nécessaire pour `neu update`).

```bash
npm install
npm run setup
npm start
```

Sous un réseau d’entreprise utilisant une autorité de certification interne, il peut être nécessaire de configurer `NODE_USE_SYSTEM_CA=1` sur les versions récentes de Node.js.

## Utilisation

- **Avatar en haut à gauche** : ouvrir un JSON, enregistrer, enregistrer sous, focus sur la nouvelle note.
- **Rond vert à droite** : réduire, agrandir/restaurer ou fermer l'application.
- **Barre supérieure libre** : cliquer-glisser pour déplacer la fenêtre (mode desktop).
- **Bord droit, bord inférieur, coin inférieur droit** : glisser pour redimensionner, sans réactiver la bordure système.
- **Agrandissement** : angles droits lorsque la fenêtre est maximisée, angles arrondis une fois restaurée.
- **Entrée** : créer une note. **Maj + Entrée** : insérer un saut de ligne.
- **`/tache` au début d’une nouvelle note texte** : la commande disparaît et une case à cocher apparaît. Saisir le contenu puis appuyer sur Entrée pour créer la tâche. La case peut être cochée ou décochée à tout moment, y compris avant la création. Échap revient au mode texte en conservant le contenu. Le menu de type propose aussi « Tâche ».
- Les tâches terminées sont barrées. Leur état est enregistré avec le carnet via **Ctrl + S**.
- **Double-clic sur une note** : modifier son contenu. `Entrée` valide, `Maj + Entrée` insère une ligne, `Échap` annule.
- **Clic droit sur la note** : importance, type (texte ou code/commande), langage, copier, supprimer.
- **Clic droit sur l'éditeur** : importance et type de la prochaine note.
- **Ctrl + S** : enregistrer. **Ctrl + Maj + S** : enregistrer sous. **Ctrl + O** : ouvrir.
- Les modifications non enregistrées sont signalées par un point dans le titre et une confirmation est demandée avant la fermeture.

## Priorités

Normal : gris clair. Information : bleu pâle. Important : jaune doux. Critique : rouge pâle.

## Paramètres et correction IA

Les commandes françaises et anglaises sont équivalentes :

| Fonction | Français | Anglais |
| --- | --- | --- |
| Tâche | `/tache` | `/task` |
| Correction | `/corrige votre phrase` | `/correct votre phrase` |
| Traduction | `/traduit:anglais votre phrase` | `/translate:en votre phrase` |

Pour traduire, préciser la langue après les deux-points, puis un espace et le texte. Les noms simples et codes sont acceptés : `anglais`, `français`, `en`, `pt-BR`, `日本語`. Entrée lance la traduction et crée une note avec **seulement le texte traduit**, sans titre, original, JSON ou explication. Les alias anglais ne changent pas la langue de l’interface.

La traduction utilise les mêmes paramètres API, limites, annulation et protection de la clé que la correction. Son contrat interne ne contient qu’un champ `traduction` et rejette tout champ supplémentaire. En cas d’échec, le texte saisi reste disponible. Voir [le contrat de traduction](docs/ai-translation.md).

Menu du personnage → **Paramètres** : renseigner l’URL d’une API compatible OpenAI Chat Completions, la clé API (champ masqué) et le nom du modèle. L’URL peut être complète (`https://api.openai.com/v1/chat/completions`) ou se terminer par `/v1`. HTTPS est obligatoire sauf pour une API sur localhost. La clé est transmise dans l’en-tête Bearer ; les API utilisant un autre protocole ou un autre mode d’authentification nécessitent un adaptateur compatible.

L’URL, le modèle et le mode de réponse sont conservés localement. La clé reste uniquement en mémoire jusqu’à la fermeture ou au rechargement de l’application : elle n’est pas stockée dans le carnet, les préférences ou les exports JSON. Changer l’URL efface la clé du formulaire. Une API locale sans authentification peut laisser ce champ vide. Le fournisseur doit autoriser les requêtes CORS depuis l’application.

Saisir `/corrige votre phrase` dans une nouvelle note **texte**, puis Entrée. La commande crée une note contenant la phrase corrigée puis la liste « avant → après ». En cas d’erreur, de refus, de réponse tronquée ou de contrat invalide, la saisie d’origine est conservée. Le bouton Annuler ou Échap annule une requête ; le délai maximal est de 30 secondes.

Chaque correction effectue **un seul appel**, avec un contexte fixe et la phrase seule : aucun historique ni autre note n’est envoyé, aucune relance automatique. Entrée limitée à 2 000 caractères ; sortie limitée à 768 tokens (raisonnement compris pour les modèles qui en utilisent). Le paramètre de limite est `max_completion_tokens` sur l’API OpenAI et `max_tokens` sur les API compatibles. Les modèles doivent accepter les paramètres et le mode de réponse choisis.

Le mode **Schéma JSON strict** utilise `response_format.json_schema` avec `strict: true`. Le mode **JSON compatible** utilise `response_format.json_object` pour les fournisseurs qui n’acceptent pas le schéma strict. Dans les deux modes, l’application valide le résultat localement et rejette les propriétés supplémentaires, les états incomplets et les listes incohérentes. Le contrat porte sur la structure et la cohérence des passages ; il ne garantit pas l’exactitude linguistique du modèle.

Le contexte et le schéma exacts sont consultables depuis **Voir le contexte et le contrat** dans les paramètres, et dans [le contrat de correction](docs/ai-correction.md). Les vérifications automatisées et de l’interface utilisent une API simulée ; aucun appel payant n’a été réalisé.

## Format JSON

Les exports utilisent `version: 2`. Les notes texte et code gardent leurs champs existants. Une tâche utilise `type: "task"`, `language: "plain"` et un booléen `completed` (`false` à faire, `true` terminée), en plus des champs `id`, `createdAt`, `updatedAt`, `importance` et `content`. L’import exige un booléen pour chaque tâche. Les anciens carnets version 1 restent lisibles et sont convertis en version 2 au prochain enregistrement. Les exports version 2 nécessitent cette nouvelle application pour être ouverts.

## Génération

```bash
npm run build
```

Les ressources sont intégrées au binaire de distribution lorsque la version de Neutralino installée supporte `--embed-resources`. Les builds natifs doivent être validés sur chaque OS cible (Windows, Linux et macOS).

## Limites

- Les exécutables natifs ne sont pas inclus dans le dépôt ; ils sont téléchargés lors de `npm run setup`.
- Le mode navigateur sert de prévisualisation mais ne propose pas les commandes natives de fenêtre.
- Pas d'auto-enregistrement : `Ctrl + S` ou le menu utilisateur.
- La compilation et l'affichage natif nécessitent une validation sur les OS cibles.

## Fenêtre et limitations de plateforme

Après une modification de `neutralino.config.json`, quitter puis relancer complètement l’application : le rechargement de la page ne recrée pas la fenêtre native et n’applique donc pas la transparence. Le client JavaScript Neutralino est téléchargé par `npm run setup`, via `cli.clientLibrary` et `cli.clientVersion`.

Le fond de `:root` doit également être transparent : cette pseudo-classe est plus spécifique que le sélecteur `html` et un fond blanc à cet endroit remplit les coins. Le conteneur `.app-shell` reste blanc, arrondi et découpé à 20 px. Après un redimensionnement, l’application réapplique le mode sans bordure, car `window.setSize()` peut restaurer les styles de cadre natifs.

La fenêtre est configurée avec `transparent: true` et `borderless: true`. Le CSS rend le fond extérieur transparent et arrondit le conteneur interne à 20 px.

Le redimensionnement est assuré par trois zones CSS (droite, bas, coin inférieur droit) utilisant `Neutralino.window.getSize()` et `Neutralino.window.setSize()` ; la fenêtre conserve ses dimensions minimales 440 × 310 px. Selon le système, les fenêtres transparentes peuvent avoir des particularités d'ombrage et de redimensionnement. Vérifier le comportement sur chaque OS cible. Le mode navigateur n'a pas de redimensionnement natif.
