---
title: Scenario-elementen
summary: De bouwstenen van een script en de toetsen waarmee je tijdens het typen ertussen schakelt.
category: Je scenario schrijven
order: 310
---

Elke regel van een scenario is een **element**: een scènekop, actie, een personagenaam, enzovoort. Scenarly maakt elk element automatisch voor je op, dus je kiest alleen welk type regel het is en typt verder.

## De elementen

| Element | Gebruikt voor | Sneltoets |
| --- | --- | --- |
| **Scènekop** | Waar en wanneer een scène plaatsvindt: `INT. KEUKEN - NACHT` | Alt+S (Option+S op Mac) |
| **Actie** | Wat we zien en horen | ⌘2 / Ctrl+2 |
| **Personage** | De naam van wie spreekt | ⌘3 / Ctrl+3 |
| **Dialoog** | Wat ze zeggen | ⌘4 / Ctrl+4 |
| **Regieaanwijzing** | Een korte aanwijzing binnen een dialoog: `(fluisterend)` | ⌘5 / Ctrl+5 |
| **Overgang** | Een overgang tussen scènes: `SNIJD NAAR:` | ⌘6 / Ctrl+6 |
| **Sectie** | Een kop om je script op te delen in akten of sequenties | ⌘7 / Ctrl+7 |
| **Notitie** | Een notitie voor jezelf. Blijft buiten exports tenzij je ervoor kiest notities op te nemen. | ⌘8 / Ctrl+8 |

Je kunt elke sneltoets wijzigen. Zie [Sneltoetsen aanpassen](/help/keyboard-shortcuts).

Om het element van de huidige regel te wijzigen, gebruik je een sneltoets of kies je er een uit het **elementmenu** in de bovenbalk (op een telefoon of tablet in de opmaakbalk boven het toetsenbord).

## Enter en Tab

**Enter** aan het einde van een regel begint het volgende element dat je het meest waarschijnlijk nodig hebt:

| Na | Enter begint |
| --- | --- |
| Personage | Dialoog |
| Regieaanwijzing | Dialoog |
| Al het andere | Actie |

Druk je **midden in een dialoog** op Enter, dan splitst deze zich in twee tekstblokken en wordt de personagenaam boven het tweede herhaald, klaar om er een onderbreking tussen te zetten.

**Tab** wisselt de huidige regel tussen verwante elementen:

| Op | Tab verandert dit in |
| --- | --- |
| Actie | Personage |
| Personage | Actie |
| Dialoog | Regieaanwijzing |
| Regieaanwijzing | Dialoog |

## Laat Scenarly herkennen wat je typt

- **Scènekoppen**: typ op een Actie-regel `INT.` of `EXT.` gevolgd door een spatie en de regel wordt een Scènekop.
- **Personagenamen**: typ op een Actie-regel een naam in hoofdletters gevolgd door een spatie (`MARIA `) en de regel wordt een Personage.
- **Suggesties**: op een Personage-regel stelt Scenarly namen voor die al in je script voorkomen. In een scènekop stelt Scenarly na `INT.` of `EXT.` de locaties voor die je al eerder hebt gebruikt.

## Fountain-snelkoppelingen

Als je het Fountain-formaat kent, werken de voorvoegsels ervan ook. Typ er een aan het begin van een regel:

| Typ | Om te krijgen |
| --- | --- |
| `.` | Scènekop |
| `@` | Personage |
| `!` | Actie |
| `>` | Overgang |
| `#` | Sectie |
| `[[` | Notitie |

Het voorvoegsel zelf wordt verwijderd zodra de regel is omgezet.

## Dubbele dialoog

Om twee personages tegelijkertijd naast elkaar te laten spreken, schrijf je hun twee dialogen direct achter elkaar. Klik daarna met de rechtermuisknop op de naam van het **eerste** personage en kies **Maak dubbele dialoog**.
