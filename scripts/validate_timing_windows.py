#!/usr/bin/env python3
"""Backwards-compatible CLI wrapper for `data/timing_windows.json` validation."""

from __future__ import annotations

import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

from validate_windows import (
    DEFAULT_DATA,
    DEFAULT_TIMING,
    main as _validate_windows_main,
    validate_timing_windows,
)

__all__ = ["DEFAULT_DATA", "DEFAULT_TIMING", "validate_timing_windows", "main"]


def main(argv: list[str] | None = None) -> int:
    return _validate_windows_main(argv, fixed_mode="timing")


if __name__ == "__main__":
    sys.exit(main())
