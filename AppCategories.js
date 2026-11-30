// The Apps tab's category filter (state.json "appCategories", Ctrl+F): the
// apps sorted into a fixed set of groups, in a fixed order, by the
// freedesktop main categories their desktop entries list in Categories=.
// Pure data in, data out, like Pinned.js, so it runs under node. Every group
// label is here.
//
// An app that lists several main categories ("AudioVideo;Game;") is in each
// of their groups. One that lists none of them is in Other: no Categories at
// all, or only additional ones ("TextEditor;"), which the specification has
// go with a main category and so say nothing on their own.

// The groups as the filter shows them, each with the main categories that
// put an app in it. All holds every app and Other what no group takes, so
// neither has categories of its own.
var GROUPS = [
  { id: "all", label: "All", categories: [] },
  { id: "development", label: "Development", categories: ["Development"] },
  { id: "graphics", label: "Graphics", categories: ["Graphics"] },
  { id: "internet", label: "Internet", categories: ["Network"] },
  { id: "office", label: "Office", categories: ["Office"] },
  { id: "media", label: "Media", categories: ["AudioVideo", "Audio", "Video"] },
  { id: "games", label: "Games", categories: ["Game"] },
  { id: "education", label: "Education", categories: ["Education"] },
  { id: "science", label: "Science", categories: ["Science"] },
  { id: "system", label: "System", categories: ["System"] },
  { id: "utilities", label: "Utilities", categories: ["Utility"] },
  { id: "settings", label: "Settings", categories: ["Settings"] },
  { id: "other", label: "Other", categories: [] }
]
var ALL = "all"
var OTHER = "other"

function isGroup(id) {
  for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i].id === id) return true
  return false
}

// The group a category puts an app in, or "" when it is no main category.
// Desktop entries spell categories case-sensitively, but a sloppy "game"
// still means Game, so case and stray spaces are ignored.
function groupOf(category) {
  var name = typeof category === "string" ? category.trim().toLowerCase() : ""
  if (!name) return ""
  for (var i = 0; i < GROUPS.length; i++) {
    var categories = GROUPS[i].categories
    for (var j = 0; j < categories.length; j++) if (categories[j].toLowerCase() === name) return GROUPS[i].id
  }
  return ""
}

// The groups an app is in, in GROUPS order, from its entry's categories (a
// list of strings): every group one of them maps to, else Other alone. All
// is left out; every app is in it.
function groupsFor(categories) {
  var list = Array.isArray(categories) ? categories : []
  var hit = []
  for (var i = 0; i < list.length; i++) {
    var id = groupOf(list[i])
    if (id && hit.indexOf(id) < 0) hit.push(id)
  }
  var out = GROUPS.filter(function(g) { return hit.indexOf(g.id) >= 0 }).map(function(g) { return g.id })
  return out.length > 0 ? out : [OTHER]
}

// Whether an app in `groups` (groupsFor) is listed under the group `id`.
// All, and an id that is no group, list every app; an app without groups
// is in Other.
function inGroup(groups, id) {
  if (id === ALL || !isGroup(id)) return true
  return (Array.isArray(groups) && groups.length > 0 ? groups : [OTHER]).indexOf(id) >= 0
}

// The groups the filter offers, as { id, label }: All, then each group at
// least one app is in, in GROUPS order. appGroups: one groupsFor list per
// app.
function shownGroups(appGroups) {
  var used = {}
  var lists = Array.isArray(appGroups) ? appGroups : []
  for (var i = 0; i < lists.length; i++) {
    var groups = Array.isArray(lists[i]) && lists[i].length > 0 ? lists[i] : [OTHER]
    for (var j = 0; j < groups.length; j++) used[groups[j]] = true
  }
  return GROUPS.filter(function(g) { return g.id === ALL || used[g.id] === true })
    .map(function(g) { return { id: g.id, label: g.label } })
}

// Ctrl+F: the group after `id` among those on offer (shownGroups), round
// to All after the last; All when `id` is not on offer.
function nextGroup(shown, id) {
  var list = Array.isArray(shown) ? shown : []
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[(i + 1) % list.length].id
  return ALL
}

// The group to stay on, or to pick: `id` while it is on offer, else All
// (the apps changed and its last one went, or it was never offered).
function keptGroup(shown, id) {
  var list = Array.isArray(shown) ? shown : []
  for (var i = 0; i < list.length; i++) if (list[i].id === id) return id
  return ALL
}

if (typeof module !== "undefined") {
  module.exports = {
    GROUPS: GROUPS,
    ALL: ALL,
    OTHER: OTHER,
    isGroup: isGroup,
    groupOf: groupOf,
    groupsFor: groupsFor,
    inGroup: inGroup,
    shownGroups: shownGroups,
    nextGroup: nextGroup,
    keptGroup: keptGroup
  }
}
