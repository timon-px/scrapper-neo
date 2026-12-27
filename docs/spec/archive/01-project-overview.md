# 01 — Project Overview

> Scope: reverse-engineering of the repository `scrapper-win` at commit `6618117` (branch `main`, app version **1.4.3**).
> Analysis-only. No application file was modified.
> Legend used across all documents: **[VERIFIED]** = established from source code · **[INFERRED]** = strong inference from code/naming/config · **[UNKNOWN]** = cannot be established from the repository · **[PROPOSED]** = recommendation for the new product.

---

## 1. What the product is

**Scrapper** is a cross-platform **desktop application** (JavaFX 21, Java 21) with two tools, shown as two tabs in one window:

| Tool | Tab label | One-line purpose |
|---|---|---|
| **Web Parser** ("scrapper") | `Web Parser` | Download a web page (or several captured states of a single-page app) with all of its CSS, JS, images, fonts, video and audio into a local folder that opens offline, after removing analytics/tracking code and, optionally, replacing every link with an `{offer}` placeholder. |
| **Uniqueizer** | `Uniqueizer` | Take one or more local HTML files and rewrite their markup so that each copy differs from the original (random `data-*` attributes, salted CSS classes, cache-busting query strings, small colour shifts, hidden random nodes, randomised OG meta and `alt` texts, optional Latin↔Cyrillic look-alike character swapping, optional `{offer}` link replacement), then save them as `<name>-unique.<ext>`. |

The CI build description is "Application for web scraping and uniqueizing sites" **[VERIFIED: `.github/workflows/ci-cd.yml`]**.

### Inferred business context [INFERRED]
- The `{offer}` placeholder is the macro syntax used by affiliate / traffic-arbitrage trackers: a hosting or tracker system substitutes the real offer URL into `{offer}` at serve time. The tool therefore prepares copies of landing or pre-landing pages to be re-hosted with tracked links.
- The Uniqueizer exists so that several hosted copies of the same page are not byte-identical (different class names, attributes, colours, hidden content).
- The commit author domain suggests an internal tool of a traffic / media-buying team. Users are most likely internal operators, not the general public.
- An unmerged branch `uniqueizer-only` builds a second product edition, named "uniqueizer", that contains only the Uniqueizer tab and strips Selenium and scraper classes from the jar. Two editions were therefore distributed **[VERIFIED: branch diff of `pom.xml`, `MainController.java`, `main-view.fxml`]**.

---

## 2. Technology inventory [VERIFIED]

| Concern | Technology | Version | Notes |
|---|---|---|---|
| Language / runtime | Java | 21 | `maven-compiler-plugin` source/target 21 |
| UI | JavaFX (base, controls, fxml, graphics) | 21.0.5 | FXML views + CSS |
| HTML parsing / HTTP | jsoup | 1.18.3 | page fetch, CSS fetch, DOM manipulation |
| HTTP (assets) | `java.net.http.HttpClient` | JDK | HTTP/2, 10 s connect, 30 s request timeout |
| Browser automation | Selenium Java | 4.32.0 | ChromeDriver; Selenium Manager resolves the driver at runtime |
| Browser extension | Custom MV3 Chrome extension "Scrapper Capture" (`driver/capture-extension.crx`) | 1.0 | capture signalling |
| MIME detection | Apache Tika core | 3.1.0 | name-glob detection, custom font MIME config |
| Encoding helpers | commons-codec | 1.18.0 | Base64 check |
| File utils | commons-io | 2.14.0 | `FilenameUtils`, `FileUtils` |
| CSS colours | csscolor4j | 1.0.0 | parse/format colours in the Uniqueizer |
| JSON / YAML | Jackson databind + dataformat-yaml | 2.18.3 | YAML filter lists; JSON for the dormant text API |
| Utilities | Guava (`Strings`, `AtomicDouble`) | transitive via Selenium | **not declared in `pom.xml`** |
| Logging | SLF4J 1.7.36 + Log4j2 2.17.2 | — | console + `logs/app.log` (relative to the working directory) |
| Build | Maven (wrapper), maven-shade (uber-jar), javafx-maven-plugin | — | main class `com.desktop.Launcher` |
| Packaging | jlink + jpackage; Inno Setup (Windows); `.deb` (Linux); `.dmg` (macOS x64 + aarch64) | — | GitHub Actions matrix |
| Tests | JUnit 5 declared | 5.10.2 | **no test sources exist** (`src/test` absent) |

There is **no database, no server, no network API of its own, no authentication, and no user accounts**. All state is transient, in memory for one run. Configuration is bundled read-only resources.

---

## 3. Repository structure [VERIFIED]

```
scrapper-win/
├─ .github/workflows/ci-cd.yml        # build installers for win / linux-deb / mac / mac-aarch64
├─ .mvn/, mvnw, mvnw.cmd              # Maven wrapper
├─ build-info/
│  ├─ jpackage.txt                    # manual build notes (jlink/jpackage commands, version 1.4)
│  └─ linux/scrapper.desktop          # Linux desktop entry
├─ inno.iss                           # Windows installer script (AppVersion hard-coded 1.4.3)
├─ pom.xml                            # version 1.4.3
└─ src/main/
   ├─ java/com/desktop/
   │  ├─ Launcher.java                # entry point -> ScrapperApplication.main
   │  ├─ application/                 # UI layer (JavaFX)
   │  │  ├─ ScrapperApplication.java  # stage setup, splash, stylesheets
   │  │  ├─ SplashScreen.java
   │  │  ├─ controller/               # MainController, ScrapperController, UniqueizerController
   │  │  │  └─ worker/ControllerWorker.java  # shared UI helpers (choosers, alerts, loading)
   │  │  ├─ utils/                    # AlertUtils, FileExplorerUtils (open folder in OS)
   │  │  └─ validation/               # ScrapperValidation, UniqueizerValidation
   │  └─ core/                        # "business" layer (still depends on JavaFX properties)
   │     ├─ api/                      # ScrapperService, UniqueizerService (+ interfaces)
   │     ├─ common/                   # constants, DTOs, enums, models
   │     ├─ driver/                   # Selenium: ScrapperDriver, CapturePageWorker, JavaScriptDriver,
   │     │                            #           TempProfileManager, DriverProxyManager, DriverWithProfile
   │     ├─ scrapper/                 # ScrapperWorker, FilesWorker, PathHelper, StylesheetWorker
   │     │  └─ processor/             # StylesheetProcessor, HtmlProcessor, FilesProcessor
   │     ├─ storage/                  # StorageWorker (disk + downloads), StorageException
   │     ├─ uniqueizer/               # UniqueizerProcessor, TextUniqueizer, CharSwapper, UniqueizerWorker
   │     └─ utils/                    # DocumentWorker, RegexWorker, ResourceExtractor,
   │                                  # PropertiesWorker, YamlKeywordLoader
   └─ resources/
      ├─ assets/                      # index.css, splash.css, fonts.css, Montserrat TTFs, icons
      ├─ com/desktop/application/     # main-view.fxml, scrapper-tab-view.fxml,
      │                               # uniqueizer-tab-view.fxml, main-view-backup.fxml (dead)
      ├─ config.properties            # uniqueizer.api.url (placeholder host)
      ├─ driver/                      # capture-extension.crx, profile/Default/Preferences
      ├─ filters/                     # meta_keywords.yaml, src_keywords.yaml, inline_keywords.yaml
      ├─ log4j2.xml
      └─ tika/                        # custom-mimetypes.xml, font-mimetypes.xml
```

### Entry points
1. `com.desktop.Launcher.main` → `ScrapperApplication.main`. It sets `prism.lcdtext=false` and `prism.text=t2k` for font rendering, then calls `launch()`.
2. `ScrapperApplication.start`:
   - Shows the undecorated `SplashScreen`: 412×216, 112 px logo.
   - Loads `main-view.fxml` on a daemon thread `Main-UI-Loader`.
   - Applies `index.css` and `fonts.css` and the favicon.
   - Sets the window title to "Scrapper", initial scene 720×540, min 680×520, **max 1280×720**.
   - Shows the stage, then closes the splash on `onShown`.
   - If loading fails, shows the alert "Startup error!" and exits.
3. `MainController.initialize` loads the two tab FXMLs into the tabs `Web Parser` and `Uniqueizer`.

### Layering
`application` (JavaFX controllers) → `core.api` services, which return `CompletableFuture<…ResponseDTO>` and expose a JavaFX `DoubleProperty progressProperty()` → workers and processors → `storage`.
The core layer depends on JavaFX: it uses `DoubleProperty` and `Platform.runLater` inside `DocumentWorker.UpdateProgress`. It is not UI-independent.

---

## 4. Configuration and environment [VERIFIED]

| Item | Location | Value / behaviour |
|---|---|---|
| Text-uniqueizer API URL | `config.properties` → `uniqueizer.api.url` | Placeholder host (`https://<host>/uniqueizer/unique`). Used only by the disabled text-rewrite feature. |
| Default User-Agent | `ScrapperWorkerConstants.DEFAULT_USER_AGENT` | `Mozilla/5.0 (Windows NT 10.0; WOW64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.5756.197 Safari/537.36`. Applied to the main HTML request only. |
| Filter lists | `filters/*.yaml` | Loaded once at class-init. If loading fails, a one-item placeholder is used. |
| Logging | `log4j2.xml` | INFO level, console + `logs/app.log` relative to the current working directory |
| Chrome profile seed | `driver/profile/Default/Preferences` | pins the extension, binds `Ctrl+B` to the extension action |
| Environment variables | — | **None read by the application.** CI uses `APP_VENDOR`, `APP_DESCRIPTION`, `JAR_MAIN_CLASS`, `JLINK_DEPS`, `JPACKAGE_PROPS_*`. |
| Secrets | — | None in the repository. The bundled API URL is a placeholder. |

---

## 5. Build and distribution [VERIFIED]

- `mvn clean package` → shaded uber-jar (`scrapper-1.4.3.jar`) with main class `com.desktop.Launcher`.
- `jlink` builds a trimmed runtime with these modules: `java.base, java.compiler, java.desktop, java.instrument, java.logging, java.management, java.naming, java.net.http, java.rmi, java.scripting, java.sql, java.xml, jdk.jfr, jdk.unsupported, jdk.crypto.ec`.
- `jpackage` output per platform:
  - Windows: app-image, then Inno Setup produces `Scrapper-Setup.exe`. Per-user install (`PrivilegesRequired=lowest`), x64 only, optional desktop icon. `[InstallDelete]` removes all old files on update. AppId GUID `{448ED10E-A3E9-40E4-88EF-7CFE98BE68E7}`.
  - Linux: `.deb` with a desktop entry under the `Utility;Network;Java;` categories.
  - macOS: `.dmg` with bundle identifier `com.timonpx.scrapper`, built for x64 and aarch64.
- CI triggers on **`pull_request_review: submitted`** only. It uploads installers as workflow artifacts. It runs no tests, creates no release, and does no code signing or notarization.
- The version is duplicated in `pom.xml` and `inno.iss`, both 1.4.3. `build-info/jpackage.txt` still mentions 1.4.

---

## 6. Branches [VERIFIED]

| Branch | Status | Content |
|---|---|---|
| `main` | current | everything described here |
| `origin/uniqueizer-only` | unmerged, 9 commits | "uniqueizer" edition: renamed artifact, Selenium `provided`, Guava declared explicitly, shade excludes the driver, Tika and scraper classes, the Scrapper tab is removed |
| `origin/proxy` | unmerged, stale | early refactor adding `GetJsoupResponse(url, proxy)`. Superseded on `main`, where the proxy exists in the core but has no UI. |
| `spa-scrapper`, `uniqueizer`, `design`, `splash`, `ci-cd` | merged | history only |

---

## 7. Size and quality snapshot

- About 70 Java source files, 3 FXML views (plus 1 dead backup), 3 CSS files, 3 YAML filter lists, 1 Chrome extension.
- 0 automated tests. 83 commits between 2025-03 and 2025-05.
- Comments are mixed English and Ukrainian. Naming uses C#-style `PascalCase` public methods in Java, for example `GetWeb` and `SaveAsync`.

See `02-functional-inventory.md` for every feature, `03-business-logic.md` for exact algorithms, and `04-technical-audit.md` for defects and risks.
