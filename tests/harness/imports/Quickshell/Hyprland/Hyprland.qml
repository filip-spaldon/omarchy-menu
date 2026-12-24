pragma Singleton
import QtQuick
import Quickshell
QtObject {
  signal rawEvent(var event)
  property var toplevels: ({ values: [] })
  property var workspaces: ({ values: [] })
  property var focusedMonitor: Quickshell.focusedScreen
  property var dispatched: []
  function dispatch(s) { dispatched = dispatched.concat([s]) }
  function refreshToplevels() {}
  function refreshWorkspaces() {}
}
