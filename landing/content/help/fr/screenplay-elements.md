---
title: Éléments de scénario
summary: Les briques de base d'un scénario et les touches qui vous permettent de passer de l'une à l'autre en écrivant.
category: Écrire votre scénario
order: 310
---

Chaque ligne d'un scénario est un **élément** : un en-tête de scène, une action, un nom de personnage, etc. Scenarly met chacun d'eux en forme pour vous : il vous suffit de choisir ce qu'est une ligne et d'écrire.

## Les éléments

| Élément | Utilité | Raccourci |
| --- | --- | --- |
| **En-tête de scène** | Où et quand se déroule une scène : `INT. CUISINE - NUIT` | Alt+S (Option+S sur Mac) |
| **Action** | Ce que l'on voit et entend | ⌘2 / Ctrl+2 |
| **Personnage** | Le nom de celui ou celle qui parle | ⌘3 / Ctrl+3 |
| **Dialogue** | Ce qu'il ou elle dit | ⌘4 / Ctrl+4 |
| **Parenthèse** | Une brève indication dans le dialogue : `(en chuchotant)` | ⌘5 / Ctrl+5 |
| **Transition** | Une coupe entre deux scènes : `COUPER SUR :` | ⌘6 / Ctrl+6 |
| **Section** | Un titre pour organiser votre scénario en actes ou en séquences | ⌘7 / Ctrl+7 |
| **Note** | Une note pour vous-même. Exclue des exports, sauf si vous choisissez d'inclure les notes. | ⌘8 / Ctrl+8 |

Vous pouvez modifier n'importe quel raccourci. Voir [Personnaliser les raccourcis clavier](/help/keyboard-shortcuts).

Pour changer l'élément de la ligne actuelle, utilisez un raccourci ou choisissez-en un dans le **menu des éléments** de la barre supérieure (sur téléphone ou tablette, dans la barre de mise en forme au-dessus du clavier).

## Entrée et Tab

Appuyer sur **Entrée** en fin de ligne démarre l'élément suivant dont vous avez le plus probablement besoin :

| Après | Entrée démarre |
| --- | --- |
| Personnage | Dialogue |
| Parenthèse | Dialogue |
| Tout autre élément | Action |

Appuyer sur Entrée **au milieu d'un dialogue** le scinde en deux répliques et répète le nom du personnage au-dessus de la seconde, prêt à accueillir une interruption entre les deux.

**Tab** fait basculer la ligne actuelle entre des éléments liés :

| Sur | Tab la transforme en |
| --- | --- |
| Action | Personnage |
| Personnage | Action |
| Dialogue | Parenthèse |
| Parenthèse | Dialogue |

## Laisser Scenarly reconnaître ce que vous tapez

- **En-têtes de scène** : sur une ligne d'Action, tapez `INT.` ou `EXT.` suivi d'un espace, et la ligne devient un En-tête de scène.
- **Noms de personnage** : sur une ligne d'Action, tapez un nom en majuscules suivi d'un espace (`MARIA `) et la ligne devient un Personnage.
- **Suggestions** : sur une ligne Personnage, Scenarly propose les noms déjà présents dans votre scénario. Dans un en-tête de scène, après `INT.` ou `EXT.`, il propose les lieux que vous avez déjà utilisés.

## Raccourcis Fountain

Si vous connaissez le format Fountain, ses préfixes fonctionnent aussi. Tapez-en un en début de ligne :

| Tapez | Pour obtenir |
| --- | --- |
| `.` | En-tête de scène |
| `@` | Personnage |
| `!` | Action |
| `>` | Transition |
| `#` | Section |
| `[[` | Note |

Le préfixe lui-même est retiré une fois la ligne convertie.

## Double dialogue

Pour faire parler deux personnages en même temps, côte à côte, écrivez leurs deux répliques l'une après l'autre. Faites ensuite un clic droit sur le nom du **premier** personnage et choisissez **Créer un double dialogue**.
