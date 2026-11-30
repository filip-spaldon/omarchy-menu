#!/usr/bin/env node
// Plain-Node tests for the translations: the catalogs in i18n/ (en.json is
// the source), the keys the code reads from them, the JS models' English
// fallbacks, and Strings.js, which reads Omarchy's catalog first for the
// strings it shares and falls back to Omni's own.
//
// Run with: node tests/i18n_test.js

const fs = require("fs")
const path = require("path")
const root = path.join(__dirname, "..")
const Strings = require(path.join(root, "Strings.js"))
const Tabs = require(path.join(root, "Tabs.js"))
const FileSearch = require(path.join(root, "FileSearch.js"))
const Clipboard = require(path.join(root, "Clipboard.js"))
const Settings = require(path.join(root, "Settings.js"))
const KeySheet = require(path.join(root, "KeySheet.js"))
const Windows = require(path.join(root, "Windows.js"))
const Roots = require(path.join(root, "Roots.js"))
const MenuModel = require(path.join(root, "MenuModel.js"))

let pass = 0
let fail = 0

function eq(actual, expected, msg) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) pass++
  else {
    fail++
    console.log("FAIL " + msg + "\n  expected " + JSON.stringify(expected) + "\n  actual   " + JSON.stringify(actual))
  }
}

function assert(cond, msg) {
  eq(!!cond, true, msg)
}

const i18nDir = path.join(root, "i18n")
const read = file => fs.readFileSync(path.join(root, file), "utf8")
const en = JSON.parse(fs.readFileSync(path.join(i18nDir, "en.json"), "utf8"))
const codes = fs.readdirSync(i18nDir).filter(f => f.endsWith(".json")).map(f => f.slice(0, -5)).sort()
const catalogs = {}
for (const code of codes) {
  const raw = fs.readFileSync(path.join(i18nDir, code + ".json"), "utf8")
  let parsed = null
  try { parsed = JSON.parse(raw) } catch (e) { parsed = null }
  assert(parsed && typeof parsed === "object" && !Array.isArray(parsed), code + ".json is a JSON object")
  catalogs[code] = parsed || {}
}

// ---------------------------------------------------------- languages --

eq(codes, ["cs", "de", "en", "es", "fr", "pt-BR", "sk"], "the shipped languages")

// Omarchy's registry, when this machine has it: every catalog is a language
// code it knows, or the base of one (es serves es-MX).
const omarchyPath = process.env.OMARCHY_PATH || "/usr/share/omarchy"
const localesFile = path.join(omarchyPath, "default/i18n/locales.json")
if (fs.existsSync(localesFile)) {
  const locales = Object.keys(JSON.parse(fs.readFileSync(localesFile, "utf8")))
  for (const code of codes)
    assert(locales.indexOf(code) >= 0 || locales.some(l => l.indexOf(code + "-") === 0), code + " is an Omarchy language or the base of one")
}

// ------------------------------------------------------------ catalogs --

function isPlural(value) {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function holes(text) {
  return (String(text).match(/%\d/g) || []).filter((h, i, all) => all.indexOf(h) === i).sort()
}

// The CLDR cardinal categories each language's plural entries carry. Czech
// and Slovak "many" is for decimals, which Omarchy's Plural.js never picks
// for a count; it is there so the entries are complete.
const PLURAL_CATEGORIES = {
  en: ["one", "other"],
  de: ["one", "other"],
  es: ["one", "many", "other"],
  fr: ["one", "many", "other"],
  "pt-BR": ["one", "many", "other"],
  cs: ["one", "few", "many", "other"],
  sk: ["one", "few", "many", "other"]
}

// Omarchy's rules, when installed: a catalog carries at least the
// categories they can pick for a count in its language.
const pluralFile = path.join(omarchyPath, "shell/Commons/Plural.js")
const Plural = fs.existsSync(pluralFile) ? require(pluralFile) : null

for (const code of codes) {
  const catalog = catalogs[code]
  const wanted = PLURAL_CATEGORIES[code] || ["one", "other"]
  if (Plural) {
    const picked = Plural.categories(code)
    assert(picked.every(c => wanted.indexOf(c) >= 0), code + ": the table covers what Plural.js picks (" + picked + ")")
  }
  const unknown = Object.keys(catalog).filter(k => !(k in en))
  eq(unknown, [], code + ": every key is in en.json")
  const missing = Object.keys(en).filter(k => !(k in catalog))
  eq(missing, [], code + ": every key of en.json is translated")
  for (const key of Object.keys(catalog)) {
    const value = catalog[key]
    const source = en[key]
    if (source === undefined) continue
    if (isPlural(source)) {
      assert(isPlural(value), code + ": " + key + " is a plural entry")
      if (!isPlural(value)) continue
      eq(Object.keys(value).sort(), wanted.slice().sort(), code + ": " + key + " has the categories " + code + " needs")
      for (const form of Object.keys(value))
        eq(holes(value[form]), holes(source.other), code + ": " + key + "." + form + " keeps the placeholders")
    } else {
      assert(typeof value === "string" && value.trim() !== "", code + ": " + key + " is a string")
      eq(holes(value), holes(source), code + ": " + key + " keeps the placeholders")
    }
  }
}

// What a translation must leave as it is: keys, commands, names and units.
const KEEP = /Ctrl\+\S+|Alt\+\d|Backspace|\bEnter\b|`[^`]*`|\bb64d\b|\burldecode\b|\bOmarchy\b|\b[Zz]oxide\b|\bPATH\b|\bCLI\b|\bJSON\b|UUID v4|SHA-256|\b[Bb]ase64\b|[●■▲✚▬○→^\/]/g
for (const code of codes) {
  if (code === "en") continue
  for (const key of Object.keys(en)) {
    const source = en[key]
    const value = catalogs[code][key]
    if (typeof source !== "string" || typeof value !== "string") continue
    for (const token of source.match(KEEP) || [])
      assert(value.toLowerCase().indexOf(token.toLowerCase()) >= 0, code + ": " + key + " keeps \"" + token + "\"")
  }
  assert(/^ai </.test(catalogs[code]["hints.askAi"]), code + ": the ai command stays as it is typed")
}

// ------------------------------------------------- keys the code reads --

const SOURCES = fs.readdirSync(root).filter(f => /\.(qml|js)$/.test(f) && f !== "Strings.js")
  .concat(fs.readdirSync(path.join(root, "ai")).filter(f => f.endsWith(".js")).map(f => "ai/" + f))
const namespaces = Object.keys(en).map(k => k.split(".")[0]).filter((n, i, all) => all.indexOf(n) === i)
// Not an object key ("system.lock": [...] in SystemShortcuts.js) or a
// property lookup (Color.shellValues["menu." + key]).
const keyLiteral = new RegExp('(?<!\\[)"((?:' + namespaces.join("|") + ')\\.[A-Za-z0-9_.]*)"(?!\\s*:\\s*\\[)', "g")
const used = {}
const prefixes = {}
for (const file of SOURCES) {
  const src = read(file)
  let m
  while ((m = keyLiteral.exec(src))) {
    const key = m[1]
    if (/\.jsonc?$/.test(key)) continue
    if (key.endsWith(".")) prefixes[key] = true
    else (used[key] = used[key] || []).push(file)
  }
}
const missingKeys = Object.keys(used).filter(k => !(k in en)).map(k => k + " (" + used[k][0] + ")")
eq(missingKeys, [], "every key the code reads is in en.json")
assert(Object.keys(used).length > 250, "the scan finds the code's keys (" + Object.keys(used).length + ")")

// Keys built from an id, with the ids they are built from; the English text
// is the same the module itself holds.
const idKeys = {
  "tabs.": Tabs.TABS.map(t => [t.id, t.label]),
  "sort.": FileSearch.SORT_MODES.map(s => [s.id, s.label]),
  "fileFilters.": FileSearch.filtersFor("files").concat(FileSearch.filtersFor("folders")).map(f => [f.id, f.label]),
  "clipboardFilters.": Clipboard.FILTERS.map(f => [f.id, f.label]),
  "clipboard.none.": Clipboard.FILTERS.filter(f => f.kind).map(f => [f.id, "No " + f.noun + " in clipboard history"]),
  "prompt.clipboard.": Clipboard.FILTERS.filter(f => f.kind).map(f => [f.id, "Search clipboard " + f.noun + "…"]),
  "settings.cursorStyle.": Settings.CURSOR_STYLES.map(s => [s, s.charAt(0).toUpperCase() + s.slice(1)]),
  "settings.group.": Array.from(read("BarWidget.qml").matchAll(/\{ id: "(\w+)", label: "([^"]+)", icon:/g)).map(m => [m[1], m[2]]),
  "categories.": require(path.join(root, "AppCategories.js")).GROUPS.map(g => [g.id, g.label])
}
eq(Object.keys(prefixes).sort(), Object.keys(idKeys).sort(), "every key built from an id is listed here")
for (const prefix of Object.keys(idKeys)) {
  assert(idKeys[prefix].length > 0, prefix + " has ids")
  for (const [id, english] of idKeys[prefix]) eq(en[prefix + id], english, prefix + id + " in en.json is the module's own text")
}
for (const section of Tabs.ALL_SECTIONS) eq(en["tabs." + section.id], section.title, "All's " + section.id + " section is titled like its tab")
eq(KeySheet.CHEATSHEET.length, 5, "the key sheet's groups")

// The JS models' English fallbacks match en.json, so Node and an untranslated
// language read the same.
for (const file of SOURCES.filter(f => f.endsWith(".js"))) {
  const src = read(file)
  for (const m of src.matchAll(/(?:\bt|\.t|\bago|\bindex)\(\s*"([\w.]+)",\s*"((?:[^"\\]|\\.)*)"/g))
    eq(JSON.parse('"' + m[2] + '"'), en[m[1]], file + ": the English of " + m[1])
  for (const m of src.matchAll(/(?:\.tn\(|counted\(text, )\s*"([\w.]+)",\s*[^,]+,\s*\{ one: "([^"]*)", other: "([^"]*)" \}/g))
    eq({ one: m[2], other: m[3] }, en[m[1]], file + ": the English plural of " + m[1])
}

// The Apps category filter: its chips (FileBar, categories.<id>), the
// setting and its key.
assert(en["keys.category"] === "category" && en["settings.appCategories"] === "App categories", "the category filter's key and setting")

// ------------------------------------------------- the models translate --

// A translator that marks every string, so English left in a model shows.
const marked = {
  t: key => "⟦" + key + "⟧",
  tn: (key, count) => "⟦" + key + ":" + count + "⟧",
  number: value => "#" + value,
  monthShort: index => "M" + index
}
const sheet = KeySheet.cheatsheet(marked)
assert(sheet.every(g => /^⟦/.test(g.title) && g.keys.every(k => /^⟦keys\./.test(k[1]))), "the key sheet is translated, group and key")
assert(sheet.every((g, i) => g.keys.every((k, j) => k[0] === KeySheet.CHEATSHEET[i].keys[j][0])), "the keys themselves stay as they are")
const categoryOn = KeySheet.sheetFor({ appCategories: true }, marked)
const categoryOff = KeySheet.sheetFor({ appCategories: false }, marked)
assert(categoryOn[3].keys.some(k => k[0] === "^F" && k[1] === "⟦keys.category⟧"), "the sheet's category key is translated while the filter is on")
assert(!categoryOff.some(g => g.keys.some(k => k[1] === "⟦keys.category⟧")), "and left out while it is off")
eq(categoryOff.reduce((n, g) => n + g.keys.length, 0), categoryOn.reduce((n, g) => n + g.keys.length, 0) - 1, "nothing else is left out")
assert(KeySheet.tabKeys({ tab: "apps", appCategories: true }, marked).some(k => k[0] === "^F" && k[1] === "⟦keys.category⟧"),
       "the Apps footer's category key is translated")
for (const tab of ["all", "apps", "windows", "clipboard", "files", "folders", "system"]) {
  const keys = KeySheet.tabKeys({ tab, twoPane: tab === "system", matches: true, canReorder: true, hasRoots: true }, marked)
  assert(keys.every(k => /^⟦keys\./.test(k[1])), tab + ": every footer key is translated")
}
assert(KeySheet.footerText(KeySheet.tabKeys({ cheatOpen: true }, marked), true, false, marked) === "⟦keys.anyKey⟧ ⟦keys.close⟧",
       "the sheet's footer stays without an esc hint when translated")
assert(/alt 1–9 ⟦keys\.jump⟧/.test(KeySheet.footerText(KeySheet.tabKeys({}, marked), false, true, marked)), "the jump hint is translated")

const now = Date.UTC(2026, 10, 30, 12, 0, 0)
const textEntry = Clipboard.normalizeEntry("hello\nworld", 0, "/tmp/img")
eq(Clipboard.toClipboardRow(textEntry, {}, {}, now, marked).detail, "⟦clipboard.lines:2⟧ · ⟦clipboard.chars:11⟧", "clipboard counts are plural entries")
const image = { index: 3, type: "image", path: "/tmp/img/a.png", mime: "image/png", capturedAt: "" }
eq(Clipboard.toClipboardRow(image, {}, { "/tmp/img/a.png": now / 1000 - 120 }, now, marked).detail, "⟦clipboard.image⟧ · image/png · ⟦time.minutesAgo⟧",
   "an image row's detail")
eq(Clipboard.ageText(now / 1000 - 30 * 86400, now, marked).split(" ")[1], "M" + new Date(now - 30 * 86400000).getMonth(), "old copies name the month in the language")
eq(Clipboard.emptyFilterText([], "links", marked), "⟦clipboard.none.links⟧", "an empty filter says so in the language")
eq(Windows.runningLabel(3, marked), "⟦windows.count:3⟧", "running windows are counted in the language")
eq(Windows.runningLabel(1, marked), "⟦windows.running⟧", "one window is running")
eq(Roots.cacheLabel(15, marked), "⟦roots.indexMinutes⟧", "a root's cache label")
eq(Roots.cacheLabel(15, 1), "Index 15 min", "a non-translator (an index from map) leaves English")
eq(Settings.positionLabel(Settings.DEFAULT_POSITION, marked), "↑ ⟦position.top⟧", "a position keeps its arrow")
eq(MenuModel.zoneDifference(3600, 0, marked), "⟦answers.ahead⟧", "a zone difference")
eq(MenuModel.evaluatePercent("30 + 20%", marked).detail, "⟦answers.percentOfIs⟧", "a percentage's detail")
eq(MenuModel.evaluatePercent("30 + 20%", marked).copy, "36", "what an answer copies is never translated")
eq(FileSearch.formatMtime(now, now, marked), "⟦files.today⟧", "a file's date")

// ------------------------------------------------------------ Strings.js --

const sharedKeys = Strings.SHARED_KEYS
assert(sharedKeys.length >= 10, "Strings.js shares Omarchy's strings")
for (const key of sharedKeys) assert(key in en, key + " (shared) has Omni's own fallback in en.json")
const shellFile = path.join(omarchyPath, "default/i18n/en/shell.json")
if (fs.existsSync(shellFile)) {
  const shell = JSON.parse(fs.readFileSync(shellFile, "utf8"))
  for (const key of sharedKeys) {
    if (!(key in shell)) { console.log("note: Omarchy has no " + key + " any more; Omni's catalog answers"); continue }
    const theirs = isPlural(shell[key]) ? shell[key].other : shell[key]
    const ours = isPlural(en[key]) ? en[key].other : en[key]
    eq(holes(theirs), holes(ours), key + " takes the same placeholders in Omarchy's catalog")
  }
}

// Stand-ins for Commons.I18n.t / tn and a Commons.Translations' t / tn:
// both answer the fallback they are given for a key they do not have.
function catalog(map) {
  return {
    t: (key, fallback) => (typeof map[key] === "string" ? map[key] : fallback !== undefined ? fallback : key),
    tn: (key, count, fallback) => {
      const value = map[key]
      if (typeof value === "string") return value
      if (isPlural(value)) return count === 1 ? value.one : value.other
      return fallback !== undefined ? fallback : key
    }
  }
}
const omarchy = catalog({ "common.noMatchesFor": "Žiadne zhody pre „%1“", "tabs.apps": "OMARCHY", "menu.selectedCount": { one: "%1 vybraté", other: "%1 vybratých" } })
const own = catalog({ "common.noMatchesFor": "own", "clipboard.imageFrom": "Obrázok z %1", "tabs.apps": "Aplikácie", "clipboard.files": { one: "%1 súbor", other: "%1 súborov" } })
eq(Strings.translate("common.noMatchesFor", undefined, omarchy.t, own.t), "Žiadne zhody pre „%1“", "a shared key reads Omarchy's catalog first")
eq(Strings.translate("clipboard.imageFrom", undefined, omarchy.t, own.t), "Obrázok z %1", "a shared key Omarchy dropped falls back to Omni's")
eq(Strings.translate("tabs.apps", undefined, omarchy.t, own.t), "Aplikácie", "an own key never reads Omarchy's catalog")
eq(Strings.translate("clipboard.empty", "Clipboard is empty", omarchy.t, own.t), "Clipboard is empty", "the English stands when no catalog has it")
eq(Strings.translate("views.query", undefined, omarchy.t, own.t), "views.query", "the key stands when nothing else does")
eq(Strings.translate("common.noMatchesFor", undefined, null, own.t), "own", "without Omarchy's catalog Omni's answers")
eq(Strings.translatePlural("menu.selectedCount", 3, undefined, omarchy.tn, own.tn), "%1 vybratých", "a shared plural reads Omarchy's catalog")
eq(Strings.translatePlural("clipboard.files", 3, undefined, omarchy.tn, own.tn), "%1 súborov", "a shared plural Omarchy dropped falls back")
eq(Strings.translatePlural("windows.count", 1, { one: "%1 window", other: "%1 windows" }, omarchy.tn, own.tn), "%1 window", "an English plural stands last")
eq(Strings.fill("%1 of %2", ["%2", "x"]), "%2 of x", "placeholders are filled in one pass")
eq(Strings.fill("%1 and %3", ["a"]), "a and %3", "a placeholder without a value stays")

// Menu.qml and BarWidget.qml read every key through Strings.js.
for (const file of ["Menu.qml", "BarWidget.qml"]) {
  const src = read(file)
  assert(/Translations \{ id: omniCatalog; directory: Qt\.resolvedUrl\("i18n"\) \}/.test(src), file + " reads Omni's catalogs")
  assert(/function tr\(key, english\) \{ return Strings\.translate\(key, english, (Commons\.)?I18n\.t, omniCatalog\.t\) \}/.test(src),
         file + "'s tr goes through Strings.js")
}
const menu = read("Menu.qml")
assert(/readonly property string language: Commons\.I18n\.language/.test(menu), "the System rows follow Commons.I18n's language")
assert(!/languagePath|setLanguage/.test(menu), "no second language watcher")
assert(/function onStringsChanged\(\) \{ Qt\.callLater\(root\.relabelRows\) \}/.test(menu), "rows are rebuilt when a catalog changes")
assert(!/Commons\.I18n\.tn?\("/.test(menu), "Omarchy's strings are read through tr, which falls back")

console.log(pass + " passed, " + fail + " failed")
if (fail > 0) process.exit(1)
