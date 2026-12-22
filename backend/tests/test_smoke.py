"""Smoke test: the installed package says the version written in pyproject.toml."""

import tomllib
from pathlib import Path

import dilovod

PYPROJECT = Path(__file__).parents[1] / "pyproject.toml"


def test_package_exposes_the_pyproject_version() -> None:
    expected = tomllib.loads(PYPROJECT.read_text(encoding="utf-8"))["project"]["version"]
    assert dilovod.__version__ == expected
