pragma Singleton
import QtQuick
// Stub: environment and monitors from the harness, nothing is ever launched.
QtObject {
  property var fixtures: typeof harnessFixtures === "string" ? JSON.parse(harnessFixtures) : ({})
  property var envMap: fixtures.env || ({})
  property var launched: []
  // The fixture's monitors ({ name, x, y, width, height, scale }), as the
  // screens Quickshell would list; `focusedScreen` is the one a new layer
  // window lands on.
  property var screens: fixtures.monitors || []
  property int focusedIndex: fixtures.focusedMonitor || 0
  readonly property var focusedScreen: screens.length > 0 ? screens[Math.min(focusedIndex, screens.length - 1)] : null
  function env(name) { return envMap[name] !== undefined ? envMap[name] : "" }
  function execDetached(argv) { launched = launched.concat([argv]) }
  function iconPath(name, check) { return "" }
}
