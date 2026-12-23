import QtQuick
import Quickshell
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Windows.js" as Windows
import "Clipboard.js" as Clipboard
import "SystemShortcuts.js" as SystemShortcuts
import "AllTiles.js" as AllTiles

// One row of the result list: icon or app icon, label, detail line,
// right-hand text (a file's mtime) and a chevron for submenus. Roles come
// from the menu's row model; pointer handling goes back to the menu.
BorderSurface {
  id: row
  required property var menu

  required property int index
  required property string itemId
  required property string kind
  required property string icon
  required property string iconFont
  required property string appIcon
  required property string appId
  required property string label
  required property string target
  required property string detail
  required property string path
  // A clipboard image's file, already checked by ClipboardController
  // (inside Omarchy's image folder, a regular file under the size cap); ""
  // on every other row.
  required property string imagePath
  // A clipboard colour's swatch, Qt "#AARRGGBB" built by Clipboard.colorSwatch
  // from parsed numbers; "" on every other row.
  required property string swatch
  required property string action
  required property int childCount
  required property string trailText
  required property string section
  // Installed software and `disabled:` guards: listed, dimmed, never picked.
  required property bool disabled

  // An app of All's Apps section shown as a tile (AllTiles.js): the strip's
  // first row draws the whole strip, the rest take no room. The row's own
  // content and highlight stay hidden; each tile has its own.
  readonly property var tileInfo: row.menu.allTileAt(row.index, row.menu.layoutSerial)
  readonly property bool tiled: row.tileInfo !== null
  // The Apps tab's pinned strip (AllTiles.layout's block): its lead draws
  // every line of it, inset by the padding inside its outline.
  readonly property bool pinnedStrip: row.tiled && row.tileInfo.lines !== undefined
  readonly property real stripPad: row.pinnedStrip ? row.menu.pinnedStripPad : 0

  readonly property bool hasCursor: row.menu.cursorActive && row.index === row.menu.selectedIndex && row.kind !== "example"
    && (!row.menu.systemTwoPane || row.menu.systemPane === "right") && !row.tiled
  // Window rows borrow their application's icon when a desktop entry
  // matches the window class, and fall back to a glyph when none does.
  readonly property bool isApp: !row.tiled && (row.kind === "app" || (row.kind === "window" && row.appIcon.length > 0))
  readonly property bool hasIcon: !row.tiled && (row.icon.length > 0 || row.isApp)
  readonly property bool showsThumb: !row.tiled && row.imagePath.length > 0
  // Checked again here: only the exact shape colorSwatch writes reaches color.
  readonly property bool showsSwatch: !row.tiled && !row.showsThumb && Clipboard.isSwatch(row.swatch)
  // Open windows of an application row, for the running marker.
  readonly property int windowCount: row.kind === "app" && !row.tiled ? row.menu.appWindowCount(row.appId) : 0
  readonly property string trailShown: row.tiled ? "" : row.trailText.length > 0 ? row.trailText : Windows.runningLabel(row.windowCount, row.menu.strings)
  readonly property string shortcutHint: !row.tiled && !row.disabled
    ? row.menu.systemShortcutHint(row.itemId, row.kind, row.action) : ""

  // The row's place among those on screen, 1-9: holding Alt shows it, and
  // Alt+n opens the row.
  readonly property int ordinal: row.index - row.menu.firstVisibleRow + 1
  readonly property bool numbered: row.menu.altHeld && row.menu.numbersOnRows && row.kind !== "example"
    && row.ordinal >= 1 && row.ordinal <= 9
  // Where the label's middle sits, for the number and the actions.
  readonly property real labelCenterY: contentColumn.y + labelLine.y + labelText.y + labelText.height / 2
  // The selected row's actions and their keys, where the date was.
  readonly property var actions: !row.hasCursor ? []
    : (row.kind === "file" || row.kind === "folder" ? [["↵", row.menu.tr("keys.open")], ["alt ↵", row.menu.tr("keys.folder")], ["^C", row.menu.tr("keys.path")]]
    : row.kind === "app" ? [["↵", row.menu.tr("keys.open")], ["shift ↵", row.menu.tr("keys.newWindow")]]
    : row.kind === "window" ? [["↵", row.menu.tr("keys.goTo")]] : [])
  // The label with the query's match in the accent colour, or "" to keep
  // plain text (Menu.qml, markRow).
  required property string marked

  // The selection marker follows the row with the cursor (Menu.qml).
  onHasCursorChanged: if (row.hasCursor) row.menu.cursorRow = row
  Component.onCompleted: if (row.hasCursor) row.menu.cursorRow = row

  // Command examples are a read-only hint.
  opacity: row.disabled ? 0.4 : (row.kind === "example" ? 0.7 : 1)
  width: ListView.view.width
  height: row.tiled ? row.menu.allTileRowHeight(row.index) : row.menu.rowHeightForDetail(row.detail, row.kind, row.imagePath)
  radius: row.menu.rowRadius
  // The selection is drawn by the list (Menu.qml, selMarker), gliding
  // between rows; the rows themselves stay unfilled.
  color: "transparent"
  borderSpec: Border.none()

  Rectangle {
    visible: false
    width: Style.space(4)
    height: parent.height - Style.space(18)
    radius: Math.min(row.menu.cornerRadius, Style.space(4))
    color: row.menu.selectedBackground
    anchors.left: parent.left
    anchors.leftMargin: row.menu.rowReservedBorderLeft + Style.space(8)
    anchors.verticalCenter: parent.verticalCenter
  }

  // With Alt held: the row's number, as a keycap, over its icon. Loaded
  // only then: every row is rebuilt on each keystroke, so what a row does
  // not show should cost it nothing.
  Loader {
    active: row.numbered
    z: 2
    // The same number as the tabs' Ctrl+1…9 (NumberCap), on the icon's
    // top left corner.
    x: row.menu.rowReservedBorderLeft + Style.space(8) + (row.menu.iconSlotWidth - row.menu.scaledFont(Style.font.iconLarge)) / 2
      - Math.round(width * 0.3)
    y: Math.round(row.labelCenterY - row.menu.scaledFont(Style.font.iconLarge) / 2 - height * 0.4)
    sourceComponent: NumberCap {
      number: String(row.ordinal)
      fontSize: row.menu.scaledFont(Style.font.body)
      fontFamily: row.menu.fontFamily
      bare: row.menu.numbersBare
      ink: row.menu.foreground
      paper: row.menu.background
    }
  }

  Text {
    id: iconText
    textFormat: Text.PlainText
    visible: row.hasIcon && !row.isApp && !row.showsThumb
    // Keeps its place (the label lines up after it) under a colour swatch.
    opacity: row.showsSwatch ? 0 : 1
    text: row.icon
    color: row.menu.foreground
    font.family: row.iconFont.length > 0 ? row.iconFont : row.menu.fontFamily
    font.pixelSize: row.menu.scaledFont(row.kind === "example" ? Style.font.icon : Style.font.iconLarge)
    width: row.menu.iconSlotWidth
    horizontalAlignment: Text.AlignHCenter
    verticalAlignment: Text.AlignVCenter
    anchors.left: parent.left
    anchors.leftMargin: row.menu.rowReservedBorderLeft + Style.space(8)
    y: contentColumn.y + labelLine.y + labelText.y + (labelText.height - height) / 2
  }

  Image {
    id: appIconImage
    visible: row.isApp
    width: row.menu.scaledFont(Style.font.iconLarge)
    height: row.menu.scaledFont(Style.font.iconLarge)
    fillMode: Image.PreserveAspectFit
    // Decode at physical pixels — a logical-size decode leaves
    // PNG icons upscaled and blurry on HiDPI displays.
    sourceSize.width: width * Screen.devicePixelRatio
    sourceSize.height: height * Screen.devicePixelRatio
    source: row.isApp ? row.menu.appIconSource(row.appIcon) : ""
    asynchronous: true
    anchors.left: parent.left
    anchors.leftMargin: row.menu.rowReservedBorderLeft + Style.space(8) + (row.menu.iconSlotWidth - width) / 2
    y: contentColumn.y + labelLine.y + labelText.y + (labelText.height - height) / 2
  }

  // The picture in place of the icon, decoded small and off the UI thread,
  // from imagePath: Omni's private reference to a checked file
  // (Clipboard.imageFiles), never a path from the history.
  // Until it is ready, or if it cannot be read, the image glyph stands in.
  Item {
    id: thumbBox
    visible: row.showsThumb
    height: row.showsThumb ? row.height - Style.space(12) : 0
    width: row.showsThumb ? Math.round(height * 1.6) : 0
    anchors.left: parent.left
    anchors.leftMargin: row.menu.rowReservedBorderLeft + Style.space(8)
    anchors.verticalCenter: parent.verticalCenter

    Image {
      id: thumb
      anchors.fill: parent
      source: row.showsThumb ? Clipboard.imageSource(row.imagePath) : ""
      asynchronous: true
      cache: false
      autoTransform: true
      smooth: true
      fillMode: Image.PreserveAspectFit
      // Physical pixels, capped: a huge picture is decoded no larger than this.
      sourceSize.width: Math.min(256, Math.ceil(thumbBox.width * Screen.devicePixelRatio))
      sourceSize.height: Math.min(256, Math.ceil(thumbBox.height * Screen.devicePixelRatio))
    }

    Text {
      textFormat: Text.PlainText
      visible: thumb.status !== Image.Ready
      text: row.icon
      color: row.hasCursor ? row.menu.selectedText : row.menu.foreground
      font.family: row.iconFont.length > 0 ? row.iconFont : row.menu.fontFamily
      font.pixelSize: row.menu.scaledFont(Style.font.iconLarge)
      anchors.centerIn: parent
    }
  }

  // A colour entry shows the colour itself in the icon's place, outlined so
  // a transparent one is still visible.
  Rectangle {
    visible: row.showsSwatch
    width: row.menu.scaledFont(Style.font.iconLarge)
    height: width
    radius: Math.min(row.menu.cornerRadius, Style.space(4))
    color: row.showsSwatch ? row.swatch : "transparent"
    border.width: 1
    border.color: row.hasCursor ? row.menu.selectedText : row.menu.foreground
    anchors.horizontalCenter: iconText.horizontalCenter
    anchors.verticalCenter: iconText.verticalCenter
  }

  PinBadge {
    visible: row.isApp && row.kind === "app" && row.section !== row.menu.pinnedSection && row.menu.isAppPinned(row.appId)
    sizeScale: row.menu.menuFontScale
    fontFamily: row.menu.fontFamily
    ring: row.hasCursor ? row.menu.selectedBackground : row.menu.background
    x: appIconImage.x - width * 0.4
    y: appIconImage.y - height * 0.4
  }

  RunningBadge {
    count: row.windowCount
    sizeScale: row.menu.menuFontScale
    ring: row.hasCursor ? row.menu.selectedBackground : row.menu.background
    x: appIconImage.x + appIconImage.width - width * 0.6
    y: appIconImage.y + appIconImage.height - height * 0.6
  }

  Column {
    id: contentColumn
    visible: !row.tiled
    anchors.left: row.showsThumb ? thumbBox.right : row.hasIcon ? iconText.right : parent.left
    anchors.leftMargin: row.showsThumb ? Style.space(10) : row.hasIcon ? Style.space(6) : row.menu.rowReservedBorderLeft + Style.space(18)
    anchors.right: actionRow.visible ? actionRow.left : (trailLabel.visible ? trailLabel.left : trail.left)
    anchors.rightMargin: Style.space(6)
    anchors.verticalCenter: parent.verticalCenter
    spacing: Style.space(3)

    Item {
      id: labelLine
      width: parent.width
      implicitHeight: Math.max(labelText.implicitHeight, hintText.visible ? hintText.implicitHeight : 0)
      readonly property real gap: Style.space(8)
      // Classic shows the hint as footer keycaps (KeyCap); the other looks
      // as text in their own type.
      readonly property bool caps: row.menu.shortcutCaps && row.shortcutHint.length > 0
      readonly property real hintWidth: labelLine.caps ? hintCap.width : hintText.width

      Text {
        id: labelText
        // Marked for a change of form (FormMotion): the row flies to its place.
        objectName: "formRow:" + row.index
        readonly property string formText: row.label
        textFormat: row.marked ? Text.StyledText : Text.PlainText
        width: hintText.visible ? Math.max(0, parent.width - labelLine.hintWidth - labelLine.gap) : parent.width
        anchors.verticalCenter: parent.verticalCenter
        text: row.marked || row.label
        color: row.hasCursor ? row.menu.selectionText : row.menu.foreground
        font.family: row.menu.fontFamily
        font.pixelSize: row.menu.scaledFont(row.kind === "example" ? Style.font.body : Style.font.heading)
        font.weight: Font.Medium
        elide: Text.ElideRight
      }

      Text {
        id: hintText
        textFormat: Text.PlainText
        visible: text.length > 0 && labelLine.hintWidth + labelLine.gap <= parent.width * 0.6
        opacity: labelLine.caps ? 0 : (row.menu.shortcutAccent ? 0.8 : 0.4)
        width: implicitWidth
        anchors.right: parent.right
        // Axis draws its line through the label's middle: the hint sits
        // above it there instead of across it.
        anchors.baseline: row.menu.shortcutAbove ? undefined : labelText.baseline
        anchors.bottom: row.menu.shortcutAbove ? labelText.verticalCenter : undefined
        anchors.bottomMargin: row.menu.shortcutAbove ? Style.space(3) : 0
        // In the look's type (Menu.shortcutCase / Spacing / Accent): Axis's
        // spaced capitals, Konstrukt's spaced lowercase readout.
        text: row.menu.shortcutCase === "upper" ? row.shortcutHint.toUpperCase()
          : row.menu.shortcutCase === "lower" ? row.shortcutHint.toLowerCase() : row.shortcutHint
        color: row.hasCursor ? row.menu.selectionText : (row.menu.shortcutAccent ? Commons.Color.accent : row.menu.foreground)
        font.family: row.menu.fontFamily
        font.pixelSize: row.menu.scaledFont(Style.font.caption)
        font.letterSpacing: row.menu.shortcutSpacing
      }

      KeyCap {
        id: hintCap
        visible: labelLine.caps && hintText.visible
        anchors.right: parent.right
        anchors.verticalCenter: labelText.verticalCenter
        text: SystemShortcuts.capLabel(row.shortcutHint)
        fontSize: row.menu.scaledFont(Style.font.caption)
        fontFamily: row.menu.fontFamily
        ink: row.hasCursor ? row.menu.selectionText : row.menu.foreground
      }
    }

    Text {
      textFormat: Text.PlainText
      width: parent.width
      text: row.detail
      visible: row.menu.showsDetail(row.kind, row.detail)
      color: row.menu.foreground
      opacity: 0.52
      font.family: row.menu.fontFamily
      font.pixelSize: row.menu.scaledFont(row.kind === "example" ? Style.font.caption : Style.font.bodySmall)
      elide: Text.ElideRight
    }
  }

  // The selected row's actions, as keycaps; they take the date's place.
  // Loaded on the selected row only.
  Loader {
    id: actionRow
    active: row.actions.length > 0
    visible: active
    anchors.right: trail.left
    anchors.rightMargin: Style.space(6)
    y: Math.round(row.labelCenterY - height / 2)
    sourceComponent: Row {
      spacing: Style.space(10)

      Repeater {
        model: row.actions
        Row {
          required property var modelData
          spacing: Style.space(4)
          Rectangle {
            width: capText.implicitWidth + Style.space(8)
            height: capText.implicitHeight + Style.space(2)
            radius: Style.space(3)
            color: "transparent"
            border.width: 1
            border.color: Util.alpha(row.menu.foreground, 0.32)
            anchors.verticalCenter: parent.verticalCenter
            Text {
              id: capText
              anchors.centerIn: parent
              textFormat: Text.PlainText
              text: modelData[0]
              color: row.menu.foreground
              opacity: 0.85
              font.family: row.menu.fontFamily
              font.pixelSize: row.menu.scaledFont(Style.font.caption)
            }
          }
          Text {
            textFormat: Text.PlainText
            text: modelData[1]
            color: row.menu.foreground
            opacity: 0.7
            font.family: row.menu.fontFamily
            font.pixelSize: row.menu.scaledFont(Style.font.caption)
            anchors.verticalCenter: parent.verticalCenter
          }
        }
      }
    }
  }

  Text {
    id: trailLabel
    textFormat: Text.PlainText
    visible: row.trailShown.length > 0 && !actionRow.visible
    text: row.trailShown
    color: row.menu.foreground
    opacity: 0.45
    font.family: row.menu.fontFamily
    font.pixelSize: row.menu.scaledFont(Style.font.bodySmall)
    anchors.right: trail.left
    anchors.rightMargin: Style.space(6)
    anchors.verticalCenter: parent.verticalCenter
  }

  Row {
    id: trail
    visible: !row.tiled
    width: Style.space(14)
    anchors.right: parent.right
    anchors.rightMargin: row.menu.rowReservedBorderRight + Style.space(8)
    y: contentColumn.y + labelLine.y + labelText.y + (labelText.height - height) / 2
    spacing: 0

    Text {
      textFormat: Text.PlainText
      visible: false
      text: row.childCount
      color: row.menu.foreground
      opacity: 0.45
      font.family: row.menu.fontFamily
      font.pixelSize: row.menu.scaledFont(Style.font.body)
      anchors.verticalCenter: parent.verticalCenter
    }

    Text {
      textFormat: Text.PlainText
      text: row.kind === "menu" || row.kind === "link" ? "›" : ""
      color: row.menu.foreground
      opacity: row.kind === "menu" || row.kind === "link" ? 0.36 : 0
      font.family: row.menu.fontFamily
      font.pixelSize: row.menu.scaledFont(Style.font.heading)
      font.weight: Font.Normal
      anchors.verticalCenter: parent.verticalCenter
    }
  }

  // The strip: up to `columns` tiles across the row's width, the whole tile
  // height tall (the row itself is shorter on purpose; see
  // AllTiles.stripHeight). Only a lead carries tiles. The pinned strip
  // brings its tint and outline (TileStrip.qml).
  TileStrip {
    visible: row.tiled
    menu: row.menu
    info: row.tiled ? row.tileInfo : null
    pad: row.stripPad
    inPinnedStrip: row.pinnedStrip
    width: row.width
    height: row.pinnedStrip ? AllTiles.drawnHeight(row.tileInfo, row.menu.allTileHeight, row.stripPad) : row.menu.allTileHeight
  }

  MouseArea {
    id: mouseArea
    enabled: !row.tiled
    anchors.fill: parent
    hoverEnabled: true
    cursorShape: row.disabled ? Qt.ArrowCursor : Qt.PointingHandCursor
    onEntered: row.menu.selectFromPointer(row.index, row, {
      x: mouseArea.mouseX,
      y: mouseArea.mouseY
    })
    onPositionChanged: function(mouse) {
      row.menu.selectFromPointer(row.index, row, mouse)
    }
    onClicked: {
      if (row.disabled) return
      row.menu.cursorActive = true
      row.menu.selectedIndex = row.index
      row.menu.activateIndex(row.index, true)
    }
  }
}
