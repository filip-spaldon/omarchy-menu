// --- Untrusted text ----------------------------------------------------------
// Every string a row shows was written by someone else: the Name out of a
// .desktop file, a process name out of ps, a label from the user's JSONC, a
// currency code off the wire, whatever was on the clipboard. A row is one line
// of a narrow card, so control characters, bidi overrides and line separators
// have nothing to do there and plenty to do against whoever is reading -- a
// right-to-left override rewrites what the rest of the line appears to say.
// Strip them, and cap the length so no single row can make the list expensive
// to lay out.
//
// The other half of this lives in the QML: every Text that shows one of these
// sets `textFormat: Text.PlainText`, because AutoText would otherwise sniff a
// string like `<img src=http://...>` as markup and go and fetch it.

var TEXT_CEILING = 512
var ICON_CEILING = 16

// C0 and C1, the bidi marks, overrides and isolates, the two line separators,
// and the byte-order mark. Zero-width joiners are left alone: they hold emoji
// sequences together, and an application named in emoji is a real application.
var TEXT_CONTROLS = /[\u0000-\u001f\u007f-\u009f\u200e-\u200f\u2028-\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g

function sanitizeText(value, ceiling) {
  var text = String(value === undefined || value === null ? "" : value)
  var limit = ceiling > 0 ? ceiling : TEXT_CEILING
  if (text.length > limit) text = text.slice(0, limit)
  return text.replace(TEXT_CONTROLS, " ")
}

// The last gate before a row reaches the ListView, applied to every row
// whatever built it, so a row builder added later cannot forget it.
function sanitizeRow(row) {
  if (!row) return row
  row.label = sanitizeText(row.label)
  row.detail = sanitizeText(row.detail)
  row.path = sanitizeText(row.path)
  row.icon = sanitizeText(row.icon, ICON_CEILING)
  row.iconFont = sanitizeText(row.iconFont, ICON_CEILING * 4)
  return row
}

// --- In-place list sync -------------------------------------------------------
// The result list is updated in place rather than cleared and refilled: a
// keystroke rebuilds it 3-5 times, and clearing made the ListView destroy and
// re-create every row (icon, labels, border) each time, though most rows came
// back unchanged. Rows whose roles all match are left alone; others are set in
// place, so their delegates are reused.
//
// ListModel.set() merges: a role the new row does not carry keeps whatever the
// slot held before, so a row built without, say, `trailText` would show the
// previous occupant's. Every row is therefore filled out to every role seen so
// far, a missing one getting the neutral value of its type. `roles` maps role
// name to that neutral value and is kept by the caller across calls, since a
// ListModel cannot be asked for its role names.
//
// `model` needs count, get, set, remove and append -- a ListModel, or a stub.

function neutralRoleValue(value) {
  if (typeof value === "boolean") return false
  if (typeof value === "number") return 0
  return ""
}

function syncRows(model, rows, roles) {
  var i, role
  for (i = 0; i < rows.length; i++) {
    for (role in rows[i]) {
      if (!(role in roles)) roles[role] = neutralRoleValue(rows[i][role])
    }
  }

  var full = []
  for (i = 0; i < rows.length; i++) {
    var row = {}
    for (role in roles) row[role] = role in rows[i] ? rows[i][role] : roles[role]
    full.push(row)
  }

  var common = Math.min(full.length, model.count)
  for (i = 0; i < common; i++) {
    var current = model.get(i)
    for (role in roles) {
      if (current[role] !== full[i][role]) {
        model.set(i, full[i])
        break
      }
    }
  }
  if (model.count > full.length) model.remove(full.length, model.count - full.length)
  // New rows go in as one insertion: each append changes the count, and
  // every binding on it (the card's height walks all rows) ran once per row.
  if (full.length > common) model.append(full.slice(common))
}

// The one place a row's label is not plain text: the matched part of the
// query drawn in the accent colour. That Text is StyledText, so everything
// in the label is escaped first and only the caller's open/close tags are
// markup.
function escapeHtml(text) {
  return String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

// [start, end) spans of `text` that the query's words match, case-insensitive,
// first occurrence of each word, merged and in order. Words shorter than two
// characters are left out unless the query is one character long.
function matchSpans(text, query) {
  var hay = String(text || "").toLowerCase()
  var words = String(query || "").toLowerCase().trim().split(/\s+/).filter(function(w) { return w.length > 0 })
  if (!hay || words.length === 0) return []
  if (words.length > 1) words = words.filter(function(w) { return w.length > 1 })
  var spans = []
  for (var i = 0; i < words.length; i++) {
    var at = hay.indexOf(words[i])
    if (at >= 0) spans.push([at, at + words[i].length])
  }
  spans.sort(function(a, b) { return a[0] - b[0] })
  var merged = []
  for (var k = 0; k < spans.length; k++) {
    var last = merged[merged.length - 1]
    if (last && spans[k][0] <= last[1]) last[1] = Math.max(last[1], spans[k][1])
    else merged.push([spans[k][0], spans[k][1]])
  }
  return merged
}

// The label as StyledText with the matched spans wrapped in open/close tags,
// everything escaped. No match: "" so the caller keeps its plain Text.
//
// Every row on screen calls this on each keystroke, and the general path
// (split, filter, sort, four regexes per piece) cost a row more than the
// StyledText it feeds. The usual query is one word in a label with nothing
// to escape: one indexOf does it, with the same answer as matchSpans.
function highlight(text, query, open, close) {
  var s = String(text || "")
  var word = String(query || "").trim().toLowerCase()
  if (word && !/\s/.test(word) && !/[&<>"]/.test(s)) {
    var at = s.toLowerCase().indexOf(word)
    if (at < 0) return ""
    var end = at + word.length
    return keepSpaces(s.slice(0, at)) + open + keepSpaces(s.slice(at, end)) + close + keepSpaces(s.slice(end))
  }
  var spans = matchSpans(text, query)
  if (spans.length === 0) return ""
  var out = ""
  var pos = 0
  for (var i = 0; i < spans.length; i++) {
    out += keepSpaces(escapeHtml(s.slice(pos, spans[i][0]))) + open + keepSpaces(escapeHtml(s.slice(spans[i][0], spans[i][1]))) + close
    pos = spans[i][1]
  }
  return out + keepSpaces(escapeHtml(s.slice(pos)))
}

// Rich text folds a run of spaces into one. Labels padded into columns
// (the keybindings list: "SUPER + K        → Keybindings") keep theirs.
function keepSpaces(text) {
  return String(text).replace(/ {2,}/g, function(run) { return " " + new Array(run.length).join("&nbsp;") })
}

function stripJsonc(raw) {
  var text = String(raw || "")
  var out = ""
  var quoted = false
  var escaped = false
  // Remove comments without interpreting anything inside a JSON string.
  for (var i = 0; i < text.length; i++) {
    var ch = text[i]
    if (quoted) {
      out += ch
      if (escaped) escaped = false
      else if (ch === "\\") escaped = true
      else if (ch === '"') quoted = false
    } else if (ch === '"') {
      quoted = true
      out += ch
    } else if (ch === "/" && text[i + 1] === "/") {
      while (i + 1 < text.length && text[i + 1] !== "\n") i++
      out += " "
    } else if (ch === "/" && text[i + 1] === "*") {
      var end = text.indexOf("*/", i + 2)
      if (end < 0) return text // Leave malformed JSONC for JSON.parse to reject.
      out += text.slice(i, end + 2).replace(/[^\r\n]/g, " ")
      i = end + 1
    } else out += ch
  }
  text = out
  out = ""
  quoted = false
  escaped = false
  for (var j = 0; j < text.length; j++) {
    var c = text[j]
    if (quoted) {
      out += c
      if (escaped) escaped = false
      else if (c === "\\") escaped = true
      else if (c === '"') quoted = false
    } else if (c === '"') { quoted = true; out += c }
    else if (c === ",") {
      var next = j + 1
      while (next < text.length && /\s/.test(text[next])) next++
      if (text[next] !== "}" && text[next] !== "]") out += c
    } else out += c
  }
  return out
}

function normalizeAliases(value) {
  if (Array.isArray(value)) return value.filter(function(v) { return v })
  if (typeof value === "string" && value) return [value]
  return []
}

function normalizeItem(id, raw) {
  var value = raw || {}
  var aliases = normalizeAliases(value.aliases)
  var parent = value.parent
  if (parent === undefined)
    parent = id.indexOf(".") >= 0 ? id.split(".").slice(0, -1).join(".") : "root"
  if (id === "root") parent = ""

  var kind = value.action ? "action" : (value.target ? "link" : "menu")

  return {
    id: id,
    parent: parent,
    kind: kind,
    icon: value.icon || "",
    iconFont: value.iconFont || "",
    label: value.label || id,
    title: value.title || "",
    target: value.target || "",
    description: value.description || "",
    action: value.action || "",
    provider: value.provider || "",
    aliases: aliases,
    // Search-only terms: matched by nameSearchText, never by resolveRoute.
    // Translations put the English label here so English search keeps
    // working without making English words routable commands.
    searchTerms: normalizeAliases(value.searchTerms),
    when: value.when || "",
    checked: value.checked || "",
    disabled: value.disabled || "",
    // Omarchy 4.6: the id of an action that stands in for this row while
    // Alt is held (Reboot -> Reboot to BIOS).
    alt: value.alt || "",
    // Omarchy 4.6.1: wins search ties with equal matches.
    important: value.important === true
  }
}

function parseMenuJsonc(raw) {
  return readMenuJsonc(raw) || []
}

// Like parseMenuJsonc, but null when the text is not a menu at all: what a
// reader sees of a file caught mid-write by an update, a checkout or an
// editor's save. A file of nothing but comments is still an empty menu.
function readMenuJsonc(raw) {
  var stripped = stripJsonc(raw)
  if (!stripped.trim()) return []

  var parsed
  try {
    parsed = JSON.parse(stripped)
  } catch (e) {
    return null
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null

  var source = (parsed.items && typeof parsed.items === "object" && !Array.isArray(parsed.items))
    ? parsed.items
    : parsed
  var out = []
  for (var id in source) {
    var entry = source[id]
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue
    out.push(normalizeItem(id, entry))
  }
  return out
}

// The rows a watched menu file leaves after a read. An update, a checkout or
// an editor's save can be read mid-write, and that read must not replace good
// rows with nothing, so it keeps the previous ones until a later read finds
// the file whole. The shipped menu is never legitimately empty, so for it
// (required) an empty read is mid-write too.
function keepMenuRows(previous, raw, required) {
  var items = readMenuJsonc(raw)
  if (!items || (required && items.length === 0)) return previous
  return items
}

// The root row has no JSONC entry, so the merge injects it when neither
// source supplies one; only then does rootLabel (the catalog's translation
// of "Go") apply. A root row from either source keeps its own label, so a
// user-supplied heading is never overwritten by the catalog.
function mergeMenuSources(defaultItems, userItems, rootLabel) {
  var nextItems = ({})
  var nextOrder = []
  var sources = [defaultItems || [], userItems || []]

  for (var s = 0; s < sources.length; s++) {
    var src = sources[s]
    for (var i = 0; i < src.length; i++) {
      var entry = src[i]
      if (!entry || !entry.id) continue
      if (!nextItems[entry.id]) nextOrder.push(entry.id)
      var prior = nextItems[entry.id] || {}
      var merged = {}
      for (var k in prior) merged[k] = prior[k]
      for (var k2 in entry) merged[k2] = entry[k2]
      merged.id = entry.id
      nextItems[entry.id] = merged
    }
  }

  if (!nextItems.root) {
    nextItems.root = { id: "root", parent: "", kind: "menu", icon: "", iconFont: "", label: (typeof rootLabel === "string" && rootLabel) ? rootLabel : "Go", title: "", target: "", description: "", aliases: [], searchTerms: [], when: "", checked: "", disabled: "", action: "", provider: "", alt: "", important: false }
    nextOrder.unshift("root")
  }
  for (var k3 = 0; k3 < nextOrder.length; k3++) nextItems[nextOrder[k3]].order = k3

  return {
    items: nextItems,
    itemOrder: nextOrder
  }
}

// Both merges below return fresh items/itemOrder objects for the caller to
// assign in one go. They must never write into the maps they are handed: those
// live in QML `var` properties, and an in-place write into such an object is
// occasionally dropped by the engine — the key lands with an undefined value.
// A lost write used to leave an id in itemOrder with no item behind it, and
// the next merge then kept that orphan and appended a second row for the same
// app, so the launcher listed it twice (and again on every later rescan).

// Swaps every app row for the current set. Rows keep the order they arrive in;
// ids already claimed (including duplicate desktop ids) are listed once.
function mergeAppRows(items, itemOrder, appRows) {
  var source = items || ({})
  var order = Array.isArray(itemOrder) ? itemOrder : []
  var rows = Array.isArray(appRows) ? appRows : []
  var nextItems = ({})
  var nextOrder = []

  for (var i = 0; i < order.length; i++) {
    var id = order[i]
    var existing = source[id]
    // Orphans (an id with no item) are dropped rather than carried forward,
    // so a single lost write cannot compound into a duplicate row.
    if (!existing || existing.kind === "app") continue
    nextItems[id] = existing
    nextOrder.push(id)
  }

  for (var j = 0; j < rows.length; j++) {
    var row = rows[j]
    if (!row || !row.id || nextItems[row.id]) continue
    row.order = nextOrder.length
    nextItems[row.id] = row
    nextOrder.push(row.id)
  }

  return { items: nextItems, itemOrder: nextOrder }
}

// Swaps the rows one provider contributed, leaving every other item untouched.
// Rows carry the id of the submenu that produced them, so a provider that runs
// again drops its previous batch — a plugin that was just enabled disappears
// from the Enable list — without disturbing static children declared in JSONC.
function swapProviderRows(items, itemOrder, menuId, rows) {
  var source = items || ({})
  var order = Array.isArray(itemOrder) ? itemOrder : []
  var incoming = Array.isArray(rows) ? rows : []
  var nextItems = ({})
  var nextOrder = []

  for (var i = 0; i < order.length; i++) {
    var id = order[i]
    var existing = source[id]
    if (!existing || existing.providerMenu === menuId) continue
    nextItems[id] = existing
    nextOrder.push(id)
  }

  for (var j = 0; j < incoming.length; j++) {
    var row = incoming[j]
    if (!row || !row.id || nextItems[row.id]) continue
    row.providerMenu = menuId
    row.order = nextOrder.length
    nextItems[row.id] = row
    nextOrder.push(row.id)
  }

  return { items: nextItems, itemOrder: nextOrder }
}

function item(items, id) {
  return items && items[id] ? items[id] : null
}

// Routes may name a real id (`system`, `setup.power`) or an alias declared in
// JSONC (`power-menu`, `settings`). An exact id beats any alias, and app rows
// are never routable: their aliases carry .desktop Keywords and GenericName
// for search, so an installed application could otherwise shadow a menu route
// (htop ships `Keywords=system;...`). Unknown strings fall through as the
// literal input so misspellings still attempt to open that id.
function resolveRoute(items, itemOrder, input) {
  var raw = String(input || "").toLowerCase().replace(/_/g, "-")
  if (!raw || raw === "go" || raw === "menu") return "root"
  if (item(items, raw)) return raw
  var order = Array.isArray(itemOrder) ? itemOrder : []
  for (var i = 0; i < order.length; i++) {
    var entry = item(items, order[i])
    if (!entry || entry.kind === "app" || !entry.aliases) continue
    for (var j = 0; j < entry.aliases.length; j++) {
      var alias = String(entry.aliases[j] || "").toLowerCase().replace(/_/g, "-")
      if (alias === raw) return entry.id
    }
  }
  return raw
}

function slugify(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "item"
}

function depthFor(items, id) {
  var depth = 0
  var current = item(items, id)
  var guard = 0

  while (current && current.parent && current.parent !== "root" && guard < 32) {
    depth += 1
    current = item(items, current.parent)
    guard += 1
  }

  return depth
}

function pathFor(items, id) {
  var labels = []
  var current = item(items, id)
  var guard = 0

  while (current && current.id !== "root" && guard < 32) {
    labels.unshift(current.label)
    current = item(items, current.parent)
    guard += 1
  }

  return labels.join(" › ")
}

function parentPathFor(items, id) {
  var entry = item(items, id)
  if (!entry || !entry.parent || entry.parent === "root") return ""
  return pathFor(items, entry.parent)
}

function isDescendantOf(items, id, ancestorId) {
  if (ancestorId === "root") return id !== "root"

  var current = item(items, id)
  var guard = 0
  while (current && current.parent && guard < 32) {
    if (current.parent === ancestorId) return true
    current = item(items, current.parent)
    guard += 1
  }

  return false
}

function childCount(items, itemOrder, id) {
  var count = 0
  var order = Array.isArray(itemOrder) ? itemOrder : []
  for (var i = 0; i < order.length; i++) {
    var entry = item(items, order[i])
    if (entry && entry.parent === id) count += 1
  }
  return count
}

function isVisible(items, itemOrder, whenResults, entry, depth) {
  if (!entry) return false
  if (entry.when && whenResults && whenResults[entry.id] === false) return false
  if (entry.kind !== "menu" && entry.kind !== "link") return true
  if (entry.provider) return true

  var guard = depth || 0
  if (guard >= 32) return false

  var target = entry.kind === "link" ? entry.target : entry.id
  var order = Array.isArray(itemOrder) ? itemOrder : []
  for (var i = 0; i < order.length; i++) {
    var child = item(items, order[i])
    if (child && child.parent === target && isVisible(items, itemOrder, whenResults, child, guard + 1)) return true
  }

  return false
}

// A `disabled:` row stays listed but goes dim and unselectable. The
// Install submenus use it so software already on the machine reads as
// installed rather than disappearing from the list it was installed from.
function isDisabled(disabledResults, entry) {
  if (!entry || !entry.disabled) return false
  return !!(disabledResults && disabledResults[entry.id])
}

// A disabled row is software you already have, which is the same thing the ✓
// says everywhere else in the menu, so it earns the same marker.
function labelFor(entry, checkedResults, disabledResults) {
  if (!entry) return ""
  var marked = (entry.checked && checkedResults && checkedResults[entry.id]) || isDisabled(disabledResults, entry)
  return marked ? entry.label + " ✓" : entry.label
}

function searchableToken(value) {
  return String(value || "").replace(/[._-]+/g, " ")
}

function leafIdFor(id) {
  var parts = String(id || "").split(".")
  return parts.length > 0 ? parts[parts.length - 1] : id
}

function nameSearchText(entry) {
  if (!entry) return ""
  var aliases = []
  var values = (Array.isArray(entry.aliases) ? entry.aliases : []).concat(Array.isArray(entry.searchTerms) ? entry.searchTerms : [])
  for (var i = 0; i < values.length; i++) aliases.push(searchableToken(values[i]))
  return [entry.label, entry.snapshotTitle || "", searchableToken(leafIdFor(entry.id)), aliases.join(" ")].join(" ").toLowerCase()
}

function termInSearchWords(term, text) {
  var words = String(text || "").toLowerCase().split(/\s+/)
  for (var i = 0; i < words.length; i++) {
    if (words[i] === term) return true
  }
  return false
}

function termPrefixesWord(term, text) {
  if (!term) return false
  var words = String(text || "").toLowerCase().split(/\s+/)
  for (var i = 0; i < words.length; i++) {
    if (words[i].indexOf(term) === 0) return true
  }
  return false
}

function descriptionTextMatches(query, text) {
  var terms = String(query || "").toLowerCase().trim().split(/\s+/)
  for (var i = 0; i < terms.length; i++) {
    if (terms[i] && !termInSearchWords(terms[i], text)) return false
  }
  return true
}

function matchesQuery(entry, query, visible) {
  if (!entry || entry.id === "root") return false
  if (!visible) return false

  var nameText = nameSearchText(entry)
  var descriptionText = String(entry.description || "").toLowerCase()
  var terms = String(query || "").toLowerCase().trim().split(/\s+/)

  for (var i = 0; i < terms.length; i++) {
    if (!terms[i]) continue
    if (nameText.indexOf(terms[i]) >= 0) continue
    if (termInSearchWords(terms[i], descriptionText)) continue
    return false
  }

  return true
}

// Local addition (omarchy-menu-omni): "update omarchy" should land on
// Update > Omarchy, although no single entry carries both words. An entry
// matches along its path when every term is found in its own name or
// description or in one of its ancestors' names, and at least one term is
// its own -- the parent alone does not make every child a match. Returns
// the terms the entry matched itself (to rank it by), or null.
function pathMatchTerms(items, entry, query, visible) {
  if (!entry || entry.id === "root" || !visible) return null
  var terms = String(query || "").toLowerCase().trim().split(/\s+/)
  var own = nameSearchText(entry) + " " + String(entry.description || "").toLowerCase()
  var ancestors = []
  var current = item(items, entry.parent)
  var guard = 0
  while (current && current.id !== "root" && guard++ < 32) {
    ancestors.push(nameSearchText(current))
    current = item(items, current.parent)
  }
  var ancestorText = ancestors.join(" ")
  var ownTerms = []
  var viaPath = false
  for (var i = 0; i < terms.length; i++) {
    if (!terms[i]) continue
    if (own.indexOf(terms[i]) >= 0) ownTerms.push(terms[i])
    else if (ancestorText.indexOf(terms[i]) >= 0) viaPath = true
    else return null
  }
  return ownTerms.length > 0 && viaPath ? ownTerms.join(" ") : null
}

function searchScore(items, entry, query) {
  var needle = String(query || "").toLowerCase().trim()
  var label = entry.label.toLowerCase()
  var nameText = nameSearchText(entry)
  var descriptionText = String(entry.description || "").toLowerCase()
  var score = 80

  if (label === needle) score = entry.parent === "root" ? 2 : 0
  // An installed app whose name contains the query as a whole word ("zen"
  // for Zen Browser) beats exact-labeled menu entries like Install > Zen.
  else if (entry.kind === "app" && label.split(/\s+/).indexOf(needle) >= 0) score = 0
  else if (label.indexOf(needle) === 0) score = 10
  // "chro" in "Google Chrome" is a word prefix, not a label prefix, so it
  // would otherwise score as a contains-match and lose to Setup > Chrome.
  // Just under a label prefix, so "vi" still puts Vim above Document Viewer.
  else if (entry.kind === "app" && termPrefixesWord(needle, label)) score = 12
  else if (label.indexOf(needle) >= 0) score = 30
  else if (nameText.indexOf(needle) >= 0) score = 40
  else if (descriptionTextMatches(needle, descriptionText)) score = 60

  // App rows sort after all menu items, so they lose the tiebreak below to an
  // equal match. Outrank those, but stay inside the tier so better ones win.
  if (entry.kind === "app") score -= 5

  // An important entry wins ties with equal matches, never a better match.
  if (entry.important) score -= 1

  // Within a tier, a shallower entry wins ("abou" finds System > About before
  // Appearance > Branding > About); at equal depth a submenu beats an action.
  // (Omarchy 4.6's ranking.) SEARCH_TIER is one tier's span.
  var opensMenu = entry.kind === "menu" || entry.kind === "link"
  return score * SEARCH_TIER + depthFor(items, entry.id) * 100000 + (opensMenu ? 0 : 50000) + (entry.order || 0)
}

var SEARCH_TIER = 10000000

// `alt:` names another action entry that stands in for this row while
// Alt is held: Reboot becomes Reboot to BIOS. The stand-in is an ordinary
// entry, so it translates, searches, and routes like any other; it is only
// kept out of its submenu's list, where it would duplicate the row it
// replaces. A stand-in whose `when:` fails, or whose `disabled:` succeeds,
// leaves the row as it is. (Omarchy 4.6.)
function altVariant(items, whenResults, disabledResults, entry) {
  if (!entry || !entry.alt) return null
  var variant = item(items, entry.alt)
  if (!variant || variant.kind !== "action") return null
  if (variant.when && whenResults && whenResults[variant.id] === false) return null
  if (isDisabled(disabledResults, variant)) return null
  return variant
}

// Only an action can stand in, so a reference to anything else (a submenu,
// a missing id) hides nothing.
function altVariantIds(items, itemOrder) {
  var ids = {}
  var order = Array.isArray(itemOrder) ? itemOrder : []
  for (var i = 0; i < order.length; i++) {
    var entry = item(items, order[i])
    var variant = entry && entry.alt ? item(items, entry.alt) : null
    if (variant && variant.kind === "action") ids[variant.id] = true
  }
  return ids
}

// A systemd-boot snapshot title, "Snapshot 12 (desc · date)", as the label
// and the line under it: ["Snapshot 12", "date · desc"].
function snapshotTitleParts(title) {
  var match = /^(Snapshot [0-9]+) \((.+)\)$/.exec(String(title || ""))
  if (!match) return [String(title || ""), ""]
  var separator = match[2].lastIndexOf(" · ")
  if (separator < 0) return [match[1], match[2]]
  return [match[1], match[2].slice(separator + 3) + " · " + match[2].slice(0, separator)]
}

// The keybinding records are run when picked, so a list that was cut short
// (the helper failed, timed out, or wrote more than the ceiling) must never
// be read: its last record could end mid-command and still look whole. The
// helper's own exit status survives the byte guard (pipefail; a cut stops it
// with SIGPIPE), the length is checked in bytes, and only a list that ends
// with the marker line printed after all of it is complete.
var KEYBINDINGS_RECORDS_LIMIT = 1048576
var KEYBINDINGS_RECORDS_END = "__OMNI_KEYBINDINGS_END__"

function keybindingsRecordsScript() {
  // Only a helper that knows --records (Omarchy 4.6 and later) is run. An
  // older one takes any other argument as "show the menu" and opens the
  // keybindings picker on screen, which this read, made on its own at start
  // and on every layout switch, must never do. Without it the list stays
  // empty, as before 4.6. The check reads the helper's text: a symlink to it
  // is followed; a wrapper that only execs it, or an old helper that merely
  // mentions the flag, would fool it (Omarchy installs neither).
  // The x after the pipe keeps $(...) from dropping trailing newlines, which
  // would hide a cut that fell just after one.
  return "set -o pipefail\n"
    + "helper=$(type -P omarchy-menu-keybindings) && grep -qsF -e --records \"$helper\" || exit 1\n"
    + "out=$(timeout -k 1 15 \"$helper\" --records 2>/dev/null | head -c " + (KEYBINDINGS_RECORDS_LIMIT + 1) + " && printf x) || exit 1\n"
    + "out=${out%x}\n"
    + "(( $(printf %s \"$out\" | wc -c) <= " + KEYBINDINGS_RECORDS_LIMIT + " )) || exit 1\n"
    + "printf '%s\\n%s\\n' \"$out\" " + KEYBINDINGS_RECORDS_END + "\n"
}

// The records from a finished collection, or null when it failed or is not
// known to be whole.
function completeKeybindingsOutput(text, exitCode, exitStatus) {
  if (exitCode !== 0 || exitStatus) return null
  var s = String(text === undefined || text === null ? "" : text)
  var tail = "\n" + KEYBINDINGS_RECORDS_END + "\n"
  if (s.length < tail.length || s.slice(s.length - tail.length) !== tail) return null
  var body = s.slice(0, s.length - tail.length)
  if (body.indexOf(KEYBINDINGS_RECORDS_END) >= 0) return null
  return body
}

// Tab-separated records from `omarchy-menu-keybindings --records`:
// "<display>\t<dispatcher>\t<arg>". Keeps any literal tabs inside <arg>.
// At most 4000 records, each label bounded. Only a record with all three
// fields, a dispatcher name and an argument can be run; anything else is
// listed by its label and does nothing when picked.
function parseKeybindingsRecords(raw) {
  var lines = String(raw || "").split("\n")
  var entries = []
  var options = []
  for (var i = 0; i < lines.length && entries.length < 4000; i++) {
    var line = lines[i]
    if (!line) continue
    var firstTab = line.indexOf("\t")
    var label = sanitizeText(firstTab < 0 ? line : line.slice(0, firstTab), 512)
    if (!label.trim()) continue
    var rest = firstTab < 0 ? "" : line.slice(firstTab + 1)
    var secondTab = rest.indexOf("\t")
    var dispatcher = secondTab < 0 ? "" : rest.slice(0, secondTab)
    var arg = secondTab < 0 ? "" : rest.slice(secondTab + 1)
    if (!/^[A-Za-z_][A-Za-z0-9_.-]{0,63}$/.test(dispatcher) || !arg.trim()) {
      dispatcher = ""
      arg = ""
    }
    entries.push({ label: label, dispatcher: dispatcher, arg: arg })
    options.push(label)
  }
  return { entries: entries, options: options }
}

function displayRow(items, itemOrder, checkedResults, disabledResults, entry, detail, score, section) {
  var target = entry.kind === "link" ? entry.target : entry.id
  return {
    itemId: entry.id,
    disabled: isDisabled(disabledResults, entry),
    kind: entry.kind,
    icon: entry.icon,
    iconFont: entry.iconFont || "",
    appIcon: entry.appIcon || "",
    appId: entry.appId || "",
    label: labelFor(entry, checkedResults, disabledResults),
    target: target,
    detail: detail || "",
    path: pathFor(items, entry.id),
    imagePath: "",
    swatch: "",
    childCount: (entry.kind === "menu" || entry.kind === "link") ? childCount(items, itemOrder, target) : 0,
    action: entry.action || "",
    provider: entry.provider || "",
    score: score || 0,
    section: section || "",
    trailText: ""
  }
}

// Commands a `checked:` expression reads a value out of. Every sibling row
// asks the same one -- Defaults > Browser has seven rows all comparing
// against `omarchy-default-browser` -- so the batch runs it once and the rows
// read the captured answer.
//
// The capture has to be eager. These are read inside `$(...)`, and a value
// cached while one expression runs lives in that subshell only, so a lazy
// memo never survives to the expression after it.
var GUARD_READERS = [
  "omarchy-bar background",
  "omarchy-bar get omarchy.power showPercentage",
  "omarchy-bar get omarchy.clock format",
  "omarchy-bar get omarchy.clock verticalFormat",
  "omarchy-bar position",
  "omarchy-boot-backend",
  "omarchy-channel-current",
  "omarchy-default-agent",
  "omarchy-default-browser",
  "omarchy-default-editor",
  "omarchy-default-terminal",
  "omarchy-default-dictation",
  "omarchy-dns",
  "omarchy-dock autohide",
  "omarchy-dock background",
  "omarchy-dock position",
  "omarchy-dock visibility",
  "omarchy-hyprland-corners",
  "omarchy-hyprland-window-transparency",
  "omarchy-hyprland-workspace-layout-default",
  "omarchy-region",
  "omarchy-shell notifications isDnd",
  "omarchy-toggle-nightlight --status"
]

// Package and command presence account for most of what the guards ask, and
// asked one at a time they are almost all fork: the shipped menu spends over
// a second on them. Answer them inside the guard process instead. These
// shadow the real commands for the batch only, so they have to agree with
// them everywhere, including for no arguments at all (present is true of
// nothing, missing is not).
//
// `pacman -Q` resolves a name through what installed packages provide, not
// just what they are called -- with gvim installed it reports `vim` as
// present -- so the set has to carry provides too, or `install.editor.vim`
// comes back and offers to install what is already there. A version
// constraint (`bash>=1`) is not a name any set can answer, so it goes to
// pacman itself; no shipped guard writes one.
//
// `pacman -Qi` wraps a long list across continuation lines whenever COLUMNS
// is set in the environment, which a login shell may well have done, so the
// parser follows the indented lines rather than reading the first one and
// dropping half of what is installed.
//
// Building the set is most of the batch's runtime (~75ms of `-Qi` over a
// thousand packages), yet it only changes when a transaction does. So it is
// kept in $XDG_RUNTIME_DIR, stamped with the local database directory's
// identity and change times: every install, removal and upgrade adds, removes
// or renames a `name-version` entry there, which moves them. A set is stored
// only from a build no transaction can have overlapped -- the same stamp
// before and after, and no db.lck at either end -- so a half-written database
// is never what gets remembered. The stamp and the set are read through one
// descriptor, so a writer replacing the file mid-read cannot pair one stamp
// with another set.
//
// A build that failed is used for this run, as before, but never stored:
// only when both queries succeed does it end with a `/` line, which no
// package name can contain.
//
// The database is wherever pacman.conf's DBPath puts it, so pacman-conf
// names the directory the stamp and lock are read from; one that cannot be
// named is never cached.
function guardPackageSnapshot() {
  var build = '{ set -o pipefail; pacman -Qq && LC_ALL=C pacman -Qi'
    + " | awk '/^[A-Za-z]/ { provides = ($0 ~ /^Provides/); sub(/^[^:]*: /, \"\") }"
    + ' provides && $0 != "None" { n = split($0, p, " ");'
    + ' for (i = 1; i <= n; i++) { sub(/[<>=].*/, "", p[i]); print p[i] } }\' && echo /; } 2>/dev/null'
  var stamp = 'stat -c "%d:%i:%.9Y:%.9Z" -- "$__omarchy_pkg_db/local" 2>/dev/null'

  return '__omarchy_pkg_db=${OMARCHY_PACMAN_DB_PATH:-$(pacman-conf DBPath 2>/dev/null)} || __omarchy_pkg_db=""\n'
    + '__omarchy_pkg_db=${__omarchy_pkg_db%/}\n'
    + '__omarchy_pkg_cache=${XDG_RUNTIME_DIR:+$XDG_RUNTIME_DIR/omarchy-menu-packages}\n'
    + '__omarchy_pkg_stamp=""\n'
    + '[[ -z $__omarchy_pkg_db ]] || __omarchy_pkg_stamp=$(' + stamp + ') || __omarchy_pkg_stamp=""\n'
    + '__omarchy_pkg_names=()\n'
    + 'if [[ -n $__omarchy_pkg_cache && -n $__omarchy_pkg_stamp ]]'
    + ' && { IFS= read -r __omarchy_pkg_line && [[ $__omarchy_pkg_line == "$__omarchy_pkg_stamp" ]]'
    + ' && mapfile -t __omarchy_pkg_names; } 2>/dev/null <"$__omarchy_pkg_cache"; then :\n'
    + 'else\n'
    + '  __omarchy_pkg_names=()\n'
    + '  [[ ! -e $__omarchy_pkg_db/db.lck ]] || __omarchy_pkg_stamp=""\n'
    + '  mapfile -t __omarchy_pkg_names < <(' + build + ')\n'
    + '  if ((${#__omarchy_pkg_names[@]})) && [[ ${__omarchy_pkg_names[-1]} == "/" ]]; then unset "__omarchy_pkg_names[-1]"; else __omarchy_pkg_stamp=""; fi\n'
    + '  if [[ -n $__omarchy_pkg_cache && -n $__omarchy_pkg_stamp && ! -e $__omarchy_pkg_db/db.lck ]]'
    + ' && [[ $(' + stamp + ') == "$__omarchy_pkg_stamp" ]]; then\n'
    + '    { printf "%s\\n" "$__omarchy_pkg_stamp" "${__omarchy_pkg_names[@]}" >"$__omarchy_pkg_cache.$$"'
    + ' && mv -f -- "$__omarchy_pkg_cache.$$" "$__omarchy_pkg_cache"; } 2>/dev/null'
    + ' || rm -f -- "$__omarchy_pkg_cache.$$" 2>/dev/null || :\n'
    + '  fi\n'
    + 'fi\n'
}

function guardHelpers() {
  return 'declare -A __omarchy_pkgs=()\n'
    + guardPackageSnapshot()
    + 'for __omarchy_pkg in "${__omarchy_pkg_names[@]}"; do __omarchy_pkgs[$__omarchy_pkg]=1; done\n'
    + '__omarchy_pkg_has() { [[ -n ${__omarchy_pkgs[$1]-} ]] && return 0; '
    + '[[ $1 == *[\\<\\>=]* ]] && { pacman -Q "$1" &>/dev/null; return; }; return 1; }\n'
    + 'omarchy-pkg-present() { local p; for p in "$@"; do __omarchy_pkg_has "$p" || return 1; done; return 0; }\n'
    + 'omarchy-pkg-missing() { local p; for p in "$@"; do __omarchy_pkg_has "$p" || return 0; done; return 1; }\n'
    + 'omarchy-cmd-present() { local c; for c in "$@"; do command -v "$c" &>/dev/null || return 1; done; return 0; }\n'
    + 'omarchy-cmd-missing() { local c; for c in "$@"; do command -v "$c" &>/dev/null || return 0; done; return 1; }\n'
}

// Substitute the captured answer into the expression rather than shadowing
// the reader with a function. `$(reader)` and the variable holding what it
// printed are interchangeable -- both strip trailing newlines, both split the
// same way unquoted -- while a function would also catch `command -v reader`,
// `VAR=x reader`, and every other form, and answer those wrong. Anything but
// the plain substitution is left alone to run the real command.
//
// The readers are separate programs with nothing to share, so they all start
// at once, before the package set is built, each on a process substitution
// of its own; the batch then reads each one's output in turn. Run one after
// another they were a quarter of the batch. Reading to EOF and dropping the
// trailing newlines is what `$(...)` does with the same output.
function guardPrelude(guards) {
  var start = ""
  var collect = ""

  for (var i = 0; i < GUARD_READERS.length; i++) {
    // The guards arrive already substituted, so what marks a reader as wanted
    // is the slot standing in for it, not the call it replaced.
    if (guards.indexOf(guardReaderSlot(i)) < 0) continue
    var value = "__omarchy_read_" + i
    var fd = "__omarchy_read_fd_" + i
    start += "exec {" + fd + "}< <(" + GUARD_READERS[i] + " 2>/dev/null)\n"
    // `|| :` because read reports the EOF it stops at, and a login shell may
    // have turned on errexit.
    collect += "IFS= read -r -d '' " + value + " <&$" + fd + " || :\n"
      + "exec {" + fd + "}<&-\n"
      + value + "=${" + value + "%\"${" + value + "##*[!$'\\n']}\"}\n"
  }

  return start + guardHelpers() + collect
}

function guardReaderSlot(index) {
  return "${__omarchy_read_" + index + "}"
}

function substituteGuardReaders(expression) {
  for (var i = 0; i < GUARD_READERS.length; i++)
    expression = expression.split("$(" + GUARD_READERS[i] + ")").join(guardReaderSlot(i))

  return expression
}

function guardLine(id, tag, expression) {
  return "if { " + substituteGuardReaders(expression) + "; } >/dev/null 2>&1; then echo "
    + id + ":" + tag + ":1; else echo " + id + ":" + tag + ":0; fi\n"
}

// How many subshells share the guards. Most of what is left of the batch is
// a few dozen separate programs (hardware probes, systemctl, the screen
// recorder's status), each waiting on its own process start rather than on
// a core, so running them side by side is where the time comes back. Eight
// took the shipped menu's batch from ~400ms to ~160ms on a 32-thread desktop
// (~195ms to ~55ms once the package set was cached); more stopped paying.
var GUARD_GROUPS = 8

// One bash script for every `when:`, `checked:` and `disabled:` in the menu,
// reporting `<id>:<w|c|d>:<0|1>` per line. Speed is the whole point: the menu
// opens on the last evaluation's answers, so however long this takes is how
// long a row can contradict the state it describes.
//
// Guards are dealt round-robin into GUARD_GROUPS background subshells, each
// inheriting the package set, the shadowed helpers and the readers' answers,
// and the batch exits once all of them have. Lines arrive in any order, which
// the menu never relied on: each names its row, and each is one short write
// to the pipe, which the kernel never interleaves.
//
// A group that dies part way (a guard tripping a login shell's `set -u`, say)
// has left its remaining rows unanswered, and the menu keeps the last full
// set only when the batch fails. So each group is waited for by pid, and the
// batch's status is nonzero if any of them was.
function guardScript(items) {
  var lines = []
  var ids = Object.keys(items || {})

  for (var i = 0; i < ids.length; i++) {
    var entry = items[ids[i]]
    if (!entry) continue
    if (entry.when) lines.push(guardLine(ids[i], "w", entry.when))
    if (entry.checked) lines.push(guardLine(ids[i], "c", entry.checked))
    if (entry.disabled) lines.push(guardLine(ids[i], "d", entry.disabled))
  }
  if (lines.length === 0) return ""

  var groups = []
  for (var j = 0; j < lines.length; j++) {
    var group = j % GUARD_GROUPS
    groups[group] = (groups[group] || "") + lines[j]
  }

  var script = guardPrelude(lines.join("")) + "__omarchy_groups=()\n"
  for (var k = 0; k < groups.length; k++) script += "{\n" + groups[k] + "} &\n__omarchy_groups+=($!)\n"
  return script + "__omarchy_failed=0\n"
    + 'for __omarchy_group in "${__omarchy_groups[@]}"; do wait "$__omarchy_group" || __omarchy_failed=1; done\n'
    + "((__omarchy_failed == 0))\n"
}

// An action that only asks this shell to summon one of its own plugins can be
// run in-process, skipping the bash and qs ipc spawns. Anything more than the
// bare call, such as a second command or a shell-expanded payload, is left to
// bash.
function summonAction(action) {
  var match = /^omarchy-shell shell summon ([A-Za-z0-9._-]+)(?: '([^']*)')?$/.exec(String(action || ""))
  if (!match) return null
  return { id: match[1], payload: match[2] || "{}" }
}


// Multi-select requests return stable values, without icons, in option order.
function dmenuValue(option) {
  var parts = String(option || "").split("\t")
  if (parts.length > 1) parts.shift()
  return parts.join("\t")
}

function dmenuSelections(options, selected, preserveOrder) {
  var available = options.map(dmenuValue)
  return (preserveOrder ? selected : available).filter(function(value, index, values) {
    return available.indexOf(value) !== -1 && selected.indexOf(value) !== -1 && values.indexOf(value) === index
  })
}

function toggleDmenuSelection(selected, value) {
  return selected.indexOf(value) === -1 ? selected.concat([value])
    : selected.filter(function(item) { return item !== value })
}

// Returns a copy of items with label/title/description replaced from a
// translation catalog ({id: {label, title, description}}), as shipped in
// default/i18n/<code>/menu.json. The English label stays searchable by
// moving it into searchTerms when the translation differs — searchTerms
// feed search but never resolveRoute, so English words do not become
// routable commands in other languages. Items without a
// catalog entry pass through untouched, so an incomplete (or missing)
// catalog degrades to English row by row. Applied to the default items
// before the user extension merges, so user rows and retitles always win.
function applyTranslations(items, catalog) {
  var source = Array.isArray(items) ? items : []
  var strings = (catalog && typeof catalog === "object") ? catalog : ({})
  var out = []
  for (var i = 0; i < source.length; i++) {
    var entry = source[i]
    var translated = entry && strings[entry.id]
    if (!translated || typeof translated !== "object") {
      out.push(entry)
      continue
    }
    var next = {}
    for (var k in entry) next[k] = entry[k]
    if (translated.label) {
      if (translated.label !== entry.label && entry.label) {
        var terms = Array.isArray(entry.searchTerms) ? entry.searchTerms.slice() : []
        if (terms.indexOf(entry.label) < 0) terms.push(entry.label)
        next.searchTerms = terms
      }
      next.label = translated.label
    }
    if (translated.title) next.title = translated.title
    if (translated.description) next.description = translated.description
    out.push(next)
  }
  return out
}

// --- Calculator -------------------------------------------------------------
// A search that reads as arithmetic ("2+3", "3.23 + 343", "(4+6)/2") answers
// itself, so the menu doubles as a pocket calculator. The expression is parsed
// by hand rather than handed to the JS engine: the input is whatever the user
// typed, and nothing typed into a search field should be able to reach the
// engine that runs the shell.
var MATH_CONSTANTS = {
  pi: Math.PI,
  tau: Math.PI * 2,
  e: Math.E
}

var MATH_FUNCTIONS = {
  sqrt: function(x) { return Math.sqrt(x) },
  cbrt: function(x) { return x < 0 ? -Math.pow(-x, 1 / 3) : Math.pow(x, 1 / 3) },
  abs: function(x) { return Math.abs(x) },
  round: function(x) { return Math.round(x) },
  floor: function(x) { return Math.floor(x) },
  ceil: function(x) { return Math.ceil(x) },
  exp: function(x) { return Math.exp(x) },
  ln: function(x) { return Math.log(x) },
  // Math.log10/log2 postdate the ES5 baseline this file otherwise sticks to.
  log: function(x) { return Math.log(x) / Math.LN10 },
  log2: function(x) { return Math.log(x) / Math.LN2 },
  sin: function(x) { return Math.sin(x) },
  cos: function(x) { return Math.cos(x) },
  tan: function(x) { return Math.tan(x) },
  asin: function(x) { return Math.asin(x) },
  acos: function(x) { return Math.acos(x) },
  atan: function(x) { return Math.atan(x) }
}

function mathHas(table, name) {
  return Object.prototype.hasOwnProperty.call(table, name)
}

// Anything the grammar does not name is a tokenize failure rather than a
// character to skip: a query is only ever an expression if all of it is one.
// Commas included -- "1,5" is five hundred short of a thousand in half of
// Europe, so neither reading is worth guessing at.
function tokenizeMath(text) {
  var src = String(text || "")
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-")
  var tokens = []
  var i = 0

  while (i < src.length) {
    var ch = src.charAt(i)

    if (ch === " " || ch === "\t") { i += 1; continue }

    if (/[0-9.]/.test(ch)) {
      var number = ""
      while (i < src.length && /[0-9.]/.test(src.charAt(i))) { number += src.charAt(i); i += 1 }
      if (/^[eE]/.test(src.charAt(i)) && /[0-9+-]/.test(src.charAt(i + 1))) {
        number += src.charAt(i); i += 1
        if (/[+-]/.test(src.charAt(i))) { number += src.charAt(i); i += 1 }
        while (i < src.length && /[0-9]/.test(src.charAt(i))) { number += src.charAt(i); i += 1 }
      }
      if (!/^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(number)) return null
      tokens.push({ type: "number", value: parseFloat(number) })
      continue
    }

    if (/[a-zA-Z]/.test(ch)) {
      var name = ""
      while (i < src.length && /[a-zA-Z0-9]/.test(src.charAt(i))) { name += src.charAt(i); i += 1 }
      tokens.push({ type: "name", value: name.toLowerCase() })
      continue
    }

    if ("+-*/%^()".indexOf(ch) >= 0) { tokens.push({ type: ch }); i += 1; continue }

    return null
  }

  return tokens
}

// Evaluates while it parses -- there is no tree to keep, one expression is
// answered per keystroke, and a null anywhere means "not arithmetic" and stops
// the whole thing. `operators` counts the work done, so a bare number stays a
// search term instead of turning into a result row for itself.
function parseMathTokens(tokens) {
  var pos = 0
  var operators = 0

  function peek() { return pos < tokens.length ? tokens[pos] : null }

  function eat(type) {
    var token = peek()
    if (!token || token.type !== type) return null
    pos += 1
    return token
  }

  function parseExpression() {
    var left = parseTerm()
    if (left === null) return null

    for (;;) {
      var token = peek()
      if (!token || (token.type !== "+" && token.type !== "-")) return left
      pos += 1
      operators += 1
      var right = parseTerm()
      if (right === null) return null
      left = token.type === "+" ? left + right : left - right
    }
  }

  function parseTerm() {
    var left = parseUnary()
    if (left === null) return null

    for (;;) {
      var token = peek()
      if (!token || (token.type !== "*" && token.type !== "/" && token.type !== "%")) return left
      pos += 1
      operators += 1
      var right = parseUnary()
      if (right === null) return null
      if (token.type === "*") left = left * right
      else if (token.type === "/") left = left / right
      else left = left % right
    }
  }

  function parseUnary() {
    var token = peek()
    if (token && (token.type === "+" || token.type === "-")) {
      pos += 1
      var operand = parseUnary()
      if (operand === null) return null
      return token.type === "-" ? -operand : operand
    }
    return parsePower()
  }

  // Right-associative, and the exponent takes a sign of its own: 2^-3.
  function parsePower() {
    var base = parseAtom()
    if (base === null) return null
    if (!peek() || peek().type !== "^") return base
    pos += 1
    operators += 1
    var exponent = parseUnary()
    if (exponent === null) return null
    return Math.pow(base, exponent)
  }

  function parseAtom() {
    if (eat("(")) {
      var grouped = parseExpression()
      if (grouped === null || !eat(")")) return null
      return grouped
    }

    var number = eat("number")
    if (number) return number.value

    var name = eat("name")
    if (!name) return null
    if (mathHas(MATH_CONSTANTS, name.value)) return MATH_CONSTANTS[name.value]
    if (!mathHas(MATH_FUNCTIONS, name.value)) return null
    if (!eat("(")) return null
    var argument = parseExpression()
    if (argument === null || !eat(")")) return null
    operators += 1
    return MATH_FUNCTIONS[name.value](argument)
  }

  var value = parseExpression()
  if (value === null || pos !== tokens.length) return null
  return { value: value, operators: operators }
}

// Binary floating point leaves 0.1 + 0.2 at 0.30000000000000004. Twelve
// significant digits is past anything typed by hand and short of the noise.
function formatMathResult(value) {
  if (typeof value !== "number" || !isFinite(value)) return ""

  var text = value.toPrecision(12)
  if (text.indexOf("e") >= 0) return String(parseFloat(text))
  if (text.indexOf(".") >= 0) text = text.replace(/0+$/, "").replace(/\.$/, "")
  // -0 reads as a typo, not an answer.
  return text === "-0" ? "0" : text
}

// The formatted answer for a query that is entirely an expression, or "" for
// one that is not -- including a bare number, which is still a search.
function evaluateMath(query) {
  var text = String(query || "").trim()
  // Typing the `=` is how a calculator is asked, so let it mean nothing here.
  if (text.charAt(text.length - 1) === "=") text = text.slice(0, -1).trim()
  if (!text) return ""

  var tokens = tokenizeMath(text)
  if (!tokens || tokens.length === 0) return ""

  var parsed = parseMathTokens(tokens)
  if (!parsed || parsed.operators === 0) return ""
  // Division by zero and the like: an answer the row cannot honestly show.
  if (!isFinite(parsed.value)) return ""

  return formatMathResult(parsed.value)
}

// --- Currency ----------------------------------------------------------------
// "123 eur to usd" is the other search that has an obvious answer the menu can
// give, so it answers itself the way arithmetic does: the conversion leads the
// list and Enter copies it. The rates behind it are a daily snapshot cached on
// disk, fetched the first time somebody actually asks for a conversion -- a
// menu never used as a converter never reaches the network.

// ISO 4217 codes the rate source carries. Static rather than read off the
// cached rates: a query has to be recognised as a conversion before there is
// anything cached to recognise it against, since recognising it is what asks
// for the fetch.
var CURRENCY_CODES = (
  "AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND " +
  "BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLF CLP CNH CNY COP CRC CUP CVE " +
  "CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP FOK GBP GEL GGP GHS GIP GMD " +
  "GNF GTQ GYD HKD HNL HRK HTG HUF IDR ILS IMP INR IQD IRR ISK JEP JMD JOD " +
  "JPY KES KGS KHR KID KMF KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL " +
  "MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD " +
  "OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK " +
  "SGD SHP SLE SLL SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TVD " +
  "TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XDR XOF XPF YER " +
  "ZAR ZMW ZWG ZWL"
).split(" ")

var CURRENCY_CODE_SET = (function() {
  var set = {}
  for (var i = 0; i < CURRENCY_CODES.length; i++) set[CURRENCY_CODES[i]] = true
  return set
})()

// Only symbols with one sensible reading. "$" is claimed by a dozen dollars
// and "kr" by four kronor; the bare ones go to the currency that owns them in
// ordinary use, and the ambiguous rest are left to be spelled as codes.
var CURRENCY_SYMBOLS = {
  "$": "USD", "us$": "USD", "usd$": "USD",
  "€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR", "₽": "RUB", "₴": "UAH",
  "₺": "TRY", "₩": "KRW", "₪": "ILS", "฿": "THB", "₫": "VND", "₱": "PHP",
  "₦": "NGN", "₸": "KZT", "₮": "MNT", "₾": "GEL", "₼": "AZN", "₵": "GHS",
  "₲": "PYG", "៛": "KHR", "zł": "PLN", "kč": "CZK",
  "r$": "BRL", "c$": "CAD", "a$": "AUD", "nz$": "NZD", "hk$": "HKD", "s$": "SGD"
}

// Typing the name instead of the code is the same question.
var CURRENCY_WORDS = {
  euro: "EUR", euros: "EUR",
  dollar: "USD", dollars: "USD", buck: "USD", bucks: "USD",
  pound: "GBP", pounds: "GBP", sterling: "GBP", quid: "GBP",
  yen: "JPY", yuan: "CNY", rmb: "CNY",
  rupee: "INR", rupees: "INR",
  ruble: "RUB", rubles: "RUB", rouble: "RUB", roubles: "RUB",
  franc: "CHF", francs: "CHF",
  zloty: "PLN", zlotys: "PLN",
  won: "KRW", shekel: "ILS", shekels: "ILS",
  hryvnia: "UAH", lira: "TRY", rand: "ZAR", baht: "THB"
}

function currencyHas(table, name) {
  return Object.prototype.hasOwnProperty.call(table, name)
}

// A code, a symbol or a name, however it was capitalised -- or "" for a word
// that is none of them, which is how a plain search stays a plain search.
function currencyCodeFor(token) {
  var raw = String(token || "").trim()
  if (!raw) return ""

  var lower = raw.toLowerCase()
  if (currencyHas(CURRENCY_SYMBOLS, lower)) return CURRENCY_SYMBOLS[lower]
  if (currencyHas(CURRENCY_WORDS, lower)) return CURRENCY_WORDS[lower]

  var upper = raw.toUpperCase()
  return currencyHas(CURRENCY_CODE_SET, upper) ? upper : ""
}

// The target is the tail after "to"/"in"/"into"/"as"/"->", or just the last
// word when the connector is left out ("120 usd eur"). The head is greedy, so
// a query with more than one "to" in it splits on the last one.
function splitConversionQuery(text) {
  var connected = text.match(/^(.*\S)(?:\s+(?:to|into|in|as)\s+|\s*(?:->|=>|→)\s*)(\S.*)$/i)
  if (connected) return { head: connected[1].trim(), to: connected[2].trim() }

  var bare = text.match(/^(.*\S)\s+(\S+)$/)
  if (bare) return { head: bare[1].trim(), to: bare[2].trim() }

  return null
}

// The source currency sits on either side of the amount: "$120", "120 eur",
// "120eur", "usd 120". A head that is only a currency converts one unit of it,
// which is how a rate gets looked up without inventing an amount to look it
// up with.
//
// Both readings are offered rather than picked, because either can be the one
// that is a currency at all: the trailing word in "sqrt(4) eur", the leading
// one in "usd 100". The caller keeps the first that names a currency.
function conversionHeadSplits(head) {
  var splits = []

  var suffixed = head.match(/^(.*?)\s*([^\s0-9.,()+\-*\/%^]+)$/)
  if (suffixed) splits.push({ code: suffixed[2], amount: suffixed[1].trim() })

  var prefixed = head.match(/^([^\s0-9.,()+\-*\/%^]+)\s*(.*)$/)
  if (prefixed) splits.push({ code: prefixed[1], amount: prefixed[2].trim() })

  return splits
}

// The amount goes through the calculator rather than parseFloat: it is the
// same grammar, it already refuses anything it does not recognise, and it
// makes "(20+5) eur to usd" work for free. A missing amount is one unit.
function conversionAmount(text) {
  var raw = String(text || "").trim()
  if (!raw) return 1

  var tokens = tokenizeMath(raw)
  if (!tokens || tokens.length === 0) return null

  var parsed = parseMathTokens(tokens)
  if (!parsed || !isFinite(parsed.value)) return null

  return parsed.value
}

// The grammar shared by every "<amount> <x> to <y>" search. Currency and units
// differ only in what they will accept for x and y, so the splitting, the
// connectors and the calculator-parsed amount are written once here and the
// caller passes in a resolver.
//
// `resolve(fromToken, toToken)` returns `{ from, to }` -- whatever the caller
// wants to carry forward -- or null to reject the pair. Rejecting is how two
// tables that share a word stay out of each other's way.
//
// Returns { amount, from, to } or null, and bails on the first thing it cannot
// name, since most of what is typed here is not a conversion at all.
function parseConversionQuery(query, resolve) {
  var text = String(query || "").trim()
  if (text.charAt(text.length - 1) === "=") text = text.slice(0, -1).trim()
  if (!text) return null

  var split = splitConversionQuery(text)
  if (!split) return null

  var heads = conversionHeadSplits(split.head)
  for (var i = 0; i < heads.length; i++) {
    var pair = resolve(heads[i].code, split.to)
    if (!pair) continue

    var amount = conversionAmount(heads[i].amount)
    if (amount === null) continue

    return { amount: amount, from: pair.from, to: pair.to }
  }

  return null
}

function parseCurrencyQuery(query) {
  return parseConversionQuery(query, function(fromToken, toToken) {
    var from = currencyCodeFor(fromToken)
    if (!from) return null
    var to = currencyCodeFor(toToken)
    if (!to) return null
    return { from: from, to: to }
  })
}

// The snapshot is one base-relative table, so any cross rate is the ratio of
// two of its entries and no second request is needed to get one.
function convertCurrency(parsed, rates) {
  if (!parsed || !rates) return null

  var from = rates[parsed.from]
  var to = rates[parsed.to]
  if (typeof from !== "number" || typeof to !== "number") return null
  if (!(from > 0) || !(to > 0)) return null

  var rate = to / from
  var value = parsed.amount * rate
  if (!isFinite(value)) return null

  return { value: value, rate: rate }
}

// Money reads in two decimals. An amount that rounds away to nothing there is
// not an answer, so small ones keep digits until they say something.
function formatCurrencyValue(value) {
  if (typeof value !== "number" || !isFinite(value)) return ""

  var magnitude = Math.abs(value)
  var digits = 2
  if (magnitude > 0 && magnitude < 0.01)
    digits = Math.min(10, 2 + Math.ceil(-Math.log(magnitude) / Math.LN10))

  var text = value.toFixed(digits)
  if (digits > 2) text = text.replace(/0+$/, "").replace(/\.$/, "")
  return /^-0(\.0*)?$/.test(text) ? text.slice(1) : text
}

// The rate is a fact about the pair rather than an amount of money, so it
// keeps significant digits instead of decimal places: 0.00000123, not 0.00.
// Five of them, because it rides along in a row that is one line wide and the
// converted amount above it is where the precision actually matters.
function formatCurrencyRate(rate) {
  if (typeof rate !== "number" || !isFinite(rate) || rate <= 0) return ""
  return String(parseFloat(rate.toPrecision(5)))
}

// Accepts what either of the usual free rate sources answers with -- the
// exchangerate-api shape (base_code, time_last_update_unix) and the
// frankfurter/ECB one (base, date) -- and normalises it to one snapshot.
function parseCurrencyRates(text) {
  var payload = null
  try { payload = JSON.parse(String(text || "")) } catch (e) { return null }
  if (!payload || !payload.rates || typeof payload.rates !== "object") return null

  var base = String(payload.base_code || payload.base || "").toUpperCase()
  var rates = {}
  var count = 0

  for (var code in payload.rates) {
    if (!Object.prototype.hasOwnProperty.call(payload.rates, code)) continue
    var value = payload.rates[code]
    if (typeof value !== "number" || !isFinite(value) || value <= 0) continue
    rates[String(code).toUpperCase()] = value
    count += 1
  }

  if (count === 0) return null
  // Sources differ on whether the base is one of its own rates. It is 1.
  if (base && !currencyHas(rates, base)) { rates[base] = 1; count += 1 }

  return {
    base: base,
    rates: rates,
    count: count,
    updated: Number(payload.time_last_update_unix) || 0,
    nextUpdate: Number(payload.time_next_update_unix) || 0,
    date: String(payload.date || "")
  }
}

// Rates move once a day. The source says when it will next publish, so honour
// that when it does and fall back to the age of what we have when it doesn't.
function currencyRatesStale(snapshot, nowSeconds) {
  if (!snapshot || !snapshot.rates || !snapshot.count) return true
  if (snapshot.nextUpdate > 0) return nowSeconds >= snapshot.nextUpdate
  if (snapshot.updated > 0) return nowSeconds - snapshot.updated >= 12 * 3600
  return true
}

// --- Links -------------------------------------------------------------------
// A launcher that cannot open a link has a hole in it, and the search that
// matched nothing is the one most likely to have been a URL pasted in or a
// thing to go and look up. Both are answered as rows like any other.

var URL_SCHEMES = ["http", "https", "ftp", "ftps"]

// Only top level domains worth guessing at. The list is deliberately short of
// the ones that double as file extensions -- .sh, .md, .js, .rs, .pl, .py, .go
// are all real TLDs, and on this machine "install.sh" and "MenuModel.js" are
// typed far more often than a link to Saint Helena.
var URL_TLDS = (
  "com org net edu gov mil int io dev app co me ai gg xyz info biz online " +
  "site tech cloud page link live news blog shop store tv fm us uk eu de fr " +
  "nl lt lv ee se fi dk es ch at be ie pt cz hu ro bg gr tr ua ca mx br " +
  "ar cl au nz jp cn kr sg hk tw za il ae"
).split(" ")

function urlTldKnown(tld) {
  return URL_TLDS.indexOf(tld) >= 0
}

// { url, display } for a query that is a link, or null for one that is not.
// A link has no spaces in it, which throws out most of what gets typed here
// before any of the rest has to be decided.
function parseUrlQuery(query) {
  var text = String(query || "").trim()
  if (!text || /\s/.test(text)) return null

  var scheme = text.match(/^([a-z][a-z0-9+.-]*):\/\/(\S+)$/i)
  if (scheme) {
    if (URL_SCHEMES.indexOf(scheme[1].toLowerCase()) < 0) return null
    return { url: text, display: scheme[2] }
  }

  // localhost and the loopback addresses: most of what a developer types that
  // is a link without looking like one.
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/\S*)?$/i.test(text))
    return { url: "http://" + text, display: text }

  var domain = text.match(/^([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::\d+)?(?:\/\S*)?$/i)
  if (!domain) return null

  var labels = domain[1].split(".")
  if (!urlTldKnown(labels[labels.length - 1].toLowerCase())) return null

  return { url: "https://" + text, display: text }
}

// The search engine is a template with a {query} slot rather than a base URL,
// so swapping DuckDuckGo for anything else stays a one-line change however
// that engine spells its parameters.
function webSearchUrl(query, template) {
  var text = String(query || "").trim()
  var url = String(template || "")
  if (!text || url.indexOf("{query}") < 0) return ""
  return url.split("{query}").join(encodeURIComponent(text))
}

// --- Units -------------------------------------------------------------------
// The same grammar as currency, answered from a table instead of a server.
// Every ratio unit is a factor against the base unit of its dimension, so a
// conversion is two multiplications. Temperature is the exception: its scales
// disagree about where zero is, so it converts through kelvin by hand.

var UNITS = ({})

// Every unit once, in the order defined, for stepping through a dimension
// (Up/Down on a unit field of an answer form). `name` is the first spelling,
// which is one unitFor reads back -- unlike the symbol, which can be "m/s".
var UNIT_ORDER = []

function defineUnit(dimension, factor, symbol, names) {
  var list = names.split(" ")
  var unit = { dimension: dimension, factor: factor, symbol: symbol, name: list[0] }
  for (var i = 0; i < list.length; i++) UNITS[list[i]] = unit
  UNIT_ORDER.push(unit)
}

function defineTemperature(symbol, names, toKelvin, fromKelvin) {
  var list = names.split(" ")
  var unit = { dimension: "temperature", symbol: symbol, name: list[0], toKelvin: toKelvin, fromKelvin: fromKelvin }
  for (var i = 0; i < list.length; i++) UNITS[list[i]] = unit
  UNIT_ORDER.push(unit)
}

// Length, against the metre.
defineUnit("length", 0.001, "mm", "mm millimetre millimetres millimeter millimeters")
defineUnit("length", 0.01, "cm", "cm centimetre centimetres centimeter centimeters")
defineUnit("length", 1, "m", "m metre metres meter meters")
defineUnit("length", 1000, "km", "km kilometre kilometres kilometer kilometers")
defineUnit("length", 0.0254, "in", "in inch inches")
defineUnit("length", 0.3048, "ft", "ft foot feet")
defineUnit("length", 0.9144, "yd", "yd yard yards")
defineUnit("length", 1609.344, "mi", "mi mile miles")
defineUnit("length", 1852, "nmi", "nmi nauticalmile nauticalmiles")

// Mass, against the kilogram.
defineUnit("mass", 0.000001, "mg", "mg milligram milligrams")
defineUnit("mass", 0.001, "g", "g gram grams")
defineUnit("mass", 1, "kg", "kg kilogram kilograms kilo kilos")
defineUnit("mass", 1000, "t", "t tonne tonnes")
defineUnit("mass", 0.028349523125, "oz", "oz ounce ounces")
defineUnit("mass", 0.45359237, "lb", "lb lbs pound pounds")
defineUnit("mass", 6.35029318, "st", "st stone stones")

// Volume, against the litre. The gallon and its subdivisions are the US ones,
// which is the reading anyone typing "gal" into a Linux menu almost certainly
// wants; the imperial gallon is spelled out.
defineUnit("volume", 0.001, "ml", "ml millilitre millilitres milliliter milliliters")
defineUnit("volume", 0.01, "cl", "cl centilitre centilitres")
defineUnit("volume", 0.1, "dl", "dl decilitre decilitres")
defineUnit("volume", 1, "l", "l litre litres liter liters")
defineUnit("volume", 3.785411784, "gal", "gal gallon gallons")
defineUnit("volume", 4.54609, "impgal", "impgal imperialgallon")
defineUnit("volume", 0.946352946, "qt", "qt quart quarts")
defineUnit("volume", 0.473176473, "pt", "pt pint pints")
defineUnit("volume", 0.2365882365, "cup", "cup cups")
defineUnit("volume", 0.0295735295625, "floz", "floz fluidounce fluidounces")
defineUnit("volume", 0.01478676478125, "tbsp", "tbsp tablespoon tablespoons")
defineUnit("volume", 0.00492892159375, "tsp", "tsp teaspoon teaspoons")

// Data, against the byte. Both the decimal and the binary ladders, because
// the difference between them is most of why anyone asks.
defineUnit("data", 0.125, "bit", "bit bits")
defineUnit("data", 1, "B", "b byte bytes")
defineUnit("data", 1000, "kB", "kb kilobyte kilobytes")
defineUnit("data", 1000000, "MB", "mb megabyte megabytes")
defineUnit("data", 1000000000, "GB", "gb gigabyte gigabytes")
defineUnit("data", 1000000000000, "TB", "tb terabyte terabytes")
defineUnit("data", 1024, "KiB", "kib kibibyte kibibytes")
defineUnit("data", 1048576, "MiB", "mib mebibyte mebibytes")
defineUnit("data", 1073741824, "GiB", "gib gibibyte gibibytes")
defineUnit("data", 1099511627776, "TiB", "tib tebibyte tebibytes")

// Speed, against the metre per second. Spelled without the slash: the grammar
// keeps "/" for arithmetic, so "km/h" could never reach this table.
defineUnit("speed", 1, "m/s", "mps")
defineUnit("speed", 0.2777777777777778, "km/h", "kmh kph")
defineUnit("speed", 0.44704, "mph", "mph")
defineUnit("speed", 0.5144444444444445, "kn", "kn knot knots")

// Time, against the second. The year is the Julian one, at 365.25 days.
defineUnit("time", 0.001, "ms", "ms millisecond milliseconds")
defineUnit("time", 1, "s", "s sec secs second seconds")
defineUnit("time", 60, "min", "min mins minute minutes")
defineUnit("time", 3600, "h", "h hr hrs hour hours")
defineUnit("time", 86400, "d", "d day days")
defineUnit("time", 604800, "wk", "wk week weeks")
defineUnit("time", 31557600, "yr", "yr year years")

// Area, against the square metre.
defineUnit("area", 1, "m²", "m2 sqm squaremetre squaremeter")
defineUnit("area", 1000000, "km²", "km2 sqkm")
defineUnit("area", 0.09290304, "ft²", "ft2 sqft squarefoot squarefeet")
defineUnit("area", 2589988.110336, "mi²", "mi2 sqmi")
defineUnit("area", 10000, "ha", "ha hectare hectares")
defineUnit("area", 4046.8564224, "acre", "acre acres")

defineTemperature("°C", "c celsius centigrade",
  function(v) { return v + 273.15 },
  function(k) { return k - 273.15 })
defineTemperature("°F", "f fahrenheit",
  function(v) { return (v - 32) * 5 / 9 + 273.15 },
  function(k) { return (k - 273.15) * 9 / 5 + 32 })
defineTemperature("K", "k kelvin",
  function(v) { return v },
  function(k) { return k })

// The degree sign is how a temperature is usually written and never how it is
// stored, so it comes off before the lookup.
function unitFor(token) {
  var name = String(token || "").trim().toLowerCase().replace(/^°/, "")
  if (!name) return null
  return Object.prototype.hasOwnProperty.call(UNITS, name) ? UNITS[name] : null
}

// Resolves only when both sides measure the same thing. That is what keeps
// this table and the currency one out of each other's way: "cup" is a volume
// here and the Cuban peso there, and only the pair it appears in says which.
// It also throws out the nonsense pairs -- "5 kg to km" has no answer.
function resolveUnitPair(fromToken, toToken) {
  var from = unitFor(fromToken)
  if (!from) return null

  var to = unitFor(toToken)
  if (!to || to.dimension !== from.dimension) return null

  return { from: from, to: to }
}

function parseUnitQuery(query) {
  return parseConversionQuery(query, resolveUnitPair)
}

function convertUnit(parsed) {
  if (!parsed || !parsed.from || !parsed.to) return null

  var value = parsed.from.dimension === "temperature"
    ? parsed.to.fromKelvin(parsed.from.toKelvin(parsed.amount))
    : parsed.amount * parsed.from.factor / parsed.to.factor

  if (typeof value !== "number" || !isFinite(value)) return null

  // The ratio between the two units, which is worth showing for everything
  // except temperature, where there isn't one.
  var rate = parsed.from.dimension === "temperature"
    ? 0
    : parsed.from.factor / parsed.to.factor

  return { value: value, rate: rate }
}

// Six significant digits: past what anyone measured to get the number in, and
// short of the noise that 0.1 + 0.2 leaves behind.
function formatUnitValue(value) {
  if (typeof value !== "number" || !isFinite(value)) return ""
  var text = String(parseFloat(value.toPrecision(6)))
  return text === "-0" ? "0" : text
}

// --- Percentages and work time -----------------------------------------------
// The sums people otherwise open a spreadsheet for: "$30 + 20%", "20% off 50",
// "50 as a % of 200", "40 hours in work days". Each is a short fixed sentence
// with numbers in it, so each is one regular expression whose capture groups
// cover the whole query end to end. That partition is what lets the same match
// both answer the query and say where its numbers sit on the search line --
// which is what the answer forms below are made of.

var FORM_NUMBER = "(?:\\d+(?:[.,]\\d+)?|[.,]\\d+)"
var FORM_MONEY = "[$€£¥₹]?"
var FORM_CODE = "[^\\s0-9.,()+\\-*\\/%^=]+"
var FORM_CONNECTOR = "(?:\\s+(?:to|into|in|as)\\s+|\\s*(?:->|=>|→)\\s*)"

function compileForm(pattern) {
  return new RegExp(pattern
    .replace(/\{N\}/g, FORM_NUMBER)
    .replace(/\{M\}/g, FORM_MONEY)
    .replace(/\{C\}/g, FORM_CODE)
    .replace(/\{TO\}/g, FORM_CONNECTOR), "i")
}

// A number as typed by hand, with either decimal mark: "2.5" or "2,5". The one
// spelling that reads both ways -- "1,000" -- reads as neither, which is the
// line the calculator draws too.
function parseLooseNumber(text) {
  var raw = String(text === undefined || text === null ? "" : text).trim()
  if (!new RegExp("^" + FORM_NUMBER + "$").test(raw)) return null
  if (/^\d+,\d{3}$/.test(raw)) return null
  var value = parseFloat(raw.replace(",", "."))
  return isFinite(value) ? value : null
}

// The part of the search line an answer reads -- past a leading "/" and short
// of a trailing "=" -- and the offset it starts at, so a span found in the
// body maps back onto the line as typed.
function answerBody(text) {
  var src = String(text || "")
  var lead = src.match(/^\s*\/?\s*/)[0].length
  var tail = src.slice(lead).match(/\s*=?\s*$/)[0].length
  return { start: lead, text: src.slice(lead, src.length - tail) }
}

// Where each capture group of a full-length match sits, offset onto the line.
// Index 0 is unused so the list lines up with the groups. Null when the
// groups do not tile the match, which would make every span after it wrong.
function formGroupSpans(match, offset) {
  var spans = [null]
  var at = offset
  for (var i = 1; i < match.length; i++) {
    var length = (match[i] || "").length
    spans.push({ start: at, end: at + length })
    at += length
  }
  return at === offset + match[0].length ? spans : null
}

// `a` and `b` are the groups holding the two numbers, `money` the one holding
// a currency symbol to carry over onto the answer, `code` an optional
// currency code after the amount ("100 eur - 10%"), checked against the
// currency table before the form counts. `to` is an optional target
// currency ("100 eur - 10% to usd"): the sum is worked out in the source
// currency and converted by the caller, which holds the rates.
var PERCENT_FORMS = [
  { op: "add", re: compileForm("^({M})({N})(\\s*{C})?(\\s*\\+\\s*)({N})(\\s*%)(?:({TO})({C}))?$"), money: 1, a: 2, code: 3, b: 5, to: 8 },
  { op: "sub", re: compileForm("^({M})({N})(\\s*{C})?(\\s*[-−]\\s*)({N})(\\s*%)(?:({TO})({C}))?$"), money: 1, a: 2, code: 3, b: 5, to: 8 },
  { op: "off", re: compileForm("^({N})(\\s*%\\s*off\\s+)({M})({N})(\\s*{C})?(?:({TO})({C}))?$"), money: 3, a: 1, b: 4, code: 5, to: 7 },
  { op: "of", re: compileForm("^({N})(\\s*%\\s*of\\s+)({M})({N})(\\s*{C})?(?:({TO})({C}))?$"), money: 3, a: 1, b: 4, code: 5, to: 7 },
  { op: "on", re: compileForm("^({N})(\\s*%\\s*on\\s+)({M})({N})(\\s*{C})?(?:({TO})({C}))?$"), money: 3, a: 1, b: 4, code: 5, to: 7 },
  { op: "ratio", re: compileForm("^({M})({N})(\\s+(?:as\\s+(?:an?\\s+)?|is\\s+what\\s+)(?:%|percent(?:age)?)\\s+of\\s+)({M})({N})$"),
    money: 0, a: 2, b: 5 }
]

function percentForm(text) {
  var body = answerBody(text)
  if (!body.text) return null
  for (var i = 0; i < PERCENT_FORMS.length; i++) {
    var match = body.text.match(PERCENT_FORMS[i].re)
    if (!match) continue
    var codeText = PERCENT_FORMS[i].code ? (match[PERCENT_FORMS[i].code] || "") : ""
    var code = codeText ? currencyCodeFor(codeText) : ""
    // A word after the amount that is no currency: not a percentage sum.
    if (codeText && !code) return null
    // "€100 eur" says the currency twice.
    if (code && PERCENT_FORMS[i].money && match[PERCENT_FORMS[i].money]) return null
    var toText = PERCENT_FORMS[i].to ? (match[PERCENT_FORMS[i].to] || "") : ""
    var to = toText ? currencyCodeFor(toText) : ""
    // A target needs a known currency on both sides; a symbol counts as one.
    var from = code || (PERCENT_FORMS[i].money ? currencyCodeFor(match[PERCENT_FORMS[i].money] || "") : "")
    if (toText && (!to || !from)) return null
    return { form: PERCENT_FORMS[i], match: match, start: body.start, code: code, from: from, to: to }
  }
  return null
}

// strings: what Menu.qml passes in to write an answer's detail line in the
// display language, { t(key, english), tn(key, count, forms) }. Only the
// details: what an answer copies, and the units it is written in, stay as
// they are. Without it the English text stands, which the Node tests check.
function answerText(strings) {
  return strings && typeof strings.t === "function" ? strings : {
    t: function(key, english) { return english },
    tn: function(key, count, forms) { return count === 1 ? forms.one : forms.other }
  }
}

// %1, %2, ... filled from args in one pass.
function fillText(text, args) {
  return String(text).replace(/%(\d)/g, function(hole, n) {
    var i = Number(n) - 1
    return i >= 0 && i < args.length ? String(args[i]) : hole
  })
}

// { value, label, detail, copy } for a percentage sum, or null. A currency
// symbol typed on the amount stays on the answer; the copied value is the
// number alone, ready to paste into something that does its own formatting.
function evaluatePercent(query, strings) {
  var text = answerText(strings)
  var found = percentForm(query)
  if (!found) return null

  var form = found.form
  var a = parseLooseNumber(found.match[form.a])
  var b = parseLooseNumber(found.match[form.b])
  if (a === null || b === null) return null

  var money = form.money ? found.match[form.money] : ""
  // A code reads after the number: "90 EUR", like the currency answers.
  var unit = found.code ? " " + found.code : ""
  var value = 0
  var detail = ""
  if (form.op === "add" || form.op === "sub") {
    var share = a * b / 100
    value = form.op === "add" ? a + share : a - share
    detail = fillText(text.t("answers.percentOfIs", "%1% of %2 is %3"),
                      [formatMathResult(b), money + formatMathResult(a) + unit, money + formatMathResult(share) + unit])
  } else if (form.op === "off" || form.op === "on" || form.op === "of") {
    var part = b * a / 100
    value = form.op === "off" ? b - part : form.op === "on" ? b + part : part
    detail = form.op === "of"
      ? fillText(text.t("answers.percentOf", "%1% of %2"), [formatMathResult(a), money + formatMathResult(b) + unit])
      : fillText(form.op === "off" ? text.t("answers.saves", "Saves %1") : text.t("answers.adds", "Adds %1"),
                 [money + formatMathResult(part) + unit])
  } else {
    if (b === 0) return null
    value = a / b * 100
    detail = fillText(text.t("answers.ratioOf", "%1 of %2"), [formatMathResult(a), formatMathResult(b)])
  }

  var number = formatMathResult(value)
  if (!number) return null
  var ratio = form.op === "ratio"
  return {
    value: value,
    label: ratio ? number + "%" : money + number + unit,
    // Set when the sum is to be converted: "100 eur - 10% to usd".
    from: found.to ? found.from : "",
    to: found.to || "",
    detail: detail,
    copy: ratio ? number + "%" : number
  }
}

// Work time: hours against an 8-hour day and a 5-day week. A question about
// work time always names a work day or week, which is what keeps "40 hours in
// days" an ordinary (calendar) unit conversion.
var WORK_HOURS_PER_DAY = 8
var WORK_DAYS_PER_WEEK = 5

var WORK_TIME_UNITS = [
  { id: "hours", hours: 1, one: "hour", many: "hours", re: /^(?:h|hrs?|hours?)$/i },
  { id: "days", hours: WORK_HOURS_PER_DAY, one: "work day", many: "work days", re: /^(?:work(?:ing)?\s*days?|wd)$/i },
  { id: "weeks", hours: WORK_HOURS_PER_DAY * WORK_DAYS_PER_WEEK, one: "work week", many: "work weeks",
    re: /^(?:work(?:ing)?\s*weeks?|ww)$/i }
]

var WORK_UNIT_PATTERN = "(?:h|hrs?|hours?|work(?:ing)?\\s*days?|wd|work(?:ing)?\\s*weeks?|ww)"
var WORK_TIME_FORM = compileForm("^({N})(\\s*)(" + WORK_UNIT_PATTERN + ")({TO})(" + WORK_UNIT_PATTERN + ")$")

function workTimeUnit(token) {
  var raw = String(token || "").trim()
  for (var i = 0; i < WORK_TIME_UNITS.length; i++)
    if (WORK_TIME_UNITS[i].re.test(raw)) return WORK_TIME_UNITS[i]
  return null
}

function workTimeForm(text) {
  var body = answerBody(text)
  var match = body.text.match(WORK_TIME_FORM)
  if (!match) return null
  var from = workTimeUnit(match[3])
  var to = workTimeUnit(match[5])
  if (!from || !to || from.id === to.id) return null
  if (from.id === "hours" && to.id === "hours") return null
  return { match: match, start: body.start, from: from, to: to }
}

// { value, label, detail, copy } for "40 hours in work days", or null.
// strings: see answerText; the detail's assumption is translated.
function evaluateWorkTime(query, strings) {
  var found = workTimeForm(query)
  if (!found) return null
  var amount = parseLooseNumber(found.match[1])
  if (amount === null) return null

  var value = amount * found.from.hours / found.to.hours
  var number = formatMathResult(value)
  if (!number) return null
  return {
    value: value,
    label: number + " " + (value === 1 ? found.to.one : found.to.many),
    detail: formatMathResult(amount) + " " + (amount === 1 ? found.from.one : found.from.many) + " · "
          + fillText(answerText(strings).t("answers.workWeek", "%1 h/day, %2 days/week"), [WORK_HOURS_PER_DAY, WORK_DAYS_PER_WEEK]),
    copy: number
  }
}

// --- Answer forms ------------------------------------------------------------
// A recognised conversion or sum turns the search line into a form: its values
// are fields the keyboard can step between and retype one at a time, so
// changing the amount in "100 eur to usd" does not mean retyping the rest.
// The line itself stays the only state -- a field is a span of it, and editing
// one splices the line -- so search, history and the answer rows never learn
// the form exists.

var CONVERSION_FORMS = [
  // "100 eur to usd", "5ft in cm"
  { re: compileForm("^({N})(\\s*)({C})({TO})({C})$"), fields: [[1, "number"], [3, "code"], [5, "code"]] },
  // "$120 to eur", "usd 100 to eur"
  { re: compileForm("^({C})(\\s*)({N})({TO})({C})$"), fields: [[1, "code"], [3, "number"], [5, "code"]] },
  // "eur to usd": the rate for one unit
  { re: compileForm("^({C})({TO})({C})$"), fields: [[1, "code"], [3, "code"]] }
]

function formFields(spans, list) {
  var fields = []
  for (var i = 0; i < list.length; i++)
    fields.push({ start: spans[list[i][0]].start, end: spans[list[i][0]].end, kind: list[i][1] })
  return fields
}

// { kind, fields: [{ start, end, kind }] } for a line that is an answer form,
// or null. Field ranges are offsets into `text` exactly as given, leading
// slash and spaces included. Field kinds: "number", "currency", "unit",
// "workunit". The form kinds are the answer kinds: "percent", "worktime",
// "currency", "unit".
function answerFormFields(text) {
  var src = String(text || "")
  var spans = null

  var percent = percentForm(src)
  if (percent && evaluatePercent(src)) {
    spans = formGroupSpans(percent.match, percent.start)
    if (!spans) return null
    var list = [[percent.form.a, "number"], [percent.form.b, "number"]]
    if (percent.code) list.push([percent.form.code, "currency"])
    if (percent.to) list.push([percent.form.to, "currency"])
    list.sort(function(x, y) { return x[0] - y[0] })
    var fields = formFields(spans, list)
    // The code's group carries the space before it; the field is the code.
    for (var f = 0; f < fields.length; f++) {
      if (fields[f].kind !== "currency") continue
      var lead = src.slice(fields[f].start, fields[f].end).match(/^\s*/)[0].length
      fields[f].start += lead
    }
    return { kind: "percent", fields: fields }
  }

  var work = workTimeForm(src)
  if (work && evaluateWorkTime(src)) {
    spans = formGroupSpans(work.match, work.start)
    if (!spans) return null
    return { kind: "worktime", fields: formFields(spans, [[1, "number"], [3, "workunit"], [5, "workunit"]]) }
  }

  var body = answerBody(src)
  if (!body.text) return null
  var kind = parseCurrencyQuery(body.text) ? "currency" : parseUnitQuery(body.text) ? "unit" : ""
  if (!kind) return null

  for (var i = 0; i < CONVERSION_FORMS.length; i++) {
    var match = body.text.match(CONVERSION_FORMS[i].re)
    if (!match) continue
    spans = formGroupSpans(match, body.start)
    if (!spans) return null
    var fields = formFields(spans, CONVERSION_FORMS[i].fields)
    for (var j = 0; j < fields.length; j++)
      if (fields[j].kind === "code") fields[j].kind = kind
    return { kind: kind, fields: fields }
  }
  return null
}

// Fields in order, each inside the line and none overlapping.
function formFieldsValid(text, fields) {
  var src = String(text || "")
  if (!(fields instanceof Array) || fields.length === 0) return false
  var at = 0
  for (var i = 0; i < fields.length; i++) {
    var field = fields[i]
    if (!field || typeof field.start !== "number" || typeof field.end !== "number") return false
    if (field.start < at || field.end < field.start || field.end > src.length) return false
    at = field.end
  }
  return true
}

// The line cut into what the prompt draws: [{ text, field }], `field` being
// the index of the field a piece is, or -1 for the text between fields. An
// empty field still gets its (empty) piece, so it can be drawn as a gap to
// type into. Spans that do not fit the line give the line as one plain piece.
function formSegments(text, fields) {
  var src = String(text || "")
  if (!formFieldsValid(src, fields)) return src ? [{ text: src, field: -1 }] : []

  var segments = []
  var at = 0
  for (var i = 0; i < fields.length; i++) {
    if (fields[i].start > at) segments.push({ text: src.slice(at, fields[i].start), field: -1 })
    segments.push({ text: src.slice(fields[i].start, fields[i].end), field: i })
    at = fields[i].end
  }
  if (at < src.length) segments.push({ text: src.slice(at), field: -1 })
  return segments
}

function sameFormShape(a, b) {
  if (a.length !== b.length) return false
  for (var i = 0; i < a.length; i++)
    if ((a[i].kind === "number") !== (b[i].kind === "number")) return false
  return true
}

// Replace field `index` with `replacement`. Returns { text, kind, fields,
// parsed }, or null for spans that do not fit the line.
//
// The fields after the edited one shift by however much it grew or shrank. A
// half-typed field ("" or "1.") usually leaves the line no longer a form, and
// the shifted spans are what keep the form editable through that; once the
// line reads as the same form again, its freshly derived spans take over
// (`parsed` true), which is also how a unit field that now names money picks
// up the currency kind.
function editFormField(text, fields, index, replacement) {
  var src = String(text || "")
  if (!formFieldsValid(src, fields) || !(index >= 0 && index < fields.length)) return null

  var value = String(replacement === undefined || replacement === null ? "" : replacement)
  var field = fields[index]
  var next = src.slice(0, field.start) + value + src.slice(field.end)
  var delta = value.length - (field.end - field.start)

  var shifted = []
  for (var i = 0; i < fields.length; i++) {
    var f = fields[i]
    if (i < index) shifted.push({ start: f.start, end: f.end, kind: f.kind })
    else if (i === index) shifted.push({ start: f.start, end: f.start + value.length, kind: f.kind })
    else shifted.push({ start: f.start + delta, end: f.end + delta, kind: f.kind })
  }

  var fresh = answerFormFields(next)
  if (fresh && sameFormShape(fresh.fields, shifted))
    return { text: next, kind: fresh.kind, fields: fresh.fields, parsed: true }
  return { text: next, kind: "", fields: shifted, parsed: false }
}

// The codes Up/Down steps a currency field through. Short on purpose: these
// are the ones worth reaching by arrow key, and any other is a few letters.
var FORM_CURRENCIES = ["EUR", "USD", "GBP", "CHF", "CZK", "PLN", "HUF", "SEK", "NOK", "DKK", "JPY", "CNY", "CAD", "AUD"]

function cycleIn(list, index, step) {
  if (list.length === 0) return ""
  if (index < 0) return step > 0 ? list[0] : list[list.length - 1]
  return list[((index + step) % list.length + list.length) % list.length]
}

// The next value for a field on Up (step 1) or Down (step -1), or "" when
// there is nothing sensible to step to. Numbers step by one and keep a typed
// decimal comma; currency walks FORM_CURRENCIES (an unknown code starts it);
// a unit walks the other units of its own dimension, so the pair stays one
// that converts.
function cycleFormValue(kind, value, step) {
  var direction = step < 0 ? -1 : 1
  var raw = String(value === undefined || value === null ? "" : value).trim()

  if (kind === "number") {
    var number = parseLooseNumber(raw)
    if (number === null) return ""
    var stepped = formatMathResult(number + direction)
    return raw.indexOf(",") >= 0 ? stepped.replace(".", ",") : stepped
  }

  if (kind === "currency")
    return cycleIn(FORM_CURRENCIES, FORM_CURRENCIES.indexOf(currencyCodeFor(raw)), direction)

  if (kind === "unit") {
    var unit = unitFor(raw)
    if (!unit) return ""
    var same = []
    for (var i = 0; i < UNIT_ORDER.length; i++)
      if (UNIT_ORDER[i].dimension === unit.dimension) same.push(UNIT_ORDER[i])
    var nextUnit = cycleIn(same, same.indexOf(unit), direction)
    return nextUnit ? nextUnit.name : ""
  }

  if (kind === "workunit") {
    var names = []
    for (var j = 0; j < WORK_TIME_UNITS.length; j++) names.push(WORK_TIME_UNITS[j].many)
    return cycleIn(names, WORK_TIME_UNITS.indexOf(workTimeUnit(raw)), direction)
  }

  return ""
}

// --- Utilities ---------------------------------------------------------------
// The small answers a terminal gets opened for: a UUID, a base64 round trip, a
// digest, an epoch read back as a date, a throwaway password. Each is a
// keyword and the rest of the line, and each is computed here rather than
// shelled out -- the argument is whatever was typed into a search field, and
// the calculator's rule about not letting that reach the shell holds here too.

// UTF-8 in and out, so text outside ASCII survives a base64 or digest round
// trip instead of being mangled a byte at a time.
function utf8Bytes(text) {
  var source = String(text)
  var bytes = []

  for (var i = 0; i < source.length; i++) {
    var code = source.charCodeAt(i)

    if (code < 0x80) {
      bytes.push(code)
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f))
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < source.length) {
      var low = source.charCodeAt(i + 1)
      var full = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00)
      i += 1
      bytes.push(0xf0 | (full >> 18), 0x80 | ((full >> 12) & 0x3f),
                 0x80 | ((full >> 6) & 0x3f), 0x80 | (full & 0x3f))
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f))
    }
  }

  return bytes
}

function utf8Text(bytes) {
  var out = ""
  var i = 0

  while (i < bytes.length) {
    var byte = bytes[i]
    var code = 0
    var extra = 0

    if (byte < 0x80) { code = byte; extra = 0 }
    else if ((byte & 0xe0) === 0xc0) { code = byte & 0x1f; extra = 1 }
    else if ((byte & 0xf0) === 0xe0) { code = byte & 0x0f; extra = 2 }
    else if ((byte & 0xf8) === 0xf0) { code = byte & 0x07; extra = 3 }
    else return null

    if (i + extra >= bytes.length) return null
    for (var k = 1; k <= extra; k++) {
      var next = bytes[i + k]
      if ((next & 0xc0) !== 0x80) return null
      code = (code << 6) | (next & 0x3f)
    }
    i += extra + 1

    if (code > 0xffff) {
      code -= 0x10000
      out += String.fromCharCode(0xd800 + (code >> 10), 0xdc00 + (code & 0x3ff))
    } else {
      out += String.fromCharCode(code)
    }
  }

  return out
}

// QML's JavaScript has no btoa/atob -- those belong to the browser -- so the
// codec is spelled out.
var BASE64_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

function base64Encode(text) {
  var bytes = utf8Bytes(text)
  var out = ""

  for (var i = 0; i < bytes.length; i += 3) {
    var remaining = bytes.length - i
    var chunk = (bytes[i] << 16) | ((remaining > 1 ? bytes[i + 1] : 0) << 8) | (remaining > 2 ? bytes[i + 2] : 0)
    out += BASE64_ALPHABET.charAt((chunk >> 18) & 0x3f)
    out += BASE64_ALPHABET.charAt((chunk >> 12) & 0x3f)
    out += remaining > 1 ? BASE64_ALPHABET.charAt((chunk >> 6) & 0x3f) : "="
    out += remaining > 2 ? BASE64_ALPHABET.charAt(chunk & 0x3f) : "="
  }

  return out
}

// "" for anything that is not base64, which is most of what gets typed while
// a base64 string is still being typed.
function base64Decode(text) {
  var source = String(text || "").replace(/\s+/g, "").replace(/=+$/, "")
  if (!source || /[^A-Za-z0-9+/]/.test(source) || source.length % 4 === 1) return ""

  var bytes = []
  var buffer = 0
  var bits = 0

  for (var i = 0; i < source.length; i++) {
    buffer = (buffer << 6) | BASE64_ALPHABET.indexOf(source.charAt(i))
    bits += 6
    if (bits >= 8) {
      bits -= 8
      bytes.push((buffer >> bits) & 0xff)
    }
  }

  var decoded = utf8Text(bytes)
  return decoded === null ? "" : decoded
}

var SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
]

function sha256RotateRight(value, count) {
  return ((value >>> count) | (value << (32 - count))) >>> 0
}

function sha256Hex(text) {
  var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
           0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
  var bytes = utf8Bytes(text)
  var bitLength = bytes.length * 8

  bytes = bytes.slice(0)
  bytes.push(0x80)
  while (bytes.length % 64 !== 56) bytes.push(0)
  // The length goes in as 64 bits big-endian. Anything typed into a search
  // field is far short of 2^32 bits, so the high word is always zero.
  bytes.push(0, 0, 0, 0,
             (bitLength >>> 24) & 0xff, (bitLength >>> 16) & 0xff,
             (bitLength >>> 8) & 0xff, bitLength & 0xff)

  var w = new Array(64)

  for (var offset = 0; offset < bytes.length; offset += 64) {
    for (var i = 0; i < 16; i++) {
      w[i] = ((bytes[offset + i * 4] << 24) | (bytes[offset + i * 4 + 1] << 16)
            | (bytes[offset + i * 4 + 2] << 8) | bytes[offset + i * 4 + 3]) >>> 0
    }
    for (i = 16; i < 64; i++) {
      var s0 = (sha256RotateRight(w[i - 15], 7) ^ sha256RotateRight(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0
      var s1 = (sha256RotateRight(w[i - 2], 17) ^ sha256RotateRight(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0
    }

    var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7]

    for (i = 0; i < 64; i++) {
      var S1 = (sha256RotateRight(e, 6) ^ sha256RotateRight(e, 11) ^ sha256RotateRight(e, 25)) >>> 0
      var ch = ((e & f) ^ (~e & g)) >>> 0
      var temp1 = (hh + S1 + ch + SHA256_K[i] + w[i]) >>> 0
      var S0 = (sha256RotateRight(a, 2) ^ sha256RotateRight(a, 13) ^ sha256RotateRight(a, 22)) >>> 0
      var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0
      var temp2 = (S0 + maj) >>> 0

      hh = g; g = f; f = e
      e = (d + temp1) >>> 0
      d = c; c = b; b = a
      a = (temp1 + temp2) >>> 0
    }

    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + b) >>> 0
    h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0
    h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0
  }

  var out = ""
  for (i = 0; i < 8; i++) {
    var hex = h[i].toString(16)
    while (hex.length < 8) hex = "0" + hex
    out += hex
  }

  return out
}

// Version 4, from bytes the caller got somewhere better than Math.random.
function uuidFromBytes(bytes) {
  if (!bytes || bytes.length < 16) return ""

  var b = bytes.slice(0, 16)
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80

  var hex = []
  for (var i = 0; i < 16; i++) hex.push((b[i] < 16 ? "0" : "") + b[i].toString(16))

  return hex.slice(0, 4).join("") + "-" + hex.slice(4, 6).join("") + "-"
       + hex.slice(6, 8).join("") + "-" + hex.slice(8, 10).join("") + "-"
       + hex.slice(10, 16).join("")
}

// No l/I/1 or O/0: a password gets read off a screen and typed somewhere else
// at least once.
var PASSWORD_ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%^&*-_=+?"

// "" when the bytes ran out, which tells the caller to go and get more rather
// than quietly returning a shorter password than was asked for.
function passwordFromBytes(bytes, length) {
  if (!bytes || !(length > 0)) return ""

  var alphabet = PASSWORD_ALPHABET
  // Bytes past the last whole multiple of the alphabet would make the
  // characters at the start of it slightly likelier, so they are thrown away
  // rather than folded back in with a modulo.
  var limit = Math.floor(256 / alphabet.length) * alphabet.length
  var out = ""

  for (var i = 0; i < bytes.length && out.length < length; i++) {
    if (bytes[i] >= limit) continue
    out += alphabet.charAt(bytes[i] % alphabet.length)
  }

  return out.length === length ? out : ""
}

var UTILITY_KEYWORDS = ("uuid base64 b64 b64d unbase64 urlencode urldecode "
  + "sha256 epoch password").split(" ")

// { keyword, argument } for a query that opens with one of the keywords, or
// null. The keyword has to be the whole first word -- "passwords" is a search
// for the menu, not a request for one.
function parseUtilityQuery(query) {
  var text = String(query || "").trim()
  if (!text) return null

  var match = text.match(/^([a-z0-9]+)(?:\s+([\s\S]*))?$/i)
  if (!match) return null

  var keyword = match[1].toLowerCase()
  if (UTILITY_KEYWORDS.indexOf(keyword) < 0) return null

  return { keyword: keyword, argument: (match[2] || "").trim() }
}

// Epoch seconds, milliseconds or neither. Ten digits is a timestamp in
// seconds and thirteen is one in milliseconds; the split at 1e11 tells them
// apart without either having to be spelled out.
function epochMilliseconds(argument) {
  var raw = String(argument || "").trim()
  if (!/^\d{1,15}$/.test(raw)) return null

  var value = parseInt(raw, 10)
  if (!isFinite(value) || value <= 0) return null

  return value < 100000000000 ? value * 1000 : value
}

// --- Processes ---------------------------------------------------------------
// Keyword-gated deliberately: "kill" has to be typed before anything goes and
// lists processes, so an ordinary search never forks `ps` on a keystroke.

function parseKillQuery(query) {
  var match = String(query || "").trim().match(/^kill\s+(\S[\s\S]*)$/i)
  return match ? match[1].trim() : null
}

// The process list the kill answer offers, one line per process:
//   pid starttime ppid pcpu rss comm
// starttime is field 22 of /proc/<pid>/stat, the clock tick the process
// started at. A pid can be reused once its process is gone; the pair of pid
// and start time cannot, so it is what a kill row carries and what
// KILL_PROGRAM checks before it signals anything. ppid groups an app's
// helper processes under its main one. Name, ppid and start time all come
// from one read of the same stat file, so a row never pairs one process's
// name with another's identity; only the CPU and memory figures come from
// ps. The name goes last because it may contain spaces, and control
// characters in it become "?". ps sorts by CPU. The script runs under
// Menu.boundedCommand (time and byte limits).
var PROCESS_LIST_SCRIPT = "ps -eo pid=,pcpu=,rss= --sort=-pcpu | perl -ne '"
  + "my ($pid, $cpu, $rss) = /^\\s*(\\d+)\\s+([\\d.]+)\\s+(\\d+)\\s*$/ or next; "
  + "open(my $f, \"<\", \"/proc/$pid/stat\") or next; my $s = do { local $/; <$f> }; close $f; "
  + "$s =~ /^\\d+ \\((.*)\\) (.*)$/s or next; my ($name, @x) = ($1, split / /, $2); "
  + "next unless defined $x[19]; $name =~ tr/\\x00-\\x1f\\x7f/?/; "
  + "print \"$pid $x[19] $x[1] $cpu $rss $name\\n\"'"

// Processes from PROCESS_LIST_SCRIPT's output whose name contains `filter`,
// at most `limit` of them.
//
// Grouped (the default): a process whose parent has the same name is a
// helper of that parent -- a browser's renderers, a zygote's children -- so
// only the top of each such chain is listed, carrying the CPU and memory of
// the whole group and how many processes it holds. Separate instances (two
// terminals, two shells) have differently named parents and stay separate.
// Groups are ordered by their total CPU.
//
// expanded: every matching process on its own, in ps's CPU order.
function parseProcessList(text, filter, limit, expanded) {
  var needle = String(filter || "").toLowerCase()
  var lines = String(text || "").split("\n")
  var ceiling = limit > 0 ? limit : 8
  var all = []
  var byPid = {}

  for (var i = 0; i < lines.length; i++) {
    var m = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+(\d+)\s+(.+?)\s*$/.exec(lines[i])
    if (!m) continue
    var pid = parseInt(m[1], 10)
    if (!(pid > 0) || byPid[pid]) continue
    var proc = {
      pid: pid,
      start: m[2],
      ppid: parseInt(m[3], 10),
      name: m[6],
      cpu: parseFloat(m[4]) || 0,
      rss: parseInt(m[5], 10) || 0,
      count: 1
    }
    all.push(proc)
    byPid[pid] = proc
  }

  function matches(p) { return !needle || p.name.toLowerCase().indexOf(needle) >= 0 }
  function entry(p) {
    return { pid: p.pid, start: p.start, name: p.name, cpu: p.cpu, rss: p.rss, count: p.count }
  }

  var found = []
  if (expanded) {
    for (var e = 0; e < all.length && found.length < ceiling; e++)
      if (matches(all[e])) found.push(entry(all[e]))
    return found
  }

  var groups = {}
  var order = []
  for (var k = 0; k < all.length; k++) {
    var p = all[k]
    if (!matches(p)) continue
    // Up the chain while the parent carries the same name; the guard stops a
    // cycle in a listing that changed while ps read it.
    var root = p
    for (var hops = 0; hops < 64; hops++) {
      var parent = byPid[root.ppid]
      if (!parent || parent === root || parent.name !== root.name) break
      root = parent
    }
    var group = groups[root.pid]
    if (!group) {
      group = groups[root.pid] = { pid: root.pid, start: root.start, name: root.name, cpu: 0, rss: 0, count: 0 }
      order.push(group)
    }
    group.cpu += p.cpu
    group.rss += p.rss
    group.count += 1
  }

  order.sort(function(a, b) { return b.cpu - a.cpu || b.rss - a.rss })
  for (var g = 0; g < order.length && g < ceiling; g++) {
    order[g].cpu = Math.round(order[g].cpu * 10) / 10
    found.push(order[g])
  }
  return found
}

// What a kill row carries: "<pid>:<starttime>".
function killTarget(pid, start) {
  return String(pid) + ":" + String(start)
}

// Sends SIGTERM to the process a kill row named, and only to it. The row
// may be seconds old, and by the click its pid may belong to something
// else, so the pid alone is never signalled: the program opens a pidfd on
// it (pidfd_open, 434), which stays bound to whichever process held the pid
// at that moment, then checks that process's start time in /proc against
// the one listed, and signals through the pidfd (pidfd_send_signal, 424).
// A process that started before the listing and is still alive is the one
// the pidfd was opened on; a mismatch, an exited process or a kernel
// without pidfds means nothing is sent. The syscall numbers are shared by
// every architecture. Arguments arrive as argv; there is no shell.
var KILL_PROGRAM = [
  'use strict; use warnings;',
  'my ($target) = @ARGV;',
  'my ($pid, $start) = ($target // "") =~ /^(\\d+):(\\d+)$/ or exit 2;',
  'my $fd = syscall(434, $pid + 0, 0);',
  'exit 3 if $fd < 0;',
  'open(my $f, "<", "/proc/$pid/stat") or exit 3;',
  'my $s = <$f>; close $f;',
  '$s =~ s/^.*\\)\\s//s or exit 3;',
  'my @x = split / /, $s;',
  'exit 4 unless defined $x[19] && $x[19] eq $start;',
  'syscall(424, $fd, 15, 0, 0) == 0 or exit 5;',
  'exit 0;'
].join("\n")

// Resident size as ps reports it, in kilobytes, shown in whatever unit keeps
// the number readable.
function formatMemory(kilobytes) {
  if (!(kilobytes > 0)) return "0 MB"
  if (kilobytes < 1024) return kilobytes + " kB"

  var megabytes = kilobytes / 1024
  if (megabytes < 1024) return Math.round(megabytes) + " MB"

  return (megabytes / 1024).toFixed(1) + " GB"
}

// --- Time zones --------------------------------------------------------------
// "time in tokyo". The engine QML runs has no Intl -- `toLocaleString` takes a
// timeZone option and quietly ignores it -- so the zone database is the
// system's own: the list of zones comes from timedatectl and each zone's
// current offset from `date`, both cached, and the clock arithmetic is done
// here from the offset.

// The abbreviations people type that are not the name of a city. Everything
// else is matched against the real zone list.
var ZONE_ALIASES = {
  utc: "UTC", gmt: "UTC", z: "UTC", zulu: "UTC",
  cet: "Europe/Paris", cest: "Europe/Paris",
  eet: "Europe/Helsinki", eest: "Europe/Helsinki",
  bst: "Europe/London", uk: "Europe/London",
  est: "America/New_York", edt: "America/New_York", et: "America/New_York",
  cst: "America/Chicago", cdt: "America/Chicago", ct: "America/Chicago",
  mst: "America/Denver", mdt: "America/Denver",
  pst: "America/Los_Angeles", pdt: "America/Los_Angeles", pt: "America/Los_Angeles",
  ist: "Asia/Kolkata", jst: "Asia/Tokyo", kst: "Asia/Seoul",
  aest: "Australia/Sydney", aedt: "Australia/Sydney",
  nyc: "America/New_York", sf: "America/Los_Angeles", la: "America/Los_Angeles"
}

function parseTimeQuery(query) {
  var match = String(query || "").trim().match(/^(?:time|now|clock)\s+(?:in\s+|at\s+)?(\S[\s\S]*)$/i)
  return match ? match[1].trim() : null
}

// The city half of a zone name, as somebody would type it: "America/New_York"
// is asked for as "new york".
function zoneCityName(zone) {
  var parts = String(zone).split("/")
  return parts[parts.length - 1].replace(/_/g, " ").toLowerCase()
}

// Best zone for what was typed, or "" for a place the system has never heard
// of. Exact beats city-exact beats a city that starts with it, so "york" does
// not win over "new york" and a half-typed name still finds something.
function resolveZone(place, zones) {
  var wanted = String(place || "").trim().toLowerCase().replace(/\s+/g, " ")
  if (!wanted) return ""

  if (Object.prototype.hasOwnProperty.call(ZONE_ALIASES, wanted)) return ZONE_ALIASES[wanted]
  if (!zones || zones.length === 0) return ""

  var slashed = wanted.replace(/ /g, "_")
  var startsWith = ""

  for (var i = 0; i < zones.length; i++) {
    var zone = zones[i]
    var lower = zone.toLowerCase()
    if (lower === wanted || lower === slashed) return zone

    var city = zoneCityName(zone)
    if (city === wanted) return zone
    if (!startsWith && city.indexOf(wanted) === 0) startsWith = zone
  }

  return startsWith
}

// "+0900" or "-0430" as seconds. Returns null for anything else, so a `date`
// that failed cannot be read as UTC.
function parseZoneOffset(text) {
  var match = String(text || "").trim().match(/^([+-])(\d{2})(\d{2})$/)
  if (!match) return null

  var seconds = parseInt(match[2], 10) * 3600 + parseInt(match[3], 10) * 60
  return match[1] === "-" ? -seconds : seconds
}

function padTwo(value) {
  return (value < 10 ? "0" : "") + value
}

// Wall clock in a zone, worked out from the offset rather than from any local
// notion of where the date falls. The UTC getters are doing real work here:
// the Date is deliberately shifted, so reading it back in local time would
// apply this machine's offset a second time.
function zoneClock(utcMilliseconds, offsetSeconds) {
  var shifted = new Date(utcMilliseconds + offsetSeconds * 1000)

  return {
    time: padTwo(shifted.getUTCHours()) + ":" + padTwo(shifted.getUTCMinutes()),
    weekday: shifted.getUTCDay(),
    date: shifted.getUTCDate(),
    month: shifted.getUTCMonth(),
    year: shifted.getUTCFullYear()
  }
}

var ZONE_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]

// A function rather than the bare array: QML sees the top level declarations
// of this file directly, and the module.exports block at the bottom -- which
// is what the node tests read -- does not exist there.
function zoneWeekdayName(index) {
  return ZONE_WEEKDAYS[index] || ""
}

// How far ahead or behind the other place is, in the words someone would use:
// a whole number of hours where it is one, and the odd half hour where it is
// not, because plenty of the world is not on the hour. strings: see
// answerText.
function zoneDifference(offsetSeconds, localOffsetSeconds, strings) {
  var text = answerText(strings)
  var delta = offsetSeconds - localOffsetSeconds
  if (delta === 0) return text.t("answers.sameTime", "same time as here")

  var ahead = delta > 0
  var minutes = Math.abs(delta) / 60
  var hours = Math.floor(minutes / 60)
  var rest = minutes % 60

  var amount = hours ? fillText(text.tn("answers.hours", hours, { one: "%1 hour", other: "%1 hours" }), [hours]) : ""
  if (rest) amount += (amount ? " " : "") + fillText(text.t("answers.minutes", "%1 min"), [rest])

  return fillText(ahead ? text.t("answers.ahead", "%1 ahead") : text.t("answers.behind", "%1 behind"), [amount])
}

if (typeof module !== "undefined") {
  module.exports = {
    summonAction: summonAction,
    guardReaders: GUARD_READERS,
    guardScript: guardScript,
    sanitizeText: sanitizeText,
    sanitizeRow: sanitizeRow,
    syncRows: syncRows,
    escapeHtml: escapeHtml,
    matchSpans: matchSpans,
    highlight: highlight,
    stripJsonc: stripJsonc,
    normalizeAliases: normalizeAliases,
    normalizeItem: normalizeItem,
    parseMenuJsonc: parseMenuJsonc,
    keepMenuRows: keepMenuRows,
    mergeMenuSources: mergeMenuSources,
    mergeAppRows: mergeAppRows,
    swapProviderRows: swapProviderRows,
    item: item,
    resolveRoute: resolveRoute,
    slugify: slugify,
    depthFor: depthFor,
    pathFor: pathFor,
    parentPathFor: parentPathFor,
    isDescendantOf: isDescendantOf,
    childCount: childCount,
    isVisible: isVisible,
    isDisabled: isDisabled,
    labelFor: labelFor,
    searchableToken: searchableToken,
    leafIdFor: leafIdFor,
    nameSearchText: nameSearchText,
    termInSearchWords: termInSearchWords,
    descriptionTextMatches: descriptionTextMatches,
    matchesQuery: matchesQuery,
    searchScore: searchScore,
    SEARCH_TIER: SEARCH_TIER,
    termPrefixesWord: termPrefixesWord,
    keepSpaces: keepSpaces,
    altVariant: altVariant,
    altVariantIds: altVariantIds,
    snapshotTitleParts: snapshotTitleParts,
    parseKeybindingsRecords: parseKeybindingsRecords,
    keybindingsRecordsScript: keybindingsRecordsScript,
    completeKeybindingsOutput: completeKeybindingsOutput,
    KEYBINDINGS_RECORDS_END: KEYBINDINGS_RECORDS_END,
    dmenuValue: dmenuValue,
    dmenuSelections: dmenuSelections,
    toggleDmenuSelection: toggleDmenuSelection,
    applyTranslations: applyTranslations,
    pathMatchTerms: pathMatchTerms,
    displayRow: displayRow,
    tokenizeMath: tokenizeMath,
    formatMathResult: formatMathResult,
    evaluateMath: evaluateMath,
    currencyCodeFor: currencyCodeFor,
    parseCurrencyQuery: parseCurrencyQuery,
    convertCurrency: convertCurrency,
    formatCurrencyValue: formatCurrencyValue,
    formatCurrencyRate: formatCurrencyRate,
    parseCurrencyRates: parseCurrencyRates,
    currencyRatesStale: currencyRatesStale,
    parseUrlQuery: parseUrlQuery,
    webSearchUrl: webSearchUrl,
    parseConversionQuery: parseConversionQuery,
    unitFor: unitFor,
    parseUnitQuery: parseUnitQuery,
    convertUnit: convertUnit,
    formatUnitValue: formatUnitValue,
    parseLooseNumber: parseLooseNumber,
    evaluatePercent: evaluatePercent,
    WORK_HOURS_PER_DAY: WORK_HOURS_PER_DAY,
    WORK_DAYS_PER_WEEK: WORK_DAYS_PER_WEEK,
    evaluateWorkTime: evaluateWorkTime,
    answerFormFields: answerFormFields,
    formFieldsValid: formFieldsValid,
    formSegments: formSegments,
    editFormField: editFormField,
    cycleFormValue: cycleFormValue,
    FORM_CURRENCIES: FORM_CURRENCIES,
    base64Encode: base64Encode,
    base64Decode: base64Decode,
    sha256Hex: sha256Hex,
    uuidFromBytes: uuidFromBytes,
    passwordFromBytes: passwordFromBytes,
    parseUtilityQuery: parseUtilityQuery,
    epochMilliseconds: epochMilliseconds,
    parseKillQuery: parseKillQuery,
    PROCESS_LIST_SCRIPT: PROCESS_LIST_SCRIPT,
    parseProcessList: parseProcessList,
    killTarget: killTarget,
    KILL_PROGRAM: KILL_PROGRAM,
    formatMemory: formatMemory,
    parseTimeQuery: parseTimeQuery,
    resolveZone: resolveZone,
    parseZoneOffset: parseZoneOffset,
    zoneClock: zoneClock,
    zoneWeekdayName: zoneWeekdayName,
    zoneDifference: zoneDifference
  }
}
