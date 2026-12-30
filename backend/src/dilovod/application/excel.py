"""«Вивантажити в Excel» (docs/contracts/stages4-7.md, rules 12 and 16): the same tables as on the
screen, as an .xlsx file. Only records about documents, never the documents themselves."""

from __future__ import annotations

from collections.abc import Iterable, Sequence
from io import BytesIO

from openpyxl import Workbook
from openpyxl.cell import Cell as XlCell
from openpyxl.cell import WriteOnlyCell
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter
from openpyxl.worksheet._write_only import WriteOnlyWorksheet

Cell = str | int | None


def book(sheets: Sequence[tuple[str, Sequence[str], Iterable[Sequence[Cell]]]]) -> bytes:
    """One sheet per (title, header, rows): bold header, frozen, columns wide enough to read."""
    wb = Workbook(write_only=True)
    for title, header, rows in sheets:
        ws = wb.create_sheet(title[:31])  # Excel's limit
        ws.freeze_panes = "A2"
        rows = [list(r) for r in rows]
        for i, name in enumerate(header):
            width = max([len(name), *(len(str(r[i] or "")) for r in rows)], default=8)
            ws.column_dimensions[get_column_letter(i + 1)].width = min(width + 2, 60)
        ws.append([_bold(ws, name) for name in header])
        for row in rows:
            ws.append(row)
    out = BytesIO()
    wb.save(out)
    return out.getvalue()


def _bold(ws: WriteOnlyWorksheet, value: str) -> XlCell:
    cell = WriteOnlyCell(ws, value=value)
    cell.font = Font(bold=True)
    return cell
