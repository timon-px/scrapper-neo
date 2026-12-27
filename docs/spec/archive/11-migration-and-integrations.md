# 11 — Migration, Data Continuity & Integrations

The new product lives in a separate repository with no access to the old code or infrastructure. This document lists everything that must be carried over **as data or decisions**, never as code.

---

## 1. What exists today that must be reproduced

| Asset | Status in old product | Action for new product |
|---|---|---|
| Persistent user data | **None.** No database, no settings file, no history. [VERIFIED] | Nothing to migrate. New installs start empty. |
| Output folders already produced by users | Plain files on users' disks | Fully compatible. The new uniqueizer accepts old outputs, and re-running is idempotent for T2, T4 and T6 (see the feature spec). The new capture output uses the same sub-folder names (`css/ js/ assets/ fonts/ videos/ audios/`) and page names (`index.html`, `index_N.html`). Only the job-folder timestamp format changes (`<host>_<epochMillis>` → `<host>_<YYYYMMDD-HHmmss>`). |
| Filter lists | Bundled YAML | Recreate verbatim as default seed data (§3). |
| Uniqueizer constants and the homoglyph table | Java constants | Recreate verbatim (they are in the feature spec). |
| `{offer}` placeholder | Hard-coded | Default value of a setting. |
| Default User-Agent | Hard-coded Chrome 114 string | Replaced by a setting whose default tracks the bundled Chromium version (§4). |
| Text-rewrite endpoint | `config.properties` with a placeholder host | User setting (Experimental). No real endpoint value is known or carried over. |
| Chrome extension, profile seed, Tika MIME config | Bundled resources | **Not migrated.** Replaced by the embedded capture window and the new MIME classification. |
| App icons | `favicon.ico/.png/.icns`, `favicon-linux.png` | Reuse the artwork. Regenerate the platform icon sets (1024 px master → electron-builder icon set). |
| Installer identity | Inno Setup AppId `{448ED10E-A3E9-40E4-88EF-7CFE98BE68E7}`; macOS bundle `com.timonpx.scrapper`; Linux package `scrapper` | See §5. |

## 2. External services and integrations

| Integration | Purpose | Data exchanged | Config / credentials | Status |
|---|---|---|---|---|
| **Target websites** | Pages and assets to capture | HTTP GET requests (UA, Referer); responses saved to disk | Optional proxy (host, port, protocol, username, password) | Core |
| **Proxy server** (user-supplied) | Route capture traffic | All capture and engine traffic | `settings.network.proxy`; password encrypted at rest | Improved (was unreachable) |
| **Text-rewrite service** (unknown implementation) | Rewrite page text | Page text nodes as JSON (§ protocol in the API spec) | Endpoint URL, language, optional auth header and token | Optional, off by default. **[UNKNOWN]** who operates it and what auth it needs. |
| **Update feed** (GitHub Releases or generic HTTPS) | Auto-update | Version metadata, signed installers | Repo owner/name or feed URL at build time; `GH_TOKEN` in CI only | New |
| **Code-signing services** | Trusted installers | Build artifacts | Windows: Authenticode certificate (`CSC_LINK`, `CSC_KEY_PASSWORD` or a cloud HSM equivalent). macOS: Developer ID certificate (`CSC_LINK`, `CSC_KEY_PASSWORD`), notarisation (`APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`, or an App Store Connect API key) | New, credentials required |
| **Crash reporting** (Sentry, optional) | Diagnostics | Stack traces, app version, OS. No page content, URLs or paths (scrubbed). | `SENTRY_DSN` at build time; user opt-in | Optional |
| Selenium Manager / ChromeDriver / Google Chrome | Driver mode in the old product | — | — | **Removed** |

No other third-party API is used [VERIFIED].

## 3. Default filter lists (verbatim seed data)

Seed these with `builtin=1, enabled=1`. Matching is case-insensitive in the new product. Duplicates in the original lists (`_paq.push(`, `bat.bing.com`) are seeded once.

### 3.1 `element_selector` (remove matching elements)
```
meta[name=robots]
meta[name=author]
meta[name=generator]
meta[name=application-name]
meta[name=keywords]
meta[name=description]
meta[name=url]
meta[http-equiv=refresh]
meta[property=article:publisher]
meta[property^=og:]
meta[name^=twitter:]
meta[property^=fb:]
meta[name^=msapplication-]
link[rel=canonical]
link[rel=shortlink]
link[rel=publisher]
link[rel=author]
link[rel=alternate]
link[rel=manifest]
link[rel=help]
link[rel=license]
link[rel=prefetch]
link[rel=dns-prefetch]
link[rel=preconnect]
link[rel=amphtml]
script[type=application/ld+json]
```
*Implementation note*: CSS selectors with `:` in attribute values must be quoted for spec-compliant engines. Seed them as `meta[property="article:publisher"]`, `meta[property^="og:"]`, `meta[name^="twitter:"]`, `meta[property^="fb:"]`, `script[type="application/ld+json"]`, and quote all values uniformly (`meta[name="robots"]`, …). The behaviour is unchanged.

### 3.2 `src_keyword` (remove `script[src]` / `iframe[src]` whose src contains it)
```
www.google-analytics.com
connect.facebook.net
mc.yandex.ru
bat.bing.com
googletagmanager.com
cdn.mxpnl.com
snap.licdn.com
www.mixpanel.com
js.hs-scripts.com
www.hotjar.com
analytics.twitter.com
platform.twitter.com
www.pinterest.com
www.optimizely.com
www.adroll.com
s.analytics.yahoo.com
cdn.segment.com
js.zarget.com
securepubads.g.doubleclick.net
connectid.analytics.yahoo.com
ad.doubleclick.net
www.addthis.com
pagead2.googlesyndication.com
cdn.dynatrace.com
www.impactradius.com
px.ads.linkedin.com
secure-ds.serving-sys.com
www.facebook.com
static.chartbeat.com
static.klaviyo.com
js.intercomcdn.com
static.hotjar.com
ajax.googleapis.com
```
*Product note*: `ajax.googleapis.com` hosts jQuery and other libraries, not only trackers. Removing it can break pages. It stays in the defaults for parity, and its seed `note` is "Hosts common JS libraries (e.g. jQuery); disable if pages break". **[Open question: keep it enabled by default?]**

### 3.3 `inline_keyword` (remove inline `<script>` whose text contains it)
```
gtag('config'
gtag('event'
gtag('set'
gtag('js'
www.google-analytics.com
fbq('track'
fbq('init'
window.FB
mixpanel.init(
mixpanel.track(
mixpanel.push(
_hj.pushState
_hj('trigger')
_hj('identify')
_paq.push(
plausible(
gtm.push(
fbPixel.push(
_gaq.push(
window.adroll
window.addthis
_satellite.push(
var _cio
window._prum
analytics.linkedin.com
_linkedin_data_partner_id
trackEvent(
trackPageView(
trackAnalytics(
```
*Behaviour change*: in the old product, the five entries containing uppercase letters (`window.FB`, `fbPixel.push(`, `trackEvent(`, `trackPageView(`, `trackAnalytics(`) never matched because of a case bug. Case-insensitive matching activates them. This is intended.

## 4. Configuration variables required

| Name | Where | Required | Purpose |
|---|---|---|---|
| `APP_EDITION` | build env | no (default `full`) | `full` or `uniqueizer` |
| `UPDATE_PROVIDER` / `UPDATE_OWNER` / `UPDATE_REPO` or `UPDATE_FEED_URL` | build env (electron-builder `publish`) | for releases | Auto-update source |
| `SENTRY_DSN` | build env | no | Opt-in crash reporting |
| `GH_TOKEN` | CI secret | for releases | Publish GitHub Releases |
| `CSC_LINK`, `CSC_KEY_PASSWORD` (per platform), `WIN_CSC_LINK`, `WIN_CSC_KEY_PASSWORD` | CI secrets | for signed releases | Code signing |
| `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID` (or `APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`) | CI secrets | for macOS releases | Notarisation |
| Runtime env vars | — | none | — |

**Default User-Agent** (setting `network.userAgent`):
```
Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/<CHROME_MAJOR>.0.0.0 Safari/537.36
```
`<CHROME_MAJOR>` is the major of `process.versions.chrome` of the bundled Electron. It is computed at first run, and "Reset to default" recomputes it.

The old default, `Mozilla/5.0 (Windows NT 10.0; WOW64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/114.0.5756.197 Safari/537.36`, was outdated and is not reused.

## 5. Installation continuity
- **Windows**: the old app is installed per-user by Inno Setup under AppId `{448ED10E-A3E9-40E4-88EF-7CFE98BE68E7}`. The new NSIS installer uses a new app ID (e.g. `com.scrapper.desktop`), so both can coexist.
  - Recommended: the new NSIS installer runs a custom `preInit` macro that detects the old Inno uninstall key (`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\{448ED10E-A3E9-40E4-88EF-7CFE98BE68E7}_is1`). If found, it offers to run the old uninstaller silently.
- **macOS**: the old bundle ID `com.timonpx.scrapper` differs from the new one. Users delete the old app manually. Release notes say so.
- **Linux**: the old `.deb` package is named `scrapper`. If the new package keeps the name `scrapper`, apt upgrades it in place (the version must be higher than 1.4.3, for example 2.0.0). This is the recommended approach.
- **Versioning**: the new product starts at **2.0.0**, with the single source of truth in `apps/desktop/package.json`.

## 6. Data migration procedures
- None required: no persistent state exists in the old product.
- **Optional one-time import** (nice-to-have, not in v1): none, because there is nothing to import.
- **Team configuration rollout**: after v2 ships, a team lead configures filters, presets and the proxy (without its password), uses *Export settings*, and shares the JSON. Users then run *Import settings*.

## 7. Safe transfer of business data
- Previously captured folders: no action needed. Users can re-run the uniqueizer on them.
- If a team wants old captures in History: out of scope (no metadata exists to reconstruct jobs).

## 8. Open questions (integration)
1. Does the text-rewrite service still exist? Who owns it, and what is its auth scheme? If not, should the Experimental section be omitted from v2?
2. Are code-signing certificates available (Windows OV/EV, Apple Developer account)?
3. Update hosting: public GitHub Releases, or a private feed?
4. Should `ajax.googleapis.com` remain a default src filter?
