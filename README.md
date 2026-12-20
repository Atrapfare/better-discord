# Stream Quality Unlocker

Eigenständige Windows-Modifikation für Discord (Stable, PTB, Canary). Sie entfernt ausschließlich die clientseitigen Nitro- und Server-Boost-Sperren der Stream-Qualität. BetterDiscord, Vencord und andere Client-Mods werden weder verwendet noch mitinstalliert.

## Download

**[StreamQualityUnlocker.exe herunterladen](https://github.com/Atrapfare/better-discord/releases/latest/download/StreamQualityUnlocker.exe)** (alle Versionen unter [Releases](https://github.com/Atrapfare/better-discord/releases))

Mehr wird nicht benötigt: kein Node.js, keine Adminrechte, keine weiteren Dateien. Die EXE läuft auf jedem Windows 10/11, denn das nötige .NET Framework 4.x gehört zu Windows.

## Schnellstart

1. Vencord, BetterDiscord oder einen anderen Client-Mod vorher ordnungsgemäß deinstallieren.
2. `StreamQualityUnlocker.exe` doppelklicken.
3. Die Analyse abwarten. Bei einem `[FEHLER]` dem angezeigten Hinweis folgen und **[3] Erneut analysieren** wählen.
4. **[1] Installieren** wählen.
5. Discord starten und beim Streamen die gewünschte Qualität auswählen.

Windows SmartScreen zeigt bei der unsignierten EXE eventuell „Der Computer wurde durch Windows geschützt“. Dann auf **Weitere Informationen → Trotzdem ausführen** klicken. Blockiert ein Antivirus die Datei, muss sie dort freigegeben werden.

**Deinstallieren:** EXE starten und **[2] Deinstallieren** wählen. Das originale Discord wird exakt wiederhergestellt.

**Nach einem Discord-Update:** Discord installiert Updates in einen neuen Ordner `app-x.y.z`, dort fehlt der Unlocker dann. Die EXE erneut starten: Die Analyse zeigt die neue Version als unverändert an, und **[1] Installieren** richtet sie wieder ein. Ältere Versionen mit eigener Installation räumt die Deinstallation mit auf.

## Was die EXE prüft

Vor jeder Aktion analysiert die EXE, ohne etwas zu verändern:

- welche Discord-Varianten unter `%LOCALAPPDATA%` installiert sind (Stable, PTB, Canary, Development) und welche Version jeweils die neueste ist;
- ob Discord unverändert ist, schon installiert ist oder eine fremde Modifikation hat. Vencord, Equicord, BetterDiscord, Replugged, Moonlight und OpenAsar werden namentlich erkannt. Eine BetterDiscord-Injektion im Desktop-Core ergibt nur eine Warnung;
- ob Schreibrechte im Discord-Ordner bestehen, ob `app.asar` von einem anderen Programm gesperrt ist und ob Discord noch läuft. Läuft Discord noch, bietet die EXE an, es zu beenden.

Jeder Punkt wird als `[OK]`, `[INFO]`, `[WARNUNG]` oder `[FEHLER]` mit einem Lösungshinweis angezeigt. Solange ein `[FEHLER]` besteht, wird nicht installiert. Sind mehrere Discord-Varianten installiert, fragt die EXE, welche eingerichtet werden soll.

Kommandozeile (optional):

```
StreamQualityUnlocker.exe check        nur analysieren (Exitcode 0 = Installation möglich)
StreamQualityUnlocker.exe install      analysieren und installieren
StreamQualityUnlocker.exe uninstall    Original wiederherstellen
StreamQualityUnlocker.exe status       Zustand aller Discord-Versionen
  --variant stable|ptb|canary|development   bestimmte Variante wählen
  --discord-root PFAD                       Discord-Ordner direkt angeben
```

## EXE selbst bauen

`Build.cmd` doppelklicken oder `npm run build` ausführen. Ergebnis: `dist\StreamQualityUnlocker.exe`. Benötigt wird nur Windows, weil das `csc.exe` des .NET Framework 4.x verwendet wird; ein .NET SDK ist nicht nötig. Die Dateien aus `src/` werden in die EXE eingebettet.

## So funktioniert die Installation

Die EXE arbeitet nur im `resources`-Ordner der neuesten Discord-Version (`%LOCALAPPDATA%\Discord\app-x.y.z\resources`):

1. Das originale `app.asar` wird in `_app.asar` umbenannt und bleibt unverändert erhalten.
2. Ein neuer Ordner `app` wird angelegt. Electron lädt ihn statt `app.asar`. Er enthält einen kleinen Bootstrap (`index.js`, `package.json`) und unter `app\stream-quality` den Unlocker sowie den Marker `installation.json`.
3. Jede geschriebene Datei wird per SHA256 gegen die eingebettete Version geprüft. Schlägt etwas fehl, wird alles zurückgesetzt.

Beim Start lädt der Bootstrap weiterhin Discords originalen Main-Prozess aus `_app.asar` und hängt den Unlocker vor Discords originales Preload-Skript.

Bei der Deinstallation werden nur Installationen mit dem eigenen Marker entfernt, und `_app.asar` wird wieder zu `app.asar`. Fehlt das Backup oder liegt eine fremde Modifikation vor, bricht die EXE ab, statt Dateien zu raten oder zu überschreiben.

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

- Die EXE starten oder **`StreamQualityUnlocker.exe check`** ausführen: Die Analyse zeigt den Zustand mit Lösungshinweisen.
- **`StreamQualityUnlocker.exe status`** listet für jede Discord-Version, ob der Unlocker installiert ist oder eine fremde Modifikation vorliegt.
- Laufzeitmeldungen beginnen mit `[StreamQuality]` und erscheinen in der Discord-/Chromium-Konsole.
- Nach einem Discord-Update können Suchmarker nicht mehr passen. Dann wird das betroffene Modul original geladen und der Fehler protokolliert, statt Discord mit einem unsicheren Ersatzmuster zu verändern.

## Projektaufbau

- `src/`: der eigentliche Unlocker, der in Discord geladen wird (`bootstrap.js` ersetzt den Einstieg, `main.js` lädt das originale Discord und tauscht den Preload, `preload.js` injiziert `renderer.js`, `renderer.js` patcht die zwei Webpack-Module).
- `installer/StreamQualityUnlocker.cs`: die EXE mit Analyse, Installation und Deinstallation.
- `scripts/build-exe.ps1` und `Build.cmd`: bauen die EXE.
- `tests/`: Node-Tests; die Installer-Tests bauen die EXE und prüfen sie an temporären Discord-Verzeichnissen.

## Entwicklung und Prüfung

Für die Tests werden Node.js 18 oder neuer und Windows PowerShell (für den EXE-Build) benötigt. Es gibt keine externen npm-Abhängigkeiten.

```powershell
npm run check
npm test
npm run build
```

Die Tests decken unter anderem vorab und nachgeladene Webpack-Module, Original-Fallbacks, unveränderte Nitro-Funktionen, Electron-Preload-Verkettung sowie Installation, Reparatur, Host-Updates und Wiederherstellung an temporären Discord-Verzeichnissen ab. Dazu kommen Tests für die Analyse, die Erkennung von PTB und Canary und das interaktive Menü.

Für die endgültige Abnahme ist zusätzlich ein realer Test mit einem Nitro-losen Konto, bewegtem 60-fps-Material und einem zweiten Zuschauerkonto erforderlich.
