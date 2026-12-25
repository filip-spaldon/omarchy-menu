#!/usr/bin/env python3
"""The row of tabs as Qt draws it: one line where it can be had (TabBar.qml,
Tabs.fitLine). Needs PySide6, but not Omarchy."""
import os
from pathlib import Path
import re
import sys
import tempfile
import unittest

os.environ.setdefault("QT_QPA_PLATFORM", "offscreen")
os.environ.setdefault("QT_QPA_PLATFORMTHEME", "generic")

try:
    import PySide6  # noqa: F401
except ImportError:
    print("no PySide6")
    sys.exit(77)  # skipped, not passed

from PySide6.QtCore import QEvent, QUrl
from PySide6.QtGui import QGuiApplication
from PySide6.QtQml import QQmlComponent, QQmlEngine
from PySide6.QtQuick import QQuickWindow

ROOT = Path(__file__).resolve().parents[1]
APP = QGuiApplication([])

# The little of Omarchy's shell that TabBar.qml uses, so it loads without it.
COMMONS = {
    "qmldir": "module qs.Commons\nsingleton Style 1.0 Style.qml\nsingleton Color 1.0 Color.qml\nsingleton Util 1.0 Util.qml\n",
    "Style.qml": "pragma Singleton\nimport QtQuick\nQtObject { property var spacing: ({ hairline: 1 }); function space(n) { return n } }\n",
    "Color.qml": "pragma Singleton\nimport QtQuick\nQtObject { property color accent: 'blue'; property var menu: ({ foreground: 'white', background: 'black' }) }\n",
    "Util.qml": "pragma Singleton\nimport QtQuick\nQtObject { function alpha(c, a) { return Qt.rgba(c.r, c.g, c.b, a) } }\n",
}
LABELS = ["All", "Apps", "Windows", "Clipboard", "System", "Files", "Folders"]
# The tabs' own icons: often from a fallback font, wider than the text's.
ICONS = dict(re.findall(r'id: "(\w+)",.*?icon: "([^"]+)"', (ROOT / "Tabs.js").read_text()))


class TabLineTests(unittest.TestCase):
    """The chips as drawn. Fonts differ between machines, so every width here
    is taken from the row's own length."""

    def setUp(self):
        self.imports = tempfile.TemporaryDirectory()
        commons = Path(self.imports.name) / "qs" / "Commons"
        commons.mkdir(parents=True)
        for name, text in COMMONS.items():
            (commons / name).write_text(text)
        self.engine = QQmlEngine()
        self.engine.addImportPath(self.imports.name)
        self.component = QQmlComponent(self.engine, QUrl.fromLocalFile(str(ROOT / "TabBar.qml")))
        self.assertFalse(self.component.isError(), [e.toString() for e in self.component.errors()])
        self.window = QQuickWindow()  # only an item in a window is laid out
        self.window.resize(200, 200)
        self.window.show()
        self.bars = []

    def tearDown(self):
        for bar in self.bars:  # before the engine that owns their types
            bar.deleteLater()
        APP.sendPostedEvents(None, QEvent.DeferredDelete)
        self.bars = self.component = None
        self.window.close()
        self.window.deleteLater()
        self.engine.deleteLater()
        APP.sendPostedEvents(None, QEvent.DeferredDelete)
        self.engine = None
        self.imports.cleanup()

    def bar(self, **properties):
        tabs = [{"id": label.lower(), "label": label, "icon": ICONS[label.lower()]} for label in LABELS]
        bar = self.component.createWithInitialProperties({
            "tabs": tabs, "activeTab": "all", "fontFamily": "monospace", "fontSize": 12,
            "foreground": "white", "accent": "blue", "width": 5000, **properties})
        self.assertIsNotNone(bar, [e.toString() for e in self.component.errors()])
        QQmlEngine.setObjectOwnership(bar, QQmlEngine.CppOwnership)
        bar.setParentItem(self.window.contentItem())
        self.bars.append(bar)
        return bar

    def chips(self, bar):
        """(x, y, width) of each chip. Taking a picture finishes the layout:
        the labels first, then the chips around them, then the row."""
        for _ in range(3):
            APP.processEvents()
            self.window.grabWindow()
        flow = next(i for i in bar.childItems() if i.metaObject().className() == "QQuickFlow")
        chips = [(i.x(), i.y(), i.width()) for i in flow.childItems() if i.property("modelData") is not None]
        self.assertEqual(len(chips), len(LABELS))
        return chips

    def lines(self, bar):
        chips = self.chips(bar)
        for x, _, width in chips:
            self.assertLessEqual(x + width, bar.property("width"))
        return len({y for _, y, _ in chips})

    def length(self, bar):
        x, _, width = self.chips(bar)[-1]
        return x + width

    def fit(self, bar):
        fit = bar.property("fit")
        return fit.toVariant() if hasattr(fit, "toVariant") else fit

    def test_a_row_a_little_too_long_stays_on_one_line(self):
        bar = self.bar()
        full = self.length(bar)
        bar.setProperty("width", full)
        self.assertEqual((self.lines(bar), self.fit(bar)["pad"]), (1, 20))
        for short in (1, 20, 50, 80):
            bar.setProperty("width", full - short)
            self.assertEqual((self.lines(bar), self.fit(bar)["icons"]), (1, True), short)

    def test_the_icons_go_before_the_row_wraps(self):
        bar = self.bar()
        full = self.length(bar)
        bar.setProperty("width", full - 100)
        self.assertEqual((self.lines(bar), self.fit(bar)["icons"]), (1, False))
        # Too narrow for that too: two lines, drawn as in a wide card.
        bar.setProperty("width", full / 2)
        self.assertGreater(self.lines(bar), 1)
        self.assertEqual((self.fit(bar)["icons"], self.fit(bar)["pad"]), (True, 20))

    def test_a_tab_switch_moves_no_chip(self):
        bar = self.bar()
        full = self.length(bar)
        for short in (0, 50, 100):
            bar.setProperty("width", full - short)
            bar.setProperty("activeTab", "all")
            before = self.chips(bar)
            bar.setProperty("activeTab", "folders")
            for (x, y, _), (x2, y2, _) in zip(before, self.chips(bar)):
                self.assertAlmostEqual(x, x2, delta=1)
                self.assertEqual(y, y2)

    def test_counts_never_wrap_a_row_that_fits_without_them(self):
        for style in ("chip", "station"):
            bar = self.bar(tabStyle=style)
            full = self.length(bar)
            bar.setProperty("width", full - 40)
            self.assertEqual(self.lines(bar), 1, style)
            for count in (3, 42, 1000):
                for tab in ("all", "apps", "folders"):
                    bar.setProperty("counts", {i.lower(): count for i in LABELS[1:]})
                    bar.setProperty("activeTab", tab)
                    self.assertEqual(self.lines(bar), 1, (style, count, tab))

    def test_wayfinders_stops_stay(self):
        bar = self.bar(tabStyle="station")
        full = self.length(bar)
        bar.setProperty("width", full - 40)
        self.assertEqual(self.lines(bar), 1)
        bar.setProperty("width", full - 120)
        self.assertGreater(self.lines(bar), 1)
        self.assertTrue(self.fit(bar)["icons"])


if __name__ == "__main__":
    unittest.main()
