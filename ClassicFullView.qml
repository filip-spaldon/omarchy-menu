import QtQuick
import qs.Commons
import "KeySheet.js" as KeySheet
import "Clipboard.js" as Clipboard

// Classic, full screen: the card opened out into a desk. What the card shows
// in one column is given room: the search field and the tab chips run along
// the top, the results fill the left half under their ruled section names,
// and the right half is what the card has no room for, the selected result
// on its own: its icon large, its name, where it is, and what each key does
// with it, as key caps. Same parts as the card (chips, rules, the accent
// edge on the selected row, key caps in the footer), same theme colours.
FormView {
  id: view

  readonly property int margin: view.px(64)
  readonly property int fieldY: view.px(54)
  readonly property int fieldH: view.px(58)
  readonly property int chipsY: view.fieldY + view.fieldH + view.px(18)
  readonly property bool barShown: view.menu.fileBarShown || view.menu.clipboardBarShown || view.menu.appCategoryBarShown
  readonly property int barY: view.chipsY + view.px(46)
  // Under the chips: the file bar, or System's categories (FormView).
  readonly property int barH: view.barShown ? fileBar.height : view.menu.systemTwoPane ? view.sysBarHeight : 0
  readonly property int bodyY: view.chipsY + view.px(58) + (view.barH > 0 ? view.barH + view.px(14) : 0)
  readonly property int footY: view.height - view.px(62)
  readonly property int listW: Math.round((view.width - 2 * view.margin) * 0.52)
  readonly property int paneX: view.margin + view.listW + view.px(48)
  readonly property int paneW: view.width - view.paneX - view.margin
  readonly property int rowH: view.px(52)
  readonly property int headH: view.px(34)
  readonly property int fs: view.font(Style.font.subtitle) + view.px(3)
  readonly property int capFs: view.font(Style.font.caption)
  readonly property var current: view.count > 0 && view.menu.cursorActive && !view.sheet ? view.row(view.selected) : null
  readonly property color line: view.alpha(view.fg, 0.14)
  readonly property int bodyH: view.footY - view.bodyY - view.px(18)

  // Every row is drawn as a row: All's app strips and the pinned strip come
  // as plain rows (Menu.tilesDrawn).
  readonly property bool plainRows: true
  // It draws the Apps grid and the key sheet itself (Menu.overlayActive).
  readonly property bool drawsGrid: true
  readonly property bool drawsSheet: true
  // Ctrl+?: the card's key sheet, over the list and the pane.
  readonly property bool sheet: view.menu.cheatOpen
  // The Apps grid: in the list's place; the menu moves by its columns.
  readonly property bool gridShown: view.menu.gridActive && !view.sheet
  readonly property int gridColumns: appGrid.columns
  readonly property real tileAreaWidth: view.listW
  // The first row on show, for Alt+1…9 (Menu.qml reads it). A section's
  // name can stand at the top edge; step past it.
  readonly property int firstRow: {
    var y = list.contentY
    if (list.count === 0) return 0
    for (var dy = 2; dy < view.headH + view.rowH; dy += 6) {
      var i = list.indexAt(view.px(20), y + dy)
      if (i >= 0) return i
    }
    return 0
  }

  sysBarX: view.margin
  sysBarY: view.barY - view.px(4)

  component KeyCap: Row {
    id: cap
    property string keys: ""
    property string says: ""
    property int size: view.capFs
    spacing: view.px(7)
    Rectangle {
      anchors.verticalCenter: parent.verticalCenter
      width: capText.implicitWidth + view.px(10)
      height: capText.implicitHeight + view.px(4)
      radius: view.px(4)
      color: "transparent"
      border.width: 1
      border.color: view.alpha(view.fg, 0.4)
      Text {
        id: capText
        anchors.centerIn: parent
        textFormat: Text.PlainText
        text: cap.keys
        color: view.alpha(view.fg, 0.85)
        font.family: view.sans
        font.pixelSize: cap.size
      }
    }
    Text {
      anchors.verticalCenter: parent.verticalCenter
      textFormat: Text.PlainText
      text: cap.says
      color: view.alpha(view.fg, 0.6)
      font.family: view.sans
      font.pixelSize: cap.size
    }
  }

  // An app's icon (a window's borrows its app's), a copied colour, or the
  // row's glyph.
  component Glyph: Item {
    id: glyph
    property string kind: ""
    property string appIcon: ""
    property string icon: ""
    property string iconFont: ""
    property string swatch: ""
    property bool shown: true
    property int size: view.px(22)
    width: glyph.size
    height: glyph.size
    readonly property bool app: (glyph.kind === "app" || glyph.kind === "window") && glyph.appIcon !== ""
    readonly property bool colour: !glyph.app && Clipboard.isSwatch(glyph.swatch)
    Image {
      visible: glyph.app
      anchors.fill: parent
      fillMode: Image.PreserveAspectFit
      sourceSize.width: width * Screen.devicePixelRatio
      sourceSize.height: height * Screen.devicePixelRatio
      source: glyph.app ? view.menu.appIconSource(glyph.appIcon) : ""
      asynchronous: true
    }
    Rectangle {
      visible: glyph.colour
      anchors.fill: parent
      anchors.margins: Math.round(glyph.size * 0.08)
      radius: view.px(4)
      color: glyph.colour ? glyph.swatch : "transparent"
      border.width: 1
      border.color: view.alpha(view.fg, 0.5)
    }
    Text {
      visible: !glyph.app && !glyph.colour && glyph.shown
      anchors.centerIn: parent
      textFormat: Text.PlainText
      text: glyph.icon
      color: view.fg
      font.family: glyph.iconFont !== "" ? glyph.iconFont : view.sans
      font.pixelSize: Math.round(glyph.size * 0.86)
    }
  }

  Rectangle {
    anchors.fill: parent
    color: view.alpha(view.bg, 0.96)
    opacity: view.opening
  }

  Item {
    id: stage
    anchors.fill: parent
    opacity: view.opening

    // The card's border, along the top edge of the screen.
    Rectangle {
      width: parent.width
      height: Math.max(2, view.px(2))
      gradient: Gradient {
        orientation: Gradient.Horizontal
        GradientStop { position: 0; color: view.accent }
        GradientStop { position: 1; color: Qt.hsla((view.accent.hslHue + 0.2) % 1, view.accent.hslSaturation, view.accent.hslLightness, 1) }
      }
    }

    // The search field.
    Rectangle {
      x: view.margin
      y: view.fieldY
      width: view.width - 2 * view.margin
      height: view.fieldH
      radius: view.px(10)
      color: view.lift(0.05)
      border.width: 1
      border.color: view.line
      MouseArea { anchors.fill: parent; onClicked: {} }
      Text {
        id: lens
        x: view.px(18)
        anchors.verticalCenter: parent.verticalCenter
        textFormat: Text.PlainText
        text: ""
        color: view.alpha(view.fg, 0.55)
        font.family: view.mono
        font.pixelSize: view.px(18)
      }
      Text {
        id: qtext
        objectName: "formQuery"
        x: view.px(52)
        anchors.verticalCenter: parent.verticalCenter
        width: parent.width - x - total.width - view.px(40)
        readonly property string formText: view.query || view.menu.promptText()
        textFormat: view.queryFormat
        text: view.queryText
        color: view.fg
        opacity: view.query ? 1 : 0.4
        elide: view.query ? Text.ElideLeft : Text.ElideRight
        font.family: view.sans
        font.pixelSize: view.px(22)
      }
      Rectangle {
        // The caret, as the card's: on the placeholder's first letter while
        // nothing is typed.
        visible: view.menu.caretWanted && !view.editing
        opacity: !view.menu.caretOn ? 0 : view.query ? 1 : 0.6
        x: view.query ? qtext.x + Math.min(qtext.contentWidth, qtext.width) + view.px(2) : qtext.x
        anchors.verticalCenter: parent.verticalCenter
        width: view.px(10); height: view.px(26)
        color: view.alpha(view.fg, 0.75)
      }
      Text {
        id: total
        anchors.right: parent.right
        anchors.rightMargin: view.px(18)
        anchors.verticalCenter: parent.verticalCenter
        textFormat: Text.PlainText
        text: view.menu.positionHint || (view.count > 0 ? view.menu.trArgs("views.position", [view.selected + 1, view.count]) : "")
        color: view.alpha(view.fg, 0.5)
        font.family: view.sans
        font.pixelSize: view.capFs
      }
    }

    // The tab chips.
    Row {
      x: view.margin
      y: view.chipsY
      spacing: view.px(8)
      // Large type or a longer language: smaller rather than off the screen.
      scale: Math.min(1, (view.width - 2 * view.margin) / Math.max(1, width))
      transformOrigin: Item.TopLeft
      Repeater {
        model: view.tabs
        Rectangle {
          id: chip
          required property var modelData
          required property int index
          readonly property bool on: view.tabOn(chip.modelData.id)
          readonly property var found: view.menu.tabCounts[chip.modelData.id]
          width: chipRow.implicitWidth + view.px(24)
          height: view.px(32)
          radius: height / 2
          color: chip.on ? view.alpha(view.accent, 0.22) : view.lift(0.07)
          Row {
            id: chipRow
            anchors.centerIn: parent
            spacing: view.px(7)
            Text {
              // Marked on the words, so the tab lands where they are drawn.
              objectName: "formTab:" + chip.modelData.id
              textFormat: Text.PlainText
              text: chip.modelData.label
              color: chip.on ? view.accent : view.alpha(view.fg, 0.8)
              font.family: view.sans
              font.bold: chip.on
              font.pixelSize: view.capFs + view.px(2)
            }
            Text {
              visible: chip.found !== undefined
              anchors.verticalCenter: parent.verticalCenter
              textFormat: Text.PlainText
              text: chip.found !== undefined ? chip.found : ""
              color: view.alpha(view.fg, 0.45)
              font.family: view.sans
              font.pixelSize: view.capFs
            }
          }
          MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: view.setTab(chip.modelData.id) }
          // Ctrl held: the tab's Ctrl+n, as on the card's tabs.
          Loader {
            active: view.menu.ctrlHeld && chip.index < 9
            x: -Math.round(width * 0.25)
            y: -Math.round(height * 0.4)
            sourceComponent: NumberCap {
              number: KeySheet.tabNumber(chip.index)
              fontSize: view.capFs + view.px(2)
              fontFamily: view.sans
              ink: view.fg
              paper: view.bg
            }
          }
        }
      }
    }

    // Files and Folders: type, where and sort; Clipboard: its type filter.
    FileBar {
      id: fileBar
      visible: view.barShown && !view.sheet
      menu: view.menu
      x: view.margin
      y: view.barY
      width: view.width - 2 * view.margin
      ink: view.fg
    }

    // The results. A click between them is not one beside the view.
    MouseArea { x: view.margin; y: view.bodyY; width: view.listW; height: view.bodyH; onClicked: {} }
    ListView {
      id: list
      visible: !view.sheet && !view.gridShown
      x: view.margin
      y: view.bodyY
      width: view.listW
      height: Math.min(contentHeight, view.bodyH)
      model: view.model
      boundsBehavior: Flickable.StopAtBounds
      clip: true
      currentIndex: view.selected
      highlightFollowsCurrentItem: false
      onCountChanged: if (count) positionViewAtIndex(currentIndex, ListView.Contain)
      onCurrentIndexChanged: if (count) positionViewAtIndex(currentIndex, ListView.Contain)
      section.property: "section"
      section.delegate: Item {
        id: head
        required property string section
        readonly property string title: view.sectionTitle(head.section)
        // "+4 in Files ⇥": what All's cap left out.
        readonly property string more: view.menu.sectionMore(head.section)
        width: ListView.view.width
        height: head.title ? view.headH : 0
        visible: head.title !== ""
        Text {
          id: headText
          x: view.px(10)
          anchors.bottom: parent.bottom
          anchors.bottomMargin: view.px(7)
          textFormat: Text.PlainText
          text: String(head.title).toUpperCase()
          color: view.alpha(view.fg, 0.55)
          font.family: view.sans
          font.letterSpacing: view.px(1)
          font.pixelSize: view.capFs
        }
        Rectangle {
          x: headText.x + headText.implicitWidth + view.px(12)
          y: headText.y + headText.height / 2
          width: (moreText.visible ? moreText.x - view.px(12) : parent.width) - x; height: 1
          color: view.line
        }
        Text {
          id: moreText
          visible: head.more !== ""
          anchors.right: parent.right
          anchors.rightMargin: view.px(10)
          anchors.baseline: headText.baseline
          textFormat: Text.PlainText
          text: head.more
          color: view.alpha(view.fg, 0.55)
          font.family: view.sans
          font.pixelSize: view.capFs
        }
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
        required property string appIcon
        required property string imagePath
        required property string swatch
        required property string section
        required property bool disabled
        readonly property bool sel: line.index === view.selected && view.menu.cursorActive && line.kind !== "example"
        readonly property int wins: view.windows(line.kind, line.appId)
        // A copied image: its picture in the icon's place, wider.
        readonly property bool thumb: line.imagePath !== ""
        // Alt held: the row's number over its icon; Alt+n opens it.
        readonly property int ordinal: line.index - view.firstRow + 1
        readonly property bool numbered: view.menu.altHeld && view.menu.numbersOnRows && line.kind !== "example"
          && line.ordinal >= 1 && line.ordinal <= 9
        readonly property string hint: line.disabled ? "" : view.menu.systemShortcutHint(line.itemId, line.kind, line.action)
        readonly property string where: view.workspace(line.kind, line.appId, line.trailText)
        readonly property string marks: view.marked(line.label, "<font color='" + view.accent + "'>", "</font>")
        readonly property string under: line.kind === "file" || line.kind === "folder" ? view.place(line.detail, 60)
          : line.kind === "app" ? "" : String(line.detail || "")
        width: ListView.view.width
        height: view.rowH
        // Installed-only and guarded entries: listed, dimmed; examples quieter.
        opacity: line.disabled ? 0.4 : line.kind === "example" ? 0.7 : 1

        Rectangle { anchors.fill: parent; radius: view.px(6); color: view.alpha(view.accent, 0.14); visible: line.sel }
        Rectangle { visible: line.sel; width: Math.max(2, view.px(3)); y: view.px(9); height: parent.height - view.px(18); radius: width / 2; color: view.accent }
        Glyph {
          id: glyph
          x: view.px(16)
          anchors.verticalCenter: parent.verticalCenter
          visible: !line.thumb
          kind: line.kind
          appIcon: line.appIcon
          icon: line.icon
          iconFont: line.iconFont
          swatch: line.swatch
        }
        ClipThumb {
          id: thumbBox
          visible: line.thumb
          menu: view.menu
          path: line.thumb ? line.imagePath : ""
          glyph: line.icon
          glyphFont: line.iconFont
          ink: view.fg
          x: view.px(12)
          height: line.thumb ? view.rowH - view.px(10) : 0
          width: line.thumb ? Math.round(height * 1.6) : 0
          anchors.verticalCenter: parent.verticalCenter
        }
        // Pinned (its copy outside the pinned rows): the card's tack.
        PinBadge {
          visible: line.kind === "app" && line.section !== view.menu.pinnedSection && view.menu.isAppPinned(line.appId)
          sizeScale: view.menu.menuFontScale
          fontFamily: view.sans
          ring: view.bg
          x: glyph.x - width * 0.4
          y: glyph.y - height * 0.4
        }
        Loader {
          active: line.numbered
          z: 2
          x: glyph.x - view.px(6)
          y: glyph.y - view.px(6)
          sourceComponent: NumberCap {
            number: String(line.ordinal)
            fontSize: view.capFs + view.px(2)
            fontFamily: view.sans
            ink: view.fg
            paper: view.bg
          }
        }
        // Running: the card's dot, at the icon's corner.
        Rectangle {
          visible: line.wins > 0
          x: view.px(34); y: parent.height / 2 + view.px(6)
          width: view.px(7); height: width; radius: width / 2
          color: view.accent
          border.width: 1
          border.color: view.bg
        }
        Column {
          x: line.thumb ? thumbBox.x + thumbBox.width + view.px(14) : view.px(54)
          anchors.verticalCenter: parent.verticalCenter
          width: meta.x - x - view.px(14)
          spacing: view.px(1)
          Text {
            objectName: "formRow:" + line.index
            readonly property string formText: line.label
            width: parent.width
            elide: Text.ElideRight
            textFormat: line.marks ? Text.StyledText : Text.PlainText
            text: line.marks || line.label
            color: view.fg
            font.family: view.sans
            font.pixelSize: view.fs
          }
          Text {
            visible: line.under !== ""
            width: parent.width
            elide: Text.ElideRight
            textFormat: Text.PlainText
            text: line.under
            color: view.alpha(view.fg, 0.5)
            font.family: view.sans
            font.pixelSize: view.capFs
          }
        }
        Text {
          id: meta
          anchors.right: parent.right
          anchors.rightMargin: view.px(14)
          anchors.verticalCenter: parent.verticalCenter
          textFormat: Text.PlainText
          text: line.wins > 0 ? view.menu.tr("windows.running") : line.kind === "window" ? (line.where ? view.menu.trArgs("windows.workspace", [line.where]) : "")
            : line.trailText !== "" ? line.trailText : line.hint
          color: view.alpha(view.fg, 0.5)
          font.family: view.sans
          font.pixelSize: view.capFs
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

    // Nothing found, or nothing yet: the menu's words for it.
    Text {
      visible: view.count === 0 && text !== "" && !view.sheet
      x: view.margin + view.px(10)
      y: view.bodyY + view.px(10)
      width: view.listW - view.px(20)
      wrapMode: Text.Wrap
      textFormat: Text.PlainText
      text: view.menu.emptyText
      color: view.alpha(view.fg, 0.55)
      font.family: view.sans
      font.pixelSize: view.fs
    }

    // The selected result, on its own.
    Rectangle {
      id: pane
      visible: view.current !== null
      x: view.paneX
      y: view.bodyY + view.px(8)
      width: view.paneW
      height: paneColumn.implicitHeight + view.px(56)
      radius: view.px(12)
      color: view.lift(0.04)
      border.width: 1
      border.color: view.line
      MouseArea { anchors.fill: parent; onClicked: {} }
      Column {
        id: paneColumn
        x: view.px(28)
        y: view.px(28)
        width: parent.width - view.px(56)
        spacing: view.px(14)
        Glyph {
          size: view.px(72)
          kind: view.current ? String(view.current.kind || "") : ""
          appIcon: view.current ? String(view.current.appIcon || "") : ""
          icon: view.current ? String(view.current.icon || "") : ""
          iconFont: view.current ? String(view.current.iconFont || "") : ""
          swatch: view.current ? String(view.current.swatch || "") : ""
        }
        Text {
          objectName: "formHero"
          width: parent.width
          wrapMode: Text.Wrap
          maximumLineCount: 2
          elide: Text.ElideRight
          textFormat: Text.PlainText
          text: view.current ? view.current.label : ""
          color: view.fg
          font.family: view.sans
          font.pixelSize: view.px(28)
        }
        Text {
          width: parent.width
          wrapMode: Text.WrapAnywhere
          maximumLineCount: 2
          elide: Text.ElideRight
          textFormat: Text.PlainText
          readonly property int wins: view.current ? view.windows(view.current.kind, view.current.appId) : 0
          readonly property string where: view.current ? view.workspace(view.current.kind, view.current.appId, view.current.trailText) : ""
          text: !view.current ? "" : [view.kindWord(view.current.kind),
              wins > 0 ? (wins > 1 ? view.menu.trn("windows.count", wins).arg(wins) : view.menu.tr("windows.running"))
                + (where ? " " + view.menu.trArgs("views.onWorkspace", [where]) : "") : "",
              view.current.kind === "window" && where ? view.menu.trArgs("views.workspace", [where]) : "",
              view.current.kind !== "app" ? String(view.current.path || view.current.detail || "").replace(/^\/home\/[^/]+/, "~") : ""]
            .filter(function(part) { return part !== "" }).join("  ·  ")
          color: view.alpha(view.fg, 0.6)
          font.family: view.sans
          font.pixelSize: view.capFs + view.px(2)
        }
        Rectangle { width: parent.width; height: 1; color: view.line }
        Repeater {
          model: view.actions(view.current)
          KeyCap {
            required property var modelData
            keys: modelData[0]
            says: modelData[1]
            size: view.capFs + view.px(2)
          }
        }
      }
    }

    // The footer's key caps.
    Rectangle { x: view.margin; y: view.footY - view.px(14); width: view.width - 2 * view.margin; height: 1; color: view.line }
    // The card's footer keys (Menu.footerKeys), or its words when the
    // moment has no keys (a hint, a form, an answer).
    Row {
      id: footKeys
      readonly property var keys: view.menu.footerKeys()
      visible: footKeys.keys.length > 0
      anchors.horizontalCenter: parent.horizontalCenter
      y: view.footY
      spacing: view.px(26)
      Repeater {
        model: footKeys.keys
        KeyCap {
          required property var modelData
          keys: modelData[0]
          says: modelData[1]
        }
      }
    }
    Text {
      visible: !footKeys.visible
      anchors.horizontalCenter: parent.horizontalCenter
      y: view.footY
      textFormat: Text.PlainText
      text: view.menu.positionHint || view.menu.footerHints()
      color: view.alpha(view.fg, 0.6)
      font.family: view.sans
      font.pixelSize: view.capFs
    }

    // The Apps grid, in the list's place; the pane still shows the app.
    AppGrid {
      id: appGrid
      visible: view.gridShown
      menu: view.menu
      x: view.margin
      y: view.bodyY
      width: Math.max(cellWidth, Math.floor(view.listW / cellWidth) * cellWidth)
      height: view.bodyH
      model: view.gridShown ? view.model : null
      currentIndex: view.gridShown ? view.selected : -1
      onCurrentIndexChanged: if (currentIndex >= 0) positionViewAtIndex(currentIndex, GridView.Contain)
    }

    // Ctrl+?: every key, the card's sheet across the list and the pane.
    Loader {
      active: view.sheet
      x: view.margin
      y: view.bodyY
      width: view.width - 2 * view.margin
      height: view.bodyH
      sourceComponent: KeySheetPanel { menu: view.menu }
    }
  }
}
