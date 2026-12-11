# Veröffentlichen ohne Code

Für Timur. Inhalte sind Markdown-Dateien unter `src/content/`. Seit Revision 7
(Gold-Bug) gibt es zwei Wege, die dasselbe tun:

- **Gold-Bug Studio** (`npm run studio`): eine lokale Schreib-App im Browser.
  Schreiben, Vorschau, Bilder, Commit, Veröffentlichen.
- **Terminal:** `npm run new:post`, `npm run edit`, `npm run publish`.

Es gibt keinen Admin im Internet, kein Login und keinen zusätzlichen
Server-Prozess für die Inhalte. Caddy wird beim Veröffentlichen weder
geändert noch neu geladen. Die Seite ist nur noch englisch.

Voraussetzung: Der Livegang ist gelaufen (`./go-live.sh`, `docs/GO-LIVE.md`).
Er richtet auf dem Server `releases/`, den Symlink `current` und den Helfer
für das Veröffentlichen **ohne Passwort** ein. Vorher bricht `publish` mit
einem Hinweis ab.

## 1. Gold-Bug Studio

```sh
npm run studio                 # öffnet den Browser
npm run studio:desktop         # einmalig: Eintrag im Startmenü (Linux)
```

Das Studio läuft nur auf `127.0.0.1` mit zufälligem Port; der Link mit dem
Startschlüssel öffnet sich von selbst. Daneben läuft `astro dev` für die
Vorschau (Entwürfe sichtbar).

- **Links:** Artikel, Projekte und die /now-Seite; „New“ legt einen Entwurf
  an (`draft: true`, heutiges Datum in Berliner Zeit).
- **Mitte:** der Markdown-Text mit Frontmatter. Speichern prüft gegen
  dieselben Schemas wie der Build; bei einem Fehler bleibt die Datei
  unverändert und die Meldung steht darunter. Projekte und /now bekommen
  beim Speichern `updated: <heute>`.
- **Bilder** (nur bei Artikeln): PNG, JPEG, WebP oder AVIF bis 5 MB, Alt-Text
  ist Pflicht; das Studio fügt die Markdown-Zeile ein.
- **Commit and publish:** „Commit“ committet nur `src/content/` und
  `timestamps/` (mit dem Pre-Commit-Hook). „Dry run“ zeigt, was sich live
  ändern würde, „Publish“ veröffentlicht (dieselben Schritte wie
  `npm run publish`, Abschnitt 4, Ausgabe im Protokoll darunter). Nichts
  wird nach GitHub gepusht.

Wohin „Publish“ geht, steht in `private/studio.env`
(`PUBLISH_SSH_TARGET=<ssh-target>`, git-ignoriert; `go-live.sh` legt die
Datei an). Ohne diese Datei bleibt der Knopf aus.

## 2. Im Terminal schreiben

```sh
npm run new:post -- --title "My title" --topic mathematics
npm run new:project -- --title "My project" --repo timur-manjosov/<name>
npm run edit -- post my-title
npm run edit:now
npm run edit -- about            # ebenso: contact, privacy
```

`--topic`: `mathematics`, `computer-science`, `cryptography` oder `opinions`
(die vier Themen unter `/writing/<topic>/`). Nach dem Schließen des Editors
wird das Frontmatter gegen dasselbe Schema geprüft, das der Build benutzt.

**Frontmatter eines Artikels:**

| Feld | Pflicht | Bedeutung |
|---|---|---|
| `title` | ja | Titel (höchstens 120 Zeichen) |
| `description` | ja | 20–300 Zeichen, für Suchmaschinen am besten ≤ 160 |
| `date` | ja | Erscheinungstag (Abschnitt 4, „Geplante Artikel“) |
| `topic` | ja | eines der vier Themen |
| `updated` | nein | setzen, wenn sich ein veröffentlichter Artikel inhaltlich ändert |
| `draft` | nein | `true`: nur in der Vorschau sichtbar |
| `toc` | nein | Inhaltsverzeichnis erzwingen oder abschalten |

**Im Text:** Formeln mit `$…$` und `$$…$$` (werden beim Build zu MathML),
Code in Blöcken mit Sprachangabe (` ```python `), Fußnoten mit `[^1]`.
**Bilder** neben den Artikel, etwa `src/content/blog/my-title/figure.png`,
eingebunden mit `![What the figure shows](./my-title/figure.png)`. Ohne
Alt-Text, mit einer externen Adresse oder als `<img>`-HTML scheitert der
Build mit Datei und Zeile. Jede Zahl in einem Artikel kommt aus einem
Skript in `tests/articles/` (`npm run check:articles:system`).

## 3. Vorschau

```sh
npm run dev          # http://localhost:4321/writing/ – Entwürfe und geplante Artikel sichtbar
```

## 4. Veröffentlichen

1. Im Frontmatter `draft: false` setzen.
2. Committen (mit der noreply-Adresse; im Studio „Commit“).
3. Erst ansehen, dann veröffentlichen:

```sh
npm run publish -- --dry-run
npm run publish
```

(Ohne `--target` gilt `PUBLISH_SSH_TARGET` aus der Umgebung; das Studio liest
`private/studio.env`.)

`publish` macht der Reihe nach:

1. **Vorprüfung:** sauberer Git-Baum, Branch `main` (`publish.branches` in
   `deploy/site-config.json`; sonst `--any-branch`), private Datei vorhanden.
2. **Bauen:** `deploy/build-release.sh`: frisches `npm ci`, `npm run check`,
   frische GitHub-Daten, OpenTimestamps für neue Artikel, Release-Build.
   Dauert einige Minuten.
3. **Änderungsübersicht** gegenüber der Live-Version: neue, geänderte und
   entfernte Seiten, geplante Artikel mit Datum.
4. **Bestätigung** (`--yes` überspringt sie), dann **ohne Passwort** über den
   Helfer auf dem Server: Das Archiv geht per SSH an
   `sudo -n /usr/local/sbin/goldbug-publish apply <id>`. Der Helfer prüft es
   (nur Dateien und Ordner, Größen, Namen) und schaltet um wie bisher.
   Fehlt der Helfer (oder mit `--with-password`), lädt `publish` nach
   `~/deploy-staging/publish/<id>/` hoch und fragt einmal nach dem
   sudo-Passwort.
5. **Auf dem Server:** Entpacken nach `<web root>/releases/<id>/`,
   atomares Umschalten von `current`, Nachprüfung per HTTP (feste Seiten
   200, Sicherheitsheader und CSP genau wie konfiguriert, 404). Schlägt
   etwas fehl, wird **automatisch zurückgeschaltet**.

### Geplante Artikel

Ein Artikel mit `date` in der Zukunft ist im veröffentlichten Build
**vollständig draußen** (Seite, Listen, Feeds, Sitemap, Ledger, llms.txt).
Er erscheint mit dem ersten `publish` **an oder nach** seinem Datum
(Berliner Kalendertag). Daten nie in die Vergangenheit setzen.

### Ledger und OpenTimestamps

Jeder veröffentlichte Artikel steht im Ledger (`/ledger.json`, die Liste
auf `/writing/`): sein Text (der Markdown-Zwilling `index.md`) wird gehasht,
die Hashes bilden eine Kette. `build-release.sh` stempelt neue Texte mit
OpenTimestamps (`timestamps/<slug>/<hash>.md.ots`) und lädt bestätigte
Beweise nach. Danach die Beweise committen:

```sh
npm run ots -- status            # was gestempelt und was bestätigt ist
npm run ots -- upgrade           # ein paar Stunden später: Bitcoin-Bestätigung holen
git add timestamps && git commit -m "chore(timestamps): proofs"
```

Prüfen kann es jeder ohne Code der Seite:
`python3 tests/ledger/verify_ledger.py --base https://timurmanjosov.com`.
Ein geänderter Artikel bekommt einen neuen Hash und einen neuen Stempel; der
alte Beweis bleibt gültig für den alten Text.

## 5. Prüfen und zurückrollen

```sh
npm run verify:live                  # alle URLs der Sitemap, Header, CSP, Feeds, Ledger, GitHub-Daten
npm run publish -- --rollback --dry-run
npm run publish -- --rollback        # zurück zur vorigen Version, ohne Passwort
```

Wiederholtes `--rollback` geht weiter zurück. Der Helfer behält die letzten
5 Versionen. Die alte Seite (`releases/legacy-…`) wird nie gelöscht.

Den ganzen Livegang zurücknehmen (Seite, Caddyfile, Helfer, Timer):
`docs/DEPLOY.md` §6.

## 6. GitHub-Daten und „showcase“

Die Tabelle unter `/work/` zeigt die öffentlichen Repositories mit dem
Topic **`showcase`**. Auf dem Server holt ein Timer alle sechs Stunden die
Commit-Zahlen (als Benutzer `goldbug`, ohne Token); bei jedem Fehler bleibt
die letzte gute Datei online. Ein Repository aufnehmen oder entfernen:

```sh
gh repo edit timur-manjosov/<name> --add-topic showcase
gh repo edit timur-manjosov/<name> --remove-topic showcase
```

Ein neu markiertes Repository erscheint nach dem nächsten Timer-Lauf als
Zeile (ohne eigene Projektseite); eine Projektseite mit Text entsteht mit
`npm run new:project -- --repo timur-manjosov/<name>`. Wird ein Repository
entfernt, dessen Projektseite live ist, behalten Server und Build die alten
Daten, bis eine neue Version ohne diese Seite veröffentlicht ist.

## 7. Spickzettel

| Was | Befehl |
|---|---|
| Schreib-App | `npm run studio` |
| Neuer Artikel | `npm run new:post -- --title "…" --topic …` |
| Neues Projekt | `npm run new:project -- --title "…" --repo timur-manjosov/…` |
| Bearbeiten | `npm run edit -- post <slug>` · `project <slug>` · `about` · `npm run edit:now` |
| Vorschau | `npm run dev` |
| Alle Prüfungen | `npm run check` |
| Ansehen, was sich ändert | `npm run publish -- --dry-run` |
| Veröffentlichen | `npm run publish` |
| Zurück | `npm run publish -- --rollback` |
| Zeitstempel | `npm run ots -- status` · `upgrade` |
| Header, Redirects, Caching ändern | `deploy/site-config.json`, dann `./ship.sh <ssh-target>` |

## 8. Typische Fehlerbilder

| Meldung | Bedeutung, was tun |
|---|---|
| `the working tree has uncommitted changes` | Erst committen (im Studio „Commit“). |
| `branch … is not in publish.branches` | Auf `main` wechseln. |
| `the Caddy site block would change` | Header, Redirects oder Caching haben sich geändert: nur über `./ship.sh`. |
| `… is not a symlink` | Der Livegang ist noch nicht passiert. |
| `Image policy … has no alt text` | Alt-Text ergänzen. |
| Schemafehler beim Speichern | Feldname oder `topic` prüfen; die Meldung nennt das Feld. |
| `goldbug-publish: …` | Der Helfer hat das Archiv abgelehnt (Grund in der Zeile); live bleibt alles, wie es war. |
| `… check(s) failed; switching back` | Die neue Version lieferte einen Fehler; die alte ist wieder live. |
| `another publish is running` | Ein zweiter Lauf parallel; warten. |
| Artikel fehlt nach `publish` | `draft: true`? Datum in der Zukunft? |

## 9. Was man nie tut

- Dateien im Web-Root von Hand ändern. Immer `publish` oder `--rollback`.
- Den generierten Block im Caddyfile von Hand bearbeiten.
- Werte aus `private/` in versionierte Dateien schreiben
  (`npm run check:private` fängt das ab).
- Mit der privaten E-Mail-Adresse committen und pushen
  (`npm run check:prepush` vor jedem Push).
- Artikel rückdatieren; Bilder von fremden Servern einbinden.
