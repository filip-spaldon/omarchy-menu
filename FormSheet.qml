import QtQuick
import qs.Commons
import qs.Commons as Commons
import "KeySheet.js" as KeySheet

// The "?" key sheet (Ctrl+?) for the forms' views (Looks.js FORM_VIEWS):
// every group of the key sheet (KeySheet.sheetFor), flowed into `columns` columns, in the
// view's own type. A group's title in the view's caption style; each key,
// and what it does dimmed beside it. The card draws KeySheetPanel; the
// full-screen looks their own (AxisView, KonstruktView).
Item {
  id: sheet
  objectName: "formSheet"
  required property var menu
  property int columns: 2
  property color ink: sheet.menu.foreground
  property color accent: Commons.Color.accent
  property string titleFont: sheet.menu.fontFamily
  property string keyFont: sheet.menu.fontFamily
  property string doesFont: sheet.menu.fontFamily
  property int fontSize: sheet.menu.scaledFont(Style.font.bodySmall)
  property int titleSize: sheet.menu.scaledFont(Style.font.caption)
  // "upper", "lower" or "" (as written), for the titles and for the keys.
  property string titleCase: "upper"
  property string keyCase: ""
  property real titleSpacing: Style.space(2)
  // How wide the key column of a group is, as a share of the group.
  property real keyShare: 0.36
  // A tick before each title, in the accent (a view's own mark), or none.
  property string titleMark: ""
  // Which groups this sheet shows, by their place in the key sheet (all by
  // default): a view can split the groups over two sheets.
  property var pick: null
  property int gap: Style.space(22)
  property real lineFactor: 1.65
  readonly property int lineH: Math.round(sheet.fontSize * sheet.lineFactor)
  // A narrow sheet wraps a long key or meaning onto a second line rather
  // than cutting it short.
  property bool wrap: false

  function cased(s, how) { return how === "upper" ? String(s).toUpperCase() : how === "lower" ? String(s).toLowerCase() : String(s) }

  implicitHeight: flow.implicitHeight

  Flow {
    id: flow
    width: sheet.width
    spacing: sheet.gap
    Repeater {
      model: KeySheet.sheetFor({ appCategories: sheet.menu.appCategories }, sheet.menu.strings)
        .filter(function(group, index) { return !sheet.pick || sheet.pick(index) })
      Column {
        id: group
        required property var modelData
        width: Math.floor((sheet.width - (sheet.columns - 1) * sheet.gap) / Math.max(1, sheet.columns))
        Item {
          width: group.width
          height: sheet.lineH
          Text {
            id: mark
            visible: sheet.titleMark !== ""
            anchors.verticalCenter: parent.verticalCenter
            textFormat: Text.PlainText
            text: sheet.titleMark
            color: sheet.accent
            font.family: sheet.titleFont
            font.pixelSize: sheet.titleSize
          }
          Text {
            x: mark.visible ? mark.implicitWidth + Style.space(8) : 0
            anchors.verticalCenter: parent.verticalCenter
            width: group.width - x
            elide: Text.ElideRight
            textFormat: Text.PlainText
            text: sheet.cased(group.modelData.title, sheet.titleCase)
            color: sheet.ink
            opacity: 0.5
            font.family: sheet.titleFont
            font.pixelSize: sheet.titleSize
            font.letterSpacing: sheet.titleSpacing
          }
        }
        Repeater {
          model: group.modelData.keys
          Item {
            id: key
            required property var modelData
            width: group.width
            height: sheet.wrap ? Math.max(sheet.lineH, Math.max(keyText.implicitHeight, doesText.implicitHeight) + Math.round(sheet.lineH - sheet.fontSize * 1.2))
              : sheet.lineH
            Text {
              id: keyText
              width: Math.round(group.width * sheet.keyShare)
              y: sheet.wrap ? Math.round((sheet.lineH - sheet.fontSize * 1.2) / 2) : (parent.height - height) / 2
              wrapMode: sheet.wrap ? Text.Wrap : Text.NoWrap
              elide: sheet.wrap ? Text.ElideNone : Text.ElideRight
              textFormat: Text.PlainText
              // Wrapping, a key combination stays whole: lines break only
              // between the alternatives ("alt L / alt shift L").
              text: sheet.wrap ? sheet.cased(key.modelData[0], sheet.keyCase).split(" / ").map(function(k) { return k.replace(/ /g, "\u00a0") }).join(" / ")
                : sheet.cased(key.modelData[0], sheet.keyCase)
              color: sheet.ink
              font.family: sheet.keyFont
              font.pixelSize: sheet.fontSize
            }
            Text {
              id: doesText
              x: keyText.width + Style.space(8)
              width: group.width - x
              y: keyText.y
              wrapMode: sheet.wrap ? Text.Wrap : Text.NoWrap
              elide: sheet.wrap ? Text.ElideNone : Text.ElideRight
              textFormat: Text.PlainText
              text: key.modelData[1]
              color: sheet.ink
              opacity: 0.6
              font.family: sheet.doesFont
              font.pixelSize: sheet.fontSize
            }
          }
        }
      }
    }
  }
}
