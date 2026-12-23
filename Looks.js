// Looks: the launcher's switchable designs. style.json "look" picks one;
// "classic" is the stock card. Not called themes: Omarchy themes are
// colours, and every look follows them. A look is a name here plus a
// State in the QML that sets what it changes (Menu.qml, "What a look can
// change"); whatever it leaves alone stays as classic. Pure data in, data
// out, so it runs under node.

var DEFAULT_LOOK = "classic"

// In the order Alt+L goes through them.
var LOOKS = [
  { name: "classic", label: "Classic" },
  { name: "mala", label: "Mala" },
  { name: "wayfinder", label: "Wayfinder" },
  { name: "axis", label: "Axis" },
  { name: "konstrukt", label: "Konstrukt" },
]

function entry(name) {
  for (var i = 0; i < LOOKS.length; i++) if (LOOKS[i].name === name) return LOOKS[i]
  return null
}

function isLook(name) {
  return entry(name) !== null
}

// The look named in a parsed style.json, or classic.
function styleLook(style) {
  var name = style ? style.look : undefined
  return isLook(name) ? name : DEFAULT_LOOK
}

// The next look (direction 1) or the previous (-1). With a form, only among
// the looks that have it, so Alt+L keeps the form on show.
function cycleLook(name, direction, form) {
  var names = LOOKS.map(function(l) { return l.name })
  var pool = isForm(form) ? names.filter(function(l) { return formsOf(l).indexOf(form) >= 0 }) : names
  if (pool.length === 0) pool = names
  var i = pool.indexOf(name)
  // Within a form, a look outside the pool starts it from its first;
  // without one, an unknown name counts as classic.
  if (i < 0 && isForm(form)) return pool[0]
  if (i < 0) i = 0
  return pool[(i + direction + pool.length) % pool.length]
}

// Forms: a look is drawn compact or full screen, and nothing in between.
// Compact is whatever the look draws small: the card, a card-sized panel.
// Every look has the form it was designed in (its native form) and can gain
// the other as a view file of its own, drawn by hand in that look's design
// (FORM_VIEWS); nothing is generated from another look. style.json "form"
// is the form wanted; a look that does not have it yet shows its native one.
var FORMS = ["compact", "full"]
// look -> form -> { viewFile, viewScope ("card": a panel placed like the
// card; "screen": the whole screen) }
var FORM_VIEWS = {
  classic: { full: { viewFile: "ClassicFullView.qml", viewScope: "screen" } },
  axis: { compact: { viewFile: "AxisCompactView.qml", viewScope: "card" } }
}

function isForm(name) { return FORMS.indexOf(name) >= 0 }

// The form a look was designed in: Axis and Konstrukt take the whole
// screen, the others are cards.
var FULL_SCREEN_LOOKS = ["axis", "konstrukt"]
function nativeForm(look) {
  return FULL_SCREEN_LOOKS.indexOf(look) >= 0 ? "full" : "compact"
}

// The forms a look has, smallest first.
function formsOf(look) {
  var own = FORM_VIEWS[isLook(look) ? look : DEFAULT_LOOK] || {}
  var native = nativeForm(look)
  return FORMS.filter(function(f) { return f === native || !!own[f] })
}

// The form to draw: the one wanted when the look has it, else its native one.
function effectiveForm(look, wanted) {
  return isForm(wanted) && formsOf(look).indexOf(wanted) >= 0 ? wanted : nativeForm(look)
}

// style.json "form", or "" when it names none.
function styleForm(style) {
  var form = style ? style.form : ""
  return isForm(form) ? form : ""
}

// The look's other form, or the one on show when it has no other yet.
function otherForm(look, form) {
  var now = effectiveForm(look, form)
  var forms = formsOf(look)
  return forms.length < 2 ? now : forms[forms[0] === now ? 1 : 0]
}

// The view that draws a look in a form that is not its native one, or null
// (the native form is drawn as it always was).
function formView(look, form) {
  var f = effectiveForm(look, form)
  if (f === nativeForm(look)) return null
  var v = FORM_VIEWS[look][f]
  return { id: look, label: lookLabel(look), viewFile: v.viewFile, viewScope: v.viewScope || "card", form: f }
}

// The full-screen views Axis and Konstrukt are drawn by in their native
// form (Menu.qml lookStates).
var NATIVE_VIEWS = { axis: "AxisView.qml", konstrukt: "KonstruktView.qml" }

// The view file that draws a look in a form, "" when the card does.
function viewFile(look, form) {
  var v = formView(look, form)
  return v ? v.viewFile : (NATIVE_VIEWS[look] || "")
}

function lookLabel(name) {
  return (entry(name) || entry(DEFAULT_LOOK)).label
}

if (typeof module !== "undefined") {
  module.exports = {
    LOOKS: LOOKS,
    DEFAULT_LOOK: DEFAULT_LOOK,
    isLook: isLook,
    styleLook: styleLook,
    cycleLook: cycleLook,
    lookLabel: lookLabel,
    FORMS: FORMS,
    FORM_VIEWS: FORM_VIEWS,
    NATIVE_VIEWS: NATIVE_VIEWS,
    nativeForm: nativeForm,
    formsOf: formsOf,
    effectiveForm: effectiveForm,
    styleForm: styleForm,
    otherForm: otherForm,
    formView: formView,
    viewFile: viewFile
  }
}
