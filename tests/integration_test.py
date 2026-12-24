#!/usr/bin/env python3
"""The whole menu, driven by keys: the real Menu.qml in a Qt engine, on a
machine described by fixtures (tests/harness/). Nothing is drawn and nothing
is run, so it needs no desktop.

Needs PySide6 and the installed Omarchy shell (OMARCHY_SHELL, default
/usr/share/omarchy/shell) for its qs.Commons and qs.Ui.

Run with: python3 tests/integration_test.py [-v] [Class[.test] ...]
"""
import os
import sys
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
SHELL = os.environ.get("OMARCHY_SHELL", "/usr/share/omarchy/shell")

try:
    import PySide6  # noqa: F401
except ImportError:
    print("no PySide6")
    sys.exit(77)
if not all(os.path.isdir(os.path.join(SHELL, module)) for module in ("Commons", "Ui")):
    print("no Omarchy shell at " + SHELL)
    sys.exit(77)

sys.path.insert(0, os.path.join(HERE, "harness"))
from menu import Menu, cleanup, window  # noqa: E402

WINDOWS = [
    window("firefox", "Mozilla Firefox — Fire safety tips", workspace=1, recency=0),
    window("Alacritty", "~/src", workspace=2, recency=1),
    window("obsidian", "notes — Obsidian", workspace=3, recency=2),
]


class Search(unittest.TestCase):
    """Opening, typing, moving through results and leaving."""

    def setUp(self):
        self.m = Menu(clients=WINDOWS).open()

    def test_it_opens_as_an_empty_prompt(self):
        self.assertTrue(self.m.prop("opened"))
        self.assertEqual(self.m.prop("activeTab"), "all")
        self.assertEqual((self.m.rows(), self.m.selected()), ([], None))

    def test_typing_fills_all_in_section_order_with_the_cursor_on_the_first_row(self):
        m = self.m.type("fire")
        self.assertEqual(m.sections(), ["Apps", "Windows", "System", "Files", "Folders"])
        self.assertEqual(m.labels("app"), ["Firefox", "Firewall Settings", "Fireworks Demo"])
        self.assertEqual(m.labels("window"), ["Mozilla Firefox — Fire safety tips"])
        self.assertEqual(m.selected()["label"], "Firefox")

    def test_down_and_up_move_the_cursor(self):
        m = self.m.type("fire").press("Down")
        self.assertEqual(m.selected()["label"], "Firewall Settings")
        self.assertEqual(m.press("Up").selected()["label"], "Firefox")

    def test_tab_goes_to_the_next_tab_and_keeps_the_query(self):
        m = self.m.type("fire").press("Tab")
        self.assertEqual((m.prop("activeTab"), m.prop("filterText")), ("apps", "fire"))
        self.assertEqual({row["kind"] for row in m.rows()}, {"app"})

    def test_enter_starts_the_app_and_closes(self):
        m = self.m.type("firew").press("Enter")
        self.assertFalse(m.prop("opened"))
        self.assertEqual(len(m.launched()), 1)
        self.assertIn("firewall-settings", m.launched()[0])

    def test_emptying_the_query_goes_back_to_the_prompt(self):
        self.assertEqual(self.m.type("fire").clear().rows(), [])

    def test_escape_clears_the_query_first_then_closes(self):
        m = self.m.type("fire").press("Esc")
        self.assertEqual((m.prop("opened"), m.prop("filterText")), (True, ""))
        self.assertFalse(m.press("Esc").prop("opened"))

    def test_it_opens_clean_the_next_time(self):
        m = self.m.type("fire").press("Esc").press("Esc").open()
        self.assertEqual((m.prop("opened"), m.prop("filterText"), m.rows()), (True, "", []))


if __name__ == "__main__":
    try:
        unittest.main()
    finally:
        cleanup()
