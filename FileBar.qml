import QtQuick
import qs.Commons
import qs.Commons as Commons
import "FileSearch.js" as FileSearch
import "Clipboard.js" as Clipboard

// Files and Folders: the type chips (Ctrl+F), where to look when there are
// search roots (Ctrl+R) and the sort with its count (Ctrl+S, Ctrl+L). The
// card draws it under the tabs; the full-screen looks draw it in their own
// type and case, so every look shows which filter, scope and sort is on.
// On the Clipboard tab it is the clipboard type filter (Ctrl+F) alone, and on
// Apps, with state.json "appCategories" on, the category filter (Ctrl+F,
// AppCategories.js) alone.
Item {
  id: bar
  required property var menu
  property color ink: bar.menu.foreground
  property string chipStyle: bar.menu.filterTabStyle
  property string chipCase: bar.menu.tabCase
  property int fontSize: bar.menu.scaledFont(Style.font.caption)
  property bool quiet: bar.menu.quietMeta
  // The scope row keeps plain chips on the card; a view can match its chips.
  // The scope row follows the type row, so it matches the look too.
  property string scopeStyle: bar.chipStyle
  property string scopeCase: bar.chipCase
  readonly property var files: bar.menu.fileSearch
  readonly property var clip: bar.menu.clipboardSearch
  readonly property bool clipboard: bar.menu.clipboardBarShown
  readonly property bool apps: bar.menu.appCategoryBarShown

  visible: bar.menu.fileBarShown || bar.clipboard || bar.apps
  height: visible ? chips.implicitHeight + (scope.visible ? Style.space(6) + scope.implicitHeight : 0) : 0

  TabBar {
    id: chips
    anchors.left: parent.left
    width: parent.width - (sortLabel.visible ? sortLabel.implicitWidth + Style.space(12) : 0)
    // Each chip's label in the display language, from its id; relabelled on a
    // language switch with the rest of the card.
    tabs: (bar.apps ? bar.menu.appCategoryChoices
                    : bar.clipboard ? Clipboard.FILTERS : FileSearch.filtersFor(bar.menu.activeTab))
      .map(function(f) {
        var prefix = bar.apps ? "categories." : bar.clipboard ? "clipboardFilters." : "fileFilters."
        return { id: f.id, label: bar.menu.tr(prefix + f.id), icon: "" }
      })
    activeTab: bar.apps ? bar.menu.appCategory
      : bar.clipboard ? bar.clip.filter.id : bar.files.fileFilterFor(bar.menu.activeTab).id
    fontFamily: bar.menu.fontFamily
    foreground: bar.ink
    accent: Commons.Color.accent
    fontSize: bar.fontSize
    anim: bar.menu.tabAnim
    tabStyle: bar.chipStyle
    tabCase: bar.chipCase
    background: bar.menu.background
    onTabClicked: function(id) {
      if (bar.apps) bar.menu.setAppCategory(id)
      else if (bar.clipboard) bar.clip.setFilter(id)
      else bar.files.setFileFilter(id)
      bar.menu.refocus()
    }
  }

  // Where to look: everywhere, $HOME only, or one search root (Ctrl+R).
  // Only there when a root is.
  TabBar {
    id: scope
    visible: !bar.clipboard && !bar.apps && bar.files.hasRoots
    anchors.left: parent.left
    anchors.top: chips.bottom
    anchors.topMargin: Style.space(6)
    width: parent.width
    tabs: bar.files.scopeChoices
    activeTab: bar.files.currentScope()
    fontFamily: bar.menu.fontFamily
    foreground: bar.ink
    accent: Commons.Color.accent
    fontSize: bar.fontSize
    tabStyle: bar.scopeStyle
    tabCase: bar.scopeCase
    background: bar.menu.background
    onTabClicked: function(id) {
      bar.files.setRootScope(id)
      bar.menu.refocus()
    }
  }

  Text {
    id: sortLabel
    visible: !bar.clipboard && !bar.apps
    textFormat: Text.PlainText
    anchors.right: parent.right
    anchors.top: parent.top
    // A quiet look keeps only the sort, without icon or counter.
    readonly property var sort: FileSearch.sortMode(bar.files.fileSortMode)
    readonly property string sortName: bar.menu.tr("sort." + sort.id)
    text: bar.quiet
      ? (bar.files.fileSearching ? bar.menu.tr("files.searching") : sortName.toLowerCase())
      : (bar.files.fileSearching ? bar.menu.tr("files.searching") + " · " : "") + sort.icon + " " + sortName
        + " · " + I18n.formatNumber(bar.menu.resultCount) + "/" + I18n.formatNumber(bar.files.fileDisplayLimit)
    color: bar.ink
    opacity: 0.5
    font.family: bar.menu.fontFamily
    font.pixelSize: bar.fontSize
  }
}
