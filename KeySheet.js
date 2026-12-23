// The key help: the "?" sheet with every key, the footers' keys for the
// current tab, the tab numbers shown while Ctrl is held, and Alt+1…9, which
// opens the row shown with that number. Pure data in, data out, so it runs
// under node.

// strings: what Menu.qml passes in to write the text in the display
// language, t(key, english); the keys themselves are never translated.
// Without it the English text stands, which is what the Node tests check.
function translator(strings) {
  return strings && typeof strings.t === "function" ? strings.t : function(key, english) { return english }
}

// The Apps category filter's key: on the sheet only while the filter is on
// (state.json "appCategories"; sheetFor leaves it out otherwise).
var CATEGORY_KEY = "^F"

// Every key, for the "?" sheet: groups of [keys, what they do]. The Apps
// group lists the category filter's key unless withCategory is false.
function cheatsheet(strings, withCategory) {
  var t = translator(strings)
  var category = withCategory === false ? [] : [[CATEGORY_KEY, t("keys.category", "category")]]
  return [
    { title: t("keySheet.anywhere", "Anywhere"), keys: [["↑ ↓ / ^K ^J", t("keys.move", "move")], ["↵", t("keys.open", "open")], ["alt 1…9", t("keys.openRow", "open that row")], ["⇥ / shift ⇥", t("keys.nextPreviousTab", "next / previous tab")], ["^shift L / ^shift H", t("keys.nextPreviousTab", "next / previous tab")], ["^1…9", t("keys.tabByPosition", "tab by position (hold ^ to see)")], ["esc", t("keys.clearThenClose", "clear, then close")], ["ai …", t("keys.askTheAi", "ask the AI")], ["/", t("keys.commands", "commands")], ["alt L / alt shift L", t("keys.nextPreviousLook", "next / previous look")], ["^?", t("keys.thisSheet", "this sheet")]] },
    { title: t("keySheet.cardPosition", "Where the card sits"), keys: [["alt ← → ↑ ↓", t("keys.moveIt", "move it")], ["alt shift ← → ↑ ↓", t("keys.nudgeIt", "nudge it")], ["alt 0", t("keys.backToDefault", "back to the default")], ["alt F", t("keys.compactOrFull", "compact or full screen")]] },
    { title: t("keySheet.filesFolders", "Files and folders"), keys: [["alt ↵", t("keys.openTheFolder", "open the folder")], ["^C", t("keys.copyThePath", "copy the path")], ["^T", t("keys.terminalThere", "terminal there")], ["^F / ^S / ^L", t("keys.typeSortLimit", "type / sort / limit")], ["^R", t("keys.whereRoots", "where (search roots)")]] },
    { title: t("keySheet.appsSystem", "Apps and System"), keys: [["shift ↵", t("keys.newWindow", "new window")], ["^P", t("keys.pinOrUnpin", "pin or unpin")], ["^shift ← →", t("keys.moveAPin", "move a pin")], ["^G", t("keys.listOrGrid", "list or grid")]].concat(category, [["del", t("keys.uninstall", "uninstall")], ["→ ← / ^L ^H", t("keys.intoOutOfMenu", "into / out of a menu")], ["^↑ ^↓", t("keys.nextSystemMatch", "next System match")]]) },
    { title: t("keySheet.clipboard", "Clipboard"), keys: [["↵ / ^C / ^O", t("keys.pasteCopyOpen", "paste / copy / open")], ["^F", t("keys.type", "type")]] }
  ]
}
var CHEATSHEET = cheatsheet()

// The sheet for the current settings ({ appCategories }), in the display
// language (strings: see translator): without the category key while the
// filter is off.
function sheetFor(settings, strings) {
  return cheatsheet(strings, !!settings && settings.appCategories === true)
}

// The sheet as one list of lines, for a look that sets it as a single
// column: { title } starts a group, { key, does } is one of its keys.
function sheetLines(sheet) {
  var out = []
  var groups = sheet || CHEATSHEET
  groups.forEach(function(group) {
    out.push({ title: group.title })
    group.keys.forEach(function(k) { out.push({ key: k[0], does: k[1] }) })
  })
  return out
}

// What the current tab can do, as [key, what it does, core] in the order
// the footers show them. Every footer is cut from this one list: the card's
// keycaps and the short text footer take the core keys, the full-screen
// views (more room) take them all. The keys are the ones Menu.qml's key
// handler answers. s: { tab, cheatOpen, altHeld, twoPane, matches (System
// search matches to step through), pinned, canReorder, appsView, allAppsView,
// hasRoots, appCategories (the Apps category filter is on) }. strings: see
// translator.
function tabKeys(s, strings) {
  var t = translator(strings)
  if (s.cheatOpen) return [[t("keys.anyKey", "any key"), t("keys.close", "close"), true]]
  if (s.altHeld)
    return [["alt 1–9", t("keys.openRow", "open that row"), true], ["alt ←→↑↓", t("keys.moveTheCard", "move the card"), true],
            ["alt 0", t("keys.reset", "reset"), true], ["alt L", t("keys.nextLook", "next look"), false],
            ["alt F", t("keys.otherForm", "other form"), false]]
  var all = ["^?", t("keys.allKeys", "all keys"), true]
  var tab = ["⇥", t("keys.nextTab", "next tab"), false]
  if (s.tab === "apps")
    return [["↵", t("keys.open", "open"), true], ["shift ↵", t("keys.newWindow", "new window"), true],
            ["^P", s.pinned ? t("keys.unpin", "unpin") : t("keys.pin", "pin"), true],
            ["^G", s.appsView === "grid" ? t("keys.list", "list") : t("keys.grid", "grid"), true]]
      .concat(s.appCategories ? [[CATEGORY_KEY, t("keys.category", "category"), true]] : [],
              s.canReorder ? [["^shift ←→", t("keys.moveThePin", "move the pin"), false]] : [],
              [["del", t("keys.uninstall", "uninstall"), false], tab, all])
  if (s.tab === "clipboard")
    return [["↵", t("keys.paste", "paste"), true], ["^C", t("keys.copy", "copy"), true], ["^O", t("keys.open", "open"), true],
            ["^F", t("keys.type", "type"), true], tab, all]
  if (s.tab === "windows") return [["↵", t("keys.goTo", "go to"), true], ["⇥", t("keys.nextTab", "next tab"), true], all]
  if (s.tab === "files" || s.tab === "folders")
    return [["↵", t("keys.open", "open"), true], ["alt ↵", t("keys.folder", "folder"), false], ["^C", t("keys.path", "path"), false],
            ["^T", t("keys.terminal", "terminal"), false],
            ["^F", t("keys.type", "type"), true]].concat(s.hasRoots ? [["^R", t("keys.where", "where"), true]] : [],
                                         [["^S", t("keys.sort", "sort"), true], ["^L", t("keys.limit", "limit"), true], tab, all])
  if (s.tab === "system" && s.twoPane)
    return [["↑↓", t("keys.browse", "browse"), true], ["→", t("keys.open", "open"), true], ["←", t("keys.back", "back"), true]]
      .concat(s.matches ? [["^↑↓", t("keys.nextMatch", "next match"), true]] : [], [tab, all])
  if (s.tab === "system")
    return [["↵", t("keys.open", "open"), true], ["←", t("keys.back", "back"), false], ["⇥", t("keys.nextTab", "next tab"), true], all]
  return [["↑↓", t("keys.move", "move"), true], ["↵", t("keys.open", "open"), true], ["⇥", t("keys.nextTab", "next tab"), true],
          ["^G", s.allAppsView === "grid" ? t("keys.appsList", "apps list") : t("keys.appsGrid", "apps grid"), false],
          ["ai", t("keys.ask", "ask"), true], all]
}

// The keycaps: the core keys, as [key, what it does].
function coreKeys(keys) {
  return keys.filter(function(k) { return k[2] }).map(function(k) { return [k[0], k[1]] })
}

// A text footer: "↵ open   ^C copy   …   esc close". full takes every key
// rather than the core ones; jump adds Alt+1…9 after Enter, for a
// look whose rows are always numbered. strings: see translator.
function footerText(keys, full, jump, strings) {
  var t = translator(strings)
  var shown = keys.filter(function(k) { return full || k[2] })
  var parts = shown.map(function(k) { return k[0] + " " + k[1] })
  var enter = shown.findIndex(function(k) { return k[0] === "↵" })
  if (jump && enter >= 0) parts.splice(enter + 1, 0, "alt 1–9 " + t("keys.jump", "jump"))
  if (shown.length !== 1 || shown[0][0] !== t("keys.anyKey", "any key")) parts.push("esc " + t("keys.close", "close"))
  return parts.join("   ")
}

// Ctrl+1…9 picks the tab at that place in the bar: the number a tab shows
// while Ctrl is held, or "" past the ninth.
function tabNumber(index) {
  return index >= 0 && index < 9 ? String(index + 1) : ""
}

// Holding Ctrl alone shows the tab numbers: a Ctrl press with no other
// modifier down. Qt key and modifier codes, so this runs under node too.
var KEY_CONTROL = 0x01000021
var SHIFT_MODIFIER = 0x02000000
var CONTROL_MODIFIER = 0x04000000
var KEYPAD_MODIFIER = 0x20000000
function ctrlAlone(key, modifiers) {
  return key === KEY_CONTROL && (modifiers & ~(CONTROL_MODIFIER | KEYPAD_MODIFIER)) === 0
}

// A key's modifiers without the keypad's: Qt marks every key of the numeric
// keypad with one of its own, though nothing is held down.
function heldModifiers(modifiers) {
  return modifiers & ~KEYPAD_MODIFIER
}

// Does this key press type a character? One printable character, with
// nothing held but Shift.
function typesCharacter(text, modifiers) {
  if (!text || text.length !== 1) return false
  var code = text.charCodeAt(0)
  return code >= 32 && code !== 127 && (heldModifiers(modifiers) & ~SHIFT_MODIFIER) === 0
}

// Ctrl+J and Ctrl+K are Down and Up for hands that stay on the letters: 1, -1,
// or 0 for any other key.
var KEY_J = 0x4a
var KEY_K = 0x4b
function letterArrow(key, modifiers) {
  if (heldModifiers(modifiers) !== CONTROL_MODIFIER) return 0
  return key === KEY_J ? 1 : key === KEY_K ? -1 : 0
}

// Ctrl+H and Ctrl+L are Left and Right, as in vim: -1, 1, or 0 for any other
// key.
var KEY_H = 0x48
var KEY_L = 0x4c
function letterSide(key, modifiers) {
  if (heldModifiers(modifiers) !== CONTROL_MODIFIER) return 0
  return key === KEY_H ? -1 : key === KEY_L ? 1 : 0
}

// With Shift too they go through the tabs: -1 to the one on the left, 1 to
// the one on the right, or 0 for any other key.
function tabStep(key, modifiers) {
  if (heldModifiers(modifiers) !== (CONTROL_MODIFIER | SHIFT_MODIFIER)) return 0
  return key === KEY_H ? -1 : key === KEY_L ? 1 : 0
}

// Alt+1…9 picks the row shown with that number: the n-th row from the top of
// what is visible. Returns the row index, or -1.
function rowForNumber(firstVisible, count, n) {
  if (n < 1 || n > 9) return -1
  var index = firstVisible + n - 1
  return index >= 0 && index < count ? index : -1
}

// A modifier pressed on its own (Shift, Ctrl, Alt, AltGr, Super, Meta,
// Hyper, Caps Lock) is the start of a chord, not a key: it leaves the "?"
// sheet open. Qt key codes, so this runs under node too.
var MODIFIER_KEYS = [0x01000020, 0x01000021, 0x01000022, 0x01000023, 0x01000024, 0x01001103,
                     0x01000053, 0x01000054, 0x01000056, 0x01000057]
function closesSheet(key) {
  return MODIFIER_KEYS.indexOf(key) < 0
}

if (typeof module !== "undefined") {
  module.exports = {
    CHEATSHEET: CHEATSHEET,
    cheatsheet: cheatsheet,
    sheetFor: sheetFor,
    rowForNumber: rowForNumber,
    closesSheet: closesSheet,
    sheetLines: sheetLines,
    tabKeys: tabKeys,
    coreKeys: coreKeys,
    footerText: footerText,
    tabNumber: tabNumber,
    ctrlAlone: ctrlAlone,
    heldModifiers: heldModifiers,
    typesCharacter: typesCharacter,
    letterArrow: letterArrow,
    letterSide: letterSide,
    tabStep: tabStep
  }
}
