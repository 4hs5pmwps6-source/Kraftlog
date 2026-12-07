# KraftLog – Installation auf dem iPhone

KraftLog ist eine **Web-App (PWA)**. Sie wird einmal über eine Internetadresse geöffnet und dann über Safari
auf den Home-Bildschirm gelegt. Danach startet sie wie eine normale App: im Vollbild, ohne Browserleiste und
auch **offline**. Nur der Claude-Trainer braucht Internet.

**Deine Adresse: https://4hs5pmwps6-source.github.io/Kraftlog/** – in Safari öffnen und wie unten beschrieben
installieren.

Für die Installation muss der App-Ordner **einmal über HTTPS** erreichbar sein. Das ist kostenlos möglich und
für dich bereits erledigt. Die folgenden Wege brauchst du nur, falls du die App woanders hosten willst.

## Weg A: GitHub Pages (empfohlen, kostenlos, dauerhaft)

1. Kostenloses Konto auf https://github.com anlegen (falls noch nicht vorhanden).
2. Neues, leeres Repository anlegen, z. B. `kraftlog`, Sichtbarkeit **Public**.
   (Öffentlich ist nur der Programmcode. Deine Trainingsdaten bleiben immer auf deinem iPhone.)
3. Den Inhalt dieses Ordners hochladen: „Add file“ → „Upload files“ → alle Dateien und Ordner hineinziehen
   → „Commit changes“.
4. Im Repository: **Settings → Pages → Build and deployment → Source: „Deploy from a branch“**,
   Branch `main`, Ordner `/ (root)` → **Save**.
5. Nach 1–2 Minuten erscheint dort die Adresse, z. B. `https://DEINNAME.github.io/kraftlog/`.

## Weg B: Netlify Drop (ohne GitHub, braucht einen Computer)

1. Auf dem Computer https://app.netlify.com/drop öffnen und ein kostenloses Konto anlegen.
2. Den entpackten Ordner `kraftlog` in das Fenster ziehen.
3. Netlify zeigt eine Adresse wie `https://irgendwas.netlify.app` – fertig.

## Auf dem iPhone installieren

1. Die Adresse in **Safari** öffnen (wichtig: Safari, nicht Chrome).
2. Unten auf das **Teilen-Symbol** (Quadrat mit Pfeil nach oben) tippen.
3. **„Zum Home-Bildschirm“** wählen → „Hinzufügen“.
4. KraftLog über das neue Symbol auf dem Home-Bildschirm starten.

## Wichtig zu deinen Daten

- Alle Daten (Trainings, Pläne, Ernährung) liegen **nur auf deinem iPhone**, nicht in einer Cloud.
- **Löschst du die App vom Home-Bildschirm, sind die Daten weg.** Mach deshalb ab und zu eine Sicherung:
  *Profil → Daten → Sicherung exportieren* (z. B. in „Dateien“ oder iCloud Drive speichern).
- Über *Sicherung importieren* holst du die Daten zurück, z. B. auf ein neues iPhone.

## Claude-Trainer

- **Ohne Schlüssel (Standard):** Der Trainer stellt deine Angaben zusammen und öffnet Claude
  (App oder claude.ai). Dort besprichst du den Plan. Danach kopierst du Claudes letzte Antwort und fügst sie in
  KraftLog ein. Der Plan wird automatisch übernommen.
- **Optional mit API-Schlüssel:** Unter *Profil → Claude-Trainer* kannst du einen Anthropic-API-Schlüssel
  hinterlegen (https://console.anthropic.com → API Keys). Dann chattest du direkt in der App mit dem Trainer.
  Das wird nach Nutzung abgerechnet, ein Plan kostet meist nur wenige Cent. Der Schlüssel bleibt auf dem Gerät.

## Updates

Neue Versionen lädst du einfach in denselben Ort hoch (GitHub/Netlify). Beim nächsten Start zeigt KraftLog
„Neue Version verfügbar → Neu laden“. Deine Daten bleiben dabei erhalten.
