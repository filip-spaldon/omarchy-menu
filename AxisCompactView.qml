import QtQuick
import qs.Commons
import "KeySheet.js" as KeySheet
import "Clipboard.js" as Clipboard
import "FileSearch.js" as FileSearch
import "Tabs.js" as Tabs

// Axis, compact: the crossing, made small. The horizontal hairline carries
// the query (serif, as on the full screen) and the ruler; the vertical one
// carries the results. The row at the crossing is what Enter does; it stands
// on the line with the query, on one baseline. The list moves through the
// crossing and the crossing never moves: the same place on open, while you
// type, in every tab and state. Left of the vertical line hangs what you can
// pick (the tabs, a filter, System's categories), right of it what exists.
// The lines are brightest at the crossing and fade out past the shade; the
// accent belongs to the crossing alone (its mark, the caret, the selected
// row's match, the picked tab). No card: a shade of the theme background
// with a soft edge sits behind it all.
FormView {
  id: view
  designWidth: 600
  designHeight: 280

  // ---- the grid: design px on an 8 px base ------------------------------
  readonly property int hair: Math.max(1, Style.spacing.hairline)
  readonly property int rowH: view.px(32)
  readonly property int above: 1          // rows shown above the crossing
  readonly property int below: 6          // and below it
  readonly property int lineY: view.px(72)
  readonly property int crossX: view.px(216)
  // Everything stands this far above the line, on its baseline.
  readonly property int rise: view.px(6)
  readonly property int gutter: view.px(24) // between the line and the rows
  readonly property int pitch: view.px(20)  // the left column's lines
  readonly property int colRight: view.crossX - view.px(16)
  readonly property int qfs: view.px(32)
  readonly property int fs: view.px(15)
  readonly property int metaFs: view.px(11)
  readonly property int capFs: view.px(10)
  readonly property real capSpacing: view.pxr(1.8)
  readonly property int shadeMargin: view.px(12)
  // How far the lines run past the shade, fading out.
  readonly property int over: view.px(24)
  readonly property int ext: view.shadeMargin + view.over

  // ---- what the menu asks of a view -------------------------------------
  // Every row is drawn as a row (Menu.tilesDrawn); the Apps grid, the key
  // sheet and System's categories are drawn here.
  readonly property bool plainRows: true
  readonly property bool drawsGrid: true
  readonly property bool drawsSheet: true
  drawsSystem: true
  // The wheel turns the results through the crossing.
  wheelMoves: true
  // The tabs, asked for with a click on the one tab a filter (or System's
  // categories) leaves standing; choosing one puts the filter back.
  property bool browsing: false
  readonly property string tab: view.menu.activeTab
  onTabChanged: view.browsing = false
  onQueryChanged: view.browsing = false
  readonly property bool sheet: view.menu.cheatOpen
  readonly property bool gridShown: view.menu.gridActive && !view.sheet
  readonly property int gridColumns: appGrid.columns
  readonly property real tileAreaWidth: view.panelWidth - view.crossX - view.gutter - view.px(4)
  readonly property bool barShown: (view.menu.fileBarShown || view.menu.clipboardBarShown || view.menu.appCategoryBarShown) && !view.sheet
  readonly property bool system: view.menu.systemTwoPane && !view.sheet
  // Where a tile's icon ends: the line runs under the icons of the grid's
  // selected row, as on the full screen.
  readonly property real tileLine: Style.space(12) + Math.round(Style.space(36) * view.menu.menuFontScale) + Style.space(5)
  // The first row on show, for Alt+1…9 (Menu.qml reads it).
  readonly property int firstRow: Math.max(0, view.selected - view.above)
  // What the row at the crossing belongs to.
  readonly property var crossRow: view.count > 0 ? view.row(view.selected) : null
  readonly property string crossSection: view.crossRow ? String(view.crossRow.section || "") : ""
  // The tab whose results the crossing row is (All), by its section's title.
  readonly property string crossTab: {
    var title = view.sectionTitle(view.crossSection)
    if (!title) return ""
    for (var i = 0; i < view.tabs.length; i++) if (view.tabs[i].label === title) return view.tabs[i].id
    return ""
  }

  // Only the bare prompt (All, nothing typed) stands as the small cross.
  readonly property bool bare: view.compact && !view.sheet && !view.gridShown && !view.barShown && !view.menu.ctrlHeld
    && (view.menu.compact || view.menu.activeTab === "all")
  // The stage keeps one height whatever the results: the line never moves,
  // and the shade only grows once, from the bare prompt down. The key sheet
  // alone stands taller.
  readonly property int stageH: view.bare ? view.lineY + view.px(32)
    : view.sheet ? Math.max(view.px(360), Math.ceil(view.sheetChrome + view.sheetTall * view.sheetFit))
    : view.px(280)
  // The key sheet: moved up where it would run off the screen, and drawn
  // smaller where the screen is too short for it.
  readonly property int sheetChrome: view.lineY + view.px(20) + view.px(16)
  readonly property int sheetTall: Math.max(1, sheetLeft.height, sheetRight.height)
  readonly property int edgeGap: Style.gapsOut + view.shadeMargin
  readonly property real sheetFit: Math.min(1, (view.height - 2 * view.edgeGap - view.sheetChrome) / view.sheetTall)

  // Rows fade with their distance from the crossing: a decisive first step,
  // then a fifth less each step.
  function fade(d) { return [1, 0.66, 0.54, 0.46, 0.4, 0.36][Math.min(Math.max(0, d), 5)] }
  // The left column's n-th baseline under the line.
  function colBase(n) { return view.lineY + view.px(24) + n * view.pitch }

  // The footer: the tab's keys, less what the crossing already says; a key
  // and what it does never part at the end of a line.
  readonly property string footer: {
    if (view.menu.positionHint) return view.menu.positionHint
    var keys = view.menu.footerKeys()
    if (keys.length === 0) return view.menu.shortFooterHints()
    var parts = keys.filter(function(k) { return k[0].indexOf("↑") < 0 && k[0].indexOf("↵") < 0 && k[0].indexOf("ai") !== 0 })
      .map(function(k) { return k[0] + " " + k[1] })
    parts.push("esc " + view.menu.tr("keys.close"))
    return parts.map(function(p) { return p.replace(/ /g, " ") }).join("   ")
  }

  // Key-repeat: the list keeps up with the cursor instead of lagging it.
  property real lastMove: 0
  property bool fastMove: false
  onSelectedChanged: {
    var now = Date.now()
    view.fastMove = now - view.lastMove < 90
    view.lastMove = now
  }

  // ---- the entrance: the mark, then the lines, then the words ------------
  property real emberIn: 1
  property real reachH: 1
  property real reachV: 1
  property real wordsIn: 1
  ParallelAnimation {
    id: entrance
    NumberAnimation { target: view; property: "emberIn"; from: 0; to: 1; duration: 120; easing.type: Easing.OutCubic }
    NumberAnimation { target: view; property: "reachH"; from: 0; to: 1; duration: 160; easing.type: Easing.OutCubic }
    NumberAnimation { target: view; property: "reachV"; from: 0; to: 1; duration: 200; easing.type: Easing.OutCubic }
    SequentialAnimation {
      PauseAnimation { duration: 80 }
      NumberAnimation { target: view; property: "wordsIn"; from: 0; to: 1; duration: 140; easing.type: Easing.OutCubic }
    }
  }
  function enter() {
    if (!view.menu.viewEntering(view)) { entrance.stop(); view.emberIn = view.reachH = view.reachV = view.wordsIn = 1; return }
    view.emberIn = view.reachH = view.reachV = view.wordsIn = 0
    entrance.restart()
  }
  Connections {
    target: view
    function onVisibleChanged() { if (view.visible) view.enter() }
  }
  Component.onCompleted: if (visible) view.enter()

  // A change of form lands on the shade's solid core (2 px past the stage,
  // where its layers already cover in full): the plate's edge stays under
  // the shade, and only the shade's soft rim fades in round it.
  frame: Qt.rect(stage.x - view.px(2), stage.y - view.px(2), stage.width + view.px(4), stage.height + view.px(4))
  groundAlpha: 0.92
  groundRadius: view.px(6)

  // A caption: spaced capitals, quiet.
  component Caption: Text {
    textFormat: Text.PlainText
    color: view.fg
    font.family: view.sans
    font.pixelSize: view.capFs
    font.letterSpacing: view.capSpacing
    font.capitalization: Font.AllUppercase
  }
  // A line of the left column, ending at the gutter: what it says, a quiet
  // figure after it, a mark touching the vertical line when it is the one
  // picked, and Ctrl's number in the gutter.
  component ColumnLine: Item {
    id: cl
    property int n: 0
    property string label: ""
    property string figure: ""
    property string ctrl: ""
    property real level: 0.4
    property bool picked: false
    property bool markLit: true
    property string mark: ""
    signal clicked()
    x: 0
    y: view.colBase(cl.n) - word.baselineOffset
    width: view.colRight
    height: word.height
    Row {
      anchors.right: parent.right
      spacing: view.px(6)
      // Ctrl held: the tab's Ctrl+n before its name; the name stays put.
      Caption {
        visible: cl.ctrl !== ""
        text: cl.ctrl
        color: cl.picked ? view.accent : view.fg
        opacity: cl.picked ? 1 : 0.6
        font.letterSpacing: 0
      }
      Caption {
        id: word
        objectName: cl.mark
        // A stack here, a row on the full screen (FormMotion).
        readonly property string formPath: "spread"
        text: cl.label
        opacity: cl.level
        width: Math.min(implicitWidth, view.colRight - (fig.visible ? fig.implicitWidth + view.px(6) : 0))
        elide: Text.ElideLeft
      }
      Caption {
        id: fig
        visible: cl.figure !== ""
        text: cl.figure
        opacity: Math.min(cl.level, 0.4)
        font.letterSpacing: view.pxr(0.5)
      }
    }
    Rectangle {
      visible: cl.picked
      x: view.crossX - width
      y: word.y + word.baselineOffset - Math.round(view.capFs * 0.36)
      width: view.px(6)
      height: view.hair
      color: cl.markLit ? view.accent : view.alpha(view.fg, 0.5)
    }
    MouseArea {
      anchors.fill: parent
      cursorShape: Qt.PointingHandCursor
      onClicked: cl.clicked()
    }
  }
  // A key and what it does: the key in an outline, the word after it.
  component KeyWord: Row {
    id: kw
    property string key: ""
    property string does: ""
    property bool worded: true
    spacing: view.px(5)
    Rectangle {
      width: keyText.implicitWidth + view.px(8)
      height: keyText.implicitHeight + view.px(2)
      radius: view.px(3)
      color: "transparent"
      border.width: view.hair
      border.color: view.alpha(view.fg, 0.32)
      Text {
        id: keyText
        anchors.centerIn: parent
        textFormat: Text.PlainText
        text: kw.key
        color: view.fg
        opacity: 0.7
        font.family: view.sans
        font.pixelSize: view.capFs
      }
    }
    Text {
      visible: kw.worded
      anchors.verticalCenter: parent.verticalCenter
      textFormat: Text.PlainText
      text: kw.does
      color: view.fg
      opacity: 0.7
      font.family: view.sans
      font.pixelSize: view.capFs
    }
  }
  // A hairline whose ink is strongest at the crossing: flat across its
  // middle, falling to a tenth at the shade's edge, and to nothing past it.
  component Hairline: Item {
    id: hl
    property bool vertical: false
    property real length: 100     // the stage's side, without the overrun
    property real at: 0           // where the crossing is along it
    property real strength: 1
    property real reach: 1        // drawn in from the crossing
    property color color: view.alpha(view.fg, 0.36 * hl.strength)
    readonly property real total: hl.length + 2 * view.ext
    readonly property real c: hl.at + view.ext
    readonly property real flatFrom: Math.max(view.over + 1, hl.c - 0.3 * hl.length)
    readonly property real flatTo: Math.min(hl.total - view.over - 1, hl.c + 0.3 * hl.length)
    // The part drawn so far, growing from the crossing both ways.
    readonly property real from: hl.c * (1 - hl.reach)
    readonly property real span: hl.total * hl.reach
    x: hl.vertical ? 0 : -view.ext + hl.from
    y: hl.vertical ? -view.ext + hl.from : 0
    width: hl.vertical ? view.hair : hl.span
    height: hl.vertical ? hl.span : view.hair
    clip: true
    Rectangle {
      x: hl.vertical ? 0 : -hl.from
      y: hl.vertical ? -hl.from : 0
      width: hl.vertical ? view.hair : hl.total
      height: hl.vertical ? hl.total : view.hair
      gradient: Gradient {
        orientation: hl.vertical ? Gradient.Vertical : Gradient.Horizontal
        GradientStop { position: 0; color: view.alpha(view.fg, 0) }
        GradientStop { position: view.over / hl.total; color: view.alpha(view.fg, 0.10 * hl.strength) }
        GradientStop { position: hl.flatFrom / hl.total; color: view.alpha(view.fg, 0.36 * hl.strength) }
        GradientStop { position: hl.flatTo / hl.total; color: view.alpha(view.fg, 0.36 * hl.strength) }
        GradientStop { position: 1 - view.over / hl.total; color: view.alpha(view.fg, 0.10 * hl.strength) }
        GradientStop { position: 1; color: view.alpha(view.fg, 0) }
      }
    }
  }

  Item {
    id: stage
    x: view.panelX
    y: view.sheet ? Math.max(view.edgeGap, Math.min(view.panelY, view.height - view.edgeGap - view.stageH)) : view.panelY
    width: view.panelWidth
    height: view.stageH

    // ---- the shade: the theme background, its edge feathered -------------
    Item {
      id: shade
      x: -view.shadeMargin
      y: -view.shadeMargin
      width: parent.width + 2 * view.shadeMargin
      height: parent.height + 2 * view.shadeMargin
      opacity: view.reachH
      Behavior on height { NumberAnimation { duration: 140; easing.type: Easing.OutCubic } }
      // Eight layers 2 px apart: together 0.92 inside, nothing at the edge.
      Repeater {
        model: 8
        Rectangle {
          required property int index
          readonly property real inset: view.px(2) * index - view.px(4)
          x: inset; y: inset
          width: shade.width - 2 * inset
          height: shade.height - 2 * inset
          radius: Math.max(view.px(6), view.px(14) - view.px(2) * index)
          color: view.alpha(view.bg, 0.27)
        }
      }
    }

    // ---- the lines ------------------------------------------------------
    Hairline {
      objectName: "formLineH"
      y: view.lineY
      length: stage.width
      at: view.crossX
      reach: view.reachH
    }
    Hairline {
      id: vline
      objectName: "formLineV"
      vertical: true
      x: view.crossX
      // The bare prompt's line is a stub at the crossing; it grows down with
      // the first results.
      length: view.bare ? 0 : stage.height
      at: view.bare ? 0 : view.lineY
      visible: !view.bare
      reach: view.reachV
      strength: view.count === 0 && view.query !== "" && !view.sheet ? 0.5 : 1
    }
    Rectangle {
      visible: view.bare
      x: view.crossX
      y: view.lineY - view.px(14)
      width: view.hair
      height: view.px(28) * view.reachV
      color: view.alpha(view.fg, 0.36)
    }
    // Ruler ticks: from the crossing out, hanging under the line, a major
    // one every fourth, fading with their distance.
    Repeater {
      model: Math.max(0, Math.floor((view.crossX + view.px(8)) / view.px(24)))
      Rectangle {
        required property int index
        readonly property bool major: (index + 1) % 4 === 0
        x: view.crossX - (index + 1) * view.px(24)
        y: view.lineY + view.hair
        width: view.hair
        height: major ? view.px(6) : view.px(3)
        color: view.fg
        opacity: 0.22 * (1 - 0.7 * (index + 1) * view.px(24) / Math.max(1, view.crossX)) * view.reachH
      }
    }

    // ---- the crossing's mark -------------------------------------------
    Item {
      x: view.crossX + view.hair / 2
      y: view.lineY + view.hair / 2
      scale: 0.6 + 0.4 * view.emberIn
      opacity: view.emberIn
      Rectangle {
        visible: !view.bare
        x: -width / 2; y: -height / 2
        width: view.px(20); height: width; radius: width / 2
        color: view.alpha(view.accent, 0.14)
      }
      Rectangle {
        x: -width / 2; y: -height / 2
        width: view.px(5); height: width; radius: width / 2
        color: view.accent
      }
    }

    // ---- everything with words, faded in after the lines ----------------
    Item {
      id: words
      anchors.fill: parent
      opacity: view.wordsIn

      // The query, standing on its line.
      Text {
        id: qtext
        objectName: "formQuery"
        readonly property bool typed: view.query !== "" || view.sheet
        x: -view.px(2)
        width: view.crossX - view.px(24)
        y: view.lineY - view.rise - baselineOffset
        readonly property string formText: view.sheet ? view.menu.tr("views.everyKey") : view.query || view.menu.promptText()
        textFormat: view.sheet ? Text.PlainText : view.queryFormat
        text: view.sheet ? qtext.formText : view.queryText
        color: view.fg
        opacity: qtext.typed ? 1 : 0.45
        elide: view.query ? Text.ElideLeft : Text.ElideRight
        font.family: "Noto Serif"
        font.weight: Font.Light
        font.italic: !qtext.typed
        font.letterSpacing: qtext.typed ? -view.pxr(0.3) : 0
        font.pixelSize: qtext.typed ? view.qfs : view.px(20)
        // The sheet's title shrinks to fit a longer language rather than elide.
        fontSizeMode: view.sheet ? Text.HorizontalFit : Text.FixedSize
        minimumPixelSize: view.px(20)
      }
      // The caret stands on the baseline; its tick on the ruler measures
      // the query.
      readonly property real caretX: qtext.x + Math.min(qtext.contentWidth, qtext.width) + view.px(3)
      Rectangle {
        visible: view.menu.caretWanted && !view.sheet && !view.editing
        opacity: view.menu.caretOn ? 1 : 0
        x: view.query ? words.caretX : qtext.x - view.px(5)
        y: view.lineY - view.rise - height
        width: Math.max(1, Math.round(view.pxr(1.5)))
        height: Math.round(view.qfs * 0.72)
        color: view.accent
      }
      Rectangle {
        visible: view.query !== "" && !view.sheet && !view.editing && words.caretX < view.crossX - view.px(4)
        x: words.caretX
        y: view.lineY + view.hair
        width: view.px(2)
        height: view.px(6)
        color: view.accent
      }

      // The bare prompt: what the tabs are for, under the query.
      Caption {
        visible: view.bare
        x: view.colRight - implicitWidth
        y: view.colBase(0) - baselineOffset
        text: view.menu.positionHint || view.menu.tr("views.tabFilters")
        opacity: 0.4
      }

      // ---- left of the vertical line: what you can pick -----------------
      // The tabs, a stack hanging off the line: the one on show lit and
      // marked; in All the tab of the row at the crossing half lit; what
      // All found beside each.
      Item {
        id: tabStack
        visible: !view.bare && !view.sheet && (!view.system || view.browsing)
        anchors.fill: parent
        Repeater {
          model: view.barShown && !view.browsing ? view.tabs.filter(function(t) { return view.tabOn(t.id) }) : view.tabs
          ColumnLine {
            required property var modelData
            required property int index
            n: index
            mark: "formTab:" + modelData.id
            label: modelData.label
            figure: view.menu.foundCounts[modelData.id] !== undefined ? String(view.menu.foundCounts[modelData.id]) : ""
            ctrl: view.menu.ctrlHeld ? KeySheet.tabNumber(view.tabs.findIndex(function(t) { return t.id === modelData.id })) : ""
            // Under a filter the tab only names where you are; the mark is
            // the filter's. A click on it brings the other tabs.
            picked: view.tabOn(modelData.id) && (!view.barShown || view.browsing)
            level: view.tabOn(modelData.id) ? 0.9 : modelData.id === view.crossTab ? 0.7 : 0.4
            onClicked: {
              if (!view.tabOn(modelData.id)) view.setTab(modelData.id)
              else if (view.barShown || view.system) view.browsing = !view.browsing
              view.menu.refocus()
            }
          }
        }
      }

      // A filter on show (Files and Folders, Clipboard, Apps' categories):
      // under the tab, its choices round the one picked, fading away from
      // it; for files, where and in what order too.
      Item {
        id: filters
        visible: view.barShown && !view.system && !view.browsing
        anchors.fill: parent
        readonly property var files: view.menu.fileSearch
        readonly property var clip: view.menu.clipboardSearch
        readonly property bool apps: view.menu.appCategoryBarShown
        readonly property bool clipboard: view.menu.clipboardBarShown
        readonly property var choices: !filters.visible ? []
          : (filters.apps ? view.menu.appCategoryChoices : filters.clipboard ? Clipboard.FILTERS : FileSearch.filtersFor(view.menu.activeTab))
        readonly property string prefix: filters.apps ? "categories." : filters.clipboard ? "clipboardFilters." : "fileFilters."
        readonly property string current: !filters.visible ? ""
          : filters.apps ? view.menu.appCategory : filters.clipboard ? filters.clip.filter.id : filters.files.fileFilterFor(view.menu.activeTab).id
        readonly property int at: Math.max(0, filters.choices.findIndex(function(c) { return c.id === filters.current }))
        readonly property bool fileSort: filters.visible && !filters.apps && !filters.clipboard
        // At most this many choices; the window keeps the picked one in it.
        readonly property int room: filters.fileSort ? (filters.files.hasRoots ? 4 : 5) : 7
        readonly property int first: Math.max(0, Math.min(filters.at - Math.floor(filters.room / 2), filters.choices.length - filters.room))
        Repeater {
          model: filters.choices.slice(filters.first, filters.first + filters.room)
          ColumnLine {
            required property var modelData
            required property int index
            readonly property int place: filters.first + index
            n: index + 1
            label: view.menu.tr(filters.prefix + modelData.id)
            picked: place === filters.at
            level: picked ? 0.9 : 0.6 * view.fade(Math.abs(place - filters.at))
            onClicked: {
              if (filters.apps) view.menu.setAppCategory(modelData.id)
              else if (filters.clipboard) filters.clip.setFilter(modelData.id)
              else filters.files.setFileFilter(modelData.id)
              view.menu.refocus()
            }
          }
        }
        // Files: where it looks and how it sorts, as readouts.
        ColumnLine {
          visible: filters.fileSort && filters.files.hasRoots
          n: filters.room + 1
          readonly property var scope: filters.fileSort ? filters.files.scopeChoices.find(function(s) { return s.id === filters.files.currentScope() }) : null
          label: scope ? scope.label : ""
          figure: view.menu.tr("keys.where")
          level: 0.7
          onClicked: { filters.files.cycleRootScope(); view.menu.refocus() }
        }
        ColumnLine {
          visible: filters.fileSort
          n: filters.room + (filters.files.hasRoots ? 2 : 1)
          label: !filters.fileSort ? "" : filters.files.fileSearching ? view.menu.tr("files.searching")
            : view.menu.tr("sort." + FileSearch.sortMode(filters.files.fileSortMode).id)
          figure: view.menu.tr("keys.sort")
          level: 0.7
          onClicked: { view.menu.nextFileSort(); view.menu.refocus() }
        }
      }

      // System: where you are, then its categories in the tabs' place, round
      // the open one. While they have the keyboard the open one is marked
      // in the accent; once its entries do, in the ink.
      Item {
        id: categories
        visible: view.system && !view.browsing
        anchors.fill: parent
        readonly property var list: view.system ? view.menu.systemCategories : []
        readonly property int at: view.menu.systemCategoryIndex
        readonly property bool keys: view.menu.systemPane === "left"
        readonly property int room: 6
        readonly property int first: Math.max(0, Math.min(categories.at - Math.floor(categories.room / 2), categories.list.length - categories.room))
        ColumnLine {
          n: 0
          mark: "formTab:system"
          // Deeper than a category, the path; else the tab's name.
          readonly property string path: view.menu.activeMenu !== "root" ? String(view.menu.pathFor(view.menu.activeMenu)) : ""
          label: path.indexOf("›") >= 0 ? path : view.menu.tr("tabs.system")
          level: 0.9
          picked: true
          markLit: !categories.keys
          onClicked: { view.browsing = true; view.menu.refocus() }
        }
        Repeater {
          model: categories.list.slice(categories.first, categories.first + categories.room)
          ColumnLine {
            required property var modelData
            required property int index
            readonly property int place: categories.first + index
            n: index + 1
            label: modelData.label
            picked: place === categories.at
            markLit: categories.keys
            level: picked ? 0.95 : 0.6 * view.fade(Math.abs(place - categories.at))
            onClicked: picked ? view.menu.activateSystemCategory() : view.menu.selectSystemCategory(place)
          }
        }
      }

      // The keys, quiet, at the foot of the left column.
      Text {
        visible: !view.bare && !view.sheet
        x: 0
        width: view.colRight
        y: stage.height - view.px(12) - height
        horizontalAlignment: Text.AlignRight
        wrapMode: Text.WordWrap
        maximumLineCount: 2
        elide: Text.ElideLeft
        textFormat: Text.PlainText
        text: view.footer
        color: view.fg
        opacity: 0.38
        lineHeight: 1.4
        font.family: view.sans
        font.pixelSize: view.capFs
      }

      // ---- right of the vertical line: what exists ----------------------
      // Nothing found, or nothing yet: said on the line, past the crossing.
      Text {
        visible: view.count === 0 && !view.sheet && text !== "" && !view.bare && !view.menu.compact
        x: view.crossX + view.gutter
        width: stage.width - x - view.px(4)
        y: view.lineY - view.rise - baselineOffset
        elide: Text.ElideRight
        textFormat: Text.PlainText
        text: view.menu.emptyText
        color: view.fg
        opacity: 0.6
        font.family: "Noto Serif"
        font.weight: Font.Light
        font.pixelSize: view.fs + view.px(2)
      }

      // Over the first row, the slot above the crossing says what it is:
      // its section and how many it has.
      Caption {
        visible: !view.compact && !view.gridShown && !view.sheet && view.count > 0 && view.selected === 0
        x: view.crossX + view.gutter
        y: view.lineY - view.rise - Math.round(view.fs * 0.72) - view.px(8) - baselineOffset
        readonly property string title: view.sectionTitle(view.crossSection) || view.menu.tr("tabs." + view.menu.activeTab)
        readonly property int total: view.crossSection === view.menu.pinnedSection ? view.menu.pinnedCount
          : view.sectionTitle(view.crossSection) ? Tabs.headerTotal(view.crossSection) : view.count
        text: title + "  " + total
        opacity: 0.45
      }

      // The Apps grid, off the vertical line; the selected tile's row on the
      // horizontal one, its column marked on the ruler.
      Item {
        id: gridBox
        visible: view.gridShown
        x: view.crossX + view.gutter
        y: view.lineY - view.tileLine
        width: stage.width - x - view.px(4)
        height: appGrid.height
        clip: true
        AppGrid {
          id: appGrid
          menu: view.menu
          // Hairlines, not boxes: no tinted pinned strip, and the row past
          // the line fades like the rows of the list.
          pinnedFrame: false
          rowOpacity: function(r) { return view.fade(Math.abs(r - appGrid.selRow)) }
          width: Math.max(cellWidth, Math.floor(parent.width / cellWidth) * cellWidth)
          height: Math.min(2, Math.ceil(Math.max(1, view.count) / Math.max(1, appGrid.columns))) * cellHeight
          interactive: false
          model: view.gridShown ? view.model : null
          readonly property int selRow: Math.floor(view.selected / Math.max(1, appGrid.columns))
          contentY: Math.max(0, appGrid.selRow) * cellHeight
        }
      }

      // Ctrl+?: every key, in two columns the vertical line divides: getting
      // about on the left, what to do with a row on the right.
      FormSheet {
        id: sheetLeft
        visible: view.sheet
        scale: view.sheetFit
        transformOrigin: Item.TopLeft
        menu: view.menu
        x: 0
        y: view.lineY + view.px(20)
        width: view.crossX - view.gutter
        height: implicitHeight
        columns: 1
        pick: function(i) { return i < 2 }
        gap: view.px(12)
        lineFactor: 1.5
        keyShare: 0.55
        wrap: true
        ink: view.fg
        titleFont: view.sans
        keyFont: view.sans
        doesFont: "Noto Serif"
        fontSize: view.capFs
        titleSize: view.capFs
        keyCase: "upper"
        titleSpacing: view.capSpacing
      }
      FormSheet {
        id: sheetRight
        visible: view.sheet
        scale: view.sheetFit
        transformOrigin: Item.TopLeft
        menu: view.menu
        x: view.crossX + view.gutter
        y: view.lineY + view.px(20)
        width: stage.width - x - view.px(4)
        height: implicitHeight
        columns: 1
        pick: function(i) { return i >= 2 }
        gap: view.px(12)
        lineFactor: 1.5
        keyShare: 0.36
        wrap: true
        ink: view.fg
        titleFont: view.sans
        keyFont: view.sans
        doesFont: "Noto Serif"
        fontSize: view.capFs
        titleSize: view.capFs
        keyCase: "upper"
        titleSpacing: view.capSpacing
      }

      // The results: they move through the crossing; the selected one stands
      // on the line with the query. The window starts at the vertical line,
      // so its gutter can hold Alt's numbers and a row's small marks.
      Item {
        id: window
        visible: !view.compact && !view.gridShown && !view.sheet
        x: view.crossX + view.hair
        width: stage.width - x - view.px(4)
        y: view.lineY - (view.above + 1) * view.rowH
        height: (view.above + 1 + view.below) * view.rowH
        clip: true
        readonly property bool clipTab: view.menu.activeTab === "clipboard"
        // Where the words start: past the gutter, and past the pictures'
        // column on the Clipboard tab.
        readonly property int textX: view.gutter - view.hair + (window.clipTab ? view.px(48) : 0)
      ListView {
        id: list
        anchors.fill: parent
        model: view.model
        interactive: false
        // Only the rows in the window (and a few past it) are built. Room
        // above the first and below the last, so either can stand on the line.
        topMargin: view.above * view.rowH
        bottomMargin: view.below * view.rowH
        cacheBuffer: 2 * view.rowH
        property bool gliding: false
        Behavior on contentY { enabled: list.gliding; NumberAnimation { duration: view.fastMove ? 60 : 130; easing.type: view.fastMove ? Easing.Linear : Easing.OutCubic } }
        // The selected row's foot on the line. Set, not bound: the list moves
        // its own content as rows come and go (as in AxisView).
        function pin(glide) {
          if (!view.visible || list.count === 0) return
          var item = list.itemAtIndex(view.selected)
          if (!item) {
            // Too far to glide to.
            list.positionViewAtIndex(view.selected, ListView.Beginning)
            item = list.itemAtIndex(view.selected)
          }
          if (!item) return
          list.gliding = glide
          list.contentY = item.y - view.above * view.rowH
          list.gliding = false
        }
        onCountChanged: Qt.callLater(list.pin, false)
        onModelChanged: Qt.callLater(list.pin, false)
        Connections {
          target: view
          function onSelectedChanged() { Qt.callLater(list.pin, true) }
          function onRowHChanged() { Qt.callLater(list.pin, false) }
          function onVisibleChanged() { if (view.visible) Qt.callLater(list.pin, false) }
        }
        delegate: Item {
          id: line
          required property int index
          required property string kind
          required property string label
          required property string detail
          required property string appId
          required property string trailText
          required property string itemId
          required property string action
          required property string icon
          required property string iconFont
          required property string imagePath
          required property string swatch
          required property string section
          required property bool disabled
          readonly property bool sel: line.index === view.selected && view.menu.cursorActive && line.kind !== "example"
          readonly property int away: Math.abs(line.index - view.selected)
          readonly property bool thumb: line.imagePath !== ""
          readonly property bool colour: !line.thumb && Clipboard.isSwatch(line.swatch)
          // Alt held: the row's number in the gutter; Alt+n opens it.
          readonly property int ordinal: line.index - view.firstRow + 1
          readonly property bool numbered: view.menu.altHeld && view.menu.numbersOnRows && line.kind !== "example"
            && line.ordinal >= 1 && line.ordinal <= 9
          readonly property bool pinned: line.kind === "app" && line.section !== view.menu.pinnedSection && view.menu.isAppPinned(line.appId)
          readonly property string hint: line.disabled ? "" : view.menu.systemShortcutHint(line.itemId, line.kind, line.action)
          readonly property int wins: view.windows(line.kind, line.appId)
          readonly property string where: view.workspace(line.kind, line.appId, line.trailText)
          // The match: in the accent on the row at the crossing, heavier
          // elsewhere.
          readonly property string marks: line.sel ? view.marked(line.label, "<font color=\"" + String(view.accent) + "\">", "</font>")
            : view.marked(line.label, "<b>", "</b>")
          readonly property var keys: line.sel ? view.actions({ kind: line.kind, appId: line.appId, disabled: line.disabled }, true) : []
          readonly property int foot: view.rowH - view.rise
          // The name comes first: when the keys and their words would cut
          // it short, the keys go without their words.
          readonly property bool tight: metaRow.width + view.px(10) + fullKeys.width > window.width - window.textX - labelText.implicitWidth - view.px(12)
          width: ListView.view.width
          height: view.rowH
          opacity: (line.index < view.selected - view.above ? 0 : view.fade(line.away))
            * (line.disabled ? 0.6 : line.kind === "example" ? 0.75 : 1)
          Behavior on opacity { NumberAnimation { duration: view.fastMove ? 60 : 130 } }

          // The gutter: Alt's number, else a pin or a colour.
          Caption {
            visible: line.numbered
            x: (view.gutter - implicitWidth) / 2
            y: line.foot - baselineOffset
            text: String(line.ordinal)
            color: line.sel ? view.accent : view.fg
            font.letterSpacing: 0
          }
          Text {
            visible: line.pinned && !line.numbered
            x: (view.gutter - implicitWidth) / 2
            y: line.foot - baselineOffset
            textFormat: Text.PlainText
            text: ""
            color: view.accent
            font.family: view.sans
            font.pixelSize: view.capFs
          }
          Rectangle {
            visible: line.colour && !window.clipTab && !line.numbered && !line.pinned
            width: view.px(8); height: width
            x: (view.gutter - width) / 2
            y: line.foot - Math.round(view.fs * 0.36) - height / 2
            radius: view.px(1)
            color: line.colour ? line.swatch : "transparent"
            border.width: 1
            border.color: view.alpha(view.fg, 0.4)
          }
          // The Clipboard tab: a copied image or colour in a column of its own.
          ClipThumb {
            visible: window.clipTab && line.thumb
            menu: view.menu
            path: line.thumb ? line.imagePath : ""
            glyph: line.icon
            glyphFont: line.iconFont
            ink: view.fg
            x: view.gutter
            y: view.px(3)
            height: visible ? view.rowH - view.px(6) : 0
            width: visible ? view.px(40) : 0
          }
          Rectangle {
            visible: window.clipTab && line.colour
            x: view.gutter + view.px(13)
            y: line.foot - Math.round(view.fs * 0.36) - height / 2
            width: view.px(14); height: width
            radius: view.px(2)
            color: line.colour ? line.swatch : "transparent"
            border.width: 1
            border.color: view.alpha(view.fg, 0.4)
          }
          Text {
            id: labelText
            objectName: "formRow:" + line.index
            readonly property string formText: line.label
            x: window.textX
            y: line.foot - baselineOffset
            width: right.x - x - view.px(12)
            elide: Text.ElideRight
            textFormat: line.marks ? Text.StyledText : Text.PlainText
            text: line.marks || line.label
            color: view.fg
            font.family: view.sans
            font.weight: line.sel ? Font.Medium : Font.Normal
            font.pixelSize: view.fs
          }
          // At the right: where it is (a dot when it runs), and on the row
          // at the crossing what Enter does.
          Row {
            id: right
            anchors.right: parent.right
            y: line.foot - meta.baselineOffset
            spacing: view.px(10)
            Row {
              id: metaRow
              spacing: view.px(6)
              Rectangle {
                visible: line.wins > 0
                anchors.verticalCenter: parent.verticalCenter
                width: view.px(4); height: width; radius: width / 2
                color: view.fg
                opacity: 0.7
              }
              Text {
                id: meta
                visible: text !== ""
                textFormat: Text.PlainText
                text: line.wins > 0 ? (line.where ? view.menu.trArgs("windows.workspace", [line.where]) : (line.sel ? "" : view.menu.tr("windows.running")))
                  : line.kind === "window" ? (line.where ? view.menu.trArgs("windows.workspace", [line.where]) : view.kindWord("window"))
                  : line.kind === "file" || line.kind === "folder" ? view.place(line.detail, line.sel ? 16 : 22)
                  : line.hint !== "" ? line.hint
                  : line.sel ? "" : view.kindWord(line.kind)
                color: view.fg
                opacity: 0.55
                font.family: view.sans
                font.pixelSize: view.metaFs
                font.letterSpacing: view.pxr(0.5)
                font.capitalization: Font.AllLowercase
              }
            }
            Repeater {
              model: line.keys
              KeyWord {
                required property var modelData
                anchors.verticalCenter: parent ? parent.verticalCenter : undefined
                key: modelData[0]
                does: modelData[1]
                worded: !line.tight
              }
            }
          }
          // The keys with their words, unseen: how wide they would stand.
          Row {
            id: fullKeys
            // Laid out (a hidden row lays nothing out), never drawn.
            opacity: 0
            enabled: false
            spacing: view.px(10)
            Repeater {
              model: line.keys
              KeyWord {
                required property var modelData
                key: modelData[0]
                does: modelData[1]
              }
            }
          }
          MouseArea {
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onPositionChanged: function(mouse) { view.hover(line.index, line, mouse) }
            onClicked: view.open(line.index)
          }
        }
      }
      }
    }
  }
}
