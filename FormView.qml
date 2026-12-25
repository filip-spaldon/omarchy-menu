import QtQuick
import qs.Commons
import qs.Commons as Commons
import "Settings.js" as Settings
import "Tabs.js" as Tabs
import "MenuModel.js" as MenuModel

// What every form's view (Looks.js FORM_VIEWS) shares: the menu and its row
// model, the panel's place from the launcher position, colours from the
// theme, and small lookups on a row. A view is a FormView that draws; the
// card underneath stays alive and invisible and keeps the keyboard, so every
// key works as in the look's other form. Motion happens on change and
// stops: nothing here runs while the menu sits open.
Item {
  id: base
  required property var menu
  required property var model

  // The panel's design size in Style.space units, for a view placed like
  // the card (viewScope "card"); a full-screen view uses the whole screen.
  property int designWidth: 520
  property int designHeight: 560
  readonly property int panelWidth: Math.max(1, Math.min(base.px(base.designWidth), base.width - 2 * Style.gapsOut))
  readonly property int panelHeight: Math.max(1, Math.min(base.px(base.designHeight), base.height - 2 * Style.gapsOut))
  readonly property var placement: Settings.cardPlacement(base.menu.launcherPosition, base.width, base.height,
    base.panelWidth, base.panelHeight, Style.gapsOut)
  // The panel's left and top: pinned at the launcher position, sized for its
  // largest state so it never jumps as results come and go.
  readonly property int panelX: base.placement.x
  readonly property int panelY: base.placement.y

  // The box the view's main surface takes on the screen, for a change of
  // form (Menu.qml viewFrame): the whole screen unless a view says otherwise.
  property rect frame: Qt.rect(0, 0, base.width, base.height)
  // The view's own ground, where it has one short of the whole screen (a
  // shade): how opaque and how round, so a change of form lands on its
  // likeness. -1: as the card.
  property real groundAlpha: -1
  property real groundRadius: -1

  readonly property int count: base.model ? base.model.count : 0
  readonly property int selected: Math.max(0, Math.min(base.menu.selectedIndex, base.count - 1))
  // The search text. A view built ahead and hidden (Menu.qml ViewSlot) is
  // let go of it while you type, like its rows, and holds the last it saw.
  property bool follows: true
  property string query: ""
  Binding on query { value: base.menu.filterText; when: base.follows; restoreMode: Binding.RestoreNone }
  // All with nothing typed: the bare prompt.
  readonly property bool compact: base.menu.compact || base.count === 0 && !base.query

  readonly property color bg: Qt.rgba(base.menu.background.r, base.menu.background.g, base.menu.background.b, 1)
  readonly property color fg: base.menu.foreground
  readonly property color accent: Commons.Color.accent
  readonly property string mono: "JetBrainsMono Nerd Font"
  readonly property string sans: base.menu.fontFamily
  function mix(a, b, t) { return Qt.rgba(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t, 1) }
  function alpha(c, a) { return Qt.rgba(c.r, c.g, c.b, a) }
  // The theme background lifted towards the foreground, for surfaces.
  function lift(t) { return base.mix(base.bg, base.fg, t) }
  // Muted text: the foreground pulled towards the background.
  readonly property color dim: base.mix(base.fg, base.bg, 0.42)

  // A design length. It follows the launcher's text size ("fontScale"), as
  // the type does, so the rows and what stands round them keep room for it.
  readonly property real zoom: base.menu.menuFontScale
  function px(n) { return base.zoom === 1 ? Style.space(n) : n > 0 ? Math.max(1, Math.round(Style.spaceReal(n) * base.zoom)) : 0 }
  // One that may be a fraction of a pixel (tracking, a caret).
  function pxr(n) { return Style.spaceReal(n) * base.zoom }
  function font(size) { return base.menu.scaledFont(size) }

  // A row's running state: open windows of an app row, and where.
  function windows(kind, appId) { return kind === "app" ? base.menu.appWindowCount(appId) : 0 }
  function workspace(kind, appId, trail) {
    if (kind === "app") return base.menu.appWorkspace(appId)
    // A window row's trail is windows.workspace ("ws %1") in the display
    // language: what stands for %1 there.
    if (kind === "window") {
      var t = String(trail || ""), tpl = base.menu.tr("windows.workspace"), hole = tpl.indexOf("%1")
      var pre = hole >= 0 ? tpl.slice(0, hole) : "", post = hole >= 0 ? tpl.slice(hole + 2) : ""
      if (hole >= 0 && t.length >= pre.length + post.length && t.indexOf(pre) === 0 && t.slice(t.length - post.length) === post)
        return t.slice(pre.length, t.length - post.length)
      return t.replace(/^ws\s*/, "")
    }
    return ""
  }
  // A row's kind as a short word for small labels.
  readonly property var kindKeys: ({
    app: "views.kindApp", window: "views.kindWindow", file: "views.kindFile", folder: "views.kindFolder",
    clipboard: "views.kindClipboard", url: "views.kindWeb", websearch: "views.kindWeb",
    shell: "views.kindCommand", kill: "views.kindProcess",
    calc: "views.kindAnswer", currency: "views.kindAnswer", unit: "views.kindAnswer", util: "views.kindAnswer", time: "views.kindAnswer"
  })
  function kindWord(kind) { return base.menu.tr(base.kindKeys[kind] || "views.kindSystem") }
  // What the keys do with a row, as the card's own hints say it: [key, what].
  // `brief`: the shorter words, for a narrow place.
  function actions(r, brief) {
    if (!r || r.disabled) return []
    var t = base.menu.tr, open = ["↵", t("keys.open")]
    switch (String(r.kind)) {
    case "app": return [base.windows("app", r.appId) > 0 ? ["↵", t(brief ? "keys.goTo" : "keys.goToWindow")] : open, ["shift ↵", t("keys.newWindow")]]
    case "window": return [["↵", t(brief ? "keys.goTo" : "keys.goToWindow")]]
    case "file": case "folder": return brief ? [open, ["alt ↵", t("keys.folder")]]
      : [open, ["alt ↵", t("keys.openTheFolder")], ["ctrl c", t("keys.copyThePath")]]
    case "clipboard": return [["↵", t("keys.paste")], ["ctrl c", t("keys.copy")]]
    case "calc": case "currency": case "unit": case "util": case "time": return [["↵", t("keys.copy")]]
    case "url": case "websearch": return [open]
    case "kill": return [["↵", t("keys.endProcess")]]
    case "menu": case "link": return [["→", t("keys.lookInside")]]
    case "example": return []
    }
    return [["↵", t("keys.run")]]
  }
  // A section's name: All's from its header, the pinned apps' own.
  function sectionTitle(section) {
    return String(section).indexOf("hdr:") === 0 ? Tabs.headerTitle(section)
      : section === base.menu.pinnedSection ? base.menu.tr("views.pinned") : ""
  }

  // The label with the typed words marked, as StyledText ("" when nothing
  // matches, so the caller falls back to plain text).
  function marked(label, open, close) { return MenuModel.highlight(label, base.query, open, close) }

  // Where a file or folder lives, short enough for a meta column: the
  // folder, ~ for home, and only its last two parts when it is long.
  function place(detail, limit) {
    var dir = String(detail || "").replace(/\/[^/]*$/, "").replace(/^\/home\/[^/]+/, "~")
    var max = limit || 26
    if (dir.length <= max) return dir
    var parts = dir.split("/")
    var tail = parts.slice(-2).join("/")
    return tail.length + 2 <= max ? "…/" + tail : "…" + dir.slice(-(max - 1))
  }

  // A row's roles, for views that lay rows out themselves (not a ListView).
  // Reads modelRevision, so a binding that calls it updates when rows change:
  // once for all the rows a search changed, which are set one by one.
  property int modelRevision: 0
  function rowsChanged() { base.modelRevision++ }
  Connections {
    target: base.model
    function onDataChanged() { Qt.callLater(base.rowsChanged) }
    function onRowsInserted() { Qt.callLater(base.rowsChanged) }
    function onRowsRemoved() { Qt.callLater(base.rowsChanged) }
    function onModelReset() { Qt.callLater(base.rowsChanged) }
  }
  onModelChanged: base.rowsChanged()
  function row(index) {
    return base.modelRevision >= 0 && index >= 0 && index < base.count ? base.model.get(index) : null
  }

  // Pointer: hover selects, as on the card's rows; a click opens.
  function hover(index, item, mouse) { base.menu.selectFromPointer(index, item, mouse) }
  function open(index) {
    base.menu.cursorActive = true
    base.menu.selectedIndex = index
    base.menu.activateIndex(index, true)
  }

  // The wheel, for a view whose selection stands still while the results move
  // through it: one row a notch, stopping at either end. (A list that scrolls
  // takes the wheel itself.)
  property bool wheelMoves: false
  WheelHandler {
    property real turned: 0
    enabled: base.wheelMoves && !base.menu.cheatOpen
    target: null
    acceptedDevices: PointerDevice.Mouse | PointerDevice.TouchPad
    onWheel: function(event) {
      turned += event.angleDelta.y
      while (Math.abs(turned) >= 120) {
        base.wheelStep(turned > 0 ? -1 : 1)
        turned -= turned > 0 ? 120 : -120
      }
    }
  }
  function wheelStep(way) {
    if (base.menu.systemTwoPane && base.menu.systemPane === "left") { base.menu.selectSystemCategory(base.menu.systemCategoryIndex + way); return }
    var by = base.menu.gridActive ? way * base.menu.gridColumns : way
    if (base.selected + by < 0 || base.selected + by >= base.count) return
    if (base.menu.gridActive) base.menu.gridMove(by)
    else base.menu.select(by)
  }
  // A click on the panel itself is not one beside it (which closes the menu).
  MouseArea {
    enabled: base.frame.width < base.width
    x: base.frame.x
    y: base.frame.y
    width: base.frame.width
    height: base.frame.height
    onClicked: {}
  }

  // The query as a view writes it: the prompt while empty; and while a value
  // of a calculation is being retyped (Tab), that value marked, as StyledText.
  readonly property bool editing: base.menu.formEditing
  readonly property string queryText: base.editing ? base.queryMarkup : base.query || base.menu.promptText()
  readonly property int queryFormat: base.editing ? Text.StyledText : Text.PlainText
  readonly property string queryMarkup: !base.editing ? "" : base.menu.answerFormSegments.map(function(part) {
    var text = MenuModel.escapeHtml(String(part.text)).replace(/ /g, "&nbsp;")
    return part.field === base.menu.formField ? "<u><font color=\"" + base.accent + "\">" + (text || "&nbsp;&nbsp;") + "</font></u>" : text
  }).join("")

  // The tabs, as the menu orders them.
  readonly property var tabs: base.menu.orderedTabs
  function tabOn(id) { return id === base.menu.activeTab }
  function setTab(id) { base.menu.setTab(id) }

  // System's categories: a strip just above the panel, or under it where the
  // screen has no room above (a view can move it), unless the view draws them
  // itself.
  property bool drawsSystem: false
  property real sysBarX: base.panelX
  readonly property real sysBarAbove: base.panelY - sysBack.height - base.px(8)
  property real sysBarY: base.sysBarAbove >= Style.gapsOut ? base.sysBarAbove : base.frame.y + base.frame.height + base.px(8)
  // How tall the strip stands, for a view that makes room for it.
  readonly property real sysBarHeight: sysBack.visible ? sysBack.height : 0
  Rectangle {
    id: sysBack
    visible: systemBar.shown && !base.drawsSystem
    x: base.sysBarX
    y: base.sysBarY
    z: 5
    width: systemBar.width + base.px(12)
    height: systemBar.height + base.px(10)
    radius: base.px(10)
    color: base.alpha(base.bg, 0.9)
    FormSystemBar {
      id: systemBar
      menu: base.menu
      x: base.px(6)
      y: base.px(5)
      width: base.panelWidth - base.px(12)
      foreground: base.fg
      accent: base.accent
      ink: base.bg
    }
  }

  // Plays once each time the menu opens (`opening` goes 0 -> 1); a view
  // brought in by a change of form stands as it is (Menu.viewEntering).
  property real opening: 1
  NumberAnimation { id: openAnim; target: base; property: "opening"; from: 0; to: 1; duration: 120; easing.type: Easing.OutCubic }
  onVisibleChanged: if (visible && base.menu.viewEntering(base)) openAnim.restart()
}
