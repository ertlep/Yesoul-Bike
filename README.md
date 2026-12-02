# Yesoul Dashboard

Browser-Dashboard für Yesoul-Indoor-Bikes (und andere Bluetooth-Trainer). Läuft komplett lokal im Browser, es gibt keinen Server und es werden keine Daten hochgeladen.

## Funktionen

- Verbindung per Web Bluetooth (FTMS, ersatzweise Cycling Power) und optional separater Herzfrequenz-Sensor
- Live-Anzeige: Leistung, Trittfrequenz, Herzfrequenz, Geschwindigkeit, Distanz, Arbeit, Widerstand
- Eingebetteter YouTube-Player mit Overlay: zwei frei wählbare Anzeigen mit Mini-Kurve, Ecke und Größe einstellbar
- Aufzeichnung mit Start, Pause und Beenden; Export als `.fit` und `.tcx`
- Zusammenfassung nach dem Training (Dauer, Distanz, Kalorien, HF, Leistung, Normalized Power, TSS®, HF-Zonen, Verläufe)
- Gespeicherte `.fit`- und `.tcx`-Dateien lassen sich wieder öffnen (Button oder Drag & Drop), auch von anderen Geräten und Apps

## Auf GitHub Pages veröffentlichen

1. Neues Repository auf GitHub anlegen (z. B. `yesoul-dashboard`).
2. Den Inhalt dieses Ordners hochladen (`git push` oder per Web-Upload).
3. Im Repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch**, Branch `main`, Ordner `/ (root)`, speichern.
4. Nach ca. einer Minute erreichbar unter `https://<dein-benutzername>.github.io/<repo-name>/`.

Da die Seite über https läuft, funktionieren Web Bluetooth und die YouTube-Einbettung.

## Lokal starten

```
python -m http.server 8000
```
Dann `http://localhost:8000` öffnen (unter Windows geht auch `start-local.bat`). Die Datei `index.html` direkt per Doppelklick zu öffnen funktioniert für das Dashboard, aber YouTube blockiert Einbettungen dann oft mit „Fehler 153“.

## Voraussetzungen

- Chrome oder Edge am Desktop (Web Bluetooth). Firefox und Safari werden nicht unterstützt.
- Das Bike darf nicht gleichzeitig mit der Yesoul-App oder einer Uhr verbunden sein.

## Export zu Strava und Suunto

- **Strava:** `.fit` unter strava.com über „Hochladen“ importieren.
- **Suunto:** Die Suunto App hat keinen direkten Import. Laut Community-Forum geht es über routeplanner.suunto.com (FIT hochladen) oder Dienste wie Runalyze. Es werden teils nur Durchschnittswerte und HF übernommen.

## Struktur

```
index.html      Seite
css/style.css   Styles
js/app.js       Bluetooth, Aufzeichnung, Overlay, FIT/TCX-Export
js/summary.js   Zusammenfassung, FIT/TCX-Import
```
