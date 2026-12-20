# Stream Quality Unlocker

Eigenständige Windows-Modifikation für Discord Stable. Sie entfernt ausschließlich die clientseitigen Nitro- und Server-Boost-Sperren der Stream-Qualität. BetterDiscord, Vencord und andere Client-Mods werden weder verwendet noch mitinstalliert.

## Installation per EXE (empfohlen, auch für andere PCs)

`StreamQualityUnlocker.exe` ist eine einzelne Datei, in der alles enthalten ist. Sie braucht kein Node.js, keine Adminrechte und keine weiteren Dateien. Sie läuft auf jedem Windows 10/11, denn das nötige .NET Framework 4.x gehört zu Windows.

**EXE bauen:** `Build.cmd` doppelklicken (oder `npm run build`). Ergebnis: `dist\StreamQualityUnlocker.exe`. Nur diese Datei weitergeben.

**Auf dem Ziel-PC:** Die EXE doppelklicken. Sie analysiert zuerst, ohne etwas zu verändern:

- welche Discord-Varianten installiert sind (Stable, PTB, Canary, Development) und welche Version die neueste ist;
- ob Discord unverändert ist, schon installiert ist oder eine fremde Modifikation hat (Vencord, Equicord, BetterDiscord, OpenAsar und andere werden namentlich erkannt);
- ob Schreibrechte im Discord-Ordner bestehen, ob `app.asar` gesperrt ist und ob Discord noch läuft. Läuft Discord noch, bietet die EXE an, es zu beenden.

Jeder Punkt wird als `[OK]`, `[INFO]`, `[WARNUNG]` oder `[FEHLER]` mit einem Lösungshinweis angezeigt. Erst danach erscheint das Menü zum Installieren oder Deinstallieren. Solange ein `[FEHLER]` besteht, wird nicht installiert.

Windows SmartScreen zeigt bei der unsignierten EXE eventuell „Der Computer wurde durch Windows geschützt“. Dann auf **Weitere Informationen → Trotzdem ausführen** klicken.

Kommandozeile (optional):

```
StreamQualityUnlocker.exe check        nur analysieren (Exitcode 0 = Installation möglich)
StreamQualityUnlocker.exe install      analysieren und installieren
StreamQualityUnlocker.exe uninstall    Original wiederherstellen
StreamQualityUnlocker.exe status       Zustand aller Discord-Versionen
  --variant stable|ptb|canary|development
```

## Installation per Skript

Voraussetzungen:

- Windows mit Discord Stable unter `%LOCALAPPDATA%\Discord`.
- Discord und andere Client-Modifikationen müssen vollständig geschlossen beziehungsweise vorher deinstalliert sein.
- Keine Administratorrechte und keine Node.js-Installation für die Nutzung erforderlich.

1. Vencord, BetterDiscord oder einen anderen vorhandenen Client-Mod ordnungsgemäß deinstallieren. Der Installer überschreibt fremde Modifikationen nicht.
2. Discord vollständig beenden.
3. **`Install.cmd`** ausführen und die Meldung abwarten.
4. Discord starten und die Stream-Qualität auswählen.

Der Installer arbeitet nur in Discords lokalem `resources`-Verzeichnis. Das ursprüngliche `app.asar` wird als `_app.asar` aufbewahrt. Ein eigener Bootstrap lädt anschließend weiterhin Discords originalen Main-Prozess und dessen originales Preload-Skript.

Nach einem Discord-Host-Update kann die eigene Injection durch eine neue Discord-Version ersetzt worden sein. **`Status.cmd`** prüft das. In diesem Fall Discord schließen und `Install.cmd` erneut ausführen.

## Deinstallation

1. Discord vollständig beenden.
2. **`Uninstall.cmd`** ausführen.

Nur Installationen mit dem eigenen Marker werden entfernt. Das aufbewahrte originale `app.asar` wird wiederhergestellt. Fehlt dieses Backup oder liegt eine fremde Modifikation vor, bricht das Skript ab, statt Dateien zu raten oder zu überschreiben.

## Was verändert wird

Der eigene Renderer überwacht Discords Webpack-Modul-Fabriken und verändert nur zwei Module:

- `canStreamQuality` und `canUseHighVideoUploadQuality` geben `true` zurück. Die Originalfunktionen bleiben als `_canStreamQuality` beziehungsweise `_canUseHighVideoUploadQuality` erhalten.
- In den Stream-Optionen werden ausschließlich `guildPremiumTier:…TIER_x`-Anforderungen entfernt. FPS, Auflösungen und andere Werte bleiben unverändert.

Nicht verändert werden:

- der globale Premium- oder Nitro-Status;
- Emojis, Sticker, Uploads, Themes oder Profilfunktionen;
- Netzwerkpakete, Medien-Server, WebRTC beziehungsweise Discords native Video-Engine;
- Bitrate, Zuschauerlimits oder Hardwareeinstellungen.

## Grenzen und Risiken

- Die tatsächliche Darstellung hängt von Encoder-Hardware, Upload, serverseitigen Bitratengrenzen und den Verbindungen der Zuschauer ab.
- Discord kann den Bypass durch serverseitige Aboprüfungen oder Client-Änderungen jederzeit unbrauchbar machen.
- Client-Modifikationen können gegen Discords Nutzungsbedingungen verstoßen. Nutzung auf eigenes Risiko.
- 1440p/60 erfordert genügend Rechen- und Encoderleistung. Eine freigeschaltete Menüoption allein beweist keine tatsächlich übertragene Qualität.

## Fehlerdiagnose

- **`Status.cmd`** zeigt eigene Installationen und erkannte fremde Modifikationen pro Discord-Version.
- Laufzeitmeldungen beginnen mit `[StreamQuality]` und erscheinen in der Discord-/Chromium-Konsole.
- Nach einem Discord-Update können Suchmarker nicht mehr passen. Dann wird das betroffene Modul original geladen und der Fehler protokolliert, statt Discord mit einem unsicheren Ersatzmuster zu verändern.

## Entwicklung und Prüfung

Für die Tests werden Node.js 18 oder neuer und Windows PowerShell benötigt. Es gibt keine externen npm-Abhängigkeiten.

```powershell
npm run check
npm test
npm run build
```

Die Tests decken unter anderem vorab und nachgeladene Webpack-Module, Original-Fallbacks, unveränderte Nitro-Funktionen, Electron-Preload-Verkettung sowie Installation, Reparatur, Host-Updates und Wiederherstellung an temporären Discord-Verzeichnissen ab.

Für die endgültige Abnahme ist zusätzlich ein realer Test mit einem Nitro-losen Konto, bewegtem 60-fps-Material und einem zweiten Zuschauerkonto erforderlich.
