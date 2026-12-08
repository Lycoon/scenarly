---
title: Blokowanie scen i stron
summary: Jak działają zablokowane numery scen i stron, jak literowane są nowe elementy i jak pominąć scenę.
category: Produkcja
order: 630
---

Oba przełączniki znajdują się w **Narzędzia > Produkcja** na górnym pasku. [Blokowanie wersji roboczej](/help/lock-a-draft) włącza je razem.

## Blokowanie scen

Gdy włączone jest blokowanie scen, każda scena zachowuje numer, jaki miała w chwili blokady. Dodaj scenę, a otrzyma **literę** zamiast przenumerowywania reszty:

- Nowa scena między 12 a 13 staje się **12A**, a kolejna **12B**.
- Scena wstawiona między 12A a 12B staje się **12AA**.

Sceny, które nie mają jeszcze stałego numeru, znajdują się w panelu Produkcja pod **Niezablokowane sceny**.

### Zablokuj ponownie

Wybierz **Zablokuj ponownie** obok Blokowanie scen, aby nadać tym scenom stałe numery. Sceny już zablokowane zachowują swoje.

### Sufiks lub prefiks

W **Ustawienia > Produkcja > Numeracja scen** wybierz, jak numerowane są nowe sceny między dwiema zablokowanymi:

- **Sufiks**: litera idzie po numerze, jak w 12A, 12B (zwykła konwencja).
- **Prefiks**: litera idzie przed następnym numerem, jak w A13.

Zmiana wpływa tylko na sceny numerowane od tego momentu. Zablokowane numery nigdy się nie zmieniają.

### Pomijane litery

Niektóre litery łatwo pomylić z cyframi. W **Ustawienia > Produkcja > Pomijane litery** wybierz, które opuszczać w numerach scen: można pomijać **I**, **O**, **Q** i **Z**. Domyślnie pomijane są I oraz O, więc po 12H następuje 12J.

### Odblokowanie scen

Wyłącz **Blokowanie scen** i potwierdź. Wszystkie sceny wracają do kolejnej numeracji pozycyjnej. Dotyczy to każdego w projekcie.

## Pomijanie sceny

W produkcji wycięta scena zachowuje swój numer, aby reszta się nie przesuwała. Kliknij prawym przyciskiem nagłówek sceny — w scenariuszu lub na liście **Sceny** — i wybierz **Pomiń scenę**.

- Nagłówek zastępuje słowo **OMITTED**, nadal z numerem sceny.
- Zawartość sceny zostaje odłożona, nie usunięta, i znika ze strony.

Aby ją przywrócić, kliknij prawym przyciskiem nagłówek OMITTED i wybierz **Przywróć scenę**. Wracają oryginalny nagłówek i treść.

Pominięcie sceny można cofnąć skrótem **⌘Z** / **Ctrl+Z** jak każdą inną edycję.

## Blokowanie stron

Gdy włączone jest blokowanie stron, podziały stron pozostają tam, gdzie były w chwili blokady — podobnie jak numery stron. Jeśli dopiszesz treść na stronie 37 i przestanie się mieścić, nadmiar przechodzi na nową stronę **37A**, zamiast przesuwać wszystkie kolejne strony. Skróć stronę, a na dole zostanie puste miejsce.

Strony, które nie mają jeszcze stałego numeru, znajdują się pod **Niezablokowane strony**. Wybierz **Zablokuj ponownie** obok Blokowanie stron, aby go im nadać. Zablokowane strony są oznaczone w **Widok stron** (zobacz [Widoki i skupienie](/help/views-and-focus)).

Wyłącz **Blokowanie stron** i potwierdź, aby wrócić do naturalnych podziałów i numeracji stron.
