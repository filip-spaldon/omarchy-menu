import QtQuick
import QtQuick.Shapes
import qs.Commons
import qs.Commons as Commons

// A change of form (Alt+F) as motion: what both forms show travels from
// where it is to where it will be, plus the look's own move. Each form marks
// its parts with an objectName: "formQuery", "formTab:<id>", "formRow:<index>",
// "formHero" (the selected one shown large: Classic's detail pane),
// "formLine:<name>" / "formLineH" / "formLineV" (hairlines: Axis's), and, for
// shapes that ride with their rows, "formDot:<index>"; "formRoute" is a rule
// that splits into several or merges into one. A mark may say
// `formPath: "lane"`: it moves sideways and lengthways one after the other,
// so a column that splits off does not fly through the one it leaves; or
// `formPath: "spread"`, for a stack that opens into a row.
// capture() reads where the marked parts are, and how they are drawn (case,
// tracking, colour, how faint); the passage then draws light copies of them
// (text, rules and shapes) that fly from one set of places to the other
// while both forms are hidden, and hands over to the new form at the end.
// Only x, y, scale, rotation and opacity move; nothing is laid out during
// the flight. Rows are matched by what they are, not by their place in the
// list, which can differ between forms (tiles in one, rows in the other).
//
// The timing: the ground (the plate) leads when the form grows and follows
// when it shrinks; every part takes the same time and sets off a little after
// the one before, easing out, so they land in a cascade that runs into the
// hand-off. The old form gives way at once to its copies, which stand exactly
// where it was drawn and as it was drawn, so nothing is seen twice; the new
// form comes in from 0.62 to 0.92, and each copy gives way to exactly as much
// of the real part as shows (part()), so a word keeps its brightness all the
// way through, a faint one too. The ground never lets the desktop through. On a shrink it sets off with the last
// part and closes more slowly than any of them, so no part is ever left
// outside it. Asked back before
// that hand-over (turn()), the parts go back the way they came.
Item {
  id: motion
  required property var menu
  property real p: 0
  property bool active: false
  property bool waiting: false
  // On the way back to the form it left: `from` is where it ends.
  property bool turned: false
  property var from: null
  property var to: null
  property var pieces: []
  // Growing (to the larger frame) or shrinking; a shrink is a little quicker.
  property bool grows: true
  // Either form is a view drawing its own ground (not the card): between
  // two views the ground wears no card frame.
  property bool fromView: false
  property bool toView: false
  // A view's own ground ({ alpha, radius }; -1 = as the card), at either end.
  property var fromGround: null
  property var toGround: null
  readonly property int duration: motion.grows ? 500 : 440

  visible: motion.active
  anchors.fill: parent
  z: 25

  // ------------------------------------------------------------ capture --

  // The marked parts under `root`, in scene coordinates.
  function capture(root, frame) {
    var out = { frame: frame, sel: "", query: null, tabs: {}, tabOrder: [], rows: {}, hero: null, lines: {}, routes: [], dots: {} }
    function rectOf(item) {
      var pt = item.mapToItem(null, 0, 0)
      return { x: pt.x, y: pt.y, w: item.width, h: item.height }
    }
    function textOf(item) {
      if (item.formText !== undefined) return String(item.formText)
      return item.text !== undefined ? String(item.text).replace(/<[^>]*>/g, "") : ""
    }
    // Visible, and inside every clipping ancestor (a list's window keeps
    // rows past its edges).
    function shown(item) {
      var r = item.mapToItem(null, 0, 0)
      var cx = r.x + item.width / 2, cy = r.y + item.height / 2
      for (var it = item; it; it = it.parent) {
        // The surface itself is hidden while the passage runs; only what is
        // hidden inside it counts.
        if (it !== root && (!it.visible || it.opacity < 0.05)) return false
        if (it.clip && it !== item) {
          var c = it.mapToItem(null, 0, 0)
          if (cx < c.x || cx > c.x + it.width || cy < c.y || cy > c.y + it.height) return false
        }
        if (it === root) break
      }
      return true
    }
    // The part of a long rule you can see: a route runs on past the list's
    // window, so its middle says nothing about whether it shows.
    function inView(item) {
      var o = item.mapToItem(null, 0, 0), x0 = o.x, y0 = o.y, x1 = o.x + item.width, y1 = o.y + item.height
      for (var it = item; it; it = it.parent) {
        if (it !== root && (!it.visible || it.opacity < 0.05)) return null
        if (it.clip && it !== item) {
          var c = it.mapToItem(null, 0, 0)
          x0 = Math.max(x0, c.x); y0 = Math.max(y0, c.y); x1 = Math.min(x1, c.x + it.width); y1 = Math.min(y1, c.y + it.height)
        }
        if (it === root) break
      }
      return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null
    }
    // How faint the part is drawn inside its form (a row fading with its
    // distance, a quiet caption): the copy carries it, so the real part does
    // not brighten or dim when it takes over.
    function alphaOf(item) {
      var a = 1
      for (var it = item; it && it !== root; it = it.parent) a *= it.opacity
      return a
    }
    function mark(item) {
      var r = rectOf(item)
      r.text = textOf(item)
      r.size = item.formSize !== undefined ? item.formSize : (item.font ? item.font.pixelSize : 14)
      r.family = item.font ? item.font.family : motion.menu.fontFamily
      r.weight = item.font ? item.font.weight : Font.Normal
      r.caps = item.font ? item.font.capitalization : Font.MixedCase
      r.spacing = item.font ? item.font.letterSpacing : 0
      r.alpha = alphaOf(item)
      r.path = item.formPath !== undefined ? String(item.formPath) : ""
      // Drawn on a ground of its own (dark words on a bright pill): the copy,
      // which flies without it, shows only as far as the real one does not.
      r.own = item.formOwn === true
      // Cut short as the real one is (a long title in a narrow column).
      r.cut = item.truncated === true
      r.elide = item.elide !== undefined ? item.elide : Text.ElideNone
      var c = item.formColor !== undefined ? item.formColor : (item.color !== undefined ? item.color : motion.menu.foreground)
      r.color = String(c)
      return r
    }
    // A row by what it is (Menu.rowKey), told apart where two are the same.
    function keyOf(set, index) {
      var key = motion.menu.rowKey(index)
      while (set[key] !== undefined) key += "'"
      return key
    }
    function walk(item) {
      if (!item) return
      // Nothing under a hidden item is drawn: not worth walking (the
      // surface itself is hidden during the passage, so it is walked).
      if (item !== root && !item.visible) return
      var name = item.objectName || ""
      if (name === "formRoute") {
        var rt = inView(item)
        if (rt) {
          rt.color = String(item.color !== undefined ? item.color : motion.menu.foreground)
          out.routes.push(rt)
        }
      } else if (name.indexOf("form") === 0 && shown(item) && item.width > 0) {
        if (name === "formQuery") out.query = mark(item)
        else if (name === "formHero") out.hero = mark(item)
        else if (name.indexOf("formLine") === 0) {
          var ln = rectOf(item)
          ln.grow = item.formGrow !== undefined ? item.formGrow : "center"
          ln.color = String(item.color !== undefined ? item.color : motion.menu.foreground)
          out.lines[name.slice(8)] = ln
        } else if (name.indexOf("formDot:") === 0) {
          // A shape: its centre (it may be turned), size, kind and colour.
          var ctr = item.mapToItem(null, item.width / 2, item.height / 2)
          var d = item.formDot !== undefined ? item.formDot : item.formKind === "bar" ? item.width : Math.min(item.width, item.height)
          var di = Number(name.slice(8))
          out.dots[keyOf(out.dots, di)] = { index: di, cx: ctr.x, cy: ctr.y, w: d, h: item.formKind === "bar" ? d * 0.3 : d,
            kind: item.formKind !== undefined ? item.formKind : "circle",
            rot: item.formRotation !== undefined ? item.formRotation : 0,
            path: item.formPath !== undefined ? String(item.formPath) : "",
            alpha: item.formAlpha !== undefined ? item.formAlpha : 1,
            color: String(item.formColor !== undefined ? item.formColor : (item.color !== undefined ? item.color : motion.menu.foreground)) }
        }
        else if (name.indexOf("formTab:") === 0) {
          var id = name.slice(8)
          if (!out.tabs[id]) out.tabOrder.push(id)
          out.tabs[id] = mark(item)
        } else if (name.indexOf("formRow:") === 0) {
          var m = mark(item)
          // On screen only: a list keeps a few rows past its edges.
          if (m.y > -m.h && m.y < motion.height) {
            var ri = Number(name.slice(8)), key = keyOf(out.rows, ri)
            if (ri === motion.menu.selectedIndex) out.sel = key
            out.rows[key] = m
          }
        }
      }
      var kids = item.children
      for (var i = 0; i < kids.length; i++) walk(kids[i])
      if (item.contentItem && item.contentItem !== item && kids.indexOf(item.contentItem) < 0) walk(item.contentItem)
    }
    walk(root)
    return out
  }

  // ------------------------------------------------------------- curves --

  function clamp(t) { return Math.max(0, Math.min(1, t)) }
  // A CSS cubic-bezier(x1, y1, x2, y2) at t (Newton's method on x, then y).
  function bezier(x1, y1, x2, y2, t) {
    if (t <= 0) return 0
    if (t >= 1) return 1
    var u = t
    for (var i = 0; i < 8; i++) {
      var x = 3 * (1 - u) * (1 - u) * u * x1 + 3 * (1 - u) * u * u * x2 + u * u * u - t
      var dx = 3 * (1 - u) * (1 - u) * x1 + 6 * (1 - u) * u * (x2 - x1) + 3 * u * u * (1 - x2)
      if (Math.abs(x) < 1e-5 || Math.abs(dx) < 1e-6) break
      u = Math.max(0, Math.min(1, u - x / dx))
    }
    return 3 * (1 - u) * (1 - u) * u * y1 + 3 * (1 - u) * u * u * y2 + u * u * u
  }
  // Every part: off promptly, settling long, still moving into the hand-off.
  function settle(t) { return motion.bezier(0.3, 0, 0, 1, t) }
  // The ground: leads a growth. A shrink sets off with the last part (ground)
  // and is slower than any of them all the way (see the header).
  function plateCurve(p) {
    return motion.grows ? motion.bezier(0.25, 0.1, 0.25, 1, motion.clamp(p / 0.85))
      : motion.settle(motion.clamp((p - motion.ground) / (motion.span + 0.02)))
  }
  // How much of the old form still shows, and of the new one.
  function oldAt(p) { return 1 - motion.settle(motion.clamp(p / 0.12)) }
  function newAt(p) { return motion.clamp((p - 0.62) / 0.3) }
  // How long a part travels, as a share of the passage; parts set off after
  // the old form has given way (lead) and a little after one another (step).
  readonly property real span: 0.6
  readonly property real lead: 0.08
  readonly property real step: 0.01
  // When the last part has set off, eight steps on.
  readonly property real ground: motion.lead + 8 * motion.step

  // ------------------------------------------------------------- pieces --

  // A rectangle moved (not resized) into `frame`, `inset` from its edges:
  // where a part one form lacks comes from or goes to.
  function inside(r, frame, inset) {
    if (!r || !frame) return r
    var o = Object.assign({}, r)
    var w = r.w || 0, h = r.h || 0
    o.x = Math.max(frame.x + inset, Math.min(r.x, frame.x + frame.width - inset - Math.min(w, frame.width - 2 * inset)))
    o.y = Math.max(frame.y + inset, Math.min(r.y, frame.y + frame.height - inset - Math.min(h, frame.height - 2 * inset)))
    if (r.cx !== undefined) {
      o.cx = Math.max(frame.x + inset, Math.min(r.cx, frame.x + frame.width - inset))
      o.cy = Math.max(frame.y + inset, Math.min(r.cy, frame.y + frame.height - inset))
    }
    return o
  }

  // One piece per part either form shows: where it starts and ends, and
  // when in the passage it sets off.
  function build() {
    var a = motion.from, b = motion.to, out = []
    function add(kind, key, f, t, delay) {
      out.push({ kind: kind, key: key, from: f, to: t, delay: delay,
                 // A part one form lacks travels to (or from) the other
                 // form's ground while it fades, rather than fading where it
                 // stands outside it.
                 fromAt: f || motion.inside(t, a.frame, 8), toAt: t || motion.inside(f, b.frame, 8),
                 path: (f && f.path) || (t && t.path) || "" })
    }
    var L = motion.lead, S = motion.step
    if (a.query || b.query) add("text", "q", a.query, b.query, L)
    var tabIds = b.tabOrder.slice()
    a.tabOrder.forEach(function(id) { if (tabIds.indexOf(id) < 0) tabIds.push(id) })
    tabIds.forEach(function(id, i) { add("text", "tab:" + id, a.tabs[id] || null, b.tabs[id] || null, L + Math.min(i, 8) * S / 2) })
    var rows = Object.keys(b.rows).sort(function(x, y) { return b.rows[x].y - b.rows[y].y })
    Object.keys(a.rows).forEach(function(k) { if (rows.indexOf(k) < 0) rows.push(k) })
    // They leave from the top; those that move down, from the bottom, so none
    // runs into one that has not left yet.
    var rank = ({}), leaves = ({})
    var down = rows.filter(function(k) { return a.rows[k] && b.rows[k] && b.rows[k].y - a.rows[k].y > b.rows[k].h })
    rows.forEach(function(k, i) { rank[k] = i })
    var places = down.map(function(k) { return rank[k] })
    down.forEach(function(k, i) { rank[k] = places[places.length - 1 - i] })
    rows.forEach(function(k) {
      leaves[k] = L + Math.min(rank[k], 8) * S
      add("text", "row:" + k, a.rows[k] || null, b.rows[k] || null, leaves[k])
    })
    // The look's own move.
    function rowPiece(sel) { for (var j = 0; j < out.length; j++) if (out[j].key === "row:" + sel) return out[j]; return null }
    // Classic: the selected row lifts into the detail pane (and drops back).
    // The lift is the row itself on its way: the row's own copy does not
    // stand where the lift starts (or lands), so the name is never doubled.
    if (b.hero && a.rows[a.sel]) {
      add("hero", "hero", a.rows[a.sel], b.hero, L + S)
      var up = rowPiece(a.sel); if (up) up.hideFrom = true
    } else if (a.hero && b.rows[b.sel]) {
      add("hero", "hero", a.hero, b.rows[b.sel], L)
      var down = rowPiece(b.sel); if (down) down.hideTo = true
    }
    // Lines by name: a line one form lacks grows from (or into) its
    // middle, or from its top where it says so (Mala's thread unspools).
    var lineKeys = Object.keys(b.lines)
    Object.keys(a.lines).forEach(function(k) { if (lineKeys.indexOf(k) < 0) lineKeys.push(k) })
    lineKeys.forEach(function(k, i) { add("line", "line" + k, a.lines[k] || null, b.lines[k] || null, 0.02 * i) })
    // Routes split and merge: one route becomes as many as the other form
    // has (Wayfinder's trunk into its section lines), each from the
    // nearest of the old ones.
    var ra = a.routes.slice().sort(function(x, y) { return x.x - y.x })
    var rb = b.routes.slice().sort(function(x, y) { return x.x - y.x })
    var nr = Math.max(ra.length, rb.length)
    for (var r = 0; r < nr; r++)
      add("route", "route" + r, ra.length ? ra[Math.min(r, ra.length - 1)] : null, rb.length ? rb[Math.min(r, rb.length - 1)] : null, L + 4 * S)
    // Sideways as their stops go, which take the lane, in the middle of them. The ones past the first
    // come out of the one route, or join it: they fade as they do, so it never
    // thickens.
    out.forEach(function(pc) {
      if (pc.kind !== "route") return
      var n = Number(pc.key.slice(5))
      pc.path = "lane"
      pc.leavesOne = ra.length > 0 && n >= ra.length
      pc.joinsOne = rb.length > 0 && n >= rb.length
    })
    // Shapes fly with their rows: beads, stops, Konstrukt's shapes.
    var dotKeys = Object.keys(b.dots).sort(function(x, y) { return b.dots[x].index - b.dots[y].index })
    Object.keys(a.dots).forEach(function(k) { if (dotKeys.indexOf(k) < 0) dotKeys.push(k) })
    dotKeys.forEach(function(k, i) {
      add("dot", "dot:" + k, a.dots[k] || null, b.dots[k] || null, leaves[k] !== undefined ? leaves[k] : L + Math.min(i, 8) * S)
    })
    return out
  }

  // ------------------------------------------------------------ passage --

  NumberAnimation {
    id: run
    objectName: "formMotionRun"
    target: motion
    property: "p"
    easing.type: Easing.Linear
    onFinished: motion.end()
  }
  // From where it is to either end, at the passage's own pace.
  function play(target) {
    run.stop()
    run.from = motion.p
    run.to = target
    run.duration = Math.max(1, Math.round(motion.duration * Math.abs(target - motion.p)))
    run.start()
  }
  // Before the new form starts to show, a passage can turn back.
  readonly property bool canTurn: motion.active && motion.p < 0.62
  // Back to the form it left, which is on show again (or, turned again, on
  // to the other): the copies retrace their way.
  function turn() {
    // Not under way yet: there is nothing to retrace.
    if (motion.waiting) { motion.end(); return }
    motion.turned = !motion.turned
    motion.play(motion.turned ? 0 : 1)
  }

  // The new form is read once it stands still: laid out, and with its parts
  // where they stay. The card lays out its tab rows a frame after it is
  // asked to; a view that comes on show scrolls its list to the selection
  // just after. So it is read frame by frame until two readings agree (at
  // most half a second, then as it is).
  property int tries: 0
  property string lastReading: ""
  FrameAnimation {
    id: poll
    running: motion.waiting
    onTriggered: {
      motion.tries++
      var surface = motion.menu.formSurface()
      if (!surface.ready && motion.tries < 30) return
      var marks = motion.capture(surface.item, surface.frame)
      var reading = motion.reading(marks)
      if (reading !== motion.lastReading && motion.tries < 30) { motion.lastReading = reading; return }
      motion.start(marks)
    }
  }
  // The new form came on show (Menu.qml): when it is there to read, the
  // flight starts at once on this first reading, and `refine` corrects it
  // over the next frames (below); a form still being built is waited for.
  function prime() {
    if (!motion.waiting) return
    var surface = motion.menu.formSurface()
    if (!surface.ready) return
    var marks = motion.capture(surface.item, surface.frame)
    motion.lastReading = motion.reading(marks)
    motion.start(marks)
  }
  // A form that has just come on show may still settle for a frame or two:
  // the card lays out its tab rows a frame late, and a view scrolls its list
  // to the selection just after. While the parts are still near their start
  // (the copies hold still for the first `lead`, and have gone little way by
  // 0.3) each frame reads the new form again and, when it has moved, sends
  // the copies to where it now stands, so they land on it exactly.
  FrameAnimation {
    id: refine
    running: motion.active && !motion.waiting && !motion.turned && motion.p < 0.3
    onTriggered: {
      var surface = motion.menu.formSurface()
      if (!surface.ready) return
      var marks = motion.capture(surface.item, surface.frame)
      var reading = motion.reading(marks)
      if (reading === motion.lastReading) return
      motion.lastReading = reading
      motion.to = marks
      // New destinations, by part, for the copies already flying: they are
      // updated in place rather than built again.
      var by = ({})
      motion.build().forEach(function(pc) { by[pc.key] = pc })
      motion.retarget = by
      motion.retargetRev++
    }
  }
  property var retarget: ({})
  property int retargetRev: 0
  // Where the marked parts stand, to the pixel: two equal readings in a
  // row mean the form has settled.
  function reading(m) {
    function at(r) { return r ? Math.round(r.x) + "," + Math.round(r.y) + "," + Math.round(r.w) : "-" }
    var parts = [at(m.query), at(m.hero)]
    m.tabOrder.forEach(function(id) { parts.push(id + ":" + at(m.tabs[id])) })
    Object.keys(m.rows).sort().forEach(function(k) { parts.push(k + ":" + at(m.rows[k])) })
    Object.keys(m.dots).sort().forEach(function(k) { var d = m.dots[k]; parts.push(k + ":" + Math.round(d.cx) + "," + Math.round(d.cy)) })
    return parts.join(";")
  }
  // The parts of the new form read, the flight begins.
  function start(marks) {
    if (!motion.waiting) return
    var surface = motion.menu.formSurface()
    motion.to = marks || motion.capture(surface.item, surface.frame)
    var fa = motion.from.frame, fb = motion.to.frame
    motion.grows = fb.width * fb.height >= fa.width * fa.height
    motion.toView = surface.view === true
    motion.toGround = surface.ground || null
    motion.pieces = motion.build()
    motion.waiting = false
    motion.p = 0
    motion.advance()
    motion.play(1)
  }

  // How the forms show while the passage runs. The new one is drawn from
  // the start, too faintly to see, so nothing is drawn for the first time
  // mid-flight. The old one (or its picture) gives way quickly to the copies,
  // which stand exactly on its parts until it has (motion.lead), so its
  // words are never seen beside their copies.
  readonly property real faint: 0.006
  readonly property real oldShows: motion.waiting ? 1 : motion.oldAt(motion.p)
  // The hand-over: the new form fades in, from 0.62 to 0.92.
  readonly property real newShows: motion.waiting ? 0 : motion.newAt(motion.p)
  // By what is on show (Menu.qml): the form on show, and the one left behind.
  // Turned back, they change places.
  readonly property real reveal: !motion.active ? 1 : motion.turned ? motion.oldShows : motion.newShows
  readonly property real leave: motion.turned ? motion.newShows : motion.oldShows

  // `fromView`: the old form is a view (else the card).
  function begin(fromMarks, fromView, fromGround) {
    run.stop()
    motion.fromView = fromView === true
    motion.fromGround = fromGround || null
    motion.from = fromMarks
    motion.to = { frame: fromMarks.frame, sel: "", query: null, tabs: {}, tabOrder: [], rows: {}, hero: null, lines: {}, routes: [], dots: {} }
    motion.grows = true
    motion.toView = false
    motion.toGround = null
    motion.turned = false
    motion.retarget = ({})
    motion.retargetRev = 0
    motion.tries = 0
    motion.lastReading = ""
    motion.p = 0
    motion.waiting = true
    motion.advance()
    motion.active = true
  }

  function end() {
    motion.active = false
    motion.waiting = false
    motion.turned = false
    motion.pieces = []
    motion.from = motion.to = null
  }
  function cancel() {
    if (!motion.active) return
    run.stop()
    motion.end()
  }

  // One frame of the passage, for everything that flies: how far it is, the
  // ground, and how much of the old form and of the new one shows. Set once a
  // frame, so each copy is worked out once a frame.
  property var now: ({ p: 0, t: 0, x: 0, y: 0, w: 0, h: 0, old: 0, fresh: 0 })
  onPChanged: motion.advance()
  function advance() {
    if (!motion.from || !motion.to) return
    var a = motion.from.frame, b = motion.to.frame
    var t = motion.waiting ? 0 : motion.plateCurve(motion.p)
    motion.now = { p: motion.p, t: t,
      x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t,
      w: a.width + (b.width - a.width) * t, h: a.height + (b.height - a.height) * t,
      old: motion.waiting ? 1 : motion.oldAt(motion.p), fresh: motion.waiting ? 0 : motion.newAt(motion.p) }
  }
  // How much of a copy to draw where its real part, `a` opaque, is there too
  // in a form that shows `s` of itself: as much as makes the two together `a`
  // again (a = as + (1 - as)c, solved for c, as a share of a).
  function part(a, s) { return s <= 0 ? 1 : s >= 1 ? 0 : a >= 0.999 ? 1 : (1 - s) / (1 - a * s) }
  function beside(a, now) { return motion.waiting ? 0 : motion.part(a, now.old) * motion.part(a, now.fresh) }
  // No faster sideways than the ground opens, so a column at its edge stays on
  // it; let go in the last half, in time to land with the rest.
  function abreast(now) { return now.t + (1 - now.t) * motion.clamp((now.p - 0.5) / 0.24) }
  // Where a piece is at that moment: its own progress (every part takes the
  // same time, from its own start), and that along x and y. A lane: growing,
  // sideways first (each row at its own height, so no two share a line) and
  // then along its own column; shrinking, to its height first, and sideways
  // with the ground as it closes. Columns never fly through one another, nor off
  // the ground.
  function placeOf(piece, now) {
    var lt = motion.clamp((now.p - piece.delay) / motion.span)
    var e = motion.settle(lt)
    // A spread: a stack that opens into a row (or closes again) is a little
    // ahead sideways as it opens, and lengthways as it closes, so its words
    // stay apart.
    if (piece.path === "spread") {
      var ahead = motion.settle(motion.clamp(lt / 0.8))
      return { lt: lt, e: e, ex: motion.grows ? ahead : e, ey: motion.grows ? e : ahead }
    }
    if (piece.path !== "lane" || !piece.fromAt || !piece.toAt) return { lt: lt, e: e, ex: e, ey: e }
    return motion.grows
      ? { lt: lt, e: e, ex: Math.min(motion.settle(motion.clamp(lt / 0.6)), motion.abreast(now)), ey: motion.settle(motion.clamp((lt - 0.35) / 0.65)) }
      : { lt: lt, e: e, ex: motion.settle(motion.clamp((now.p - motion.ground) / motion.span)), ey: motion.settle(motion.clamp(lt / 0.6)) }
  }

  // ------------------------------------------------------------- drawing --

  // The ground the forms stand on, from the old frame to the new: drawn by
  // Menu.qml under both forms (the old one fades out on it), placed here.
  readonly property alias plate: plate
  Item {
    id: plate
    readonly property real t: motion.now.t
    x: motion.now.x
    y: motion.now.y
    width: motion.now.w
    height: motion.now.h
    readonly property bool whole: width >= motion.width - 1 && height >= motion.height - 1
  }

  readonly property int edge: 16
  // How much of a part shows at (cx, cy): whole inside the ground, gone
  // `edge` past it.
  function within(now, cx, cy) {
    var d = Math.max(0, now.x - cx, cx - (now.x + now.w), now.y - cy, cy - (now.y + now.h))
    return 1 - motion.clamp(d / motion.edge)
  }
  function ofKind(kinds) { return motion.pieces.filter(function(pc) { return kinds.indexOf(pc.kind) >= 0 }) }

  // A form's hairlines run past the ground by design; everything else
  // (routes included) flies inside it, fading out as it nears the edge, and
  // is cut off only well past it, so nothing floats over the desktop and no
  // word is sliced.
  Repeater {
    model: motion.ofKind(["line"])
    delegate: Rule {}
  }
  Item {
    id: clipBox
    readonly property int bleed: motion.edge + 8
    x: plate.x - clipBox.bleed
    y: plate.y - clipBox.bleed
    width: plate.width + 2 * clipBox.bleed
    height: plate.height + 2 * clipBox.bleed
    clip: true
    Item {
      x: -clipBox.x
      y: -clipBox.y
      width: motion.width
      height: motion.height
      Repeater { model: motion.ofKind(["route"]); delegate: Rule {} }
      Repeater { model: motion.ofKind(["dot"]); delegate: Dot {} }
      Repeater { model: motion.ofKind(["text", "hero"]); delegate: Words {} }
    }
  }

  // One part in flight. Where it goes: as built, or as the new form was read
  // again since (refine), in place.
  component Piece: Item {
    id: piece
    required property var modelData
    readonly property var flight: motion.retargetRev >= 0 && motion.retarget[piece.modelData.key] || piece.modelData
    readonly property var f: piece.modelData.from
    readonly property var g: piece.flight.to
    readonly property var fa: piece.modelData.fromAt
    readonly property var gb: piece.flight.toAt
  }

  // ---- text: two copies, the old face and the new, crossfading as they fly
  component Words: Piece {
    id: words
    readonly property var at: {
      var now = motion.now, s = motion.placeOf(words.flight, now)
      var a = words.fa, b = words.gb
      var from = (words.f || words.g).size, to = (words.g || words.f).size
      return { now: now, lt: s.lt,
        x: a.x + (b.x - a.x) * s.ex,
        // Classic's lift arcs up a little on its way.
        y: a.y + (b.y - a.y) * s.ey - (words.modelData.kind === "hero" ? Math.sin(s.e * Math.PI) * Style.space(40) : 0),
        size: from + (to - from) * s.e }
    }
    Face { src: words.f; piece: words }
    Face { src: words.g; piece: words; isNew: true }
  }
  component Face: Text {
    id: copy
    required property var src
    required property var piece
    property bool isNew: false
    visible: copy.src !== null
    textFormat: Text.PlainText
    text: copy.src ? copy.src.text : ""
    // Drawn as the real part is: its colour, case, tracking and faintness,
    // so nothing changes when the real one takes over.
    color: copy.src && copy.src.color ? copy.src.color : motion.menu.foreground
    font.family: copy.src ? copy.src.family : ""
    font.weight: copy.src ? copy.src.weight : Font.Normal
    font.pixelSize: copy.src ? Math.max(1, copy.src.size) : 12
    font.capitalization: copy.src && copy.src.caps !== undefined ? copy.src.caps : Font.MixedCase
    font.letterSpacing: copy.src && copy.src.spacing ? copy.src.spacing : 0
    width: copy.src && copy.src.cut ? copy.src.w : implicitWidth
    elide: copy.src && copy.src.cut ? copy.src.elide : Text.ElideNone
    transformOrigin: Item.TopLeft
    readonly property real k: copy.src ? copy.piece.at.size / Math.max(1, copy.src.size) : 1
    x: copy.piece.at.x
    y: copy.piece.at.y
    scale: copy.k
    // A part only one form has is gone before it closes up on the others as
    // it leaves, and comes in late as it arrives; a shared part's old face
    // gives way to the new one as it nears its place. The selected row gives
    // its face to Classic's lift where the lift starts (or lands).
    opacity: {
      if (!copy.src) return 0
      var at = copy.piece.at, lt = at.lt
      if (copy.isNew ? copy.piece.flight.hideTo : copy.piece.flight.hideFrom) return 0
      var turn = motion.clamp((lt - 0.2) / 0.3)
      var shows = !copy.piece.f ? motion.clamp((lt - 0.3) / 0.5) : !copy.piece.g ? 1 - motion.clamp(lt / 0.2)
        : copy.isNew ? turn : 1 - turn
      // Its own ground comes and goes with the form: no copy across it.
      if (copy.src.own) shows *= motion.clamp(1 - 2 * (copy.isNew ? at.now.fresh : at.now.old))
      var alpha = copy.src.alpha !== undefined ? copy.src.alpha : 1
      return alpha * shows * motion.beside(alpha * copy.color.a, at.now)
        * motion.within(at.now, at.x + copy.width * copy.k / 2, at.y + copy.height * copy.k / 2)
    }
  }

  // ---- a hairline stretching from one length to the other
  component Rule: Piece {
    id: rule
    // A line only one form has grows out of a point: its middle, or its top
    // for one that unspools.
    function seed(l) { return l.grow === "top" ? { x: l.x, y: l.y, w: l.w, h: 0, color: l.color } : { x: l.x + l.w / 2, y: l.y + l.h / 2, w: 0, h: 0, color: l.color } }
    readonly property var a: rule.f || rule.seed(rule.g)
    readonly property var b: rule.g || rule.seed(rule.f)
    readonly property var s: motion.placeOf(rule.flight, motion.now)
    readonly property real e: rule.s.e
    Rectangle {
      opacity: motion.beside(color.a, motion.now) * (rule.flight.leavesOne ? motion.clamp(rule.s.ex / 0.3) : 1)
        * (rule.flight.joinsOne ? 1 - motion.clamp((rule.s.ex - 0.6) / 0.3) : 1)
      x: rule.a.x + (rule.b.x - rule.a.x) * rule.s.ex
      y: rule.a.y + (rule.b.y - rule.a.y) * rule.e
      width: Math.max(1, rule.a.w + (rule.b.w - rule.a.w) * rule.e)
      height: Math.max(1, rule.a.h + (rule.b.h - rule.a.h) * rule.e)
      readonly property color from: rule.a.color
      readonly property color to: rule.b.color
      color: Qt.rgba(from.r + (to.r - from.r) * rule.e, from.g + (to.g - from.g) * rule.e, from.b + (to.b - from.b) * rule.e, from.a + (to.a - from.a) * rule.e)
    }
  }

  // ---- a shape flying with its row: centre, size, turn and colour move
  component Dot: Piece {
    id: dot
    // One form lacks it: it shrinks to (or grows from) a point on the
    // other's ground.
    readonly property var a: dot.f || Object.assign({}, dot.fa, { w: 0, h: 0 })
    readonly property var b: dot.g || Object.assign({}, dot.gb, { w: 0, h: 0 })
    readonly property color inkA: dot.a.color
    readonly property color inkB: dot.b.color
    readonly property var at: {
      var now = motion.now, s = motion.placeOf(dot.flight, now)
      var a = dot.a, b = dot.b, e = s.e
      var cx = a.cx + (b.cx - a.cx) * s.ex, cy = a.cy + (b.cy - a.cy) * s.ey
      var w = a.w + (b.w - a.w) * e, h = a.h + (b.h - a.h) * e
      var ink = Qt.rgba(dot.inkA.r + (dot.inkB.r - dot.inkA.r) * e, dot.inkA.g + (dot.inkB.g - dot.inkA.g) * e,
                        dot.inkA.b + (dot.inkB.b - dot.inkA.b) * e, dot.inkA.a + (dot.inkB.a - dot.inkA.a) * e)
      var alpha = a.alpha + (b.alpha - a.alpha) * e
      return { x: cx - w / 2, y: cy - h / 2, w: w, h: h, rot: a.rot + (b.rot - a.rot) * e,
        kind: (e < 0.5 ? dot.f || dot.g : dot.g || dot.f).kind || "circle",
        ink: ink,
        // Like text, a shape only one form has fades as it goes or comes, so
        // no speck lingers at the ground's edge.
        show: alpha * motion.beside(alpha * ink.a, now) * motion.within(now, cx, cy) * (!dot.f ? motion.clamp((s.lt - 0.3) / 0.5) : !dot.g ? 1 - motion.clamp(s.lt / 0.2) : 1) }
    }
    readonly property string kind: dot.at.kind
    Item {
      id: shape
      x: dot.at.x
      y: dot.at.y
      width: dot.at.w
      height: dot.at.h
      rotation: dot.at.rot
      opacity: dot.at.show
      Loader {
        active: dot.kind === "triangle"
        anchors.fill: parent
        sourceComponent: Shape {
          preferredRendererType: Shape.CurveRenderer
          ShapePath {
            strokeWidth: 0
            strokeColor: "transparent"
            fillColor: dot.at.ink
            startX: shape.width / 2; startY: 0
            PathLine { x: shape.width; y: shape.height }
            PathLine { x: 0; y: shape.height }
            PathLine { x: shape.width / 2; y: 0 }
          }
        }
      }
      Rectangle {
        visible: dot.kind !== "cross" && dot.kind !== "triangle"
        anchors.fill: parent
        radius: dot.kind === "circle" || dot.kind === "ring" ? width / 2 : 0
        color: dot.kind === "ring" ? "transparent" : dot.at.ink
        border.width: dot.kind === "ring" ? Math.max(2, width * 0.18) : 0
        border.color: dot.at.ink
        antialiasing: true
      }
      Rectangle { visible: dot.kind === "cross"; anchors.centerIn: parent; width: parent.width; height: parent.height * 0.3; color: dot.at.ink }
      Rectangle { visible: dot.kind === "cross"; anchors.centerIn: parent; width: parent.width * 0.3; height: parent.height; color: dot.at.ink }
    }
  }
}
