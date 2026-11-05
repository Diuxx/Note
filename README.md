# Daily Notes — v0.1.1

Carnet de notes local, hors ligne, avec fenêtre **sans bordure, aux coins arrondis** et interface minimaliste. Compatible avec le fichier `notes.json` de la V1 (format de données `version: 1`).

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
- **Double-clic sur une note** : modifier son contenu. `Entrée` valide, `Maj + Entrée` insère une ligne, `Échap` annule.
- **Clic droit sur la note** : importance, type (texte ou code/commande), langage, copier, supprimer.
- **Clic droit sur l'éditeur** : importance et type de la prochaine note.
- **Ctrl + S** : enregistrer. **Ctrl + Maj + S** : enregistrer sous. **Ctrl + O** : ouvrir.
- Les modifications non enregistrées sont signalées par un point dans le titre et une confirmation est demandée avant la fermeture.

## Priorités

Normal : gris clair. Information : bleu pâle. Important : jaune doux. Critique : rouge pâle.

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
