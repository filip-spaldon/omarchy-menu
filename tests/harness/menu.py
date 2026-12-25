"""The menu under test: the real Menu.qml in a Qt engine, driven by keys and
read back as plain values.

    m = Menu(look="wayfinder", monitors=[monitor("DP-1", 2560, 1440)]).open()
    m.type("fire")
    m.press("Down")
    m.labels(), m.selected(), m.prop("activeTab")

Nothing is drawn and nothing is run: every command the menu starts is
answered from the fixtures (stage.py, Harness.qml). What the stand-ins do is
our reading of the real ones; a look at a real desktop keeps them honest.
"""
import json
import os
import shutil
import sys
import tempfile
import time
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from stage import APP, Stage, stage_plugin  # noqa: E402
from PySide6.QtCore import QMetaObject, QObject, Qt  # noqa: E402
from PySide6.QtQuick import QQuickWindow  # noqa: E402
from PySide6.QtTest import QTest  # noqa: E402

# Settled means: nothing the menu started is still going (see _pending), and
# nothing has changed for QUIET_MS and QUIET_TURNS turns of the event loop.
# On a busy machine 40 ms can pass within one turn; the turns still count.
QUIET_MS = 40
QUIET_TURNS = 8
# Only a menu that never comes to rest waits this long; every other test goes
# on as soon as it has. So it can be generous to a slow machine.
GIVE_UP_S = 30
# One-shot timers up to this long are work in progress (the file search's
# 200 ms debounce, the window list's refresh). Longer ones are clocks.
SHORT_TIMER_MS = 600

_staged = None
_live = None  # the one menu standing; making another takes it down


def _staged_plugin():
    """The plugin, staged once per test run."""
    global _staged
    if _staged is None:
        _staged = stage_plugin(os.path.join(tempfile.mkdtemp(prefix="omni-menu-test-"), "plugin"))
    return _staged


def cleanup():
    global _staged
    if _live is not None:
        _live.dispose()
    if _staged:
        shutil.rmtree(os.path.dirname(_staged), ignore_errors=True)
    _staged = None


def monitor(name, width, height, x=0, y=0, scale=1):
    """A monitor: its logical size and place."""
    return {"name": name, "x": x, "y": y, "width": width, "height": height, "scale": scale, "devicePixelRatio": scale}


def window(cls, title, workspace=1, recency=0):
    """An open window, as `hyprctl -j clients` lists it. recency 0 is the
    window focused now, 1 the one before it."""
    n = zlib.crc32(("%s|%s|%s" % (cls, title, workspace)).encode()) % 0xffff
    return {"address": "0xaaab%04x" % n, "class": cls, "initialClass": cls, "title": title,
            "workspace": {"id": workspace, "name": str(workspace)}, "mapped": True, "hidden": False,
            "focusHistoryID": recency, "pid": 1000 + n}


_MODIFIERS = {"alt": Qt.KeyboardModifier.AltModifier, "ctrl": Qt.KeyboardModifier.ControlModifier,
              "shift": Qt.KeyboardModifier.ShiftModifier, "super": Qt.KeyboardModifier.MetaModifier}
_KEYS = {"Enter": "Return", "Esc": "Escape"}


def _plain(value):
    """A QJSValue or QVariant as plain Python."""
    return value.toVariant() if hasattr(value, "toVariant") else value


class Menu:
    """Takes the fixtures of stage.Stage."""

    def __init__(self, **fixtures):
        global _live
        if _live is not None:
            _live.dispose()
        self.stage = Stage(_staged_plugin(), **fixtures)
        _live = self
        self.root, self.menu, self.win = self.stage.root, self.stage.menu, None
        self.settle()

    def dispose(self):
        global _live
        if _live is self:
            _live = None
        self.stage.dispose()
        self.root = self.menu = self.win = None

    # ---------------------------------------------------------- driving --

    def _pending(self):
        """What the menu has started and not finished: a process, a view being
        built, a short one-shot timer (a debounce, a deferred refresh)."""
        out = []
        for obj in self.root.findChildren(QObject):
            name = obj.metaObject().className()
            if name == "QQmlTimer":
                if obj.property("running") and not obj.property("repeat") and 0 < (obj.property("interval") or 0) <= SHORT_TIMER_MS:
                    out.append(obj)
            elif name == "QQuickLoader":
                if self.root.isLoading(obj):
                    out.append(obj)
            elif obj.property("running") is True and obj.property("command") is not None:
                out.append(obj)
        return out

    def _seen(self):
        """What a test would read: while it changes, the menu is at work."""
        return (self.root.property("runs"), len(self.rows()), self.prop("opened"), self.prop("rowsLoaded"),
                self.prop("selectedIndex"), self.prop("filterText"), self.prop("activeTab"))

    def settle(self):
        """Let the menu finish what it started."""
        give_up = time.monotonic() + GIVE_UP_S
        seen, since, turns, busy = None, time.monotonic(), 0, []
        while time.monotonic() < give_up:
            self.stage.pump(5)
            now = self._seen()
            if now != seen:
                seen, since, turns = now, time.monotonic(), 0
                continue
            turns += 1
            if turns < QUIET_TURNS or (time.monotonic() - since) * 1000 < QUIET_MS:
                continue
            # It looks at rest. Looked up only now, so nothing that came up
            # a moment ago is missed.
            busy = self._pending()
            if not busy:
                return self
            for obj in busy:
                # A debounce need not be waited out: end it now. What it does
                # comes in the same order, only the clock is skipped.
                if obj.metaObject().className() == "QQmlTimer":
                    obj.setProperty("running", False)
                    QMetaObject.invokeMethod(obj, "triggered")
            since, turns = time.monotonic(), 0
        raise AssertionError("the menu did not come to rest within %d s; still going: %s; last seen: %s" % (
            GIVE_UP_S, [o.metaObject().className() for o in busy] or "nothing, but its state keeps changing", seen))

    def open(self, **payload):
        """Open the launcher as SUPER + SPACE does, or with a summon payload."""
        self.menu.open(json.dumps(payload))
        if self.win is None:
            self.win = self.stage.win = [w for w in APP.topLevelWindows() if isinstance(w, QQuickWindow)][-1]
        self.win.show()
        self.win.requestActivate()
        return self.settle()

    def press(self, combo):
        """A key, with modifiers: "Down", "Alt+Left", "Shift+Enter", "x"."""
        *held, key = combo.split("+") if len(combo) > 1 else [combo]
        modifiers = Qt.KeyboardModifier.NoModifier
        for name in held:
            modifiers |= _MODIFIERS[name.lower()]
        QTest.keyClick(self.win, key if len(key) == 1 else getattr(Qt.Key, "Key_" + _KEYS.get(key, key)), modifiers)
        return self.settle()

    def type(self, text):
        for ch in text:
            QTest.keyClick(self.win, Qt.Key.Key_Space if ch == " " else ch)
        return self.settle()

    def clear(self):
        """Backspace until the query is empty."""
        for _ in self.prop("filterText"):
            QTest.keyClick(self.win, Qt.Key.Key_Backspace)
        return self.settle()

    # ---------------------------------------------------------- reading --

    def prop(self, name):
        return _plain(self.menu.property(name))

    def rows(self):
        """The rows on show, as the menu last put them in its list."""
        return list((_plain(self.menu.property("shownRows")) or {}).get("rows") or [])

    def labels(self, kind=None):
        return [r.get("label") for r in self.rows() if kind is None or r.get("kind") == kind]

    def sections(self):
        """Section titles in order, each once."""
        out = []
        for row in self.rows():
            section = str(row.get("section") or "")
            title = section[4:].split("|")[0] if section.startswith("hdr:") else section
            if title and title not in out:
                out.append(title)
        return out

    def selected(self):
        """The row under the cursor, or None while the cursor is off."""
        rows, at = self.rows(), self.prop("selectedIndex")
        return rows[at] if self.prop("cursorActive") and 0 <= at < len(rows) else None

    def launched(self):
        """What the menu handed to the shell to run (nothing ran)."""
        return [" ".join(map(str, argv)) for argv in (_plain(self.root.property("launched")) or [])]
