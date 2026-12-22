"""The program's version, from pyproject.toml (installed package metadata)."""

from importlib.metadata import PackageNotFoundError, version

try:
    VERSION = version("dilovod")
except PackageNotFoundError:  # running from a source tree that was never installed
    VERSION = "dev"
