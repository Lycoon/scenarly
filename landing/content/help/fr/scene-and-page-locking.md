---
title: Verrouillage des scènes et des pages
summary: Comment fonctionnent les numéros de scène et de page verrouillés, comment les nouveaux reçoivent des lettres et comment omettre une scène.
category: Production
order: 630
---

Les deux interrupteurs se trouvent dans **Outils > Production** dans la barre supérieure. [Verrouiller un brouillon](/help/lock-a-draft) les active ensemble.

## Verrouillage des scènes

Lorsque le verrouillage des scènes est activé, chaque scène conserve le numéro qu'elle avait au moment du verrouillage. Ajoutez une scène et elle reçoit une **lettre** au lieu de renuméroter le reste :

- Une nouvelle scène entre 12 et 13 devient **12A**, puis **12B** pour la suivante.
- Une scène insérée entre 12A et 12B devient **12AA**.

Les scènes qui n'ont pas encore de numéro définitif sont listées sous **Scènes non verrouillées** dans le panneau Production.

### Reverrouiller

Sélectionnez **Reverrouiller** à côté de Verrouillage des scènes pour attribuer des numéros définitifs à ces scènes. Les scènes déjà verrouillées conservent les leurs.

### Suffixe ou préfixe

Dans **Paramètres > Production > Numérotation des scènes**, choisissez comment les nouvelles scènes placées entre deux scènes verrouillées reçoivent leur lettre :

- **Suffixe** : la lettre se place après, comme dans 12A, 12B (la convention habituelle).
- **Préfixe** : la lettre se place avant le numéro suivant, comme dans A13.

Modifier ce réglage ne s'applique qu'aux scènes numérotées à partir de ce moment. Les numéros verrouillés ne changent jamais.

### Lettres ignorées

Certaines lettres se confondent facilement avec des chiffres. Dans **Paramètres > Production > Lettres ignorées**, choisissez celles à exclure des numéros de scène : **I**, **O**, **Q** et **Z** peuvent être ignorées. I et O sont ignorées par défaut, de sorte que la scène après 12H est 12J.

### Déverrouiller les scènes

Désactivez **Verrouillage des scènes** et confirmez. Toutes les scènes retrouvent une numérotation dans l'ordre. Cela affecte toutes les personnes travaillant sur le projet.

## Omettre une scène

En production, une scène coupée conserve son numéro pour ne pas décaler les suivantes. Faites un clic droit sur l'en-tête de scène, dans le scénario ou dans la liste **Scènes**, puis choisissez **Omettre la scène**.

- L'en-tête est remplacé par **OMITTED**, tout en conservant le numéro de la scène.
- Le contenu de la scène est mis de côté, sans être supprimé, et disparaît de la page.

Pour la faire réapparaître, faites un clic droit sur l'en-tête OMITTED et choisissez **Restaurer la scène**. L'en-tête d'origine et son contenu reviennent.

L'omission d'une scène s'annule avec **⌘Z** / **Ctrl+Z** comme toute autre modification.

## Verrouillage des pages

Lorsque le verrouillage des pages est activé, les sauts de page restent là où ils étaient au moment du verrouillage, tout comme les numéros de page. Si vous ajoutez du texte à la page 37 et qu'il ne tient plus, le surplus passe sur une nouvelle page **37A** au lieu de décaler toutes les pages suivantes. Raccourcissez une page et l'espace vide reste en bas.

Les pages qui n'ont pas encore de numéro définitif sont listées sous **Pages non verrouillées**. Sélectionnez **Reverrouiller** à côté de Verrouillage des pages pour leur en attribuer un. Les pages verrouillées sont signalées dans la **Vue pages** (voir [Vues et concentration](/help/views-and-focus)).

Désactivez **Verrouillage des pages** et confirmez pour revenir aux sauts de page et à la numérotation naturels.
