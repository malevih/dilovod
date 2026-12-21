"""Smoke test: proves the package installs and the test pipeline runs."""

import dilovod


def test_package_exposes_version() -> None:
    assert dilovod.__version__ == "0.1.0"
