# Nach wf-finish erledigen (vor Veröffentlichung)
Aus der Sicherheitsprüfung als "kein Sicherheitsproblem" verworfen, aber echte Robustheitsfehler (Datensicherheit!):
1. store.js runTx: synchroner Fehler in fill(tx) bricht die Transaktion nicht ab -> fehlgeschlagener Import löscht trotzdem Daten auf der Platte (repro: collections.workouts=[{id:true}]). Fix: try/catch um fill, tx.abort(), reject; Zeilen mit ungültigen Keys vorher ablehnen.
2. importAll: meta-Werte ungeprüft -> profile.name=5 lässt Profil-Tab (einziger Ort für Import/Export/Löschen) dauerhaft abstürzen. Fix: bekannte meta-Formen bereinigen (profile, settings, coachDraft, coachChat, activeWorkout), Kernfelder (exercises/sets Arrays) prüfen, Profil-Seite defensiv rendern, Datenbereich in eigenem try/catch.
Prüfen, ob sec-fix das schon abgedeckt hat (grep runTx/abort, Hostile-Backup-Test), sonst gezielt fixen + adversarial verifizieren + e2e neu laufen lassen.

UPDATE 14:38: Beide Punkte wurden von sec-fix erledigt (runTx abort, js/backup.js sanitizeBackup, Hostile-Backup-e2e). Nach wf-finish nur kurz gegenprüfen (e2e grün, grep abort), kein eigener Fix-Lauf nötig.
