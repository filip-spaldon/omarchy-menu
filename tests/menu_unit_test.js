#!/usr/bin/env node
// Plain-Node tests for the launcher's pure logic: Tabs.js (tabs, routes,
// sections), FileSearch.js (fd argv, parsing, ranking) and the untrusted-text
// gate in MenuModel.js. The QML is exercised live; this covers what can be
// checked without a shell.
//
// Run with: node tests/menu_unit_test.js

const path = require("path")
const root = path.join(__dirname, "..")
const Tabs = require(path.join(root, "Tabs.js"))
const AllTiles = require(path.join(root, "AllTiles.js"))
const Pinned = require(path.join(root, "Pinned.js"))
const AppCategories = require(path.join(root, "AppCategories.js"))
const FileSearch = require(path.join(root, "FileSearch.js"))
const MenuModel = require(path.join(root, "MenuModel.js"))
const Settings = require(path.join(root, "Settings.js"))
const Roots = require(path.join(root, "Roots.js"))
const Windows = require(path.join(root, "Windows.js"))
const KeySheet = require(path.join(root, "KeySheet.js"))
const Looks = require(path.join(root, "Looks.js"))
const Clipboard = require(path.join(root, "Clipboard.js"))
const SystemShortcuts = require(path.join(root, "SystemShortcuts.js"))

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

// ------------------------------------------------------------------- tabs --

eq(Tabs.TABS.map(t => t.id), ["all", "apps", "windows", "clipboard", "system", "files", "folders"], "default tab order")
eq(Tabs.DEFAULT_ALL_SECTIONS, ["apps", "windows", "system", "files", "folders"], "default All section order matches the tabs")
eq(Tabs.orderTabs(["files", "all"]).map(t => t.id), ["files", "all", "apps", "windows", "clipboard", "system", "folders"],
   "a partial tab order reorders and appends the rest")
eq(Tabs.orderTabs(["bogus", "apps", "apps", 7]).map(t => t.id), ["apps", "all", "windows", "clipboard", "system", "files", "folders"],
   "unknown and repeated ids are dropped")
eq(Tabs.orderTabs("not an array").map(t => t.id), Tabs.DEFAULT_TAB_ORDER, "a malformed order falls back to the default")
eq(Tabs.orderSections(["folders", "apps"]).map(s => s.id), ["folders", "apps", "windows", "system", "files"], "All sections reorder")
eq(Tabs.cycleTab("all", 1, Tabs.orderTabs(["all", "folders"])), "folders", "Tab follows the order on screen")
eq(Tabs.tabForRoute("root"), { tab: "all", menu: "root" }, "SUPER+SPACE opens All")
eq(Tabs.tabForRoute(""), { tab: "all", menu: "root" }, "an empty route opens All")
eq(Tabs.tabForRoute("apps"), { tab: "apps", menu: "root" }, "SUPER+ALT+SPACE opens Apps")
eq(Tabs.tabForRoute("windows"), { tab: "windows", menu: "root" }, "the windows route opens Windows")
eq(Tabs.tabForRoute("system"), { tab: "system", menu: "system" }, "the system route opens System power actions")
assert(!Tabs.shortcutSwitchesDestination("root", "apps", "root"), "root shortcut always toggles the whole panel")
assert(Tabs.shortcutSwitchesDestination("clipboard", "apps", "root"), "shortcut switches tabs")
assert(!Tabs.shortcutSwitchesDestination("clipboard", "clipboard", "root"), "same tab shortcut toggles")
assert(Tabs.shortcutSwitchesDestination("trigger.capture", "system", "trigger.share"), "shortcut switches System submenus")
assert(!Tabs.shortcutSwitchesDestination("trigger.capture", "system", "trigger.capture"), "same submenu shortcut toggles")
assert(Tabs.shortcutSwitchesDestination("system", "system", "trigger.capture"), "power shortcut switches from another submenu")
eq(Tabs.rootShortcutTab("all", "all", ""), "system", "root cycles from All to System")
eq(Tabs.rootShortcutTab("apps", "apps", ""), "system", "root cycles from the configured opening tab to System")
eq(Tabs.rootShortcutTab("system", "apps", "apps"), "apps", "root returns to the configured opening tab")
eq(Tabs.rootShortcutTab("clipboard", "apps", ""), "all", "root goes to All from another tab")
eq(Tabs.rootShortcutTab("all", "apps", ""), "system", "root goes to System after the All fallback")
eq(Tabs.rootShortcutTab("system", "apps", "all"), "all", "root returns to All when that was the starting tab")
eq(Tabs.rootShortcutTab("system", "system", ""), "all", "a System default pairs with All")
eq(Tabs.tabForRoute("capture"), { tab: "system", menu: "capture" }, "other routes open System, drilled in")
eq(Tabs.tabForRoute("style.theme"), { tab: "system", menu: "style.theme" }, "dotted routes open System, drilled in")
eq(Tabs.cycleTab("all", 1), "apps", "Tab moves forward")
eq(Tabs.cycleTab("all", -1), "folders", "Shift+Tab wraps backwards")
eq(Tabs.cycleTab("folders", 1), "all", "Tab wraps forwards")
eq(Tabs.cycleTab("nonsense", 1), "apps", "an unknown tab cycles from the first")
assert(Tabs.isTab("files") && !Tabs.isTab("root"), "isTab")
eq(Tabs.normalizeDisabled(["files", "bogus", "files", "folders"]), ["files", "folders"], "disabledTabs keeps valid ids once")
eq(Tabs.normalizeDisabled(Tabs.DEFAULT_TAB_ORDER), [], "disabling every tab is ignored")
eq(Tabs.normalizeDisabled("files"), [], "a malformed disabledTabs is ignored")
eq(Tabs.visibleTabs(null, ["windows", "clipboard", "files", "folders"], "all").map(t => t.id), ["all", "apps", "system"], "disabled tabs leave the bar")
eq(Tabs.visibleTabs(null, ["system"], "system").map(t => t.id), Tabs.DEFAULT_TAB_ORDER,
   "a disabled tab opened by route stays visible while active")
eq(Tabs.firstEnabledTab(null, ["all"]), "apps", "with All off, the first tab that is on opens")
eq(Tabs.firstEnabledTab(["system", "all"], ["all"]), "system", "first enabled follows the user's order")
eq(Tabs.openTabFor("first", ["apps", "system", "files", "folders", "all"], []), "apps",
   "openTab first opens the first tab of the order, not All")
eq(Tabs.openTabFor(undefined, null, []), "all", "a missing openTab opens the first default tab")
eq(Tabs.openTabFor("first", ["apps", "system", "all"], ["apps"]), "system", "openTab first skips disabled tabs")
eq(Tabs.openTabFor("files", null, []), "files", "openTab names a tab")
eq(Tabs.openTabFor("files", ["system", "all"], ["files"]), "system", "a disabled openTab falls back to the first tab on")
eq(Tabs.openTabFor("bogus", ["folders"], []), "folders", "an unknown openTab falls back to the first tab on")
eq(Settings.OPEN_TABS, ["first"].concat(Tabs.DEFAULT_TAB_ORDER), "OPEN_TABS is first plus every tab")

const sections = Tabs.composeSections([
  { title: "Apps", rows: [{ itemId: "a1" }, { itemId: "a2" }, { itemId: "a3" }] },
  { title: "Files", rows: [] },
  { title: "System", rows: [{ itemId: "s1", section: "drilldown" }] }
], 2)
eq(sections.map(r => r.itemId), ["a1", "a2", "s1"], "sections are capped and empty ones vanish")
eq(sections.map(r => Tabs.headerTitle(r.section)), ["Apps", "Apps", "System"], "every row carries its header")
assert(sections.every(r => Tabs.isHeaderSection(r.section)), "headers never collide with the drilldown divider")
eq(Tabs.headerTotal(sections[0].section), 3, "the header carries the section's total before the cap")
eq(Tabs.headerTotal(sections[0].section), Tabs.headerTotal(sections[1].section), "a section's rows share its header")
eq(Tabs.headerTitle("hdr:Files|12"), "Files", "the count is not part of the title")
eq(Tabs.headerTotal("hdr:Files|12"), 12, "the header carries the section's total")
eq(Tabs.sameCounts({ apps: 1, files: 34 }, { files: 34, apps: 1 }), true, "the same tab counts in any order")
eq(Tabs.sameCounts({ apps: 1 }, { apps: 2 }), false, "a count changed")
eq(Tabs.sameCounts({ apps: 1 }, { apps: 1, files: 3 }), false, "a tab lost its count")
eq(Tabs.sameCounts({}, null), true, "no counts either way")
{
  // Typing cost: the chips' counts are replaced only when one changed (a new
  // object re-ran every chip's count, width and the bar's fit check).
  const menuSource = require("fs").readFileSync(path.join(root, "Menu.qml"), "utf8")
  eq(/onFoundCountsChanged: if \(!Tabs\.sameCounts\(root\.foundCounts, root\.tabCounts\)\) root\.tabCounts = root\.foundCounts/.test(menuSource), true,
     "tab counts change only with a count")
  eq(/if \(!Tabs\.sameCounts\(totals, root\.allSectionTotals\)\) root\.allSectionTotals = totals/.test(menuSource), true,
     "All's section totals change only with a total")
}
eq(Tabs.headerTitle("hdr:A|B"), "A|B", "a bar in a title without a count stays")
eq(Tabs.headerTotal("drilldown"), 0, "the drilldown divider has no total")
const original = { itemId: "x", section: "" }
Tabs.composeSections([{ title: "T", rows: [original] }], 5)
eq(original.section, "", "composeSections does not stamp the caller's row objects")
eq(Tabs.indexOfItem(sections, "s1"), 2, "indexOfItem finds a row by id")
eq(Tabs.indexOfItem(sections, "gone"), -1, "indexOfItem misses cleanly")
eq(Tabs.indexOfItem(sections, ""), -1, "indexOfItem ignores an empty id")
eq(Tabs.composeSections([
  { title: "Apps", rows: [{ itemId: "a1" }, { itemId: "a2" }, { itemId: "a3" }], limit: 3 },
  { title: "System", rows: [{ itemId: "s1" }, { itemId: "s2" }], limit: 0 }
], 1).map(r => r.itemId), ["a1", "a2", "a3", "s1"], "a section's own limit overrides perSection")
eq(Tabs.sectionHeader("apps"), Tabs.headerSection("Apps"), "sectionHeader names a section by id")
eq(Tabs.sectionHeader("bogus"), "", "sectionHeader of an unknown id is empty")

// ------------------------------------------------------------ All's tiles --

{
  const H = Tabs.sectionHeader("apps")
  const app = id => ({ itemId: id, kind: "app", section: H, label: id })
  // answer, 5 apps (3 columns: strips of 3 and 2), then two System rows.
  const rows = [{ itemId: "calc", kind: "calc", section: "" }, app("a"), app("b"), app("c"), app("d"), app("e"),
    { itemId: "s1", kind: "action", section: Tabs.sectionHeader("system") },
    { itemId: "s2", kind: "action", section: Tabs.sectionHeader("system") }]
  const t = AllTiles.layout(rows, H, 3)
  eq(t.length, rows.length, "the tile layout has an entry per row")
  eq([t[0], t[6], t[7]], [null, null, null], "rows outside the Apps section are not tiles")
  eq(t.slice(1, 6).map(x => [x.lead, x.col, x.count]), [[1, 0, 3], [1, 1, 3], [1, 2, 3], [4, 0, 2], [4, 1, 2]],
     "apps fill strips of `columns` tiles, the last one shorter")
  eq(t[1].tiles.map(x => x.index), [1, 2, 3], "a strip's lead carries its tiles")
  eq(t[2].tiles, undefined, "only the lead carries tiles")
  eq([t[3].first, t[3].last], [1, 5], "every tile knows the block's ends")
  eq(AllTiles.layout(rows, H, 0)[2].col, 0, "a zero column count still lays out one per strip")
  eq(AllTiles.layout([{ kind: "app", section: "" }, { kind: "file", section: H }], H, 3), [],
     "no app under the Apps header: no tiles")
  eq(AllTiles.layout(null, H, 3), [], "no rows: no tiles")
  {
    // What All composes: the header carries the section's total ("Apps|5").
    const composed = Tabs.composeSections([{ title: "Apps", rows: [app("a"), app("b"), app("c")] }], 5)
    eq(AllTiles.layout(composed, H, 2).map(x => x && x.col), [0, 1, 0],
       "apps under a counted Apps header are tiles too")
  }

  eq(AllTiles.stripHeight(t[1], 1, 100, 4), 92, "a lead gives back the spacing after its empty rows")
  eq(AllTiles.stripHeight(t[4], 4, 100, 4), 96, "a shorter strip gives back less")
  eq(AllTiles.stripHeight(t[2], 2, 100, 4), 0, "the rest of a strip takes no room")
  eq(AllTiles.stripHeight(null, 0, 100, 4), 0, "a list row has no strip height")

  const step = (i, d) => AllTiles.step(t, i, d, rows.length)
  eq(step(0, 1), 1, "Down into the tiles takes the first tile")
  eq(step(1, 1), 4, "Down from a tile keeps its column in the next strip")
  eq(step(3, 1), 5, "Down into a shorter strip takes its last tile")
  eq(step(5, 1), 6, "Down from the last strip leaves the block")
  eq(step(6, -1), 4, "Up into the tiles takes the last strip's first tile")
  eq(step(5, -1), 2, "Up from a tile keeps its column in the strip above")
  eq(step(2, -1), 0, "Up from the first strip leaves the block")
  eq(step(0, -1), 7, "Up from the top still wraps to the bottom")
  eq(step(7, 1), 0, "Down from the bottom still wraps to the top")
  eq(AllTiles.step([], 2, 1, 3), 0, "without tiles a step is the list's wrap")
  eq(AllTiles.step(t, 0, 1, 0), 0, "an empty list steps nowhere")
  const onlyTiles = AllTiles.layout([app("a"), app("b")], H, 3)
  eq(AllTiles.step(onlyTiles, 1, 1, 2), 0, "Down from the only strip wraps to its first tile")
  eq(AllTiles.step(onlyTiles, 1, -1, 2), 0, "Up from the only strip wraps to its first tile")

  eq(AllTiles.enter(t, 5), 4, "landing inside a strip takes its first tile")
  eq(AllTiles.enter(t, 6), 6, "landing on a row stays there")

  eq(AllTiles.side(t, 2, 1), 3, "Right moves to the next tile")
  eq(AllTiles.side(t, 3, 1), 4, "Right crosses into the next strip")
  eq(AllTiles.side(t, 5, 1), 5, "Right stops at the last tile")
  eq(AllTiles.side(t, 1, -1), 1, "Left stops at the first tile")
  eq(AllTiles.side(t, 6, 1), -1, "Left and Right leave list rows alone")
  eq(AllTiles.ROWS * 3 >= 5, true, "the Apps section may fill more than one strip")
  eq(Settings.ALL_APPS_VIEWS, ["list", "grid"], "allAppsView is list or grid, list first (the default)")
}

// ------------------------------------------------------------ pinned apps --

{
  // state.json value: desktop ids only, deduped, capped, order kept.
  eq(Pinned.normalize(["firefox", "org.gnome.Nautilus", "firefox", "chrome-abc-Default"]),
     ["firefox", "org.gnome.Nautilus", "chrome-abc-Default"], "pins are deduped, first one kept, in pin order")
  eq(Pinned.normalize(["ok", 3, null, "", "../etc", "a b", "-x", "x;rm", "<b>", "y"]), ["ok", "y"],
     "anything but a desktop id is dropped")
  eq(Pinned.normalize("firefox"), [], "a non-array is no pins")
  eq(Pinned.normalize(undefined), [], "a missing key is no pins")
  eq(Pinned.normalize(["a".repeat(256)]), [], "an overlong id is dropped")
  const many = Array.from({ length: 80 }, (_, i) => "app" + i)
  eq(Pinned.normalize(many).length, Pinned.MAX, "at most MAX pins are kept")
  eq(Pinned.MAX, 50, "MAX is 50")
  assert(Pinned.isNormal(["a", "b"]), "a clean list is normal")
  assert(!Pinned.isNormal(["a", "a"]), "a list with duplicates is rewritten")
  assert(!Pinned.isNormal("a"), "a non-array is rewritten")
  assert(Pinned.isNormal([]), "no pins is normal")

  // Pin and unpin.
  eq(Pinned.toggle([], "firefox"), ["firefox"], "pinning appends")
  eq(Pinned.toggle(["a", "b"], "c"), ["a", "b", "c"], "a new pin goes last: pin order")
  eq(Pinned.toggle(["a", "b", "c"], "b"), ["a", "c"], "toggling a pinned id unpins it")
  eq(Pinned.toggle(["a"], "bad id"), ["a"], "an invalid id is not pinned")
  eq(Pinned.toggle(many.slice(0, 50), "new"), many.slice(0, 50), "a full list takes no more pins")
  eq(Pinned.toggle(many.slice(0, 50), "app3").length, 49, "a full list still unpins")
  const before = ["a", "b"]
  Pinned.toggle(before, "c")
  eq(before, ["a", "b"], "toggle does not change its input")
  assert(Pinned.isPinned(["a", "b"], "b") && !Pinned.isPinned(["a"], "b"), "isPinned")

  // Reorder among the shown pins.
  eq(Pinned.move(["a", "b", "c"], "b", -1), ["b", "a", "c"], "earlier swaps with the one before")
  eq(Pinned.move(["a", "b", "c"], "b", 1), ["a", "c", "b"], "later swaps with the one after")
  eq(Pinned.move(["a", "b", "c"], "a", -1), ["a", "b", "c"], "the first stays first")
  eq(Pinned.move(["a", "b", "c"], "c", 1), ["a", "b", "c"], "the last stays last")
  eq(Pinned.move(["a", "gone", "c"], "c", -1, ["a", "c"]), ["c", "gone", "a"],
     "a hidden pin between two shown ones does not swallow the move")
  eq(Pinned.move(["a", "b"], "x", 1), ["a", "b"], "an id not pinned does not move")
  eq(Pinned.move(["a", "gone"], "gone", -1, ["a"]), ["a", "gone"], "an id not shown does not move")

  // What the strip shows.
  const installed = id => ["a", "c", "d"].indexOf(id) >= 0
  eq(Pinned.shown(["c", "gone", "a"], installed), ["c", "a"], "only installed pins show, in pin order")
  eq(Pinned.shown(["gone"], installed), [], "no installed pin: no strip")
  eq(Pinned.shown([], installed), [], "no pins: no strip")
  eq(Pinned.normalize(["c", "gone", "a"]), ["c", "gone", "a"], "uninstalled pins stay saved")

  // Grid padding and moves over it.
  eq([Pinned.gridPadding(0, 4), Pinned.gridPadding(1, 4), Pinned.gridPadding(4, 4), Pinned.gridPadding(5, 4)],
     [0, 3, 0, 3], "the grid's pinned rows are padded to whole rows")
  eq(Pinned.gridPadding(3, 0), 0, "one column needs no padding")
  // 2 pinned, 2 pads, then apps at 4.. (4 columns, 10 cells).
  const selectable = i => i !== 2 && i !== 3
  eq(Pinned.gridStep(1, 1, 10, selectable), 4, "Right past the last pin skips the empty cells")
  eq(Pinned.gridStep(4, -1, 10, selectable), 1, "Left from the first app lands on the last pin")
  eq(Pinned.gridStep(7, -4, 10, selectable), 1, "Up under an empty cell lands on the last pin")
  eq(Pinned.gridStep(6, -4, 10, selectable), 1, "Up under the other empty cell too")
  eq(Pinned.gridStep(0, 4, 10, selectable), 4, "Down from a pin keeps its column")
  eq(Pinned.gridStep(9, 1, 10, selectable), 9, "the grid does not wrap at the end")
  eq(Pinned.gridStep(0, -1, 10, selectable), 0, "nor at the start")
  eq(Pinned.gridStep(0, 1, 0, selectable), 0, "an empty grid steps nowhere")
  eq(Pinned.gridStep(1, 1, 4, selectable), 1, "nothing past the pads: stays put")
  eq(Pinned.gridStep(3, 1, 8, () => true), 4, "without pads a step is the plain grid's")

  // A pad row has exactly a row's roles (syncRows keeps one role set).
  const entry = { id: "apps.firefox", kind: "app", icon: "", appId: "firefox", label: "Firefox" }
  const appRow = MenuModel.displayRow({ "apps.firefox": entry }, ["apps.firefox"], {}, {}, entry, "", 0, "pinned")
  eq(Object.keys(Pinned.padRow(0, "pinned")).sort(), Object.keys(appRow).sort(), "a pad row carries every row role")
  const pad = Pinned.padRow(2, "pinned")
  eq([pad.disabled, pad.kind, pad.section, pad.itemId], [true, "pinpad", "pinned", "pinned.pad.2"],
     "a pad is disabled, in the pinned section, with its own id")

  // The list's pinned block: one strip on several lines of tiles.
  const app = id => ({ itemId: id, kind: "app", section: "pinned" })
  const rest = id => ({ itemId: id, kind: "app", section: "" })
  // 5 pins (3 columns: lines of 3 and 2), then the alphabetical list.
  const rows = [app("p1"), app("p2"), app("p3"), app("p4"), app("p5"), rest("a"), rest("b")]
  const t = AllTiles.layout(rows, "pinned", 3, true)
  eq(t.slice(0, 5).map(x => [x.lead, x.col, x.line, x.count]),
     [[0, 0, 0, 5], [0, 1, 0, 5], [0, 2, 0, 5], [0, 0, 1, 5], [0, 1, 1, 5]], "a block has one lead for all its lines")
  eq([t[0].lines, t[0].columns], [2, 3], "a block knows its lines and columns")
  eq(t[0].tiles.map(x => [x.index, x.col, x.line]), [[0, 0, 0], [1, 1, 0], [2, 2, 0], [3, 0, 1], [4, 1, 1]],
     "the lead draws every tile of the block")
  eq([t[5], t[6]], [null, null], "the list under the strip stays rows")
  eq(AllTiles.layout([rest("a")], "pinned", 3, true), [], "no pinned rows: no strip")
  eq(AllTiles.stripHeight(t[0], 0, 100, 4, 6), 2 * 100 + 12 - 4 * 4, "a block is its lines tall plus padding, less the spacing given back")
  eq(AllTiles.stripHeight(t[2], 2, 100, 4, 6), 0, "the block's other rows take no room")
  eq(AllTiles.drawnHeight(t[3], 100, 6), 212, "the block is drawn its full height")
  eq(AllTiles.drawnHeight(AllTiles.layout(rows, "pinned", 3)[0], 100), 100, "a plain strip is drawn one tile tall")
  const step = (i, d) => AllTiles.step(t, i, d, rows.length)
  eq(step(1, 1), 4, "Down in a block keeps the column on the next line")
  eq(step(2, 1), 4, "Down onto a shorter line takes its last tile")
  eq(step(4, -1), 1, "Up in a block keeps the column on the line above")
  eq(step(4, 1), 5, "Down from the last line leaves the block")
  eq(step(0, -1), 6, "Up from the first line wraps like the list")
  eq(step(5, -1), 0, "Up into the block takes its first tile")
  eq(AllTiles.side(t, 2, 1), 3, "Right wraps onto the block's next line")
  eq(AllTiles.side(t, 4, 1), 4, "Right stops at the last pin")
  const one = AllTiles.layout([app("p1"), app("p2"), rest("a")], "pinned", 3, true)
  eq([one[0].lines, AllTiles.step(one, 1, 1, 3), AllTiles.step(one, 2, -1, 3)], [1, 2, 0],
     "a one-line block steps like a strip")
}

// --------------------------------------------------------- app categories --
{
  const fs = require("fs"), vm = require("vm")
  const ids = groups => groups.map(g => g.id)

  // A fixed set of groups in a fixed order; every label is in the module.
  eq(ids(AppCategories.GROUPS), ["all", "development", "graphics", "internet", "office", "media", "games",
                                 "education", "science", "system", "utilities", "settings", "other"],
     "the category groups in their fixed order")
  eq(AppCategories.GROUPS.map(g => g.label), ["All", "Development", "Graphics", "Internet", "Office", "Media",
                                              "Games", "Education", "Science", "System", "Utilities", "Settings", "Other"],
     "and their labels")

  // Mapping: each freedesktop main category to its group.
  const main = { Development: "development", Graphics: "graphics", Network: "internet", Office: "office",
                 AudioVideo: "media", Audio: "media", Video: "media", Game: "games", Education: "education",
                 Science: "science", System: "system", Utility: "utilities", Settings: "settings" }
  for (const category in main) eq(AppCategories.groupsFor([category]), [main[category]], category + " is in " + main[category])
  eq(AppCategories.groupsFor(["GTK", "Network", "WebBrowser"]), ["internet"], "additional categories go with the main one")
  eq(AppCategories.groupsFor(["game", " Utility "]), ["games", "utilities"], "case and stray spaces are ignored")

  // Several main categories: in each of their groups, once, in group order.
  eq(AppCategories.groupsFor(["Game", "AudioVideo", "Video", "Development"]), ["development", "media", "games"],
     "an app with several main categories is in each of their groups")

  // Unknown categories, or none: Other.
  eq(AppCategories.groupsFor(["TextEditor", "X-Omarchy"]), ["other"], "only additional or unknown categories: Other")
  eq(AppCategories.groupsFor([]), ["other"], "no categories: Other")
  for (const bad of [undefined, null, "Game;", 7, {}])
    eq(AppCategories.groupsFor(bad), ["other"], "not a list is no categories: " + JSON.stringify(bad))
  eq(AppCategories.groupsFor(["constructor", "__proto__", "toString", "all", "other", 3, null]), ["other"],
     "object keys, group ids and non-strings are no main categories")

  // The chips: All, then only the groups that hold an app.
  const apps = [["development"], ["media", "games"], ["other"]]
  const shown = AppCategories.shownGroups(apps)
  eq(ids(shown), ["all", "development", "media", "games", "other"], "empty groups are hidden, All comes first")
  eq(shown[1], { id: "development", label: "Development" }, "a chip is a group's id and label")
  eq(ids(AppCategories.shownGroups([["games"], ["games"]])), ["all", "games"], "no Other without an app in it")
  eq(ids(AppCategories.shownGroups([])), ["all"], "no apps: All alone")
  eq(ids(AppCategories.shownGroups([undefined])), ["all", "other"], "an app without groups counts as Other")

  // Ctrl+F, and the group kept when the apps change.
  eq(AppCategories.nextGroup(shown, "all"), "development", "Ctrl+F steps to the next group on offer")
  eq(AppCategories.nextGroup(shown, "development"), "media", "past the hidden ones")
  eq(AppCategories.nextGroup(shown, "other"), "all", "and round to All")
  eq(AppCategories.nextGroup(shown, "office"), "all", "a group not on offer steps back to All")
  eq(AppCategories.keptGroup(shown, "games"), "games", "a group on offer is kept")
  eq(AppCategories.keptGroup(AppCategories.shownGroups([["development"]]), "games"), "all",
     "a group whose last app went falls back to All")
  eq(AppCategories.keptGroup(shown, "constructor"), "all", "an id that is no group is All")
  assert(AppCategories.inGroup(["games"], "all") && AppCategories.inGroup(["games"], "bogus"),
         "All and an unknown id list every app")
  assert(AppCategories.inGroup(undefined, "other") && !AppCategories.inGroup(undefined, "games"),
         "an app without groups is listed under Other only")

  // Filter and search: Menu.qml's own appTabRows, over a few apps.
  const menuSource = fs.readFileSync(path.join(root, "Menu.qml"), "utf8")
  const app = (id, label, description, categories) => ({ id: "apps." + id, parent: "apps", kind: "app", icon: "",
    appIcon: "", appId: id, label, description, aliases: [], searchTerms: [], order: 0,
    appGroups: AppCategories.groupsFor(categories) })
  const list = [app("code", "Code", "Text Editor", ["Development", "TextEditor"]),
                app("mpv", "mpv", "Media Player", ["AudioVideo", "Video"]),
                app("steam", "Steam", "", ["Game", "Network"]),
                app("vlc", "VLC media player", "Media Player", ["AudioVideo", "Player"]),
                app("odd", "Oddity", "", [])]
  const items = {}
  for (const e of list) items[e.id] = e
  const order = list.map(e => e.id)
  const context = { AppCategories, root: {
    itemOrder: order,
    item: id => items[id],
    matchesQuery: (e, q) => MenuModel.matchesQuery(e, q, true),
    searchScore: (e, q) => MenuModel.searchScore(items, e, q),
    displayRow: (e, detail, score) => MenuModel.displayRow(items, order, {}, {}, e, detail, score)
  } }
  vm.createContext(context)
  vm.runInContext(menuSource.match(/^  function appTabRows\([^)]*\) \{[^]*?^  \}/m)[0], context)
  const labels = (query, group) => context.appTabRows(query, group).map(r => r.label)
  eq(labels("", "all"), ["Code", "mpv", "Oddity", "Steam", "VLC media player"], "All lists every app")
  eq(labels("", undefined), labels("", "all"), "no group (All's section) lists every app")
  eq(labels("", "media"), ["mpv", "VLC media player"], "a group lists its apps")
  eq(labels("", "games"), ["Steam"], "Games")
  eq(labels("", "internet"), ["Steam"], "a multi-category app is listed in each of its groups")
  eq(labels("", "other"), ["Oddity"], "an app with no main category is under Other")
  eq(labels("player", "media").sort(), ["VLC media player", "mpv"], "typing searches within the group")
  eq(labels("player", "development"), [], "a match outside the group is not listed")
  eq(labels("steam", "internet"), ["Steam"], "a search in another of its groups finds it")
  eq(labels("", "bogus"), labels("", "all"), "an unknown group lists every app")
  assert(!("appGroups" in context.appTabRows("", "all")[0]), "the groups are an item field, not a row role")
  eq(Object.keys(context.appTabRows("", "games")[0]).sort(), Object.keys(Pinned.padRow(0, "pinned")).sort(),
     "filtered rows keep the row role set")

  // Wiring in Menu.qml: off is today's tab; on, a group, with the strip only under All.
  assert(/var group = root\.appCategories \? root\.appCategory : AppCategories\.ALL\n\s*rows = root\.appTabRows\(query, group\)/
         .test(menuSource), "Apps lists every app while the filter is off")
  assert(/var pinned = query \|\| group !== AppCategories\.ALL \? \[\] : root\.pinnedRows\(\)/.test(menuSource),
         "the pinned strip shows only under All")
  assert(/id === "apps" \? root\.appTabRows\(query\)\n/.test(menuSource), "All's Apps section is never cut to a group")
  assert(/clipboardCtl\.filterIndex = 0\n\s*root\.appCategory = AppCategories\.ALL/.test(menuSource),
         "the category starts at All on every open")
  assert(/readonly property bool appCategoryBarShown: root\.appCategories && [^\n]*\n[^\n]*root\.activeTab === "apps"/
         .test(menuSource), "the chips show on Apps only while the filter is on")
  assert(/root\.appCategoryBarShown && event\.modifiers === Qt\.ControlModifier && event\.key === Qt\.Key_F\) \{\n(\s*\/\/[^\n]*\n)?\s*root\.cycleAppCategory\(\)/
         .test(menuSource), "Ctrl+F cycles the category, only while the chips show")
  assert(/var groups = AppCategories\.groupsFor\(root\.entryCategories\(entry\)\)/.test(menuSource)
         && /appGroups: groups\n/.test(menuSource), "every app row carries its groups")
  assert(/var choices = AppCategories\.shownGroups\(appGroups\)\n[^\n]*root\.appCategoryChoices = choices\n\s*root\.appCategory = AppCategories\.keptGroup\(/
         .test(menuSource), "the chips follow the apps, and a group that emptied falls back to All")
  assert(/function setAppCategory\(id\) \{\n\s*if \(!root\.appCategories\) return/.test(menuSource), "no group is picked while off")
  const fileBarSource = fs.readFileSync(path.join(root, "FileBar.qml"), "utf8")
  assert(/visible: bar\.menu\.fileBarShown \|\| bar\.clipboard \|\| bar\.apps/.test(fileBarSource)
         && /readonly property bool apps: bar\.menu\.appCategoryBarShown/.test(fileBarSource), "FileBar draws the category row")
  assert(/bar\.apps \? bar\.menu\.appCategoryChoices/.test(fileBarSource) && /activeTab: bar\.apps \? bar\.menu\.appCategory/.test(fileBarSource)
         && /if \(bar\.apps\) bar\.menu\.setAppCategory\(id\)/.test(fileBarSource), "its chips are the groups, and a click picks one")
  assert(/visible: !bar\.clipboard && !bar\.apps && bar\.files\.hasRoots/.test(fileBarSource)
         && /visible: !bar\.clipboard && !bar\.apps\n/.test(fileBarSource), "without the Files scope or sort")
  for (const f of ["AxisView.qml", "KonstruktView.qml"])
    assert(/FileBar \{[\s\S]{0,40}visible: [^\n]*\.menu\.appCategoryBarShown\)/.test(fs.readFileSync(path.join(root, f), "utf8")),
           f + " shows the category row")
  // The card makes room for the row; Konstrukt's list starts under it.
  assert(/\+ \(fileBar\.visible \? contentSpacing \+ fileBar\.height : 0\)/.test(menuSource), "the card's height counts the row")
  assert(/height: visible \? chips\.implicitHeight/.test(fileBarSource), "the row is as tall as its chips, wrapped")
  assert(/y: tabs\.y \+ tabs\.height \+ Style\.space\(16\) \+ \(fileBar\.visible \? fileBar\.height/
         .test(fs.readFileSync(path.join(root, "KonstruktView.qml"), "utf8")), "Konstrukt's list starts under the row")

  // The setting: off unless it is the boolean true.
  eq(Settings.APP_CATEGORIES_DEFAULT, false, "the category filter is off by default")
  eq(Settings.appCategories({}), false, "a missing appCategories is off")
  eq(Settings.appCategories({ appCategories: true }), true, "true turns it on")
  eq(Settings.appCategories({ appCategories: false }), false, "false keeps it off")
  for (const bad of ["true", 1, null, [], {}])
    eq(Settings.appCategories({ appCategories: bad }), false, "not a boolean is off: " + JSON.stringify(bad))
  eq([Settings.appCategories(null), Settings.appCategories("x")], [false, false], "no state object is off")
  // SettingsStore.applyState: read through Settings, a missing key filled in,
  // a wrong-typed one replaced.
  const storeSource = fs.readFileSync(path.join(root, "SettingsStore.qml"), "utf8")
  const apply = state => {
    const ops = []
    const menu = { homeDir: "/home/u", searchRoots: [], opened: false, appCategories: false }
    const c = { store: { menu, stateData: {}, stateWritable: false, stateError: "" }, Settings, Tabs, Roots, Pinned,
                stateWriteProc: { save: o => ops.push.apply(ops, o) } }
    vm.createContext(c)
    vm.runInContext(storeSource.match(/^  function applyState\([^]*?^  }/m)[0], c)
    c.applyState(JSON.stringify(state), 0, 0)
    return { on: menu.appCategories, ops: ops.filter(o => o.path[0] === "appCategories") }
  }
  eq(apply({}), { on: false, ops: [{ path: ["appCategories"], value: false, missingOnly: true }] },
     "a missing appCategories reads as off and is written in")
  eq(apply({ appCategories: true }), { on: true, ops: [] }, "appCategories true is read and left alone")
  eq(apply({ appCategories: "yes" }), { on: false, ops: [{ path: ["appCategories"], value: false }] },
     "a wrong-typed appCategories reads as off and is rewritten")
  // The bar popup: an on/off row in the Tabs group, read the same way.
  const barSource = fs.readFileSync(path.join(root, "BarWidget.qml"), "utf8")
  const tabsGroup = barSource.slice(barSource.indexOf('} else if (id === "tabs") {'), barSource.indexOf('} else if (id === "all") {'))
  assert(/readonly property bool appCategories: Settings\.appCategories\(st\)/.test(barSource), "the popup reads it like the menu")
  assert(/row\(\{ key: "appCategories", label: tr\("settings\.appCategories"\), value: onOff\(appCategories\), toggle: true/.test(tabsGroup),
         "the popup's Tabs group switches it on or off")
  assert(/key === "appCategories"\) setState\("appCategories", !appCategories\)/.test(barSource), "Enter or a click flips it")
}

// ------------------------------------------------------------ file search --

const home = "/home/u"
const argv = FileSearch.buildArgv("a.b (c", FileSearch.FILE_FILTERS[1], false, home)
eq(argv[0], "fd", "argv starts with fd")
assert(argv.indexOf("--and") !== -1, "multiple terms are ANDed")
eq(argv[argv.indexOf("--") + 1], "[aáàãâä]\\.b", "the first term is escaped and accent-folded")
eq(argv[argv.indexOf("--and") + 1], "\\([cç]", "later terms ride on --and, escaped too")
eq(argv.filter(x => x === "-e").length, FileSearch.FILE_FILTERS[1].exts.length, "a type filter passes each extension")
assert(argv.indexOf("--hidden") === -1, "type filters skip hidden paths")
eq(argv[argv.length - 1], home, "user searches are rooted at $HOME")
assert(argv.indexOf("dosdevices") !== -1, "Wine drive links are excluded")
assert(argv.indexOf(".local/share/Steam") !== -1, "the Steam library is excluded")
assert(argv.indexOf("--max-results") !== -1, "fd output is bounded")

const all = FileSearch.buildArgv("", FileSearch.ALL_FILTER, true, home)
assert(all.indexOf("--hidden") !== -1, "All searches hidden paths (config folders)")
eq(all[all.indexOf("--") + 1], ".", "an empty query matches everything")

const sys = FileSearch.buildArgv("", FileSearch.FOLDER_FILTERS[1], true, home)
eq(sys.slice(-2), [home + "/.config", home + "/.local/share"], "System folders roots")
assert(sys.indexOf("--max-depth") !== -1, "System folders are depth-limited")
assert(sys.indexOf("chromium") === -1, "browser folders are not excluded whole")
assert(sys.indexOf("**/chromium/*") !== -1, "only a browser folder's contents are excluded")

const parsed = FileSearch.parseLines(home + "/Docs/\0" + home + "/.config/hypr/\0relative\0\0", true, home)
eq(parsed.map(i => i.name), ["Docs", "hypr"], "parseLines keeps absolute paths and strips the trailing slash")
eq(parsed.map(i => i.dir), ["~", "~/.config"], "parent dirs are shown relative to home")
eq(parsed.map(i => i.isSystem), [false, true], "dotted paths are system paths")

const items = [
  { name: "notes.md", path: home + "/notes.md", isDir: false, mtimeMs: 20 },
  { name: "Notes", path: home + "/Notes", isDir: true, mtimeMs: 10 },
  { name: "old-notes.txt", path: home + "/a/old-notes.txt", isDir: false, mtimeMs: 30 },
  { name: "notes", path: home + "/.config/notes", isDir: true, mtimeMs: 40 }
]
eq(FileSearch.rankResults(items, "notes", 9, home, "relevance").map(i => i.path),
   [home + "/Notes", home + "/.config/notes", home + "/notes.md", home + "/a/old-notes.txt"],
   "relevance: exact before prefix before inner match; folders first on ties")
eq(FileSearch.rankResults(items, "", 9, home, "mtime_desc").map(i => i.name),
   ["old-notes.txt", "notes.md", "Notes", "notes"], "most recent, user files before system ones")
eq(FileSearch.rankResults(items, "", 2, home, "relevance").length, 2, "results are limited")
eq(FileSearch.rankResults(items, "zzz", 9, home, "relevance"), [], "non-matching queries rank nothing")
eq(FileSearch.scoreItem({ name: "Príloha.pdf", path: home + "/Príloha.pdf" }, "priloha"), 1, "matching ignores accents")

eq(FileSearch.parseStatLines("1700000000\t/x\0garbage\0000\t/y\0005\trelative\0"), { "/x": 1700000000000 }, "parseStatLines keeps valid lines only")
assert(argv.indexOf("--print0") !== -1, "fd prints NUL-separated paths")
const tricky = FileSearch.parseLines(home + "/dl/evil\n/etc/passwd\0" + home + "/ok.txt\0", false, home)
eq(tricky.map(i => i.path), [home + "/dl/evil\n/etc/passwd", home + "/ok.txt"], "a newline in a file name never splits it into another path")
eq(FileSearch.parseStatLines("1700000000\t/a\nb\0"), { "/a\nb": 1700000000000 }, "stat output keeps names with newlines whole")
for (const n of ["app.desktop", "tool.AppImage", "x.pkg.tar.zst", "setup.sh", "a.EXE", "i.deb"])
  assert(FileSearch.isLaunchableName(n), n + " opens its folder, not itself")
for (const n of ["doc.pdf", "notes.txt", ".bashrc", "README", "photo.jpg", "app.js"])
  assert(!FileSearch.isLaunchableName(n), n + " opens normally")
eq(FileSearch.formatMtime(new Date(2026, 8, 23, 9, 5).getTime(), new Date(2026, 8, 23, 18, 0).getTime()), "Today 09:05", "today")
eq(FileSearch.formatMtime(new Date(2026, 8, 22, 9, 5).getTime(), new Date(2026, 8, 23, 18, 0).getTime()), "Yesterday 09:05", "yesterday")
eq(FileSearch.formatMtime(new Date(2025, 0, 2, 9, 5).getTime(), new Date(2026, 8, 23, 18, 0).getTime()), "02/01/25 09:05", "older years")
eq(FileSearch.nextSortMode("name_desc"), "relevance", "sort modes wrap")
eq(FileSearch.nextDisplayLimit(200), 15, "display limits wrap")

// ------------------------------------------------------ file rows memo --
{
  const fs = require("fs")
  const files = fs.readFileSync(path.join(root, "FileSearchController.qml"), "utf8")
  const body = (src, name) => { const i = src.indexOf("function " + name + "("); return i < 0 ? "" : src.slice(i, src.indexOf("\n  function ", i + 1)) }
  const rows = body(files, "fileRows")
  eq(/searcher\.rowsMemo\.key !== key/.test(rows), true, "ranked file rows are memoized")
  eq(/zoxideMode/.test(rows), true, "the file rows memo is keyed on zoxide's mode")
  eq(/onFileResultsChanged: searcher\.fileResultsVersion \+= 1/.test(files), true, "new results bump the file results version")
  eq(/onFrecencyChanged: searcher\.fileResultsVersion \+= 1/.test(files), true, "new zoxide scores bump the file results version")
  eq(/fileResultsVersion \+= 1/.test(body(files, "applyFileMtimes")), true, "new mtimes bump the file results version")
}

// ----------------------------------------------------- path-aware search --
{
  const items = {
    root: { id: "root", parent: "", label: "Go", kind: "menu" },
    update: { id: "update", parent: "root", label: "Update", kind: "menu" },
    "update.omarchy": { id: "update.omarchy", parent: "update", label: "Omarchy", kind: "action" },
    learn: { id: "learn", parent: "root", label: "Learn", kind: "menu" },
    "learn.omarchy": { id: "learn.omarchy", parent: "learn", label: "Omarchy", kind: "action" }
  }
  eq(MenuModel.pathMatchTerms(items, items["update.omarchy"], "update omarchy", true), "omarchy",
     "a term found in the parent lets the child match on its own terms")
  eq(MenuModel.pathMatchTerms(items, items["update.omarchy"], "omarchy update", true), "omarchy", "term order does not matter")
  eq(MenuModel.pathMatchTerms(items, items["learn.omarchy"], "update omarchy", true), null, "a term found nowhere on the path rejects the entry")
  eq(MenuModel.pathMatchTerms(items, items["update.omarchy"], "update", true), null, "the parent alone does not make every child match")
  eq(MenuModel.pathMatchTerms(items, items["update.omarchy"], "update omarchy", false), null, "hidden entries never match")
}

// ---------------------------------------------------- in-place list sync --
{
  // A stand-in for QML's ListModel: set() merges like the real one, so a
  // role the new row lacks would keep its old value unless syncRows fills it.
  function stubModel() {
    const m = {
      items: [], log: [],
      get count() { return this.items.length },
      get(i) { return this.items[i] },
      set(i, row) { this.log.push("set " + i); Object.assign(this.items[i], row) },
      setProperty(i, role, value) { this.log.push("setProperty " + i); this.items[i][role] = value },
      insert(i, row) { this.log.push("insert " + i); this.items.splice(i, 0, Object.assign({}, row)) },
      remove(i, n) { this.log.push("remove " + i + " " + (n || 1)); this.items.splice(i, n || 1) },
      // Like ListModel.append, one row or an array of rows in one insertion.
      append(row) {
        const list = Array.isArray(row) ? row : [row]
        this.log.push("append " + list.length)
        list.forEach(x => this.items.push(Object.assign({}, x)))
      },
      clear() { this.log.push("clear"); this.items = [] }
    }
    return m
  }
  const r = (id, extra) => Object.assign({ itemId: id, label: id.toUpperCase(), disabled: false, score: 1 }, extra || {})
  const ids = m => m.items.map(x => x.itemId)

  const model = stubModel()
  const roles = {}
  MenuModel.syncRows(model, [r("a"), r("b")], roles)
  eq(ids(model), ["a", "b"], "sync fills an empty model")
  eq(model.log, ["append 2"], "an empty model is filled in one insertion")

  model.log = []
  MenuModel.syncRows(model, [r("a"), r("b"), r("c"), r("d")], roles)
  eq(ids(model), ["a", "b", "c", "d"], "sync grows the list")
  eq(model.log, ["append 2"], "unchanged rows are left alone and new ones go in as one insertion")

  model.log = []
  MenuModel.syncRows(model, [r("a"), r("b")], roles)
  eq(ids(model), ["a", "b"], "sync shrinks the list")
  eq(model.log, ["remove 2 2"], "surplus rows are removed in one call")

  model.log = []
  MenuModel.syncRows(model, [r("b"), r("a")], roles)
  eq(ids(model), ["b", "a"], "sync reorders the list")
  eq(model.items.map(x => x.label), ["B", "A"], "reordered rows carry their own roles")
  eq(model.log, ["set 0", "set 1"], "reordered rows are set in place, never cleared")

  model.log = []
  MenuModel.syncRows(model, [r("b", { trailText: "3 min", detail: "x" }), r("a")], roles)
  eq(model.items[0].trailText, "3 min", "a new role reaches the model")
  eq(model.items[1].trailText, "", "a row without a new role gets it empty")

  MenuModel.syncRows(model, [r("b", { disabled: true }), r("a")], roles)
  eq(model.items[0].trailText, "", "a string role missing from the new row does not keep its old value")
  eq(model.items[0].detail, "", "every missing string role is reset")
  MenuModel.syncRows(model, [{ itemId: "b", label: "B" }, r("a")], roles)
  eq(model.items[0].disabled, false, "a missing bool role resets to false")
  eq(model.items[0].score, 0, "a missing number role resets to 0")

  model.log = []
  MenuModel.syncRows(model, [{ itemId: "b", label: "B" }, r("a")], roles)
  eq(model.log, [], "a row equal to its filled-out form is not set again")

  MenuModel.syncRows(model, [], roles)
  eq(model.count, 0, "an empty result empties the list")

  // Typing cost: the card's height walks the rows it is given, not the
  // model (a model read makes the height depend on every row set in place).
  const fs = require("fs")
  const menuSource = fs.readFileSync(path.join(root, "Menu.qml"), "utf8")
  const body = (src, name) => { const i = src.indexOf("function " + name + "("); return i < 0 ? "" : src.slice(i, src.indexOf("\n  function ", i + 1)) }
  const sync = body(menuSource, "syncDisplayModel")
  const height = body(menuSource, "rowListHeight")
  eq(/root\.shownRows\.rows = rows/.test(sync), true, "syncDisplayModel keeps the rows on show for the card's height")
  eq(/displayModel\.get\(/.test(height), false, "the card's height does not read the model row by row")
  eq(/root\.shownRows\.rows/.test(height), true, "the card's height reads the rows on show")
}

// ------------------------------------------------------------- menu files --
// Omarchy's menu file and the user's own (extensions/omarchy-menu.jsonc)
// become one tree: reading, merging, and finding a place in it.
{
  const read = (text) => MenuModel.parseMenuJsonc(text)
  const ids = (merged) => merged.itemOrder

  // Reading.
  const row = read(`{
    // a comment, then an action with "//" and "/*" inside its text
    "learn.wiki": { "label": "Wiki", /* here too */ "action": "open 'https://wiki.archlinux.org/*'", },
  }`)[0]
  eq([row.id, row.parent, row.kind, row.action], ["learn.wiki", "learn", "action", "open 'https://wiki.archlinux.org/*'"],
     "comments and trailing commas go, a URL in a string stays")
  eq(read('{"a": {"label": "say \\"hi\\", // not a comment"}}')[0].label, 'say "hi", // not a comment', "an escaped quote does not end a string")
  eq(read(String.raw`{"a": {"label": "C:\\", "title": "\"x\""}, // gone: "\"
    "b": {"label": "B \"b\"",},}`).map((r) => [r.label, r.title]), [["C:\\", '"x"'], ['B "b"', ""]], "an escape covers one character, and strings end where they should")
  eq(read('{"items": {"mine": {"label": "Mine"}}}').map((r) => r.id), ["mine"], "entries may sit under \"items\"")
  eq(read('{"a": {"label": "A"}, "b": 3, "c": null, "d": []}').map((r) => r.id), ["a"], "what is not an entry is left out")
  eq(["a", "a.b", "a.b.c"].map((id) => MenuModel.normalizeItem(id, {}).parent), ["root", "a", "a.b"], "a dotted id names its parent")
  eq(MenuModel.normalizeItem("mine", { parent: "system" }).parent, "system", "a parent of its own wins")
  eq([{ action: "x" }, { target: "system" }, {}].map((raw) => MenuModel.normalizeItem("a", raw).kind), ["action", "link", "menu"], "the kind follows from the fields")
  eq([["a", "", "b"], "one", undefined, 7].map((aliases) => MenuModel.normalizeItem("a", { aliases }).aliases), [["a", "b"], ["one"], [], []], "aliases: a list, one name, or none")
  const full = { icon: "i", iconFont: "f", label: "l", title: "t", description: "d", action: "a", provider: "p", when: "w", checked: "c", disabled: "x", alt: "o", important: true }
  const kept = MenuModel.normalizeItem("a", full)
  eq(Object.keys(full).filter((k) => kept[k] !== full[k]), [], "every field an entry may have is kept")

  // A file caught half written keeps the rows from before.
  const before = read('{"a": {"label": "A"}}')
  eq(MenuModel.keepMenuRows(before, '{"a": {"label": ', false) === before, true, "a file cut off in the middle keeps the rows")
  eq(["[1]", "null", "3", "{} {}"].map((text) => MenuModel.keepMenuRows(before, text, false) === before), [true, true, true, true], "so does a file that is no menu at all")
  eq(MenuModel.keepMenuRows(before, "", true) === before, true, "the shipped file is never empty: rows kept")
  eq(MenuModel.keepMenuRows(before, "// all gone\n", false), [], "the user's own file may be emptied")
  eq(MenuModel.keepMenuRows(before, '{"b": {"label": "B"}}', true).map((r) => r.id), ["b"], "a whole file replaces them")

  // Merging the two.
  const shipped = read(`{
    "system": { "label": "System", "aliases": ["power-menu"] },
    "system.lock": { "label": "Lock", "icon": "L", "action": "lock" },
    "system.reboot": { "label": "Reboot", "action": "reboot", "aliases": ["restart_now"] },
    "learn": { "label": "Learn", "aliases": ["lock-help"] },
    "learn.wiki": { "label": "Wiki", "action": "wiki" }
  }`)
  const own = read(`{
    "system.lock": { "label": "Lock it", "action": "my-lock" },
    "system.nap": { "label": "Nap", "action": "nap" },
    "work": { "label": "Work" },
    "work.mail": { "label": "Mail", "action": "mail" }
  }`)
  const merged = MenuModel.mergeMenuSources(shipped, own, "Los")
  const { items, itemOrder } = merged
  eq(ids(merged), ["root", "system", "system.lock", "system.reboot", "learn", "learn.wiki", "system.nap", "work", "work.mail"],
     "own entries come after the shipped ones, a changed one keeps its place")
  eq(itemOrder.map((id) => items[id].order), itemOrder.map((_, i) => i), "every row knows its place")
  eq([items["system.lock"].label, items["system.lock"].action, items["system.lock"].icon], ["Lock it", "my-lock", ""],
     "an own entry replaces the shipped one whole: a field left out is gone")
  eq([items["system.nap"].parent, items["work.mail"].parent], ["system", "work"], "own entries go into shipped menus and into own ones")
  eq([items.root.label, items.root.parent, items.root.kind], ["Los", "", "menu"], "the root row is added, named by the catalog")
  eq(MenuModel.mergeMenuSources([], []).items.root.label, "Go", "and without a catalog")
  eq(MenuModel.mergeMenuSources(shipped, read('{"root": {"label": "Mine"}}'), "Los").items.root.label, "Mine", "the user's own root name stays")
  eq(ids(MenuModel.mergeMenuSources(null, undefined)), ["root"], "no files, still a menu")
  eq(ids(MenuModel.mergeMenuSources([null, { label: "no id" }], read('{"a": {}}'))), ["root", "a"], "a row without an id is left out")
  eq(shipped.find((r) => r.id === "system.lock").label, "Lock", "merging leaves the shipped rows as they were")

  // Installed apps and provider rows go in and out of the merged tree.
  const app = (id, label) => ({ id, label, kind: "app", parent: "apps", aliases: ["system"] })
  const withApps = MenuModel.mergeAppRows(items, itemOrder, [app("app:zen", "Zen"), app("app:vim", "Vim"), app("app:zen", "Zen again"), null])
  eq(ids(withApps).slice(-2), ["app:zen", "app:vim"], "apps go last, one row for an id listed twice")
  eq([withApps.items["app:zen"].label, withApps.items["app:vim"].order], ["Zen", withApps.itemOrder.length - 1], "the first of the two stays")
  eq(items["app:zen"] === undefined && !itemOrder.includes("app:zen"), true, "the maps handed in are not written to")
  const rescanned = MenuModel.mergeAppRows(withApps.items, withApps.itemOrder.concat("lost"), [app("app:vim", "Vim")])
  eq(ids(rescanned), itemOrder.concat("app:vim"), "a rescan drops the apps that are gone, and an id with no row behind it")
  const provided = (id) => ({ id, label: id, kind: "action", parent: "learn" })
  const once = MenuModel.swapProviderRows(withApps.items, withApps.itemOrder, "learn", [provided("learn.a"), provided("learn.b")])
  const twice = MenuModel.swapProviderRows(once.items, once.itemOrder, "learn", [provided("learn.b"), provided("learn.wiki")])
  eq(ids(twice), withApps.itemOrder.concat("learn.b"), "a provider's new rows replace its old ones")
  eq([twice.items["learn.b"].providerMenu, twice.items["learn.wiki"].label], ["learn", "Wiki"], "but never a row that was there without it")

  // Finding a menu by its name.
  const route = (name) => MenuModel.resolveRoute(withApps.items, withApps.itemOrder, name)
  eq(["", "go", "menu", undefined].map(route), ["root", "root", "root", "root"], "no name is the root")
  eq([route("system.lock"), route("SYSTEM")], ["system.lock", "system"], "an id, in any case")
  eq([route("power-menu"), route("Power_Menu"), route("restart-now")], ["system", "system", "system.reboot"], "an alias, with - or _")
  eq(MenuModel.resolveRoute(items, ["lost"].concat(itemOrder), "restart-now"), "system.reboot", "an id with no row behind it is passed over")
  eq(route("system"), "system", "an app that lists the word does not take the route")
  eq(MenuModel.resolveRoute(items, itemOrder, "nowhere"), "nowhere", "an unknown name is handed on as it is")
  const shadow = MenuModel.mergeMenuSources(shipped, read('{"mine": {"label": "M", "aliases": ["learn"]}}'))
  eq(MenuModel.resolveRoute(shadow.items, shadow.itemOrder, "learn"), "learn", "an id beats another entry's alias")

  // Where an entry sits.
  eq(["root", "system", "work.mail"].map((id) => MenuModel.depthFor(items, id)), [0, 0, 1], "depth below the root's own rows")
  eq([MenuModel.pathFor(items, "work.mail"), MenuModel.pathFor(items, "root")], ["Work › Mail", ""], "the path reads from the top")
  eq([["work.mail", "work"], ["work.mail", "system"], ["work", "work"], ["work", "root"], ["root", "root"]].map((p) => MenuModel.isDescendantOf(items, p[0], p[1])),
     [true, false, false, true, false], "inside a menu, not in another, not in itself")
  eq([MenuModel.childCount(items, itemOrder, "system"), MenuModel.childCount(items, itemOrder, "system.lock")], [3, 0], "a menu counts its own rows")
  const loop = MenuModel.mergeMenuSources(read('{"a": {"label": "A", "parent": "b"}, "b": {"label": "B", "parent": "a"}}'), [])
  eq([MenuModel.isDescendantOf(loop.items, "a", "system"), MenuModel.isVisible(loop.items, loop.itemOrder, {}, loop.items.a)], [false, false],
     "two menus inside each other end, and are not shown")

  // What is shown.
  const shown = (id, whenResults, from) => MenuModel.isVisible((from || merged).items, (from || merged).itemOrder, whenResults || {}, (from || merged).items[id])
  const guarded = MenuModel.mergeMenuSources(read(`{
    "empty": { "label": "Empty" },
    "filled": { "label": "Filled", "provider": "apps" },
    "menu": { "label": "Menu" },
    "menu.a": { "label": "A", "action": "a", "when": "has a" },
    "jump": { "label": "Jump", "target": "menu" },
    "astray": { "label": "Astray", "target": "nowhere" }
  }`), [])
  eq(["empty", "filled", "menu", "jump", "astray"].map((id) => shown(id, {}, guarded)), [false, true, true, true, false], "a menu shows when there is something in it")
  eq(["menu.a", "menu", "jump"].map((id) => shown(id, { "menu.a": false }, guarded)), [false, false, false], "a failed \"when\" hides the row, and a menu left with nothing")
  eq(shown("menu.a", { "menu.a": undefined }, guarded), true, "a \"when\" not answered yet hides nothing")
  const marked = MenuModel.normalizeItem("i", { label: "Zed", checked: "c", disabled: "d" })
  eq([MenuModel.labelFor(marked, {}, {}), MenuModel.labelFor(marked, { i: true }, {}), MenuModel.labelFor(marked, {}, { i: true })], ["Zed", "Zed ✓", "Zed ✓"], "checked or already installed: the same mark")
  eq([MenuModel.isDisabled({ i: true }, marked), MenuModel.isDisabled({ i: false }, marked), MenuModel.isDisabled({ a: true }, MenuModel.normalizeItem("a", {}))], [true, false, false], "only an entry with a \"disabled\" of its own goes dim")
}

// --------------------------------------------------------- untrusted text --

const rlo = String.fromCharCode(0x202e)
const row = MenuModel.sanitizeRow({ label: "evil" + rlo + "txt.exe", detail: "a\nb", trailText: "x" })
assert(row.label.indexOf(rlo) === -1, "bidi overrides are stripped from labels")
assert(row.detail.indexOf("\n") === -1, "line breaks are stripped from details")
eq(MenuModel.displayRow({}, [], {}, { id: "x", kind: "action", label: "X" }, "", 0, "").trailText, "",
   "menu rows declare the trailText role")

// Re-reading every source on every open cost six guarded processes; the
// reads now wait for a change (FileWatch).
{
  const fs = require("fs")
  const read = file => fs.readFileSync(path.join(root, file), "utf8")
  const menuSource = read("Menu.qml")
  const loadSources = menuSource.slice(menuSource.indexOf("function loadMenuSources("), menuSource.indexOf("\n  }\n", menuSource.indexOf("function loadMenuSources(")))
  eq(/defaultMenuWatch\.stale/.test(loadSources) && /userMenuWatch\.stale/.test(loadSources), true, "menu sources are re-read only when changed")
  const store = read("SettingsStore.qml")
  eq(/!styleWatch\.stale/.test(store) && /!stateWatch\.stale/.test(store), true, "style.json and state.json are re-read only when changed")
  const ai = read("AiController.qml")
  eq(/!aiConfigWatch\.stale && !aiAgentWatch\.stale/.test(ai), true, "the AI config is re-read only when changed")
  const watch = read("FileWatch.qml")
  eq(/preload: false/.test(watch) && /watchChanges: true/.test(watch), true, "FileWatch watches without loading the file")
}

// ------------------------------------------------------ settings popup --

eq(Settings.parseObject(""), {}, "a missing settings file reads as empty")
eq(Settings.parseObject("[1]"), null, "a settings file that is not an object is refused")
eq(Settings.parseObject("{oops"), null, "a settings file that does not parse is refused")
eq(Settings.withKey({ _help: 1, a: 1 }, "a", 2), { _help: 1, a: 2 }, "withKey keeps the other keys")
eq(Settings.withKey({ a: 1, b: 2 }, "a", undefined), { b: 2 }, "withKey removes a key set to undefined")
eq(Object.keys(Settings.withKey({ a: 1, b: 2, c: 3 }, "a", 9)), ["a", "b", "c"], "withKey keeps the key order")
eq(Settings.cycle(["x", "y", "z"], "z", 1), "x", "cycle wraps forward")
eq(Settings.cycle(["x", "y", "z"], "x", -1), "z", "cycle wraps backward")
eq(Settings.cycle(["x", "y"], "?", -1), "y", "cycle from an unknown value")
eq(Settings.stepNumber(0.8, Settings.STYLE_RANGES.fontScale, 1), 0.85, "font scale steps without drift")
eq(Settings.stepNumber(2, Settings.STYLE_RANGES.fontScale, 1), 2, "font scale stops at its maximum")
eq(Settings.stepNumber(650, Settings.STYLE_RANGES.cardWidth, -1), 640, "card width steps by 10")
eq(Settings.styleTop({ top: 0.12 }), 0.12, "top as a share of the screen")
eq(Settings.styleTop({ top: "center" }), -1, "top \"center\" centres")
eq(Settings.styleTop({}), -1, "a missing top centres, as the menu reads it")

// Launcher position
const P = (ax, ay, ox, oy) => ({ anchorX: ax, anchorY: ay, offsetX: ox, offsetY: oy })
eq(Settings.stylePosition({ top: 0.2 }), P("center", "top", 0, 0.2), "a legacy top becomes a top anchor")
eq(Settings.stylePosition({ top: "center" }), P("center", "middle", 0, 0), "a legacy centred top becomes the middle")
eq(Settings.stylePosition({ top: 0.3, position: P("right", "bottom", 0.05, 0.1) }), P("right", "bottom", 0.05, 0.1), "position wins over top")
eq(Settings.stylePosition({ position: P("right", "bottom", 5, -1) }), P("right", "bottom", 0.9, 0), "offsets are clamped to the anchor's range")
eq(Settings.stylePosition({ top: 0.2, position: P("up", "bottom", 0, 0) }), P("center", "top", 0, 0.2), "an unknown anchor falls back to top")
eq(Settings.stylePosition({ position: { anchorX: "left", anchorY: "top" } }), P("left", "top", 0, 0), "missing offsets are 0")
eq(Settings.snapPosition(Settings.DEFAULT_POSITION, -1, 0), P("left", "top", 0.03, 0.2), "snap left keeps the vertical offset")
eq(Settings.snapPosition(P("left", "top", 0.03, 0.2), -1, 0), P("left", "top", 0.03, 0.2), "snap past the edge stays put")
eq(Settings.snapPosition(Settings.DEFAULT_POSITION, 0, 1), P("center", "middle", 0, 0), "snap down from the top lands in the middle")
eq(Settings.snapPosition(P("center", "middle", 0, 0), 1, 1), P("right", "bottom", 0.03, 0.12), "snap diagonally from the centre")
eq(Settings.nudgePosition(P("left", "top", 0.03, 0.2), 1, 1), P("left", "top", 0.05, 0.22), "nudge right and down from the top left")
eq(Settings.nudgePosition(P("right", "bottom", 0.03, 0.12), 1, 1), P("right", "bottom", 0.01, 0.1), "nudge right and down toward the bottom right edges")
eq(Settings.nudgePosition(P("right", "bottom", 0.01, 0), 1, 1), P("right", "bottom", 0, 0), "nudge stops at the edge")
eq(Settings.nudgePosition(P("center", "middle", 0, 0), -1, -1), P("center", "middle", -0.02, -0.02), "nudge from the centre is signed")
const left = (pos) => Settings.cardLeft(pos, 1000, 400, 10)
eq(left(Settings.DEFAULT_POSITION), 300, "the default sits centred")
eq(left(P("right", "bottom", 0, 0)), 590, "pinned right, the card keeps the margin")
eq(left(P("left", "middle", 0, 0)), 10, "pinned left, the card keeps the margin")
eq(left(P("center", "middle", 0.45, 0)), 590, "a card pushed past the side is kept on screen")
eq(Settings.cardVertical(Settings.DEFAULT_POSITION, 800, 10), { top: 160, bottom: -1, shift: 0 }, "the default asks for a top edge 20% down")
eq(Settings.cardVertical(P("right", "bottom", 0.03, 0.1), 800, 10), { top: -1, bottom: 710, shift: 0 }, "pinned to the bottom, the card asks for a bottom edge")
eq(Settings.cardVertical(P("center", "middle", 0, -0.1), 800, 10), { top: -1, bottom: -1, shift: -80 }, "in the middle, the card is centred and shifted")
eq(Settings.positionPatch(P("right", "bottom", 0.03, 0.12)),
   [{ path: ["position"], value: P("right", "bottom", 0.03, 0.12) }, { path: ["top"], remove: true }],
   "saving a moved card patches the position key and drops the older top")
{
  const fs = require("fs"), os = require("os"), { spawnSync } = require("child_process")
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omni-position-"))
  const file = path.join(dir, "style.json")
  const before = { fontScale: 0.9, top: 0.3, tabSlide: false, custom: { keep: [1, 2] }, position: P("left", "top", 0, 0) }
  fs.writeFileSync(file, JSON.stringify(before, null, 2))
  const command = Settings.writeCommand(dir, file, Settings.positionPatch(P("right", "bottom", 0.03, 0.12)), 8192)
  const run = spawnSync(command[0], command.slice(1), { encoding: "utf8" })
  eq(run.status, 0, "the position patch is written")
  // The helper writes keys sorted; compare without their order.
  const sorted = (o) => Object.keys(o).sort().reduce((out, k) => (out[k] = o[k], out), {})
  eq(sorted(JSON.parse(fs.readFileSync(file, "utf8"))), sorted(Object.assign({}, before, { position: P("right", "bottom", 0.03, 0.12), top: undefined })),
     "a position save removes the stale top and leaves every other style.json key as it was")
  fs.rmSync(dir, { recursive: true, force: true })
}
eq(Settings.positionLabel(P("right", "bottom", 0, 0)), "↘ bottom right", "a corner is named with its arrow")
eq(Settings.positionLabel(Settings.DEFAULT_POSITION), "↑ top", "the default reads as top")
eq(Settings.positionLabel(P("center", "middle", 0, 0)), "● centre", "the middle of the screen is the centre")
eq(Settings.positionPresets().length, 9, "nine presets")
eq(Settings.moveAnim({}), Settings.MOVE_DEFAULTS, "move slide defaults")
eq(Settings.moveAnim({ moveMs: 200, moveEasing: "OutBack" }), { moveMs: 200, moveEasing: "OutBack" }, "move slide from style.json")
eq(Settings.moveAnim({ moveMs: -1, moveEasing: "Wobbly" }), Settings.MOVE_DEFAULTS, "bad move values fall back")
eq(Settings.cyclePosition(Settings.DEFAULT_POSITION, 1), P("right", "top", 0.03, 0.12), "the popup steps from top centre to top right")
eq(Settings.cyclePosition(P("left", "top", 0.05, 0.3), -1), P("right", "bottom", 0.03, 0.12), "the popup wraps from the first preset to the last")
eq(Settings.cyclePosition(P("left", "top", 0, 0), 1), Settings.DEFAULT_POSITION, "top centre is the default")
eq(Settings.stepTop(-1, 1), 0, "stepping up from centred starts at 0")
eq(Settings.stepTop(0, -1), -1, "stepping below 0 centres")
eq(Settings.stepTop(0.12, 1), 0.14, "top steps by 0.02")
eq(Settings.styleNumber({ bodyHeight: 5 }, "bodyHeight"), Settings.STYLE_DEFAULTS.bodyHeight, "an out-of-range value falls back")
eq(Settings.tabAnim({}), Settings.TAB_ANIM_DEFAULTS, "tab animation falls back to its defaults")
eq(Settings.tabAnim({ tabSlideMs: 200, tabEasing: "OutBack", tabPop: 0 }).tabEasing, "OutBack", "a known easing is kept")
eq(Settings.tabAnim({ tabEasing: "Wobbly", tabSlideMs: -5 }), Settings.TAB_ANIM_DEFAULTS, "unknown easing and out-of-range ms fall back")
assert(!("tabSlideMs" in Settings.STYLE_DEFAULTS), "tab animation keys are opt-in")
eq(Settings.tabAnim({ tabBezier: [0.2, 1.5, 0.35, 1] }).tabBezier, [0.2, 1.5, 0.35, 1], "a bezier curve is kept")
eq(Settings.tabAnim({ tabBezier: [1.5, 1, 0.35, 1] }).tabBezier, null, "a bezier x outside 0..1 is refused")
eq(Settings.tabAnim({ tabBezier: [0.2, "1.5", 0.35, 1] }).tabBezier, null, "a bezier with a non-number is refused")
eq(Settings.tabAnim({ tabBezier: [0.2, 1.5] }).tabBezier, null, "a short bezier is refused")
eq(Settings.tabAnim({ tabSweep: false }).tabSweep, false, "the sweep can be turned off")
eq(Settings.tabAnim({ tabSweep: "no" }).tabSweep, true, "a non-boolean sweep falls back")
eq(Settings.STYLE_DEFAULTS.tabSlide, true, "the tab switch is a style default, on")
eq(Settings.tabAnim({ tabSlide: false, tabSlideMs: 300, tabPop: 0.5 }).tabSlideMs, 0, "switching tab animations off makes the slide jump")
eq(Settings.tabAnim({ tabSlide: false, tabSlideMs: 300, tabPop: 0.5 }).tabPop, 0, "switching tab animations off drops the pop")
eq(Settings.tabAnim({ tabSlide: "off", tabSlideMs: 300 }).tabSlideMs, 300, "a non-boolean switch falls back to on")
eq(Settings.moveInOrder(["a", "b", "c"], "b", -1), ["b", "a", "c"], "moveInOrder moves left")
eq(Settings.moveInOrder(["a", "b", "c"], "c", 1), ["a", "b", "c"], "moveInOrder stops at the end")
eq(Settings.toggleDisabled([], "files", ["all", "files"]), ["files"], "a tab switches off")
eq(Settings.toggleDisabled(["files"], "files", ["all", "files"]), [], "a tab switches back on")
eq(Settings.toggleDisabled(["files"], "all", ["all", "files"]), ["files"], "the last tab that is on stays on")
eq(Settings.toggleListed(["files"], "folders"), ["files", "folders"], "a section leaves All")
eq(Settings.toggleListed(["files", "folders"], "files"), ["folders"], "a section returns to All")
eq(Tabs.normalizeSectionsOff(["files", "bogus", "files", "apps", "system", "folders"]), ["files", "apps", "system", "folders"],
   "every section may leave All; unknown and repeated ids are dropped")
eq(Tabs.normalizeSectionsOff("files"), [], "allSectionsOff must be a list")
assert(Settings.MODEL_PATTERN.test("openai-codex/gpt-6-luna"), "model names with a provider are accepted")
assert(!Settings.MODEL_PATTERN.test("x; rm -rf ~"), "model names with shell syntax are refused")
const write = Settings.writeCommand("/d", "/d/f.json", Settings.patch("label", "$(boom)"), 1000)
eq(write.slice(-4), ["/d", "/d/f.json", "1000", JSON.stringify(Settings.patch("label", "$(boom)"))], "written values reach the helper as arguments")
assert(write[6].indexOf("boom") === -1, "written content never enters the script text")
eq(Settings.readFileCommand("/p", 10, 3).slice(-3), ["--", "/p", "10"], "read path reaches perl as an argument")

// ------------------------------------------------------- open-time cost --
// Opening the menu must not run the guard batch (every `when:`/`checked:`
// expression, ~200 processes): only an open that shows System rows does,
// through ensureGuards, so the default open does not start ~200 processes.
{
  const fs = require("fs")
  const menuSource = fs.readFileSync(path.join(root, "Menu.qml"), "utf8")
  const functionBody = name => {
    const start = menuSource.indexOf("function " + name + "(")
    if (start < 0) return ""
    const next = menuSource.indexOf("\n  function ", start + 1)
    return menuSource.slice(start, next < 0 ? undefined : next)
  }
  eq(/evaluateGuards\(\)/.test(functionBody("openExistingMenu")), false, "opening the menu does not evaluate guards")
  eq(/evaluateGuards\(\)/.test(functionBody("rebuildItemsFromSources")), false, "reloading menu sources does not evaluate guards")
  eq(/showsSystemRows\(\)\) root\.ensureGuards\(\)/.test(functionBody("rebuildDisplay")), true, "showing System rows evaluates guards")
  eq(/root\.activeTab === "apps"/.test(functionBody("showsSystemRows")), false, "Apps never counts as System rows")
  eq(/panel\.maxRowsHeight = -1/.test(functionBody("openDmenu")), true, "a dmenu prompt does not keep the launcher's frozen rows height")
  eq(/panel\.cardTop = -1/.test(functionBody("openDmenu")), true, "a dmenu prompt does not keep the launcher's frozen top line")
}

// ------------------------------------------------------------ kill rows --

{
  const list = "  42 1234 1 12.5 2048 Web Content\n7 99 1 0.0 10 bash\nbad line\n"
  eq(MenuModel.parseProcessList(list, "web", 8),
     [{ pid: 42, start: "1234", name: "Web Content", cpu: 12.5, rss: 2048, count: 1 }], "a listed process keeps its start time and a name with spaces")
  eq(MenuModel.parseProcessList(list, "", 8).length, 2, "malformed lines are skipped")

  // pid start ppid pcpu rss comm: a browser with helpers, two separate
  // terminals, and a helper whose parent is gone from the listing.
  const tree = [
    "300 30 100 5.0 1000 chromium",
    "100 10 1 2.0 4000 chromium",
    "101 11 100 1.5 500 chromium",
    "400 40 300 0.5 100 chromium",
    "150 15 100 0.1 50 chrome_crashpad",
    "200 20 1 0.2 30 foot",
    "201 21 1 0.1 30 foot",
    "500 50 999 0.3 70 chromium"
  ].join("\n")
  const grouped = MenuModel.parseProcessList(tree, "chromium", 8)
  eq(grouped.map((g) => [g.pid, g.count]), [[100, 4], [500, 1]], "an app's same-named helpers fold into its top process")
  eq([grouped[0].cpu, grouped[0].rss, grouped[0].start], [9, 5600, "10"], "a group sums its CPU and memory and is killed by its top process")
  eq(MenuModel.parseProcessList(tree, "foot", 8).length, 2, "separate instances with other parents stay separate")
  eq(MenuModel.parseProcessList(tree, "chrom", 8).map((g) => [g.pid, g.name]), [[100, "chromium"], [500, "chromium"], [150, "chrome_crashpad"]],
     "a differently named child is its own row; groups go by total CPU")
  eq(MenuModel.parseProcessList(tree, "chromium", 8, true).map((p) => p.pid), [300, 100, 101, 400, 500],
     "expanded lists every matching process in ps order")
  assert(MenuModel.parseProcessList("1 1 2 0 0 x\n2 2 1 0 0 x", "x", 8).length <= 2, "a parent cycle in a torn listing still ends")
  eq(MenuModel.killTarget(42, "1234"), "42:1234", "a kill row carries pid and start time")

  const { spawn, spawnSync, execFileSync } = require("child_process")
  const fs = require("fs")
  const startOf = (pid) => fs.readFileSync("/proc/" + pid + "/stat", "utf8").replace(/^.*\)\s/s, "").split(" ")[19]
  const alive = (pid) => { try { process.kill(pid, 0); return true } catch (e) { return false } }
  const kill = (target) => spawnSync("perl", ["-e", MenuModel.KILL_PROGRAM, "--", target]).status

  const listed = execFileSync("bash", ["-c", MenuModel.PROCESS_LIST_SCRIPT], { encoding: "utf8" })
  const self = MenuModel.parseProcessList(listed, "", 100000).find((p) => p.pid === process.pid)
  assert(self && self.start === startOf(process.pid), "the listing reports each process's /proc start time")

  // Something the system does a moment later: looked at again until it is so,
  // for up to five seconds on a busy machine.
  const soon = (is) => {
    for (let i = 0; i < 100 && !is(); i++) spawnSync("sleep", ["0.05"])
    return is()
  }

  // A process that names itself to look like extra fields: perl's $0 sets
  // the kernel comm (15 characters at most). It must list as itself, with
  // its own pid and start. Its pid is in the name, so that another run of
  // this suite does not find this one's process.
  const odd = spawn("perl", ["-e", '$0 = "x$$) 9 (y"; sleep 30'], { stdio: "ignore" })
  const oddName = "x" + odd.pid + ") 9 (y"
  soon(() => fs.readFileSync("/proc/" + odd.pid + "/comm", "utf8").trim() === oddName)
  const oddListed = MenuModel.parseProcessList(execFileSync("bash", ["-c", MenuModel.PROCESS_LIST_SCRIPT], { encoding: "utf8" }), oddName, 8, true)
  eq(oddListed.map((p) => [p.pid, p.start, p.name]), [[odd.pid, startOf(odd.pid), oddName]], "a name made to look like fields lists as itself")
  odd.kill("SIGKILL")

  const child = spawn("sleep", ["30"], { stdio: "ignore" })
  const start = startOf(child.pid)
  eq(kill(child.pid + ":" + (Number(start) + 1)), 4, "a start time that does not match sends nothing")
  assert(alive(child.pid), "the process whose pid only matched is left alone")
  eq(kill("not-a-target"), 2, "a malformed target is refused")
  eq(kill(child.pid + ":" + start), 0, "the listed process is signalled")
  assert(soon(() => !alive(child.pid) || fs.readFileSync("/proc/" + child.pid + "/stat", "utf8").includes(") Z ")), "the listed process is gone")
  child.kill("SIGKILL")

  const gone = spawnSync("sh", ["-c", "echo $$"], { encoding: "utf8" }).stdout.trim()
  eq(kill(gone + ":1"), 3, "a pid with no process sends nothing")
}

// ------------------------------------------------------ keystroke cost --
// A keystroke rebuilds the list several times; each must reuse what did not
// change.
{
  const fs = require("fs")
  const menuSource = fs.readFileSync(path.join(root, "Menu.qml"), "utf8")
  const body = (src, name) => { const i = src.indexOf("function " + name + "("); return i < 0 ? "" : src.slice(i, src.indexOf("\n  function ", i + 1)) }
  eq(/memo\.systemKey !== key/.test(body(menuSource, "systemSearchRows")), true, "System search results are memoized")
  eq(/memo\.visibleRevision !== root\.menuRevision/.test(body(menuSource, "isVisible")), true, "visibility is memoized per menu revision")
  eq(["onItemsChanged", "onItemOrderChanged", "onWhenResultsChanged", "onCheckedResultsChanged"].every(h => new RegExp(h + ": root\\.menuRevision\\+\\+").test(menuSource)), true,
     "every input of the search bumps menuRevision")
}

// --------------------------------------------------- opening a file ------
{
  const fs = require("fs"), os = require("os"), { spawnSync } = require("child_process")
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omni-open-"))
  const bin = path.join(dir, "bin"); fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, "gio"), '#!/bin/sh\nprintf "%s\\n" "$2"\n', { mode: 0o755 })
  const plain = path.join(dir, "notes.txt"); fs.writeFileSync(plain, "x")
  const exe = path.join(dir, "tool"); fs.writeFileSync(exe, "#!/bin/sh\n", { mode: 0o755 })
  const open = (p) => spawnSync("bash", ["-c", FileSearch.OPEN_FILE_SCRIPT, "bash", p, dir],
    { encoding: "utf8", env: Object.assign({}, process.env, { PATH: bin + ":" + process.env.PATH }) }).stdout.trim()
  eq(open(plain), plain, "an ordinary file opens itself")
  eq(open(exe), dir, "a file with the executable bit opens its folder")
  fs.rmSync(dir, { recursive: true, force: true })
}

// ------------------------------------------------------ search roots ------
{
  const home = "/home/u"
  eq(Roots.cleanPath("~/NAS/", home), "/home/u/NAS", "~ is expanded and the trailing slash dropped")
  eq(Roots.cleanPath("/mnt//nas///docs", home), "/mnt/nas/docs", "repeated slashes collapse")
  eq(Roots.cleanPath("relative/path", home), "", "a relative path is refused")
  eq(Roots.cleanPath("/mnt/../etc", home), "", "a .. segment is refused")
  eq(Roots.cleanPath("/mnt/./x", home), "", "a . segment is refused")
  eq(Roots.cleanPath("/", home), "", "/ itself is refused")
  eq(Roots.cleanPath("/home/u", home), "", "$HOME itself is refused (searched already)")
  eq(Roots.cleanPath("/mnt/a\nb", home), "", "control characters are refused")
  eq(Roots.cleanPath(42, home), "", "a non-path is refused")

  const roots = Roots.normalizeRoots([
    { path: "/mnt/nas", label: "NAS", cacheMinutes: 60 },
    { path: "/mnt/nas/" },
    "junk", null, [],
    { path: "../x" },
    { path: "/media/disk", enabled: false, cacheMinutes: -3 },
    { path: "/mnt/cloud", label: "  \u0007 ", cacheMinutes: 2 }
  ], home)
  eq(roots.map(r => r.path), ["/mnt/nas", "/media/disk", "/mnt/cloud"], "invalid and duplicate roots are dropped")
  eq(roots.map(r => r.label), ["NAS", "disk", "cloud"], "a missing or blank label falls back to the folder name")
  eq(roots.map(r => r.enabled), [true, false, true], "enabled defaults to true")
  eq(roots.map(r => r.cacheMinutes), [60, 0, 5], "cache minutes: negative is live, tiny is raised to 5")
  assert(/^r[0-9a-f]{8}$/.test(roots[0].id) && roots[0].id === Roots.rootId("/mnt/nas"), "ids are stable path hashes")
  eq(Roots.normalizeRoots(Array.from({ length: 40 }, (_, i) => ({ path: "/mnt/r" + i })), home).length, Roots.MAX_ROOTS, "the root count is capped")
  eq(Roots.serializeRoots(roots)[0], { path: "/mnt/nas", label: "NAS", enabled: true, cacheMinutes: 60 }, "serialized roots carry no id")

  eq(Roots.addRoot([], "/mnt/share", home, "cifs")[0].cacheMinutes, 60, "a network share is added with an index")
  eq(Roots.addRoot([], "/mnt/disk", home, "ext4")[0].cacheMinutes, 0, "a local disk is added live")
  eq(Roots.addRoot([], "/mnt/r", home, "fuse.rclone")[0].cacheMinutes, 60, "fuse.* counts as network")
  eq(Roots.addRoot([], "/mnt/w", home, "fuseblk")[0].cacheMinutes, 0, "fuseblk (NTFS) counts as local")
  eq(Roots.addRoot([{ path: "/mnt/a" }], "/mnt/a/", home, "").length, 1, "adding a known root changes nothing")
  eq(Roots.addRoot([], "etc", home, "").length, 0, "adding an invalid path changes nothing")
  const id = Roots.rootId("/mnt/nas")
  eq(Roots.updateRoot([{ path: "/mnt/nas" }], home, id, r => { r.enabled = false; return r })[0].enabled, false, "updateRoot changes one root")
  eq(Roots.updateRoot([{ path: "/mnt/nas" }, { path: "/mnt/b" }], home, id, () => null).map(r => r.path), ["/mnt/b"], "updateRoot removes on null")
  eq(Roots.nextCache(0, 1), 15, "cache cycles forward")
  eq(Roots.nextCache(0, -1), 1440, "cache cycles backward and wraps")
  eq([0, 15, 60, 1440].map(Roots.cacheLabel), ["Live", "Index 15 min", "Index 1 h", "Index 1 d"], "cache labels")

  eq(Roots.rootFor("/mnt/nas/a/b", roots).path, "/mnt/nas", "rootFor finds the root of a path")
  eq(Roots.rootFor("/mnt/nasty", roots), null, "a sibling with a shared prefix is not inside")
  eq(Roots.homeExcludes([{ path: "/home/u/NAS" }, { path: "/mnt/x" }, { path: "/home/u/a*b" }], home), ["/NAS", "/a\\*b"],
     "roots inside $HOME become anchored, glob-escaped fd excludes")

  const now = Date.parse("2026-09-26T12:00:00Z")
  const due = (r, at, failed) => Roots.indexDue(Object.assign({ enabled: true, cacheMinutes: 60 }, r), at, failed, now)
  assert(due({}, 0, 0), "a missing index is due")
  assert(!due({}, now - 30 * 60000, 0), "a fresh index is not due")
  assert(due({}, now - 61 * 60000, 0), "a stale index is due")
  assert(!due({}, 0, now - 60000), "a failed rebuild waits before retrying")
  assert(due({}, 0, now - 11 * 60000), "and retries after the wait")
  assert(!due({ cacheMinutes: 0 }, 0, 0), "a live root is never indexed")
  assert(!due({ enabled: false }, 0, 0), "a disabled root is not indexed")

  const st = Roots.parseStatus("r0000000a\tonline\tnfs\t1000000\tnas:/export\t1790000000\t1234\n"
    + "r0000000b\toffline\t-\t-\t-\t-\t-\nbogus line\n")
  eq(st.r0000000a, { online: true, fsType: "nfs", freeBytes: 1000000, source: "nas:/export", indexedAt: 1790000000000, indexCount: 1234 }, "status line parsed")
  eq(st.r0000000b.online, false, "offline status parsed")
  eq(Object.keys(st).length, 2, "malformed status lines are ignored")
  eq(Roots.describe({ path: "/mnt/n", cacheMinutes: 60 }, st.r0000000a, 1790000000000 + 5 * 60000),
     "/mnt/n\nnfs · nas:/export · 1.0 MB free\n1 234 paths, indexed 5 min ago", "a root is described, one fact per line")
  eq(Roots.describe({ path: "/mnt/n", cacheMinutes: 0 }, st.r0000000b), "/mnt/n\noffline", "an offline root says so")
  eq(Roots.parsePicked("/mnt/a\tcifs\0/mnt/b c\t-\0"), [{ path: "/mnt/a", fsType: "cifs" }, { path: "/mnt/b c", fsType: "" }], "picker output parsed")
}

// ------------------------------------------------------ global shortcuts --
// Keys bound to hl.dsp.global("omarchy-menu-omni:<name>") reach the shell
// without starting a process; the names are part of the user's bindings.
{
  const fs = require("fs")
  const menuSource = fs.readFileSync(path.join(root, "Menu.qml"), "utf8")
  const names = Array.from(menuSource.matchAll(/GlobalShortcut \{\s*appid: "omarchy-menu-omni"\s*name: "([\w-]+)"/g), m => m[1])
  eq(names, ["toggle", "cycle-root", "toggle-apps", "toggle-windows", "toggle-clipboard", "toggle-system", "toggle-capture",
    "toggle-toggles", "toggle-hardware", "toggle-share"], "the menu's global shortcut names")
  eq(/if \(root\.shell\) \{[\s\S]*?root\.shell\.toggle\("omarchy\.menu"[\s\S]*?Quickshell\.execDetached\(\["omarchy-menu", "toggle", route\]\)/.test(menuSource), true,
     "a shortcut falls back to omarchy-menu until the shell API is there")
}

// ---------------------------------------- index, index search, status ----
{
  const fs = require("fs"), os = require("os"), { spawnSync } = require("child_process")
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omni-roots-"))
  const share = path.join(dir, "share"), cache = path.join(dir, "cache")
  for (const d of ["Docs/.hidden", "Fotky/leto", "node_modules/pkg"]) fs.mkdirSync(path.join(share, d), { recursive: true })
  for (const f of ["Docs/Správa 2024.pdf", "Docs/notes.md", "Docs/.hidden/secret.txt", "Fotky/leto/IMG_1.JPG", "node_modules/pkg/index.js", "Docs/new\nline.txt"])
    fs.writeFileSync(path.join(share, f), "x")
  const root = { id: Roots.rootId(share), path: share }
  const run = (argv) => spawnSync(argv[0], argv.slice(1), { encoding: "utf8" })

  eq(run(Roots.indexCommand(cache, root, FileSearch.EXCLUDES)).status, 0, "an index is built")
  const idx = Roots.indexPath(cache, root.id)
  eq(fs.statSync(idx).mode & 0o777, 0o600, "the index is private")
  const search = (kinds, hidden, exts, q) => run(Roots.indexSearchCommand(kinds, hidden, exts, FileSearch.extractTerms(q), [{ root: share, index: idx }]))
    .stdout.split("\0").filter(Boolean).map(p => p.slice(share.length + 1)).sort()
  eq(search("f", true, [], "sprava"), ["Docs/Správa 2024.pdf"], "the index search is accent-insensitive")
  eq(search("f", false, [], ""), ["Docs/Správa 2024.pdf", "Docs/new\nline.txt", "Docs/notes.md", "Fotky/leto/IMG_1.JPG"],
     "hidden paths and excluded folders are left out; a newline in a name survives")
  assert(search("f", true, [], "secret").length === 1, "hidden paths are found when the filter includes them")
  eq(search("f", true, ["jpg"], ""), ["Fotky/leto/IMG_1.JPG"], "extensions filter case-insensitively")
  eq(search("d", true, [], "leto"), ["Fotky/leto/"], "folders keep their trailing slash")
  eq(search("df", true, [], "docs notes"), ["Docs/notes.md"], "every term has to match")
  eq(search("f", true, [], "a.b(").length, 0, "regex metacharacters in a query are literal")
  eq(run(Roots.indexSearchCommand("f", true, [], [], [{ root: share, index: idx + ".missing" }])).status, 0, "a missing index finds nothing")
  fs.symlinkSync(idx, path.join(cache, "link.idx"))
  eq(run(Roots.indexSearchCommand("f", true, [], [], [{ root: share, index: path.join(cache, "link.idx") }])).stdout, "", "a symlinked index is not read")

  // A cut-off record (no final NUL) is skipped rather than read as a path.
  fs.writeFileSync(idx, share + "/Docs/notes.md\0" + share + "/Docs/cut")
  eq(search("f", true, [], ""), ["Docs/notes.md"], "a truncated last record is skipped")

  eq(run(Roots.indexCommand(cache, { id: "r00000001", path: path.join(dir, "gone") }, [])).status, 4, "an unreachable root keeps its old index")
  const status = Roots.parseStatus(run(Roots.statusCommand(cache, [root, { id: "r00000001", path: path.join(dir, "gone") }])).stdout)
  assert(status[root.id].online && status[root.id].indexedAt > 0 && status[root.id].indexCount === 1, "status of a reachable, indexed root")
  eq(status.r00000001.online, false, "status of an unreachable root")
  fs.rmSync(dir, { recursive: true, force: true })
}

// -------------------------------------------------------- caret in views --
// A view draws its own caret; when it belongs there and when it is lit are the
// menu's to say (cursorStyle, cursorBlink, cursorWhenEmpty in state.json). A
// view that decides for itself has one that never blinks.
{
  const fs = require("fs")
  const Looks = require(path.join(root, "Looks.js"))
  const views = new Set(["AxisView.qml", "KonstruktView.qml"])
  for (const forms of Object.values(Looks.FORM_VIEWS))
    for (const view of Object.values(forms)) views.add(view.viewFile || view)
  for (const file of views) {
    const text = fs.readFileSync(path.join(root, file), "utf8")
    assert(/visible: [^\n]*menu\.caretWanted/.test(text), file + " shows its caret when the menu wants one")
    assert(/opacity: [^\n]*menu\.caretOn/.test(text), file + " lights its caret when the menu's is lit")
  }
}

// ---------------------------------------------------------- tab highlight --
// repeater.itemAt() is not a binding dependency; the pill has to re-read it
// whenever chips are created or destroyed, or it stays on a dead chip (the
// highlight was missing on 7 of 8 first opens after a restart).
{
  const fs = require("fs")
  const bar = fs.readFileSync(path.join(root, "TabBar.qml"), "utf8")
  eq(/readonly property Item activeChip: bar\.chipsVersion >= 0 &&/.test(bar), true, "the active chip is re-read when chips change")
  eq(/onItemAdded: bar\.chipsVersion\+\+/.test(bar) && /onItemRemoved: bar\.chipsVersion\+\+/.test(bar), true, "adding or removing a chip bumps chipsVersion")
}

// ----------------------------------------------------- roots in results ---
{
  const home = "/home/u"
  const roots = [{ id: "r1", path: "/mnt/nas", label: "NAS" }]
  const items = FileSearch.parseLines(["/mnt/nas/Photos/2024/a.jpg", "/mnt/nas/Photos/", "/mnt/nas/.cfg/x", "/home/u/b.txt"].join("\0"), null, home, roots)
  eq(items.map(i => [i.name, i.dir, i.isDir, i.rootId]), [
    ["a.jpg", "NAS › Photos/2024", false, "r1"], ["Photos", "NAS", true, "r1"], ["x", "NAS › .cfg", false, "r1"], ["b.txt", "~", false, ""]
  ], "root items carry their label, kind from the trailing slash")
  eq(items.map(i => i.isSystem), [false, false, true, false], "dotted paths inside a root rank as system, the rest as the user's")
  eq(FileSearch.filtersFor("files").map(f => f.id).indexOf("remotes"), -1, "roots are a scope, not a type filter")
  const live = FileSearch.buildRootArgv("foto", FileSearch.ALL_FILTER, true, true, ["/mnt/a", "/mnt/b"])
  assert(live.indexOf("--follow") < 0, "live roots are walked without following links")
  eq(live.slice(-4), ["--", "f[oóòõôö]t[oóòõôö]", "/mnt/a", "/mnt/b"], "live roots are the search paths")
  eq(live.filter((a, i) => live[i - 1] === "--type"), ["d", "f"], "both kinds in one live search")
  const homeArgv = FileSearch.buildArgv("x", FileSearch.ALL_FILTER, false, home, ["/NAS"])
  assert(homeArgv.join(" ").indexOf("-E /NAS") >= 0, "the $HOME search excludes roots inside it")
}

// ----------------------------------------------------------- zoxide ------
{
  const home = "/home/u"
  const z = FileSearch.parseZoxide("  35.5 /home/u/work/menuland\n  2.0 /home/u/.config/hypr\ngarbage\n 1 relative\n")
  eq(z, { "/home/u/work/menuland": 35.5, "/home/u/.config/hypr": 2 }, "zoxide scores parsed")
  const items = FileSearch.parseLines(["/home/u/aa/menuland/", "/home/u/work/menuland/", "/home/u/work/menuland/plan.md"].join("\0"), null, home)
  eq(FileSearch.rankResults(items.slice(0, 2), "menuland", 5, home, "relevance", null).map(i => i.path)[0], "/home/u/aa/menuland",
     "without zoxide equal matches keep path order")
  eq(FileSearch.rankResults(items.slice(0, 2), "menuland", 5, home, "relevance", z).map(i => i.path)[0], "/home/u/work/menuland",
     "a frecent folder wins between equal matches")
  assert(FileSearch.frecencyBonus(items[2], z) > 0 && FileSearch.frecencyBonus(items[2], z) <= 0.5, "a file in a frecent folder gets a smaller lift")
  assert(FileSearch.frecencyBonus(items[1], { "/home/u/work/menuland": 1e9 }) <= 1.5, "the lift is capped")
  const hypr = FileSearch.parseLines("/home/u/.config/hypr/\0/home/u/hyprland-notes/", true, home)
  eq(FileSearch.rankResults(hypr, "", 5, home, "relevance", z)[0].path, "/home/u/.config/hypr", "a frecent dotted folder is not demoted")
  eq(FileSearch.zoxideItems(z, "hypr", home, [], 10).map(i => i.path), ["/home/u/.config/hypr"], "zoxide folders matching the query")
  eq(FileSearch.zoxideItems(z, "", home, [], 10), [], "no zoxide folders without a query")
  const dup = FileSearch.parseLines("/home/u/.config/hypr/", true, home).concat(FileSearch.zoxideItems(z, "hypr", home, [], 10))
  eq(FileSearch.rankResults(dup, "hypr", 5, home, "relevance", z).length, 1, "a folder found twice is listed once")
}

// ---------------------------------------------------------------- windows --

// The fixture: two workspaces, the scratchpad, and the clients Hyprland
// reports that nobody can switch to.
const clientsJson = JSON.stringify([
  { address: "0xa1", class: "foot", title: "~/src", workspace: { id: 2, name: "2" }, focusHistoryID: 3, mapped: true, hidden: false },
  { address: "0xa2", class: "zen", title: "TIDAL | Login", workspace: { id: 1, name: "1" }, focusHistoryID: 1, floating: true },
  { address: "0xa3", class: "foot", title: "Claude Code", workspace: { id: 1, name: "1" }, focusHistoryID: 0 },
  { address: "0xa4", class: "spotify", title: "Spotify", workspace: { id: -98, name: "special:scratchpad" }, focusHistoryID: 5 },
  { address: "0xa5", class: "ghost", title: "tab in a group", workspace: { id: 1, name: "1" }, hidden: true },
  { address: "0xa6", class: "gone", title: "tearing down", workspace: { id: 1, name: "1" }, mapped: false },
  { address: "not-an-address", class: "evil", title: "x", workspace: { id: 1, name: "1" } },
  "junk", null
])
const openWindows = Windows.parseClients(clientsJson)
const [srcTerminal, tidalLogin, claudeTerminal, spotifyOnScratchpad] = openWindows

// A window as parseClients would produce it, for cases the fixture lacks.
function openWindow(fields) {
  return Object.assign({
    address: "0xf0", windowClass: "x", title: "t", workspaceId: 1, workspaceName: "1",
    isSpecialWorkspace: false, isFloating: false, focusRecency: 0
  }, fields)
}
const onSpecialWorkspace = (name, fields) =>
  openWindow(Object.assign({ workspaceId: -97, workspaceName: "special:" + name, isSpecialWorkspace: true }, fields))

// Parsing.
eq(openWindows.map(w => w.address), ["0xa1", "0xa2", "0xa3", "0xa4"], "hidden, unmapped and bad-address clients are dropped")
eq(tidalLogin, {
  address: "0xa2", windowClass: "zen", title: "TIDAL | Login", workspaceId: 1, workspaceName: "1",
  isSpecialWorkspace: false, isFloating: true, focusRecency: 1
}, "a client becomes an open window")
eq(spotifyOnScratchpad.isSpecialWorkspace, true, "negative ids and special: names are special workspaces")
eq(Windows.parseClients(JSON.stringify([{ address: "0xa7", class: "x", title: "t", workspace: { id: 1, name: "1" } }]))[0].focusRecency,
   Windows.MAX_WINDOWS, "a window without focus history sorts last")
eq(Windows.parseClients("{not json"), [], "malformed client JSON is an empty list")
eq(Windows.parseClients('{"a":1}'), [], "a non-array client list is an empty list")
eq(Windows.parseClients(JSON.stringify([{ address: "0xa8", class: "x".repeat(5000), title: "t", workspace: {} }]))[0].windowClass.length,
   256, "long strings are cut to their bound")

// Workspaces.
eq(Windows.workspaceLabel(spotifyOnScratchpad), "Scratchpad", "the scratchpad has a name")
eq(Windows.workspaceLabel(onSpecialWorkspace("music")), "music (special)", "other special workspaces are marked")
eq(Windows.workspaceLabel(openWindow({ workspaceName: "not-special:x" })), "not-special:x", "special: only counts as a prefix")
eq(Windows.workspaceTrail(srcTerminal), "ws 2", "regular workspaces trail as ws N")
eq(Windows.workspaceTrail(spotifyOnScratchpad), "scratch", "the scratchpad trails as scratch")
eq(Windows.workspaceTrail(onSpecialWorkspace("music")), "music", "other special workspaces trail by name")

// Rows and their order.
const appForClass = windowClass => windowClass === "zen" ? { id: "zen-browser", name: "Zen Browser", icon: "zen" } : null
const rowTargets = (query, windows) => Windows.windowRows(windows || openWindows, query, appForClass).map(row => row.target)
const allRows = Windows.windowRows(openWindows, "", appForClass)
const tidalRow = allRows[1]

eq(rowTargets(""), ["0xa3", "0xa2", "0xa1", "0xa4"], "grouped by workspace, most recent first, scratchpad last")
eq(rowTargets("", [onSpecialWorkspace("zzz", { address: "0xz" }), onSpecialWorkspace("aaa", { address: "0xa" }), openWindow({ address: "0x1" })]),
   ["0x1", "0xa", "0xz"], "special workspaces follow the regular ones, by name")
eq(allRows.every(row => row.kind === "window"), true, "window rows have their own kind")
eq(tidalRow.detail, "Zen Browser · floating", "detail names the app and floating; the workspace is the trail")
eq(tidalRow.trailText, "ws 1", "the trail names the workspace")
eq([tidalRow.appIcon, tidalRow.icon], ["zen", ""], "a matched desktop entry supplies the icon")
eq([allRows[0].appIcon, allRows[0].icon], ["", "󰖯"], "an unmatched class falls back to a glyph")
eq([allRows[3].detail, allRows[3].trailText], ["spotify", "scratch"], "scratchpad windows say so in the trail")
eq(Windows.windowRows([onSpecialWorkspace("music")], "", null)[0].detail, "x · music (special)", "other special workspaces are named in the detail")
eq(Windows.windowRows(Windows.parseClients(JSON.stringify([{ address: "0xc1", class: "chrome-musicforprogramming.net__-Default", title: "mfp", workspace: { id: 3, name: "3" } }])), "", null)[0].detail,
   "musicforprogramming.net", "an unmatched web app is named by its host")

// Searching.
eq(rowTargets("tidal"), ["0xa2"], "the query matches the title")
eq(rowTargets("zen"), ["0xa2"], "the query matches the app name")
eq(rowTargets("scratch"), ["0xa4"], "the query matches the workspace")
eq(rowTargets("foot claude"), ["0xa3"], "every word has to match")
eq(rowTargets("nothing-here"), [], "no match, no rows")
const { MatchRank } = Windows
eq([
  Windows.matchRank(claudeTerminal, "Foot", "cla"),
  Windows.matchRank(claudeTerminal, "Foot", "code"),
  Windows.matchRank(claudeTerminal, "Foot", "ws 1"),
  Windows.matchRank(claudeTerminal, "Foot", "vim")
], [MatchRank.PREFIX, MatchRank.SUBSTRING, MatchRank.OTHER_FIELD, MatchRank.NO_MATCH], "match ranks: prefix, substring, other field, none")
eq(rowTargets("code", [
  openWindow({ address: "0x1", title: "Claude Code", workspaceId: 1 }),
  openWindow({ address: "0x2", title: "Code editor", workspaceId: 2 })
]), ["0x2", "0x1"], "with a query, a better match beats a lower workspace")

// Web apps.
eq(Windows.webappHost("chrome-musicforprogramming.net__-Default"), "musicforprogramming.net", "a web app class gives its host")
eq(Windows.webappHost("chrome-app.hey.com__calendar-Default"), "app.hey.com", "the path after the host is ignored")
eq(Windows.webappHost("foot"), "", "an ordinary class is not a web app")
eq(Windows.webappNameKeys("chrome-musicforprogramming.net__-Default"), ["musicforprogramming"], "host keys drop the TLD")
eq(Windows.webappNameKeys("chrome-app.hey.com__-Default"), ["apphey", "hey"], "uninformative labels are skipped")
eq(Windows.webappNameKeys("chrome-web.whatsapp.com__-Default"), ["webwhatsapp", "whatsapp"], "whatsapp matches by its label")
eq(Windows.webappNameKeys("foot"), [], "an ordinary class has no web app keys")
eq(Windows.normalizeName("Music For Programming"), "musicforprogramming", "names normalize for matching")

// Running applications.
const appIdByClass = { foot: "foot", zen: "zen-browser" }
const windowsByAppId = Windows.windowsByAppId(openWindows, windowClass => appIdByClass[windowClass] || "")
eq(Array.from(windowsByAppId.keys()).sort(), ["foot", "zen-browser"], "only windows with a desktop entry mark an app")
eq(windowsByAppId.get("foot"), ["0xa3", "0xa1"], "an app's windows are most recently focused first")
eq(windowsByAppId.get("zen-browser"), ["0xa2"], "each app keeps its own windows")
eq(Windows.windowsByAppId(null, null).size, 0, "no windows, nothing running")
eq(Windows.windowsByAppId([openWindow({ windowClass: "__proto__" })], () => "__proto__").get("__proto__"), ["0xf0"],
   "any string is a safe app id")
eq([Windows.runningLabel(0), Windows.runningLabel(1), Windows.runningLabel(3)], ["", "running", "3 windows"], "running labels")

// Focusing.
const focusArgv = Windows.focusCommand("0xa2")
eq([focusArgv[0], focusArgv[1], focusArgv[3], focusArgv[4]], ["bash", "-c", "omarchy-menu-focus", "0xa2"], "the address travels as an argument")
eq(focusArgv[2].includes("0xa2"), false, "the address is never part of the script")
eq(Windows.focusCommand("0xa2; rm -rf ~"), null, "anything but an address is refused")
eq(Windows.focusCommand(""), null, "an empty address is refused")

// A controller method named like a built-in Item property (focus, visible,
// enabled, ...) is shadowed by the property, and calling it throws.
{
  const fs = require("fs")
  const controllerSource = fs.readFileSync(path.join(root, "WindowsController.qml"), "utf8")
  const itemProperties = ["focus", "visible", "enabled", "opacity", "state", "clip", "children", "data", "parent", "x", "y", "width", "height", "z"]
  const methodNames = Array.from(controllerSource.matchAll(/^\s*function (\w+)\(/gm), match => match[1])
  eq(methodNames.filter(name => itemProperties.includes(name)), [], "WindowsController methods do not shadow Item properties")
}

// Node parses object rest/spread ({ ...rest }, ES2018) but Quickshell's
// engine does not, and one syntax error unloads the whole module -- so a
// test run here would pass while the plugin failed to load.
{
  const fs = require("fs")
  // `{ ...a }` or `{ x, ...rest }`; array spread (`[a, ...b]`) is fine.
  const objectSpread = /\{\s*\.\.\.\w|,\s*\.\.\.\w+\s*\}/
  for (const file of ["Windows.js", "WindowsController.qml"]) {
    const source = fs.readFileSync(path.join(root, file), "utf8").replace(/^\s*\/\/.*$/gm, "")
    eq(objectSpread.test(source), false, file + " has no object rest/spread")
  }
}

// The window list is read the first time something in an open shows it,
// not on every open.
{
  const fs = require("fs")
  const tracker = fs.readFileSync(path.join(root, "WindowsController.qml"), "utf8")
  const onOpened = (tracker.match(/function onOpenedChanged\(\) \{[\s\S]*?\n    \}/) || [""])[0]
  eq(/refresh\(\)/.test(onOpened), false, "opening the menu does not read the window list")
  eq(/onWindowsNeededChanged[\s\S]*?tracker\.refresh\(\)/.test(tracker), true, "the window list is read once something shows it")
  eq(/tracker\.openWindows = \[\]/.test(onOpened) && /tracker\.windowsByAppId = new Map\(\)/.test(onOpened), true,
     "closing the menu drops the window list instead of keeping it stale")
}

// ------------------------------------------------- model draft editing --
{
  const ed = Settings.editModelDraft
  eq(ed("hai", "", "k", false), "haik", "a typed character is appended")
  eq(ed("x", "", "a b;$(rm)", false), "xabrm", "characters a model name cannot hold are dropped")
  eq(ed("gpt-6/luna", "", ":@._-", false), "gpt-6/luna:@._-", "the model punctuation is kept")
  eq(ed("haiku", "backspace", "", false), "haik", "Backspace removes one character")
  eq(ed("haiku", "backspace", "", true), "", "Ctrl+Backspace clears")
  eq(ed("haiku", "clear", "", true), "", "Ctrl+U clears")
  eq(ed("haiku", "", "v", true), "haiku", "a Ctrl chord (Ctrl+V) types nothing and pastes nothing")
  eq(ed("a".repeat(127), "", "bcd", false).length, Settings.MODEL_MAX, "the draft stops at the model name limit")
  assert(Settings.MODEL_PATTERN.test(ed("", "", "openai-codex/gpt-6-luna", false)), "a typed model name passes the save check")
}

// --------------------------------------------------------- clipboard tab --
{
  // Plumbing: a tab with its own route, never a section of All.
  assert(Tabs.isTab("clipboard"), "clipboard is a tab")
  eq(Tabs.tabForRoute("clipboard"), { tab: "clipboard", menu: "root" }, "the clipboard route opens Clipboard")
  assert(Tabs.DEFAULT_ALL_SECTIONS.indexOf("clipboard") < 0, "All has no Clipboard section")
  eq(Tabs.orderSections(["clipboard", "apps"]).map(s => s.id), Tabs.DEFAULT_ALL_SECTIONS,
     "allSections cannot bring Clipboard into All")
  eq(Tabs.normalizeSectionsOff(["clipboard"]), [], "allSectionsOff ignores clipboard")
  eq(Tabs.sectionHeader("clipboard"), "", "clipboard rows get no All header")
  assert(Settings.OPEN_TABS.indexOf("clipboard") >= 0, "openTab may name clipboard")
  const fs = require("fs")
  const menuSource = fs.readFileSync(path.join(root, "Menu.qml"), "utf8")
  assert(/function inAll\(id\) \{\s*return Tabs\.DEFAULT_ALL_SECTIONS\.indexOf\(id\) >= 0 &&/.test(menuSource),
         "inAll only answers for All's own sections")
  assert(/tabRoute\.tab === "clipboard"\) entry = null/.test(menuSource),
         "the clipboard route wins over a menu entry of that name")
  const controller = fs.readFileSync(path.join(root, "ClipboardController.qml"), "utf8")
  assert(controller.indexOf("Settings.readFileCommand(clip.historyPath, Clipboard.MAX_HISTORY_BYTES, 5)") >= 0,
         "the history is read through the guarded reader")
  assert(!/wl-paste|Quickshell\.clipboard|setText|FileView/.test(controller), "the controller never reads the clipboard nor writes")

  const dir = "/home/u/.local/state/omarchy/clipboard-images/"
  const png = dir + "a.png"
  const history = JSON.stringify([
    { type: "text", text: "  \n\n  hello   world \t again\nsecond line" },
    "bare string",
    { type: "image", path: png, mime: "image/png", capturedAt: "Monday 10:00" },
    { type: "text", text: "   " },
    { type: "image", path: dir + "../../../.ssh/id_ed25519", mime: "image/png" },
    { type: "image", path: dir + "x/./y.png", mime: "image/png" },
    { type: "image", path: "relative.png", mime: "image/png" },
    { type: "image", path: "/tmp/clipboard-images/a.png", mime: "image/png" },
    { type: "image", path: dir, mime: "image/png" },
    { type: "image", path: dir + "b.png", mime: "text/html" },
    { type: "image", path: dir + "b.png", mime: "image/png; rm -rf" },
    { type: "image", path: dir + "b.png", mime: "IMAGE/PNG" },
    { type: "image", path: dir + "b.png" },
    { type: "text", text: 42 },
    { type: "file", text: "x" },
    null, 7, ["nested"],
    { type: "text", text: "Café crème\nline" },
    { type: "image", path: dir + "c.svg+xml", mime: "image/svg+xml", capturedAt: 5 },
    { type: "image", path: dir + "sub/d.png", mime: "image/png" }
  ])
  const entries = Clipboard.parseHistory(history, dir)
  eq(entries.map(e => e.index), [0, 1, 2, 18, 19], "valid entries keep their history index, the rest are dropped")
  eq(entries.map(e => e.type), ["text", "text", "image", "text", "image"], "entry types")
  eq(Clipboard.parseHistory("not json", dir), [], "malformed history is empty")
  eq(Clipboard.parseHistory('{"type":"text"}', dir), [], "a non-array history is empty")
  eq(Clipboard.parseHistory("", dir), [], "an empty history file is empty")
  eq(Clipboard.parseHistory(JSON.stringify([{ type: "image", path: png, mime: "image/png" }]), ""), [],
     "no image is trusted without the image folder")
  eq(Clipboard.parseHistory(JSON.stringify(Array(2000).fill("x")), dir).length, Clipboard.MAX_ENTRIES, "entries are capped")
  assert(!Clipboard.isSafeImagePath(dir + "a\u0000.png", dir), "a NUL in an image path is refused")
  assert(!Clipboard.isSafeImagePath(dir + "a//b.png", dir), "an empty path segment is refused")
  // Only the image folder and one file name, as Omarchy's capture script writes them.
  const sha = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
  for (const name of [sha + ".png", sha + ".jpg", sha + ".svg+xml", sha + ".vnd.microsoft.icon", "a", "A-b_c.d+e"])
    assert(Clipboard.isSafeImagePath(dir + name, dir), "an image file name: " + name)
  for (const name of ["sub/a.png", "a.png/", "./a.png", "../a.png", ".", "..", "x/../a.png", "x/./a.png",
                      ".hidden.png", "-rf.png", "+a.png", "_a.png", "a b.png", "a\tb.png", "a\nb.png", "a\\b.png",
                      "a:b.png", "a;b.png", "a$b.png", "a*.png", "café.png", "a\u202e.png", "a".repeat(256), ""])
    assert(!Clipboard.isSafeImagePath(dir + name, dir), "not an image file name: " + JSON.stringify(name))
  assert(Clipboard.isSafeImagePath(dir + "a".repeat(255), dir), "a 255-byte name is the longest")
  assert(!Clipboard.isSafeImagePath("/home/u/.local/state/omarchy/clipboard-imagesX/a.png", dir), "a sibling folder is refused")
  assert(!Clipboard.isSafeImagePath(dir.slice(0, -1), dir), "the folder itself is refused")
  assert(Clipboard.isImageMime("image/vnd.microsoft.icon") && !Clipboard.isImageMime("image/"), "image mime shape")

  const rows = Clipboard.clipboardRows(entries, "")
  eq(rows[0].label, "hello world again", "label is the first non-empty line, whitespace collapsed")
  eq(rows[0].detail, "4 lines · 39 chars", "text detail counts lines and characters")
  eq(rows[0].target, "0", "the row carries only the history index")
  eq(rows[0].kind, "clipboard", "clipboard row kind")
  eq(rows[1].disabled, false, "a bare string can be acted on")
  eq(rows[2].label, "Image from Monday 10:00", "image label")
  eq(rows[2].detail, "Image · image/png · Monday 10:00", "image detail")
  eq(rows[4].detail, "Image · image/svg+xml", "a non-string capture time is dropped")
  assert(rows.every(r => r.path === ""), "no row shows an image path")
  const roleSet = JSON.stringify(Object.keys(rows[0]).sort())
  assert(rows.every(r => JSON.stringify(Object.keys(r).sort()) === roleSet), "every row has the same roles")
  assert(Object.keys(Windows.windowRows([{ address: "0x1", windowClass: "a", title: "t", workspaceId: 1,
    workspaceName: "1", isSpecialWorkspace: false, isFloating: false, focusRecency: 0 }], "", () => null)[0]).sort()
    .every(role => role in rows[0]), "clipboard rows carry every role a window row does")

  const hostile = Clipboard.parseHistory(JSON.stringify([
    { type: "text", text: "\u202eevil\u0007\u0000 <img src=http://x>" },
    { type: "text", text: "x".repeat(100000) },
    { type: "text", text: "a\u2028b" }
  ]), dir)
  const hostileRows = Clipboard.clipboardRows(hostile, "").map(r => MenuModel.sanitizeRow(r))
  assert(!/[\u0000-\u001f\u202e]/.test(hostileRows[0].label), "control and bidi characters never reach a label")
  eq(hostileRows[1].label.length, Clipboard.LABEL_LENGTH, "a huge entry's label is cut")
  assert(hostileRows[1].label.endsWith("…"), "a cut label says so")
  eq(hostileRows[1].detail, "1 line · 100000 chars", "a huge entry's detail")
  eq(hostileRows[2].label, "a", "a Unicode line separator ends the first line")
  eq(Clipboard.textLabel("\n\n\t\n"), "", "a label of only whitespace is empty")

  eq(Clipboard.clipboardRows(entries, "CAFE").map(r => r.target), ["18"], "search ignores case and accents")
  eq(Clipboard.clipboardRows(entries, "second hello").map(r => r.target), ["0"], "every word, anywhere in the full text")
  eq(Clipboard.clipboardRows(entries, "png").map(r => r.target), ["2"], "images match on their mime")
  eq(Clipboard.clipboardRows(entries, "nothing like it"), [], "no match")
  const long = Clipboard.parseHistory(JSON.stringify([{ type: "text", text: "a".repeat(20000) + " needle" }]), dir)
  eq(Clipboard.clipboardRows(long, "needle").length, 1, "search reaches past the label")

  assert(Clipboard.isHistoryIndex(0) && Clipboard.isHistoryIndex("12"), "history index")
  for (const bad of [-1, 1.5, "1.5", "-1", "--copy-only", "", " 1", "1e3", NaN, Infinity, null, undefined, {}, [], "99999999999999999999"])
    assert(!Clipboard.isHistoryIndex(bad), "not a history index: " + JSON.stringify(bad))
  eq(Clipboard.entryAt(entries, "2").path, png, "entryAt finds by history index")
  eq(Clipboard.entryAt(entries, "3"), null, "entryAt misses a dropped index")
  eq(Clipboard.entryAt(entries, "--help"), null, "entryAt refuses a non-index")

  const bin = "/usr/share/omarchy/bin"
  const links = "/home/u/.local/state/omarchy-menu-omni/clipboard-images/"
  const privatePng = links + "a.png"
  const verified = { [png]: privatePng }
  const action = (entry, operation) => Clipboard.actionFor(entry, bin, operation, verified)
  const paste = action(entries[0], "paste")
  eq(paste.command.slice(0, 6), ["timeout", "-k", "1", "10", "bash", "-c"], "bounded text paste")
  eq(paste.input, entries[0].text, "paste sends the original whitespace and text on stdin")
  assert(paste.command.every(arg => !arg.includes(entries[0].text)), "text stays off the command line")
  eq(action(entries[1], "copy"),
     { command: ["timeout", "-k", "1", "10", "wl-copy"], input: entries[1].text }, "copy legacy text")
  // Images are acted on only from Omni's private reference, never the history's path.
  const imagePaste = action(entries[2], "paste").command
  eq(imagePaste.slice(0, 6), ["timeout", "-k", "1", "10", "bash", "-c"], "bounded image paste")
  eq(imagePaste.slice(7), ["omni-paste", "app", "image/png", privatePng, Clipboard.IMAGE_COPY_PROGRAM],
     "image paste passes mode, mime, private file and the copy program as arguments")
  eq(action(entries[2], "paste").input, undefined, "image paste has no stdin")
  eq(action(entries[2], "copy").command,
     ["timeout", "-k", "1", "10", "perl", "-e", Clipboard.IMAGE_COPY_PROGRAM, "--", "image/png", privatePng],
     "copy the checked image from its private file")
  eq(action(entries[2], "open").command, ["omasnap", "--notify", privatePng], "open the checked image's private file")
  for (const operation of ["paste", "copy", "open"]) {
    assert(action(entries[2], operation).command.indexOf(png) < 0, operation + " never uses the history's path")
    assert(action(entries[2], operation).command.join("\n").indexOf("omarchy-clipboard-paste-file") < 0,
           operation + " does not reopen the path through Omarchy's helper")
  }
  eq(Clipboard.actionFor(entries[2], bin, "open", {}), null, "unverified images cannot be opened")
  eq(Clipboard.actionFor(entries[2], bin, "copy", { [png]: true }), null, "a verified flag without a private file is refused")
  eq(Clipboard.actionFor(entries[2], bin, "copy", { [png]: "a.png" }), null, "a relative private file is refused")
  eq(Clipboard.actionFor(entries[2], bin, "copy", { [png]: links + "b.png" }), null, "another image's private file is refused")
  eq(Clipboard.actionFor(entries[2], bin, "copy", { [png]: links + "a.png\u0000" }), null, "a NUL in a private file is refused")
  eq(action(entries[1], "open").input, entries[1].text, "open legacy text from the snapshot")
  eq(action({ type: "text", text: "Link: https://example.com/a" }, "open"),
     { command: [bin + "/omarchy-launch-browser", "https://example.com/a"] }, "open an HTTP(S) link")
  eq(action({ type: "text", text: "example.com/a" }, "open").command[1],
     "https://example.com/a", "open bare domain with HTTPS")
  assert(action({ type: "text", text: "file:///tmp/example" }, "open").edit, "other schemes open as plain text")
  const updated = Clipboard.parseHistory(JSON.stringify(["newer entry", entries[0].text]), dir)
  assert(updated[0].text !== paste.input, "new clipboard history can reuse the visible entry's index")
  eq(action(Clipboard.entryAt(entries, rows[0].target), "copy").input,
     entries[0].text, "a reused disk index cannot replace the visible snapshot entry")
  eq(action(null, "paste"), null, "no entry, no command")
  eq(action(entries[0], "other"), null, "unknown action, no command")
  eq(action({ type: "image", path: png, mime: "--help" }, "paste"), null,
     "a forged mime is refused")
  // Paste target: only a fixed token reaches the command.
  const modeAction = (entry, mode) => Clipboard.actionFor(entry, bin, "paste", verified, mode)
  eq(modeAction(entries[0], "terminal").command.slice(-2), ["omni-paste", "terminal"], "terminal text paste")
  eq(modeAction(entries[2], "terminal").command.slice(-5, -1), ["omni-paste", "terminal", "image/png", privatePng],
     "terminal image paste")
  eq(modeAction(entries[0], "kitty; rm -rf ~").command.slice(-1), ["app"], "an unknown mode is app")
  eq(modeAction(entries[0], undefined).command.slice(-1), ["app"], "no mode is app")
  assert(!Clipboard.actionFor(entries[0], bin, "copy", verified, "terminal").command.includes("terminal"), "copy ignores the mode")
  eq(Clipboard.activeWindowCommand(), ["bash", "-c", "timeout -k 1 2 hyprctl -j activewindow | head -c 65536"],
     "active window read is bounded")
  const win = (props) => JSON.stringify(Object.assign({ address: "0x1", class: "firefox", tags: [] }, props))
  eq(Clipboard.pasteModeFor(win({})), "app", "a browser is an app")
  eq(Clipboard.pasteModeFor(win({ tags: ["terminal*"] })), "terminal", "Hyprland's dynamic terminal tag")
  eq(Clipboard.pasteModeFor(win({ class: "org.omarchy.btop", tags: ["terminal"] })), "terminal", "a static terminal tag")
  eq(Clipboard.pasteModeFor(win({ tags: ["terminally-ill*", "xterminal"] })), "app", "only the exact tag counts")
  for (const cls of ["Alacritty", "kitty", "foot", "footclient", "com.mitchellh.ghostty", "org.wezfurlong.wezterm",
                     "org.kde.konsole", "org.gnome.Terminal", "org.gnome.Ptyxis", "herdr"]) {
    eq(Clipboard.pasteModeFor(win({ class: cls })), "terminal", "terminal class " + cls)
  }
  eq(Clipboard.pasteModeFor(win({ class: "kitty-ish" })), "app", "a class is matched whole")
  eq(Clipboard.pasteModeFor(win({ class: "constructor" })), "app", "prototype names are not terminals")
  eq(Clipboard.pasteModeFor(win({ class: ["kitty"] })), "app", "a non-string class is ignored")
  eq(Clipboard.pasteModeFor(win({ tags: "terminal" })), "app", "a non-array tags field is ignored")
  eq(Clipboard.pasteModeFor("{}"), "app", "no active window is an app")
  eq(Clipboard.pasteModeFor("[]"), "app", "a non-object is an app")
  eq(Clipboard.pasteModeFor("{\"class\": \"kit"), "app", "cut-off output is an app")
  eq(Clipboard.pasteModeFor(win({ class: "kitty", title: "x".repeat(70000) })), "app", "output at the cap is an app")
  eq(Clipboard.pasteModeFor(null), "app", "no output is an app")
  assert(Clipboard.TERMINAL_CLASSES.every(c => c === c.toLowerCase()), "the allow-list is lower case")

  eq(Clipboard.helpersCheckCommand(bin), ["timeout", "-k", "1", "2", "test",
     "-x", bin + "/omarchy-clipboard-paste-file"], "helper check")

  // Run the real action commands without touching the desktop or clipboard.
  const { spawnSync } = require("child_process")
  const temp = fs.mkdtempSync(path.join(require("os").tmpdir(), "omni-clipboard-test-"))
  try {
    fs.writeFileSync(path.join(temp, "wl-copy"), '#!/bin/sh\ncat > "$TMPDIR/copied"\n', { mode: 0o700 })
    fs.writeFileSync(path.join(temp, "wtype"), '#!/bin/sh\nprintf "%s\\n" "$@" > "$TMPDIR/keys"\n', { mode: 0o700 })
    const run = ({ command, input }) => spawnSync(command[0], command.slice(1), {
      input, encoding: "utf8", env: { ...process.env, PATH: temp + ":" + process.env.PATH, TMPDIR: temp }, timeout: 8000
    })
    const text = "--copy-only\nCafé\n" + "x".repeat(140000) + "\n\n"
    const entry = { type: "text", text }
    eq(run(action(entry, "copy")).status, 0, "text copy succeeds")
    eq(fs.readFileSync(path.join(temp, "copied"), "utf8") === text, true, "copy preserves large text verbatim")
    assert(!fs.existsSync(path.join(temp, "keys")), "copy does not inject keys")
    eq(run(paste).status, 0, "snapshot paste succeeds")
    eq(fs.readFileSync(path.join(temp, "copied"), "utf8"), paste.input, "paste copies the selected text")
    eq(fs.readFileSync(path.join(temp, "keys"), "utf8"), "-M\nshift\n-k\nInsert\n-m\nshift\n", "paste sends Shift+Insert")
    fs.unlinkSync(path.join(temp, "keys"))
    const termPaste = Clipboard.actionFor(entry, bin, "paste", verified, "terminal")
    eq(run(termPaste).status, 0, "terminal paste succeeds")
    eq(fs.readFileSync(path.join(temp, "keys"), "utf8"), "-M\nctrl\n-M\nshift\n-k\nv\n-m\nshift\n-m\nctrl\n",
       "terminal paste sends Ctrl+Shift+V")
    fs.unlinkSync(path.join(temp, "keys"))
    // An image goes to wl-copy from its private file, opened and checked by
    // IMAGE_COPY_PROGRAM, with its mime type.
    const picture = path.join(temp, "a b$(x).png")
    fs.writeFileSync(picture, "\x89PNG fake")
    fs.writeFileSync(path.join(temp, "wl-copy"), '#!/bin/sh\nprintf "%s\\n" "$@" > "$TMPDIR/args"\ncat > "$TMPDIR/copied"\n',
                     { mode: 0o700 })
    const imageEntry = { type: "image", path: "/nowhere/a b$(x).png", mime: "image/png" }
    const imageFiles = { [imageEntry.path]: picture }
    for (const [mode, keys] of [["app", "-M\nshift\n-k\nInsert\n-m\nshift\n"],
                                ["terminal", "-M\nctrl\n-M\nshift\n-k\nv\n-m\nshift\n-m\nctrl\n"]]) {
      eq(run(Clipboard.actionFor(imageEntry, bin, "paste", imageFiles, mode)).status, 0, mode + " image paste succeeds")
      eq(fs.readFileSync(path.join(temp, "args"), "utf8"), "--type\nimage/png\n", mode + " image paste copies with its mime")
      eq(fs.readFileSync(path.join(temp, "copied"), "utf8"), "\x89PNG fake", mode + " image paste copies the file")
      eq(fs.readFileSync(path.join(temp, "keys"), "utf8"), keys, mode + " image paste key")
      fs.unlinkSync(path.join(temp, "keys"))
    }
    fs.unlinkSync(path.join(temp, "copied"))
    eq(run(Clipboard.actionFor(imageEntry, bin, "copy", imageFiles)).status, 0, "image copy succeeds")
    eq(fs.readFileSync(path.join(temp, "copied"), "utf8"), "\x89PNG fake", "image copy hands the checked file to wl-copy")
    assert(!fs.existsSync(path.join(temp, "keys")), "image copy does not inject keys")
    // A symlink, a FIFO, an empty or a group-writable file in the private file's place is refused, and nothing is pasted.
    const swapped = path.join(temp, "swapped")
    fs.mkdirSync(swapped)
    const swappedEntry = { type: "image", path: "/nowhere/b.png", mime: "image/png" }
    const swappedFiles = { [swappedEntry.path]: path.join(swapped, "b.png") }
    fs.symlinkSync(picture, path.join(swapped, "b.png"))
    fs.unlinkSync(path.join(temp, "copied"))
    eq(run(Clipboard.actionFor(swappedEntry, bin, "paste", swappedFiles, "app")).status, 1, "a symlinked private file is refused")
    eq(run(Clipboard.actionFor(swappedEntry, bin, "copy", swappedFiles)).status, 1, "a symlinked private file is not copied")
    assert(!fs.existsSync(path.join(temp, "copied")) && !fs.existsSync(path.join(temp, "keys")),
           "a symlinked private file reaches neither wl-copy nor the paste key")
    fs.unlinkSync(path.join(swapped, "b.png"))
    spawnSync("mkfifo", [path.join(swapped, "b.png")])
    const fifoRun = run(Clipboard.actionFor(swappedEntry, bin, "copy", swappedFiles))
    eq([fifoRun.status, fifoRun.signal], [1, null], "a FIFO private file is refused at once")
    fs.unlinkSync(path.join(swapped, "b.png"))
    fs.writeFileSync(path.join(swapped, "b.png"), "")
    eq(run(Clipboard.actionFor(swappedEntry, bin, "copy", swappedFiles)).status, 1, "an empty private file is refused")
    fs.writeFileSync(path.join(swapped, "b.png"), "PNG")
    fs.chmodSync(path.join(swapped, "b.png"), 0o660)
    eq(run(Clipboard.actionFor(swappedEntry, bin, "copy", swappedFiles)).status, 1, "a private file others may write to is refused")
    assert(!fs.existsSync(path.join(temp, "copied")), "nothing refused reaches wl-copy")
    fs.unlinkSync(picture)
    eq(run(Clipboard.actionFor(imageEntry, bin, "paste", imageFiles, "app")).status, 1, "a vanished image fails")
    assert(!fs.existsSync(path.join(temp, "keys")), "a vanished image sends no keys")
    fs.writeFileSync(path.join(temp, "wl-copy"), "#!/bin/sh\nexit 1\n")
    eq(run(paste).status, 1, "copy failure stops paste")
    assert(!fs.existsSync(path.join(temp, "keys")), "copy failure sends no keys")
    const edit = run(action(entry, "open"))
    eq(edit.status, 0, "opening plain text prepares an editor file")
    eq(path.dirname(edit.stdout), temp, "editor file stays in the temp directory")
    eq(fs.statSync(edit.stdout).mode & 0o777, 0o600, "editor file is private")
    eq(fs.readFileSync(edit.stdout, "utf8") === text, true, "editor file preserves the selected text")
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }

  // Image previews: one bounded helper per read checks the files and makes
  // the private references that thumbnails and actions use.
  const state = "/home/u/.local/state"
  const svg = dir + "c.svg+xml"
  eq(Clipboard.imageDirFor(state), dir, "Omarchy's image folder")
  eq(Clipboard.linkDirFor(state), links, "Omni's private folder")
  const linkCommand = Clipboard.imageLinkCommand(state, entries)
  eq(linkCommand.slice(0, 8), ["timeout", "-k", "1", "10", "perl", "-e", Clipboard.IMAGE_LINK_PROGRAM, "--"],
     "one bounded perl helper, values as argv")
  eq(linkCommand.slice(8), [state, String(Clipboard.MAX_IMAGE_BYTES), String(Clipboard.MAX_COPY_BYTES), "a.png", "c.svg+xml"],
     "the state home, the limits, then each image's file name")
  eq(Clipboard.imageLinkCommand(state, [entries[2], entries[2]]).slice(11), ["a.png"], "a file is asked about once")
  eq(Clipboard.imageLinkCommand(state, entries.filter(e => e.type === "text")).slice(11), [],
     "with no image the helper still runs, to empty the private folder")
  eq(Clipboard.imageLinkCommand(state, [{ type: "image", path: dir + "sub/x.png", mime: "image/png" },
                                        { type: "image", path: "/etc/passwd", mime: "image/png" },
                                        { type: "image", path: dir + "../x.png", mime: "image/png" },
                                        { type: "image", path: "/tmp/clipboard-images/a.png", mime: "image/png" }]).slice(11), [],
     "only a file name directly in the image folder is passed on")
  for (const bad of ["", "relative/state", "/a\u0000b", null, undefined, 7, "/" + "a".repeat(1100)])
    eq(Clipboard.imageLinkCommand(bad, entries), null, "no helper without a usable state home: " + JSON.stringify(bad))
  const many = Array.from({ length: 600 }, (_, i) => ({ type: "image", path: dir + "p" + i + ".png", mime: "image/png" }))
  eq(Clipboard.imageLinkCommand(state, many).length - 11, Clipboard.MAX_ENTRIES, "at most MAX_ENTRIES names")
  assert(/splice\(@names, 500\) if @names > 500;/.test(Clipboard.IMAGE_LINK_PROGRAM), "the helper caps the names itself")
  for (const program of [Clipboard.IMAGE_LINK_PROGRAM, Clipboard.IMAGE_COPY_PROGRAM])
    assert(!/\bsystem\b|`|\bqx\b|\bopen\s*\(|\$ENV/.test(program), "no shell, no plain open, no environment in a helper")
  assert(/O_NOFOLLOW \| O_NONBLOCK/.test(Clipboard.IMAGE_LINK_PROGRAM) && /O_NOFOLLOW \| O_NONBLOCK/.test(Clipboard.IMAGE_COPY_PROGRAM),
         "both helpers open files without following a symlink or blocking")
  assert(/exec\('wl-copy', '--type', \$mime\)/.test(Clipboard.IMAGE_COPY_PROGRAM), "wl-copy is started from a list, not a shell")

  // Its output: "name\tsize\tmtime\0" for each verified file, nothing else.
  const big = Clipboard.MAX_IMAGE_BYTES
  const linkOut = ["a.png\t1234\t1700000000", "c.svg+xml\t20\t1700000100"].join("\u0000") + "\u0000"
  eq(Clipboard.imageFiles(linkOut, entries, links), { [png]: privatePng, [svg]: links + "c.svg+xml" },
     "each verified image maps to its private file")
  eq(Clipboard.imageTimes(linkOut, entries), { [png]: 1700000000, [svg]: 1700000100 }, "image copy time from the helper's mtime")
  eq(Clipboard.imageFiles("a.png\t" + (big + 1) + "\t1700000000\u0000", entries, links), {}, "a file over the cap is not drawn")
  eq(Clipboard.imageFiles("a.png\t" + big + "\t1700000000\u0000", entries, links), { [png]: privatePng }, "a file at the cap is")
  eq(Clipboard.imageFiles("a.png\t0\t1700000000\u0000", entries, links), {}, "an empty file is not drawn")
  eq(Clipboard.imageFiles("a.png\t10\t1700000000\u0000", entries, links, 5), {}, "the cap can be given")
  eq(Clipboard.imageFiles("passwd\t10\t1\u0000x.png\t10\t1\u0000", entries, links), {}, "a name nobody asked about is ignored")
  eq(Clipboard.imageFiles("constructor\t10\t1\u0000hasOwnProperty\t10\t1\u0000", entries, links), {},
     "an Object property name finds no entry")
  eq(Clipboard.imageFiles("a.png\t10\t1700000000", entries, links), {}, "an unfinished record is ignored")
  for (const bad of ["../a.png\t10\t1", "/x/a.png\t10\t1", "a.png\t-1\t1", "a.png\t10", "a.png\t10\t1\textra", "a.png\t1e3\t1",
                     "a.png\t10\t" + "9".repeat(16), ".a.png\t10\t1", "a.png \t10\t1", "\t10\t1", "81a4\t10\t1\t" + png])
    eq(Clipboard.imageFiles(bad + "\u0000", entries, links), {}, "a malformed record is ignored: " + JSON.stringify(bad))
  eq(Clipboard.imageFiles(linkOut, entries, "relative/"), {}, "no files without an absolute private folder")
  eq(Clipboard.imageFiles(linkOut, entries, links.slice(0, -1)), {}, "the private folder ends in /")
  eq(Clipboard.imageFiles(null, entries, links), {}, "no output, no previews")
  eq(Clipboard.imageTimes("a.png\t10\t0\u0000", entries), {}, "no copy time without an mtime")
  const now = 1700000000 * 1000
  eq(Clipboard.ageText(1700000000 - 30, now), "just now", "seconds ago")
  eq(Clipboard.ageText(1700000000 - 300, now), "5 min ago", "minutes ago")
  eq(Clipboard.ageText(1700000000 - 7200, now), "2 h ago", "hours ago")
  eq(Clipboard.ageText(1700000000 - 3 * 86400, now), "3 d ago", "days ago")
  assert(/^\d{1,2} [A-Z][a-z]{2} \d{4} \d\d:\d\d$/.test(Clipboard.ageText(1700000000 - 30 * 86400, now)), "older: date and time")
  const copiedAt = Math.floor(Date.now() / 1000) - 7200
  const hhmm = s => { const d = new Date(s * 1000); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0") }
  const capturedAs = at => entries.map(e => e.path === png ? Object.assign({}, e, { capturedAt: at }) : e)
  const detailFor = at => Clipboard.clipboardRows(capturedAs(at), "png", verified, "all", { [png]: copiedAt })[0].detail
  eq(detailFor("Monday " + hhmm(copiedAt)), "Image · image/png · 2 h ago", "an image row says when it was copied")
  eq(detailFor("pondelok " + hhmm(copiedAt + 60)), "Image · image/png · 2 h ago", "a capture a minute after the write still agrees")
  eq(detailFor(undefined), "Image · image/png · 2 h ago", "no capturedAt, the mtime is the copy time")
  eq(detailFor("Monday " + hhmm(copiedAt + 3 * 3600)), "Image · image/png",
     "a re-copied image (capturedAt after the file's mtime) shows no age")
  const lateNight = new Date(2026, 10, 29, 23, 59, 30).getTime() / 1000
  assert(Clipboard.mtimeIsCaptureTime("Monday 00:00", lateNight), "the minute either way wraps at midnight")
  assert(!Clipboard.mtimeIsCaptureTime("Monday 00:02", lateNight), "two minutes apart disagree")
  assert(Clipboard.mtimeIsCaptureTime("now", lateNight) && Clipboard.mtimeIsCaptureTime(5, lateNight),
         "a capturedAt without a time cannot disagree")
  eq(Clipboard.imageSource("/a b/x#1?.png"), "file:///a%20b/x%231%3F.png", "an image URL encodes every segment")
  eq(Clipboard.imageSource("relative.png"), "", "a relative path has no URL")

  eq(rows.map(r => r.imagePath), ["", "", "", "", ""], "no thumbnail before the files are checked")
  const shown = Clipboard.clipboardRows(entries, "", { [png]: privatePng, [dir + "x.png"]: links + "x.png" })
  eq(shown.map(r => r.imagePath), ["", "", privatePng, "", ""],
     "a checked image row carries its private file, every other row \"\"")
  eq(shown.map(r => r.disabled), [false, false, false, false, true], "unverified images stay listed but cannot be acted on")
  eq(Clipboard.clipboardRows(entries, "", { [png]: true }).map(r => r.imagePath), ["", "", "", "", ""],
     "a flag is not a private file: no thumbnail")
  eq(Clipboard.clipboardRows(entries, "", { [png]: links + "b.png" })[2].imagePath, "", "another image's private file is not drawn")
  assert(shown.every(r => JSON.stringify(Object.keys(r).sort()) === roleSet), "image rows keep the same roles")
  eq(MenuModel.displayRow({}, [], {}, { id: "x", kind: "action", label: "X" }, "", 0, "").imagePath, "",
     "menu rows declare the imagePath role")
  assert("imagePath" in Windows.windowRows([{ address: "0x1", windowClass: "a", title: "t", workspaceId: 1,
    workspaceName: "1", isSpecialWorkspace: false, isFloating: false, focusRecency: 0 }], "", () => null)[0],
    "window rows declare the imagePath role")
  eq((menuSource.match(/imagePath: ""/g) || []).length, 3, "query and dmenu rows declare the imagePath role")
  assert(/rowHeightForDetail\(row\.detail, row\.kind, row\.imagePath\)/.test(menuSource),
         "the fitted list height counts image rows as tall")
  const resultRow = fs.readFileSync(path.join(root, "ResultRow.qml"), "utf8")
  assert(/rowHeightForDetail\(row\.detail, row\.kind, row\.imagePath\)/.test(resultRow), "a row is as tall as the list counts it")
  assert(/asynchronous: true/.test(resultRow) && /cache: false/.test(resultRow) && /Math\.min\(256,/.test(resultRow),
         "thumbnails decode off the UI thread, uncached, capped in size")
  assert(controller.indexOf("Clipboard.imageLinkCommand(clip.stateHome, clip.entries)") >= 0
         && controller.indexOf("Clipboard.imageFiles(imageLinkOut.text") >= 0, "thumbnails wait for the helper")
  assert(/if \(status === "ready" && clip\.checkImages\(\)\)/.test(controller) && /if \(clip\.historyStatus === "missing"\) clip\.checkImages\(\)/.test(controller),
         "the helper also runs, with no names, when there is no history, so old links go")
  assert(/linkDir: Clipboard\.linkDirFor\(clip\.stateHome\)/.test(controller)
         && /imageDir: Clipboard\.imageDirFor\(clip\.stateHome\)/.test(controller), "both folders come from one state home")
  assert(!/\bstat\b.*--printf|previewable/.test(controller), "no stat of the history's paths is left")
  const clipThumb = fs.readFileSync(path.join(root, "ClipThumb.qml"), "utf8")
  assert(/source: box\.path\.length > 0 \? Clipboard\.imageSource\(box\.path\)/.test(clipThumb)
         && /source: row\.showsThumb \? Clipboard\.imageSource\(row\.imagePath\)/.test(resultRow),
         "thumbnails draw only the row's imagePath, the private file")
  for (const look of ["MalaRow.qml", "WayfinderRow.qml"])
    assert(/path: row\.showsThumb \? row\.imagePath : ""/.test(fs.readFileSync(path.join(root, look), "utf8")),
           look + " hands its thumbnail the row's imagePath")
}

// ------------------------------------------- clipboard image references --
// The real helpers in throwaway trees: only a regular file the user owns,
// within the size cap, is reported, through a private hard link (a copy
// across file systems) that thumbnails and actions then use.
{
  const fs = require("fs"), os = require("os"), { spawnSync } = require("child_process")
  const run = (argv, env) => spawnSync(argv[0], argv.slice(1), { encoding: "utf8", timeout: 15000, env: env || process.env })
  const helper = (state, max, budget, names) =>
    run(["perl", "-e", Clipboard.IMAGE_LINK_PROGRAM, "--", state, String(max), String(budget)].concat(names))
  const records = r => r.stdout.split("\u0000").filter(record => record !== "")
  const image = (state, name) => ({ type: "image", path: Clipboard.imageDirFor(state) + name, mime: "image/png" })
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "omni-clip-links-"))
  // Omarchy's layout: $STATE/omarchy/clipboard-images.
  const tree = name => {
    const state = path.join(temp, name)
    fs.mkdirSync(Clipboard.imageDirFor(state), { recursive: true })
    return state
  }
  let elsewhere = ""
  try {
    const state = tree("state")
    const src = Clipboard.imageDirFor(state), links = Clipboard.linkDirFor(state)
    fs.writeFileSync(src + "a.png", "PNG one")
    fs.utimesSync(src + "a.png", 1600000000, 1600000000)
    fs.writeFileSync(path.join(temp, "secret"), "not an image")
    fs.symlinkSync(path.join(temp, "secret"), src + "link.png")
    spawnSync("mkfifo", [src + "fifo.png"])
    fs.writeFileSync(src + "big.png", Buffer.alloc(Clipboard.MAX_IMAGE_BYTES + 1))
    fs.writeFileSync(src + "empty.png", "")
    fs.writeFileSync(src + "shared.png", "PNG shared", { mode: 0o620 })
    fs.chmodSync(src + "shared.png", 0o620)
    fs.mkdirSync(src + "dir.png")
    const entries = ["a.png", "link.png", "fifo.png", "big.png", "empty.png", "shared.png", "dir.png", "gone.png"]
      .map(n => image(state, n))
    const started = Date.now()
    const first = run(Clipboard.imageLinkCommand(state, entries))
    eq([first.status, first.signal], [0, null], "the helper finishes")
    assert(Date.now() - started < 10000, "a FIFO does not stall the helper")
    eq(records(first), ["a.png\t7\t1600000000"],
       "only the regular file is reported (not a symlink, FIFO, file over 16 MiB, empty or group-writable file, " +
       "folder or missing file)")
    const source = fs.statSync(src + "a.png"), linked = fs.lstatSync(links + "a.png")
    assert(linked.isFile() && linked.ino === source.ino && linked.dev === source.dev, "a private hard link to the file checked")
    eq(fs.readdirSync(links), ["a.png"], "nothing else is in the private folder")
    eq(fs.statSync(links).mode & 0o777, 0o700, "the private folder is 0700")
    eq(fs.statSync(path.join(state, "omarchy-menu-omni")).mode & 0o777, 0o700, "a new state folder is 0700")
    const files = Clipboard.imageFiles(first.stdout, entries, links)
    eq(files, { [src + "a.png"]: links + "a.png" }, "the menu gets the private file")
    eq(Clipboard.imageTimes(first.stdout, entries), { [src + "a.png"]: 1600000000 }, "the copy time is the file's mtime")
    const rows = Clipboard.clipboardRows(entries, "", files)
    eq(rows.map(r => r.imagePath), [links + "a.png", "", "", "", "", "", "", ""], "only the checked image gets a thumbnail")
    eq(rows.map(r => r.disabled), [false, true, true, true, true, true, true, true], "the others cannot be acted on")

    // Copy and paste hand wl-copy the private file's own descriptor.
    const bin = path.join(temp, "bin")
    fs.mkdirSync(bin)
    fs.writeFileSync(path.join(bin, "wl-copy"), '#!/bin/sh\nprintf "%s\\n" "$@" > "$TMPDIR/args"\ncat > "$TMPDIR/copied"\n', { mode: 0o700 })
    fs.writeFileSync(path.join(bin, "wtype"), '#!/bin/sh\nprintf "%s\\n" "$@" > "$TMPDIR/keys"\n', { mode: 0o700 })
    const env = Object.assign({}, process.env, { PATH: bin + ":" + process.env.PATH, TMPDIR: temp })
    const act = operation => run(Clipboard.actionFor(entries[0], bin, operation, files, "terminal").command, env)
    eq(act("copy").status, 0, "copying the checked image succeeds")
    eq([fs.readFileSync(path.join(temp, "args"), "utf8"), fs.readFileSync(path.join(temp, "copied"), "utf8")],
       ["--type\nimage/png\n", "PNG one"], "wl-copy gets the image and its mime type")
    assert(!fs.existsSync(path.join(temp, "keys")), "copying sends no key")
    eq(act("paste").status, 0, "pasting the checked image succeeds")
    eq(fs.readFileSync(path.join(temp, "keys"), "utf8"), "-M\nctrl\n-M\nshift\n-k\nv\n-m\nshift\n-m\nctrl\n",
       "and sends the terminal paste key after it")
    fs.unlinkSync(path.join(temp, "keys"))
    fs.unlinkSync(path.join(temp, "copied"))
    fs.unlinkSync(links + "a.png")
    fs.symlinkSync(path.join(temp, "secret"), links + "a.png")
    eq(act("paste").status, 1, "a symlink in the private file's place is refused")
    assert(!fs.existsSync(path.join(temp, "copied")) && !fs.existsSync(path.join(temp, "keys")),
           "and reaches neither wl-copy nor the paste key")

    // The next read: a matching link is kept, a stale entry is removed, a
    // fresh temporary file (another run's) is left alone.
    fs.unlinkSync(links + "a.png")
    eq(records(run(Clipboard.imageLinkCommand(state, entries))), ["a.png\t7\t1600000000"], "the next read links it again")
    const kept = fs.lstatSync(links + "a.png").ino
    fs.writeFileSync(links + "stale.png", "old")
    fs.writeFileSync(links + ".new.1.1", "")
    eq(records(run(Clipboard.imageLinkCommand(state, entries))), ["a.png\t7\t1600000000"], "the same answer on every read")
    eq(fs.lstatSync(links + "a.png").ino, kept, "a matching private link is kept")
    assert(!fs.existsSync(links + "stale.png"), "a private entry no longer in the history is removed")
    assert(fs.existsSync(links + ".new.1.1"), "a fresh temporary file is left for its run")
    fs.unlinkSync(links + ".new.1.1")
    eq(records(helper(state, 7, 0, ["a.png", "a.png"])), ["a.png\t7\t1600000000"], "a name given twice is reported once; a link costs no copy budget")
    eq(records(helper(state, 6, 0, ["a.png"])), [], "a byte over the cap is refused")
    assert(!fs.existsSync(links + "a.png"), "and its private link is removed")
    const hostile = helper(state, 100, 100, ["../omarchy/clipboard-images/a.png", "/etc/passwd", ".a.png", "a.png/", "-x", "a b.png"])
    eq([hostile.status, hostile.stdout], [0, ""], "the helper checks the names itself")

    // A file swapped for a symlink after it was linked: refused, and the old link goes.
    eq(records(run(Clipboard.imageLinkCommand(state, entries))).length, 1, "linked again")
    fs.renameSync(src + "a.png", path.join(temp, "a-moved.png"))
    fs.symlinkSync(path.join(temp, "a-moved.png"), src + "a.png")
    eq(records(run(Clipboard.imageLinkCommand(state, entries))), [], "a source swapped for a symlink is refused")
    assert(!fs.existsSync(links + "a.png"), "and the earlier private link is removed")
    fs.unlinkSync(src + "a.png")
    fs.renameSync(path.join(temp, "a-moved.png"), src + "a.png")

    // Unsafe folders: nothing is reported.
    fs.chmodSync(links, 0o750)
    eq([helper(state, 100, 0, ["a.png"]).stdout, fs.existsSync(links + "a.png")], ["", false],
       "a private folder others may enter is refused")
    fs.chmodSync(links, 0o700)
    fs.chmodSync(path.join(state, "omarchy-menu-omni"), 0o770)
    eq(helper(state, 100, 0, ["a.png"]).stdout, "", "a state folder others may write to is refused")
    fs.chmodSync(path.join(state, "omarchy-menu-omni"), 0o700)
    fs.renameSync(links, path.join(temp, "decoy"))
    fs.symlinkSync(path.join(temp, "decoy"), links.slice(0, -1))
    const decoy = helper(state, 100, 0, ["a.png"])
    eq([decoy.status, decoy.stdout, fs.readdirSync(path.join(temp, "decoy"))], [1, "", []],
       "a symlinked private folder is refused and left untouched")
    fs.unlinkSync(links.slice(0, -1))
    const state2 = path.join(temp, "state2")
    fs.mkdirSync(path.join(state2, "omarchy"), { recursive: true })
    fs.symlinkSync(src, path.join(state2, "omarchy", "clipboard-images"))
    fs.mkdirSync(Clipboard.linkDirFor(state2), { recursive: true, mode: 0o700 })
    fs.writeFileSync(Clipboard.linkDirFor(state2) + "a.png", "earlier")
    const viaLink = run(Clipboard.imageLinkCommand(state2, [image(state2, "a.png")]))
    eq([viaLink.status, viaLink.stdout], [1, ""], "a symlinked clipboard-images folder reports nothing")
    eq(fs.readdirSync(Clipboard.linkDirFor(state2)), [], "and empties the private folder")
    const state3 = path.join(temp, "state3")
    fs.mkdirSync(state3)
    fs.symlinkSync(path.join(state, "omarchy"), path.join(state3, "omarchy"))
    const viaParent = run(Clipboard.imageLinkCommand(state3, [image(state3, "a.png")]))
    eq([viaParent.status, viaParent.stdout], [1, ""], "a symlinked omarchy folder reports nothing")
    assert(!fs.existsSync(path.join(state3, "omarchy-menu-omni")), "and makes no private folder")

    // Across file systems no hard link can be made: the checked bytes are copied.
    const here = fs.statSync(temp).dev
    const otherRoot = [process.env.XDG_RUNTIME_DIR, "/dev/shm", "/var/tmp"].find(dir => {
      try {
        return !!dir && fs.statSync(dir).isDirectory() && fs.statSync(dir).dev !== here
      } catch (error) {
        return false
      }
    })
    if (!otherRoot) {
      console.log("SKIP copy fallback: no second file system next to " + os.tmpdir())
    } else {
      elsewhere = fs.mkdtempSync(path.join(otherRoot, "omni-clip-links-"))
      const state4 = tree("state4")
      const src4 = Clipboard.imageDirFor(state4), links4 = Clipboard.linkDirFor(state4)
      fs.writeFileSync(src4 + "b.png", "PNG copy")
      fs.utimesSync(src4 + "b.png", 1600000000, 1600000500)
      fs.symlinkSync(path.join(temp, "secret"), src4 + "s.png")
      fs.symlinkSync(elsewhere, path.join(state4, "omarchy-menu-omni"))
      const entries4 = [image(state4, "b.png"), image(state4, "s.png")]
      const copied = run(Clipboard.imageLinkCommand(state4, entries4))
      eq(records(copied), ["b.png\t8\t1600000500"], "a file on another file system is reported through a copy")
      eq(fs.readdirSync(links4), ["b.png"], "a symlink is not copied either")
      const copy = fs.lstatSync(links4 + "b.png")
      assert(copy.isFile() && copy.dev !== fs.statSync(src4 + "b.png").dev && copy.nlink === 1, "a private copy, not a link")
      eq([copy.mode & 0o777, Math.floor(copy.mtimeMs / 1000)], [0o600, 1600000500], "the copy is 0600 with the source's mtime")
      eq(fs.readFileSync(links4 + "b.png", "utf8"), "PNG copy", "the copy has the checked bytes")
      eq(records(run(Clipboard.imageLinkCommand(state4, entries4))), ["b.png\t8\t1600000500"], "the next read")
      eq(fs.lstatSync(links4 + "b.png").ino, copy.ino, "reuses a copy of the same size and mtime")
      fs.unlinkSync(links4 + "b.png")
      const tight = helper(state4, 100, 7, ["b.png"])
      eq([tight.status, tight.stdout, fs.readdirSync(links4)], [0, "", []], "no copy past the run's copy budget, no partial file")
      const copyFiles = Clipboard.imageFiles(copied.stdout, entries4, links4)
      eq(records(run(Clipboard.imageLinkCommand(state4, entries4))).length, 1, "copied again")
      eq(run(Clipboard.actionFor(entries4[0], bin, "copy", copyFiles).command, env).status, 0, "a private copy can be copied")
      eq(fs.readFileSync(path.join(temp, "copied"), "utf8"), "PNG copy", "from its own bytes")
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
    if (elsewhere) fs.rmSync(elsewhere, { recursive: true, force: true })
  }
}

// ---------------------------------------------------- clipboard filters --
{
  const fs = require("fs")
  const dir = "/home/u/.local/state/omarchy/clipboard-images/"
  const png = dir + "a.png"
  const kindOf = text => Clipboard.parseHistory(JSON.stringify([text]), dir)[0].kind

  eq(Clipboard.FILTERS.map(f => f.label), ["All Types", "Text", "Images", "Files", "Links", "Colors"],
     "filters match omacast's set")
  eq(Clipboard.filterAt(99).id, "all", "an out-of-range filter index is All")
  eq(Clipboard.filterIndex("colors"), 5, "filter ids map to their index")
  eq(Clipboard.filterIndex("constructor"), -1, "unknown filter ids are refused")

  // Files
  eq(kindOf("/etc/hosts"), "file", "an absolute path is a file")
  eq(kindOf("/home/u/a b.txt\n/tmp/x\n"), "file", "several paths, one per line, with a trailing newline")
  eq(kindOf("# comment\r\nfile:///home/u/x.png\r\nfile://localhost/tmp/y"), "file", "a text/uri-list")
  eq(Clipboard.fileCount("/a\n\n/b\nfile:///c"), 3, "paths are counted")
  eq(kindOf("/etc/hosts\nhello"), "text", "mixed lines are text")
  eq(kindOf("// a comment"), "text", "a // comment is not a path")
  eq(kindOf("/* block */"), "text", "a /* comment is not a path")
  eq(kindOf("relative/path"), "text", "a relative path is text")
  eq(kindOf("file://host/share"), "text", "a remote file URI is text")
  eq(kindOf("/a\tb"), "text", "a tab in a path line is text")
  eq(kindOf("/a\u0000b"), "text", "a NUL in a path line is text")
  eq(kindOf("# just a comment"), "text", "comments alone are not a file list")
  eq(Clipboard.fileCount(Array(1001).fill("/a").join("\n")), 0, "too many lines are not scanned as files")
  eq(Clipboard.fileCount("/" + "a".repeat(70000)), 0, "a huge text is not scanned as files")

  // Links
  eq(kindOf("https://example.com/a?b=c#d"), "link", "a whole URL is a link")
  eq(kindOf("  http://example.com  \n"), "link", "surrounding whitespace is trimmed")
  eq(kindOf("example.com/path"), "link", "a bare domain is a link")
  eq(kindOf("see https://example.com"), "text", "a sentence with a URL is text")
  eq(kindOf("https://a.com https://b.com"), "text", "two URLs are text")
  eq(kindOf("javascript:alert(1)"), "text", "other schemes are not links")
  eq(kindOf("ftp://example.com"), "text", "ftp is not a link")
  eq(kindOf("<a href=\"https://x.com\">x</a>"), "text", "markup is text")
  eq(kindOf("https://" + "a".repeat(9000) + ".com"), "text", "an overlong URL is text")
  eq(Clipboard.linkHost("https://user:pw@Example.COM:8080/x"), "example.com:8080", "the host drops credentials")
  eq(Clipboard.linkHost("https://[::1]:80/"), "[::1]:80", "an IPv6 host")
  eq(Clipboard.linkHost("https://exa<b>mple.com/"), "", "a host with markup is dropped")
  eq(Clipboard.wholeLink("example.com"), "https://example.com", "a bare domain gets https")

  // Colors: Qt "#AARRGGBB"
  eq(Clipboard.colorSwatch("#fff"), "#ffffffff", "#rgb")
  eq(Clipboard.colorSwatch("#f008"), "#88ff0000", "#rgba")
  eq(Clipboard.colorSwatch("#1E90FF"), "#ff1e90ff", "#rrggbb")
  eq(Clipboard.colorSwatch("#ff000080"), "#80ff0000", "#rrggbbaa puts alpha first for Qt")
  eq(Clipboard.colorSwatch("rgb(255, 0, 0)"), "#ffff0000", "rgb() with commas")
  eq(Clipboard.colorSwatch("rgba(0, 0, 255, 0.5)"), "#800000ff", "rgba() with alpha")
  eq(Clipboard.colorSwatch("rgb(0 128 255 / 50%)"), "#800080ff", "rgb() space syntax")
  eq(Clipboard.colorSwatch("rgb(100%, 0%, 0%)"), "#ffff0000", "rgb() percentages")
  eq(Clipboard.colorSwatch("rgb(300, -5, 0)"), "#ffff0000", "channels are clamped")
  eq(Clipboard.colorSwatch("hsl(120, 100%, 50%)"), "#ff00ff00", "hsl()")
  eq(Clipboard.colorSwatch("hsla(240deg 100% 50% / 0.25)"), "#400000ff", "hsla() space syntax with deg")
  eq(Clipboard.colorSwatch("hsl(0, 0%, 50%)"), "#ff808080", "grey hsl()")
  for (const bad of ["#ggg", "#12345", "fff", "rgb(1,2)", "rgb(1,2,3,4,5)", "rgb(a,b,c)", "rgb(1,2,3", "red",
                     "rgb(1%,2,3) x", "url(#fff)", "rgb(1 2 3 / 4 / 5)", "hsl(10%, 20%, 30%)", "rgb(,,)",
                     "#fff\n#000", "rgb(" + "1,".repeat(40) + "1)", "rgb(1e3, 0, 0)"]) {
    eq(Clipboard.colorSwatch(bad), "", "not a colour: " + JSON.stringify(bad))
  }
  eq(kindOf(" #ABCDEF "), "color", "a hex colour entry")
  eq(kindOf("color: #fff;"), "text", "CSS around a colour is text")
  assert(Clipboard.isSwatch("#ff00ff00") && !Clipboard.isSwatch("#fff") && !Clipboard.isSwatch("red")
         && !Clipboard.isSwatch("#ff00ff00; x") && !Clipboard.isSwatch(null), "only the swatch shape passes")

  // Text and hostile inputs
  eq(kindOf("hello world"), "text", "plain text")
  eq(kindOf("<b>#fff</b>"), "text", "markup around a colour is text")
  eq(kindOf("x".repeat(200000)), "text", "huge text is text")
  eq(kindOf("‮/etc/passwd"), "text", "a bidi override before a path is text")

  const history = ["hello", "/etc/hosts\n/tmp/x", "https://example.com/a", "#336699",
                   { type: "image", path: png, mime: "image/png", capturedAt: "now" }, "rgb(1,2,3)", "example.com"]
  const entries = Clipboard.parseHistory(JSON.stringify(history), dir)
  const ids = filter => Clipboard.clipboardRows(entries, "", {}, filter).map(r => r.target)
  eq(ids("all"), ["0", "1", "2", "3", "4", "5", "6"], "All Types shows everything")
  eq(ids(undefined), ids("all"), "no filter is All Types")
  eq(ids("bogus"), ids("all"), "an unknown filter is All Types")
  eq(ids("text"), ["0"], "Text leaves out files, links and colours")
  eq(ids("images"), ["4"], "Images")
  eq(ids("files"), ["1"], "Files")
  eq(ids("links"), ["2", "6"], "Links")
  eq(ids("colors"), ["3", "5"], "Colors")
  eq(Clipboard.clipboardRows(entries, "example", {}, "links").map(r => r.target), ["2", "6"], "the query and filter combine")
  eq(Clipboard.clipboardRows(entries, "hosts", {}, "links"), [], "a filtered-out match is hidden")

  const rows = Clipboard.clipboardRows(entries, "", {}, "all")
  eq(rows.map(r => r.detail.split(" · ")[0]), ["1 line", "2 files", "Link", "Color", "Image", "Color", "Link"], "details per kind")
  eq(rows[2].detail, "Link · example.com", "link rows show the host")
  eq(rows.map(r => r.swatch), ["", "", "", "#ff336699", "", "#ff010203", ""], "only colour rows carry a swatch")
  eq(new Set(rows.map(r => r.icon)).size, 5, "each kind has its own icon")
  const roleSet = JSON.stringify(Object.keys(rows[0]).sort())
  assert(rows.every(r => JSON.stringify(Object.keys(r).sort()) === roleSet), "filtered rows keep the same roles")
  eq(Clipboard.emptyFilterText(entries, "all"), "", "All has no filter empty state")
  eq(Clipboard.emptyFilterText(entries, "images"), "", "no empty state when the type is present")
  eq(Clipboard.emptyFilterText(entries.filter(e => e.type !== "image"), "images"), "No images in clipboard history",
     "empty state names the type")
  eq(Clipboard.emptyFilterText([], "text"), "No text in clipboard history", "empty text state")

  // The swatch role reaches every row builder, and the delegate checks it again.
  eq(MenuModel.displayRow({}, [], {}, { id: "x", kind: "action", label: "X" }, "", 0, "").swatch, "",
     "menu rows declare the swatch role")
  assert("swatch" in Windows.windowRows([{ address: "0x1", windowClass: "a", title: "t", workspaceId: 1,
    workspaceName: "1", isSpecialWorkspace: false, isFloating: false, focusRecency: 0 }], "", () => null)[0],
    "window rows declare the swatch role")
  const menuSource = fs.readFileSync(path.join(root, "Menu.qml"), "utf8")
  const resultRow = fs.readFileSync(path.join(root, "ResultRow.qml"), "utf8")
  const controller = fs.readFileSync(path.join(root, "ClipboardController.qml"), "utf8")
  eq((menuSource.match(/swatch: ""/g) || []).length, 3, "query and dmenu rows declare the swatch role")
  assert(/showsSwatch: .*Clipboard\.isSwatch\(row\.swatch\)/.test(resultRow), "the delegate validates the swatch")
  assert(!/Qt\.color\(/.test(resultRow), "no Qt.color on clipboard text")
  assert(/activeTab === "clipboard" && root\.tabsActive && event\.modifiers === Qt\.ControlModifier\s*&& event\.key === Qt\.Key_F/
         .test(menuSource), "Ctrl+F cycles the clipboard filter")
  assert(/clipboardCtl\.filterIndex = 0/.test(menuSource), "the filter resets on open")
  const fileBarSource = fs.readFileSync(path.join(root, "FileBar.qml"), "utf8")
  assert(/bar\.clip\.setFilter\(id\)/.test(fileBarSource), "a chip picks the filter")
  assert(/clipboardSearch: clipboardCtl/.test(menuSource), "every look's FileBar reaches the clipboard filter")
  assert(/Key_Question/.test(menuSource) && !/event\.text === "\?" && !root\.filterText/.test(menuSource),
         "the key sheet is on Ctrl+?, not a plain ?")
  // The full footer (the looks also have a short one, which says ^F).
  const fullFooter = menuSource.slice(menuSource.indexOf("function fullFooterHints"))
  assert(/Ctrl\+F " \+ t\("keys\.type"\)/.test(fullFooter.match(/activeTab === "clipboard"\)\s*return [^\n]*/)[0]), "footer mentions Ctrl+F")
  assert(/clipboardRows\(clip\.entries, query, clip\.imageFiles, clip\.filter\.id, clip\.imageTimes, clip\.menu\.strings\)/.test(controller), "rows use the filter")
  assert(controller.indexOf("Clipboard.activeWindowCommand()") >= 0
         && /clip\.imageFiles, clip\.pasteMode\)/.test(controller)
         && /Clipboard\.pasteModeFor\(activeWindowOut\.text/.test(controller), "paste follows the window under the launcher")
}

// ------------------------------------------------------- System shortcuts --

{
  const lua = (modmask, key, description) => ({ modmask, key, description, dispatcher: "__lua", submap: "" })
  const lock = lua(68, "L", "Lock system")
  const print = lua(0, "PRINT", "Screenshot")
  const alternatePrint = lua(76, "SUPER + CTRL + ALT + C", "Screenshot")
  const capture = lua(68, "C", "Capture menu")
  const exec = { modmask: 72, key: "F8", dispatcher: "exec", arg: "omarchy-system-lock" }
  const hints = list => SystemShortcuts.parseBindings(JSON.stringify(list))
  const lockHint = bindings => SystemShortcuts.hintFor(bindings, "system.lock", "action", "omarchy-system-lock")
  const screenshotHint = bindings => SystemShortcuts.hintFor(bindings, "trigger.capture.screenshot", "action", "omarchy-capture-screenshot")

  eq(lockHint(hints([lock])), "Super+Ctrl+L", "known active Lua chord")
  eq(lockHint(hints([lock, exec])), "Super+Alt+F8", "an exact exec match beats the stock inference")
  eq(lockHint(hints([lock, { ...lock, dispatcher: "exec", arg: "other" }])), "", "conflicting global chord is not shown")
  eq(lockHint(hints([{ ...lock, submap: "resize" }])), "", "submap-only binding is not a global hint")
  eq(lockHint(hints([{ ...lock, description: "Different action" }])), "", "a reused stock chord needs the matching description")
  eq(lockHint(hints([{ ...lock, key: "F7" }])), "", "an opaque Lua command on a different chord is not guessed")
  eq(lockHint(SystemShortcuts.parseBindings("[invalid")), "", "invalid JSON silently omits hints")
  eq(lockHint(SystemShortcuts.parseBindings(JSON.stringify(Array(2001).fill(lock)))), "", "excessive binding lists are ignored")
  eq(screenshotHint(hints([alternatePrint, print])), "Print", "use the preferred stock chord when both are active")
  eq(screenshotHint(hints([alternatePrint])), "Super+Ctrl+Alt+C", "fall back to the alternate active stock chord")
  eq(SystemShortcuts.hintFor(hints([capture]), "trigger.capture", "menu", ""), "Super+Ctrl+C", "known submenu route")
  eq(SystemShortcuts.hintFor(hints([lock]), "system.lock", "action", "custom-lock"), "", "replaced actions do not inherit hints")
  eq(SystemShortcuts.hintFor(hints([lock]), "constructor", "action", "omarchy-system-lock"), "", "lookups use own stock entries only")
  eq(SystemShortcuts.bindingChord({ modmask: 0, key: "<img>" }), "", "untrusted markup is not a key")
  eq(SystemShortcuts.capLabel("Super+Ctrl+L"), "super+ctrl+l", "a hint reads as its chord, in lowercase")
  eq(SystemShortcuts.capLabel("Print"), "print", "a named key too")
  eq(SystemShortcuts.capLabel(""), "", "no chord, no cap")
  eq(SystemShortcuts.hintFor(SystemShortcuts.parseBindings(JSON.stringify([
    { modmask: 64, key: "ESCAPE", description: "System (Omni menu)", dispatcher: "__lua", locked: false },
    { modmask: 64, key: "ESCAPE", description: "Display off when locked", dispatcher: "__lua", locked: true }])),
    "system", "menu", ""), "Super+Esc", "a lock-screen bind does not hide the desktop's")
}

// ---------------------------------------------------- percent and work time --

{
  const P = q => { const r = MenuModel.evaluatePercent(q); return r && [r.label, r.copy] }
  eq(P("$30 + 20%"), ["$36", "36"], "add a percent, money symbol kept on the label only")
  eq(P("30 + 20%"), ["36", "36"], "add a percent")
  eq(P("30+20%"), ["36", "36"], "no spaces")
  eq(P("50 - 10%"), ["45", "45"], "subtract a percent")
  eq(P("20% off 50"), ["40", "40"], "percent off")
  eq(P("20 % OFF $50"), ["$40", "40"], "case and spacing, symbol on the base")
  eq(P("20% of 50"), ["10", "10"], "percent of")
  eq(P("15% on 80"), ["92", "92"], "percent on")
  eq(P("50 as a % of 200"), ["25%", "25%"], "as a % of")
  eq(P("50 as % of 200"), ["25%", "25%"], "as % of")
  eq(P("50 is what % of 200"), ["25%", "25%"], "is what % of")
  eq(P("50 is what percent of 200"), ["25%", "25%"], "is what percent of")
  eq(P("/ 20% off 50 ="), ["40", "40"], "command slash and trailing =")
  eq(P("2,5% of 200"), ["5", "5"], "decimal comma")
  eq(P("1,000 + 5%"), null, "ambiguous thousands comma is refused")
  eq(P("5 as a % of 0"), null, "no share of zero")
  eq(P("20% off"), null, "missing base")
  eq(P("20%"), null, "bare percent")
  eq(MenuModel.evaluateMath("50 % 3"), "2", "% between numbers is still modulo")
  eq(MenuModel.evaluateMath("30 + 20%"), "", "the calculator leaves percentages alone")
  eq(MenuModel.evaluatePercent("30 + 20%").detail, "20% of 30 is 6", "percent detail")

  const W = q => { const r = MenuModel.evaluateWorkTime(q); return r && r.label }
  eq(W("40 hours in work days"), "5 work days", "hours to work days")
  eq(W("3 work weeks in hours"), "120 hours", "work weeks to hours")
  eq(W("2.5 work days in hours"), "20 hours", "decimal work days")
  eq(W("2,5 workdays to h"), "20 hours", "comma decimal and short spellings")
  eq(W("120 hours in work weeks"), "3 work weeks", "hours to work weeks")
  eq(W("10 wd in ww"), "2 work weeks", "work days to work weeks")
  eq(W("8 h in work days"), "1 work day", "singular")
  eq(W("40 hours in days"), null, "calendar days are a unit conversion")
  eq(W("40 hours in hours"), null, "no work unit")
  eq(W("2 work days in work days"), null, "same unit")
  eq(MenuModel.evaluateWorkTime("3 work weeks in hours").copy, "120", "copies the number")
  eq(MenuModel.parseUnitQuery("40 hours in work days"), null, "units do not claim work days")
  eq(MenuModel.parseCurrencyQuery("40 hours in work days"), null, "currency does not claim work days")
}

// ------------------------------------------------------------ answer forms --

{
  const F = q => { const f = MenuModel.answerFormFields(q); return f && [f.kind, f.fields.map(x => q.slice(x.start, x.end) + ":" + x.kind)] }
  eq(F("100 eur to usd"), ["currency", ["100:number", "eur:currency", "usd:currency"]], "currency form")
  eq(F("  /  100   EUR   to  usd  = "), ["currency", ["100:number", "EUR:currency", "usd:currency"]], "extra spaces, slash and =")
  eq(F("$120 to eur"), ["currency", ["$:currency", "120:number", "eur:currency"]], "symbol before the amount")
  eq(F("usd 100 to eur"), ["currency", ["usd:currency", "100:number", "eur:currency"]], "code before the amount")
  eq(F("eur to usd"), ["currency", ["eur:currency", "usd:currency"]], "rate only")
  eq(F("100eur→usd"), ["currency", ["100:number", "eur:currency", "usd:currency"]], "glued with an arrow")
  eq(F("5 ft to cm"), ["unit", ["5:number", "ft:unit", "cm:unit"]], "unit form")
  eq(F("2 cup to ml"), ["unit", ["2:number", "cup:unit", "ml:unit"]], "cup is a volume next to ml")
  eq(F("100 cup to eur"), ["currency", ["100:number", "cup:currency", "eur:currency"]], "cup is money next to eur")
  eq(F("20% off 50"), ["percent", ["20:number", "50:number"]], "percent form")
  eq(F("$30 + 20%"), ["percent", ["30:number", "20:number"]], "percent add form")
  eq(F("50 is what % of 200"), ["percent", ["50:number", "200:number"]], "ratio form")
  eq(F("40 hours in work days"), ["worktime", ["40:number", "hours:workunit", "work days:workunit"]], "work time form")
  eq(F("1,5 eur to usd"), null, "comma amount is not a conversion")
  eq(F("100 xyz to usd"), null, "unknown code")
  eq(F("5 kg to km"), null, "mismatched units")
  eq(F("time in tokyo"), null, "time query")
  eq(F("(20+5) eur to usd"), null, "expression amounts answer but are not forms")
  eq(F("2+3"), null, "calculator")
  eq(F(""), null, "empty")

  const text = "/100 eur to usd"
  const form = MenuModel.answerFormFields(text)
  eq(MenuModel.formSegments(text, form.fields),
     [{ text: "/", field: -1 }, { text: "100", field: 0 }, { text: " ", field: -1 }, { text: "eur", field: 1 },
      { text: " to ", field: -1 }, { text: "usd", field: 2 }], "segments cover the line")
  eq(MenuModel.formSegments("ab", [{ start: 1, end: 5 }]), [{ text: "ab", field: -1 }], "out of range spans fall back to plain")
  eq(MenuModel.formSegments("abc", [{ start: 2, end: 3 }, { start: 0, end: 1 }]), [{ text: "abc", field: -1 }], "unordered spans fall back")
  eq(MenuModel.formSegments("", null), [], "empty line")
  eq(MenuModel.formSegments("a  b", [{ start: 0, end: 1 }, { start: 3, end: 3 }, { start: 3, end: 4 }]),
     [{ text: "a", field: 0 }, { text: "  ", field: -1 }, { text: "", field: 1 }, { text: "b", field: 2 }], "empty field keeps its piece")

  // Editing: splice the focused field, shift the rest.
  let e = MenuModel.editFormField(text, form.fields, 0, "250")
  eq([e.text, e.kind, e.parsed], ["/250 eur to usd", "currency", true], "replace the amount")
  e = MenuModel.editFormField(text, form.fields, 0, "")
  eq([e.text, e.parsed, e.fields.map(f => [f.start, f.end])], ["/ eur to usd", false, [[1, 1], [2, 5], [9, 12]]],
     "an emptied amount keeps shifted spans")
  e = MenuModel.editFormField(e.text, e.fields, 0, "7")
  eq([e.text, e.parsed, e.fields.length], ["/7 eur to usd", true, 3], "typing into the empty field re-derives the form")
  e = MenuModel.editFormField(text, form.fields, 2, "gbp")
  eq([e.text, e.parsed], ["/100 eur to gbp", true], "edit the last field (cursor at the end)")
  e = MenuModel.editFormField(text, form.fields, 2, "")
  eq([e.text, e.fields[2]], ["/100 eur to ", { start: 12, end: 12, kind: "currency" }], "empty last field at the line end")
  e = MenuModel.editFormField(text, form.fields, 1, "xyz")
  eq([e.text, e.parsed, e.fields[2].start], ["/100 xyz to usd", false, 12], "unknown code keeps the form editable")
  e = MenuModel.editFormField(text, form.fields, 0, "1.5")
  eq([e.text, e.parsed], ["/1.5 eur to usd", true], "decimal point")
  e = MenuModel.editFormField(text, form.fields, 0, "1,5")
  eq([e.text, e.parsed], ["/1,5 eur to usd", false], "decimal comma edits but is not a conversion")
  e = MenuModel.editFormField("100 cup to eur", MenuModel.answerFormFields("100 cup to eur").fields, 2, "ml")
  eq([e.text, e.kind, e.fields[1].kind], ["100 cup to ml", "unit", "unit"], "a field that turns into a unit takes the unit kind")
  const pf = MenuModel.answerFormFields("20% off 50")
  e = MenuModel.editFormField("20% off 50", pf.fields, 1, "80")
  eq([e.text, MenuModel.evaluatePercent(e.text).label], ["20% off 80", "64"], "percent base edit")
  e = MenuModel.editFormField("20% off 50", pf.fields, 0, "")
  eq([e.text, e.fields[1]], ["% off 50", { start: 6, end: 8, kind: "number" }], "emptied percent shifts the base")
  eq(MenuModel.editFormField("abc", [{ start: 0, end: 9 }], 0, "x"), null, "bad spans are refused")
  eq(MenuModel.editFormField(text, form.fields, 5, "x"), null, "bad index is refused")

  // Up/Down stepping.
  const C = MenuModel.cycleFormValue
  eq(C("number", "100", 1), "101", "number up")
  eq(C("number", "1,5", -1), "0,5", "number down keeps the comma")
  eq(C("number", "", 1), "", "empty number does not step")
  eq(C("currency", "eur", 1), "USD", "currency up")
  eq(C("currency", "EUR", -1), "AUD", "currency wraps")
  eq(C("currency", "xyz", 1), "EUR", "unknown code starts the list")
  eq(C("currency", "$", 1), "GBP", "symbol is read as its code")
  eq(C("unit", "ft", 1), "yd", "unit steps within length")
  eq(C("unit", "mm", -1), "nmi", "unit wraps within length")
  eq(C("unit", "f", 1), "k", "temperature by name")
  eq(C("unit", "bogus", 1), "", "unknown unit")
  eq(C("workunit", "hours", 1), "work days", "work unit up")
  eq(C("workunit", "ww", 1), "hours", "work unit wraps")
  eq(C("other", "x", 1), "", "unknown kind")
}

// ------------------------------------------------ percent with a code --
{
  const M = MenuModel
  eq(M.evaluatePercent("100 eur - 10%").label, "90 EUR", "a currency code after the amount")
  eq(M.evaluatePercent("100eur+5%").copy, "105", "a code with no spaces; copy is the number")
  eq(M.evaluatePercent("20% off 100 eur").label, "80 EUR", "off with a code")
  eq(M.evaluatePercent("15% on 80 czk").detail, "Adds 12 CZK", "on with a code")
  eq(M.evaluatePercent("100 apples - 10%"), null, "a word that is no currency is not a percentage")
  eq(M.evaluatePercent("€100 eur - 10%"), null, "a symbol and a code together are refused")
  const q = "100 eur - 10%"
  eq(M.answerFormFields(q).fields.map(f => f.kind + ":" + q.slice(f.start, f.end)),
     ["number:100", "currency:eur", "number:10"], "the code is a currency field of the form")
  const to = M.evaluatePercent("100 eur - 10% to usd")
  eq([to.value, to.from, to.to], [90, "EUR", "USD"], "a percentage sum with a target currency")
  eq(M.evaluatePercent("€100 - 10% in usd").from, "EUR", "a symbol is a source currency")
  eq(M.evaluatePercent("100 - 10% to usd"), null, "a target needs a source currency")
  eq(M.evaluatePercent("100 eur - 10% to xyz"), null, "an unknown target is refused")
  eq(M.evaluatePercent("100 eur - 10%").to, "", "no target, nothing to convert")
  const tq = "20% off 100 eur to usd"
  eq(M.answerFormFields(tq).fields.map(f => f.kind + ":" + tq.slice(f.start, f.end)),
     ["number:20", "number:100", "currency:eur", "currency:usd"], "both currencies are form fields")
  const engine = require("fs").readFileSync(path.join(root, "AnswerEngine.qml"), "utf8")
  assert(/if \(result\.to\) return answers\.percentCurrencyRow\(result\)/.test(engine), "a target converts through the rates")
  const src = require("fs").readFileSync(path.join(root, "Menu.qml"), "utf8")
  assert(/if \(!root\.commandMode \|\| \(event\.modifiers & Qt\.ControlModifier\)\)\s*root\.setTab/.test(src),
         "plain Tab does not switch tabs under a / command")
}

// ------------------------------------------------ multi-monitor focus --
{
  const src = require("fs").readFileSync(path.join(root, "Menu.qml"), "utf8")
  assert(/keyboardFocus: !panel\.visible \|\| !root\.onFocusedMonitor \? WlrKeyboardFocus\.None/.test(src),
         "the menu lets go of the keyboard while another monitor is focused")
  assert(/panel\.focusPrimed \? WlrKeyboardFocus\.OnDemand : WlrKeyboardFocus\.Exclusive/.test(src),
         "Exclusive only as a brief prime, then OnDemand")
  assert(/function onOnFocusedMonitorChanged\(\)[\s\S]*?panel\.primeFocus\(\)/.test(src),
         "returning to the menu's monitor takes the keyboard back")
  assert(/root\.followFocusedMonitor\(\)\n    opened = true/.test(src), "the menu opens on the focused monitor")
}

console.log("")
// Query match in the label, Alt+1…9, the "?" sheet
eq(MenuModel.matchSpans("omarchy-wordmark.svg", "omarch"), [[0, 6]], "a prefix match")
eq(MenuModel.matchSpans("Docker DB", "db dock"), [[0, 4], [7, 9]], "each word, in order")
eq(MenuModel.matchSpans("Omarchy", "x"), [], "no match")
eq(MenuModel.matchSpans("a b", "a b"), [], "one-letter words are dropped from multi-word queries")
eq(MenuModel.matchSpans("Firefox", "fire fox"), [[0, 7]], "touching spans merge")
eq(MenuModel.highlight("a<b>c", "b", "[", "]"), "a&lt;[b]&gt;c", "highlight escapes around the match")
eq(MenuModel.highlight("<img src=x>", "img", "[", "]"), "&lt;[img] src=x&gt;", "markup in a label stays text")
eq(MenuModel.highlight("Fonts", "zz", "[", "]"), "", "no match gives an empty string")
eq(MenuModel.highlight("Firefox", " FIRE ", "[", "]"), "[Fire]fox", "one word: matched case-insensitively, label keeps its case")
eq(MenuModel.highlight("campfire.png", "fire", "[", "]"), "camp[fire].png", "one word in the middle")
{
  // The one-word shortcut gives what the general path (matchSpans) gives.
  const general = (label, query) => {
    const spans = MenuModel.matchSpans(label, query)
    if (spans.length === 0) return ""
    let out = "", pos = 0
    for (const [a, b] of spans) {
      out += MenuModel.escapeHtml(label.slice(pos, a)) + "[" + MenuModel.escapeHtml(label.slice(a, b)) + "]"
      pos = b
    }
    return out + MenuModel.escapeHtml(label.slice(pos))
  }
  const labels = ["Firefox", "firefox-nightly", "Docker DB", "a<b>fire", "Tom & Jerry", "x", "", "FIRE fire", "Ünïcode fïre"]
  const queries = ["f", "fire", "FiRe", "db dock", "fire fox", "  fire  ", "&", "<b>", "zz", "ï", "e"]
  let same = true
  for (const l of labels) for (const q of queries)
    if (MenuModel.highlight(l, q, "[", "]") !== general(l, q)) { same = false; console.log("  differs:", l, "|", q) }
  assert(same, "highlight's one-word shortcut agrees with matchSpans on every label and query")
}
eq(KeySheet.rowForNumber(3, 20, 1), 3, "Alt+1 is the first visible row")
eq(KeySheet.rowForNumber(0, 4, 5), -1, "a number past the list does nothing")
eq(KeySheet.rowForNumber(0, 20, 0), -1, "Alt+0 is not a row")
eq(KeySheet.closesSheet(0x01000020), false, "Shift alone leaves the key sheet open")
eq(KeySheet.closesSheet(0x01000021), false, "Ctrl alone leaves the key sheet open")
eq(KeySheet.closesSheet(0x01000023), false, "Alt alone leaves the key sheet open")
eq(KeySheet.closesSheet(0x01000053), false, "Super alone leaves the key sheet open")
eq(KeySheet.closesSheet(0x01000000), true, "Esc closes the key sheet")
eq(KeySheet.closesSheet(0x41), true, "a letter closes the key sheet")
eq([0x4a, 0x4b, 0x4c].map(key => KeySheet.letterArrow(key, 0x04000000)), [1, -1, 0], "Ctrl+J is Down, Ctrl+K is Up, Ctrl+L neither")
eq([0, 0x02000000, 0x08000000, 0x04000000 | 0x02000000, 0x10000000].map(held => KeySheet.letterArrow(0x4a, held)), [0, 0, 0, 0, 0],
   "J without Ctrl, or with another key held, is not Down")
eq([0x48, 0x4c, 0x4a].map(key => KeySheet.letterSide(key, 0x04000000)), [-1, 1, 0], "Ctrl+H is Left, Ctrl+L is Right, Ctrl+J neither")
eq([0, 0x02000000, 0x08000000, 0x04000000 | 0x02000000, 0x10000000].map(held => KeySheet.letterSide(0x4c, held)), [0, 0, 0, 0, 0],
   "L without Ctrl, or with another key held, is not Right")
eq([0x48, 0x4c, 0x4a].map(key => KeySheet.tabStep(key, 0x06000000)), [-1, 1, 0], "Ctrl+Shift+H is the tab before, Ctrl+Shift+L the next")
eq([0, 0x02000000, 0x04000000, 0x0e000000].map(held => KeySheet.tabStep(0x4c, held)), [0, 0, 0, 0], "only with Ctrl and Shift, and nothing else")
// Qt marks every key of the numeric keypad (0x20000000); that is not a held key.
eq(KeySheet.typesCharacter("5", 0), true, "a digit types")
eq(KeySheet.typesCharacter("5", 0x20000000), true, "a keypad digit types too")
eq(KeySheet.typesCharacter("+", 0x20000000 | 0x02000000), true, "a keypad key with Shift types")
eq(KeySheet.typesCharacter("5", 0x20000000 | 0x04000000), false, "Ctrl with a keypad digit is a shortcut")
eq(KeySheet.typesCharacter("5", 0x20000000 | 0x08000000), false, "Alt with a keypad digit is a shortcut")
eq(KeySheet.typesCharacter("a", 0x10000000), false, "Super with a letter is a shortcut")
eq(KeySheet.typesCharacter("", 0x20000000), false, "a keypad arrow types nothing")
eq(KeySheet.typesCharacter("\r", 0x20000000), false, "the keypad's Enter types nothing")
eq(KeySheet.typesCharacter("\x7f", 0), false, "Delete types nothing")
eq(KeySheet.heldModifiers(0x20000000), 0, "a keypad key alone holds nothing")
eq(KeySheet.heldModifiers(0x20000000 | 0x04000000), 0x04000000, "Ctrl stays held on a keypad key")
assert(KeySheet.CHEATSHEET.every(g => g.title && g.keys.length > 0 && g.keys.every(k => k.length === 2)), "every key sheet group has keys and descriptions")
{
  // One sheet, every look: the card's panel and both views read CHEATSHEET.
  const lines = KeySheet.sheetLines()
  eq(lines.filter(l => l.title).length, KeySheet.CHEATSHEET.length, "a title line per group")
  eq(lines.filter(l => l.key).length, KeySheet.CHEATSHEET.reduce((n, g) => n + g.keys.length, 0), "a line per key")
  eq(lines[0], { title: KeySheet.CHEATSHEET[0].title }, "the sheet starts with the first group's title")
  eq(lines[1], { key: KeySheet.CHEATSHEET[0].keys[0][0], does: KeySheet.CHEATSHEET[0].keys[0][1] }, "then its first key")
  assert(KeySheet.CHEATSHEET.some(g => g.keys.some(k => k[0] === "^?")), "the sheet lists its own key")
  const fs = require("fs")
  for (const f of ["KeySheetPanel.qml", "AxisView.qml", "KonstruktView.qml"])
    assert(/KeySheet\.(CHEATSHEET|sheetLines\(|sheetFor\(|cheatsheet\()/.test(fs.readFileSync(path.join(root, f), "utf8")), f + " draws the sheet from KeySheet")
  const menu = fs.readFileSync(path.join(root, "Menu.qml"), "utf8")
  assert(!/overlayActive:[^\n]*\n[^\n]*cheatOpen/.test(menu), "the full-screen views stay up for the key sheet")
  assert(/active: root\.cheatOpen && !root\.overlayActive/.test(menu), "the card's sheet only where no view draws one")
  for (const f of ["AxisView.qml", "KonstruktView.qml"]) {
    const v = fs.readFileSync(path.join(root, f), "utf8")
    assert(/menu\.cheatOpen/.test(v), f + " draws the key sheet")
    assert(/text: \w+\.menu\.viewFooterHints\(\)/.test(v) && !/esc let go|"↑↓ move   ↵ open/.test(v), f + " footer comes from the tab's keys")
    assert(/numbered: \w+\.menu\.ctrlHeld/.test(v), f + " tabs show their Ctrl numbers")
  }

  // The footers, cut from one list per tab.
  const base = { tab: "all", cheatOpen: false, altHeld: false, twoPane: false, matches: false, pinned: false,
                 canReorder: false, appsView: "list", allAppsView: "list", hasRoots: false }
  const keys = s => KeySheet.tabKeys(Object.assign({}, base, s))
  const caps = s => KeySheet.coreKeys(keys(s)).map(k => k[0])
  const tabs = ["all", "apps", "clipboard", "windows", "files", "folders", "system"]
  for (const tab of tabs) {
    assert(caps({ tab }).includes("^?"), tab + ": the keycaps offer every key")
    assert(caps({ tab }).length <= 6, tab + ": the keycaps fit the card")
    assert(/\^\? all keys   esc close$/.test(KeySheet.footerText(keys({ tab }), false, false)), tab + ": the short footer offers every key")
  }
  eq(caps({ tab: "clipboard" }), ["↵", "^C", "^O", "^F", "^?"], "clipboard: paste, copy, open, type")
  assert(KeySheet.footerText(keys({ tab: "clipboard" }), false, false).includes("^O open"), "the short clipboard footer has ^O")
  eq(caps({ tab: "apps", pinned: true, appsView: "grid" }), ["↵", "shift ↵", "^P", "^G", "^?"], "apps keycaps")
  eq(keys({ tab: "apps", pinned: true, appsView: "grid" }).slice(2, 4).map(k => k[1]), ["unpin", "list"], "apps: what ^P and ^G do now")
  const appsFull = KeySheet.footerText(keys({ tab: "apps", canReorder: true }), true, false)
  assert(appsFull.includes("del uninstall") && appsFull.includes("^shift ←→ move the pin"), "the views' apps footer has Del and the pin move")
  assert(!KeySheet.footerText(keys({ tab: "apps" }), true, false).includes("move the pin"), "no pin move off the pins")
  // The Apps category filter's key, only while it is on (state.json "appCategories").
  eq(caps({ tab: "apps", appCategories: true }), ["↵", "shift ↵", "^P", "^G", "^F", "^?"], "apps keycaps with the category filter")
  assert(!keys({ tab: "apps" }).some(k => k[0] === "^F"), "no ^F on Apps while the category filter is off")
  assert(KeySheet.footerText(keys({ tab: "apps", appCategories: true }), false, false).includes("^F category")
         && KeySheet.footerText(keys({ tab: "apps", appCategories: true }), true, false).includes("^F category"),
         "the short and the views' footers say ^F category")
  eq(keys({ tab: "clipboard", appCategories: true }), keys({ tab: "clipboard" }), "only Apps gains the category key")
  const appsGroup = sheet => sheet.find(g => g.title === "Apps and System")
  assert(appsGroup(KeySheet.sheetFor({ appCategories: true })).keys.some(k => k[0] === "^F" && k[1] === "category"),
         "the key sheet lists ^F category in the Apps group while the filter is on")
  assert(!KeySheet.sheetFor({ appCategories: false }).some(g => g.keys.some(k => k[1] === "category"))
         && !KeySheet.sheetFor().some(g => g.keys.some(k => k[1] === "category")), "and leaves it out while off")
  eq(KeySheet.sheetFor({}).reduce((n, g) => n + g.keys.length, 0), KeySheet.CHEATSHEET.reduce((n, g) => n + g.keys.length, 0) - 1,
     "nothing else is left out")
  assert(/hasRoots: fileCtl\.hasRoots,\n\s*appCategories: root\.appCategories\n/.test(menu), "the footers follow the setting")
  assert(/root\.appCategories \? " · Ctrl\+F " \+ t\("keys\.category"\) : ""/.test(menu), "the long footer too")
  for (const [f, who] of [["KeySheetPanel.qml", "sheet"], ["AxisView.qml", "axis"], ["KonstruktView.qml", "kon"]])
    assert(new RegExp("KeySheet\\.sheetFor\\(\\{ appCategories: " + who + "\\.menu\\.appCategories \\}, " + who + "\\.menu\\.strings\\)")
             .test(fs.readFileSync(path.join(root, f), "utf8")), f + " draws the key sheet for the setting")
  eq(caps({ tab: "files" }), ["↵", "^F", "^S", "^L", "^?"], "files keycaps without roots")
  eq(caps({ tab: "folders", hasRoots: true }), ["↵", "^F", "^R", "^S", "^L", "^?"], "^R only with search roots")
  const filesFull = KeySheet.footerText(keys({ tab: "files" }), true, false)
  for (const k of ["alt ↵ folder", "^C path", "^T terminal"]) assert(filesFull.includes(k), "the views' files footer has " + k)
  eq(caps({ tab: "system", twoPane: true }), ["↑↓", "→", "←", "^?"], "System's two panes")
  eq(caps({ tab: "system", twoPane: true, matches: true }), ["↑↓", "→", "←", "^↑↓", "^?"], "^↑↓ while a search has matches")
  eq(caps({ tab: "windows" }), ["↵", "⇥", "^?"], "windows")
  eq(caps({ cheatOpen: true }), ["any key"], "the sheet open: any key closes it")
  eq(KeySheet.footerText(keys({ cheatOpen: true }), true, false), "any key close", "no esc hint beside any key")
  eq(caps({ altHeld: true })[0], "alt 1–9", "Alt held: what Alt does")
  assert(KeySheet.footerText(keys({}), false, true).startsWith("↑↓ move   ↵ open   alt 1–9 jump"), "numbered rows add Alt+1…9 after Enter")
  assert(/function footerKeys\(\)[\s\S]*?KeySheet\.coreKeys\(root\.tabKeys\(\)\)/.test(menu), "the keycaps come from tabKeys")
  assert(/function shortFooterHints\(\)[\s\S]*?KeySheet\.footerText\(root\.tabKeys\(\), false/.test(menu), "the short footer comes from tabKeys")

  // Ctrl held: the tabs' numbers, as Ctrl+1…9 picks them.
  eq([0, 1, 8, 9, -1].map(KeySheet.tabNumber), ["1", "2", "9", "", ""], "tab numbers 1-9 by place")
  eq(KeySheet.ctrlAlone(0x01000021, 0x04000000), true, "Ctrl alone")
  eq(KeySheet.ctrlAlone(0x01000021, 0x04000000 | 0x02000000), false, "Ctrl with Shift down is a chord")
  eq(KeySheet.ctrlAlone(0x31, 0x04000000), false, "Ctrl+1 is a shortcut, not Ctrl held")
  assert(/root\.ctrlHeld = root\.ctrlHeld && event\.modifiers === Qt\.ControlModifier/.test(menu),
         "a Ctrl chord keeps the numbers, any other key clears them")
  assert(/event\.key === Qt\.Key_Control\) root\.ctrlHeld = false/.test(menu), "releasing Ctrl clears it")
  assert(/onOpenedChanged: \{[\s\S]{0,80}root\.ctrlHeld = false/.test(menu), "closing clears it")
  assert(/numbered: root\.ctrlHeld/.test(menu), "the card's tabs show their numbers")
  assert(/KeySheet\.tabNumber\(chip\.index\)/.test(fs.readFileSync(path.join(root, "TabBar.qml"), "utf8")), "TabBar numbers its chips")
}

// Looks: the switch
eq(Looks.styleLook({}), "classic", "no look is classic")
eq(Looks.styleLook({ look: "vaporwave" }), "classic", "an unknown look falls back to classic")
eq(Looks.styleLook({ look: ["classic"] }), "classic", "a look that is not a name falls back to classic")
eq(Looks.styleLook(null), "classic", "no style at all is classic")
eq(Looks.cycleLook("gone", 1), Looks.LOOKS[1 % Looks.LOOKS.length].name, "an unknown look cycles from classic")
eq(Looks.cycleLook(Looks.LOOKS[Looks.LOOKS.length - 1].name, 1), "classic", "the last look wraps to the first")
eq(Looks.lookLabel("classic"), "Classic", "the popup label")
eq(Settings.STYLE_DEFAULTS.look, Looks.DEFAULT_LOOK, "a new style.json names the default look")
assert(Looks.LOOKS.every(l => /^[a-z]+$/.test(l.name) && l.label), "every look has a name and a label")
eq(new Set(Looks.LOOKS.map(l => l.name)).size, Looks.LOOKS.length, "look names are unique")
{
  // Every look but classic sets what it changes in a State (Menu.qml).
  const qml = require("fs").readFileSync(path.join(root, "Menu.qml"), "utf8")
  for (const l of Looks.LOOKS.slice(1))
    assert(qml.indexOf('when: root.drawnLook === "' + l.name + '"') >= 0, l.name + " sets what it changes in Menu.qml")
}
{
  const ops = Settings.patch("look", "classic")
  eq(ops.length, 1, "switching the look writes one key")
  eq(ops[0].path, ["look"], "and only the look")
}

// Looks: under a full-screen view the card's query row and results area are
// hidden (not laid out for nothing), but not the tabs or footer, whose
// visible feeds the card's size.
{
  const menuSource = require("fs").readFileSync(path.join(root, "Menu.qml"), "utf8")
  eq((menuSource.match(/visible: root\.cardFilled\n            width: parent\.width\n            height: root\.headerHeight/g) || []).length, 1, "the query row is hidden under a view")
  eq(/height: root\.visibleRowsHeight\n            visible: height > 0 && root\.cardFilled/.test(menuSource), true, "the results area is hidden under a view")
  assert(/readonly property bool cardFilled: !root\.overlayActive \|\| root\.cardLeaving/.test(menuSource), "or only while the card fades out of a change of form")
  // The card's opacity is 0 there, and an invisible item still takes clicks:
  // its dialog has to stand outside it, and its chips must not be pressed.
  assert(/parent: root\.overlayActive \? dialogLayer : keyCatcher/.test(menuSource) && /Item \{ id: dialogLayer; anchors\.fill: parent; z: 30 \}/.test(menuSource),
         "the uninstall dialog shows over a view")
  assert(/id: cardContent\n[^]{0,120}enabled: !root\.overlayActive/.test(menuSource), "the card takes no pointer under a view")
  eq(/id: cardContent\n(?:.*\n){0,3}\s*visible:/.test(menuSource), false, "the card's content stays visible (its tabs and footer size the card)")
}

// Looks: Mala
eq(Looks.styleLook({ look: "mala" }), "mala", "Mala is a look")
eq(Looks.lookLabel("mala"), "Mala", "Mala's popup label")
assert(require("fs").existsSync(path.join(root, "MalaRow.qml")), "Mala's rows")

// Looks: Wayfinder
eq(Looks.styleLook({ look: "wayfinder" }), "wayfinder", "Wayfinder is a look")
eq(Looks.lookLabel("wayfinder"), "Wayfinder", "Wayfinder's popup label")
assert(require("fs").existsSync(path.join(root, "WayfinderRow.qml")), "Wayfinder's rows")

// Looks: Axis
eq(Looks.styleLook({ look: "axis" }), "axis", "Axis is a look")
eq(Looks.lookLabel("axis"), "Axis", "Axis's popup label")
assert(require("fs").existsSync(path.join(root, "AxisView.qml")), "Axis's view")

// Looks: Konstrukt
{
  const Konstrukt = require(path.join(root, "Konstrukt.js"))
  eq(Looks.styleLook({ look: "konstrukt" }), "konstrukt", "Konstrukt is a look")
  eq(Looks.lookLabel("konstrukt"), "Konstrukt", "Konstrukt's popup label")
  eq(Konstrukt.shapeFor("folder"), "triangle", "folders are triangles")
  eq(Konstrukt.shapeFor("action"), "cross", "System entries are crosses")
  eq(Konstrukt.shapeFor("clipboard"), "ring", "clipboard entries are rings, not System crosses")
  const noon = new Date(2026, 8, 27, 12, 0).getTime()
  eq(Konstrukt.ageDays("Today 12:38", noon), 0, "today is age 0")
  eq(Konstrukt.ageDays("Yesterday 20:09", noon), 1, "yesterday is a day old")
  eq(Konstrukt.ageDays("08/09 18:49", noon), 19, "a date this year")
  eq(Konstrukt.ageDays("08/12/25 18:49", noon), 293, "a date from another year carries it")
  eq(Konstrukt.ageDays("", noon), 0, "no date is age 0")
  eq(Math.round(Konstrukt.tiltFor(365)), 45, "a year old tilts 45 degrees")
  eq(Konstrukt.tiltFor(0), 0, "new stands upright")
  const p = Konstrukt.spiral(0, 10)
  eq([p.x, p.y], [0, 0], "the best result sits in the middle")
  eq(Konstrukt.placement({ anchorX: "center", anchorY: "top" }), { swap: 0, fy: 0.5, fit: 1 }, "the default position keeps Konstrukt as it always was")
  eq(Konstrukt.placement({ anchorX: "left", anchorY: "top" }).swap, 0, "left keeps the list on the left")
  eq(Konstrukt.placement({ anchorX: "right", anchorY: "top" }).swap, 1, "right puts the list on the right")
  const low = Konstrukt.placement({ anchorX: "center", anchorY: "bottom" })
  eq(low.fy > Konstrukt.placement({ anchorY: "middle" }).fy && low.fy > 0.5, true, "lower positions move the spiral down")
  eq(Math.round(low.fit * 100), 64, "and shrink it to stay inside the field")
  eq(Konstrukt.placement(undefined), { swap: 0, fy: 0.5, fit: 1 }, "no position is the default")
  eq(Konstrukt.sameMap({ 1: 10, 3: 40 }, { 3: 40, 1: 10 }), true, "the same row middles")
  eq(Konstrukt.sameMap({ 1: 10 }, { 1: 11 }), false, "a row moved")
  eq(Konstrukt.sameMap({ 1: 10 }, { 1: 10, 2: 20 }), false, "a row left the list")
  eq(Konstrukt.sameMap({ 1: 10, 2: 20 }, { 1: 10 }), false, "a row came onto the list")
  eq(Konstrukt.sameMap({}, {}), true, "no rows either time")

  // Typing cost: each shape slot holds its own fields, set by rebuild(), so a
  // keystroke re-runs only the bindings of what changed; none of the 36
  // slots binds to the shared array, and only the selected shape lays out
  // its caption.
  const view = require("fs").readFileSync(path.join(root, "KonstruktView.qml"), "utf8")
  const pool = view.slice(view.indexOf("id: pool"), view.indexOf("// System's grid of categories."))
  assert(pool.length > 0 && !/kon\.slots\[/.test(pool.replace(/Component\.onCompleted:.*\n/, "")), "no slot binds to kon.slots")
  assert(!/kon\.rowY\[/.test(pool.replace(/function place\(\)[\s\S]*?\n      \}/, "")), "connectors read rowY only in place()")
  assert(/text: slot\.selected \?/.test(pool), "the caption is laid out only on the selected shape")
  assert(/if \(Konstrukt\.sameMap\(out, kon\.rowY\)\) return/.test(view), "unchanged row middles leave the connectors alone")
}

// Omarchy 4.6: Keybindings summons this menu again (issue #18), `alt:`
// stand-ins, snapshots, keybinding records, Hyprland 0.57 binds, ranking.
{
  const fs = require("fs")
  const menuQml = fs.readFileSync(path.join(root, "Menu.qml"), "utf8")
  const runAction = menuQml.slice(menuQml.indexOf("function runAction("), menuQml.indexOf("function rowHeightForDetail("))
  assert(/root\.isOwnMenu\(summon\.id\)[\s\S]*root\.open\(summon\.payload\)[\s\S]*return/.test(runAction), "a row summoning this menu opens it in-process (#18)")
  assert(runAction.indexOf("isOwnMenu") < runAction.indexOf("root.shell.summon("), "the own-menu check runs before the shell summon")
  assert(/function isOwnMenu\(id\) \{\s*return id === "omarchy\.menu" \|\| id === "omarchy-menu-omni"/.test(menuQml), "both the slot id and Omni's id count as this menu")
  assert(/if \(root\.openDepth >= 3\)[\s\S]*?return[\s\S]*?root\.openDepth \+= 1\s*try \{ root\.openPayload\(payloadJson\) \} finally \{ root\.openDepth -= 1 \}/.test(menuQml), "open() stops a nested loop instead of overflowing the stack")
  assert(/payload\.mode === "keybindings"\) \{\s*root\.openKeybindings\(\)/.test(menuQml), "keybindings mode opens the keybindings list")
  assert(/dmenuActive: mode === "select" \|\| mode === "input" \|\| mode === "keybindings"/.test(menuQml), "keybindings mode draws as a picker")
  assert(/"omarchy-menu-keybindings", "--dispatch", bound\.dispatcher, bound\.arg/.test(menuQml), "Enter on a keybinding dispatches it")

  // The shipped 4.6 row resolves to the own-menu summon.
  const summon = MenuModel.summonAction("omarchy-shell shell summon omarchy.menu '{\"mode\":\"keybindings\"}'")
  eq(summon, { id: "omarchy.menu", payload: "{\"mode\":\"keybindings\"}" }, "the 4.6 Keybindings action is a summon of omarchy.menu")

  const records = MenuModel.parseKeybindingsRecords(
    "SUPER + K        → Keybindings\tlua\thl.dsp.global(\"omarchy:menu.learn.keybindings\")\n"
    + "SUPER + RETURN   → Terminal\texec\tomarchy-launch-terminal\n\nplain line\n"
    + "SUPER + T        → Tabbed\texec\tfoo\tbar\n")
  eq(records.options.length, 4, "every non-empty record is an option")
  eq(records.entries[1], { label: "SUPER + RETURN   → Terminal", dispatcher: "exec", arg: "omarchy-launch-terminal" }, "a record splits into label, dispatcher and arg")
  eq(records.entries[2], { label: "plain line", dispatcher: "", arg: "" }, "a record without tabs has nothing to dispatch")
  eq(records.entries[3].arg, "foo\tbar", "tabs inside the arg are kept")
  eq(MenuModel.parseKeybindingsRecords("a\u0007b\tlua\tx").entries[0].label.indexOf("\u0007"), -1, "control characters are dropped from labels")
  const END = MenuModel.KEYBINDINGS_RECORDS_END
  eq(MenuModel.completeKeybindingsOutput("A\texec\ta\n\n" + END + "\n", 0, 0), "A\texec\ta\n", "a whole list is read")
  eq(MenuModel.completeKeybindingsOutput("A\texec\ta\n\n" + END + "\n", 1, 0), null, "a failed collection is not read")
  eq(MenuModel.completeKeybindingsOutput("A\texec\ta\n\n" + END + "\n", 0, 1), null, "a crashed collection is not read")
  eq(MenuModel.completeKeybindingsOutput("A\texec\tomarchy-launch-ter", 0, 0), null, "a list without the end marker is not read")
  eq(MenuModel.completeKeybindingsOutput(END + "\n" + "B\n" + END + "\n", 0, 0), null, "a marker inside the list is refused")
  eq(MenuModel.parseKeybindingsRecords("A → x\texec\n").entries[0], { label: "A → x", dispatcher: "", arg: "" }, "a record missing its arg cannot be run")
  eq(MenuModel.parseKeybindingsRecords("A → x\tex ec\tcmd\n").entries[0].dispatcher, "", "a malformed dispatcher cannot be run")
  eq(MenuModel.parseKeybindingsRecords("A → x\texec\t  \n").entries[0].dispatcher, "", "a blank arg cannot be run")
  assert(/keybindingsProc\.command = \["bash", "-c", MenuModel\.keybindingsRecordsScript\(\)\]/.test(menuQml)
    && /MenuModel\.completeKeybindingsOutput\(keybindingsOut\.text, exitCode, exitStatus\)/.test(menuQml), "the menu reads only a complete keybinding list")
  assert(/set -o pipefail/.test(MenuModel.keybindingsRecordsScript()) && /&& printf x\) \|\| exit 1/.test(MenuModel.keybindingsRecordsScript()), "the helper's status and trailing newlines survive the byte guard")
  eq(MenuModel.highlight("SUPER + K    → Keybindings", "keyb", "<b>", "</b>"), "SUPER + K &nbsp;&nbsp;&nbsp;→ <b>Keyb</b>indings", "a highlighted label keeps its column padding")
  eq(MenuModel.highlight("a  <b> c", "c", "[", "]"), "a &nbsp;&lt;b&gt; [c]", "padding is kept on the escaping path too")

  const altItems = {}
  ;[["system", ""], ["system.reboot", "systemctl reboot"], ["system.firmware", "omarchy-system firmware"], ["system.sub", ""]].forEach(([id, action]) => {
    altItems[id] = MenuModel.normalizeItem(id, Object.assign({ label: id }, action ? { action } : {}, id === "system.reboot" ? { alt: "system.firmware" } : {}, id === "system.firmware" ? { when: "true", disabled: "false" } : {}))
  })
  eq(altItems["system.reboot"].alt, "system.firmware", "normalizeItem keeps alt")
  eq(MenuModel.normalizeItem("x", { label: "x" }).alt, "", "alt defaults to empty")
  eq(MenuModel.altVariant(altItems, {}, {}, altItems["system.reboot"]).id, "system.firmware", "the stand-in is found")
  eq(MenuModel.altVariant(altItems, { "system.firmware": false }, {}, altItems["system.reboot"]), null, "a stand-in whose when fails is ignored")
  eq(MenuModel.altVariant(altItems, {}, { "system.firmware": true }, altItems["system.reboot"]), null, "a disabled stand-in is ignored")
  eq(MenuModel.altVariantIds(altItems, Object.keys(altItems)), { "system.firmware": true }, "only stand-ins leave the list")
  altItems["system.reboot"].alt = "system.sub"
  eq(MenuModel.altVariantIds(altItems, Object.keys(altItems)), {}, "a submenu never stands in")
  assert(/if \(altVariants\[child\.id\]\) continue/.test(menuQml) && /root\.altHeld \? root\.altVariantFor\(child\)/.test(menuQml), "System lists the stand-in only in place of its row, while Alt is held")

  eq(MenuModel.snapshotTitleParts("Snapshot 12 (before update · 2026-12-05 10:00)"), ["Snapshot 12", "2026-12-05 10:00 · before update"], "a snapshot title splits into label and detail")
  eq(MenuModel.snapshotTitleParts("Snapshot 3 (2026-12-01)"), ["Snapshot 3", "2026-12-01"], "a title with no description")
  eq(MenuModel.snapshotTitleParts("Something else"), ["Something else", ""], "other titles stay whole")
  assert(/"snapshots": \{\s*script: "\[\[ \$\(omarchy-boot-backend\) == systemd-boot \]\] \|\| exit 0;/.test(menuQml), "the snapshots provider exists and only lists on systemd-boot")
  assert(MenuModel.guardReaders.indexOf("omarchy-boot-backend") >= 0 && MenuModel.guardReaders.indexOf("omarchy-dock visibility") >= 0, "4.6's guard readers are batched")

  // Ranking: an app's word prefix, and the shallower entry within a tier.
  const rank = {}
  ;[["setup", { label: "Setup" }], ["setup.chrome", { label: "Chrome", action: "x" }], ["system", { label: "System" }], ["system.about", { label: "About", action: "a" }],
    ["appearance", { label: "Appearance" }], ["appearance.branding", { label: "Branding" }], ["appearance.branding.about", { label: "About", action: "b" }]]
    .forEach(([id, raw], i) => { rank[id] = Object.assign(MenuModel.normalizeItem(id, raw), { order: i }) })
  const chrome = Object.assign(MenuModel.normalizeItem("google-chrome", { label: "Google Chrome", action: "c" }), { kind: "app", parent: "apps", order: 99 })
  assert(MenuModel.searchScore(rank, chrome, "chro") < MenuModel.searchScore(rank, rank["setup.chrome"], "chro"), "\"chro\" ranks Google Chrome above Setup > Chrome")
  assert(MenuModel.searchScore(rank, rank["system.about"], "abou") < MenuModel.searchScore(rank, rank["appearance.branding.about"], "abou"), "\"abou\" finds System > About first")
  assert(/MenuModel\.SEARCH_TIER \* 100/.test(menuQml), "path matches stay after every direct match")

  // 4.6.1's important: wins a tie, whatever the depth, but never a better match.
  const imp = {}
  ;[["zoo", { label: "Omarchy Site", action: "a" }], ["update", { label: "Update" }], ["update.omarchy", { label: "Omarchy", action: "b", important: true }],
    ["update.omatool", { label: "Omatool", action: "c" }], ["update.oma", { label: "Oma", action: "d" }]]
    .forEach(([id, raw], i) => { imp[id] = Object.assign(MenuModel.normalizeItem(id, raw), { order: i }) })
  const impScore = (id, q) => MenuModel.searchScore(imp, imp[id], q)
  eq([imp["update.omarchy"].important, imp["update"].important, MenuModel.normalizeItem("x", { important: "yes" }).important], [true, false, false], "important is kept only when it is true")
  assert(impScore("update.omarchy", "oma") < impScore("zoo", "oma"), "an important entry wins an equal match over a shallower one")
  assert(impScore("update.omarchy", "oma") > impScore("update.oma", "oma"), "an important entry never beats a better match")

  // Hyprland 0.57: Lua binds report HL.Dispatcher(...) and a reference.
  eq(["__lua", "HL.Dispatcher(global)", "HL.Dispatcher(exec_cmd)", "function: 0x55aa", "exec", "HL.Dispatcher(a b)"].map(SystemShortcuts.isLuaDispatcher),
    [true, true, true, true, false, false], "Lua dispatchers of 0.56 and 0.57 are recognised")
  const b057 = SystemShortcuts.parseBindings(JSON.stringify([
    { modmask: 68, key: "L", dispatcher: "HL.Dispatcher(exec_cmd)", arg: "32", description: "Lock system", locked: false },
    { modmask: 64, key: "K", dispatcher: "HL.Dispatcher(global)", arg: "386", description: "Keybindings", locked: false }]))
  eq(SystemShortcuts.hintFor(b057, "system.lock", "action", "omarchy-system-lock"), "Super+Ctrl+L", "0.57 Lua binds still give the stock hint")
  eq(SystemShortcuts.hintFor(b057, "learn.keybindings", "action", "omarchy-shell shell summon omarchy.menu '{\"mode\":\"keybindings\"}'"), "Super+K", "4.6's Keybindings row gets its hint")
  eq(SystemShortcuts.hintFor(b057, "learn.keybindings", "action", "omarchy-menu-keybindings"), "Super+K", "4.5's Keybindings row still does")
  eq(SystemShortcuts.recordChord("SUPER SHIFT CTRL + SPACE"), "Super+Ctrl+Shift+Space", "a record chord in bindingChord's order")
  eq(SystemShortcuts.recordChord("PRINT"), "Print", "a bare key")
  eq(SystemShortcuts.recordChord("SUPER + code:20"), "", "a keycode chord is skipped")
  const rec = SystemShortcuts.parseRecords(
    "SUPER CTRL + I     → Toggle idle\texec\tomarchy-toggle-idle\n"
    + "SUPER + ESCAPE     → System menu\tlua\thl.dsp.global(\"omarchy:menu.system\")\n"
    + "SUPER + ESCAPE     → Display off when locked\texec\tlockscreen-key display-off\n"
    + "PRINT              → Screenshot\texec\tomarchy-capture-screenshot\n"
    + "SUPER CTRL ALT + C → Screenshot\texec\tomarchy-capture-screenshot\n"
    + "SUPER + X          → One\texec\tone\nSUPER + X          → Two\texec\ttwo\n")
  eq(rec.exec["omarchy-toggle-idle"], "Super+Ctrl+I", "exec records map a command to its chord")
  eq(rec.exec["omarchy-capture-screenshot"], "Print", "the shortest chord wins")
  eq(rec.exec["one"] === undefined && rec.exec["two"] === undefined, true, "a chord bound to two commands names neither")
  eq(SystemShortcuts.hintFor(b057, "x", "action", "omarchy-toggle-idle", rec), "Super+Ctrl+I", "records fill in exec hints 0.57 no longer reports")
  eq(SystemShortcuts.hintFor(b057, "x", "action", "omarchy-toggle-idle"), "", "without records there is no exec hint")
}

// Clipboard: the list waits for the image check, then shows with the cursor
// on its first entry, image or text.
{
  const ctl = require("fs").readFileSync(path.join(root, "ClipboardController.qml"), "utf8")
  assert(/if \(status === "ready" && clip\.checkImages\(\)\) \{\s*imageWait\.restart\(\)\s*return\s*\}/.test(ctl), "a read list waits for the image check")
  assert(/function showRows\(\) \{[\s\S]*?clip\.status = "ready"[\s\S]*?clip\.menu\.selectedIndex = 0\s*clip\.menu\.rebuildDisplay\(\)/.test(ctl), "the list shows with the cursor on the first entry")
  assert(/if \(clip\.status === "loading"\) clip\.showRows\(\)/.test(ctl), "the check's answer, failed or not, shows the list")
  assert(/id: imageWait\s*interval: 1500\s*onTriggered: clip\.showRows\(\)/.test(ctl), "a slow check does not hold the list back")
  assert(/clip\.status === "idle" \|\| clip\.status === "loading"\) return clip\.menu\.tr\("clipboard\.reading"\)/.test(ctl), "until then it says it is reading")
}

// System: a submenu whose rows are still loading (a provider read for the
// first time) gives them the keyboard and the cursor when they arrive.
{
  const menuQml = require("fs").readFileSync(path.join(root, "Menu.qml"), "utf8")
  assert(/root\.paneAwaitsRows = displayModel\.count === 0/.test(menuQml), "entering an empty-for-now submenu waits for its rows")
  assert(/if \(root\.paneAwaitsRows && displayModel\.count > 0 && root\.systemTwoPane && root\.activeMenu !== "root"\) \{\s*root\.paneAwaitsRows = false\s*root\.systemPane = "right"\s*root\.cursorActive = true\s*selectedIndex = 0/.test(menuQml), "the first rows take the keyboard and the cursor")
  assert(/function setActiveMenu\(id, pushHistory, fromPointer\) \{\s*root\.paneAwaitsRows = false/.test(menuQml), "moving to another menu forgets the wait")
  assert(/root\.navStack = \[\]\s*root\.paneAwaitsRows = false\s*root\.cursorActive = true\s*if \(entry\.parent === "root"\)/.test(menuQml), "a search jump forgets the wait")
}

// Forms: compact or full screen, per look (Looks.js)
{
  const fs = require("fs")
  const names = Looks.LOOKS.map(l => l.name)
  eq(Looks.FORMS, ["compact", "full"], "two forms and nothing in between")
  eq(names.map(Looks.nativeForm), names.map(l => l === "axis" || l === "konstrukt" ? "full" : "compact"),
     "Axis and Konstrukt are full screen by design, the cards compact")
  eq([Looks.formsOf("classic"), Looks.formsOf("axis")], [["compact", "full"], ["compact", "full"]],
     "Classic and Axis have both forms")
  eq([Looks.formsOf("mala"), Looks.formsOf("konstrukt")], [["compact"], ["full"]], "a look without its other form yet has its own only")
  eq([Looks.effectiveForm("classic", "full"), Looks.effectiveForm("mala", "full"), Looks.effectiveForm("axis", ""), Looks.effectiveForm("axis", "big")],
     ["full", "compact", "full", "full"], "the form wanted when the look has it, else its own")
  eq([Looks.otherForm("classic", "compact"), Looks.otherForm("classic", "full"), Looks.otherForm("axis", ""), Looks.otherForm("mala", "compact")],
     ["full", "compact", "compact", "compact"], "Alt+F goes to the other form; a look with one stays")
  eq(Looks.formView("classic", "compact"), null, "the native form is drawn as it always was: the card")
  eq(Looks.formView("classic", "full").viewFile, "ClassicFullView.qml", "the other form is a view file of its own")
  eq([Looks.formView("classic", "full").viewScope, Looks.formView("axis", "compact").viewScope], ["screen", "card"],
     "a form says how it sits on the screen")
  eq([Looks.viewFile("classic", "compact"), Looks.viewFile("classic", "full"), Looks.viewFile("axis", "full"), Looks.viewFile("axis", "compact")],
     ["", "ClassicFullView.qml", "AxisView.qml", "AxisCompactView.qml"], "the file that draws each look in each form")
  eq([Looks.styleForm({ form: "full" }), Looks.styleForm({ form: "big" }), Looks.styleForm({}), Looks.styleForm(null)], ["full", "", "", ""],
     "style.json form: a form's name, or none")
  // Alt+L keeps the form on show: only the looks that have it.
  const cycle = (form) => { const seen = []; let l = "classic"; for (let i = 0; i < names.length; i++) { l = Looks.cycleLook(l, 1, form); seen.push(l) }; return seen }
  eq(new Set(cycle("full")), new Set(["axis", "konstrukt", "classic"]), "full screen: Classic, Axis and Konstrukt")
  eq(new Set(cycle("compact")), new Set(["mala", "wayfinder", "axis", "classic"]), "compact: the cards and Axis")
  eq(Looks.cycleLook("mala", 1, "full"), "classic", "a look outside the form starts it from its first")
  eq(Looks.cycleLook(Looks.LOOKS[Looks.LOOKS.length - 1].name, 1), "classic", "without a form, every look, wrapping")
  // Words in quotes on a text: line, other than a catalog key, a value it is
  // compared with, or an escaped glyph.
  const englishIn = src => (src.match(/\btext:[^\n]*/g) || []).flatMap(line =>
    Array.from(line.matchAll(/(===\s*|!==\s*)?"([^"\n]*)"/g))
      .filter(m => !m[1] && /[A-Za-z]{3}/.test(m[2]) && !/^[a-z]+\.[A-Za-z.]+$/.test(m[2]) && !/\\u[0-9a-f]{4}/.test(m[2]))
      .map(m => m[2]))
  // And a phrase in quotes anywhere outside comments and font names: English
  // that a binding builds over several lines.
  const phrasesIn = src => src.split("\n").filter(l => !/^\s*\/\//.test(l) && !/[Ff]ont|console\./.test(l))
    .map(l => l.replace(/\/\/.*$/, "")).flatMap(l => Array.from(l.matchAll(/"([^"\n]*)"/g)).map(m => m[1]))
    .filter(t => /[A-Za-z]{2,} +[A-Za-z]{2,}/.test(t) || /^ *(of|on|in|at|ws|running|windows) *$/.test(t)
      // One word on its own, as a title or a label would have it.
      || /^[A-Z][a-z]{3,}$/.test(t) || /^(pinned|recent) *$/i.test(t))
  for (const look in Looks.FORM_VIEWS)
    for (const form in Looks.FORM_VIEWS[look]) {
      assert(Looks.isLook(look) && Looks.FORMS.indexOf(form) >= 0 && form !== Looks.nativeForm(look), look + " " + form + " is a real look and a form it did not have")
      const file = path.join(root, Looks.FORM_VIEWS[look][form].viewFile)
      assert(fs.existsSync(file), look + " " + form + ": its view file exists")
      const src = fs.readFileSync(file, "utf8")
      assert(/^FormView \{$/m.test(src), look + " " + form + " is a FormView")
      // It draws what the look's other form has (the grid, the key sheet,
      // plain rows) and says which row is first on show for Alt+1…9.
      for (const p of ["plainRows", "drawsGrid", "drawsSheet"])
        assert(new RegExp("readonly property bool " + p + ": true").test(src), look + " " + form + " sets " + p)
      assert(/readonly property int firstRow:/.test(src), look + " " + form + " says its first row on show")
      for (const mark of ["formQuery", "formRow:"])
        assert(src.indexOf('"' + mark) >= 0, look + " " + form + " marks " + mark + " for the passage")
      // Everything it reads from itself is defined there or in FormView (an
      // undefined one is a silent NaN in a binding, not an error).
      const base = fs.readFileSync(path.join(root, "FormView.qml"), "utf8")
      const own = new Set(["width", "height", "x", "y", "visible", "opacity", "children", "parent"])
      const defined = n => own.has(n) || [src, base].some(t => new RegExp("(property [\\w<>]+ " + n + "\\b|function " + n + "\\(|id: " + n + "\\b)").test(t))
      const used = new Set((src.match(/\bview\.([a-zA-Z]+)/g) || []).map(u => u.slice(5)))
      for (const n of used) assert(defined(n), look + " " + form + ": view." + n + " is defined")
      // Its text is in the display language: no English of its own on screen.
      eq(englishIn(src).concat(phrasesIn(src)), [], look + " " + form + ": no English written into its text")
      assert(!/KeySheet\.CHEATSHEET/.test(src), look + " " + form + ": the key sheet comes translated (KeySheet.sheetFor)")
      assert(!/fileBarShown \|\| view\.menu\.clipboardBarShown\)/.test(src) || /appCategoryBarShown/.test(src),
             look + " " + form + ": the Apps category bar shows like the file and clipboard bars")
    }
  // Axis compact: the crossing never moves (not on the first key, not with the
  // result count), the query and the row at the crossing share a baseline,
  // and System's categories are drawn inside the panel.
  {
    const ax = fs.readFileSync(path.join(root, "AxisCompactView.qml"), "utf8")
    assert(/readonly property int lineY: view\.px\(\d+\)\n/.test(ax), "axis compact: the line stands at one height in every state")
    assert(!/stageH:[^\n]*(count|listRows)/.test(ax), "axis compact: the panel's height does not follow the results")
    assert(/y: view\.lineY - view\.rise - baselineOffset/.test(ax) && /readonly property int foot: view\.rowH - view\.rise/.test(ax),
           "axis compact: the query and the selected row stand on one baseline")
    assert(/drawsSystem: true/.test(ax), "axis compact: System's categories are inside the panel")
    assert(!/font\.pixelSize: line\.sel/.test(ax), "axis compact: the selected row keeps its size")
  }
  for (const file of ["FormView.qml", "FormSheet.qml", "FormSystemBar.qml"]) {
    const src = fs.readFileSync(path.join(root, file), "utf8")
    eq(englishIn(src).concat(phrasesIn(src)), [], file + ": no English written into its text")
    assert(!/KeySheet\.CHEATSHEET/.test(src), file + ": the key sheet comes translated")
  }
  const en = JSON.parse(fs.readFileSync(path.join(root, "i18n/en.json"), "utf8"))
  eq([en["forms.compact"], en["forms.full"], en["settings.form"]], ["Compact", "Full screen", "Form"], "the forms' names are in the catalog")
  const bar = fs.readFileSync(path.join(root, "BarWidget.qml"), "utf8")
  assert(/key: "style:form", label: tr\("settings\.form"\), value: formName\(/.test(bar), "the bar popup's Form row is translated")
  eq(Settings.cardPlacement({ anchorX: "center", anchorY: "top", offsetX: 0, offsetY: 0.2 }, 1000, 800, 400, 300, 10), { x: 300, y: 160 },
     "a card-sized view stands where the card would")
  eq(Settings.cardPlacement({ anchorX: "right", anchorY: "bottom", offsetX: 0, offsetY: 0 }, 1000, 800, 400, 300, 10), { x: 590, y: 490 },
     "kept inside the screen's margin")
  assert(KeySheet.CHEATSHEET.some(g => g.keys.some(k => k[0] === "alt F")), "the key sheet has Alt+F")
}

// Forms: the passage (Menu.qml, FormMotion.qml)
{
  const fs = require("fs")
  const menuQml = fs.readFileSync(path.join(root, "Menu.qml"), "utf8")
  const motion = fs.readFileSync(path.join(root, "FormMotion.qml"), "utf8")
  assert(/if \(event\.key === Qt\.Key_F\) return event\.isAutoRepeat \|\| root\.switchFormKey\(\)/.test(menuQml), "Alt+F changes form, once while it is held")
  assert(/settingsStore\.saveStyle\("form", root\.formSetting\)/.test(menuQml), "the form is saved when the menu closes")
  // Alt+F's hint stays with the launcher: a picker summoned over it starts clean.
  assert(/function openDmenu\(payload\) \{\n\s*requestSerial \+= 1\n\s*root\.leaveLauncher\(\)/.test(menuQml)
         && /function openKeybindings\(\) \{\n\s*requestSerial \+= 1\n\s*root\.leaveLauncher\(\)/.test(menuQml)
         && /function leaveLauncher\(\) \{[^}]*root\.positionHint = ""\s*root\.dropPassage\(\)/.test(menuQml),
         "a picker does not carry the launcher's hint, nor a change of form under way")
  assert(/if \(opened\) return\n\s*root\.dropPassage\(\)/.test(menuQml), "closing ends a change of form")
  // The view built ahead: a Loader turned synchronous while it compiles loses
  // the properties it was given, so one not ready is put again.
  assert(/function put\(f, ahead\) \{[^}]*viewSlot\.source = ""\n\s*viewSlot\.asynchronous = ahead/.test(menuQml) && !/\.asynchronous = false/.test(menuQml) && /status !== Loader\.Ready\)\) lookViewLoader\.slot\(hit\)\.put\(file, false\)/.test(menuQml),
         "a view still being built, or one that failed, is built again")
  // A form or look changed while the menu was closed (the bar popup) is read
  // before the menu shows, so its first frame is not the old one.
  const store = fs.readFileSync(path.join(root, "SettingsStore.qml"), "utf8")
  assert(/visible: root\.opened && root\.rowsLoaded && !root\.styleWait/.test(menuQml), "the panel waits for a style.json read")
  assert(/settingsStore\.loadStyle\(\)\n[^]*?root\.styleWait = settingsStore\.styleReading/.test(menuQml), "opening waits only while a read is under way")
  assert(/Timer \{ id: styleWaitEnd; interval: \d+; onTriggered: root\.styleWait = false \}/.test(menuQml), "a read that hangs stops holding it")
  assert(/store\.applyStyle\(styleReadOut\.text, exitCode, exitStatus\)\n\s*store\.menu\.styleWait = false/.test(store), "the read lets go once applied")
  // Nothing is scaled for good: copies of the text fly, the forms stand at
  // their own size; only x, y, scale, rotation and opacity animate.
  assert(!/Scale \{/.test(menuQml) && !/Scale \{/.test(motion), "no Scale transform")
  assert(!/layer\.enabled/.test(motion), "the passage renders no layers")
  // The hand-off: the ground never lets the desktop through as the new form
  // comes in, the new form is read only once it stands still, and the copies
  // are drawn as the parts they stand for.
  assert(!/opacity: 1 - formMotionLayer\.reveal/.test(menuQml), "the ground does not fade out under the incoming form")
  assert(!/formMotionLayer\.start\(\)/.test(menuQml), "the new form is never read the moment it comes on show")
  assert(/if \(reading !== motion\.lastReading && motion\.tries < 30\)/.test(motion), "it is read once two readings agree")
  assert(/formMotionLayer\.prime\(\)/.test(menuQml) && /id: refine/.test(motion) && /running: motion\.active && !motion\.waiting && !motion\.turned && motion\.p < 0\.3/.test(motion),
         "the flight starts at once and corrects its destinations while the parts are near their start")
  // The full screen stays covered until the passage ends: a view may have no
  // ground of its own. And the card keeps its height under Alt+F's hint.
  assert(/opacity: box\.whole \? 1 : r >= 1 \? 0/.test(menuQml), "the ground covers a full screen to the end")
  assert(/footer\.hinting \? Math\.max\(footer\.keysHeight/.test(menuQml), "a hint keeps the keycaps' height")
  // A shrinking ground sets off with the last part and is slower than any.
  assert(/readonly property real ground: motion\.lead \+ 8 \* motion\.step/.test(motion)
         && /motion\.settle\(motion\.clamp\(\(p - motion\.ground\) \/ \(motion\.span \+ 0\.02\)\)\)/.test(motion),
         "no part is left outside a closing ground")
  // The hand-over keeps a word's brightness: copy and real part together are
  // as opaque as the part alone. And a route longer than the list's window is
  // read by the part of it you see.
  assert(/function part\(a, s\) \{ return s <= 0 \? 1 : s >= 1 \? 0 : a >= 0\.999 \? 1 : \(1 - s\) \/ \(1 - a \* s\) \}/.test(motion), "a copy gives way to as much of the part as shows")
  assert(/if \(name === "formRoute"\) \{\s*var rt = inView\(item\)/.test(motion), "a long route is still read")
  for (const k of ["r.caps = ", "r.spacing = ", "r.alpha = ", "r.cut = "])
    assert(motion.indexOf(k) >= 0, "a copy carries " + k.slice(2, -3))
  assert(/clip: true/.test(motion) && /bleed/.test(motion), "copies fly inside the ground")
  // The other form is built ahead, and sits out typing and tab changes.
  assert(/ViewSlot \{ id: slotA; index: 0 \}/.test(menuQml) && /ViewSlot \{ id: slotB; index: 1 \}/.test(menuQml), "two view slots")
  assert(/function onFilterTextChanged\(\) \{ lookViewLoader\.letGo\(\) \}/.test(menuQml)
         && /function onActiveTabChanged\(\) \{ lookViewLoader\.letGo\(\) \}/.test(menuQml)
         && /function onAltHeldChanged\(\) \{ if \(root\.altHeld\) lookViewLoader\.spareFollows = true \}/.test(menuQml),
         "the view built ahead has rows only from Alt going down until you type or change tab")
  assert(/value: viewSlot\.follows \? displayModel : lookViewLoader\.noRows/.test(menuQml), "a view without them has none")
  // Its entrance plays when the menu opens, not when a change of form brings it in.
  const axis = fs.readFileSync(path.join(root, "AxisView.qml"), "utf8")
  assert(/if \(axis\.menu\.viewEntering\(axis\)\) axis\.drawLines\(\)/.test(axis), "Axis draws its lines in only as the menu opens")
}

console.log(pass + " passed, " + fail + " failed")
if (fail > 0) process.exit(1)
