import QtQuick
// Stub: a file's text comes from the fixture's "texts" (path -> content);
// any other file does not exist. Loaded a turn after the path is set, as a
// read would be.
QtObject {
  id: view
  property string path: ""
  property bool preload: false
  property bool watchChanges: false
  property bool printErrors: true
  property bool blockLoading: false
  property bool blockAllReads: false
  readonly property var texts: typeof harnessFixtures === "string" ? (JSON.parse(harnessFixtures).texts || ({})) : ({})
  property string content: ""
  signal fileChanged()
  signal loaded()
  signal loadFailed(int error)
  function text() { return view.content }
  function reload() { view.read() }
  function setText(t) {}
  function read() {
    if (view.path !== "" && view.texts[view.path] !== undefined) {
      view.content = String(view.texts[view.path])
      view.loaded()
    } else if (view.path !== "") {
      view.content = ""
      view.loadFailed(2)
    }
  }
  onPathChanged: Qt.callLater(view.read)
}
