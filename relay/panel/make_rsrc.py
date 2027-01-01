"""The icon and the manifest of dilovod.exe as a COFF object that `go build` links by itself.

Run after changing deploy/dilovod-app.ico: python3 relay/panel/make_rsrc.py
Written by hand, 60 lines: the ready tools (go-winres, windres) would be one more download to trust.
"""

import struct
from pathlib import Path

here = Path(__file__).parent
ico = (here / "../../deploy/dilovod-app.ico").read_bytes()
MANIFEST = b"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0">
<trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges>
<requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo>
</assembly>"""
ICON, GROUP, MANIFEST_TYPE = 3, 14, 24

count = struct.unpack_from("<H", ico, 4)[0]
entries = [struct.unpack_from("<BBBBHHII", ico, 6 + 16 * i) for i in range(count)]
group = struct.pack("<HHH", 0, 1, count)
tree: dict[int, dict[int, bytes]] = {ICON: {}, GROUP: {}, MANIFEST_TYPE: {1: MANIFEST}}
for n, (w, h, colours, zero, planes, bits, size, offset) in enumerate(entries, 1):
    tree[ICON][n] = ico[offset : offset + size]
    group += struct.pack("<BBBBHHIH", w, h, colours, zero, planes or 1, bits, size, n)
tree[GROUP][1] = group

# type -> name -> language -> data entry; all directories first, then the data entries, then the bytes
leaves = [(t, n, data) for t, names in tree.items() for n, data in names.items()]
size_root = 16 + 8 * len(tree)
size_types = sum(16 + 8 * len(names) for names in tree.values())
at_lang = size_root + size_types
at_entry = at_lang + 24 * len(leaves)
at_data = at_entry + 16 * len(leaves)


def directory(ids: int) -> bytes:
    return struct.pack("<IIHHHH", 0, 0, 0, 0, 0, ids)


SUB = 0x80000000
root, types, langs, descr, blob, relocs = directory(len(tree)), b"", b"", b"", b"", []
leaf = 0
for t, names in tree.items():
    root += struct.pack("<II", t, SUB | (size_root + len(types)))
    types += directory(len(names))
    for n, data in names.items():
        types += struct.pack("<II", n, SUB | (at_lang + 24 * leaf))
        langs += directory(1) + struct.pack("<II", 0x409, at_entry + 16 * leaf)
        relocs.append(at_entry + 16 * leaf)  # the linker adds the section's address here
        descr += struct.pack("<IIII", at_data + len(blob), len(data), 0, 0)
        blob += data + b"\0" * (-len(data) % 8)
        leaf += 1
section = root + types + langs + descr + blob

raw = 20 + 40
at_relocs = raw + len(section)
at_symbols = at_relocs + 10 * len(relocs)
coff = struct.pack("<HHIIIHH", 0x8664, 1, 0, at_symbols, 1, 0, 0)
coff += struct.pack("<8sIIIIIIHHI", b".rsrc", 0, 0, len(section), raw, at_relocs, 0, len(relocs), 0, 0x40000040)
coff += section
coff += b"".join(struct.pack("<IIH", r, 0, 3) for r in relocs)  # IMAGE_REL_AMD64_ADDR32NB
coff += struct.pack("<8sIhHBB", b".rsrc", 0, 1, 0, 3, 0) + struct.pack("<I", 4)
(here / "rsrc_windows_amd64.syso").write_bytes(coff)
