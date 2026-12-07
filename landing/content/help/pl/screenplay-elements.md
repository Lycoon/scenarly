---
title: Elementy scenariusza
summary: Elementy budujące scenariusz oraz klawisze, które przełączają między nimi w trakcie pisania.
category: Pisanie scenariusza
order: 310
---

Każdy wiersz scenariusza to **element**: nagłówek sceny, akcja, nazwa postaci itd. Scenarly formatuje każdy z nich automatycznie, więc wybierasz tylko typ wiersza i piszesz.

## Elementy

| Element | Do czego służy | Skrót |
| --- | --- | --- |
| **Nagłówek sceny** | Gdzie i kiedy rozgrywa się scena: `INT. KUCHNIA - NOC` | Alt+S (Option+S na Macu) |
| **Akcja** | Co widzimy i słyszymy | ⌘2 / Ctrl+2 |
| **Postać** | Nazwa osoby, która mówi | ⌘3 / Ctrl+3 |
| **Dialog** | Co mówi postać | ⌘4 / Ctrl+4 |
| **Wtrącenie** | Krótka wskazówka w dialogu: `(szeptem)` | ⌘5 / Ctrl+5 |
| **Przejście** | Cięcie między scenami: `CIĘCIE DO:` | ⌘6 / Ctrl+6 |
| **Sekcja** | Nagłówek do dzielenia scenariusza na akty lub sekwencje | ⌘7 / Ctrl+7 |
| **Notatka** | Notatka dla Ciebie. Pomijana przy eksporcie, chyba że wybierzesz jej uwzględnienie. | ⌘8 / Ctrl+8 |

Każdy skrót możesz zmienić. Zobacz [Dostosowywanie skrótów klawiszowych](/help/keyboard-shortcuts).

Aby zmienić element bieżącego wiersza, użyj skrótu albo wybierz go z **menu elementów** na górnym pasku (na telefonie lub tablecie z paska formatowania nad klawiaturą).

## Enter i Tab

**Enter** na końcu wiersza rozpoczyna kolejny element, którego najprawdopodobniej potrzebujesz:

| Po elemencie | Enter rozpoczyna |
| --- | --- |
| Postać | Dialog |
| Wtrącenie | Dialog |
| Wszystkim innym | Akcja |

Naciśnięcie Enter **w środku dialogu** dzieli go na dwie kwestie i powtarza nazwę postaci nad drugą z nich, gotowe na wstawienie przerwania pomiędzy nie.

**Tab** przełącza bieżący wiersz między powiązanymi elementami:

| Na elemencie | Tab zamienia go w |
| --- | --- |
| Akcja | Postać |
| Postać | Akcja |
| Dialog | Wtrącenie |
| Wtrącenie | Dialog |

## Pozwól Scenarly rozpoznawać, co wpisujesz

- **Nagłówki scen**: w wierszu Akcja wpisz `INT.` lub `EXT.` i spację, a wiersz zmieni się w Nagłówek sceny.
- **Nazwy postaci**: w wierszu Akcja wpisz imię wielkimi literami i spację (`MARIA `), a wiersz zmieni się w Postać.
- **Podpowiedzi**: w wierszu Postać Scenarly podpowiada nazwy już użyte w scenariuszu. W nagłówku sceny po `INT.` lub `EXT.` podpowiada wcześniej użyte lokalizacje.

## Skróty Fountain

Jeśli znasz format Fountain, działają też jego prefiksy. Wpisz jeden na początku wiersza:

| Wpisz | Aby uzyskać |
| --- | --- |
| `.` | Nagłówek sceny |
| `@` | Postać |
| `!` | Akcja |
| `>` | Przejście |
| `#` | Sekcja |
| `[[` | Notatka |

Sam prefiks zostaje usunięty po zmianie typu wiersza.

## Podwójny dialog

Aby dwie postacie mówiły równocześnie, obok siebie, napisz ich dwie kwestie jedną po drugiej. Następnie kliknij prawym przyciskiem nazwę **pierwszej** postaci i wybierz **Utwórz podwójny dialog**.
