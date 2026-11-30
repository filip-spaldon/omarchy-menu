// Omni's display strings, for Menu.qml and BarWidget.qml. Omni's own
// catalogs are i18n/<code>.json, read through Commons.Translations, which
// follows the language picked under Setup > Language and falls back per
// string to the base language, then to en.json -- the source every other
// catalog translates. Pure logic, so it runs under node.

// Strings that mean exactly what one of Omarchy's shell strings says are read
// from Omarchy's catalog (Commons.I18n) first, so they follow all of its
// languages. Omarchy can rename or drop any of its keys in an update, so each
// of these is in Omni's catalogs as well, and Omni's entry answers whenever
// Omarchy's lookup does not.
var SHARED_KEYS = [
  "common.apply",
  "common.noMatchesFor",
  "common.uninstall",
  "common.uninstallConfirm",
  "menu.inputPrompt",
  "menu.nothingHere",
  "menu.powerProfileBalanced",
  "menu.powerProfilePerformance",
  "menu.powerProfilePowerSaver",
  "menu.selectPrompt",
  "menu.selectedCount",
  "clipboard.empty",
  "clipboard.files",
  "clipboard.image",
  "clipboard.imageFrom",
  "clipboard.search"
]

function isShared(key) {
  return SHARED_KEYS.indexOf(key) >= 0
}

function resolved(value, key) {
  return typeof value === "string" && value !== "" && value !== key
}

// The English plural form for count from { one, other }, for when no catalog
// has the key.
function englishForm(forms, count) {
  if (forms && typeof forms === "object") return count === 1 ? forms.one : forms.other
  return forms
}

// The text for key. omarchyT is Commons.I18n.t, ownT a Commons.Translations'
// t; both take (key, fallback). english is what stands when neither catalog
// has the key (the JS models pass it, so their text reads in Node too).
function translate(key, english, omarchyT, ownT) {
  if (isShared(key) && typeof omarchyT === "function") {
    var shared = omarchyT(key, "")
    if (resolved(shared, key)) return shared
  }
  if (typeof ownT === "function") {
    var own = ownT(key, "")
    if (resolved(own, key)) return own
  }
  return english !== undefined ? english : key
}

// The plural form of key for count, the same way: omarchyTn and ownTn are
// the catalogs' tn(key, count, fallback), english a { one, other } entry.
function translatePlural(key, count, english, omarchyTn, ownTn) {
  if (isShared(key) && typeof omarchyTn === "function") {
    var shared = omarchyTn(key, count, "")
    if (resolved(shared, key)) return shared
  }
  if (typeof ownTn === "function") {
    var own = ownTn(key, count, "")
    if (resolved(own, key)) return own
  }
  var form = englishForm(english, count)
  return typeof form === "string" ? form : key
}

// %1, %2, ... filled from args in one pass, so a value that itself holds
// "%2" (a file name, a query) is never filled again.
function fill(text, args) {
  var list = args || []
  return String(text).replace(/%(\d)/g, function(hole, n) {
    var i = Number(n) - 1
    return i >= 0 && i < list.length ? String(list[i]) : hole
  })
}

if (typeof module !== "undefined") {
  module.exports = {
    SHARED_KEYS: SHARED_KEYS,
    isShared: isShared,
    translate: translate,
    translatePlural: translatePlural,
    englishForm: englishForm,
    fill: fill
  }
}
