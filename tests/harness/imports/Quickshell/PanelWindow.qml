import QtQuick
import QtQuick.Window
import Quickshell
// Stub: a plain window the size of the monitor it is on. Like a layer
// window, it lands on the focused monitor unless `screen` is set; without
// monitors in the fixture it is the VM's logical screen size.
Window {
  id: win
  property PanelAnchors anchors: PanelAnchors {}
  property int exclusionMode: 0
  property var mask: null
  property var screen: Quickshell.focusedScreen
  // The menu sizes its kept-alive window through these; offscreen it stays
  // at screen size.
  property real implicitWidth: 0
  property real implicitHeight: 0
  width: win.screen ? win.screen.width : 1440
  height: win.screen ? win.screen.height : 900

  // As in Quickshell, the content item is an ordinary item inside the
  // window, not the window's root item: the menu hides and shows it, and a
  // QQuickWindow's own root item never becomes visible again once hidden
  // (it has no parent to be visible in), which left every offscreen grab
  // empty.
  property Item contentItem: content
  default property alias contentData: content.data
  Item {
    id: content
    width: win.width
    height: win.height
  }
}
