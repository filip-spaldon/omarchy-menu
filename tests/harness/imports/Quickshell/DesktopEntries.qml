pragma Singleton
import QtQuick
QtObject {
  id: entries
  property QtObject applications: QtObject { property var values: typeof harnessFixtures === "string" ? JSON.parse(harnessFixtures).apps : [] }
  // As Quickshell does for a window class: the entry whose id is the class,
  // whatever the capitals ("Alacritty" is alacritty.desktop).
  function heuristicLookup(key) {
    var wanted = String(key || "").toLowerCase()
    var all = entries.applications.values || []
    for (var i = 0; i < all.length; i++) if (String(all[i].id || "").toLowerCase() === wanted) return all[i]
    return null
  }
}
