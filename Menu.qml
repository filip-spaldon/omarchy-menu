import Quickshell
import Quickshell.Io
import Quickshell.Wayland
import Quickshell.Hyprland
import QtQuick
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Settings.js" as Settings
import "MenuModel.js" as MenuModel
import "KeySheet.js" as KeySheet
import "Looks.js" as Looks
import "Tabs.js" as Tabs
import "AllTiles.js" as AllTiles
import "Pinned.js" as Pinned
import "AppCategories.js" as AppCategories
import "FileSearch.js" as FileSearch
import "Clipboard.js" as Clipboard
import "SystemShortcuts.js" as SystemShortcuts
import "Strings.js" as Strings
import "ai/AiBackend.js" as AiBackend

Item {
  id: root

  readonly property bool perfEnabled: Quickshell.env("OMNI_MENU_PERF") === "1"
  property int perfGeneration: 0
  property int perfRebuilds: 0
  property real perfRebuildMs: 0
  property real perfRouteStart: 0

  // One animation tick once the panel is visible; no swap/presentation feedback.
  FrameAnimation {
    running: root.perfRouteStart !== 0 && panel.visible
    onTriggered: {
      var elapsed = Date.now() - root.perfRouteStart
      root.perfRouteStart = 0
      console.info("omni-perf openRoute_to_visible_animation_tick_ms", elapsed)
    }
  }

  // Injected by omarchy-shell when this plugin is summoned.
  property string omarchyPath: Quickshell.env("OMARCHY_PATH")
  property var shell: null
  property var manifest: null

  // Plugin lifecycle hooks. The host calls open(payloadJson) after
  // `omarchy-shell shell summon omarchy.menu ...` and close() when hidden.
  property string pendingInitialMenu: "root"

  // How deep open() is nested. A row's action may summon this menu again
  // (Omarchy 4.6's Keybindings row does); runAction hands that straight back
  // to open(), and anything that still loops stops here instead of
  // overflowing the stack and freezing the shell.
  property int openDepth: 0

  function open(payloadJson) {
    if (root.openDepth >= 3) {
      console.warn("omarchy-menu-omni: ignoring a nested open: " + String(payloadJson || "").slice(0, 120))
      return
    }
    root.openDepth += 1
    try { root.openPayload(payloadJson) } finally { root.openDepth -= 1 }
  }

  function openPayload(payloadJson) {
    var payload = ({})
    try { payload = JSON.parse(payloadJson || "{}") } catch (e) { payload = ({}) }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) payload = ({})

    // Re-read here rather than watching the files: a live edit still lands
    // without restarting the shell, and an unchanged file is compared and
    // dropped before anything is rebuilt.
    root.loadMenuSources()

    if (payload.fontFamily) root.fontFamily = payload.fontFamily

    if (payload.mode === "keybindings") {
      root.openKeybindings()
    } else if (payload.mode === "select" || payload.mode === "input") {
      root.openDmenu(payload)
    } else {
      root.openRoute(payload.initialMenu || payload.menu || "root")
    }
  }

  function close() {
    root.cancel()
  }

  function refresh() {
    root.loadMenuSources()
    return "ok"
  }

  function ping() { return "ok" }

  property string fontFamily: Style.font.menuFamily
  // JSONC menu definitions. The shell parses both at startup and merges
  // the user file on top of the defaults, so the keybind → IPC → visible
  // path doesn't have to shell out to bash + jq on every open.
  property string defaultMenuPath: omarchyPath + "/default/omarchy/omarchy-menu.jsonc"
  property string userMenuPath: Quickshell.env("HOME") + "/.config/omarchy/extensions/omarchy-menu.jsonc"
  // Display language for the shipped rows: the one Commons.I18n follows
  // (~/.config/omarchy/language, which omarchy-language owns; a missing file
  // means English), so they switch together with every other string. The
  // catalog at default/i18n/<code>/menu.json is applied to the default items
  // before the user extension merges on top, so a user's own rows and
  // retitles always win.
  readonly property string language: Commons.I18n.language
  property var menuCatalog: ({})
  // Omni's own strings: i18n/<code>.json, under the same language. tr and
  // trn read a key (Strings.js: Omarchy's catalog first for the strings it
  // shares, then Omni's); `strings` hands them to the JS models, which write
  // their rows' text with t(key, english), tn(key, count, forms),
  // number(value) and monthShort(index).
  Commons.Translations { id: omniCatalog; directory: Qt.resolvedUrl("i18n") }
  function tr(key, english) { return Strings.translate(key, english, Commons.I18n.t, omniCatalog.t) }
  function trn(key, count, english) { return Strings.translatePlural(key, count, english, Commons.I18n.tn, omniCatalog.tn) }
  // %1, %2, ... filled in one pass, unlike chained .arg(): a value that
  // itself holds "%1" (a query, a file name) is never filled again.
  function trArgs(key, args) { return Strings.fill(root.tr(key), args) }
  readonly property var strings: ({
    t: root.tr, tn: root.trn, number: Commons.I18n.formatNumber,
    monthShort: function(index) { return Qt.locale(Commons.I18n.formatLocale).monthName(index, Locale.ShortFormat) }
  })
  // Bumped when either catalog changes, so memoized rows are written again.
  property int stringsRevision: 0
  property var defaultMenuItems: []
  property var userMenuItems: []
  // The bytes each source last yielded. Compared before anything is rebuilt so
  // re-reading on open is cheap when nothing was edited.
  property string defaultMenuRaw: ""
  property string userMenuRaw: ""
  property bool opened: false
  property string mode: "menu"
  readonly property bool dmenuActive: mode === "select" || mode === "input" || mode === "keybindings"
  property string dmenuPrompt: ""
  property var dmenuOptions: []
  property bool dmenuMultiple: false
  property var dmenuSelected: []
  // What the last confirmed change applied; a failed change returns the checks here.
  property var dmenuSaved: []
  property string dmenuChangeKey: ""
  property var dmenuOnChange: []
  property string selectionFile: ""
  property string doneFile: ""
  property int dmenuWidth: 300
  property int dmenuMaxHeight: 0
  property bool requestActive: false
  property bool rowsLoaded: false
  property string activeMenu: "root"
  // Launcher tabs. Only the menu proper has them: a dmenu request (emoji,
  // keybindings, anything piping options through omarchy-menu-select) is
  // somebody else's picker and keeps its plain list.
  property string activeTab: "all"
  // The screen the menu is on: the focused monitor when it opens, or when a
  // shortcut is pressed from another monitor while it is open.
  property var menuScreen: null
  readonly property bool onFocusedMonitor: !root.menuScreen || !Hyprland.focusedMonitor
    || root.menuScreen.name === Hyprland.focusedMonitor.name

  function focusedScreen() {
    var monitor = Hyprland.focusedMonitor
    if (!monitor) return null
    var screens = Quickshell.screens
    for (var i = 0; i < screens.length; i++) if (screens[i].name === monitor.name) return screens[i]
    return null
  }

  function followFocusedMonitor() {
    var target = root.focusedScreen()
    if (target) root.menuScreen = target
  }
  property string rootShortcutReturnTab: ""
  onActiveTabChanged: if (root.activeTab !== "system") root.rootShortcutReturnTab = ""
  readonly property bool tabsActive: !root.dmenuActive
  // Command mode: a query that starts with "/" asks for an answer only --
  // `/2+3`, `/100 km to miles`, `/password`, `/shell ls` -- and the list
  // shows the answers alone, with no apps, files or menu entries mixed in.
  // Without the slash the same text is an ordinary search that still puts
  // any answer on top. answerQuery is the text the answer builders read.
  readonly property bool commandMode: root.tabsActive && /^\s*\//.test(root.filterText) && !aiCtl.isAiMode
  readonly property string answerQuery: root.filterText.replace(/^\s*\//, "").trim()
  // Answer forms: a conversion or sum on show ("100 eur to usd", "20% off
  // 50", "40 hours in work days") draws its values as fields, and Tab steps
  // into them to retype one value without touching the rest. answerForm is
  // { kind, fields: [{ start, end, kind }] } (MenuModel.answerFormFields), or
  // null; formField is the focused field, -1 while the line is plain text.
  // filterText stays the only state: a field is a span of it, and an edit is
  // a splice (MenuModel.editFormField). While a field is focused the spans are
  // carried through the edit rather than re-derived, so a field emptied on the
  // way to a new value does not end the form.
  property var answerForm: null
  property int formField: -1
  // A freshly focused field is replaced by the first key typed into it.
  property bool formFresh: false
  // Set around the form's own writes to filterText; any other write (paste,
  // Ctrl+U, a tab switch) leaves the form.
  property bool formWriting: false
  readonly property bool formEditing: root.formField >= 0 && root.answerForm !== null
  readonly property var answerFormSegments: root.answerForm ? MenuModel.formSegments(root.filterText, root.answerForm.fields) : []
  // Search cursor look, from state.json (SettingsStore.qml).
  // Whether a caret belongs in the search line at all, and whether it is lit
  // at this moment (cursorBlink). A view draws its own; these say when.
  readonly property bool caretWanted: root.opened && root.cursorStyle !== "none" && (root.cursorWhenEmpty || root.filterText !== "")
  readonly property bool caretOn: !root.cursorBlink || cursorBlink.on
  property string cursorStyle: "block"
  property bool cursorBlink: true
  // "cursorWhenEmpty": false hides the cursor until something is typed.
  property bool cursorWhenEmpty: true
  // state.json "commandsWithoutSlash": false makes answers (math, units,
  // password, shell, kill, ai...) answer only after "/"; plain text is then
  // purely a search. Default true: plain text also shows any answer on top.
  property bool commandsWithoutSlash: true
  // Search roots (Roots.js, normalized) and zoxide in the file ranking:
  // "off", "rank" (frecent folders rise) or "results" (and join the
  // results); zoxideAdd records folders opened from here as visits.
  property var searchRoots: []
  property string zoxideMode: "rank"
  property bool zoxideAdd: true
  // All with nothing typed is just the search field and the tab chips: the
  // card is a prompt, and picking a tab or typing is what opens it up.
  readonly property bool compact: root.tabsActive && root.activeTab === "all" && !root.filterText.trim() && !root.cheatOpen

  // System as two panes, like a settings app: the top-level categories on the
  // left, the highlighted category's items on the right, updating as the
  // left side is browsed. Only while nothing is typed -- a search is a flat,
  // sectioned list as everywhere else. systemPane is where the keyboard is.
  // Typing keeps the panes and moves the selection in the tree to the best
  // matching entry (systemMatches, cycled with Ctrl+Up/Down); only a query
  // that matches no entry -- arithmetic, `shell ...`, a web search -- falls
  // back to the flat list of answers.
  property var systemMatches: []
  property int systemMatchIndex: 0
  readonly property bool systemTwoPane: root.tabsActive && root.activeTab === "system" && !aiCtl.isAiMode && !root.commandMode
    && (!root.filterText.trim() || root.systemMatches.length > 0)
  // System > Snapshots lists "Snapshot 12" with its date and description
  // under it, browsing or not.
  readonly property bool snapshotMenuOpen: root.mode === "menu" && !!root.items[root.activeMenu]
    && root.items[root.activeMenu].provider === "snapshots"
  readonly property bool systemShortcutsNeeded: root.opened && root.tabsActive && root.activeTab === "system"
  property var systemBindings: null
  // What `omarchy-menu-keybindings --records` says each exec bind runs.
  // Hyprland 0.57 reports a Lua bind's command only as a reference, so the
  // System hints match commands from here (SystemShortcuts.parseRecords).
  property var systemRecords: null
  onSystemShortcutsNeededChanged: {
    root.systemBindings = null
    if (root.systemShortcutsNeeded) root.refreshSystemBindings()
  }

  function refreshSystemBindings() {
    if (systemShortcutProc.running) {
      systemShortcutProc.refreshPending = true
      return
    }
    systemShortcutProc.command = root.boundedCommand("hyprctl -j binds 2>/dev/null", 2, 262144)
    systemShortcutProc.running = true
  }

  function systemShortcutHint(itemId, kind, action) {
    return root.systemTwoPane ? SystemShortcuts.hintFor(root.systemBindings, itemId, kind, action, root.systemRecords) : ""
  }

  Process {
    id: systemShortcutProc
    property bool refreshPending: false
    stdout: StdioCollector { id: systemShortcutOut; waitForEnd: true }
    onExited: function(exitCode, exitStatus) {
      if (systemShortcutProc.refreshPending) {
        systemShortcutProc.refreshPending = false
        if (root.systemShortcutsNeeded) Qt.callLater(root.refreshSystemBindings)
      } else if (root.systemShortcutsNeeded && exitCode === 0 && !exitStatus) {
        root.systemBindings = SystemShortcuts.parseBindings(systemShortcutOut.text)
      }
    }
  }
  property string systemPane: "left"
  property int systemCategoryIndex: 0
  readonly property var systemCategories: root.systemTwoPane ? root.systemCategoryRows(root.layoutSerial) : []

  readonly property string homeDir: Quickshell.env("HOME")
  readonly property bool isAiMode: aiCtl.isAiMode

  // Apps as a grid or a list (Ctrl+G), remembered across opens and restarts
  // under the XDG state directory. Not next to this file: the shell watches
  // every plugin directory with inotify and reloads *all* plugins -- bar,
  // panels, widgets -- on any write there, so saving a preference into it
  // looked like the whole shell restarting.
  property string appsView: "list"
  readonly property bool gridActive: root.tabsActive && !root.commandMode && root.activeTab === "apps" && root.appsView === "grid"
  // state.json "allAppsView": All's Apps section, while searching, as list
  // rows ("list") or as strips of tiles ("grid"). allTiles is AllTiles.layout
  // of the rows on show ([] when none is a tile), set by rebuildDisplay.
  property string allAppsView: "list"
  property var allTiles: []
  readonly property bool allTilesShown: root.allTiles.length > 0
  // An app tile's size, per look (lookStates): the Apps grid's cells and
  // All's strips both use it.
  property int tileBaseWidth: 112
  property int tileBaseHeight: 104
  readonly property int tileWidth: Math.round(Style.space(root.tileBaseWidth) * root.menuFontScale)
  readonly property int tileHeight: Math.round(Style.space(root.tileBaseHeight) * root.menuFontScale)
  // A full-screen view lays the tiles out in its own column (its
  // tileAreaWidth) and says how many fit across its grid (gridColumns).
  readonly property real tileAreaWidth: root.overlayActive && lookViewLoader.item && lookViewLoader.item.tileAreaWidth > 0
    ? lookViewLoader.item.tileAreaWidth : resultList.width
  readonly property int gridColumns: root.overlayActive && lookViewLoader.item && lookViewLoader.item.gridColumns > 0
    ? lookViewLoader.item.gridColumns : appGrid.columns
  // The pinned strip's rows end padded to whole rows of the grid on show.
  onGridColumnsChanged: if (root.gridActive && root.pinnedCount > 0) root.rebuildDisplay(true)
  // Tiles as wide as the Apps grid's at least, stretched to fill the row.
  readonly property int allTileColumns: Math.max(1, Math.floor(root.tileAreaWidth / Math.max(1, root.tileWidth)))
  readonly property int allTileHeight: root.tileHeight
  // The strips and the Apps section's size follow the column count. (A new
  // allAppsView arrives with a state.json read, which rebuilds anyway.)
  onAllTileColumnsChanged: if (root.allTiles.length > 0 && !root.dmenuActive) root.rebuildDisplay(true)

  // A view that draws each row as a row of its own (the forms' views,
  // plainRows) gets All's app strips and the Apps tab's pinned strip as
  // plain rows, so the arrows step through them row by row, as drawn.
  readonly property bool tilesDrawn: !(root.overlayActive && lookViewLoader.item && lookViewLoader.item.plainRows === true)
  // Rebuilt only where tiles are, or would be, laid out: every other list
  // is the same either way, and a change of form should not rebuild it.
  onTilesDrawnChanged: if (!root.dmenuActive && root.tilesMatter()) root.rebuildDisplay(true)
  function tilesMatter() {
    return root.allTiles.length > 0 || (root.activeTab === "all" && root.allAppsView === "grid")
      || (root.activeTab === "apps" && root.pinnedCount > 0 && root.appsView !== "grid")
  }

  function allTileAt(index, _serial) {
    return root.allTiles[index] || null
  }

  function allTileRowHeight(index) {
    var info = root.allTiles[index]
    return AllTiles.stripHeight(info, index, root.allTileHeight, root.rowSpacing, root.stripPad(info))
  }

  // state.json "pinnedApps": desktop ids in pin order (Pinned.js). The Apps
  // tab shows the installed ones as a highlighted strip above every app while
  // nothing is typed: in the list as one block of tiles (AllTiles.layout's
  // block), in the grid as its first rows, padded out to whole rows by empty
  // cells the cursor steps over. pinnedCount is how many are on show (set by
  // rebuildDisplay), 0 when the strip is not.
  property var pinnedApps: []
  property int pinnedCount: 0
  readonly property string pinnedSection: "pinned"
  readonly property int pinnedStripPad: Style.space(6)
  // The strip's tint and outline: the theme accent, faint enough under the
  // cursor's own highlight to read in light and dark themes alike.
  readonly property color pinnedBackground: Qt.rgba(Commons.Color.accent.r, Commons.Color.accent.g, Commons.Color.accent.b, 0.10)
  readonly property color pinnedBorder: Qt.rgba(Commons.Color.accent.r, Commons.Color.accent.g, Commons.Color.accent.b, 0.55)

  function stripPad(info) {
    return info && info.lines ? root.pinnedStripPad : 0
  }

  // Pinned or not, whatever copy of the app is asked about.
  function isAppPinned(appId) {
    return !!appId && Pinned.isPinned(root.pinnedApps, appId)
  }

  function pinnedEntry(id) {
    var entry = root.item("apps." + id)
    return entry && entry.kind === "app" ? entry : null
  }

  function pinnedRows() {
    var ids = Pinned.shown(root.pinnedApps, function(id) { return root.pinnedEntry(id) !== null })
    var rows = []
    for (var i = 0; i < ids.length; i++) {
      var entry = root.pinnedEntry(ids[i])
      rows.push(root.displayRow(entry, entry.description, 0, root.pinnedSection))
    }
    return rows
  }

  // The selected row when it is an application of the Apps tab, else null.
  function selectedAppRow() {
    if (!root.tabsActive || root.commandMode || root.activeTab !== "apps" || !root.cursorActive) return null
    if (root.selectedIndex < 0 || root.selectedIndex >= displayModel.count) return null
    var row = displayModel.get(root.selectedIndex)
    return row && row.kind === "app" ? row : null
  }

  // The row of `itemId` in the strip (inStrip) or in the list under it, -1
  // when there is none.
  function indexOfAppRow(itemId, inStrip) {
    for (var i = 0; i < displayModel.count; i++) {
      var row = displayModel.get(i)
      if (row.itemId === itemId && (row.section === root.pinnedSection) === inStrip) return i
    }
    return -1
  }

  // Ctrl+P: pin the selected app or unpin it. The cursor stays on the app
  // where it was picked, or on its list row once it leaves the strip.
  function togglePinSelected() {
    var row = root.selectedAppRow()
    if (!row) return
    var next = Pinned.toggle(root.pinnedApps, row.appId)
    if (JSON.stringify(next) === JSON.stringify(root.pinnedApps)) return
    if (!settingsStore.saveState("pinnedApps", next)) return
    var itemId = row.itemId
    var inStrip = row.section === root.pinnedSection && Pinned.isPinned(next, row.appId)
    root.pinnedApps = next
    root.rebuildDisplay()
    var at = root.indexOfAppRow(itemId, inStrip)
    if (at >= 0) root.selectedIndex = at
  }

  // Ctrl+Shift+arrows on a pinned app: one place earlier or later.
  function movePinnedSelected(delta) {
    var row = root.selectedAppRow()
    if (!row || row.section !== root.pinnedSection) return
    var shown = Pinned.shown(root.pinnedApps, function(id) { return root.pinnedEntry(id) !== null })
    var next = Pinned.move(root.pinnedApps, row.appId, delta, shown)
    if (JSON.stringify(next) === JSON.stringify(root.pinnedApps)) return
    if (!settingsStore.saveState("pinnedApps", next)) return
    var itemId = row.itemId
    root.pinnedApps = next
    root.rebuildDisplay()
    var at = root.indexOfAppRow(itemId, true)
    if (at >= 0) root.selectedIndex = at
  }

  // state.json "appCategories" (Settings.appCategories): the Apps tab's
  // category filter, off by default. On, the groups its apps are in
  // (AppCategories.js) are a row of chips under the tabs, drawn by FileBar in
  // every look; Ctrl+F cycles them, a click picks one, and every open starts
  // on All. Typing searches within the chosen group, and the pinned strip is
  // All's alone. appCategoryChoices is what mergeAppRows found on offer.
  property bool appCategories: false
  property string appCategory: AppCategories.ALL
  property var appCategoryChoices: AppCategories.shownGroups([])

  function setAppCategory(id) {
    if (!root.appCategories) return
    var next = AppCategories.keptGroup(root.appCategoryChoices, id)
    if (next === root.appCategory) return
    panel.freezeCardTop()
    root.appCategory = next
    if (root.activeTab !== "apps") return
    root.selectedIndex = 0
    root.rebuildDisplay()
  }

  function cycleAppCategory() {
    root.setAppCategory(AppCategories.nextGroup(root.appCategoryChoices, root.appCategory))
  }
  readonly property string cacheHome: Quickshell.env("XDG_CACHE_HOME") || (root.homeDir + "/.cache")
  readonly property string stateDir: (Quickshell.env("XDG_STATE_HOME") || (root.homeDir + "/.local/state")) + "/omarchy-menu-omni"

  // Per-user ordering, also from state.json and hand-editable there:
  //   "tabOrder":    the tabs left to right, e.g. ["all","apps","system","files","folders"]
  //   "allSections": the order of All's result sections, e.g. ["apps","system","files","folders"]
  //   "disabledTabs": tabs switched off, e.g. ["files","folders"]; a disabled
  //                  tab also drops out of All, and if the "openTab" tab
  //                  is off, SUPER + SPACE opens the first tab that is on
  //   "allSectionsOff": sections All does not search, e.g. ["files","folders"];
  //                  the tabs themselves stay
  // Unknown ids are ignored and missing ones appended, so an ordering edit
  // can reorder but never hide a tab -- only disabledTabs does that. The file
  // is re-read on every open.
  property var tabOrder: Tabs.DEFAULT_TAB_ORDER
  property var allSectionOrder: Tabs.DEFAULT_ALL_SECTIONS
  property var disabledTabs: []
  property var allSectionsOff: []
  // state.json "openTab": the tab SUPER + SPACE opens on, "first" (the first
  // tab of tabOrder that is on) or a tab id (Tabs.openTabFor). Other routes
  // keep their own tab.
  property string openTab: "first"
  // Set while the bare summon's tab was picked from the last state.json read:
  // the re-read on open can still change it (SettingsStore.applyState), until
  // the user switches tab or types.
  property bool openTabPending: false
  onFilterTextChanged: {
    if (root.perfEnabled) {
      root.perfGeneration++
      root.perfRebuilds = 0
      root.perfRebuildMs = 0
    }
    if (root.filterText) root.openTabPending = false
    if (!root.formWriting && root.formField >= 0) {
      root.formField = -1
      root.formFresh = false
    }
  }
  readonly property var orderedTabs: Tabs.visibleTabs(root.tabOrder, root.disabledTabs, root.activeTab)
    .map(function(tab) { return { id: tab.id, label: root.tr("tabs." + tab.id), icon: tab.icon } })

  function tabEnabled(id) {
    return root.disabledTabs.indexOf(id) < 0
  }

  // Whether All searches a section: it is one of All's sections (never
  // Clipboard), its tab is on and it is not left out.
  function inAll(id) {
    return Tabs.DEFAULT_ALL_SECTIONS.indexOf(id) >= 0 && root.tabEnabled(id) && root.allSectionsOff.indexOf(id) < 0
  }

  property string filterText: ""
  property int selectedIndex: 0
  property bool cursorActive: false
  property int requestSerial: 0
  property int applySerial: 0
  property var items: ({})
  property var itemOrder: []
  property var navStack: []
  property var providersLoaded: ({})
  property var providerQueue: []
  property int providerRevision: 0

  // Shared application engine (entries, hidden filters, icons, launch,
  // removal), owned by the shell and also used by the standalone launcher.
  readonly property var appLibrary: root.shell ? root.shell.appLibrary : null
  property bool deleteConfirmOpen: false
  property var deleteTarget: null
  onOpenedChanged: {
    root.altHeld = false
    root.ctrlHeld = false
    root.cheatOpen = false
    if (opened) return
    root.dropPassage()
    root.perfRouteStart = 0
    root.rootShortcutReturnTab = ""
    if (root.launcherPositionMoved) {
      root.launcherPositionMoved = false
      settingsStore.savePosition(root.launcherPosition)
    }
    // Otherwise the next open would show where the card went last time.
    positionHintEnd.stop()
    root.positionHint = ""
    if (root.lookSwitched) {
      root.lookSwitched = false
      settingsStore.saveStyle("look", root.look)
    }
    if (root.formSwitched) {
      root.formSwitched = false
      settingsStore.saveStyle("form", root.formSetting)
    }
    deleteConfirmOpen = false
    deleteTarget = null
    answerEngine.utilityAnswers = ({})
    fileCtl.cancelFileSearch()
    aiCtl.aiCancel()
    aiCtl.aiSession = AiBackend.snapshot()
    fileCtl.fileResults = []
    fileCtl.fileResultsKey = ""
    fileCtl.fileResultsScope = ""
  }




  // Bound to the central [menu] section in shell.toml via Color.qml.
  // Each color already includes its alpha companion (composed in the
  // singleton), so consumers can drop them straight into a Rectangle.
  property color background: Commons.Color.menu.background
  property color foreground: Commons.Color.menu.text
  property color border: Commons.Color.menu.border
  property var borderSpec: Border.surfaceSpec("menu", "border", border, Math.max(1, Style.space(2)))
  property color scrim: Commons.Color.menu.scrim
  property color selectedBackground: Commons.Color.menu.selectedBackground
  property color selectedText: Commons.Color.menu.selectedText
  property color selectedBorder: Commons.Color.menu.selectedBorder
  property var selectedBorderSpec: Border.surfaceSpec("menu", "selected-border", selectedBorder, 0)
  // The selection mark (result rows, System categories): a theme's own
  // [menu] selected-* colours when it sets them, else an accent tint and edge.
  // Every theme's shell.toml carries these keys from Omarchy's template, so
  // "sets" means differs from the template's value (foreground at 0.08,
  // accent, the active border at 0.25).
  function themeSets(key, templateValue, templateAlpha) {
    var v = Commons.Color.shellValues["menu." + key]
    if (typeof v !== "string" || v.length === 0) return false
    var a = Commons.Color.shellValues["menu." + key + "-alpha"]
    var sameAlpha = a === undefined || Number(a) === templateAlpha
    var sameValue = typeof templateValue === "string" ? v === templateValue : Qt.colorEqual(v, templateValue)
    return !(sameValue && sameAlpha)
  }
  readonly property color selectionFill: root.themeSets("selected-background", Commons.Color.foreground, 0.08) ? root.selectedBackground : Util.alpha(Commons.Color.accent, 0.13)
  readonly property color selectionEdge: root.themeSets("selected-border", "hyprland.active-border-foreground", 0.25) ? root.selectedBorder : Commons.Color.accent
  readonly property color selectionText: root.themeSets("selected-text", Commons.Color.accent, undefined) ? root.selectedText : root.foreground
  // --- Look ------------------------------------------------------------------
  // The dials this fork adds on top of the stock geometry. Everything below
  // derives from them, so a redesign is an edit here rather than a hunt
  // through the delegate. They are deliberately not themed: the shell's own
  // `Style` tokens are shared with the bar and every panel, and resizing the
  // menu should not resize those.
  //
  //   menuFontScale        multiplies every text and icon size in the card
  //   menuHeightFraction   most of the screen a dmenu picker's list may take
  //   launcherCardWidth    launcher width, in Style.space() units
  //   launcherBodyFraction launcher results area, as a share of the screen
  //   launcherPosition     where the launcher card sits (style.json "position",
  //                        or the older "top"; Alt+arrows move it)
  //
  // The launcher (every non-dmenu open) is a fixed-size card, so switching
  // tabs or typing never makes it jump; only the compact All prompt is
  // shorter.
  //
  // All of them come from style.json next to state.json (SettingsStore.qml),
  // re-read on every open; the values here are the fallbacks (styleDefaults there).
  property real menuFontScale: 1.0
  property real menuHeightFraction: 0.7
  property int launcherCardWidth: 560
  property real launcherBodyFraction: 0.6
  // Where the launcher card sits (Settings.stylePosition): the screen edge it
  // is pinned to, or the centre, and how far from it. Moved with the
  // keyboard and saved on close.
  property var launcherPosition: Settings.DEFAULT_POSITION
  property bool launcherPositionMoved: false
  // false: the results area fits its rows (up to launcherBodyFraction), as the
  // stock menu does; true: it always takes launcherBodyFraction, so the card
  // never changes size while typing or switching tabs.
  property bool launcherFixedHeight: false
  // The tab highlight's slide and pop (Settings.tabAnim has the keys).
  property var tabAnim: Settings.TAB_ANIM_DEFAULTS

  // Alt+arrows snap the launcher across a 3x3 grid, Alt+Shift+arrows nudge
  // it, Alt+0 or Alt+Home puts it back; saved when the menu closes. The
  // launcher only: a dmenu picker stays centred.
  function moveLauncher(event) {
    if (!root.tabsActive || !(event.modifiers & Qt.AltModifier)) return false
    var next = null
    if (event.key === Qt.Key_0 || event.key === Qt.Key_Home) {
      next = Settings.DEFAULT_POSITION
    } else {
      var dx = event.key === Qt.Key_Left ? -1 : event.key === Qt.Key_Right ? 1 : 0
      var dy = event.key === Qt.Key_Up ? -1 : event.key === Qt.Key_Down ? 1 : 0
      if (!dx && !dy) return false
      next = (event.modifiers & Qt.ShiftModifier)
        ? Settings.nudgePosition(root.launcherPosition, dx, dy)
        : Settings.snapPosition(root.launcherPosition, dx, dy)
    }
    // A centred card frozen mid-search would otherwise hold its old line.
    panel.cardTop = -1
    root.launcherMoving = true
    launcherMoveEnd.restart()
    root.launcherPosition = next
    root.launcherPositionMoved = true
    root.positionHint = Settings.positionLabel(next, root.strings) + " · " + root.tr("position.resetHint")
    root.hintAtEnd = false
    positionHintEnd.restart()
    return true
  }

  // true for the moment a key move runs, so only that slides the card:
  // opening, typing and resizing keep placing it straight away.
  property bool launcherMoving: false
  // style.json "moveMs" / "moveEasing" (Settings.moveAnim).
  property var moveAnim: Settings.MOVE_DEFAULTS
  readonly property int launcherMoveMs: root.moveAnim.moveMs
  readonly property int launcherMoveEasing: ({
    OutCubic: Easing.OutCubic, OutQuad: Easing.OutQuad, OutQuart: Easing.OutQuart,
    OutQuint: Easing.OutQuint, OutExpo: Easing.OutExpo, OutSine: Easing.OutSine,
    OutCirc: Easing.OutCirc, InOutQuad: Easing.InOutQuad, InOutCubic: Easing.InOutCubic,
    InOutSine: Easing.InOutSine, OutBack: Easing.OutBack, Linear: Easing.Linear
  })[root.moveAnim.moveEasing] ?? Easing.InOutQuad
  // Where the card went, shown in place of the prompt or footer for a moment.
  property string positionHint: ""
  // The hint is the new form's name (Alt+F): it stands at the end of the
  // search line, where Classic's full screen has it, and not in place of the
  // prompt, whose words are in flight from one form to the other.
  property bool hintAtEnd: false

  Timer {
    id: launcherMoveEnd
    interval: root.launcherMoveMs + 60
    onTriggered: root.launcherMoving = false
  }

  Timer {
    id: positionHintEnd
    interval: 1500
    onTriggered: root.positionHint = ""
  }
  // A picker summoned over the launcher (a script's select or input, the
  // keybindings) is another screen: the launcher's hint does not follow it.
  function leaveLauncher() {
    positionHintEnd.stop()
    root.positionHint = ""
    root.dropPassage()
  }

  // Row height follows the font: the stock minimums (50 and 58) were sized for
  // full-size text and would otherwise hold the rows tall while the labels
  // shrank inside them, which reads as padding rather than a smaller menu.
  readonly property int menuRowFloor: Math.round(Style.space(50) * root.menuFontScale)
  readonly property int menuDetailRowFloor: Math.round(Style.space(58) * root.menuFontScale)

  // The icon column keeps its proportion to the glyph rather than staying at
  // the stock 36: a shrunken icon in a full-width slot leaves the labels
  // floating away from the edge.
  readonly property int iconSlotWidth: Math.round(Style.space(36) * root.menuFontScale)

  // Rows kept off the root list. Applications have their own binding
  // (SUPER + ALT + SPACE) and the submenu still opens by route, so the row was
  // only taking the first line of every visit to the root menu.
  //
  // Done here rather than with `"apps": {"when": "false"}` in the user JSONC:
  // that merge copies every field of the override, so an entry restating only
  // `when` blanks the label, icon, aliases and -- fatally -- the `apps`
  // provider, and restating them all freezes a packaged row that updates would
  // otherwise keep current.
  readonly property var rootHiddenIds: ["apps"]

  function hiddenFromList(entry) {
    return !!entry && root.rootHiddenIds.indexOf(entry.id) >= 0
  }

  // Applications live in the Apps tab (and the Apps section of All), so the
  // System tab is the menu without them: neither the Apps row nor any app.
  function isAppEntry(entry) {
    return !!entry && (entry.kind === "app" || entry.id === "apps")
  }

  readonly property int sectionHeaderHeight: root.scaledFont(Style.font.caption) + Style.space(14)

  // A row's label with the query's match in the accent colour (or as the
  // look marks it: full ink, underlined), or "" when
  // nothing matches. Everything else in the label is escaped
  // (MenuModel.highlight). Worked out once per row as the row goes into
  // displayModel (its "marked" role), not by a binding in ResultRow: such a
  // binding follows filterText, so on every keystroke the rows about to be
  // cleared worked out and laid out their labels again before the new rows
  // did the same -- the match paid for twice. And a delegate that imports a
  // .js file evaluates the whole file again for every row.
  readonly property string matchOpen: (root.matchUnderline ? "<u>" : "") + "<font color=\"" + (root.matchInk ? root.foreground : Commons.Color.accent) + "\">"
  readonly property string matchClose: "</font>" + (root.matchUnderline ? "</u>" : "")
  function markRow(row) {
    row.marked = !root.filterText || row.kind === "example" ? ""
      : MenuModel.highlight(row.label, root.filterText, root.matchOpen, root.matchClose)
    return row
  }

  // A look switch while open (Alt+L) can change how the match is marked:
  // mark the rows on show again.
  function remarkRows() {
    for (var i = 0; i < displayModel.count; i++) {
      var row = displayModel.get(i)
      displayModel.setProperty(i, "marked", root.markRow({ label: row.label, kind: row.kind }).marked)
    }
  }

  // style.json "look" (Looks.js): which design the launcher draws. dmenu
  // pickers always draw classic. Alt+L / Alt+Shift+L switch it live; the
  // switch is saved when the menu closes.
  property string look: Looks.DEFAULT_LOOK
  property bool lookSwitched: false
  readonly property string drawnLook: root.dmenuActive ? Looks.DEFAULT_LOOK : root.look
  function switchLook(event) {
    if (!root.tabsActive || !(event.modifiers & Qt.AltModifier)) return false
    // Held down, Alt+F changes the form once.
    if (event.key === Qt.Key_F) return event.isAutoRepeat || root.switchFormKey()
    if (event.key !== Qt.Key_L) return false
    root.dropPassage()
    // Among the looks that have the form on show, so the form stays.
    var keep = root.form
    root.look = Looks.cycleLook(root.look, (event.modifiers & Qt.ShiftModifier) ? -1 : 1, keep)
    root.lookSwitched = true
    if (root.formSetting !== keep) root.applyForm(keep)
    root.remarkRows()
    return true
  }

  // Forms (Looks.js FORMS): a look is drawn compact or full screen. style.json
  // "form" is the one wanted; a look without it yet is drawn in its native
  // one. A form that is not the look's native one is a view file of its own
  // (Looks.js FORM_VIEWS), drawn over the card the way Axis's view is.
  property string formSetting: ""
  property bool formSwitched: false
  // Holds the panel while style.json is read on open (openRoute).
  property bool styleWait: false
  Timer { id: styleWaitEnd; interval: 200; onTriggered: root.styleWait = false }
  readonly property string form: Looks.effectiveForm(root.look, root.formSetting)
  readonly property var formEntry: root.dmenuActive ? null : Looks.formView(root.look, root.formSetting)

  // Alt+F: the look's other form, live; saved on close.
  function switchFormKey() {
    // A press waiting for the passage under way to end counts as made.
    var from = root.formQueued ? Looks.otherForm(root.look, root.form) : root.form
    var nextForm = Looks.otherForm(root.look, from)
    root.hintAtEnd = nextForm !== from
    if (nextForm === from) {
      root.positionHint = root.trArgs(from === "full" ? "forms.noCompact" : "forms.noFull", [Looks.lookLabel(root.look)])
    } else {
      root.switchForm(nextForm)
      root.positionHint = root.formName(nextForm) + " · alt F " + root.formName(from).toLowerCase()
    }
    positionHintEnd.restart()
    return true
  }

  // A form's name in the display language.
  function formName(form) { return form === "full" ? root.tr("forms.full") : root.tr("forms.compact") }

  function applyForm(form) {
    root.formSetting = form
    root.formSwitched = true
  }

  // Changing form with the menu open is a passage, not a cut, and nothing
  // is scaled out of its own size for good: what both forms show (the
  // query, the tabs, the rows, the look's own marks) flies from its place in
  // the one to its place in the other (FormMotion.qml). The other form's
  // view is built ahead while the menu stands open, so the passage starts
  // at once.
  // Alt+F pressed as a passage was landing: the way back follows it.
  property bool formQueued: false
  // The card is the form being left: it stays drawn, rows and all, until the
  // passage ends, as a view left behind does (ViewSlot).
  property bool cardLeaving: false
  readonly property bool cardFilled: !root.overlayActive || root.cardLeaving
  // What draws the form on show, its frame, and whether it has laid out.
  function formSurface() {
    if (root.overlayActive && lookViewLoader.item)
      return { item: lookViewLoader.item, frame: panel.viewFrame(), ready: lookViewLoader.status === Loader.Ready, view: true,
               ground: { alpha: lookViewLoader.item.groundAlpha !== undefined ? lookViewLoader.item.groundAlpha : -1,
                         radius: lookViewLoader.item.groundRadius !== undefined ? lookViewLoader.item.groundRadius : -1 } }
    return { item: card, frame: panel.viewFrame(), ready: true, view: false }
  }
  // Whether a view showing now is the menu opening, so it plays its
  // entrance: the view on show, outside a passage. A view built ahead, or
  // one a change of form brings in, skips it (the passage is its entrance)
  // and stands as the entrance leaves it.
  function viewEntering(view) {
    return !formMotionLayer.active && !!view && !!view.parent && view.parent.isLive === true
  }
  // The form on show from now on, its view swapped in (built ahead, or now).
  function showForm(form) {
    root.applyForm(form)
    lookViewLoader.load()
    if (!root.overlayActive) resultList.forceLayout()
  }
  function switchForm(form) {
    // Again while a passage is under way: before the new form starts to show
    // the parts turn back where they are; after that it lands first, and the
    // way back follows.
    if (formMotionLayer.active) {
      if (formMotionLayer.canTurn) {
        root.showForm(form)
        formMotionLayer.turn()
      } else root.formQueued = form !== root.form
      return
    }
    // Nothing to play when closed, or while both forms are the card (an AI
    // answer, a command).
    if (!panel.visible || root.dmenuActive || aiCtl.isAiMode || root.commandMode) { root.applyForm(form); return }
    var s = root.formSurface()
    var marks = formMotionLayer.capture(s.item, s.frame)
    // The form left behind stays drawn and fades out itself: the change is
    // made at once, and the first reading of the new form too, so a form
    // that already stands still moves on the very next frame.
    root.cardLeaving = !s.view
    formMotionLayer.begin(marks, s.view, s.ground)
    root.showForm(form)
    formMotionLayer.prime()
  }
  // A passage ends (FormMotion.onActiveChanged).
  function passageEnded() {
    root.cardLeaving = false
    if (!root.formQueued) return
    root.formQueued = false
    Qt.callLater(root.switchForm, Looks.otherForm(root.look, root.form))
  }
  // A row by what it is, not where it stands, so the same result is matched
  // in both forms (FormMotion).
  function rowKey(index) {
    var r = index >= 0 && index < displayModel.count ? displayModel.get(index) : null
    return !r ? "" : [r.section === root.pinnedSection ? "pinned" : "", r.kind, r.appId || r.itemId || r.path || r.target, r.label].join("|")
  }
  // Cut short: the menu closes, or something else takes its place. The form
  // asked for last is the one kept.
  function dropPassage() {
    if (root.formQueued) { root.formQueued = false; root.applyForm(Looks.otherForm(root.look, root.form)) }
    formMotionLayer.cancel()
  }

  // What a look can change. Classic is these defaults; each other look sets
  // what it changes in its State in lookStates below, and draws whatever
  // only it has next to the classic piece it changes.
  property string lookRows: ""            // a row file of its own (classic rows then carry nothing of it)
  property bool alwaysNumbered: false     // rows always numbered; its rows show the numbers
  property bool selectionTint: true       // the gliding tint and edge on the selection
  property bool shortFooter: false        // three hints as text instead of keycaps
  property bool hairlineFrame: false      // a hairline instead of the theme's border
  property bool matchInk: false           // the match in full ink instead of the accent
  property bool matchUnderline: false     // the match underlined
  property bool searchGlyph: true         // the magnifier before the query
  property real queryScale: 1             // the query's size against the heading font
  property bool counts: true              // totals in section headers and on the tabs
  property bool quietMeta: false          // no match or result counters
  property string tabStyle: "chip"        // TabBar.qml
  property string tabCase: "title"
  property string filterTabStyle: root.tabStyle  // the Files / Folders filter row
  property bool headerLower: false        // section headers in lowercase
  property real headerOpacity: 0.45
  property int headerWeight: Font.DemiBold
  property real headerSpacing: 1
  property int headerIndent: root.rowReservedBorderLeft + Style.space(10)
  property bool categoryIcons: true       // System category icons
  property real categoryDim: 0.8          // System category labels when not picked
  // A full-screen view drawn instead of the card, for the result lists,
  // System's two panes and the "?" key sheet (its file, made with menu and
  // model). For what it has no design for (AI answers, commands) the card
  // comes back. A form's view also hands the Apps grid and the key sheet
  // back to the card, unless it draws them itself (drawsGrid, drawsSheet).
  property string lookView: root.formEntry ? root.formEntry.viewFile : ""
  readonly property bool viewDrawsGrid: !!lookViewLoader.item && lookViewLoader.item.drawsGrid === true
  readonly property bool viewDrawsSheet: !!lookViewLoader.item && lookViewLoader.item.drawsSheet === true
  readonly property bool overlayActive: root.lookView !== "" && root.tabsActive && !aiCtl.isAiMode
    && !root.commandMode
    && !(root.formEntry !== null && ((root.gridActive && !root.viewDrawsGrid) || (root.cheatOpen && !root.viewDrawsSheet)
                                     || lookViewLoader.status !== Loader.Ready))
  // A form's view placed like the card (viewScope "card") sits on the dimmed
  // desktop; a full-screen one covers it.
  readonly property bool viewCoversScreen: !root.formEntry || root.formEntry.viewScope === "screen"
  // A System entry's keyboard shortcut, in the look's type: its case
  // ("upper", "lower" or as written), letter spacing and whether it is in
  // the accent colour. ResultRow draws it (also in the full-screen views).
  property string shortcutCase: ""
  property real shortcutSpacing: 0
  // Tab and row numbers as bare accent figures where the tabs are bare words.
  readonly property bool numbersBare: root.tabStyle === "word" || root.lookView !== ""
  // System hints as the footer's keycaps: the card's own look (classic).
  readonly property bool shortcutCaps: root.drawnLook === "classic"
  property bool shortcutAbove: false    // the hint above the label's middle (Axis's line)
  property bool shortcutAccent: false

  // One State per look, all in this one group: switching from one look to
  // another then never leaves the first one's values behind.
  StateGroup {
    id: lookStates
    states: [
      // Mala: one quiet column of text.
      State {
        when: root.drawnLook === "mala"
        PropertyChanges {
          root.lookRows: "MalaRow.qml"   // no icons, numbers in the margin
          root.alwaysNumbered: true      // Alt+1…9 opens one
          root.selectionTint: false      // the bead instead
          root.shortFooter: true
          root.hairlineFrame: true
          root.matchInk: true            // full ink against dimmed text
          root.searchGlyph: false
          root.queryScale: 1.25
          root.counts: false
          root.quietMeta: true
          root.tabStyle: "word"
          root.tabCase: "lower"
          root.headerLower: true
          root.headerOpacity: 0.4
          root.headerWeight: Font.Normal
          root.headerSpacing: 2
          root.headerIndent: root.rowReservedBorderLeft + Style.space(30)
          root.categoryIcons: false
          root.categoryDim: 0.55
          root.tileBaseWidth: 160         // names only, a grid of words
          root.tileBaseHeight: 44
        }
      },
      // Wayfinder: the results as a transit map.
      State {
        when: root.drawnLook === "wayfinder"
        PropertyChanges {
          root.lookRows: "WayfinderRow.qml"  // stops, map references
          root.alwaysNumbered: true          // the references are Alt+n
          root.selectionTint: false          // the row is filled instead
          root.shortFooter: true
          root.hairlineFrame: true           // with crop marks
          root.matchUnderline: true
          root.tabStyle: "station"           // stops on a line
          root.filterTabStyle: "word"
          root.headerSpacing: 2
          root.headerIndent: Style.space(30) // after the interchange hexagon
          root.tileBaseWidth: 124            // stops on a line
          root.tileBaseHeight: 116
        }
      },
      // Axis: no card, two hairlines across the screen (AxisView.qml).
      State {
        when: root.drawnLook === "axis"
        PropertyChanges {
          root.lookView: root.formEntry ? root.formEntry.viewFile : Looks.NATIVE_VIEWS.axis
          root.tileBaseWidth: 132
          root.tileBaseHeight: 112
          root.shortcutCase: "upper"     // spaced capitals, as its labels
          root.shortcutSpacing: 2
          root.shortcutAbove: true
        }
      },
      // Konstrukt: every result also a Suprematist shape (KonstruktView.qml).
      State {
        when: root.drawnLook === "konstrukt"
        PropertyChanges {
          root.lookView: root.formEntry ? root.formEntry.viewFile : Looks.NATIVE_VIEWS.konstrukt
          root.tileBaseWidth: 156
          root.tileBaseHeight: 46
          root.shortcutCase: "lower"     // its readouts: lowercase, spaced, accent
          root.shortcutSpacing: 2
          root.shortcutAccent: true
        }
      },
    ]
  }

  // Alt is down (the rows are numbered while it is), Ctrl alone is down
  // (the tabs show their Ctrl+1…9 numbers while it is), the "?" key sheet is
  // open, and the All tab's per-section totals before the cap (tab counts).
  property bool altHeld: false
  onAltHeldChanged: if (root.opened && root.activeMenuHasAltVariant()) root.rebuildDisplay(true)
  property bool ctrlHeld: false
  property bool cheatOpen: false
  property var allSectionTotals: ({})

  // The result row that has the cursor, for the selection marker; cleared
  // when that row goes away.
  property Item cursorRow: null

  // Rows are numbered while Alt is held, or always in a look that says so.
  readonly property bool numbersRows: root.altHeld || root.alwaysNumbered
  // The first row on screen, so the numbers follow the scroll. Only looked
  // up while rows are numbered: nothing else reads it.
  property int firstVisibleRow: 0
  onNumbersRowsChanged: if (numbersRows) updateFirstVisibleRow()
  function updateFirstVisibleRow() {
    if (!root.numbersRows) return
    var y = resultList.contentY
    var found = -1
    // A section header can sit at the top edge; step past it.
    for (var dy = 1; dy < root.sectionHeaderHeight + root.baseRowHeight && found < 0; dy += 4)
      found = resultList.indexAt(Style.space(40), y + dy)
    root.firstVisibleRow = Math.max(0, found)
  }

  // Alt+1…9 numbers one level at a time: in System's two panes the
  // categories first, Alt+n opens one and the numbers move to its items;
  // a submenu opened that way is numbered in turn.
  readonly property bool categoryNumbers: root.systemTwoPane && root.systemPane === "left"
  readonly property bool numbersOnRows: !root.categoryNumbers

  // Alt+1…9 opens the row shown with that number.
  function jumpToNumber(event) {
    if (!root.tabsActive || !(event.modifiers & Qt.AltModifier)) return false
    if (event.key < Qt.Key_1 || event.key > Qt.Key_9 || root.gridActive || aiCtl.isAiMode) return false
    if (root.categoryNumbers) {
      var category = event.key - Qt.Key_1
      if (category >= root.systemCategories.length) return true
      root.selectSystemCategory(category)
      root.activateSystemCategory()
      return true
    }
    // A view that scrolls on its own says which row is first on show.
    var first = root.overlayActive && lookViewLoader.item && lookViewLoader.item.firstRow !== undefined
      ? lookViewLoader.item.firstRow : root.firstVisibleRow
    var index = KeySheet.rowForNumber(first, displayModel.count, event.key - Qt.Key_0)
    if (index < 0) return true
    root.cursorActive = true
    root.selectedIndex = index
    root.activateIndex(index, false)
    return true
  }

  // What the current tab can do (KeySheet.tabKeys), the one list every
  // footer is cut from: the card's keycaps, the short text footer and the
  // full-screen views' footers.
  function tabKeys() {
    var app = root.activeTab === "apps" ? root.selectedAppRow() : null
    return KeySheet.tabKeys({
      tab: root.activeTab,
      cheatOpen: root.cheatOpen,
      altHeld: root.altHeld,
      twoPane: root.systemTwoPane,
      matches: root.systemTwoPane && !!root.filterText.trim() && root.systemMatches.length > 1,
      pinned: !!app && Pinned.isPinned(root.pinnedApps, app.appId),
      canReorder: !!app && app.section === root.pinnedSection && root.pinnedCount > 1,
      appsView: root.appsView,
      allAppsView: root.allAppsView,
      hasRoots: fileCtl.hasRoots,
      appCategories: root.appCategories
    }, root.strings)
  }

  // The footer: [key, what it does] pairs, drawn as keycaps: the tab's core
  // keys. Alt held shows what Alt does instead. Empty: fall back to the text
  // footer.
  function footerKeys() {
    // Where the card went (Alt+arrows) shows as text for a moment instead.
    if (settingsStore.error || root.positionHint || answerEngine.killActive || root.commandMode || root.shortFooter
        || root.formEditing || root.answerForm) return []
    return KeySheet.coreKeys(root.tabKeys())
  }

  // For the full-screen views, which draw the same controls in their own
  // style: the file search, the result count, and whether the Files bar shows.
  readonly property var fileSearch: fileCtl
  readonly property var clipboardSearch: clipboardCtl
  // Wayfinder's selection marker, train and stop ring share one duration.
  readonly property int wayfinderMoveMs: 140
  readonly property bool clipboardBarShown: root.tabsActive && !aiCtl.isAiMode && !root.commandMode
    && root.activeTab === "clipboard"
  readonly property bool appCategoryBarShown: root.appCategories && root.tabsActive && !aiCtl.isAiMode
    && !root.commandMode && root.activeTab === "apps"
  readonly property int resultCount: displayModel.count
  readonly property bool fileBarShown: root.tabsActive && !aiCtl.isAiMode && !root.commandMode
    && (root.activeTab === "files" || root.activeTab === "folders")
  // What an empty result list says instead ("No matches for …"), or "" while
  // there are rows. The card and the full-screen views draw the same words.
  readonly property string emptyText: displayModel.count > 0 || root.mode === "input" || root.keybindingsLoading || aiCtl.isAiMode || root.systemTwoPane ? ""
    : root.commandMode ? root.tr("empty.noAnswer").arg(root.answerQuery)
    : fileCtl.fileSearching ? root.tr("empty.searching")
    : root.activeTab === "clipboard" && root.tabsActive && clipboardCtl.emptyText() ? clipboardCtl.emptyText()
    : (root.filterText ? root.tr("common.noMatchesFor").arg(root.filterText) : root.tr("menu.nothingHere"))
  function refocus() { Qt.callLater(function() { keyCatcher.forceActiveFocus() }) }

  // "+4 in Files ⇥": what All's five-row cap left out of a section, and the
  // way there. Empty when nothing was left out. Every look draws it.
  function sectionMore(section) {
    var total = Tabs.headerTotal(section)
    var hidden = total - Math.min(total, root.allSectionLimit)
    return hidden > 0 && root.activeTab === "all"
      ? root.trArgs("sections.more", [Commons.I18n.formatNumber(hidden), Tabs.headerTitle(section)]) + "  ⇥" : ""
  }

  // Tab chip counts: what All's sections found, shown while All searches.
  readonly property var foundCounts: {
    if (!root.counts || root.activeTab !== "all" || !root.filterText.trim() || aiCtl.isAiMode) return ({})
    // Only tabs that found something: "0" and All's own total add width
    // without telling you where to go.
    var out = ({})
    for (var id in root.allSectionTotals) if (root.allSectionTotals[id] > 0) out[id] = root.allSectionTotals[id]
    return out
  }
  // What the chips show: replaced only when a count changed. A new object
  // on every keystroke and rebuild re-ran each chip's count, its width and
  // the bar's fit check, though the counts were mostly the same.
  property var tabCounts: ({})
  onFoundCountsChanged: if (!Tabs.sameCounts(root.foundCounts, root.tabCounts)) root.tabCounts = root.foundCounts

  // The key hints under the results, for what the current tab can do.
  function footerHints() {
    if (root.shortFooter) return root.shortFooterHints()
    return root.fullFooterHints()
  }

  // A short footer: the tab's core keys as text. The rest are in the
  // full-screen views' footers and on the "?" sheet.
  function shortFooterHints() {
    if (answerEngine.killActive || root.commandMode || root.formEditing || root.answerForm) return root.fullFooterHints()
    return KeySheet.footerText(root.tabKeys(), false, root.alwaysNumbered, root.strings)
  }

  // A full-screen view's footer: every key of the tab, as text.
  function viewFooterHints() {
    if (answerEngine.killActive || root.commandMode || root.formEditing || root.answerForm) return root.fullFooterHints()
    return KeySheet.footerText(root.tabKeys(), true, false, root.strings)
  }

  // Each key stays as it is written; only what it does is translated.
  function fullFooterHints() {
    var t = root.tr
    if (root.formEditing) return "Tab " + t("keys.nextField") + " · " + t("hints.typeToEdit") + " · ↑↓ " + t("keys.step")
      + " · Enter " + t("keys.copy") + " · Esc " + t("keys.text")
    if (root.answerForm) return "Tab " + t("keys.editValues") + " · Enter " + t("keys.copy") + " · Esc " + t("keys.clear")
    if (answerEngine.killActive)
      return "Enter " + t("keys.endProcess") + " · Ctrl+E " + (answerEngine.killExpanded ? t("keys.oneRowPerApp") : t("keys.everyProcess"))
        + " · Esc " + t("keys.clear")
    if (root.commandMode) return root.answerQuery
      ? t("hints.answersOnly") + " · Enter " + t("keys.use") + " · Ctrl+R " + t("keys.newValue") + " · Esc " + t("keys.clear")
      : t("hints.typeCommand") + " · Esc " + t("keys.clear")
    if (root.activeTab === "apps") {
      var app = root.selectedAppRow()
      var pinned = !!app && Pinned.isPinned(root.pinnedApps, app.appId)
      return "Enter " + t("keys.openSwitch") + " · Shift+Enter " + t("keys.new") + " · Ctrl+P " + (pinned ? t("keys.unpin") : t("keys.pin"))
        + (app && app.section === root.pinnedSection && root.pinnedCount > 1 ? " · Ctrl+Shift+←→ " + t("keys.reorder") : "")
        + " · Ctrl+G " + (root.appsView === "grid" ? t("keys.list") : t("keys.grid")) + (root.appCategories ? " · Ctrl+F " + t("keys.category") : "")
        + " · Del " + t("keys.uninstall") + " · Tab " + t("keys.nextTab") + " · Esc " + t("keys.close")
    }
    if (root.activeTab === "windows")
      return "Enter " + t("keys.goToWindow") + " · " + t("hints.filterWindows") + " · Tab " + t("keys.nextTab") + " · Esc " + t("keys.close")
    if (root.activeTab === "clipboard")
      return "Enter " + t("keys.paste") + " · Ctrl+C " + t("keys.copy") + " · Ctrl+O " + t("keys.open") + " · Ctrl+F " + t("keys.type")
        + " · Tab " + t("keys.nextTab") + " · Ctrl+? " + t("keys.allKeys") + " · Esc " + t("keys.close")
    if (root.activeTab === "files" || root.activeTab === "folders")
      return "Enter " + t("keys.open") + " · Alt+Enter " + t("keys.folder") + " · Ctrl+C " + t("keys.copyPath") + " · Ctrl+T " + t("keys.terminal")
        + "\nCtrl+F " + t("keys.type") + " · " + (fileCtl.hasRoots ? "Ctrl+R " + t("keys.where") + " · " : "")
        + "Ctrl+S " + t("keys.sort") + " · Ctrl+L " + t("keys.limit") + " · Tab " + t("keys.nextTab") + " · Esc " + t("keys.close")
    if (root.activeTab === "system")
      return root.systemTwoPane
        ? "↑↓ " + t("keys.browse") + " · →/Enter " + t("keys.open") + " · ← " + t("keys.back") + " · " + t("hints.typeToSearch")
          + (root.systemMatches.length > 1 && root.filterText.trim() ? " · Ctrl+↑↓ " + t("keys.nextMatch") : "")
          + " · Tab " + t("keys.nextTab") + " · Esc " + t("keys.close")
        : "Enter " + t("keys.open") + " · ←/Backspace " + t("keys.back") + " · Tab " + t("keys.nextTab") + " · Esc " + t("keys.close")
    return (root.allTiles.length > 0 ? "↑↓←→ " : "↑↓ ") + t("keys.move") + " · Enter " + t("keys.open") + " · Ctrl+G "
      + (root.allAppsView === "grid" ? t("keys.appsList") : t("keys.appsGrid")) + " · Tab " + t("keys.nextTab")
      + " · " + t("hints.askAi") + " · Esc " + t("keys.close")
  }

  // What the search field says before anything is typed.
  function promptText() {
    if (root.dmenuActive) return root.dmenuPrompt + "…"
    if (root.activeTab === "system") {
      var menu = root.item(root.activeMenu)
      if (menu && root.activeMenu !== "root") return (menu.title || menu.label) + "…"
      return root.tr("prompt.system")
    }
    if (root.activeTab === "apps") return root.tr("prompt.apps")
    if (root.activeTab === "windows") return root.tr("prompt.windows")
    if (root.activeTab === "clipboard")
      return clipboardCtl.filter.noun ? root.tr("prompt.clipboard." + clipboardCtl.filter.id) : root.tr("clipboard.search")
    if (root.activeTab === "files") return root.tr("prompt.files")
    if (root.activeTab === "folders") return root.tr("prompt.folders")
    return root.tr("prompt.all")
  }

  function scaledFont(px) {
    return Math.max(1, Math.round(Number(px) * root.menuFontScale))
  }

  readonly property real rowReservedBorderLeft: Border.left(selectedBorderSpec)
  readonly property real rowReservedBorderRight: Border.right(selectedBorderSpec)
  readonly property int cornerRadius: Style.cornerRadius
  // Rows and the selection use about two thirds of the card's radius.
  readonly property int rowRadius: Math.round(root.cornerRadius * 0.65)
  property int contentMargin: Style.spacing.panelPadding
  property int headerHeight: Math.max(Math.round(Style.space(34) * root.menuFontScale), root.scaledFont(Style.font.title) + Style.spacing.controlPaddingY * 2,
    Math.round(root.queryFontSize * 1.6))
  // The query's size: the heading font, scaled by the look.
  readonly property int queryFontSize: Math.round(root.scaledFont(Style.font.heading) * root.queryScale)
  property int contentSpacing: Style.spacing.md
  property int baseRowHeight: Math.max(root.menuRowFloor, root.scaledFont(Style.font.body) + Style.spacing.rowPaddingX * 2)
  property int detailRowHeight: Math.max(root.menuDetailRowFloor, root.scaledFont(Style.font.body) + root.scaledFont(Style.font.caption) + Style.spacing.rowPaddingX * 2)
  // A clipboard image row: tall enough for a thumbnail that can be told
  // apart, about two two-line rows.
  property int imageRowHeight: Math.round(root.detailRowHeight * 1.9)
  // How much of the first hidden row stays visible at the fold — enough to
  // read as a cut-off row rather than a bottom border.
  property int rowPeek: Math.round(baseRowHeight * 0.55)
  property int rowSpacing: Style.spacing.xs
  property int dividerHeight: Style.space(17)
  property bool searchDivider: false
  property int layoutSerial: 0
  property int cardWidth: Math.min(root.dmenuActive ? Style.space(root.dmenuWidth) : ((root.activeMenu === "trigger.capture.screenrecord" || root.activeMenu === "appearance.font" || root.activeMenu === "update.kernel") ? Math.max(Style.space(520), Style.space(root.launcherCardWidth)) : Style.space(root.launcherCardWidth)), panel.width - Style.gapsOut * 2)
  readonly property int launcherBodyHeight: Math.max(root.baseRowHeight * 3, Math.round(panel.height * root.launcherBodyFraction))
  // A fitted body still takes the full height for the grid and AI answers,
  // whose size is not a row count.
  readonly property int desiredRowsHeight: root.compact ? 0
    : (root.launcherFixedHeight || root.cheatOpen || root.gridActive || aiCtl.isAiMode || root.systemTwoPane
        ? root.launcherBodyHeight
        : Math.min(root.launcherBodyHeight, Math.max(root.baseRowHeight * 3,
            rowListHeight(layoutSerial, displayModel.count, filterText, searchDivider))))
  // The card's border and padding: what its Flickable is inset by, so what the
  // rows and footer must leave room for.
  readonly property real cardInsets: card.contentTopInset + card.contentBottomInset
  readonly property int launcherChromeHeight: Math.ceil(cardInsets) + headerHeight
    + (tabBar.visible ? contentSpacing + tabBar.height : 0)
    + (fileBar.visible ? contentSpacing + fileBar.height : 0)
    + (desiredRowsHeight > 0 ? contentSpacing : 0)
    + (footer.visible ? contentSpacing + Math.ceil(footer.implicitHeight) : 0)
  MenuGeometry {
    id: launcherGeometry
    viewportHeight: panel.height
    gap: Style.gapsOut
    // Pinned to the top or bottom edge, the card grows away from it; in the
    // middle it is centred until the first keystroke freezes its top line,
    // as the stock menu does (panel.cardTop).
    readonly property var vertical: Settings.cardVertical(root.launcherPosition, panel.height, Style.gapsOut)
    requestedTop: vertical.top >= 0 ? vertical.top : (vertical.bottom >= 0 ? -1 : panel.cardTop)
    requestedBottom: vertical.bottom
    centerShift: panel.cardTop >= 0 ? 0 : vertical.shift
    desiredBodyHeight: root.desiredRowsHeight
    // Enough for a few two-line rows and a section divider: the top the card
    // was asked for gives way before the results shrink below this.
    minimumBodyHeight: Math.max(root.baseRowHeight * 3, root.detailRowHeight * 4 + root.rowSpacing * 3 + root.dividerHeight)
    chromeHeight: root.launcherChromeHeight
    reserveHeight: root.contentSpacing + Math.ceil(footer.implicitHeight)
  }
  property int visibleRowsHeight: root.dmenuActive
    ? dmenuRowListHeight(layoutSerial, displayModel.count, filterText)
    : launcherGeometry.bodyHeight
  property int cardHeight: root.dmenuActive
    ? Math.min(contentMargin * 2 + headerHeight + (mode === "input" ? 0 : contentSpacing + visibleRowsHeight), panel.height - Style.gapsOut * 2)
    : launcherGeometry.cardHeight

  function finishRequest(selection) {
    if (!root.requestActive || !root.doneFile) {
      root.opened = false
      return
    }

    var activeSelectionFile = root.selectionFile
    var activeDoneFile = root.doneFile
    root.requestActive = false
    root.selectionFile = ""
    root.doneFile = ""

    // The caller made the selection file (mktemp) and removed the done file;
    // both paths came over IPC. The selection is written only into a regular
    // file of ours that is not a symlink, and the done file is created with
    // noclobber, so neither write can be redirected elsewhere. Paths and the
    // value reach bash as arguments.
    var hasSelection = selection !== null && selection !== undefined
    resultProc.command = ["bash", "-c",
      'if [ "$3" = 1 ] && [ -f "$1" ] && [ ! -L "$1" ] && [ -O "$1" ]; then printf "%s\\n" "$4" > "$1"; fi; '
        + '[ -L "$2" ] && exit 1; [ -e "$2" ] || { set -C; : > "$2"; }',
      "bash", activeSelectionFile, activeDoneFile, hasSelection ? "1" : "0", hasSelection ? String(selection) : ""]
    resultProc.running = true
  }

  function runAction(action) {
    var command = String(action || "")
    if (!command) return

    var summon = MenuModel.summonAction(command)
    // This menu summoning itself (Omarchy 4.6: Learn > Keybindings opens
    // `omarchy.menu` in keybindings mode) is opened here. Through the shell
    // it would come back while the summon that opened the row is still
    // queued, and the shell replays the whole queue: the row again, forever.
    if (summon && root.isOwnMenu(summon.id)) {
      root.open(summon.payload)
      return
    }
    // A third-party menu gets a scoped shell API that may not offer summon().
    if (summon && root.shell && typeof root.shell.summon === "function" && root.shell.summon(summon.id, summon.payload)) return

    Util.execDetached(command)
  }

  // Menu rows only surface their detail while a search is narrowing them;
  // dmenu rows carry caller-supplied subtext that must always be visible.
  // A row with a picture to show (`imagePath`, Clipboard tab) is taller.
  function rowHeightForDetail(detail, kind, imagePath) {
    // Command hints are a compact, smaller-type list.
    if (kind === "example") return Math.round(root.detailRowHeight * 0.72)
    if (imagePath) return root.imageRowHeight
    return root.showsDetail("", detail) ? root.detailRowHeight : root.baseRowHeight
  }

  // The second line under a label: always for dmenu rows and file results
  // (where the folder is half the answer), otherwise only while searching.
  function showsDetail(kind, detail) {
    if (!detail) return false
    if (root.filterText || root.dmenuActive || root.snapshotMenuOpen) return true
    return kind === "file" || kind === "folder" || root.activeTab === "files" || root.activeTab === "folders"
      || root.activeTab === "windows" || root.activeTab === "clipboard"
  }

  // Height the card can devote to rows before running off the screen — or
  // past the frozen top edge once a search has pinned the card in place.
  // Uses panel.cardTop rather than effectiveCardTop: the centered top is
  // derived from the card height, which this value feeds.
  // A launcher pinned to the bottom grows upward, so its rows may take the
  // room from the top gap down to its bottom edge, whatever line the card
  // froze at. The edge is the one the card uses, raised like bottomEdge so a
  // low pin still budgets the smallest full card (rowsBottomEdge: bottomEdge
  // itself would feed back into this value).
  function availableRowsHeight() {
    var fromBottom = root.tabsActive && launcherGeometry.bottomAnchored
    var top = panel.cardTop >= 0 && !fromBottom ? panel.cardTop : Style.gapsOut
    var chrome = root.contentMargin * 2 + root.headerHeight + root.contentSpacing
    var bottom = fromBottom ? launcherGeometry.rowsBottomEdge(chrome) : panel.height - Style.gapsOut
    var available = bottom - top - chrome
    // The starting menu sets the ceiling along with the offset: drilling into
    // a longer submenu scrolls behind the fold instead of growing the card.
    // (dmenu pickers only: the launcher opens compact, so its starting height
    // would cap every result list at nothing.)
    if (panel.maxRowsHeight >= 0 && !root.tabsActive) available = Math.min(available, panel.maxRowsHeight)
    // A card that swallows the whole screen reads as a page, not a menu.
    return Math.min(available, Math.round(panel.height * root.menuHeightFraction))
  }

  // When every row fits, the list gets its full height. When they don't,
  // the card must end mid-row: a clipped row is what tells the eye there is
  // more below the fold, so never come out even on a row boundary.
  function foldedListHeight(totals, available) {
    var count = totals.length
    if (count === 0) return root.baseRowHeight
    if (totals[count - 1] <= available) return totals[count - 1]

    var peek = root.rowPeek
    var full = 0
    while (full < count && totals[full] <= available) full++
    while (full > 1 && totals[full - 1] + root.rowSpacing + peek > available) full--
    if (full < 1) return Math.max(available, root.baseRowHeight)

    return totals[full - 1] + root.rowSpacing + peek
  }

  // The rows on show, as syncDisplayModel last put them in displayModel. Read
  // by rowListHeight instead of the model: reading a row through
  // displayModel.get() makes the card's height depend on that row, so every
  // row set in place re-ran this walk over all rows, a dozen times a
  // keystroke. Its arguments say when to measure again: layoutSerial moves
  // after every rebuild.
  readonly property var shownRows: ({ rows: [] })

  function rowListHeight(_serial, _count, _filter, _divider) {
    var rows = root.shownRows.rows
    if (rows.length === 0) return root.baseRowHeight

    var totals = []
    var total = 0
    var previousSection = ""

    for (var i = 0; i < rows.length; i++) {
      var row = rows[i]
      if (i > 0) total += root.rowSpacing
      if (row.section === "drilldown" && previousSection !== "drilldown") total += root.dividerHeight
      total += root.allTiles[i] ? root.allTileRowHeight(i) : root.rowHeightForDetail(row.detail, row.kind, row.imagePath)
      previousSection = row.section
      totals.push(total)
    }

    return foldedListHeight(totals, availableRowsHeight())
  }

  function dmenuRowListHeight(_serial, _count, _filter) {
    if (root.mode === "input") return 0
    // Room for the empty state (icon and "No matches for …"), not a single
    // row: a picker that finds nothing would otherwise cut the text in half.
    if (displayModel.count === 0) return Math.max(root.baseRowHeight, emptyState.implicitHeight + Style.space(16))

    var available = availableRowsHeight()
    if (root.dmenuMaxHeight > 0) available = Math.min(available, Style.space(root.dmenuMaxHeight))

    var totals = []
    var total = 0
    for (var i = 0; i < displayModel.count; i++) {
      if (i > 0) total += root.rowSpacing
      total += root.rowHeightForDetail(displayModel.get(i).detail)
      totals.push(total)
    }

    return foldedListHeight(totals, available)
  }

  // ------------------------------------------------------------------
  // Reading files off disk.
  //
  // Every path this shell reads sits somewhere another process can arrange:
  // the user extension under ~/.config, the rate cache under ~/.cache. A
  // pathname is only ever a hint -- checking it and then opening it by name
  // again is two separate resolutions of that hint, and whatever sits at the
  // path can change in between. So the path is resolved exactly once: open
  // first, then every check -- and the read itself -- work off that same
  // descriptor, never the name again.
  //
  // O_NOFOLLOW on the open rejects a symlink at the final component outright,
  // so a swap cannot redirect it to another file. O_NONBLOCK means a FIFO or
  // device planted at the path returns from the open instead of blocking the
  // thread that draws the menu. The fstat that follows reads the open
  // descriptor -- regular file, ours or root's, within the ceiling -- which
  // describes the bytes about to be read rather than whatever the name
  // resolves to by then. timeout remains as the backstop for a descriptor
  // that opened clean but stalls on read, e.g. a hung network mount.
  readonly property int menuFileCeiling: 1048576     // 1 MiB of JSONC
  readonly property int currencyFileCeiling: 262144  // 256 KiB of rates
  readonly property int fileReadDeadline: 5          // seconds

  // perl is a hard dependency of the omarchy package itself, so it is always
  // present -- no fallback path that would reintroduce a weaker read. Path
  // and byte ceiling arrive as argv, never interpolated into a script, so
  // there is no shell and nothing here to quote.
  readonly property string fileReaderProgram: Settings.FILE_READER_PROGRAM

  function readFileCommand(path, maxBytes) {
    return Settings.readFileCommand(path, maxBytes, root.fileReadDeadline)
  }

  // ------------------------------------------------------------------
  // Running helpers.
  //
  // Every helper below writes to a pipe this shell drains on the thread that
  // draws the menu, so each is bounded twice: `timeout` ends one that stalls,
  // and `head -c` ends output that will not stop on its own. Neither bound is
  // optional -- `ps`, `wl-paste`, a provider script and a guard batch are all
  // capable of producing more than there is memory for, and a helper that
  // never exits is a menu that never opens again.
  readonly property int helperDeadline: 10           // seconds
  readonly property int helperOutputCeiling: 262144  // 256 KiB

  function boundedCommand(script, seconds, maxBytes) {
    return ["bash", "-c",
      'timeout -k 1 ' + (seconds > 0 ? seconds : root.helperDeadline)
      + ' bash -c ' + Util.shellQuote(script)
      + ' | head -c ' + (maxBytes > 0 ? maxBytes : root.helperOutputCeiling)]
  }

  // Providers and guards keep their own exit codes -- both read them to tell a
  // batch that finished from one that was cut off -- so they take the deadline
  // without a pipe. Their output goes to newline-split parsers, which buffer
  // a line whole before handing it over, so the output guard relay bounds it
  // at the source: no line over 16 KiB, no more than the helper ceiling in
  // all (past it the script is stopped, which reads as cut off), and
  // stderr capped. The collectors keep their own ceiling as well.
  readonly property int helperLineCeiling: 16384      // 16 KiB

  function guardedCommand(script) {
    return ["timeout", "-k", "2", String(root.helperDeadline)].concat(
      AiBackend.boundOutput(["bash", "-lc", script], root.helperLineCeiling, root.helperOutputCeiling, 4096, 16384))
  }

  // Re-read on open, but only the files that changed (FileWatch).
  function loadMenuSources() {
    if (!defaultMenuProc.running && defaultMenuWatch.stale) {
      defaultMenuWatch.beginRead()
      defaultMenuProc.command = root.readFileCommand(root.defaultMenuPath, root.menuFileCeiling)
      defaultMenuProc.running = true
    }
    if (!userMenuProc.running && userMenuWatch.stale) {
      userMenuWatch.beginRead()
      userMenuProc.command = root.readFileCommand(root.userMenuPath, root.menuFileCeiling)
      userMenuProc.running = true
    }
    // Only the fallback list needs these: AppLibrary applies them itself.
    if (root.usingFallbackApps && !appHidesProc.running) {
      appHidesProc.command = root.readFileCommand(root.appHidesPath, root.menuFileCeiling)
      appHidesProc.running = true
    }
  }


  Component.onCompleted: {
    root.loadMenuSources()
    settingsStore.loadStyle()
    settingsStore.loadState()
    aiCtl.loadAiConfig()
  }

  function item(id) {
    return root.items[id] || null
  }

  // ------------------------------------------------------------------
  // JSONC → normalized item array. Mirrors the bash bin's jq pipeline so
  // the on-disk authoring format stays untouched.
  // ------------------------------------------------------------------

  function stripJsonc(raw) {
    return MenuModel.stripJsonc(raw)
  }

  function normalizeAliases(value) {
    return MenuModel.normalizeAliases(value)
  }

  function normalizeItem(id, raw) {
    return MenuModel.normalizeItem(id, raw)
  }

  function parseMenuJsonc(raw) {
    return MenuModel.parseMenuJsonc(raw)
  }

  function parseCatalog(raw) {
    try {
      var parsed = JSON.parse(raw || "{}")
      return (parsed && typeof parsed === "object" && !Array.isArray(parsed)) ? parsed : ({})
    } catch (e) {
      return ({})
    }
  }

  // Merge defaults + user extension. Later entries override earlier ones
  // on a per-key basis (so the user can tweak label/icon/action without
  // re-declaring the whole row).
  // Catalog-only rebuilds pass skipGuards: retitling rows cannot change any
  // when/checked answer, so re-running the guard batch would be pure waste.
  function rebuildItemsFromSources(skipGuards) {
    var translatedDefaults = MenuModel.applyTranslations(root.defaultMenuItems, root.menuCatalog)
    // The root row is injected by the merge (it has no JSONC entry), so its
    // "Go" label comes from the catalog's root entry; the merge only uses
    // it for the injected row, never over a user-supplied heading.
    var rootCatalog = root.menuCatalog.root
    var mergedMenu = MenuModel.mergeMenuSources(translatedDefaults, root.userMenuItems, rootCatalog && rootCatalog.label)
    root.providerRevision += 1
    root.providersLoaded = ({})
    root.providerQueue = []
    root.items = mergedMenu.items
    root.itemOrder = mergedMenu.itemOrder
    root.rowsLoaded = true
    // New sources, new guards: evaluated again the next time System rows
    // are shown (the rebuild below does it when they are on screen now).
    if (!skipGuards) root.guardsCurrent = false
    if (root.opened) {
      root.rebuildDisplay()
      if (!root.dmenuActive) {
        if (root.filterText.trim()) root.loadProvidersForSearch()
        else root.loadProviderForMenu(root.activeMenu)
      }
    }
  }

  // Each known provider is a tiny bash one-liner that enumerates a list and
  // emits one tab-delimited row per item: `label\tvalue\tcurrent`. The shell
  // turns those into menu items children of `menuId`. A `volatile` provider
  // re-runs every time its submenu is entered, so a font installed since the
  // shell started shows up without restarting it.
  readonly property var providers: ({
    "fonts": {
      script: "current=$(omarchy-font-current 2>/dev/null); omarchy-font-list 2>/dev/null | while read -r f; do [[ -z $f ]] && continue; printf '%s\\t%s\\t%s\\n' \"$f\" \"$f\" \"$current\"; done",
      icon: "",
      volatile: true,
      actionFor: function(value) { return "omarchy-font-set " + Util.shellQuote(value) }
    },
    "power-profiles": {
      script: "current=$(powerprofilesctl get 2>/dev/null); omarchy-powerprofiles-list 2>/dev/null | while read -r p; do [[ -z $p ]] && continue; printf '%s\\t%s\\t%s\\n' \"$p\" \"$p\" \"$current\"; done",
      icon: "\udb81\udc0b",
      // Profile names are powerprofilesctl ids; only the label is translated,
      // and the id stays searchable through searchTerms.
      labelFor: function(value) {
        if (value === "power-saver") return root.tr("menu.powerProfilePowerSaver")
        if (value === "balanced") return root.tr("menu.powerProfileBalanced")
        if (value === "performance") return root.tr("menu.powerProfilePerformance")
        return value
      },
      actionFor: function(value) { return "omarchy-powerprofiles-set autodetect " + Util.shellQuote(value) }
    },
    // Kernel names are package names, the same in every language.
    "kernels": {
      script: "current=$(omarchy-kernel get 2>/dev/null); omarchy-kernel list 2>/dev/null | while read -r k; do [[ -z $k ]] && continue; printf '%s\\t%s\\t%s\\n' \"$k\" \"$k\" \"$current\"; done",
      icon: "\uf17c",
      volatile: true,
      actionFor: function(value) { return "omarchy-kernel set " + Util.shellQuote(value) }
    },
    // systemd-boot's snapshot entries, newest first, as omarchy-boot-sync
    // published them. Picking one boots it once; it can be restored from there.
    // On Limine, omarchy-snapshot list asks sudo for snapper's table, which a
    // menu has no terminal for. (Omarchy 4.6.)
    "snapshots": {
      script: "[[ $(omarchy-boot-backend) == systemd-boot ]] || exit 0; omarchy-snapshot list 2>/dev/null | while IFS=$'\\t' read -r n title; do [[ -z $n ]] && continue; printf '%s\\t%s\\t\\n' \"$title\" \"$n\"; done",
      icon: "\udb80\udc6f",
      volatile: true,
      actionFor: function(value) { return "omarchy-launch-floating-terminal-with-presentation omarchy-snapshot boot " + Util.shellQuote(value) }
    },
    // Rows carry a fourth field (the English name) so searching "danish"
    // finds the row labeled with its native name; mergeProviderRows turns
    // it into an alias.
    "languages": {
      script: "current=$(omarchy-language 2>/dev/null); omarchy-language list 2>/dev/null | while IFS=$'\\t' read -r name code english; do [[ -z $code ]] && continue; printf '%s\\t%s\\t%s\\t%s\\n' \"$name\" \"$code\" \"$current\" \"$english\"; done",
      icon: "\uf1ab",
      volatile: true,
      actionFor: function(value) { return "omarchy-language " + Util.shellQuote(value) }
    }
  })

  function slugify(value) {
    return MenuModel.slugify(value)
  }

  // The host only injects `appLibrary` into first-party menus: a cloned menu
  // is third-party, gets a scoped shell, and finds it null, which used to
  // leave the Apps submenu permanently empty. Everything it wrapped is
  // reachable without it -- DesktopEntries is a Quickshell singleton, and
  // launching and removal are the two commands AppLibrary itself runs -- so
  // the list is rebuilt here rather than given up on. The injected library is
  // still preferred when there is one: it also carries the launch OSD and a
  // live icon index this cannot reproduce.
  readonly property bool usingFallbackApps: !root.appLibrary
  readonly property string appHidesPath: omarchyPath + "/default/omarchy/launcher.hides"
  property var fallbackHiddenIds: ({})

  function fallbackEntryName(entry) {
    return String((entry && entry.name) || (entry && entry.id) || "")
  }

  function fallbackEntrySubtext(entry) {
    return String((entry && entry.genericName) || "")
  }

  // Mirrors AppLibrary.sortedEntries("") for the no-query case: NoDisplay and
  // the hidden-id list are dropped, the rest is sorted by name. Rows are
  // wrapped in { entry } so the caller reads both sources the same way.
  function fallbackAppEntries() {
    var values = []
    try {
      values = (DesktopEntries.applications && DesktopEntries.applications.values) || []
    } catch (e) {
      console.warn("omarchy.menu: DesktopEntries unavailable:", e)
      return []
    }

    var rows = []
    for (var i = 0; i < values.length; i++) {
      var entry = values[i]
      if (!entry || entry.noDisplay) continue
      if (root.fallbackHiddenIds[String(entry.id || "")] === true) continue
      var name = root.fallbackEntryName(entry)
      if (!name) continue
      rows.push({ entry: entry, key: name.toLowerCase() })
    }

    rows.sort(function(a, b) {
      if (a.key < b.key) return -1
      if (a.key > b.key) return 1
      return 0
    })
    return rows
  }

  // AppLibrary keeps an index of icons installed after this process started,
  // which a plugin cannot rebuild; the themed lookup is what is left.
  function fallbackIconSource(icon) {
    var value = String(icon || "")
    if (!value) return Quickshell.iconPath("application-x-executable", true)
    if (value.indexOf("file://") === 0 || value.indexOf("image://") === 0) return value
    if (value.charAt(0) === "/") return Util.fileUrl(value)
    // The index first: Qt reads the icon theme once, when the shell starts,
    // so an app installed since then would otherwise show the generic icon
    // until a restart.
    var found = root.fallbackIconIndex[value]
    if (found) return Util.fileUrl(found)
    var themed = Quickshell.iconPath(value, true)
    return themed.length > 0 ? themed : Quickshell.iconPath("application-x-executable", true)
  }

  // App and device icons by name, rebuilt on every open the way AppLibrary
  // builds its own: the XDG icon dirs and /usr/share/pixmaps, SVGs before
  // PNGs, first hit per name. Reassigning the property re-evaluates every
  // icon binding, so a new app's icon appears in the open list.
  property var fallbackIconIndex: ({})

  readonly property string iconScanScript: [
    'dirs="$HOME/.icons $HOME/.local/share/icons"',
    'IFS=":"; for d in ${XDG_DATA_DIRS:-/usr/local/share:/usr/share}; do dirs="$dirs $d/icons"; done; unset IFS',
    'for ext in svg png; do',
    '  for base in $dirs; do',
    '    [ -d "$base" ] && find "$base" \\( -path "*/apps/*" -o -path "*/devices/*" \\) -name "*.$ext" -print0 2>/dev/null',
    '  done',
    '  find /usr/share/pixmaps -maxdepth 1 -name "*.$ext" -print0 2>/dev/null',
    'done'
  ].join("\n")

  function refreshFallbackIcons() {
    if (!root.usingFallbackApps || fallbackIconScan.running) return
    fallbackIconScan.command = ["bash", "-c", 'timeout -k 1 10 bash -c "$1" | head -c 8388608', "bash", root.iconScanScript]
    fallbackIconScan.running = true
  }

  function applyFallbackIcons(text) {
    var next = ({})
    var paths = String(text || "").split("\0")
    for (var i = 0; i < paths.length; i++) {
      var path = paths[i]
      if (path.charAt(0) !== "/") continue
      var file = path.slice(path.lastIndexOf("/") + 1)
      var dot = file.lastIndexOf(".")
      var name = dot > 0 ? file.slice(0, dot) : file
      if (name && next[name] === undefined) next[name] = path
    }
    root.fallbackIconIndex = next
  }

  function appIconSource(icon) {
    return root.appLibrary ? root.appLibrary.iconSource(icon) : root.fallbackIconSource(icon)
  }

  // The same command AppLibrary runs: the scope keeps the app out of
  // wayland-wm@.service, and the .desktop suffix is what gtk-launch resolves
  // (ids like org.telegram.desktop break without it).
  function launchApp(appId, label) {
    if (root.appLibrary) { root.appLibrary.launch(appId, label); return }
    var id = String(appId || "")
    if (!id) return
    Quickshell.execDetached(["uwsm-app", "--", "gtk-launch", id + ".desktop"])
  }

  function removeApp(appId, label) {
    if (root.appLibrary) { root.appLibrary.remove(appId, label); return }
    var id = String(appId || "")
    if (!id) return
    Quickshell.execDetached([root.omarchyPath + "/bin/omarchy-remove-launcher-entry", id, String(label || id)])
  }

  // A desktop entry's Categories as plain strings. The shared AppLibrary and
  // the fallback both hand over Quickshell DesktopEntry objects (the fallback
  // reads DesktopEntries itself), whose `categories` is a string list, so
  // neither parses Categories= by hand. An unreadable list is no categories,
  // which puts the app in Other.
  function entryCategories(entry) {
    var out = []
    try {
      var list = entry.categories
      for (var i = 0; list && i < list.length; i++) out.push(String(list[i]))
    } catch (e) { }
    return out
  }

  // The apps provider is QML-native: rows come from the shared AppLibrary
  // (DesktopEntries) instead of a bash enumeration, so they carry image
  // icons, launch feedback, and uninstall support like the launcher.
  function mergeAppRows() {
    var rows = root.appLibrary ? root.appLibrary.sortedEntries("") : root.fallbackAppEntries()
    var appRows = []
    var appGroups = []
    for (var j = 0; j < rows.length; j++) {
      var entry = rows[j].entry
      var appId = String(entry.id || "")
      if (!appId) continue
      var subtext = root.appLibrary ? root.appLibrary.entrySubtext(entry) : root.fallbackEntrySubtext(entry)
      var aliases = subtext ? [subtext] : []
      try {
        if (entry.keywords && typeof entry.keywords.join === "function") aliases = aliases.concat(entry.keywords)
      } catch (e) { }
      // The category filter's groups. An item field read by appTabRows, not
      // a row role: displayRow leaves it out.
      var groups = AppCategories.groupsFor(root.entryCategories(entry))
      appGroups.push(groups)
      appRows.push({
        id: "apps." + appId,
        parent: "apps",
        kind: "app",
        icon: "",
        appIcon: String(entry.icon || ""),
        appId: appId,
        label: root.appLibrary ? root.appLibrary.entryName(entry) : root.fallbackEntryName(entry),
        title: "",
        target: "",
        description: subtext,
        action: "",
        provider: "",
        aliases: aliases,
        searchTerms: [],
        when: "",
        checked: "",
        disabled: "",
        order: 0,
        appGroups: groups
      })
    }

    var merged = MenuModel.mergeAppRows(root.items, root.itemOrder, appRows)
    root.items = merged.items
    root.itemOrder = merged.itemOrder
    // The groups on offer follow the apps (replaced only when they changed:
    // a new list rebuilds every chip); a group whose last app went falls
    // back to All.
    var choices = AppCategories.shownGroups(appGroups)
    if (JSON.stringify(choices) !== JSON.stringify(root.appCategoryChoices)) root.appCategoryChoices = choices
    root.appCategory = AppCategories.keptGroup(root.appCategoryChoices, root.appCategory)
    if (root.opened) root.rebuildDisplay()
  }

  function startProviderForMenu(id) {
    var entry = root.item(id)
    if (!entry || !entry.provider || root.providersLoaded[id]) return
    if (entry.provider === "apps") {
      root.providersLoaded[id] = true
      root.mergeAppRows()
      return
    }
    var spec = root.providers[entry.provider]
    if (!spec) return

    root.providersLoaded[id] = true
    providerProc.menuId = id
    providerProc.providerKey = entry.provider
    providerProc.revision = root.providerRevision
    providerProc.collected = ""
    providerProc.command = root.guardedCommand(spec.script)
    providerProc.running = true
  }

  function mergeProviderRows(rows, menuId, providerKey) {
    var spec = root.providers[providerKey]
    if (!spec) return
    var lines = String(rows || "").split("\n")
    var providerRows = []
    var takenIds = ({})
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim()
      if (!line) continue
      var parts = line.split("\t")
      var rawLabel = parts[0] || ""
      // A snapshot's title splits into "Snapshot 12" and its date and
      // description, shown on the line under it.
      var titleParts = providerKey === "snapshots" ? MenuModel.snapshotTitleParts(rawLabel) : [rawLabel, ""]
      var label = spec.labelFor ? spec.labelFor(titleParts[0]) : titleParts[0]
      var value = parts[1] || parts[0] || ""
      var current = parts[2] || ""
      if (!label) continue
      // Distinct values can slugify alike — Fira Code and Fira-Code both give
      // fira-code — and a repeated id is dropped, which would silently lose a
      // row from the list. Nudge it until it is the row's own.
      var rowId = menuId + "." + root.slugify(value)
      while (takenIds[rowId]) rowId += "-"
      takenIds[rowId] = true

      providerRows.push({
        id: rowId,
        parent: menuId,
        kind: "action",
        icon: (value === current) ? "✓" : (spec.icon || ""),
        label: label,
        title: "",
        target: "",
        description: titleParts[1],
        snapshotTitle: providerKey === "snapshots" ? rawLabel : "",
        action: spec.actionFor(value),
        provider: "",
        aliases: [],
        searchTerms: (parts[3] ? [parts[3]] : []).concat(label !== rawLabel && providerKey !== "snapshots" ? [rawLabel] : []),
        when: "",
        checked: "",
        disabled: "",
        order: 0
      })
    }
    var merged = MenuModel.swapProviderRows(root.items, root.itemOrder, menuId, providerRows)
    root.items = merged.items
    root.itemOrder = merged.itemOrder
    if (root.opened) root.rebuildDisplay()
  }

  function startNextProvider() {
    if (providerProc.running) return

    while (root.providerQueue.length > 0) {
      var id = root.providerQueue.shift()
      var entry = root.item(id)
      if (!entry || !entry.provider || root.providersLoaded[id]) continue

      root.startProviderForMenu(id)
      return
    }
  }

  // Entering a submenu is the one moment a volatile list is worth paying for
  // again: it may have been reshaped by the last pick from it. Search doesn't
  // invalidate, or every keystroke would restart the same enumeration.
  function invalidateVolatileProvider(id) {
    var entry = root.item(id)
    var spec = entry && entry.provider ? root.providers[entry.provider] : null
    if (spec && spec.volatile) root.providersLoaded[id] = false
  }

  function loadProviderForMenu(id) {
    var entry = root.item(id)
    if (!entry || !entry.provider || root.providersLoaded[id]) return

    // Native providers don't touch providerProc, so they never need to queue.
    if (entry.provider === "apps") {
      root.startProviderForMenu(id)
      return
    }

    if (providerProc.running) {
      if (root.providerQueue.indexOf(id) < 0) root.providerQueue = root.providerQueue.concat([id])
      return
    }

    root.startProviderForMenu(id)
  }

  function loadProvidersForSearch() {
    // All and Apps search applications; only System is scoped to the submenu
    // it is showing, and only System searches without them.
    var active = "root"
    var wantsApps = root.activeTab === "apps" || (root.activeTab === "all" && root.inAll("apps"))

    for (var i = 0; i < root.itemOrder.length; i++) {
      var entry = root.item(root.itemOrder[i])
      if (!entry || !entry.provider || root.providersLoaded[entry.id]) continue
      if (active !== "root" && entry.id !== active && !root.isDescendantOf(entry.id, active)) continue
      // Enumerating every desktop entry for rows the search is about to throw
      // away is the one provider worth skipping.
      if (entry.provider === "apps" && !wantsApps) continue

      root.loadProviderForMenu(entry.id)
    }
  }

  // ------------------------------------------------------------ file search













  function selectedClipboardRow() {
    if (!root.cursorActive || root.selectedIndex < 0 || root.selectedIndex >= displayModel.count) return null
    var row = displayModel.get(root.selectedIndex)
    return row && row.kind === "clipboard" ? row : null
  }

  function selectedFileRow() {
    if (!root.cursorActive || root.selectedIndex < 0 || root.selectedIndex >= displayModel.count) return null
    var row = displayModel.get(root.selectedIndex)
    return row && (row.kind === "file" || row.kind === "folder") ? row : null
  }

  function closeLauncher() {
    applySerial = requestSerial
    opened = false
    filterText = ""
  }

  // gio open honours Terminal=true desktop entries (a TUI editor opens in a
  // terminal) where xdg-open would exec it blind. Argument vectors throughout:
  // a path is never re-parsed by a shell.
  function openPath(path) {
    if (!path) return
    root.closeLauncher()
    Quickshell.execDetached(["gio", "open", path])
  }

  // A search result opened with Enter. Anything whose default handler would
  // run or install it -- a launchable type (FileSearch.isLaunchableName) or
  // a file with the executable bit -- opens its folder instead, so a file
  // that merely matched a search is never executed by it. The bit is tested
  // when Enter is pressed; paths reach bash as arguments.
  function openFile(path) {
    if (!path) return
    var slash = path.lastIndexOf("/")
    var dir = slash > 0 ? path.slice(0, slash) : "/"
    root.closeLauncher()
    if (FileSearch.isLaunchableName(path.slice(slash + 1))) {
      Quickshell.execDetached(["gio", "open", dir])
      return
    }
    Quickshell.execDetached(["bash", "-c", FileSearch.OPEN_FILE_SCRIPT, "bash", path, dir])
  }

  function enclosingDir(row) {
    if (row.kind === "folder") return row.target
    var slash = row.target.lastIndexOf("/")
    return slash > 0 ? row.target.slice(0, slash) : root.homeDir
  }

  function openEnclosingFolder(row) {
    fileCtl.learnFolder(root.enclosingDir(row))
    root.openPath(root.enclosingDir(row))
  }

  function copyPath(row) {
    root.closeLauncher()
    root.copyText(row.target)
  }


  function runInTerminal(command) {
    if (!command) return
    root.closeLauncher()
    Quickshell.execDetached(["xdg-terminal-exec", "--dir=" + root.homeDir, "--",
      "bash", "-lc", 'eval "$1"; exec "${SHELL:-bash}"', "bash", command])
  }

  function openTerminalAt(row) {
    fileCtl.learnFolder(root.enclosingDir(row))
    root.closeLauncher()
    // The equals form: xdg-terminal-exec reads "--dir DIR" as a command.
    Quickshell.execDetached(["xdg-terminal-exec", "--dir=" + root.enclosingDir(row)])
  }

  function toggleAppsView() {
    var next = root.appsView === "grid" ? "list" : "grid"
    if (!settingsStore.saveState("appsView", next)) return
    root.appsView = next
    // The pinned strip is laid out differently in each.
    if (root.pinnedCount > 0) root.rebuildDisplay(true)
    Qt.callLater(function() { if (displayModel.count > 0) root.revealCursor() })
  }

  // Ctrl+G in All: its Apps section as tiles or rows, saved like the Apps
  // tab's own view.
  function toggleAllAppsView() {
    var next = root.allAppsView === "grid" ? "list" : "grid"
    if (!settingsStore.saveState("allAppsView", next)) return
    root.allAppsView = next
    root.selectedIndex = 0
    root.rebuildDisplay()
  }

  // The view toggle (Ctrl+G and the icon in the search row) for the tab on
  // show.
  function toggleViewForTab() {
    if (root.activeTab === "all") root.toggleAllAppsView()
    else root.toggleAppsView()
  }

  // Arrow keys in the grid: sideways by one tile, up and down by a row.
  // Unlike the list it does not wrap -- off the edge of a grid is nowhere.
  // The pinned strip's empty cells are stepped over.
  function gridMove(delta) {
    if (displayModel.count === 0) return
    root.disarmPointer()
    if (!root.cursorActive) {
      root.cursorActive = true
      root.selectedIndex = 0
    } else {
      root.selectedIndex = Pinned.gridStep(root.selectedIndex, delta, displayModel.count, root.rowSelectable)
    }
    root.revealCursor()
  }











  // ------------------------------------------------------ System two panes

  function systemCategoryRows(_serial) {
    var rows = root.systemTabRows("", "root")
    for (var i = 0; i < rows.length; i++) rows[i] = MenuModel.sanitizeRow(rows[i])
    return rows
  }

  // The top-level category an id sits under ("" for root itself).
  function systemCategoryOf(id) {
    var current = String(id || "")
    while (current && current !== "root") {
      var entry = root.item(current)
      if (!entry) return ""
      if (entry.parent === "root") return current
      current = entry.parent
    }
    return ""
  }

  // Line the left pane up with whatever the right pane shows: after a route
  // (`capture` highlights Trigger), after Back, after a drill-down.
  function syncSystemCategory() {
    var categories = root.systemCategories
    var current = root.systemCategoryOf(root.activeMenu)
    for (var i = 0; i < categories.length; i++) {
      if (categories[i].itemId === current) { root.systemCategoryIndex = i; return }
    }
    root.systemCategoryIndex = Math.max(0, Math.min(root.systemCategoryIndex, categories.length - 1))
  }

  function syncSystemCategoryTo(categoryId) {
    var categories = root.systemCategories
    for (var i = 0; i < categories.length; i++)
      if (categories[i].itemId === categoryId) { root.systemCategoryIndex = i; return }
  }

  // Browsing the left pane previews the category on the right. A category
  // that is an action (About) previews nothing; Enter runs it.
  function selectSystemCategory(index) {
    var categories = root.systemCategories
    if (categories.length === 0) return
    index = Math.max(0, Math.min(index, categories.length - 1))
    root.systemCategoryIndex = index
    var row = categories[index]
    var target = row.kind === "link" ? row.target : row.itemId
    root.navStack = []
    if (row.kind === "menu" || row.kind === "link") root.setActiveMenu(target, false)
    else root.setActiveMenu("root", false)
    root.systemPane = "left"
    root.cursorActive = true
    root.selectedIndex = 0
  }

  function enterSystemPanes() {
    if (!root.systemTwoPane || root.systemMatches.length > 0) return
    if (root.activeMenu === "root") {
      root.selectSystemCategory(root.systemCategoryIndex)
    } else {
      root.syncSystemCategory()
      // A route (SUPER + ESCAPE opens `system`, SUPER + CTRL + C `capture`)
      // or a submenu picked from All asked for that menu, so the keyboard
      // goes to its items on the right -- as in the stock menu -- with the
      // category highlighted on the left. Only a menu with nothing to list
      // leaves the keyboard on the left.
      root.systemPane = displayModel.count > 0 ? "right" : "left"
      // Rows still on their way (a provider's list read for the first time,
      // Appearance > Font) are not an empty menu: when they arrive the
      // keyboard goes to them (rebuildDisplay, paneAwaitsRows).
      root.paneAwaitsRows = displayModel.count === 0
      if (root.systemPane === "right") {
        root.cursorActive = true
        var first = root.nextSelectable(0, 1)
        root.selectedIndex = first >= 0 ? first : 0
        root.revealCursor()
      }
    }
  }

  function activateSystemCategory() {
    var categories = root.systemCategories
    var row = categories[root.systemCategoryIndex]
    if (!row) return
    if (row.kind === "menu" || row.kind === "link") {
      if (displayModel.count === 0) return
      root.systemPane = "right"
      root.cursorActive = true
      root.selectedIndex = root.nextSelectable(0, 1) >= 0 ? root.nextSelectable(0, 1) : 0
      root.revealCursor()
    } else {
      root.applySelected(row.itemId, row.action)
    }
  }

  // Left from the right pane: up one submenu level, or back to the left pane
  // once at the category itself.
  function systemBack() {
    if (root.activeMenu !== "root" && root.item(root.activeMenu)
        && root.item(root.activeMenu).parent !== "root") {
      root.goBack()
      root.systemPane = "right"
      return
    }
    root.systemPane = "left"
  }

  // Switching tab keeps whatever was typed: the same question, asked of
  // another source. The System tab keeps its place in the menu too.
  function setTab(id) {
    if (!Tabs.isTab(id) || root.dmenuActive) return
    root.openTabPending = false
    panel.freezeCardTop()
    // The new tab may not show the answer the form edits; it is offered
    // again by the rebuild if it does.
    root.formField = -1
    root.formFresh = false
    root.activeTab = id
    root.selectedIndex = 0
    root.cursorActive = true
    // Switching to System by hand starts at the top of the tree, not on
    // whatever was browsed last. (Routes such as `capture` open a specific
    // place and go through openRoute, not here.)
    if (id === "system" && !root.filterText.trim()) {
      root.activeMenu = "root"
      root.navStack = []
      root.systemCategoryIndex = 0
    }
    if (id === "system") Qt.callLater(root.enterSystemPanes)
    root.disarmPointer()
    if (id === "apps") root.loadProviderForMenu("apps")
    if (root.filterText.trim()) root.loadProvidersForSearch()
    root.rebuildForQuery()
    fileCtl.requestFileSearch()
  }

  function depthFor(id) {
    return MenuModel.depthFor(root.items, id)
  }

  function pathFor(id) {
    return MenuModel.pathFor(root.items, id)
  }

  function parentPathFor(id) {
    return MenuModel.parentPathFor(root.items, id)
  }

  function isDescendantOf(id, ancestorId) {
    return MenuModel.isDescendantOf(root.items, id, ancestorId)
  }

  function childCount(id) {
    return MenuModel.childCount(root.items, root.itemOrder, id)
  }

  // Guarded items are hidden when their `when:` evaluates false. Static
  // submenus are also hidden when none of their descendants are visible;
  // provider-backed menus stay visible because their rows load on demand.
  // What search results are computed from -- the menu tree and the guard
  // answers -- is always replaced, never changed in place, so a counter
  // bumped on every replacement keys the memos below. A keystroke rebuilt
  // the list 3-5 times (once, then as guards and files landed) and
  // every rebuild searched the whole menu again, re-checking visibility down
  // each submenu: ~30 ms a pass on the VM, ~150 ms on the first keystroke.
  property int menuRevision: 0
  onItemsChanged: root.menuRevision++
  onItemOrderChanged: root.menuRevision++
  onWhenResultsChanged: root.menuRevision++
  onCheckedResultsChanged: root.menuRevision++
  // Plain fields, mutated: filling a memo must not notify bindings that read
  // through it (the System categories are a binding).
  readonly property var searchMemo: ({ visibleRevision: -1, visible: ({}), systemKey: "", systemRows: [], systemDivider: false })

  function isVisible(entry) {
    if (!entry) return false
    var memo = root.searchMemo
    if (memo.visibleRevision !== root.menuRevision) {
      memo.visibleRevision = root.menuRevision
      memo.visible = ({})
    }
    var id = String(entry.id)
    if (!memo.visible.hasOwnProperty(id))
      memo.visible[id] = MenuModel.isVisible(root.items, root.itemOrder, root.whenResults, entry)
    return memo.visible[id]
  }

  // Label with the ✓ marker baked in when `checked:` or `disabled:` evaluated
  // truthy.
  function labelFor(entry) {
    return MenuModel.labelFor(entry, root.checkedResults, root.disabledResults)
  }

  function searchableToken(value) {
    return MenuModel.searchableToken(value)
  }

  function leafIdFor(id) {
    return MenuModel.leafIdFor(id)
  }

  function nameSearchText(entry) {
    return MenuModel.nameSearchText(entry)
  }

  function termInSearchWords(term, text) {
    return MenuModel.termInSearchWords(term, text)
  }

  function descriptionTextMatches(query, text) {
    return MenuModel.descriptionTextMatches(query, text)
  }

  // Rows whose `disabled:` evaluated truthy stay listed but dimmed, and the
  // cursor steps over them.
  function isDisabled(entry) {
    return MenuModel.isDisabled(root.disabledResults, entry)
  }

  // A disabled row earns its place in the submenu it belongs to, where the
  // list around it is the point. Search is a list of what you can do, so it
  // leaves them out.
  function matchesQuery(entry, query) {
    return MenuModel.matchesQuery(entry, query, root.isVisible(entry) && !root.isDisabled(entry))
  }

  function searchScore(entry, query) {
    return MenuModel.searchScore(root.items, entry, query)
  }

  function displayRow(entry, detail, score, section) {
    return MenuModel.displayRow(root.items, root.itemOrder, root.checkedResults, root.disabledResults, entry, detail, score, section)
  }

  function rowSelectable(index) {
    if (index < 0 || index >= displayModel.count) return false
    return !displayModel.get(index).disabled
  }

  // First selectable row at or past `from`, continuing in the direction of
  // travel and wrapping. -1 when every row is disabled, which leaves the menu
  // with no cursor at all rather than one parked on a row Enter won't run.
  function nextSelectable(from, direction) {
    var count = displayModel.count
    if (count === 0) return -1

    var step = direction < 0 ? -1 : 1
    var index = ((from % count) + count) % count
    for (var i = 0; i < count; i++) {
      if (root.rowSelectable(index)) return index
      index = (index + step + count) % count
    }

    return -1
  }

  // Park the cursor on a selectable row after the rows underneath it changed.
  // A menu with nothing selectable in it -- every app in it already installed
  // -- shows no cursor at all, and grows one the moment a row can take it.
  function settleCursor() {
    var target = root.nextSelectable(root.selectedIndex, 1)
    root.selectedIndex = target >= 0 ? target : 0
    root.cursorActive = target >= 0
  }

  // Some searches answer themselves. They all end up as one row at the top of
  // the list with the same shape, so only the icon, the two lines of text and
  // what Enter does with it are worth writing out each time.
  // What a lone "/" lists: one example per answer, each a row that fills the
  // query when picked, so the commands are discoverable without docs.
  readonly property var commandExamples: [
    { icon: "󰃬", example: "2+3*4", detail: root.tr("examples.calculator"), starts: /^[\d.(+\-]|^(sqrt|abs|log|ln|sin|cos|tan|pi)/ },
    { icon: "󰓡", example: "100 km to miles", detail: root.tr("examples.units"), starts: /^[\d.]/ },
    { icon: "󰄔", example: "123 eur to usd", detail: root.tr("examples.currency"), starts: /^[\d.$€£¥]/ },
    { icon: "󰅐", example: "time in tokyo", detail: root.tr("examples.timeZones") },
    { icon: "󰅴", example: "password 24", detail: root.tr("examples.password") },
    { icon: "󰅴", example: "uuid", detail: "UUID v4" },
    { icon: "󰅴", example: "epoch", detail: root.tr("examples.epoch") },
    { icon: "󰅴", example: "sha256 text", detail: "SHA-256" },
    { icon: "󰅴", example: "base64 text", detail: root.tr("examples.base64") },
    { icon: "󰅴", example: "urlencode a b&c", detail: root.tr("examples.urlencode") },
    { icon: "󰚌", example: "kill firefox", detail: root.tr("examples.kill") },
    { icon: "󰖟", example: "github.com", detail: root.tr("examples.url") },
    { icon: "󰆍", example: "shell htop", detail: root.tr("examples.shell") },
    { icon: "󰚩", example: "ai what is Omarchy?", detail: root.tr("examples.ai") }
  ]

  // A hint fits what is typed so far when the typed text is a start of its
  // example ("pa" → "password 24"), its command word starts with the typed
  // one ("sha" → "sha256"), or it opens the way its answers do (a digit for
  // math, units and currency).
  function commandHintMatches(hint, query) {
    var q = String(query || "").toLowerCase()
    if (!q) return true
    var example = hint.example.toLowerCase()
    if (example.indexOf(q) === 0 || q.indexOf(example.split(" ")[0]) === 0) return true
    var word = q.split(/\s+/)[0]
    if (example.split(" ")[0].indexOf(word) === 0) return true
    return !!hint.starts && hint.starts.test(q)
  }

  function commandExampleRows(query) {
    var rows = []
    for (var i = 0; i < root.commandExamples.length; i++) {
      var c = root.commandExamples[i]
      if (!root.commandHintMatches(c, query)) continue
      rows.push(root.queryRow({ id: "example." + i, kind: "example", icon: c.icon,
                                label: "/" + c.example, detail: c.detail, payload: "/" + c.example }))
    }
    return rows
  }

  function queryRow(spec) {
    return {
      itemId: spec.id || (spec.kind + ".result"),
      // A row still waiting on something it needs cannot be acted on, so the
      // cursor steps over it until it can.
      disabled: spec.ready === false,
      kind: spec.kind,
      icon: spec.icon,
      iconFont: "",
      appIcon: "",
      appId: "",
      label: spec.label,
      // Rows that copy or open carry their payload here. The label is written
      // to be read, and it is rarely the exact text that is wanted.
      target: spec.payload || "",
      detail: spec.detail || "",
      path: "",
      imagePath: "",
      swatch: "",
      childCount: 0,
      action: "",
      provider: "",
      score: -1,
      section: "",
      trailText: spec.trail || ""
    }
  }
























  // Goes through the same in-place sync as rebuildDisplay: both fill the one
  // displayModel, and a direct append would bypass the role bookkeeping that
  // keeps a later sync from leaving stale values behind.
  function rebuildDmenuDisplay() {
    root.searchDivider = false

    if (root.mode === "input") {
      root.syncDisplayModel([])
      layoutSerial += 1
      return
    }

    var rows = []
    if (root.dmenuMultiple && root.dmenuOnChange.length === 0) {
      rows.push(MenuModel.sanitizeRow({
        itemId: "dmenu.apply", disabled: false, kind: "dmenu", icon: "", iconFont: "",
        appIcon: "", appId: "", label: root.tr("common.apply"), target: "",
        detail: root.trn("menu.selectedCount", root.dmenuSelected.length).arg(Commons.I18n.formatNumber(root.dmenuSelected.length)), path: "", imagePath: "", swatch: "", childCount: 0,
        action: "", provider: "", score: -1, section: "", trailText: ""
      }))
    }
    var query = root.filterText.trim().toLowerCase()
    for (var i = 0; i < root.dmenuOptions.length; i++) {
      // An option is "<label>", "<glyph>\t<label>", or
      // "<glyph>\t<label>\t<subtext>". The glyph never comes back with the
      // selection; the subtext renders under the label, filters alongside it,
      // and returns with the selection as a stable key for same-named rows.
      var parts = String(root.dmenuOptions[i] || "").split("\t")
      var icon = parts.length > 1 ? parts.shift() : ""
      var label = parts.shift() || ""
      var detail = parts.join("\t")
      if (query && label.toLowerCase().indexOf(query) < 0
          && detail.toLowerCase().indexOf(query) < 0) continue
      rows.push(root.markRow(MenuModel.sanitizeRow({
        itemId: "dmenu." + i,
        disabled: false,
        kind: "dmenu",
        icon: root.dmenuMultiple ? (root.dmenuSelected.indexOf(MenuModel.dmenuValue(root.dmenuOptions[i])) !== -1 ? "✓" : "○") : icon,
        iconFont: "",
        appIcon: "",
        appId: "",
        label: label,
        target: "",
        detail: detail,
        path: "",
        imagePath: "",
        swatch: "",
        childCount: 0,
        action: "",
        provider: "",
        score: i,
        section: "",
        trailText: ""
      })))
    }
    root.syncDisplayModel(rows)

    layoutSerial += 1

    if (displayModel.count === 0) selectedIndex = 0
    else if (selectedIndex >= displayModel.count) selectedIndex = displayModel.count - 1
    else if (selectedIndex < 0) selectedIndex = 0

    Qt.callLater(function() {
      if (displayModel.count > 0) root.revealCursor()
    })
  }

  function updateDmenuChecks() {
    for (var i = 0; i < displayModel.count; i++) {
      var row = displayModel.get(i)
      if (row.itemId === "dmenu.apply") {
        displayModel.setProperty(i, "detail", root.trn("menu.selectedCount", root.dmenuSelected.length).arg(Commons.I18n.formatNumber(root.dmenuSelected.length)))
      } else if (row.kind === "dmenu") {
        var value = MenuModel.dmenuValue(root.dmenuOptions[Number(row.itemId.substring(6))])
        displayModel.setProperty(i, "icon", root.dmenuSelected.indexOf(value) !== -1 ? "✓" : "○")
      }
    }
  }

  // How many rows each source gets in All before its own tab is the place to
  // look further.
  readonly property int allSectionLimit: 5

  // Menu entries under `scope` matching `query`, best first. Applications are
  // never part of it: they have their own tab and their own section.
  // `markDrilldown` splits direct children from deeper matches with the
  // divider the System tab has always drawn; All sections them itself.
  // Memoized on the query, the scope and menuRevision: the rows are the same
  // until one of them changes. A copy of the list is returned; the rows are
  // shared, and nothing downstream changes them except sanitizeRow, which is
  // idempotent.
  function systemSearchRows(query, scope, markDrilldown) {
    var memo = root.searchMemo
    var key = root.menuRevision + "\n" + query + "\n" + scope + "\n" + (markDrilldown ? 1 : 0)
    if (memo.systemKey !== key) {
      // The divider flag is a side effect of the search; record this
      // search's own, whatever an earlier call in the same rebuild set.
      var dividerBefore = root.searchDivider
      root.searchDivider = false
      memo.systemRows = root.computeSystemSearchRows(query, scope, markDrilldown)
      memo.systemDivider = root.searchDivider
      memo.systemKey = key
      root.searchDivider = dividerBefore
    }
    if (memo.systemDivider) root.searchDivider = true
    return memo.systemRows.slice()
  }

  function computeSystemSearchRows(query, scope, markDrilldown) {
    var currentRows = []
    var drilldownRows = []

    for (var i = 0; i < root.itemOrder.length; i++) {
      var entry = root.item(root.itemOrder[i])
      if (!entry || entry.id === "root") continue
      if (root.isAppEntry(entry)) continue
      if (!root.isDescendantOf(entry.id, scope)) continue
      var score
      if (root.matchesQuery(entry, query)) {
        score = root.searchScore(entry, query)
      } else {
        // "update omarchy": matched along the path, ranked by the terms the
        // entry matched itself, after every direct match.
        var ownTerms = MenuModel.pathMatchTerms(root.items, entry, query, root.isVisible(entry))
        if (ownTerms === null) continue
        score = root.searchScore(entry, ownTerms) + MenuModel.SEARCH_TIER * 100
      }

      var row = root.displayRow(entry, root.parentPathFor(entry.id), score)
      if (entry.parent === scope) currentRows.push(row)
      else drilldownRows.push(row)
    }

    var searchSort = function(a, b) {
      if (a.score !== b.score) return a.score - b.score
      return a.path.localeCompare(b.path)
    }
    currentRows.sort(searchSort)
    drilldownRows.sort(searchSort)

    if (markDrilldown && currentRows.length > 0 && drilldownRows.length > 0) {
      root.searchDivider = true
      for (var d = 0; d < drilldownRows.length; d++) drilldownRows[d].section = "drilldown"
    }
    return currentRows.concat(drilldownRows)
  }

  // The System tab: the menu as it always was, minus applications.
  function systemTabRows(query, active) {
    var rows = []
    if (query) {
      // The launcher's System tab searches the whole menu: with two panes the
      // active menu is merely the category being browsed, not a scope anyone
      // chose. (Without tabs -- never the case here -- the stock submenu
      // scope still applies.)
      var scope = root.tabsActive ? "root" : active
      rows = root.plainAnswerRows(query).concat(root.systemSearchRows(query, scope, true))
      // Nothing in the menu, and nothing that answered itself. Offer to look
      // it up rather than showing the empty state.
      if (rows.length === 0) {
        var fallback = answerEngine.webSearchRow(query)
        if (fallback) rows.push(fallback)
      }
      return rows
    }

    // An Alt stand-in (Omarchy 4.6 `alt:`) shows in place of its row while
    // Alt is held, never beside it; Enter or a click then runs it.
    var altVariants = MenuModel.altVariantIds(root.items, root.itemOrder)
    for (var j = 0; j < root.itemOrder.length; j++) {
      var child = root.item(root.itemOrder[j])
      if (!child || child.parent !== active) continue
      if (altVariants[child.id]) continue
      if (root.hiddenFromList(child) || root.isAppEntry(child)) continue
      if (!root.isVisible(child)) continue
      var variant = root.altHeld ? root.altVariantFor(child) : null
      rows.push(variant ? root.displayRow(variant, variant.description, child.order)
                        : root.displayRow(child, child.description, child.order))
    }
    return rows
  }

  function altVariantFor(entry) {
    return MenuModel.altVariant(root.items, root.whenResults, root.disabledResults, entry)
  }

  // Whether the rows on show have an Alt stand-in, so holding Alt only
  // rebuilds the list when something in it changes.
  function activeMenuHasAltVariant() {
    if (root.mode !== "menu" || root.activeTab !== "system" || root.filterText.trim()) return false
    for (var i = 0; i < root.itemOrder.length; i++) {
      var entry = root.item(root.itemOrder[i])
      if (entry && entry.parent === root.activeMenu && entry.alt && root.altVariantFor(entry)) return true
    }
    return false
  }

  // The Apps tab: every application, alphabetical, or the matches for the
  // query, best first. DesktopEntries can reorder its values when an
  // application starts, so the order is imposed here rather than inherited.
  // group: the Apps tab's category (AppCategories.js); All's section passes
  // none and lists every app.
  function appTabRows(query, group) {
    var rows = []
    for (var i = 0; i < root.itemOrder.length; i++) {
      var entry = root.item(root.itemOrder[i])
      if (!entry || entry.kind !== "app") continue
      if (group && !AppCategories.inGroup(entry.appGroups, group)) continue
      if (query && !root.matchesQuery(entry, query)) continue
      rows.push(root.displayRow(entry, entry.description, query ? root.searchScore(entry, query) : 0))
    }

    rows.sort(function(a, b) {
      if (query && a.score !== b.score) return a.score - b.score
      var aLabel = String(a.label || "").toLowerCase()
      var bLabel = String(b.label || "").toLowerCase()
      if (aLabel !== bLabel) return aLabel < bLabel ? -1 : 1
      return String(a.itemId || "") < String(b.itemId || "") ? -1 : 1
    })
    return rows
  }

  // All: nothing until something is typed, then the answers that computed
  // themselves on top and a section per source under them.
  function allTabRows(query) {
    if (!query) return []

    var sections = []
    var totals = ({})
    var order = Tabs.orderSections(root.allSectionOrder)
    for (var i = 0; i < order.length; i++) {
      var id = order[i].id
      if (!root.inAll(id)) continue
      var sectionRows = id === "apps" ? root.appTabRows(query)
        : id === "windows" ? windowCtl.windowRows(query)
        : id === "files" ? fileCtl.fileSectionRows(false)
        : id === "folders" ? fileCtl.fileSectionRows(true)
        : root.systemSearchRows(query, "root", false)
      // As tiles, Apps fills up to AllTiles.ROWS strips instead.
      var limit = id === "apps" && root.allAppsView === "grid" && root.tilesDrawn ? AllTiles.ROWS * root.allTileColumns : 0
      sections.push({ title: root.tr("tabs." + id), rows: sectionRows, limit: limit })
      totals[id] = sectionRows.length
    }
    if (!Tabs.sameCounts(totals, root.allSectionTotals)) root.allSectionTotals = totals
    var rows = root.plainAnswerRows(query).concat(Tabs.composeSections(sections, root.allSectionLimit))

    if (rows.length === 0) {
      var fallback = answerEngine.webSearchRow(query)
      if (fallback) rows.push(fallback)
    }
    return rows
  }

  // The list is updated in place rather than cleared and refilled; see
  // MenuModel.syncRows. displayRoles remembers every role a row has carried,
  // so one a new row lacks is reset rather than left showing the previous
  // row's value.
  property var displayRoles: ({})
  function syncDisplayModel(rows) {
    root.shownRows.rows = rows
    MenuModel.syncRows(displayModel, rows, root.displayRoles)
  }

  // keepSelection: the list is being rebuilt under an unchanged query (late
  // results, a provider refresh), so the cursor follows its item rather than
  // staying on an index that now holds something else.
  function recordRebuild(start) {
    var elapsed = Date.now() - start
    root.perfRebuildMs += elapsed
    root.perfRebuilds++
    console.info("omni-perf generation/rebuild_count/rebuild_ms/cumulative_ms",
                 root.perfGeneration, root.perfRebuilds, elapsed, root.perfRebuildMs)
  }

  function rebuildDisplay(keepSelection) {
    var start = root.perfEnabled ? Date.now() : 0
    // Only All's branch and Apps' pinned strip lay out tiles; every other
    // list has none.
    var tiles = []
    var pinnedCount = 0
    root.pinnedCount = 0
    if (root.dmenuActive) {
      root.allTiles = tiles
      root.refreshAnswerForm([])
      root.rebuildDmenuDisplay()
      if (start) root.recordRebuild(start)
      return
    }

    // Only a row the user moved to is followed. The top row is where typing
    // puts the cursor: late results that rank something else first keep it
    // there. (The list is now updated in place, so the old top row is still
    // in the model when they arrive and would otherwise drag the cursor down
    // to wherever it ranks.)
    var previousId = ""
    var previousSection = ""
    if (keepSelection && root.selectedIndex > 0 && root.selectedIndex < displayModel.count) {
      previousId = displayModel.get(root.selectedIndex).itemId
      previousSection = displayModel.get(root.selectedIndex).section
    }

    if (!root.rowsLoaded) {
      root.refreshAnswerForm([])
      root.allTiles = tiles
      root.shownRows.rows = []
      displayModel.clear()
      if (start) root.recordRebuild(start)
      return
    }
    if (root.showsSystemRows()) root.ensureGuards()

    var active = root.item(root.activeMenu) ? root.activeMenu : "root"
    root.activeMenu = active
    var query = root.filterText.trim()
    root.searchDivider = false

    var rows = []
    // A question for the agent is not also a search: the AI panel takes the
    // card's body, and nothing is looked up until Enter.
    if (aiCtl.isAiMode) rows = []
    // Command mode: the answer once there is one; until then the hints that
    // still fit what is typed.
    else if (root.commandMode) {
      rows = root.answerQuery ? answerEngine.queryRows(root.answerQuery) : []
      if (rows.length === 0) rows = root.commandExampleRows(root.answerQuery)
    }
    // Two panes show the active menu's own entries, never filtered: a search
    // moves the selection instead. A category that is an action (About) has
    // no entries to show, and "root" would otherwise list the categories
    // again on the right.
    else if (root.activeTab === "system" && root.systemTwoPane)
      rows = active === "root" ? [] : root.systemTabRows("", active)
    else if (root.activeTab === "system") rows = root.systemTabRows(query, active)
    else if (root.activeTab === "apps") {
      // The category filter's group, All while it is off: a search looks
      // within it.
      var group = root.appCategories ? root.appCategory : AppCategories.ALL
      rows = root.appTabRows(query, group)
      // The pinned strip: only before anything is typed, where a search
      // ranks the best match first and Enter takes it, and only under All. A
      // pinned app is also in the list under it, where alphabetical order
      // expects it.
      var pinned = query || group !== AppCategories.ALL ? [] : root.pinnedRows()
      pinnedCount = pinned.length
      if (pinnedCount > 0 && root.appsView === "grid") {
        var pad = Pinned.gridPadding(pinnedCount, root.gridColumns)
        for (var p = 0; p < pad; p++) pinned.push(Pinned.padRow(p, root.pinnedSection))
      }
      rows = pinned.concat(rows)
      if (pinnedCount > 0 && root.appsView !== "grid" && root.tilesDrawn)
        tiles = AllTiles.layout(rows, root.pinnedSection, root.allTileColumns, true)
    }
    else if (root.activeTab === "windows") rows = windowCtl.windowRows(query)
    else if (root.activeTab === "clipboard") rows = clipboardCtl.rows(query)
    else if (root.activeTab === "all") {
      rows = root.allTabRows(query)
      if (root.allAppsView === "grid" && root.tilesDrawn)
        tiles = AllTiles.layout(rows, Tabs.headerSection(root.tr("tabs.apps")), root.allTileColumns)
    }
    else if (root.activeTab === "files" || root.activeTab === "folders") rows = fileCtl.filesTabRows()

    root.showingCommandHints = root.commandMode && rows.length > 0 && rows[0].kind === "example"
    root.refreshAnswerForm(rows)
    if (root.showingCommandHints) root.cursorActive = false

    // Sanitized here rather than in each builder: this is the one place
    // every row passes through on its way to the ListView.
    for (var k = 0; k < rows.length; k++) rows[k] = root.markRow(MenuModel.sanitizeRow(rows[k]))
    // Before the sync, so a delegate made for a tile row already sees it.
    root.allTiles = tiles
    root.pinnedCount = pinnedCount
    root.syncDisplayModel(rows)
    layoutSerial += 1

    // A pinned app is listed twice: follow the copy that was selected.
    var kept = -1
    for (var r = 0; r < rows.length && kept < 0 && previousId; r++)
      if (rows[r].itemId === previousId && rows[r].section === previousSection) kept = r
    if (kept < 0) kept = Tabs.indexOfItem(rows, previousId)
    if (kept >= 0) selectedIndex = kept

    if (root.paneAwaitsRows && displayModel.count > 0 && root.systemTwoPane && root.activeMenu !== "root") {
      root.paneAwaitsRows = false
      root.systemPane = "right"
      root.cursorActive = true
      selectedIndex = 0
    }
    root.settleCursor()

    Qt.callLater(function() {
      if (displayModel.count > 0) root.revealCursor()
    })
    if (start) root.recordRebuild(start)
  }

  // Contain alone parks the cursor row flush with the viewport edge, hiding
  // the neighbor entirely and losing the fold affordance. Keep the next
  // hidden row peeking past the cursor in the direction of travel.
  function revealCursor() {
    if (displayModel.count === 0) return
    if (root.gridActive) {
      appGrid.positionViewAtIndex(root.selectedIndex, GridView.Contain)
      return
    }
    // A tile is revealed as its whole strip: the strip's lead row, drawn the
    // full tile height tall. In the pinned block, the tile's line of it (and
    // the block's padding at either end).
    var tile = root.allTiles[root.selectedIndex]
    var index = tile ? tile.lead : root.selectedIndex
    var last = tile ? tile.lead + tile.count - 1 : index
    resultList.positionViewAtIndex(index, ListView.Contain)

    var item = resultList.itemAtIndex(index)
    if (!item) return
    var top = item.y
    var itemHeight = tile ? root.allTileHeight : item.height
    if (tile && tile.lines) {
      var pad = root.stripPad(tile)
      top += tile.line > 0 ? pad + tile.line * root.allTileHeight : 0
      itemHeight = root.allTileHeight + (tile.line > 0 ? 0 : pad) + (tile.line === tile.lines - 1 ? pad : 0)
    }

    var reach = root.rowPeek + root.rowSpacing
    if (last < displayModel.count - 1) {
      var maxY = Math.max(resultList.originY, resultList.originY + resultList.contentHeight - resultList.height)
      var overhang = top + itemHeight + reach - (resultList.contentY + resultList.height)
      if (overhang > 0) resultList.contentY = Math.min(resultList.contentY + overhang, maxY)
    }
    if (index > 0 || top > item.y) {
      var underhang = resultList.contentY - (top - reach)
      if (underhang > 0) resultList.contentY = Math.max(resultList.contentY - underhang, resultList.originY)
    }
  }

  // The examples under a lone "/" are a read-only hint: no cursor, nothing
  // to pick.
  property bool showingCommandHints: false // set by rebuildDisplay

  function select(delta) {
    if (displayModel.count === 0 || root.showingCommandHints) return

    root.disarmPointer()
    // All's app tiles (AllTiles.js): Up and Down go strip by strip, and a
    // move that lands inside a strip from outside it takes its first tile.
    var target
    if (!cursorActive) {
      target = AllTiles.enter(root.allTiles, delta < 0 ? displayModel.count - 1 : 0)
    } else if (Math.abs(delta) === 1) {
      target = AllTiles.step(root.allTiles, selectedIndex, delta, displayModel.count)
    } else {
      target = AllTiles.enter(root.allTiles, (selectedIndex + delta + displayModel.count) % displayModel.count)
    }
    // Disabled rows (installed software, `disabled:` guards) never take the cursor.
    target = root.nextSelectable(target, delta)
    if (target < 0) return
    cursorActive = true
    selectedIndex = target
    revealCursor()
  }

  function setFilter(nextFilter) {
    panel.freezeCardTop()
    root.filterText = nextFilter
    root.selectedIndex = 0
    root.cursorActive = root.mode !== "input"
    root.disarmPointer()
    if (!root.dmenuActive && !root.commandMode && root.filterText.trim()) root.loadProvidersForSearch()
    root.rebuildForQuery()
    fileCtl.requestFileSearch()
  }

  // ------------------------------------------------------------ answer forms

  // Whether the line reads as a form. Only offered while its answer leads the
  // rows -- a form for an answer that is not on show would edit nothing
  // visible -- and left alone while a field is focused, where the spans are
  // the ones the edits carried along.
  function refreshAnswerForm(rows) {
    if (root.formField >= 0) return
    var lead = rows.length > 0 ? rows[0] : null
    var shown = !!lead && (lead.kind === "calc" || lead.kind === "currency" || lead.kind === "unit")
    var form = shown && !aiCtl.isAiMode ? MenuModel.answerFormFields(root.filterText) : null
    if (JSON.stringify(form) !== JSON.stringify(root.answerForm)) root.answerForm = form
  }

  // Tab focuses the first value, Shift+Tab the last.
  function enterForm(back) {
    if (!root.answerForm || root.answerForm.fields.length === 0) return false
    root.formField = back ? root.answerForm.fields.length - 1 : 0
    root.formFresh = true
    return true
  }

  function leaveForm() {
    root.formField = -1
    root.formFresh = false
    root.rebuildDisplay(true)
  }

  function moveFormField(step) {
    var count = root.answerForm.fields.length
    root.formField = ((root.formField + step) % count + count) % count
    root.formFresh = true
  }

  function focusedFieldText() {
    var field = root.answerForm.fields[root.formField]
    return root.filterText.slice(field.start, field.end)
  }

  // Splice the focused field and keep the spans the edit worked out.
  function applyFormEdit(replacement) {
    var edited = MenuModel.editFormField(root.filterText, root.answerForm.fields, root.formField, replacement)
    if (!edited) {
      root.leaveForm()
      return
    }
    root.answerForm = { kind: edited.kind || root.answerForm.kind, fields: edited.fields }
    root.formFresh = false
    root.formWriting = true
    try {
      root.setFilter(edited.text)
    } finally {
      root.formWriting = false
    }
  }

  // Keys while a field is focused. Returns false for anything that should
  // fall through to the menu: Enter, Ctrl+1..7, Ctrl+Tab, paste, Ctrl+U.
  function handleFormKey(event) {
    if ((event.key === Qt.Key_Tab || event.key === Qt.Key_Backtab) && !(event.modifiers & Qt.ControlModifier)) {
      root.moveFormField(event.key === Qt.Key_Backtab || (event.modifiers & Qt.ShiftModifier) ? -1 : 1)
      return true
    }
    if (event.key === Qt.Key_Escape) {
      root.leaveForm()
      return true
    }
    if (event.key === Qt.Key_Backspace && !(event.modifiers & (Qt.AltModifier | Qt.MetaModifier))) {
      root.applyFormEdit((event.modifiers & Qt.ControlModifier) ? "" : root.focusedFieldText().slice(0, -1))
      return true
    }
    var letter = KeySheet.letterArrow(event.key, event.modifiers)
    if (letter !== 0 || ((event.key === Qt.Key_Up || event.key === Qt.Key_Down) && KeySheet.heldModifiers(event.modifiers) === Qt.NoModifier)) {
      var field = root.answerForm.fields[root.formField]
      var next = MenuModel.cycleFormValue(field.kind, root.focusedFieldText(), event.key === Qt.Key_Up || letter < 0 ? 1 : -1)
      if (!next) return false
      root.applyFormEdit(next)
      // Still a value picked, not one being typed: the next key replaces it.
      root.formFresh = true
      return true
    }
    if (KeySheet.typesCharacter(event.text, event.modifiers)) {
      root.applyFormEdit(root.formFresh ? event.text : root.focusedFieldText() + event.text)
      return true
    }
    return false
  }

  // Menu entries matching the query, best first (ids).
  function updateSystemMatches() {
    var query = root.filterText.trim()
    if (!query || !root.tabsActive || root.activeTab !== "system" || aiCtl.isAiMode || root.commandMode) {
      root.systemMatches = []
      root.systemMatchIndex = 0
      return
    }
    var rows = root.systemSearchRows(query, "root", false)
    var ids = []
    for (var i = 0; i < rows.length; i++) ids.push(rows[i].itemId)
    root.systemMatches = ids
    root.systemMatchIndex = 0
  }

  // Put the tree on a match: open the menu it lives in and park the cursor on
  // it, or -- for a top-level category -- highlight it on the left. The query
  // stays; Esc clears it and leaves the tree where it is.
  function rebuildForQuery() {
    root.updateSystemMatches()
    // A jump commits the destination rows before selecting the hit. Only
    // build here when there was no jump; keep the result ready for Enter.
    if (!root.systemTwoPane || !root.jumpToSystemMatch(0)) root.rebuildDisplay()
  }

  function jumpToSystemMatch(index) {
    var count = root.systemMatches.length
    if (count === 0) return false
    index = ((index % count) + count) % count
    root.systemMatchIndex = index
    var entry = root.item(root.systemMatches[index])
    if (!entry) return false
    root.navStack = []
    root.paneAwaitsRows = false
    root.cursorActive = true
    if (entry.parent === "root") {
      root.activeMenu = (entry.kind === "menu") ? entry.id : (entry.kind === "link" ? entry.target : "root")
      root.rebuildDisplay()
      root.syncSystemCategoryTo(entry.id)
      root.systemPane = "left"
      root.selectedIndex = 0
      return true
    }
    root.activeMenu = entry.parent
    root.rebuildDisplay()
    root.syncSystemCategory()
    root.systemPane = "right"
    for (var i = 0; i < displayModel.count; i++) {
      if (displayModel.get(i).itemId === entry.id) { root.selectedIndex = i; break }
    }
    root.revealCursor()
    return true
  }

  // A submenu entered while its rows were still loading: the first rows to
  // arrive take the keyboard and the cursor (enterSystemPanes).
  property bool paneAwaitsRows: false

  function setActiveMenu(id, pushHistory, fromPointer) {
    root.paneAwaitsRows = false
    panel.freezeCardTop()
    if (!root.item(id)) id = "root"
    if (pushHistory && id !== root.activeMenu) root.navStack = root.navStack.concat([root.activeMenu])
    root.activeMenu = id
    root.filterText = ""
    root.systemMatches = []
    root.selectedIndex = 0
    root.cursorActive = true
    if (fromPointer) pointerGate.allowInitialSample()
    else root.disarmPointer()
    root.rebuildDisplay()
    root.invalidateVolatileProvider(id)
    root.loadProviderForMenu(id)
  }

  // Files' next order (Ctrl+S, or a view's readout clicked).
  function nextFileSort() {
    fileCtl.fileSortMode = FileSearch.nextSortMode(fileCtl.fileSortMode)
    root.selectedIndex = 0
    root.rebuildDisplay()
  }

  function goBack() {
    if (root.activeMenu === "root") return false
    if (root.systemTwoPane) Qt.callLater(root.syncSystemCategory)

    // Coming back lands on the row that was opened, not the top of the list.
    var left = root.activeMenu
    if (root.navStack.length > 0) {
      var previous = root.navStack[root.navStack.length - 1]
      root.navStack = root.navStack.slice(0, root.navStack.length - 1)
      root.setActiveMenu(previous, false)
    } else {
      var active = root.item(root.activeMenu)
      root.setActiveMenu((active && active.parent) ? active.parent : "root", false)
    }
    root.selectRowFor(left)
    return true
  }

  // Put the cursor on the row that opens `id` (a submenu, or a link to it).
  function selectRowFor(id) {
    for (var i = 0; i < displayModel.count; i++) {
      var row = displayModel.get(i)
      if (row.itemId === id || (row.kind === "link" && row.target === id)) {
        if (!root.rowSelectable(i)) return false
        root.selectedIndex = i
        root.cursorActive = true
        Qt.callLater(root.revealCursor)
        return true
      }
    }
    return false
  }

  // launchNew: Shift+Enter on an application starts another instance even
  // when it already has a window open.
  function activateIndex(index, fromPointer, launchNew) {
    if (root.deleteConfirmOpen) return
    if (root.dmenuActive) {
      if (root.mode === "input") {
        root.applyDmenuSelection(root.filterText)
        return
      }
      if (index < 0 || index >= displayModel.count) return
      var picked = displayModel.get(index)
      // A keybinding runs what it is bound to, as omarchy-menu-keybindings
      // --dispatch does for the stock menu.
      if (root.mode === "keybindings") {
        var bound = root.keybindingsEntries[Number(String(picked.itemId).substring(6))]
        applySerial = requestSerial
        opened = false
        filterText = ""
        if (bound && bound.dispatcher)
          Util.execArgv(["omarchy-menu-keybindings", "--dispatch", bound.dispatcher, bound.arg])
        return
      }
      if (root.dmenuMultiple) {
        if (picked.itemId === "dmenu.apply") {
          root.applyDmenuSelection(JSON.stringify(MenuModel.dmenuSelections(root.dmenuOptions, root.dmenuSelected)))
        } else {
          var value = MenuModel.dmenuValue(root.dmenuOptions[Number(picked.itemId.substring(6))])
          var selected = MenuModel.toggleDmenuSelection(selectionProc.requestedSelection(), value)
          if (root.dmenuOnChange.length > 0) {
            selectionProc.enqueue(selected)
          } else {
            root.dmenuSelected = selected
            root.updateDmenuChecks()
          }
        }
      } else {
        root.applyDmenuSelection(picked.detail ? picked.label + "\t" + picked.detail : picked.label)
      }
      return
    }

    if (!root.rowSelectable(index)) return

    var row = displayModel.get(index)
    if (row.kind === "menu" || row.kind === "link") {
      // A submenu found from All is entered where submenus live, with the
      // left pane lined up on it rather than on whatever was browsed last.
      var fromOtherTab = root.activeTab !== "system"
      if (fromOtherTab) root.activeTab = "system"
      root.setActiveMenu(row.target || row.itemId, !fromOtherTab, fromPointer)
      if (fromOtherTab) root.navStack = []
      if (root.systemTwoPane) root.enterSystemPanes()
    } else if (row.kind === "app") {
      var appId = row.appId
      var label = row.label
      // A running application is switched to, the way a dock does; Shift
      // opens another one.
      var openWindow = launchNew ? "" : windowCtl.latestWindowOf(appId)
      if (openWindow) {
        root.focusWindow(openWindow)
        return
      }
      applySerial = requestSerial
      opened = false
      filterText = ""
      root.launchApp(appId, label)
    } else if (row.kind === "window") {
      root.focusWindow(row.target)
    } else if (row.kind === "clipboard") {
      clipboardCtl.paste(row.target, false)
    } else if (row.kind === "example") {
      return // read-only hint
    } else if (row.kind === "shell") {
      root.runInTerminal(row.target)
    } else if (row.kind === "file") {
      root.openFile(row.target)
    } else if (row.kind === "folder") {
      fileCtl.learnFolder(row.target)
      root.openPath(row.target)
    } else if (row.kind === "kill") {
      root.killProcess(row.target)
    } else if (row.kind === "url" || row.kind === "websearch") {
      root.openUrl(row.target)
    } else if (row.kind === "calc" || row.kind === "currency" || row.kind === "unit"
             || row.kind === "util" || row.kind === "time") {
      root.copyToClipboard(row.target || row.label)
    } else {
      root.applySelected(row.itemId, row.action)
    }
  }

  function requestDeleteSelected() {
    if (!root.cursorActive || root.selectedIndex < 0 || root.selectedIndex >= displayModel.count) return
    var row = displayModel.get(root.selectedIndex)
    if (!row || row.kind !== "app") return
    root.deleteTarget = { appId: row.appId, label: row.label }
    deleteConfirm.selectedIndex = 1
    root.deleteConfirmOpen = true
  }

  function cancelDelete() {
    root.deleteConfirmOpen = false
    root.deleteTarget = null
    deleteConfirm.selectedIndex = 1
    root.disarmPointer()
    Qt.callLater(function() { keyCatcher.forceActiveFocus() })
  }

  function confirmDelete() {
    var target = root.deleteTarget
    root.deleteConfirmOpen = false
    root.deleteTarget = null
    if (!target) return
    // With the shared app library (Omarchy 4.6) the menu stays open: the app
    // drops out of the list once it is gone, and only an uninstall that needs
    // a terminal closes it (onRemovalNeedsTerminal). Without it the removal
    // runs on its own, and the menu gets out of its way.
    if (root.appLibrary) {
      deleteConfirm.selectedIndex = 1
      root.disarmPointer()
      Qt.callLater(function() { keyCatcher.forceActiveFocus() })
    } else {
      root.cancel()
    }
    root.removeApp(target.appId, target.label)
  }

  function applyDmenuSelection(value) {
    applySerial = requestSerial
    opened = false
    filterText = ""
    root.finishRequest(value)
  }

  // How many windows an application has open, for the running marker on its
  // row or tile. Reads windowCtl.windowsByAppId, so bindings on it update as
  // windows open and close.
  function appWindowCount(appId) {
    return windowCtl.windowCountOf(appId)
  }

  // The workspace of an application's most recent window ("" when none is
  // open), for the forms' views' running marks.
  function appWorkspace(appId) {
    return windowCtl.workspaceOf(appId)
  }

  // Closes the menu first: the dispatch switches workspace (or raises the
  // scratchpad) and hands the window keyboard focus, which the menu's layer
  // would otherwise keep.
  function focusWindow(address) {
    applySerial = requestSerial
    opened = false
    filterText = ""
    windowCtl.focusWindow(address)
  }

  // SIGTERM rather than SIGKILL: the point is to close something that has
  // stopped behaving, and letting it clean up after itself is the better
  // default. Anything that ignores it is a job for a terminal.
  // `target` is "<pid>:<starttime>" from the listing, which may be seconds
  // old: MenuModel.KILL_PROGRAM signals through a pidfd and only if that pid
  // still is the process listed, never a process that reused the pid.
  function killProcess(target) {
    if (!/^\d+:\d+$/.test(String(target || ""))) return
    applySerial = requestSerial
    opened = false
    filterText = ""
    Quickshell.execDetached(["perl", "-e", MenuModel.KILL_PROGRAM, "--", String(target)])
  }

  // Read at the moment it is asked for rather than watched in the background:
  // the menu wants the clipboard once, and nothing here should be holding on
  // to whatever was copied. A clipboard with no text in it -- an image, say --
  // makes wl-paste fail, which is the right outcome: nothing is pasted.
  function pasteIntoFilter() {
    if (pasteProc.running) return
    pasteProc.command = root.boundedCommand("wl-paste --no-newline --type text 2>/dev/null", 5, 4096)
    pasteProc.running = true
  }

  // omarchy-launch-browser rather than xdg-open: it resolves the default
  // browser through xdg-settings and focuses the window once it is up.
  //
  // Also carries the "? <query>" search handoff, which is not a URL. Both are
  // a single quoted argument to the browser, so they travel the same way.
  function openUrl(url) {
    if (!url) return
    applySerial = requestSerial
    opened = false
    filterText = ""
    Quickshell.execDetached(["omarchy-launch-browser", String(url)])
  }

  function copyToClipboard(text) {
    applySerial = requestSerial
    opened = false
    filterText = ""
    root.copyText(text)
  }

  // Text reaches wl-copy on its stdin, exactly as given (no trailing
  // newline), and of any size: an argument is limited to 128 KiB by the
  // kernel, an AI answer may be larger. A copy asked for while one is being
  // written replaces the queued one.
  function copyText(text) {
    clipboardProc.queued = String(text === null || text === undefined ? "" : text)
    clipboardProc.hasQueued = true
    if (!clipboardProc.running) clipboardProc.startNext()
  }

  function applySelected(id, action) {
    if (!id) { cancel(); return }

    applySerial = requestSerial
    opened = false
    filterText = ""
    root.runAction(action)
  }

  function cancel() {
    if (root.dmenuActive) root.finishRequest(null)
    opened = false
    filterText = ""
  }

  function openExistingMenu(initialMenu) {
    requestSerial += 1
    mode = "menu"
    requestActive = false
    selectionFile = ""
    doneFile = ""
    activeMenu = root.item(initialMenu) ? initialMenu : "root"
    navStack = []
    filterText = ""
    selectedIndex = 0
    cursorActive = true
    root.disarmPointer()
    // Guards are evaluated when System rows are first shown in this open,
    // not here: see ensureGuards.
    root.guardsCurrent = false
    root.followFocusedMonitor()
    opened = true
    rebuildDisplay()
    invalidateVolatileProvider(activeMenu)
    loadProviderForMenu(activeMenu)
    // The shell may start before first-install packages have finished placing
    // their icons. Refresh here even when the desktop entry list did not change.
    if (root.appLibrary) root.appLibrary.refreshIcons()
    else root.refreshFallbackIcons()

    panel.primeFocus()
    Qt.callLater(function() { keyCatcher.forceActiveFocus() })
  }

  function openDmenu(payload) {
    requestSerial += 1
    root.leaveLauncher()
    mode = payload.mode === "input" ? "input" : "select"
    dmenuPrompt = MenuModel.sanitizeText(String(payload.prompt || (mode === "input" ? root.tr("menu.inputPrompt") : root.tr("menu.selectPrompt"))), 256)
    // Whatever a caller sends over IPC: at most 100000 options, and none
    // over 64 KiB (the value is returned as typed, so a longer one is left
    // out rather than cut).
    var options = []
    var given = Array.isArray(payload.options) ? payload.options : []
    for (var o = 0; o < given.length && options.length < 100000; o++) {
      var option = String(given[o] === null || given[o] === undefined ? "" : given[o])
      if (option.length <= 65536) options.push(option)
    }
    dmenuOptions = options
    dmenuMultiple = mode === "select" && payload.multiple === true
    dmenuOnChange = dmenuMultiple && Array.isArray(payload.onChange)
      && payload.onChange.every(function(arg) { return typeof arg === "string" }) ? payload.onChange : []
    dmenuChangeKey = String(payload.changeKey || JSON.stringify(dmenuOnChange))
    dmenuSelected = MenuModel.dmenuSelections(dmenuOptions, Array.isArray(payload.selected) ? payload.selected : [], dmenuOnChange.length > 0)
    dmenuSaved = dmenuSelected
    if (dmenuOnChange.length > 0)
      dmenuSelected = MenuModel.dmenuSelections(dmenuOptions, selectionProc.requestedSelection(), true)
    selectionFile = String(payload.selectionFile || "")
    doneFile = String(payload.doneFile || "")
    requestActive = !!doneFile
    dmenuWidth = Math.max(1, Number(payload.width || 300))
    dmenuMaxHeight = Math.max(0, Number(payload.maxHeight || 0))
    activeMenu = "root"
    navStack = []
    filterText = ""
    selectedIndex = 0
    cursorActive = mode !== "input"
    root.disarmPointer()
    panel.cardTop = -1
    panel.maxRowsHeight = -1
    root.followFocusedMonitor()
    opened = true
    rebuildDisplay()

    panel.primeFocus()
    Qt.callLater(function() { keyCatcher.forceActiveFocus() })
  }

  // ------------------------------------------------------ keybindings mode
  // Omarchy 4.6 opens Learn > Keybindings as this menu in keybindings mode:
  // every Hyprland binding, searchable, and Enter runs it. The records come
  // from `omarchy-menu-keybindings --records` and are kept warm, so SUPER+K
  // opens on the first frame; they are read again when Hyprland reloads its
  // config or switches layout, and when the language changes.
  property string keybindingsRaw: ""
  property var keybindingsEntries: []
  property var keybindingsOptions: []
  property bool keybindingsLoaded: false
  property bool keybindingsRefreshPending: false
  readonly property bool keybindingsLoading: root.mode === "keybindings" && !root.keybindingsLoaded

  // The id this menu answers to: the slot (`omarchy.menu`) or its own.
  function isOwnMenu(id) {
    return id === "omarchy.menu" || id === "omarchy-menu-omni"
  }

  function keybindingsTitle() {
    var entry = root.item("learn.keybindings")
    return (entry && entry.label) ? entry.label : root.tr("menu.keybindings", "Keybindings")
  }

  function refreshKeybindings() {
    if (keybindingsProc.running) {
      root.keybindingsRefreshPending = true
      return
    }
    root.keybindingsRefreshPending = false
    // Not boundedCommand: its pipe reports head's status, so a failed or cut
    // run would pass as a list (MenuModel.keybindingsRecordsScript).
    keybindingsProc.command = ["bash", "-c", MenuModel.keybindingsRecordsScript()]
    keybindingsProc.running = true
  }

  function openKeybindings() {
    requestSerial += 1
    root.leaveLauncher()
    mode = "keybindings"
    dmenuPrompt = root.keybindingsTitle()
    dmenuOptions = root.keybindingsOptions
    dmenuMultiple = false
    dmenuOnChange = []
    dmenuChangeKey = ""
    dmenuSelected = []
    dmenuSaved = []
    selectionFile = ""
    doneFile = ""
    requestActive = false
    dmenuWidth = 800
    dmenuMaxHeight = 500
    activeMenu = "root"
    navStack = []
    filterText = ""
    selectedIndex = 0
    cursorActive = true
    root.disarmPointer()
    panel.cardTop = -1
    panel.maxRowsHeight = -1
    root.followFocusedMonitor()
    opened = true
    rebuildDisplay()
    keybindingsPreloadTimer.stop()
    root.refreshKeybindings()

    panel.primeFocus()
    Qt.callLater(function() { keyCatcher.forceActiveFocus() })
  }

  Process {
    id: keybindingsProc
    stdout: StdioCollector { id: keybindingsOut; waitForEnd: true }
    onExited: function(exitCode, exitStatus) {
      // A list that failed or was cut short is never read: its last record
      // could be a truncated command. The last complete list stays.
      var text = MenuModel.completeKeybindingsOutput(keybindingsOut.text, exitCode, exitStatus)
      if (text !== null && text.length > 0) {
        var firstLoad = !root.keybindingsLoaded
        if (text !== root.keybindingsRaw) {
          var parsed = MenuModel.parseKeybindingsRecords(text)
          root.keybindingsRaw = text
          root.keybindingsEntries = parsed.entries
          root.keybindingsOptions = parsed.options
          root.keybindingsLoaded = true
          root.systemRecords = SystemShortcuts.parseRecords(text)
          if (root.opened && root.mode === "keybindings") {
            if (firstLoad) {
              panel.cardTop = -1
              panel.maxRowsHeight = -1
            }
            root.dmenuOptions = root.keybindingsOptions
            root.rebuildDisplay(true)
          }
        } else if (firstLoad) {
          root.keybindingsLoaded = true
        }
      } else if (root.mode === "keybindings" && !root.keybindingsLoaded) {
        // Nothing came back: say so rather than spin forever.
        root.keybindingsLoaded = true
        if (root.opened) root.rebuildDisplay()
      }
      if (root.keybindingsRefreshPending) Qt.callLater(root.refreshKeybindings)
    }
  }

  Timer {
    id: keybindingsPreloadTimer
    interval: 1000
    running: true
    onTriggered: root.refreshKeybindings()
  }

  Timer {
    id: keybindingsRefreshTimer
    interval: 250
    onTriggered: root.refreshKeybindings()
  }

  Connections {
    target: Hyprland
    function onRawEvent(event) {
      if (!event || !event.name) return
      var name = String(event.name)
      if (name === "configreloaded" || name.indexOf("activelayout") !== -1)
        keybindingsRefreshTimer.restart()
    }
  }

  onLanguageChanged: {
    keybindingsPreloadTimer.stop()
    keybindingsRefreshTimer.restart()
  }

  // Every Text in this file sets `textFormat: Text.PlainText`. The rows show
  // strings nobody here wrote -- desktop-entry names, process names, clipboard
  // text, JSONC labels, currency codes off the wire -- and the default,
  // AutoText, sniffs a string for markup and renders it as rich text if it
  // finds any. That turns `<img src=http://...>` in an application's Name into
  // an outbound fetch the moment the row is drawn. PlainText is the whole fix;
  // MenuModel.sanitizeRow bounds and control-filters the same strings on the
  // way in.
  ListModel { id: displayModel }






  AiController {
    id: aiCtl
    menu: root
  }

  FileSearchController {
    id: fileCtl
    menu: root
  }

  WindowsController {
    id: windowCtl
    menu: root
  }

  ClipboardController {
    id: clipboardCtl
    menu: root
  }

  SettingsStore {
    id: settingsStore
    menu: root
  }

  AnswerEngine {
    id: answerEngine
    menu: root
  }

  // Shortcuts Hyprland delivers straight into the shell -- bind a key to
  // hl.dsp.global("omarchy-menu-omni:toggle") -- instead of each press
  // starting omarchy-menu, jq, omarchy-shell and a `qs ipc` client (~40 ms
  // on the VM before the shell hears of it). Until the host has handed this
  // plugin its shell API (on the first summon), a press takes the old way.
  function toggleFromShortcut(route) {
    // Open on another monitor: the first press brings it here (and to the
    // shortcut's destination) rather than closing it out of sight.
    if (root.opened && !root.onFocusedMonitor) {
      if (route === "root" || root.dmenuActive) {
        root.followFocusedMonitor()
        panel.primeFocus()
      } else {
        root.openRoute(route)
      }
      return
    }
    // The host's toggle closes any visible panel before looking at its
    // route. Handle a different tab or System submenu without closing.
    if (root.opened && !root.dmenuActive && Tabs.shortcutSwitchesDestination(route, root.activeTab, root.activeMenu)) {
      root.openRoute(route)
      return
    }
    if (root.shell) {
      root.shell.toggle("omarchy.menu", JSON.stringify({ menu: route }))
      return
    }
    Quickshell.execDetached(["omarchy-menu", "toggle", route])
  }

  function cycleFromRootShortcut() {
    if (!root.opened || root.dmenuActive || !root.onFocusedMonitor) {
      root.toggleFromShortcut("root")
      return
    }
    const from = root.activeTab
    const defaultTab = Tabs.openTabFor(root.openTab, root.tabOrder, root.disabledTabs)
    const next = Tabs.rootShortcutTab(from, defaultTab, root.rootShortcutReturnTab)
    root.filterText = ""
    // A key pressed from another monitor's window takes the keyboard back.
    panel.primeFocus()
    root.setTab(next)
    if (next === "system") root.rootShortcutReturnTab = from
  }

  GlobalShortcut {
    appid: "omarchy-menu-omni"
    name: "toggle"
    description: "Open or close the Omarchy menu"
    onPressed: root.toggleFromShortcut("root")
  }

  GlobalShortcut {
    appid: "omarchy-menu-omni"
    name: "cycle-root"
    description: "Open Omni or switch between search and System"
    onPressed: root.cycleFromRootShortcut()
  }

  GlobalShortcut {
    appid: "omarchy-menu-omni"
    name: "toggle-apps"
    description: "Open or switch to Apps; close if already on Apps"
    onPressed: root.toggleFromShortcut("apps")
  }

  GlobalShortcut {
    appid: "omarchy-menu-omni"
    name: "toggle-windows"
    description: "Open or switch to Windows; close if already on Windows"
    onPressed: root.toggleFromShortcut("windows")
  }

  GlobalShortcut {
    appid: "omarchy-menu-omni"
    name: "toggle-clipboard"
    description: "Open or switch to Clipboard; close if already on Clipboard"
    onPressed: root.toggleFromShortcut("clipboard")
  }

  GlobalShortcut {
    appid: "omarchy-menu-omni"
    name: "toggle-system"
    description: "Open or switch to System power actions"
    onPressed: root.toggleFromShortcut("system")
  }

  GlobalShortcut {
    appid: "omarchy-menu-omni"
    name: "toggle-capture"
    description: "Open or switch to the Capture menu"
    onPressed: root.toggleFromShortcut("trigger.capture")
  }

  GlobalShortcut {
    appid: "omarchy-menu-omni"
    name: "toggle-toggles"
    description: "Open or switch to the Toggle menu"
    onPressed: root.toggleFromShortcut("trigger.toggle")
  }

  GlobalShortcut {
    appid: "omarchy-menu-omni"
    name: "toggle-hardware"
    description: "Open or switch to the Hardware menu"
    onPressed: root.toggleFromShortcut("trigger.hardware")
  }

  GlobalShortcut {
    appid: "omarchy-menu-omni"
    name: "toggle-share"
    description: "Open or switch to the Share menu"
    onPressed: root.toggleFromShortcut("trigger.share")
  }

  // What the controllers reach for through `menu`.
  readonly property var stateData: settingsStore.stateData
  readonly property string aiAgent: aiCtl.aiAgent
  function saveState(key, value) { return settingsStore.saveState(key, value) }
  function requestFileSearch() { fileCtl.requestFileSearch() }
  function queryRows(query) { return root.plainAnswerRows(query) }

  // Answers for a plain (slash-less) search, or none when those are off.
  function plainAnswerRows(query) {
    return root.commandsWithoutSlash ? answerEngine.queryRows(query) : []
  }





  // ----------------------------------------------------------- route surface
  //
  // The menu is opened through the standard plugin lifecycle:
  // `omarchy-shell shell summon omarchy.menu '{"menu":"system"}'`.
  // Callers may pass a real id (`system`, `setup.power`) or an alias declared
  // in JSONC (`power`, `reminder-set`). Unknown strings fall through to the
  // id-as-route behavior so misspellings still attempt to open the literal id.
  function resolveRoute(input) {
    return MenuModel.resolveRoute(root.items, root.itemOrder, input)
  }

  function openRoute(initialMenu) {
    var start = root.perfEnabled ? Date.now() : 0
    var id = root.resolveRoute(initialMenu)
    var entry = root.items[id]
    // Omni's own tabs win over menu entries of the same name: Omarchy 4.5 made
    // `apps` an action that opens the dock's launcher, which would otherwise
    // run instead of opening the Apps tab.
    var tabRoute = Tabs.tabForRoute(String(initialMenu || ""))
    if (tabRoute.tab === "apps" || tabRoute.tab === "windows" || tabRoute.tab === "clipboard") entry = null
    // If the resolved id is an action (i.e. the user invoked an alias for
    // a leaf, e.g. `omarchy menu summon screenrecord-stop`), run it directly
    // instead of opening an action with no children.
    if (entry && entry.kind === "action" && entry.action) {
      root.perfRouteStart = 0
      root.cancel()
      root.runAction(entry.action)
      return "ok"
    }
    // If it's a link (a redirect to another menu), follow the link.
    if (entry && entry.kind === "link" && entry.target) id = entry.target
    var place = entry === null && tabRoute.tab !== "system" ? tabRoute : Tabs.tabForRoute(id)
    aiCtl.loadAiConfig()
    settingsStore.loadStyle()
    // A style.json changed while the menu was closed (the bar popup's Look
    // or Form) is read before the menu shows: otherwise its first frame is
    // the look and form it closed in. A read that hangs stops holding it.
    root.styleWait = settingsStore.styleReading
    if (root.styleWait) styleWaitEnd.restart()
    settingsStore.loadState()
    // The bare summon opens on the "openTab" choice. loadState reads the file
    // asynchronously, so this uses the last read; applyState re-picks the tab
    // when the read brings a change.
    var bareSummon = place.tab === "all" && place.menu === "root"
    if (bareSummon) place = { tab: Tabs.openTabFor(root.openTab, root.tabOrder, root.disabledTabs), menu: "root" }
    root.activeTab = place.tab
    // Type filters, the Apps category and where to look start over with
    // each open, as in omarchy-find; the sort mode and the result limit are
    // preferences and stay.
    fileCtl.fileFilterIndex = 0
    fileCtl.folderFilterIndex = 0
    fileCtl.rootScope = "all"
    clipboardCtl.filterIndex = 0
    root.appCategory = AppCategories.ALL
    fileCtl.prepare()
    root.pendingInitialMenu = place.menu
    root.openExistingMenu(place.menu)
    root.systemPane = place.menu === "root" ? "left" : "right"
    // Every open starts System at the top: the category last browsed is not
    // remembered from one open to the next.
    if (place.menu === "root") root.systemCategoryIndex = 0
    if (place.tab === "system") Qt.callLater(root.enterSystemPanes)
    if (place.tab === "apps") root.loadProviderForMenu("apps")
    fileCtl.requestFileSearch()
    if (root.perfEnabled) root.perfRouteStart = start
    root.openTabPending = bareSummon
    return "ok"
  }

  function disarmPointer() {
    pointerGate.reset()
  }

  function selectFromPointer(index, item, mouse) {
    if (root.showingCommandHints) return
    if (!pointerGate.moved(item, mouse)) return
    if (!root.rowSelectable(index)) return
    root.cursorActive = true
    root.selectedIndex = index
  }

  Process {
    id: providerProc
    property string menuId: ""
    property string providerKey: ""
    property string collected: ""
    property int revision: 0
    stdout: SplitParser {
      onRead: function(data) {
        // A provider script that never stops printing would otherwise grow
        // this string until the shell runs out of memory. Stop reading and
        // end it; what arrived already is merged as a partial list.
        if (providerProc.collected.length >= root.helperOutputCeiling) {
          if (providerProc.running) providerProc.running = false
          return
        }
        providerProc.collected += data + "\n"
      }
    }
    onExited: {
      if (providerProc.revision === root.providerRevision) {
        root.mergeProviderRows(providerProc.collected, providerProc.menuId, providerProc.providerKey)
        if (root.filterText.trim()) root.loadProvidersForSearch()
      }
      root.startNextProvider()
    }
  }

  Process {
    id: clipboardProc
    property string queued: ""
    property bool hasQueued: false
    property string sending: ""
    command: ["wl-copy"]
    function startNext() {
      clipboardProc.sending = clipboardProc.queued
      clipboardProc.hasQueued = false
      clipboardProc.stdinEnabled = true
      clipboardProc.running = true
    }
    onStarted: {
      clipboardProc.write(clipboardProc.sending)
      clipboardProc.stdinEnabled = false
    }
    onExited: if (clipboardProc.hasQueued) Qt.callLater(clipboardProc.startNext)
  }

  Process {
    id: selectionProc
    property int serial: 0
    property string changeKey: ""
    property var selected: []
    property var queue: []
    property string collected: ""

    function requestedSelection() {
      for (var i = queue.length - 1; i >= 0; i--) {
        if (queue[i].key === root.dmenuChangeKey) return queue[i].selected
      }
      if (running && changeKey === root.dmenuChangeKey) return selected
      return root.dmenuSelected
    }

    function enqueue(values) {
      var selected = MenuModel.dmenuSelections(root.dmenuOptions, values, true)
      queue = queue.concat([{
        serial: root.requestSerial, key: root.dmenuChangeKey, selected: selected,
        command: root.dmenuOnChange.concat([JSON.stringify(selected)])
      }])
      if (!running) startNext()
    }

    function startNext() {
      if (queue.length === 0) return
      var change = queue[0]
      queue = queue.slice(1)
      serial = change.serial
      changeKey = change.key
      selected = change.selected
      collected = ""
      command = change.command
      running = true
    }

    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: selectionProc.collected = text
    }
    onExited: function(exitCode) {
      if (changeKey === root.dmenuChangeKey && root.dmenuActive && root.dmenuOnChange.length > 0) {
        if (exitCode === 0) {
          var applied = selected
          if (collected.trim()) {
            try { applied = JSON.parse(collected) } catch (error) { applied = root.dmenuSelected }
          }
          if (Array.isArray(applied))
            root.dmenuSelected = MenuModel.dmenuSelections(root.dmenuOptions, applied, true)
          root.dmenuSaved = root.dmenuSelected
        } else {
          root.dmenuSelected = root.dmenuSaved
        }
        root.updateDmenuChecks()
      }
      startNext()
    }
  }

  Process {
    id: resultProc
    onExited: {
      if (root.applySerial === root.requestSerial)
        root.opened = false
    }
  }

  PointerMoveGate {
    id: pointerGate
    referenceItem: card
  }

  Connections {
    target: root.appLibrary
    ignoreUnknownSignals: true
    function onRemovalNeedsTerminal() {
      if (root.opened) root.cancel()
    }
    function onAppsChanged() {
      if (root.providersLoaded["apps"]) root.mergeAppRows()
    }
  }

  // Without an injected library there is no appsChanged() to listen to, so the
  // entry list is watched directly: installing or removing a package updates
  // an open Apps submenu the same way.
  Connections {
    target: root.usingFallbackApps ? DesktopEntries.applications : null
    function onValuesChanged() {
      if (root.providersLoaded["apps"]) root.mergeAppRows()
    }
  }

  Process {
    id: fallbackIconScan
    stdout: StdioCollector { id: fallbackIconOut; waitForEnd: true }
    onExited: root.applyFallbackIcons(fallbackIconOut.text)
  }

  // The package-owned hidden-entry list AppLibrary applies. Read through the
  // same guarded reader as the JSONC sources rather than FileView.
  Process {
    id: appHidesProc
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var next = ({})
        var lines = String(text || "").split("\n")
        for (var i = 0; i < lines.length; i++) {
          var id = lines[i].trim()
          if (id && id.charAt(0) !== "#") next[id] = true
        }
        root.fallbackHiddenIds = next
        if (root.providersLoaded["apps"]) root.mergeAppRows()
      }
    }
  }

  // The JSONC sources, read through readFileCommand rather than FileView. Both
  // sit in directories somebody can write to -- the user extension especially
  // -- and FileView opens whatever the path resolves to: it follows a symlink
  // out of the directory, blocks forever on a FIFO, and reads a device or a
  // multi-gigabyte file to the end, all on the path that draws the menu.
  //
  // Re-read on the next open() after FileWatch saw a change (FileWatch only
  // watches; it never loads the file), and the raw text is compared before
  // anything is rebuilt, so a live edit still takes effect the next time the
  // menu is opened without paying for a guard batch when nothing changed.
  FileWatch { id: defaultMenuWatch; path: root.defaultMenuPath }
  FileWatch { id: userMenuWatch; path: root.userMenuPath }

  Process {
    id: defaultMenuProc
    onExited: function(exitCode) { if (exitCode !== 0) defaultMenuWatch.readFailed(exitCode) }
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var raw = String(text || "")
        if (raw === root.defaultMenuRaw && root.rowsLoaded) return
        root.defaultMenuRaw = raw
        root.defaultMenuItems = root.parseMenuJsonc(raw)
        root.rebuildItemsFromSources()
      }
    }
  }

  // A missing user extension is the ordinary case, and reads as empty here:
  // the helper exits non-zero and the collector finishes with no text.
  Process {
    id: userMenuProc
    onExited: function(exitCode) { if (exitCode !== 0) userMenuWatch.readFailed(exitCode) }
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var raw = String(text || "")
        if (raw === root.userMenuRaw && root.rowsLoaded) return
        root.userMenuRaw = raw
        root.userMenuItems = root.parseMenuJsonc(raw)
        root.rebuildItemsFromSources()
      }
    }
  }



  Process {
    id: pasteProc
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        // The search field is one line, so newlines and tabs come in as
        // spaces, and a clipboard holding half a file cannot become the whole
        // query.
        var pasted = String(text || "").replace(/\s+/g, " ").trim()
        if (!pasted) return
        if (pasted.length > 512) pasted = pasted.slice(0, 512)

        // Appended, because the caret is always at the end here: "sha256 " and
        // then a paste is a reasonable way to ask.
        root.setFilter(root.filterText + pasted)
      }
    }
  }

  // The catalog follows the language (a new path is a new read) and is
  // watched like the menu sources, so picking a language under Setup
  // retitles the menu with no shell restart.
  FileView {
    id: menuCatalogFile
    path: root.omarchyPath + "/default/i18n/" + root.language + "/menu.json"
    watchChanges: true
    printErrors: false
    onLoaded: { root.menuCatalog = root.parseCatalog(text()); root.rebuildItemsFromSources(true) }
    onLoadFailed: { root.menuCatalog = ({}); root.rebuildItemsFromSources(true) }
    onFileChanged: reload()
  }

  // Rows are built in JS and keep the text they were built with: build them
  // again when either catalog changes, so a language picked under Setup shows
  // at once. Both change on a switch, often more than once; Qt.callLater
  // runs the rebuild once.
  Connections {
    target: Commons.I18n
    function onStringsChanged() { Qt.callLater(root.relabelRows) }
  }
  Connections {
    target: omniCatalog
    function onStringsChanged() { Qt.callLater(root.relabelRows) }
  }

  function relabelRows() {
    root.stringsRevision += 1
    if (root.opened) root.rebuildDisplay(true)
  }





  // ---------------------------------------------------------------- guards
  //
  // `when:` (visibility) and `checked:` (✓ marker) are bash expressions the
  // shell wasn't allowed to evaluate before the perf rewrite. Now the shell
  // batches them into one bash subprocess per (re)load so the open path
  // never has to wait on them.

  property var whenResults: ({})       // id → true|false (allow visibility)
  property var checkedResults: ({})    // id → true|false (show ✓)
  property var disabledResults: ({})   // id → true|false (dim, skip cursor)
  property bool guardsPending: false
  // Whether the guards have been evaluated during this open. The batch runs
  // every `when:`/`checked:` expression of the menu -- about 180 of them,
  // some 200 processes -- and only System rows read the results, so it runs
  // the first time an open shows System rows rather than on every open: the
  // default open (All, empty until something is typed) and Apps never pay
  // for it, and the burst of processes no longer lands on the same frames
  // as the menu appearing.
  property bool guardsCurrent: false

  // System rows are on screen: the System tab, or All searching with its
  // System section on.
  function showsSystemRows() {
    if (!root.tabsActive || aiCtl.isAiMode || root.commandMode) return false
    if (root.activeTab === "system") return true
    return root.activeTab === "all" && root.filterText.trim() !== "" && root.inAll("system")
  }

  function ensureGuards() {
    if (root.guardsCurrent) return
    root.guardsCurrent = true
    root.evaluateGuards()
  }

  function evaluateGuards() {
    // Process ignores a command change while it is running, and `collected`
    // belongs to the run in flight, so a second evaluation cannot overwrite
    // the first: it would throw away the lines already read and never start.
    // The surviving tail then lands as the whole answer, and every id lost
    // with it goes back to showing, since a `when:` only hides on an explicit
    // false. Wait for the run in flight and evaluate once it lands instead.
    if (guardProc.running) {
      root.guardsPending = true
      return
    }
    root.guardsPending = false

    var script = MenuModel.guardScript(root.items)
    if (!script) {
      root.whenResults = ({})
      root.checkedResults = ({})
      root.disabledResults = ({})
      return
    }
    guardProc.collected = ""
    guardProc.command = root.guardedCommand(script)
    guardProc.running = true
  }

  Process {
    id: guardProc
    property string collected: ""
    stdout: SplitParser {
      onRead: function(data) {
        // Same ceiling as the providers. Ending the process here leaves a
        // non-zero exit status, which onExited already reads as a batch that
        // was cut off -- so the last complete set of guards is kept.
        if (guardProc.collected.length >= root.helperOutputCeiling) {
          if (guardProc.running) guardProc.running = false
          return
        }
        guardProc.collected += data + "\n"
      }
    }
    onExited: function(exitCode, exitStatus) {
      // A batch that was killed rather than finished has only told us about
      // the rows it reached, and a row whose `when:` went unanswered shows.
      // Keep the last complete set rather than let a half-read one through.
      // A signal leaves the exit code at 0, so the status is what tells us.
      if (exitCode !== 0 || exitStatus !== 0) {
        if (root.guardsPending) Qt.callLater(function() { root.evaluateGuards() })
        return
      }

      var nextWhen = ({})
      var nextChecked = ({})
      var nextDisabled = ({})
      var lines = guardProc.collected.split("\n")
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim()
        if (!line) continue
        var colon = line.lastIndexOf(":")
        if (colon < 0) continue
        var value = line.substring(colon + 1) === "1"
        var rest = line.substring(0, colon)
        var tagAt = rest.lastIndexOf(":")
        if (tagAt < 0) continue
        var id = rest.substring(0, tagAt)
        var tag = rest.substring(tagAt + 1)
        if (tag === "w") nextWhen[id] = value
        else if (tag === "c") nextChecked[id] = value
        else if (tag === "d") nextDisabled[id] = value
      }
      root.whenResults = nextWhen
      root.checkedResults = nextChecked
      root.disabledResults = nextDisabled
      if (root.opened) root.rebuildDisplay()
      // Run the evaluation that had to stand aside. Deferred by a turn so the
      // process is settled before its command is set again.
      if (root.guardsPending) Qt.callLater(function() { root.evaluateGuards() })
    }
  }
  PanelWindow {
    id: panel
    visible: root.opened && root.rowsLoaded && !root.styleWait
    anchors { top: true; bottom: true; left: true; right: true }
    color: "transparent"
    WlrLayershell.namespace: "omarchy-menu"
    WlrLayershell.layer: WlrLayer.Overlay
    // A brief Exclusive prime takes the keyboard on every open, then
    // OnDemand: Exclusive makes Hyprland send every pointer event to this
    // surface whatever output the cursor is on, which left the other
    // monitors unclickable while the menu was up (Ui/KeyboardPanel.qml does
    // the same). On OnDemand a click elsewhere goes to that window and the
    // menu stays; a click on this screen outside the card still closes it.
    //
    // The keyboard follows the focused monitor (the cursor with
    // follow_mouse, or a workspace switch): on another monitor the menu lets
    // go of it entirely, so typing there never lands in the menu, and coming
    // back primes it again, so typing here does without a click.
    property bool focusPrimed: false
    screen: root.menuScreen
    WlrLayershell.keyboardFocus: !panel.visible || !root.onFocusedMonitor ? WlrKeyboardFocus.None
      : panel.focusPrimed ? WlrKeyboardFocus.OnDemand : WlrKeyboardFocus.Exclusive
    exclusionMode: ExclusionMode.Ignore

    function primeFocus() {
      panel.focusPrimed = false
      focusPrimeTimer.restart()
    }

    Connections {
      target: root
      function onOnFocusedMonitorChanged() {
        if (!panel.visible) return
        if (root.onFocusedMonitor) {
          panel.primeFocus()
          Qt.callLater(function() { if (panel.visible) keyCatcher.forceActiveFocus() })
        } else {
          focusPrimeTimer.stop()
          panel.focusPrimed = false
        }
      }
    }

    Timer {
      id: focusPrimeTimer
      // A few commit cycles: long enough for Hyprland to hand over the
      // keyboard, short enough that the compositor-wide grab is not felt.
      interval: 75
      onTriggered: if (panel.visible) panel.focusPrimed = true
    }

    // The card opens centered exactly as always. The first search keystroke
    // or submenu move freezes the top line where it currently sits — from
    // then on the card grows and shrinks downward instead of re-centering
    // on every resize, which made the menu jump around. The rows height is
    // frozen at the same moment, so the starting menu also caps how tall the
    // card may grow from there. Closing unfreezes both.
    property int cardTop: -1
    property int maxRowsHeight: -1
    readonly property int centeredTop: Math.max(Style.gapsOut, Math.round((height - root.cardHeight) / 2))
    // The launcher is placed by launcherGeometry (root.launcherPosition); a
    // dmenu picker keeps the centered, freeze-on-type behaviour.
    readonly property int effectiveCardTop: root.tabsActive
      ? Math.round(launcherGeometry.cardTop)
      : (cardTop >= 0 ? cardTop : centeredTop)
    readonly property int effectiveCardLeft: root.tabsActive
      ? Settings.cardLeft(root.launcherPosition, width, root.cardWidth, Style.gapsOut)
      : Math.round((width - root.cardWidth) / 2)
    function freezeCardTop() {
      if (visible && cardTop < 0) {
        cardTop = effectiveCardTop
        maxRowsHeight = root.visibleRowsHeight
      }
    }
    onVisibleChanged: {
      if (!visible) { cardTop = -1; maxRowsHeight = -1; focusPrimeTimer.stop(); focusPrimed = false }
      else primeFocus()
    }

    Rectangle {
      anchors.fill: parent
      // A full-screen view has no card to read against: the desktop is
      // covered by the theme background instead of dimmed.
      color: root.overlayActive && root.viewCoversScreen && !formMotionLayer.active
        ? Qt.rgba(root.background.r, root.background.g, root.background.b, 1) : root.scrim
    }

    MouseArea {
      anchors.fill: parent
      onClicked: root.cancel()
    }

    // The ground a change of form stands on (FormMotion.plate), under both
    // forms: the old one fades out on it, the new one in. It is drawn as the
    // card is (its fill, its frame, its corners) wherever it is not the whole
    // screen, so the card lands on its own likeness; full screen it is the
    // opaque theme background. It never lets the desktop through while the
    // new form comes in: under the card it gives way exactly as fast as the
    // card covers it, so together they always cover as much as the card alone
    // will; under a view it holds until the view's own ground takes over.
    BorderSurface {
      readonly property Item box: formMotionLayer.plate
      // How opaque the fill is at either end: whole on the full screen, a
      // view's own ground (Axis's shade), or the card's own alpha.
      function fillOf(marks, ground) {
        if (!marks || marks.frame.width >= panel.width - 1) return 1
        return ground && ground.alpha >= 0 ? ground.alpha : root.background.a
      }
      readonly property real fillFrom: fillOf(formMotionLayer.from, formMotionLayer.fromGround)
      readonly property real fillTo: fillOf(formMotionLayer.to, formMotionLayer.toGround)
      readonly property real fill: fillFrom + (fillTo - fillFrom) * box.t
      readonly property real r: formMotionLayer.reveal
      // The end short of the whole screen sets the corners.
      readonly property var small: formMotionLayer.to && formMotionLayer.to.frame.width < panel.width - 1 ? formMotionLayer.toGround : formMotionLayer.fromGround
      visible: formMotionLayer.active
      x: box.x
      y: box.y
      width: box.width
      height: box.height
      radius: box.whole ? 0 : (small && small.radius >= 0 ? small.radius : root.cornerRadius)
      color: Qt.rgba(root.background.r, root.background.g, root.background.b, fill)
      // A frame the plate can draw cheaply as it resizes every frame: the
      // card's own when it is a plain one, else (a gradient, drawn as a
      // shape that would be rebuilt on every frame) a hairline, with the
      // card's real frame coming in over it at the hand-off.
      borderSpec: box.whole || (formMotionLayer.fromView && formMotionLayer.toView) || formMotionLayer.toView && formMotionLayer.toGround && formMotionLayer.toGround.alpha >= 0
        ? Border.flat("transparent", 0)
        : !root.hairlineFrame && !Border.needsOverlay(root.borderSpec) ? root.borderSpec
        : Border.flat(Util.alpha(root.foreground, 0.14), 1)
      // Whole, it stays to the end: a full-screen view may have no ground of
      // its own, only the backdrop that comes back after the passage.
      opacity: box.whole ? 1 : r >= 1 ? 0 : fill >= 1 ? 1 : Math.max(0, Math.min(1, (1 - (1 - fill) / (1 - fill * r)) / fill))
    }

    BorderSurface {
      id: card
      width: root.cardWidth
      height: Math.min(root.cardHeight, panel.height - Style.gapsOut - panel.effectiveCardTop)
      radius: root.cornerRadius
      x: panel.effectiveCardLeft
      y: panel.effectiveCardTop
      // Under a full-screen view the card is not drawn but stays alive: it
      // keeps the keyboard, so every key works the same in every look.
      // Through a change of form: drawn from the start too faintly to see,
      // then shown as the flying parts land (FormMotion.reveal).
      opacity: root.overlayActive ? (root.cardLeaving ? formMotionLayer.leave : 0)
        : Math.max(formMotionLayer.active ? formMotionLayer.faint : 0, formMotionLayer.reveal)
      // Curve and length from style.json (root.moveAnim).
      Behavior on x { enabled: root.launcherMoving; NumberAnimation { duration: root.launcherMoveMs; easing.type: root.launcherMoveEasing } }
      Behavior on y { enabled: root.launcherMoving; NumberAnimation { duration: root.launcherMoveMs; easing.type: root.launcherMoveEasing } }
      color: root.background
      borderSpec: root.hairlineFrame ? Border.flat(Util.alpha(root.foreground, 0.14), 1) : root.borderSpec
      padding: root.contentMargin

      // Wayfinder: crop marks at the corners, as on a printed map sheet.
      Repeater {
        model: root.drawnLook === "wayfinder" ? 4 : 0
        Item {
          id: cropMark
          required property int index
          readonly property bool atRight: index === 1 || index === 3
          readonly property bool atBottom: index >= 2
          readonly property int arm: Style.space(12)
          readonly property int gap: Style.space(5)
          x: atRight ? card.width + gap - arm : -gap
          y: atBottom ? card.height + gap - arm : -gap
          width: arm
          height: arm
          Rectangle { width: cropMark.arm; height: 2; y: cropMark.atBottom ? cropMark.arm - 2 : 0; color: Commons.Color.accent }
          Rectangle { width: 2; height: cropMark.arm; x: cropMark.atRight ? cropMark.arm - 2 : 0; color: Commons.Color.accent }
        }
      }

      // Not under a view: the card is not drawn there.
      MouseArea { anchors.fill: parent; enabled: !root.overlayActive; onClicked: {} }

      Item {
        id: keyCatcher
        anchors.fill: parent
        z: root.deleteConfirmOpen ? 20 : 0
        focus: true

        Keys.priority: Keys.BeforeItem
        // Focus gone (a dialog, the window losing the keyboard): the releases
        // never come, so nothing stays held.
        onActiveFocusChanged: if (!activeFocus) { root.altHeld = false; root.ctrlHeld = false }
        Keys.onReleased: function(event) {
          if (event.key === Qt.Key_Alt || event.key === Qt.Key_AltGr) root.altHeld = false
          if (event.key === Qt.Key_Control) root.ctrlHeld = false
        }

        Keys.onPressed: function(event) {
          // Ctrl alone shows the tabs' Ctrl+1…9 numbers; any other key (the
          // rest of a Ctrl chord too) hides them and goes on as usual.
          if (KeySheet.ctrlAlone(event.key, event.modifiers)) {
            root.ctrlHeld = root.tabsActive && !root.deleteConfirmOpen
            return
          }
          // A Ctrl chord (Ctrl+3) keeps the numbers while Ctrl stays down;
          // anything with another modifier, or without Ctrl, hides them.
          root.ctrlHeld = root.ctrlHeld && event.modifiers === Qt.ControlModifier
          if (event.key === Qt.Key_Alt || event.key === Qt.Key_AltGr) {
            root.altHeld = root.tabsActive
            return
          }
          // Ctrl+H and Ctrl+L go wherever Left and Right go. Files and Folders
          // keep Ctrl+L for the result limit: Right only opens there, as Enter.
          var side = KeySheet.letterSide(event.key, event.modifiers)
          var sideKey = side < 0 ? Qt.Key_Left : side > 0 ? Qt.Key_Right : event.key
          var isLeft = sideKey === Qt.Key_Left
          var isRight = sideKey === Qt.Key_Right

          if (root.deleteConfirmOpen) {
            // Swallow the rest too, or it would type into the search line behind the dialog.
            deleteConfirm.handleKey(side !== 0 ? { key: sideKey, text: "" } : event)
            event.accepted = true
            return
          }

          // Ctrl+? shows every key; any key closes it again.
          if (root.cheatOpen) {
            if (!KeySheet.closesSheet(event.key)) return
            root.cheatOpen = false
            event.accepted = true
            return
          }
          // Ctrl+? (Ctrl+Shift+/): plain "?" stays a character in the query.
          if ((event.modifiers & Qt.ControlModifier) && root.tabsActive && !aiCtl.isAiMode
              && (event.key === Qt.Key_Question || (event.key === Qt.Key_Slash && (event.modifiers & Qt.ShiftModifier)))) {
            root.cheatOpen = true
            event.accepted = true
            return
          }

          if (root.moveLauncher(event)) {
            event.accepted = true
            return
          }

          if (root.switchLook(event)) {
            event.accepted = true
            return
          }

          if (root.jumpToNumber(event)) {
            event.accepted = true
            return
          }

          // Ctrl+K and Ctrl+J go wherever Up and Down go.
          var letter = KeySheet.letterArrow(event.key, event.modifiers)
          var isUp = event.key === Qt.Key_Up || letter < 0
          var isDown = event.key === Qt.Key_Down || letter > 0
          // Ctrl+Shift+H and Ctrl+Shift+L: Ctrl+Shift+Tab and Ctrl+Tab.
          var tabStep = KeySheet.tabStep(event.key, event.modifiers)

          if (aiCtl.isAiMode && (tabStep !== 0 || event.key === Qt.Key_Tab || event.key === Qt.Key_Backtab)) {
            // In AI mode the bar holds agents, not tabs.
            aiCtl.cycleAiAgent(tabStep !== 0 ? tabStep : event.key === Qt.Key_Backtab || (event.modifiers & Qt.ShiftModifier) ? -1 : 1)
            event.accepted = true
          } else if (aiCtl.isAiMode && (event.modifiers & Qt.ControlModifier)
                     && event.key >= Qt.Key_1 && event.key < Qt.Key_1 + aiCtl.aiAgents.length) {
            aiCtl.setAiAgent(aiCtl.aiAgents[event.key - Qt.Key_1])
            event.accepted = true
          } else if (root.formEditing && root.handleFormKey(event)) {
            event.accepted = true
          } else if (root.tabsActive && root.answerForm && !(event.modifiers & Qt.ControlModifier)
                     && (event.key === Qt.Key_Tab || event.key === Qt.Key_Backtab)) {
            // A form on the line: Tab steps into its values instead of the
            // next tab. Ctrl+Tab and Ctrl+1..7 still switch tabs.
            root.enterForm(event.key === Qt.Key_Backtab || (event.modifiers & Qt.ShiftModifier))
            event.accepted = true
          } else if (root.tabsActive && (tabStep !== 0 || event.key === Qt.Key_Tab || event.key === Qt.Key_Backtab)) {
            // Claimed before anything else: left alone, Tab moves QML focus
            // off the key catcher and the menu stops hearing the keyboard.
            // A "/" command answers the same on every tab, so plain Tab
            // would only switch the tab out of sight; it does nothing there.
            var back = tabStep !== 0 ? tabStep < 0 : event.key === Qt.Key_Backtab || (event.modifiers & Qt.ShiftModifier)
            if (!root.commandMode || (event.modifiers & Qt.ControlModifier))
              root.setTab(Tabs.cycleTab(root.activeTab, back ? -1 : 1, root.orderedTabs))
            event.accepted = true
          } else if (root.tabsActive && (event.modifiers & Qt.ControlModifier)
                     && event.key >= Qt.Key_1 && event.key < Qt.Key_1 + root.orderedTabs.length) {
            root.setTab(root.orderedTabs[event.key - Qt.Key_1].id)
            event.accepted = true
          } else if (root.systemTwoPane && root.systemMatches.length > 0
                     && (event.modifiers & Qt.ControlModifier) && (event.key === Qt.Key_Up || event.key === Qt.Key_Down)) {
            root.jumpToSystemMatch(root.systemMatchIndex + (event.key === Qt.Key_Down ? 1 : -1))
            event.accepted = true
          } else if (root.systemTwoPane && root.systemPane === "left"
                     && (isUp || isDown
                         || isRight || event.key === Qt.Key_Return || event.key === Qt.Key_Enter)) {
            if (isUp || isDown) {
              var n = root.systemCategories.length
              if (n > 0) root.selectSystemCategory((root.systemCategoryIndex + (isDown ? 1 : -1) + n) % n)
            } else {
              root.activateSystemCategory()
            }
            event.accepted = true
          } else if (root.systemTwoPane && root.systemPane === "right"
                     && (isLeft || (event.key === Qt.Key_Backspace && !root.filterText))) {
            root.systemBack()
            event.accepted = true
          } else if (aiCtl.isAiMode && (event.key === Qt.Key_Return || event.key === Qt.Key_Enter)) {
            if (!event.isAutoRepeat) {
              var aiState = aiCtl.aiSession ? aiCtl.aiSession.state : "idle"
              if (aiState === "idle" || aiState === "error") aiCtl.aiSubmit()
              else if (aiState === "ready") aiCtl.aiHandoff()
            }
            event.accepted = true
          } else if (aiCtl.isAiMode && event.key === Qt.Key_C && event.modifiers === Qt.ControlModifier) {
            aiCtl.aiCopyAnswer()
            event.accepted = true
          } else if (aiCtl.isAiMode && (isUp || isDown
                     || event.key === Qt.Key_PageUp || event.key === Qt.Key_PageDown)) {
            var step = (event.key === Qt.Key_PageUp || event.key === Qt.Key_PageDown)
              ? aiPanel.answerFlick.height : aiCtl.aiLineHeight * 2
            var maxY = Math.max(0, aiPanel.answerFlick.contentHeight - aiPanel.answerFlick.height)
            var down = isDown || event.key === Qt.Key_PageDown
            aiPanel.answerFlick.contentY = down ? Math.min(maxY, aiPanel.answerFlick.contentY + step)
                                          : Math.max(0, aiPanel.answerFlick.contentY - step)
            aiPanel.answerFlick.pinnedToBottom = aiPanel.answerFlick.contentY >= maxY - 4
            event.accepted = true
          } else if ((event.key === Qt.Key_Return || event.key === Qt.Key_Enter)
                     && (event.modifiers & Qt.AltModifier) && root.selectedFileRow()) {
            root.openEnclosingFolder(root.selectedFileRow())
            event.accepted = true
          } else if (event.key === Qt.Key_C && event.modifiers === Qt.ControlModifier && root.selectedClipboardRow()) {
            clipboardCtl.paste(root.selectedClipboardRow().target, true)
            event.accepted = true
          } else if (event.key === Qt.Key_O && event.modifiers === Qt.ControlModifier && root.selectedClipboardRow()) {
            clipboardCtl.open(root.selectedClipboardRow().target)
            event.accepted = true
          } else if (root.activeTab === "clipboard" && root.tabsActive && event.modifiers === Qt.ControlModifier
                     && event.key === Qt.Key_F) {
            clipboardCtl.cycleFilter()
            event.accepted = true
          } else if (root.appCategoryBarShown && event.modifiers === Qt.ControlModifier && event.key === Qt.Key_F) {
            // Apps with the category filter on; off, Ctrl+F does nothing there.
            root.cycleAppCategory()
            event.accepted = true
          } else if (event.key === Qt.Key_C && event.modifiers === Qt.ControlModifier && root.selectedFileRow()) {
            root.copyPath(root.selectedFileRow())
            event.accepted = true
          } else if (event.key === Qt.Key_T && event.modifiers === Qt.ControlModifier && root.selectedFileRow()) {
            root.openTerminalAt(root.selectedFileRow())
            event.accepted = true
          } else if ((root.activeTab === "files" || root.activeTab === "folders") && root.tabsActive
                     && event.modifiers === Qt.ControlModifier
                     && (event.key === Qt.Key_F || event.key === Qt.Key_S || event.key === Qt.Key_L)) {
            if (event.key === Qt.Key_F) fileCtl.cycleFileFilter()
            else if (event.key === Qt.Key_S) root.nextFileSort()
            else {
              fileCtl.fileDisplayLimit = FileSearch.nextDisplayLimit(fileCtl.fileDisplayLimit)
              root.selectedIndex = 0
              root.rebuildDisplay()
            }
            event.accepted = true
          } else if (event.key === Qt.Key_Delete) {
            root.requestDeleteSelected()
            event.accepted = true
          } else if (event.key === Qt.Key_Escape) {
            if (root.filterText) root.setFilter("")
            else root.cancel()
            event.accepted = true
          } else if ((event.key === Qt.Key_V && (event.modifiers & (Qt.ControlModifier | Qt.MetaModifier)))
                     || (event.key === Qt.Key_Insert && (event.modifiers & Qt.ShiftModifier))) {
            // Super+V never arrives as Super+V: omarchy binds it to "universal
            // paste", which sends Ctrl+V on to whatever has focus -- layer
            // surfaces like this one included. Ctrl+V is therefore the binding
            // that matters, with Shift+Insert alongside it as the other paste
            // the rest of Linux knows, and Super+V handled directly for anyone
            // running this without that bind.
            root.pasteIntoFilter()
            event.accepted = true
          } else if (event.key === Qt.Key_E && event.modifiers === Qt.ControlModifier
                     && answerEngine.toggleKillGroups()) {
            // Only claimed while kill rows are on show.
            event.accepted = true
          } else if ((root.activeTab === "files" || root.activeTab === "folders") && root.tabsActive
                     && !root.commandMode && event.key === Qt.Key_R && event.modifiers === Qt.ControlModifier
                     && fileCtl.cycleRootScope()) {
            // Files and Folders with search roots: where to look.
            event.accepted = true
          } else if (event.key === Qt.Key_R && (event.modifiers & Qt.ControlModifier)
                     && answerEngine.regenerateUtility()) {
            // Only claimed when there was something to reroll, so Ctrl+R stays
            // free everywhere else in the menu.
            event.accepted = true
          } else if (event.key === Qt.Key_P && event.modifiers === Qt.ControlModifier && root.selectedAppRow()) {
            root.togglePinSelected()
            event.accepted = true
          } else if (event.modifiers === (Qt.ControlModifier | Qt.ShiftModifier)
                     && (event.key === Qt.Key_Left || event.key === Qt.Key_Right
                         || event.key === Qt.Key_Up || event.key === Qt.Key_Down)
                     && root.selectedAppRow() && root.selectedAppRow().section === root.pinnedSection) {
            root.movePinnedSelected(event.key === Qt.Key_Left || event.key === Qt.Key_Up ? -1 : 1)
            event.accepted = true
          } else if (Util.editsFilter(event, root.filterText)) {
            root.setFilter(Util.editedFilter(event, root.filterText))
            event.accepted = true
          } else if (root.tabsActive && !root.commandMode && (root.activeTab === "apps" || root.activeTab === "all")
                     && event.key === Qt.Key_G && event.modifiers === Qt.ControlModifier) {
            root.toggleViewForTab()
            event.accepted = true
          } else if (root.gridActive && (isLeft || isRight || isUp || isDown)) {
            var cols = root.gridColumns
            root.gridMove(isLeft ? -1 : isRight ? 1
                          : isUp ? -cols : cols)
            event.accepted = true
          } else if (root.cursorActive && root.allTiles[root.selectedIndex]
                     && (isLeft || isRight)) {
            // All's app tiles: sideways through them, stopping at either end
            // rather than going back (Left) or opening (Right) as on a row.
            root.disarmPointer()
            root.selectedIndex = AllTiles.side(root.allTiles, root.selectedIndex, isLeft ? -1 : 1)
            root.revealCursor()
            event.accepted = true
          } else if ((event.key === Qt.Key_Backspace || Util.readingKey({ key: sideKey }) === Qt.Key_Left) && !root.filterText) {
            // Only System has submenus to back out of.
            if (!root.tabsActive || root.activeTab === "system") root.goBack()
            event.accepted = true
          } else if (isUp) {
            root.select(-1)
            event.accepted = true
          } else if (isDown) {
            root.select(1)
            event.accepted = true
          } else if (event.key === Qt.Key_PageUp) {
            root.select(-6)
            event.accepted = true
          } else if (event.key === Qt.Key_PageDown) {
            root.select(6)
            event.accepted = true
          } else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter || Util.readingKey({ key: sideKey }) === Qt.Key_Right) {
            if (root.dmenuActive) {
              if (root.mode === "input") root.applyDmenuSelection(root.filterText)
              else if (displayModel.count > 0) root.activateIndex(root.cursorActive ? root.selectedIndex : 0)
            } else if (root.cursorActive) root.activateIndex(root.selectedIndex, false, (event.modifiers & Qt.ShiftModifier) !== 0)
            else if (!root.showingCommandHints) root.settleCursor()
            event.accepted = true
          } else if (KeySheet.typesCharacter(event.text, event.modifiers)) {
            root.setFilter(root.filterText + event.text)
            event.accepted = true
          }
        }

        ConfirmDialog {
          id: deleteConfirm

          // Over the card, or over the view that covers it (its keys come
          // from keyCatcher either way).
          parent: root.overlayActive ? dialogLayer : keyCatcher
          anchors.fill: parent
          opened: root.deleteConfirmOpen
          z: 10
          message: root.tr("common.uninstallConfirm").arg((root.deleteTarget && root.deleteTarget.label) || "")
          confirmText: root.tr("common.uninstall")
          background: root.background
          foreground: root.foreground
          scrim: root.scrim
          selectedBackground: root.selectedBackground
          selectedText: root.selectedText
          fontFamily: root.fontFamily
          cornerRadius: root.cornerRadius
          onCanceled: root.cancelDelete()
          onConfirmed: root.confirmDelete()
        }
      }

      Flickable {
        id: cardContent
        clip: true
        // Under a view the pointer is the view's.
        enabled: !root.overlayActive
        contentWidth: width
        contentHeight: contentColumn.implicitHeight
        interactive: contentHeight > height + 1
        boundsBehavior: Flickable.StopAtBounds
        anchors.fill: parent
        anchors.topMargin: card.contentTopInset
        anchors.rightMargin: card.contentRightInset
        anchors.bottomMargin: card.contentBottomInset
        anchors.leftMargin: card.contentLeftInset

        Column {
          id: contentColumn
          width: cardContent.width
          spacing: root.contentSpacing

          Rectangle {
            // Under a full-screen view the card is not drawn, and its query
            // row and results area are hidden too, so they are not laid out
            // and synced on every keystroke for nothing. Only these two:
            // the tabs and footer feed the card's size (by their visible),
            // and the card must come back (the ? sheet, AI) where it was.
            visible: root.cardFilled
            width: parent.width
            height: root.headerHeight
            radius: root.cornerRadius
            color: "transparent"

            Text {
              id: viewToggle
              textFormat: Text.PlainText
              visible: root.tabsActive && !root.cheatOpen && (root.activeTab === "apps" || (root.activeTab === "all" && !root.compact && !root.commandMode))
              text: (root.activeTab === "all" ? root.allAppsView : root.appsView) === "grid" ? "󰕰" : "󰈚"
              color: root.foreground
              opacity: viewToggleMouse.containsMouse ? 0.9 : 0.5
              font.family: root.fontFamily
              font.pixelSize: root.scaledFont(Style.font.iconLarge)
              anchors.right: parent.right
              anchors.rightMargin: Style.space(4)
              anchors.verticalCenter: parent.verticalCenter

              MouseArea {
                id: viewToggleMouse
                anchors.fill: parent
                anchors.margins: -Style.space(6)
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onClicked: {
                  root.toggleViewForTab()
                  Qt.callLater(function() { keyCatcher.forceActiveFocus() })
                }
              }
            }

            // The form Alt+F went to, for a moment. With a footer, that says it.
            // Short of room this is cut, not the prompt.
            Text {
              id: formSign
              objectName: "formSign"
              textFormat: Text.PlainText
              visible: root.hintAtEnd && root.positionHint !== "" && !root.filterText && !footer.wanted
              text: root.positionHint
              color: root.foreground
              opacity: 0.5
              font.family: root.fontFamily
              font.pixelSize: root.scaledFont(Style.font.caption)
              width: Math.max(0, Math.min(implicitWidth, searchText.width - searchText.implicitWidth - Style.space(12)))
              elide: Text.ElideRight
              anchors.right: searchText.right
              anchors.rightMargin: Style.space(4)
              anchors.verticalCenter: parent.verticalCenter
            }

            Text {
              id: searchGlyph
              textFormat: Text.PlainText
              visible: root.tabsActive && root.searchGlyph
              text: "󰍉"
              color: root.foreground
              opacity: 0.6
              font.family: root.fontFamily
              font.pixelSize: root.scaledFont(Style.font.iconLarge)
              anchors.left: parent.left
              anchors.leftMargin: Style.space(4)
              anchors.verticalCenter: parent.verticalCenter
            }

            // Terminal-style cursor at the end of the query; with nothing typed
            // it sits on the first letter of the placeholder, as a terminal's
            // does on the first cell. Style and blinking come from state.json:
            // cursorStyle "block" | "beam" | "underline" | "outline" | "none",
            // cursorBlink true | false, cursorWhenEmpty true | false (false
            // hides it while nothing is typed). It holds solid while typing.
            Item {
              id: searchCursor
              readonly property real textEnd: searchText.x + (root.filterText ? Math.min(searchText.contentWidth, searchText.width) : 0)
              readonly property int cellWidth: Math.max(2, Math.round(searchText.font.pixelSize * 0.55))
              // A focused form field draws its own caret.
              visible: root.caretWanted && !root.formEditing
              width: root.cursorStyle === "beam" ? Math.max(2, Math.round(searchText.font.pixelSize / 8)) : cellWidth
              height: Math.round(searchText.font.pixelSize * 1.15)
              x: root.answerForm ? formLine.x + Math.min(formRow.width, formLine.width) + 1
                 : root.filterText ? textEnd + 1 : searchText.x
              anchors.verticalCenter: parent.verticalCenter
              // Over the placeholder a filled block stays see-through enough
              // to leave its letter readable.
              opacity: root.caretOn
                ? (!root.filterText && (root.cursorStyle === "block") ? 0.5 : 0.85) : 0

              Rectangle {
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.bottom: parent.bottom
                height: root.cursorStyle === "underline" ? Math.max(2, Math.round(parent.height / 8)) : parent.height
                color: root.cursorStyle === "outline" ? "transparent" : root.foreground
                border.width: root.cursorStyle === "outline" ? 1 : 0
                border.color: root.foreground
              }

              CursorBlink {
                id: cursorBlink
                active: (root.caretWanted || root.formEditing) && root.cursorBlink
              }
              Connections {
                target: root
                function onFilterTextChanged() { cursorBlink.pulse() }
              }
            }

            Text {
              id: searchText
              objectName: "formQuery"
              textFormat: Text.PlainText
              anchors.left: searchGlyph.visible ? searchGlyph.right : parent.left
              // Empty: the placeholder starts after the cursor block.
              anchors.leftMargin: searchGlyph.visible ? Style.space(10) : 0
              anchors.right: viewToggle.visible ? viewToggle.left : parent.right
              anchors.rightMargin: viewToggle.visible ? Style.space(8) : 0
              anchors.verticalCenter: parent.verticalCenter
              // Bounded like the rows: the prompt comes from whoever invoked
              // the dmenu, and the title from the JSONC.
              text: MenuModel.sanitizeText(root.filterText || (root.hintAtEnd ? "" : root.positionHint) || root.promptText())
              color: root.foreground
              // Kept for its layout while a form draws the line instead.
              opacity: root.answerForm ? 0 : root.filterText ? 1 : 0.58
              font.family: root.fontFamily
              font.pixelSize: root.queryFontSize
              font.weight: root.queryScale > 1 ? Font.Light : Font.Normal
              elide: Text.ElideRight
            }

            // The line as an answer form: the same text, with each value on a
            // pill. The focused one is filled while the next key would replace
            // it, and outlined with a caret once it is being typed into.
            Item {
              id: formLine
              visible: root.answerForm !== null
              anchors.left: searchText.left
              anchors.right: searchText.right
              anchors.top: parent.top
              anchors.bottom: parent.bottom
              clip: true

              Row {
                id: formRow
                anchors.verticalCenter: parent.verticalCenter

                Repeater {
                  model: root.answerFormSegments

                  delegate: Item {
                    id: formPiece
                    required property var modelData
                    readonly property bool isField: modelData.field >= 0
                    readonly property bool focused: root.formEditing && modelData.field === root.formField
                    readonly property int pad: isField ? Style.space(3) : 0
                    width: Math.max(pieceText.implicitWidth, isField ? searchCursor.cellWidth : 0) + pad * 2
                    height: pieceText.implicitHeight + (isField ? Style.space(2) : 0)

                    Rectangle {
                      anchors.fill: parent
                      visible: formPiece.isField
                      radius: Math.round(height / 4)
                      color: formPiece.focused && root.formFresh ? root.selectedBackground : "transparent"
                      border.width: formPiece.focused && !root.formFresh ? 1 : 0
                      border.color: Commons.Color.accent

                      Rectangle {
                        anchors.fill: parent
                        radius: parent.radius
                        visible: !(formPiece.focused && root.formFresh)
                        color: root.foreground
                        opacity: formPiece.focused ? 0.16 : 0.1
                      }
                    }

                    Text {
                      id: pieceText
                      textFormat: Text.PlainText
                      x: formPiece.pad
                      anchors.verticalCenter: parent.verticalCenter
                      // Spaces kept as spaces: a trailing one would otherwise
                      // not count towards the width.
                      text: MenuModel.sanitizeText(formPiece.modelData.text).replace(/ /g, "\u00a0")
                      color: formPiece.focused && root.formFresh ? root.selectedText : root.foreground
                      font.family: root.fontFamily
                      font.pixelSize: root.scaledFont(Style.font.heading)
                    }

                    Rectangle {
                      visible: formPiece.focused && !root.formFresh
                      x: formPiece.pad + pieceText.implicitWidth
                      anchors.verticalCenter: parent.verticalCenter
                      width: Math.max(2, Math.round(pieceText.font.pixelSize / 8))
                      height: Math.round(pieceText.font.pixelSize * 1.15)
                      color: root.foreground
                      opacity: root.caretOn ? 0.85 : 0
                    }
                  }
                }
              }
            }

          }

          TabBar {
            id: tabBar
            // Hidden in command mode: the tabs choose where to search, and a
            // command does not search.
            visible: root.tabsActive && !root.commandMode
            height: visible ? implicitHeight : 0
            numbered: root.ctrlHeld
            tabs: aiCtl.isAiMode ? aiCtl.aiAgentTabs : root.orderedTabs
            activeTab: aiCtl.isAiMode ? aiCtl.aiAgent : root.activeTab
            fontFamily: root.fontFamily
            foreground: root.foreground
            accent: Commons.Color.accent
            fontSize: root.scaledFont(Style.font.body)
            anim: root.tabAnim
            tabStyle: root.tabStyle
            tabCase: root.tabCase
            background: root.background
            counts: root.tabCounts
            onTabClicked: function(id) {
              if (aiCtl.isAiMode) aiCtl.setAiAgent(id)
              else root.setTab(id)
              Qt.callLater(function() { keyCatcher.forceActiveFocus() })
            }
          }

          FileBar {
            id: fileBar
            menu: root
            width: parent.width
          }

          Item {
            width: parent.width
            height: root.visibleRowsHeight
            visible: height > 0 && root.cardFilled

            // Ctrl+?: every key, in groups, in the look's type
            // (KeySheetPanel). Loaded only while open, so the results area
            // resizing never lays it out.
            Loader {
              active: root.cheatOpen && !root.overlayActive
              z: 30
              anchors.fill: parent
              sourceComponent: KeySheetPanel { menu: root }
            }

            AiPanel {
              id: aiPanel
              menu: root
              ai: aiCtl
              anchors.fill: parent
              visible: aiCtl.isAiMode
            }

            AppGrid {
              id: appGrid
              menu: root
              // As wide as the whole columns that fit, and centred: the leftover
              // part of a column sits evenly on both sides instead of all at the
              // right edge.
              anchors.top: parent.top
              anchors.bottom: parent.bottom
              anchors.horizontalCenter: parent.horizontalCenter
              width: Math.max(cellWidth, Math.floor(parent.width / cellWidth) * cellWidth)
              visible: root.gridActive && !aiCtl.isAiMode
              model: root.gridActive ? displayModel : null
            }

            // System's left pane: the top-level categories.
            ListView {
              id: systemCategoryList
              visible: root.systemTwoPane
              width: visible ? Math.round(parent.width * 0.34) : 0
              anchors.top: parent.top
              anchors.bottom: parent.bottom
              anchors.left: parent.left
              clip: true
              spacing: root.rowSpacing
              boundsBehavior: Flickable.StopAtBounds
              model: root.systemCategories
              currentIndex: root.systemCategoryIndex

              delegate: SystemCategoryItem { menu: root }
            }

            Rectangle {
              id: systemPaneDivider
              visible: root.systemTwoPane
              width: visible ? Style.spacing.hairline : 0
              anchors.top: parent.top
              anchors.bottom: parent.bottom
              anchors.left: systemCategoryList.right
              anchors.leftMargin: visible ? Style.space(8) : 0
              color: Util.alpha(root.foreground, 0.15)
            }

            // A category that is an action (About) has nothing to preview.
            Text {
              visible: root.systemTwoPane && displayModel.count === 0
              anchors.centerIn: resultList
              textFormat: Text.PlainText
              text: root.tr("system.enterToOpen")
              color: root.foreground
              opacity: 0.45
              font.family: root.fontFamily
              font.pixelSize: root.scaledFont(Style.font.body)
            }

            // Right pane heading: where in the menu the list below is.
            Text {
              id: systemPaneTitle
              visible: root.systemTwoPane
              // Fixed from the font rather than implicitHeight: an elided Text's
              // implicit height depends on its own size, a binding loop.
              height: visible ? root.scaledFont(Style.font.caption) + Style.space(12) : 0
              verticalAlignment: Text.AlignTop
              anchors.top: parent.top
              anchors.left: systemPaneDivider.right
              anchors.leftMargin: visible ? Style.space(12) : 0
              anchors.right: parent.right
              textFormat: Text.PlainText
              text: (root.activeMenu === "root" ? "" : MenuModel.sanitizeText(root.pathFor(root.activeMenu)).toUpperCase())
                + (root.systemMatches.length > 0 && !root.quietMeta
                   ? "   ·   " + root.trArgs("system.match", [Commons.I18n.formatNumber(root.systemMatchIndex + 1),
                                                         Commons.I18n.formatNumber(root.systemMatches.length)]).toUpperCase()
                     + (root.systemMatches.length > 1 ? "  CTRL+↑↓" : "")
                   : "")
              color: root.foreground
              opacity: 0.45
              elide: Text.ElideLeft
              font.family: root.fontFamily
              font.pixelSize: root.scaledFont(Style.font.caption)
              font.weight: Font.DemiBold
              font.letterSpacing: 1
            }

            ListView {
              id: resultList
              anchors.top: systemPaneTitle.bottom
              anchors.bottom: parent.bottom
              anchors.left: systemPaneDivider.right
              anchors.leftMargin: root.systemTwoPane ? Style.space(8) : 0
              anchors.right: parent.right
              visible: !root.gridActive && !aiCtl.isAiMode
              // Under a full-screen view the card's rows are not drawn: build
              // none, or every keystroke would build each row twice.
              model: root.cardFilled ? displayModel : null
              clip: true
              spacing: root.rowSpacing
              boundsBehavior: Flickable.StopAtBounds

              onContentYChanged: if (root.numbersRows) Qt.callLater(root.updateFirstVisibleRow)
              onCountChanged: if (root.numbersRows) Qt.callLater(root.updateFirstVisibleRow)

              // The selection: a tint with an accent edge that glides between
              // rows, unless the look marks it its own way (selectionTint).
              // Rows themselves stay unfilled. In the rows' own coordinates: a
              // ListView's children stay in the viewport, so without `parent`
              // the mark sat contentY off its row once the list scrolled.
              Item {
                id: selMarker
                parent: resultList.contentItem
                // The row with the cursor reports itself (ResultRow.hasCursor),
                // also when the list has only just made it.
                readonly property Item stop: root.cursorRow
                property bool glide: false
                visible: stop !== null && stop.hasCursor === true
                z: -1
                x: 0
                width: resultList.width
                y: stop ? stop.y : 0
                height: stop ? stop.height : 0
                Behavior on y { enabled: selMarker.glide; NumberAnimation { duration: Style.duration(root.wayfinderMoveMs); easing.type: Easing.OutCubic } }
                Behavior on height { enabled: selMarker.glide; NumberAnimation { duration: Style.duration(root.wayfinderMoveMs); easing.type: Easing.OutCubic } }

                Connections {
                  target: root
                  function onSelectedIndexChanged() {
                    selMarker.glide = selMarker.visible
                    markerGlideEnd.restart()
                  }
                }
                Timer { id: markerGlideEnd; interval: 180; onTriggered: selMarker.glide = false }

                Rectangle {
                  visible: root.selectionTint
                  anchors.fill: parent
                  radius: root.rowRadius
                  color: root.selectionFill
                }

                Rectangle {
                  visible: root.selectionTint
                  x: 0
                  width: Math.max(3, Style.space(3))
                  y: Style.space(9)
                  height: Math.max(0, parent.height - Style.space(18))
                  radius: width / 2
                  color: root.selectionEdge
                }

                // Mala: one quiet column of text, no icons, boxes or counters.
                // An accent bead in the margin marks the selection.
                Text {
                  visible: root.drawnLook === "mala"
                  textFormat: Text.PlainText
                  text: "●"
                  color: Commons.Color.accent
                  font.family: root.fontFamily
                  font.pixelSize: root.scaledFont(Style.font.bodySmall)
                  width: Style.space(22)
                  horizontalAlignment: Text.AlignHCenter
                  y: selMarker.stop ? Math.round(selMarker.stop.labelCenterY - height / 2) : 0
                }
              }

              // Wayfinder: the results as a transit map. The trunk line down
              // the left gutter, and the route in accent from the top to the
              // selected stop. Behind the rows, and in the rows' own
              // coordinates: a ListView's children stay in the viewport (its
              // default property is `data`, not the Flickable's content), so
              // without `parent` the route would ignore the scroll and run on
              // past the selection.
              Rectangle {
                parent: resultList.contentItem
                visible: root.drawnLook === "wayfinder" && resultList.count > 0
                z: -1
                x: Math.round(Style.space(26) / 2) - 1
                y: resultList.originY
                width: Math.max(1, Style.space(2))
                height: resultList.contentHeight
                color: Util.alpha(root.foreground, 0.2)
              }

              // The route is the lit track: from the top to the train's back
              // end (`tail`). The train runs from `tail` to `head`; at rest
              // both sit on the selected stop and the train is hidden behind
              // its ring.
              Rectangle {
                id: route
                parent: resultList.contentItem
                readonly property Item stop: root.drawnLook === "wayfinder" && root.cursorActive && resultList.count > 0
                  && resultList.contentHeight > 0 ? resultList.itemAtIndex(root.selectedIndex) : null
                // The selected stop's centre, in the list's content coordinates.
                readonly property real target: stop ? stop.y + stop.labelCenterY : resultList.originY
                property real head: resultList.originY
                property real tail: resultList.originY
                property Item lastStop: null
                property double lastMove: 0
                visible: stop !== null
                z: -1
                x: Math.round(Style.space(26) / 2) - 1
                y: resultList.originY
                width: Math.max(2, Style.space(3))
                height: Math.max(0, Math.min(head, tail) - resultList.originY)
                color: Commons.Color.accent

                // The head is the selection: it lands on the new stop in the
                // same frame as the selected ring and row, on every move, so
                // the line and the selection never disagree. The motion is the
                // tail: the train opens from the stop it left to the new one
                // and closes up into the new ring (InOutCubic: it holds, then
                // snaps in). Going down, the track is drawn in behind it; going
                // up, it is erased at once. Moves under 150 ms apart (a held
                // key) close in 160 ms, OutCubic, with the tail kept within a
                // row of the selection, so nothing queues.
                onTargetChanged: route.travel()
                function travel() {
                  const to = route.target
                  if (!route.stop) {
                    // Between delegates (the new row is not built yet) the
                    // train holds; with the cursor off the route clears.
                    if (root.cursorActive && resultList.count > 0) return
                    tailAnim.stop()
                    route.lastStop = null
                    route.head = to
                    route.tail = to
                    return
                  }
                  const moved = route.stop !== route.lastStop
                  const running = tailAnim.running
                  route.lastStop = route.stop
                  tailAnim.stop()
                  route.head = to
                  // The same stop moved (layout, filtering): follow it at once.
                  if (!root.opened || (!moved && !running)) {
                    route.tail = to
                    return
                  }
                  const now = Date.now()
                  const rapid = !moved || now - route.lastMove < 150
                  if (moved) route.lastMove = now
                  if (rapid) {
                    // Restarted every ~20 ms by a held key, the tail's
                    // animation barely advances; keep it within a row.
                    const row = Style.space(44)
                    if (to > route.tail) route.tail = Math.max(route.tail, to - row)
                    else route.tail = Math.min(route.tail, to + row)
                  }
                  // One timing for the marker, the train and the ring, so the
                  // three land together instead of in turns.
                  tailAnim.duration = Style.duration(root.wayfinderMoveMs)
                  tailAnim.easing.type = Easing.OutCubic
                  tailAnim.to = to
                  tailAnim.start()
                }
                NumberAnimation { id: tailAnim; target: route; property: "tail" }
              }

              // The train: a wider capsule from tail to head, only while it
              // runs. The stops' rings sit over it, so it passes under them
              // like a map line under its stations, and it closes up inside
              // the new ring.
              Rectangle {
                parent: resultList.contentItem
                readonly property real span: Math.abs(route.head - route.tail)
                visible: route.visible && span > 1
                z: -1
                width: Math.max(4, Style.space(6))
                x: Math.round(Style.space(26) / 2 - width / 2)
                y: Math.min(route.head, route.tail) - width / 2
                height: span + width
                radius: width / 2
                color: Commons.Color.accent
              }

              section.property: "section"
              section.criteria: ViewSection.FullString
              section.delegate: Item {
                required property string section
                readonly property bool isHeader: Tabs.isHeaderSection(section)

                width: ListView.view.width
                height: section === "drilldown" ? root.dividerHeight : (isHeader ? root.sectionHeaderHeight : 0)
                visible: section === "drilldown" || isHeader

                // Wayfinder: an interchange hexagon on the trunk line.
                Text {
                  visible: parent.isHeader && root.drawnLook === "wayfinder"
                  textFormat: Text.PlainText
                  text: "\u{F02D9}"
                  color: root.foreground
                  opacity: 0.7
                  font.family: root.fontFamily
                  font.pixelSize: root.scaledFont(Style.font.heading)
                  width: Style.space(26)
                  horizontalAlignment: Text.AlignHCenter
                  anchors.left: parent.left
                  anchors.verticalCenter: headerTitle.verticalCenter
                }

                Text {
                  id: headerTitle
                  visible: parent.isHeader
                  textFormat: Text.PlainText
                  readonly property string title: Tabs.headerTitle(parent.section)
                  readonly property int total: root.counts ? Tabs.headerTotal(parent.section) : 0
                  text: (root.headerLower ? title.toLowerCase() : title.toUpperCase()) + (total > 0 ? "  " + Commons.I18n.formatNumber(total) : "")
                  color: root.foreground
                  opacity: root.headerOpacity
                  font.family: root.fontFamily
                  font.pixelSize: root.scaledFont(Style.font.caption)
                  font.weight: root.headerWeight
                  font.letterSpacing: root.headerSpacing
                  anchors.left: parent.left
                  anchors.leftMargin: root.headerIndent
                  anchors.bottom: parent.bottom
                  anchors.bottomMargin: Style.space(4)
                }


                // "+4 in Files ⇥": what the five-row cap left out, and the way there.
                Text {
                  id: headerMore
                  visible: parent.isHeader && text !== ""
                  textFormat: Text.PlainText
                  readonly property string more: parent.isHeader ? root.sectionMore(parent.section) : ""
                  text: root.headerLower ? more.toLowerCase() : more
                  color: root.foreground
                  opacity: 0.45
                  font.family: root.fontFamily
                  font.pixelSize: root.scaledFont(Style.font.caption)
                  anchors.right: parent.right
                  anchors.rightMargin: Style.space(8)
                  anchors.verticalCenter: headerTitle.verticalCenter
                }

                Rectangle {
                  visible: parent.isHeader && root.counts
                  anchors.left: headerTitle.right
                  anchors.leftMargin: Style.space(10)
                  anchors.right: headerMore.visible ? headerMore.left : parent.right
                  anchors.rightMargin: Style.space(8)
                  anchors.verticalCenter: headerTitle.verticalCenter
                  height: Style.spacing.hairline
                  color: Util.alpha(root.foreground, 0.15)
                }

                Rectangle {
                  visible: parent.section === "drilldown"
                  anchors.left: parent.left
                  anchors.leftMargin: Style.space(4)
                  anchors.right: parent.right
                  anchors.rightMargin: Style.space(4)
                  anchors.verticalCenter: parent.verticalCenter
                  height: Style.spacing.hairline
                  color: Util.alpha(root.foreground, 0.2)
                }
              }

              // A look with rows of its own names their file (lookRows);
              // classic rows carry nothing of the other looks. Such a row
              // reaches the menu through the list (lookMenu).
              readonly property var lookMenu: root
              readonly property Component lookRowComponent: root.lookRows ? Qt.createComponent(Qt.resolvedUrl(root.lookRows)) : null
              delegate: lookRowComponent && lookRowComponent.status === Component.Ready ? lookRowComponent : resultRowDelegate
              Component { id: resultRowDelegate; ResultRow { menu: root } }
            }

            // Scroll scrims. The clipped row already marks the fold at rest;
            // these keep both edges honest once the list has been scrolled,
            // when content hides above the card top as well as below. Strength
            // tracks the distance still hidden past each edge rather than
            // animating on a clock, so a programmatic jump — wrapping from the
            // last row back to the first — lands with the fade already applied.
            Rectangle {
              anchors.left: parent.left
              anchors.right: parent.right
              anchors.top: parent.top
              height: Math.min(Style.space(28), parent.height / 2)
              visible: opacity > 0
              opacity: resultList.contentHeight > resultList.height
                ? Math.max(0, Math.min(1, (resultList.contentY - resultList.originY) / height))
                : 0
              gradient: Gradient {
                GradientStop { position: 0; color: root.background }
                GradientStop { position: 1; color: Util.alpha(root.background, 0) }
              }
            }

            Rectangle {
              anchors.left: parent.left
              anchors.right: parent.right
              anchors.bottom: parent.bottom
              height: Math.min(Style.space(28), parent.height / 2)
              visible: opacity > 0
              opacity: resultList.contentHeight > resultList.height
                ? Math.max(0, Math.min(1, (resultList.originY + resultList.contentHeight - resultList.height - resultList.contentY) / height))
                : 0
              gradient: Gradient {
                GradientStop { position: 0; color: Util.alpha(root.background, 0) }
                GradientStop { position: 1; color: root.background }
              }
            }

            Column {
              id: emptyState
              anchors.centerIn: parent
              width: Math.min(Style.space(320), parent.width - Style.space(16))
              spacing: Style.space(8)
              visible: root.emptyText !== ""

              Text {
                textFormat: Text.PlainText
                text: "󰈉"
                color: root.selectedText
                opacity: 0.8
                font.family: root.fontFamily
                font.pixelSize: root.scaledFont(Style.font.displayLarge)
                horizontalAlignment: Text.AlignHCenter
                width: parent.width
              }

              Text {
                textFormat: Text.PlainText
                text: root.emptyText
                color: root.foreground
                opacity: 0.7
                font.family: root.fontFamily
                font.pixelSize: root.scaledFont(Style.font.title)
                horizontalAlignment: Text.AlignHCenter
                // A long query wraps instead of running past a narrow card.
                wrapMode: Text.Wrap
                width: parent.width
              }
            }
          }

          Item {
            id: footer
            // Compared as text: footerKeys() makes a new list each time the
            // query changes, and a new list would rebuild every keycap.
            readonly property string keysText: JSON.stringify(root.footerKeys())
            readonly property var keys: JSON.parse(keysText)
            readonly property bool wanted: !root.dmenuActive && (settingsStore.error !== "" || (root.tabsActive && !root.compact && !aiCtl.isAiMode))
            visible: footer.wanted
            width: parent.width
            // A hint takes the keycaps' place for a moment and keeps their
            // height, so the card does not change size under it and back.
            property real keysHeight: 0
            onKeysTextChanged: if (keysText === "[]" && root.positionHint === "") footer.keysHeight = 0
            readonly property bool hinting: !footerKeyRow.visible && root.positionHint !== "" && settingsStore.error === "" && footer.keysHeight > 0
            implicitHeight: footerKeyRow.visible ? footerKeyRow.implicitHeight + Style.space(8)
              : footer.hinting ? Math.max(footer.keysHeight + Style.space(8), footerText.implicitHeight) : footerText.implicitHeight

            // A hairline, then keycaps.
            Rectangle {
              visible: footerKeyRow.visible || footer.hinting
              width: parent.width
              height: Style.spacing.hairline
              color: Util.alpha(root.foreground, 0.12)
            }

            Row {
              id: footerKeyRow
              visible: footer.keys.length > 0
              onImplicitHeightChanged: if (implicitHeight > 0) footer.keysHeight = implicitHeight
              anchors.horizontalCenter: parent.horizontalCenter
              anchors.bottom: parent.bottom
              spacing: Style.space(14)

              Repeater {
                model: footer.keys
                Row {
                  required property var modelData
                  spacing: Style.space(5)
                  KeyCap {
                    text: modelData[0]
                    fontSize: root.scaledFont(Style.font.caption)
                    fontFamily: root.fontFamily
                    ink: root.foreground
                    anchors.verticalCenter: parent.verticalCenter
                  }
                  Text {
                    textFormat: Text.PlainText
                    text: modelData[1]
                    color: root.foreground
                    opacity: 0.62
                    font.family: root.fontFamily
                    font.pixelSize: root.scaledFont(Style.font.caption)
                    anchors.verticalCenter: parent.verticalCenter
                  }
                }
              }
            }

            // Errors, and what keycaps would not say: kill rows, commands.
            Text {
              id: footerText
              visible: !footerKeyRow.visible
              y: footer.hinting ? Math.max(0, Math.round(footer.height - (footer.keysHeight + height) / 2)) : 0
              width: parent.width
              textFormat: Text.PlainText
              text: settingsStore.error || root.positionHint || root.footerHints()
              color: root.foreground
              opacity: 0.62
              horizontalAlignment: Text.AlignHCenter
              wrapMode: Text.Wrap
              font.family: root.fontFamily
              font.pixelSize: root.scaledFont(Style.font.caption)
            }
          }
        }
      }
    }

    // Where the form on show sits: the card's box, a card-sized view's own
    // frame (FormView.frame), or the whole screen.
    function viewFrame() {
      if (root.overlayActive && lookViewLoader.item && lookViewLoader.item.frame !== undefined) {
        var f = lookViewLoader.item.frame
        if (f.width > 0 && f.height > 0) return f
      }
      if (root.overlayActive) return Qt.rect(0, 0, panel.width, panel.height)
      return Qt.rect(card.x, card.y, card.width, card.height)
    }

    // The look's views (lookView), over the card, in two slots: the form on
    // show, and the look's other form built ahead and kept hidden, so Alt+F
    // swaps the two instead of building one while the passage waits. The
    // form left behind stays built for the way back; during the passage it
    // is what fades out (no picture of it is taken).
    component ViewSlot: Loader {
      id: viewSlot
      required property int index
      property string file: ""
      readonly property bool isLive: lookViewLoader.liveSlot === viewSlot.index
      readonly property bool isLeaving: lookViewLoader.leavingSlot === viewSlot.index
      // Frames left to draw a view just built ahead, too faintly to see, so
      // its first draw (text, icons) is not on a passage.
      property int warm: 0
      anchors.fill: parent
      enabled: viewSlot.isLive
      visible: viewSlot.isLive ? root.overlayActive : (viewSlot.isLeaving || viewSlot.warm > 0)
      opacity: viewSlot.isLive ? Math.max(formMotionLayer.active ? formMotionLayer.faint : 0, formMotionLayer.reveal)
        : viewSlot.isLeaving ? formMotionLayer.leave : formMotionLayer.faint
      // `ahead`: built in the background, a little per frame.
      function put(f, ahead) {
        // Emptied first: a Loader turned synchronous while it compiles loses
        // the properties it was given, and the view then fails to load.
        viewSlot.source = ""
        viewSlot.asynchronous = ahead
        viewSlot.file = f
        if (f) viewSlot.setSource(Qt.resolvedUrl(f), { menu: root, model: displayModel })
      }
      // A view that fails to load leaves the card (overlayActive waits for
      // Ready), and says why.
      onStatusChanged: {
        if (status === Loader.Error) console.warn("omarchy-menu-omni: look view failed to load: " + viewSlot.file)
        if (status === Loader.Ready && !viewSlot.isLive) viewSlot.warm = 3
      }
      FrameAnimation { running: viewSlot.warm > 0; onTriggered: viewSlot.warm-- }
      // The rows: the view on show (or leaving) always has them; the one
      // built ahead has them from Alt going down (Alt+F may follow) until you
      // type or change tab, so nobody else pays for rows they do not see.
      readonly property bool follows: viewSlot.isLive || viewSlot.isLeaving || lookViewLoader.spareFollows
      Binding {
        target: viewSlot.item
        property: "model"
        value: viewSlot.follows ? displayModel : lookViewLoader.noRows
        when: viewSlot.item !== null
      }
      Binding {
        target: viewSlot.item
        property: "follows"
        value: viewSlot.follows
        when: viewSlot.item !== null && viewSlot.item.follows !== undefined
      }
      onFollowsChanged: if (viewSlot.follows && !viewSlot.isLive && viewSlot.item) viewSlot.warm = 3
    }
    Item {
      id: lookViewLoader
      objectName: "lookViewLoader"
      anchors.fill: parent
      property int liveSlot: -1
      property int leavingSlot: -1
      // Whether the view built ahead has the rows (ViewSlot.follows).
      property bool spareFollows: false
      readonly property ListModel noRows: ListModel {}
      function letGo() { lookViewLoader.spareFollows = false }
      Connections {
        target: root
        function onFilterTextChanged() { lookViewLoader.letGo() }
        function onActiveTabChanged() { lookViewLoader.letGo() }
        function onActiveMenuChanged() { lookViewLoader.letGo() }
        function onOpenedChanged() { lookViewLoader.letGo() }
        function onAltHeldChanged() { if (root.altHeld) lookViewLoader.spareFollows = true }
      }
      readonly property var liveLoader: lookViewLoader.liveSlot === 0 ? slotA : lookViewLoader.liveSlot === 1 ? slotB : null
      // The view on show, as one Loader had it.
      readonly property var item: lookViewLoader.liveLoader ? lookViewLoader.liveLoader.item : null
      readonly property int status: lookViewLoader.liveLoader ? lookViewLoader.liveLoader.status : Loader.Null
      function slot(i) { return i === 0 ? slotA : slotB }
      // Puts the view of root.lookView on show.
      function load() {
        var file = root.lookView
        var prev = lookViewLoader.liveSlot
        var hit = !file ? -1 : slotA.file === file ? 0 : slotB.file === file ? 1 : -1
        var build = !!file && hit < 0
        if (build) hit = prev === 0 ? 1 : 0
        // On show before it is built, so the view knows it opens (viewEntering).
        if (prev !== hit) lookViewLoader.leavingSlot = formMotionLayer.active ? prev : -1
        lookViewLoader.liveSlot = hit
        // Not built yet, half built ahead, or failed: built now.
        if (hit >= 0 && (build || lookViewLoader.slot(hit).status !== Loader.Ready)) lookViewLoader.slot(hit).put(file, false)
        spareTimer.restart()
      }
      // The look's other form, built while the menu stands open; a slot with
      // nothing of this look's in it is emptied.
      function buildSpare() {
        if (!panel.visible || formMotionLayer.active) return
        var spare = lookViewLoader.liveSlot === 0 ? 1 : 0
        var other = Looks.otherForm(root.look, root.form)
        var file = other === root.form || root.dmenuActive ? "" : Looks.viewFile(root.look, other)
        if (file === root.lookView) file = ""
        if (lookViewLoader.liveSlot < 0 && file && (slotA.file === file || slotB.file === file)) return
        var slot = lookViewLoader.slot(spare)
        if (slot.file !== file || slot.status === Loader.Error) slot.put(file, true)
      }
      Timer { id: spareTimer; interval: 400; onTriggered: lookViewLoader.buildSpare() }
      Connections {
        target: panel
        function onVisibleChanged() { if (panel.visible) spareTimer.restart() }
      }
      Connections {
        target: formMotionLayer
        function onActiveChanged() {
          if (formMotionLayer.active) return
          lookViewLoader.leavingSlot = -1
          spareTimer.restart()
        }
      }
      Connections {
        target: root
        // Once per turn: loading style.json sets the look and the form one
        // after the other, and a view built for the moment between would be
        // thrown away at once. (A change of form loads at once; this then
        // finds the view already on show.)
        function onLookViewChanged() { Qt.callLater(lookViewLoader.load) }
      }
      ViewSlot { id: slotA; index: 0 }
      ViewSlot { id: slotB; index: 1 }
    }

    // A change of form (Alt+F): the parts of both forms in flight.
    FormMotion {
      id: formMotionLayer
      objectName: "formMotion"
      menu: root
      onActiveChanged: if (!active) root.passageEnded()
    }

    // The uninstall dialog, over a view.
    Item { id: dialogLayer; anchors.fill: parent; z: 30 }
  }
}
