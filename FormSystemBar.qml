import QtQuick
import qs.Commons
import qs.Commons as Commons

// System's categories for the forms' views (FormView): a row of words that wraps,
// the open category marked. System is two panes in the menu (categories, and
// the open category's entries); a view shows the entries as its usual list
// and this row as the other pane. While the categories have the keyboard
// (Up/Down move between them, Right/Enter opens one) the open one is drawn
// as a filled chip; once its entries have the keyboard, as an underline.
// Each view styles it to match: colours, font, size and case.
Flow {
  id: bar
  required property var menu
  property color foreground: "white"
  property color accent: Commons.Color.accent
  property color ink: "black"
  property string fontFamily: bar.menu.fontFamily
  property int fontSize: bar.menu.scaledFont(Style.font.caption)
  property bool upper: false
  property bool mono: false

  readonly property bool shown: bar.menu.systemTwoPane
  readonly property bool leftPane: bar.shown && bar.menu.systemPane === "left"
  readonly property var path: bar.shown && bar.menu.activeMenu !== "root" ? String(bar.menu.pathFor(bar.menu.activeMenu)) : ""

  visible: bar.shown
  height: bar.shown ? implicitHeight : 0
  spacing: Style.space(6)

  Repeater {
    model: bar.shown ? bar.menu.systemCategories : []
    Rectangle {
      id: chip
      required property var modelData
      required property int index
      readonly property bool open: chip.index === bar.menu.systemCategoryIndex
      readonly property bool focused: chip.open && bar.leftPane
      width: word.implicitWidth + Style.space(14)
      height: word.implicitHeight + Style.space(6)
      radius: height / 2
      color: chip.focused ? bar.accent : "transparent"
      border.width: chip.open && !chip.focused ? 1 : 0
      border.color: Qt.rgba(bar.accent.r, bar.accent.g, bar.accent.b, 0.7)
      Behavior on color { ColorAnimation { duration: 120 } }
      Text {
        id: word
        anchors.centerIn: parent
        textFormat: Text.PlainText
        text: bar.upper ? String(chip.modelData.label).toUpperCase() : chip.modelData.label
        color: chip.focused ? bar.ink : (chip.open ? bar.foreground : Qt.rgba(bar.foreground.r, bar.foreground.g, bar.foreground.b, 0.62))
        font.family: bar.mono ? "JetBrainsMono Nerd Font" : bar.fontFamily
        font.letterSpacing: bar.upper ? 1 : 0
        font.pixelSize: bar.fontSize
      }
      MouseArea {
        anchors.fill: parent
        cursorShape: Qt.PointingHandCursor
        onClicked: chip.open ? bar.menu.activateSystemCategory() : bar.menu.selectSystemCategory(chip.index)
      }
    }
  }
  // Inside a category: where you are, after the chips.
  Text {
    visible: bar.path !== "" && bar.path.indexOf("›") >= 0
    height: implicitHeight + Style.space(6)
    verticalAlignment: Text.AlignVCenter
    textFormat: Text.PlainText
    text: bar.path
    color: Qt.rgba(bar.foreground.r, bar.foreground.g, bar.foreground.b, 0.62)
    font.family: bar.fontFamily
    font.pixelSize: bar.fontSize
  }
}
