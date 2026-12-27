# Prompt for Claude Code: integrate the site-uniqueization logic

> Copy everything below the line into Claude Code, opened in the TARGET project.
> It describes only the core logic: what happens to the site's files, paths and markup.
> Routes, controllers, UI, upload/download, trackers (Keitaro etc.), batching and logging
> are out of scope. The target project already has those.

---

## Task

My project already has a simple "site uniqueizer": it takes a zipped website (a landing or offer:
`index.html` + folders with css/js/images/fonts) and changes it so every copy differs from the
others but still works the same in the browser.

Replace or extend the existing uniqueization logic with the more complete algorithm below.
**Keep the project's existing entry points** (routes, buttons, CLI commands, services that call the
uniqueizer) and its signatures where you can. Change only the internals that transform the archive.

Before writing code:
1. Find where the project currently uniqueizes a site (search for zip handling, `index.html`,
   jsoup/cheerio/BeautifulSoup/HtmlAgilityPack, random classes/attributes, folder renaming).
2. Tell me in a few lines what the current logic does and what you will replace. Then implement.
3. Use the project's language and libraries. The reference was Java 21 + Spring + jsoup. Use the
   equivalent HTML parser in this stack (it must parse HTML leniently and write it back **without
   pretty-printing**, so the layout isn't reformatted).

The input is the zip bytes. The output is new zip bytes plus a result object:
`{ zipBytes, uniqueized: bool, reason: string|null, stats: {htmlModified, backupsRemoved, foldersRenamed} }`.
If `uniqueized == false`, callers must NOT treat it as a success and must not re-upload or save
the archive (show the reason as an error instead).

---

## 1. Overall structure (pipeline)

Build it as a small pipeline of independent steps over the archive:

```
TransformContext { bytes, halted, haltReason, stats: Map<String,int> }

uniqueize(zip):
    ctx = new TransformContext(zip)
    for step in [IndexHtmlStep, PathUniqueizeStep]:     // order matters
        if ctx.halted: break
        step.transform(ctx)
    return { ctx.bytes, uniqueized = !ctx.halted, reason = ctx.haltReason, stats = ctx.stats }
```

- Each step reads the zip from `ctx.bytes`, builds a new **ordered** map `entryName -> bytes`
  (a `null` value means a directory entry), repacks it, and writes it back to `ctx.bytes`.
- **Keep entry order** when reading and repacking the zip (use an insertion-ordered map).
- Reading a corrupt zip, or repacking with a duplicate entry name, throws an
  `ArchiveProcessingException`. Callers treat it as "archive can't be processed" (HTTP 422 or an
  error message in the UI). Never return a half-broken archive.
- Text files are read and written as UTF-8.

Also expose a second, lighter entry point, `processIndexHtml(zip)`, that runs ONLY step 1 (markup +
backup, no renaming), if the project has a place for it.

---

## 2. Configuration

Put these settings wherever the project keeps its config. The defaults are shown.

| Setting | Default | Meaning |
|---|---|---|
| `excludedFolders` | `["send"]` | Folders left **completely** untouched, with everything inside: no rename, no path rewriting, no markup changes, bytes copied as is. Normalize: trim, strip leading/trailing `/`, drop empties. A path is excluded if `path == e` or `path.startsWith(e + "/")`. |
| `randomAttrProbability` | `0.3` | Chance for markup rule 2 (below). |
| `renameFileExtensions` | `png jpg jpeg gif svg webp ico bmp avif apng tiff tif mp4 webm ogg ogv mp3 wav m4a woff woff2 ttf eot otf` | Only files with these extensions get renamed. Normalize: lowercase, strip leading dots. An empty list turns file renaming off and leaves only folder renaming. |
| `keepFilenames` | `["favicon.ico"]` | Exact file names (case-insensitive) that are never renamed. |

---

## 3. Random tokens (shared by all steps)

```
PREFIXES = ["coz", "moz", "loz", "taz", "kaz"]
randomPrefix()  -> random item of PREFIXES
randomDigits()  -> random int 0..999 formatted as 3 digits ("007", "123")
randomDataAttrName() -> "data-" + randomPrefix()            e.g. data-moz
randomClass()        -> randomPrefix() + "-" + randomDigits() e.g. moz-123
```

**Key principle: re-running must not pile things up.** The same archive may go through the
uniqueizer many times. Every change first removes our own previous markers, then adds fresh ones:

- "our" data attribute = any of `data-coz|data-moz|data-loz|data-taz|data-kaz`
- "our" class = `<prefix>-<only digits>` where prefix is in PREFIXES (e.g. `kaz-042`)
- "our" name suffix = regex `-(coz|moz|loz|taz|kaz)-\d{3}$` (at the end of a folder name, or right
  before the extension of a file name)

Helpers:
```
replaceOrAddDataAttr(el): remove all our data-* attrs from el; el.attr(randomDataAttrName(), randomDigits())
replaceOrAddClass(el):    remove our classes from el; insert randomClass() at a RANDOM position
                          among the existing classes (0..count, inclusive), write back joined by " "
hasOurDataAttr(el):       el has any of our data-* attrs
```

---

## 4. Step 1: IndexHtmlStep (markup + exactly one backup)

Goal: every `index.html` gets uniqueized markup, and the original markup is kept next to it as
`index-original.html`.

Definitions:
- index file = entry named exactly `index.html` or ending with `/index.html` (any folder depth)
- backup file = file name matching `^index-original(?:-(\d+))?\.html$` (case-insensitive).
  Sort order: `index-original.html` = 0, `index-original-N.html` = N.
- `dir` of an entry = everything up to and including the last `/` (`""` for root).

Algorithm:
1. `indexDirs` = dirs that contain a non-excluded `index.html`.
2. `keptBackup[dir]` = for each dir in `indexDirs`, the **earliest** existing backup
   (lowest sort order). This is the pristine, pre-uniqueization markup.
3. Walk the entries in order and build the output:
   - directory entry or excluded path -> copy as is
   - backup file whose dir is in `indexDirs` -> **drop it** (count as removed)
   - `index.html` ->
     - put `dir + "index-original.html"` = `keptBackup[dir]`'s bytes if there is one, else the
       current `index.html` bytes (first run). So the backup is **never overwritten** with already
       modified markup.
     - put `index.html` = `HtmlModifier.modify(currentHtml)`
     - `modified++`
   - anything else -> copy as is
4. `backupsRemoved = removed - keptBackup.size()` (the re-emitted one wasn't really removed).
5. Record `htmlModified`, `backupsRemoved`, pack and save the bytes.
6. If `modified == 0`, call `ctx.halt("no index.html found in archive")`. A site with only
   `index.php` etc. is NOT uniqueized, and that is reported, not hidden.

Result: each landing folder ends up with exactly two entry points, `index.html` (modified) and
`index-original.html` (clean). Old `index-original-1.html`, `-2.html`, ... are cleaned up.
Folders with backups but no `index.html` are left alone.

### 4.1 HtmlModifier (applied to index.html only)

```
modify(html):
    doc = parse(html); disable pretty print
    for el in doc.body.allElements (document order, includes nested):
        if el.tag in [html, head, body, script, style, noscript]: continue
        for rule in elementRules (in order): rule.apply(el)
    for rule in documentRules (in order): rule.apply(doc)
    return doc.outerHtml()
```

Make rules pluggable: an `ElementRule { apply(el) }` and `DocumentRule { apply(doc) }` interface,
with all implementations collected and run in a fixed order. Adding a rule should not require
editing the modifier.

Element rules, in this order:

1. **EmptyElementDataAttrRule:** if the element has **no child elements** (text inside is fine:
   `<p>hi</p>`, `<span></span>`, `<img>`, `<br>`) -> `replaceOrAddDataAttr(el)`.
2. **RandomDataAttrRule:** if tag != `div` and `random() < randomAttrProbability` ->
   `replaceOrAddDataAttr(el)`. Because replace-or-add removes ours first, an element never ends up
   with two of our attributes. If it doesn't fire, an existing marker is left as is.
3. **ContainerClassRule:** if tag is in `div, nav, aside, footer, header, section, article, main`
   **and it already has a non-blank class** -> `replaceOrAddClass(el)`. Class-less containers are
   not touched.

Document rule:

4. **ScriptInjectionRule:**
   - remove every `<script>` in the document that `hasOurDataAttr` (scripts injected on a previous run)
   - append `random 1..3` new inline `<script>` elements at the end of `<body>`. Each one gets
     `randomDataAttrName() = randomDigits()` (that's how they're found next time), and its body is
     a random item of the pool, inserted as raw data (not escaped):
     ```
     window.__uq=window.__uq||{};window.__uq.t=Date.now();
     (function(){var k='uq_'+Math.random().toString(36).slice(2);})();
     document.addEventListener('DOMContentLoaded',function(){});
     (function(){try{var s=Math.floor(Math.random()*1e6);}catch(e){}})();
     window.__uqSeed=(window.__uqSeed||0)+1;
     ```
     (These are harmless placeholders. Keep the pool as one constant so it can be swapped.)

---

## 5. Step 2: PathUniqueizeStep (rename folders/files + rewrite every reference)

Goal: every folder gets a random suffix, allowlisted asset files get a random suffix, and **every
reference to them in HTML and CSS is rewritten**, so the site still loads. This runs on the output
of step 1, so the modified `index.html` and `index-original.html` both get their paths fixed.

### 5.1 Collect

- `files` = all entry names not ending in `/`.
- `dirs` = every folder path, **including implicit ones** (zips often have no directory entries):
  for each entry, take its parent path and add it and all its ancestors (`a/b/c` -> `a/b/c`, `a/b`, `a`).
  Store dirs without a trailing slash.
- If both are empty, return the archive unchanged.

### 5.2 Build the rename maps (PathRewriter constructor)

```
ourSuffix = /-(coz|moz|loz|taz|kaz)-\d{3}$/

for dir in dirs:
    index dirByBase[ join(parent(dir), stripDirSuffix(leaf(dir))) ] = dir   // even if excluded
    if excluded(dir): continue
    dirRename[dir] = stripDirSuffix(leaf(dir)) + "-" + randomPrefix() + "-" + randomDigits()
                     // "images" -> "images-coz-123";  "images-moz-456" -> "images-taz-789"

for file in files:
    index fileByBase[ join(parent(file), stripFileSuffix(leaf(file))) ] = file
    if excluded(file) or !isRenameable(file): continue
    fileRename[file] = base-without-our-suffix + "-" + randomPrefix() + "-" + randomDigits() + ext
                     // "logo.png" -> "logo-kaz-042.png";  "logo-coz-111.png" -> "logo-moz-555.png"
```

- `stripFileSuffix("logo-coz-123.png") = "logo.png"` (the suffix is removed from the part before the
  last dot). A name with no dot, or starting with a dot, is treated as having no extension.
- `isRenameable(path)`: leaf name in lowercase; false if in `keepFilenames`; false if there is no
  extension, if it's a dotfile (`.htaccess`), or if it ends with a dot; else true if the extension
  is in `renameFileExtensions`.
  **Never rename** `.html/.htm`, `.css`, `.js`, `.php`, `.htaccess` and the like. They are entry
  points or are referenced from places we don't rewrite.
- **Base-name index (self-healing):** `indexBase(map, key, real)`: if `key` already maps to a
  DIFFERENT path, store a special `AMBIGUOUS` marker instead. Ambiguous lookups are treated as "not
  found" (we never guess).
- Only the **names** of segments change. The directory structure (depth, parent/child) stays the same.

### 5.3 Rename the entries

For each entry name, split by `/` and rebuild it segment by segment, building the old path as you
go: directory segments -> `dirRename.getOrDefault(oldPathSoFar, seg)`, the last segment of a file
-> `fileRename.getOrDefault(oldPath, seg)`. Keep a trailing `/` on directory entries.

### 5.4 Rewrite the content

For each non-directory, non-excluded entry (`fileDir` = its parent dir without trailing slash,
`""` for root):
- `.html` / `.htm` (case-insensitive) -> `rewriteHtml`
- `.css` -> `rewriteCss`
- everything else (js, images, ...) -> bytes as is

Then `output[newName] = content`, pack, and record `foldersRenamed = dirRename.size`.

**rewriteHtml(html, fileDir)**: parse (no pretty print), and for **every** element in the document
(head included):
- single-URL attributes: `src, href, poster, content, data-lazy-src, data-src, data-original, data-bg, xlink:href`
  -> `rewriteReference(value, fileDir)`
- srcset-like attributes: `srcset, data-lazy-srcset, data-srcset` -> split by `,`, trim each item,
  split each item at the first whitespace into `url` + `descriptor` (`" 2x"`, `" 480w"`), rewrite
  the url, keep the descriptor, drop empty items, join with `", "`
- `style` attribute -> `rewriteCss`
- `<style>` element -> `rewriteCss` on its raw data. If changed, replace its content with a raw data node.
- Only set an attribute when the value actually changed.
- Any unexpected parser error -> `ArchiveProcessingException("failed to rewrite HTML paths: ...")`.

**rewriteCss(css, fileDir)**, three regex passes in this order (the replacement must be inserted
literally: escape `$` and `\`):
1. `url\(\s*(['"])(.*?)\1\s*\)` -> skip if it starts with `data:`, else `url(<q><rewritten><q>)`
2. `url\(\s*([^)'"\s]+)\s*\)` -> skip `data:`, else `url(<rewritten>)`
3. `@import\s+(['"])(.*?)\1` -> `@import <q><rewritten><q>`
- Error -> `ArchiveProcessingException("failed to rewrite CSS paths: ...")`.

### 5.5 rewriteReference(ref, fileDir): the core

Returns the reference with only the renamed segment names changed. Its shape stays the same:
leading `/`, `./`, `../`, trailing `/`, `?query` and `#fragment` are all kept.

```
if ref is null/empty or starts with "#": return ref
cut = first index of '?' or '#'; pathPart = ref[0:cut]; tail = ref[cut:]   (tail may be "")
return ref unchanged if pathPart is empty, starts with "//", has a scheme (/^[a-zA-Z][a-zA-Z0-9+.\-]*:/
    -> http:, https:, data:, mailto:, tel:, javascript: ...), contains whitespace, or contains ';'
    (the last two protect things like <meta content="width=device-width, initial-scale=1">)

rootAbsolute = pathPart starts with "/"
endsWithSlash = pathPart ends with "/"
segs = pathPart.split("/", keep empty trailing parts)
lastNonEmpty = index of the last non-empty segment
currentOldDir = rootAbsolute ? "" : fileDir

for i, seg in segs:
    ""   -> out += ""                                  (keeps leading/double/trailing slashes)
    "."  -> out += "."
    ".." -> if currentOldDir == "": return ref        (goes above the archive root: leave untouched, no error)
            out += ".."; currentOldDir = parent(currentOldDir)
    file segment (i == lastNonEmpty and !endsWithSlash):
            real = resolveFile(currentOldDir, seg)
            out += real == null ? seg : fileRename.getOrDefault(real, leaf(real))
    dir segment:
            real = resolveDir(currentOldDir, seg)
            if real == null: out += seg; currentOldDir = join(currentOldDir, seg)
            else:            out += dirRename.getOrDefault(real, leaf(real)); currentOldDir = real

newPath = out.join("/")
return newPath == pathPart ? ref : newPath + tail

resolveDir(parent, seg):  exact join(parent, seg) in dirs  -> it
                          else dirByBase[join(parent, stripDirSuffix(seg))] unless AMBIGUOUS, else null
resolveFile(parent, seg): exact join(parent, seg) in files -> it
                          else fileByBase[join(parent, stripFileSuffix(seg))] unless AMBIGUOUS, else null
```

Why the base-name lookup exists: after an earlier run, the file on disk may be `logo-coz-123.png`
while some markup still says `logo.png` (or an outdated `logo-moz-456.png`). The lookup finds the
real file and repairs the reference instead of leaving a broken link. Note that a reference to a
file that is NOT renamed still gets its leaf replaced with the real current name (`leaf(real)`), so
stale names get repaired there too.

Helpers: `parent("a/b") = "a"`, `parent("a") = ""`, `join("", x) = x`, `join(d, x) = d + "/" + x`,
`leaf(p)` = the part after the last `/`.

---

## 6. Known limitations (keep the behaviour, don't try to fix it now)

- JS files are not parsed: folder names written inside JS strings are not rewritten. That's why
  `.js`/`.css` file **names** are never changed.
- A random name may collide with another entry. Repacking then fails with
  `ArchiveProcessingException` (a duplicate entry), and the archive is reported as an error rather
  than saved broken.
- All text is treated as UTF-8.

---

## 7. Acceptance checks (write tests for these)

Build small zips in memory and check:

1. **No index.html** (only `index.php`) -> `uniqueized == false`, reason
   `"no index.html found in archive"`, nothing renamed.
2. **Basic site** `index.html`, `css/style.css`, `img/logo.png`, `js/app.js`, `favicon.ico`:
   - folders become `css-<p>-<ddd>/`, `img-<p>-<ddd>/`, `js-<p>-<ddd>/`
   - `logo.png` -> `logo-<p>-<ddd>.png`; `style.css`, `app.js`, `favicon.ico`, `index.html` keep their names
   - `index-original.html` exists and contains the ORIGINAL markup (no `data-coz…`, no injected
     scripts) but with **rewritten paths**
   - in `index.html`, `<link href="css/style.css">`, `<img src="./img/logo.png?v=2#x">`,
     `srcset="img/logo.png 1x, img/logo.png 2x"`, `style="background:url('img/logo.png')"`,
     and a `<style>` block all point to the new names, with `./`, `?v=2#x` and descriptors kept
   - in `style.css`, `url(../img/logo.png)` points to the new folder + file name
   - `https://cdn…/x.png`, `//cdn…`, `data:…`, `mailto:`, `#anchor`, `../../outside.png` are unchanged
3. **Markup**: every leaf element has exactly one `data-(coz|moz|loz|taz|kaz)` attribute; a
   `<div class="a b">` gets exactly one `xxx-ddd` class at some position; a class-less `<div>`
   gets no class; 1–3 marked scripts at the end of `<body>`; the original formatting is not prettified.
4. **Idempotent re-run**: run the output through the uniqueizer 3 times. Then:
   - each element still has at most ONE of our data attributes and at most ONE of our classes
   - there are 1–3 of our scripts (not 3–9)
   - folder names have exactly ONE suffix (`img-taz-777`, not `img-coz-123-taz-777`)
   - there is exactly one `index-original.html`, and it still has the clean first-run markup
   - all references still resolve to existing entries
5. **Self-healing**: archive with `img/logo-coz-123.png` while the HTML says `img/logo.png` -> after
   the run the reference points at the new real name. If both `logo-coz-1….png` and
   `logo-moz-2….png` exist in one folder, the ambiguous reference is left as is.
6. **Exclusions**: everything under `send/` (default) has the same names and the same bytes as
   in the input, and references INTO `send/` keep the `send` segment.
7. **Old backups**: input with `index-original.html`, `index-original-1.html`,
   `index-original-2.html` next to `index.html` -> output has only `index-original.html`, with the
   content of the earliest one, and `backupsRemoved == 2`.
8. A corrupt zip -> `ArchiveProcessingException` (mapped to the project's "unprocessable" error).

When done, list the files you added or changed and how the existing entry points now call the new logic.
