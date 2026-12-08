---
title: Zapis do pliku .scenarly
summary: Zachowaj prawdziwy plik projektu na dysku, który Scenarly aktualizuje automatycznie. Tylko w aplikacji desktopowej.
category: Zapisywanie, pamięć i synchronizacja
order: 240
---

W aplikacji desktopowej (Windows i Mac) możesz zapisać projekt do pliku `.scenarly` w dowolnym folderze. Od tego momentu **Scenarly samo utrzymuje ten plik w aktualnym stanie** w trakcie pisania. Nie musisz zapisywać ręcznie.

Plik zawiera cały projekt, łącznie z obrazami i dźwiękami z tablic. Należy do Ciebie: możesz go kopiować, robić kopię zapasową lub komuś wysłać.

Zapisywanie do pliku nie jest dostępne w przeglądarce, na iPhonie, iPadzie ani Androidzie. Tam skrót ⌘S / Ctrl+S pobiera kopię `.scenarly`, tak samo jak eksport.

## Rozpocznij zapisywanie do pliku

- Naciśnij **⌘S** (Mac) lub **Ctrl+S** (Windows), a następnie **Wybierz lokalizację…**, albo
- najedź na **status zapisu** na górnym pasku i wybierz **Zapisz jako…**.

Wskaż folder i nazwę. Wiersz **Plik** w statusie zapisu wyświetli **Zapisano** wraz z lokalizacją pliku poniżej. Ponowne naciśnięcie ⌘S / Ctrl+S jedynie potwierdza, że plik jest aktualizowany na bieżąco.

## Zarządzanie plikiem

Ze statusu zapisu na górnym pasku:

- **Pokaż w folderze** otwiera folder zawierający plik.
- **Zapisz jako…** przenosi zapisywanie do nowego pliku.
- **Przestań zapisywać do tego pliku**: Scenarly przestaje aktualizować plik. Sam plik pozostaje tam, gdzie był, a projekt nadal jest zapisany w aplikacji.
- **Użyj istniejącego pliku…** łączy projekt z plikiem tego projektu, który już jest na tym komputerze — na przykład zsynchronizowanym z innego komputera lub odzyskanym z kopii zapasowej. Jego zawartość jest scalana, a nie nadpisywana.
- **Kompaktuj plik** pojawia się, gdy plik można wyraźnie zmniejszyć (o 20% lub więcej), zwykle po usunięciu obrazów lub dźwięków.

## Ważne zasady

- **Jeden plik na projekt.** Dwa projekty nie mogą zapisywać do tego samego pliku. Jeśli wskażesz lokalizację, w której znajduje się plik innego projektu, Scenarly zapyta przed jego zastąpieniem, a tamten projekt przestanie być zapisywany na dysku.
- **Foldery synchronizowane działają bez problemu.** Jeśli plik leży w Dropboxie, iCloud Drive, OneDrive lub podobnej usłudze i zmieni się na innym komputerze, Scenarly scali te zmiany zamiast je nadpisać.
- **Jeśli plik zostanie przeniesiony lub zniknie**, wiersz Plik pokaże **Wymaga uwagi**. Zobacz [„Wymaga uwagi” przy pliku](/help/file-needs-attention).

## Otwieranie pliku .scenarly

Otwarcie pliku `.scenarly` projektu, który już masz, proponuje **zaktualizowanie** Twojej kopii albo **scalenie** obu, jeśli obie się zmieniły. W przeciwnym razie otwiera się jako nowy projekt. Przed scaleniem Scenarly zapisuje migawkę bieżącej wersji, aby można było do niej wrócić.
