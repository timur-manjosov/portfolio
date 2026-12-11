#!/usr/bin/env python3
"""Verify the article ledger of timurmanjosov.com independently of the site's code.

Recomputes the hash chain of ``/ledger.json`` from the Markdown twins::

    d_i  = SHA-256(bytes of the twin, exactly as served)
    h_-1 = 32 zero bytes
    h_i  = SHA-256(h_{i-1} || d_i)        (raw bytes)

in order of (date, slug), code point order, and checks that the head is
the last hash. For every block with an OpenTimestamps proof it also checks
that the proof commits to exactly ``d_i`` (the SHA-256 in the proof's
header); whether the proof is anchored in Bitcoin is a question for
``ots verify``, which needs the network.

Shares no code with the site (src/lib/ledger.ts): standard library only.

Usage
-----
``python3 tests/ledger/verify_ledger.py --dist dist``
    read ledger.json, twins and proofs from a build.
``python3 tests/ledger/verify_ledger.py --base https://timurmanjosov.com``
    fetch them from the live site.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
import urllib.parse
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any

GENESIS = "00" * 32
HEX64 = re.compile(r"^[0-9a-f]{64}$")
DAY = re.compile(r"^\d{4}-\d{2}-\d{2}$")
SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
#: Header of a detached OpenTimestamps proof: magic, major version 1, file-hash op SHA-256.
OTS_MAGIC = b"\x00OpenTimestamps\x00\x00Proof\x00\xbf\x89\xe2\xe8\x84\xe8\x92\x94"
OTS_SHA256 = 0x08
MAX_BYTES = 4 * 1024 * 1024

#: Reads one site path (``/ledger.json``, ``/writing/x/index.md``) as bytes.
Reader = Callable[[str], bytes]


class LedgerError(Exception):
    """The ledger does not hold."""


def dist_reader(root: Path) -> Reader:
    """Read site paths from a build directory, never outside it.

    Parameters
    ----------
    root : Path
        The build output (``dist``).

    Returns
    -------
    Reader
        Function from site path to bytes.
    """
    base = root.resolve()

    def read(path: str) -> bytes:
        target = (base / path.lstrip("/")).resolve()
        if base not in target.parents:
            raise LedgerError(f"{path}: outside {root}")
        return target.read_bytes()

    return read


def http_reader(base: str) -> Reader:
    """Read site paths over HTTPS from ``base``.

    Parameters
    ----------
    base : str
        Origin such as ``https://timurmanjosov.com``.

    Returns
    -------
    Reader
        Function from site path to bytes.
    """
    origin = base.rstrip("/")
    if not origin.startswith("https://"):
        raise LedgerError("--base must be an https:// origin")

    def read(path: str) -> bytes:
        request = urllib.request.Request(origin + path, headers={"User-Agent": "verify-ledger/1"})
        with urllib.request.urlopen(request, timeout=20) as answer:
            body: bytes = answer.read(MAX_BYTES + 1)
        if len(body) > MAX_BYTES:
            raise LedgerError(f"{path}: larger than {MAX_BYTES} bytes")
        return body

    return read


def site_path(url: str, origin: str) -> str:
    """Turn an absolute URL of the ledger into a site path on ``origin``.

    Parameters
    ----------
    url : str
        Absolute URL from ``ledger.json``.
    origin : str
        Expected scheme and host, e.g. ``https://timurmanjosov.com``.

    Returns
    -------
    str
        The path, starting with ``/``.

    Raises
    ------
    LedgerError
        If the URL points to another origin.
    """
    parts = urllib.parse.urlsplit(url)
    if f"{parts.scheme}://{parts.netloc}" != origin or parts.query or parts.fragment:
        raise LedgerError(f"{url}: not a plain URL on {origin}")
    return parts.path


def sha256(data: bytes) -> bytes:
    """Return the SHA-256 of ``data``.

    Parameters
    ----------
    data : bytes
        Input.

    Returns
    -------
    bytes
        32-byte digest.
    """
    return hashlib.sha256(data).digest()


def ots_digest(proof: bytes) -> str:
    """Return the SHA-256 a detached OpenTimestamps proof commits to.

    Parameters
    ----------
    proof : bytes
        Contents of a ``.ots`` file.

    Returns
    -------
    str
        The hex digest of the stamped file.

    Raises
    ------
    LedgerError
        If the header is not that of a version-1 SHA-256 proof.
    """
    head = len(OTS_MAGIC)
    if not proof.startswith(OTS_MAGIC) or len(proof) < head + 2 + 32:
        raise LedgerError("not an OpenTimestamps proof")
    if proof[head] != 1:
        raise LedgerError(f"OpenTimestamps major version {proof[head]}, expected 1")
    if proof[head + 1] != OTS_SHA256:
        raise LedgerError("OpenTimestamps proof is not over SHA-256")
    return proof[head + 2 : head + 2 + 32].hex()


def verify(read: Reader, origin: str) -> list[str]:
    """Check the whole ledger.

    Parameters
    ----------
    read : Reader
        Source of ``/ledger.json``, the twins and the proofs.
    origin : str
        Origin the URLs in ``ledger.json`` must use.

    Returns
    -------
    list of str
        One line per block, for the report.

    Raises
    ------
    LedgerError
        Naming the first problem found.
    """
    try:
        ledger: Any = json.loads(read("/ledger.json"))
    except json.JSONDecodeError as error:
        raise LedgerError(f"/ledger.json is not JSON: {error}") from error
    if not isinstance(ledger, dict) or ledger.get("version") != 1 or ledger.get("genesis") != GENESIS:
        raise LedgerError("/ledger.json: unknown version or genesis")
    blocks = ledger.get("blocks")
    if not isinstance(blocks, list):
        raise LedgerError("/ledger.json: blocks is not a list")
    keys = [(b.get("date"), b.get("slug")) for b in blocks if isinstance(b, dict)]
    if len(keys) != len(blocks) or not all(isinstance(d, str) and isinstance(s, str) for d, s in keys):
        raise LedgerError("/ledger.json: a block lacks date or slug")
    if keys != sorted(keys):
        raise LedgerError("/ledger.json: blocks are not in (date, slug) order")
    if len({s for _, s in keys}) != len(keys):
        raise LedgerError("/ledger.json: duplicate slug")
    prev = bytes(32)
    lines: list[str] = []
    for i, block in enumerate(blocks):
        slug = block["slug"]
        if block.get("index") != i or not SLUG.match(slug) or not DAY.match(block["date"]):
            raise LedgerError(f"block {i}: bad index, slug or date")
        if block.get("prev") != prev.hex():
            raise LedgerError(f"block {i} ({slug}): prev does not match the previous hash")
        twin = read(site_path(str(block.get("twin")), origin))
        digest = sha256(twin)
        if block.get("digest") != digest.hex():
            raise LedgerError(f"block {i} ({slug}): d_i differs from SHA-256 of the twin")
        current = sha256(prev + digest)
        if block.get("hash") != current.hex():
            raise LedgerError(f"block {i} ({slug}): h_i differs from SHA-256(h_(i-1) || d_i)")
        note = "no proof"
        ots = block.get("ots")
        if ots is not None:
            proof = read(site_path(str(ots.get("url")), origin))
            if ots_digest(proof) != digest.hex():
                raise LedgerError(f"block {i} ({slug}): the OpenTimestamps proof is for another text")
            if not str(ots.get("url")).endswith(f"/{digest.hex()[:16]}.md.ots"):
                raise LedgerError(f"block {i} ({slug}): proof file name does not match d_i")
            note = f"proof {ots.get('status')}"
        lines.append(f"#{i:02d} {current.hex()[:8]} {block['date']} {slug} ({note})")
        prev = current
    if ledger.get("head") != prev.hex():
        raise LedgerError("/ledger.json: head is not the last hash")
    return lines


def main(argv: list[str] | None = None) -> int:
    """Run the verifier.

    Parameters
    ----------
    argv : list of str, optional
        Command line arguments.

    Returns
    -------
    int
        0 if the ledger holds, 1 otherwise.
    """
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0] if __doc__ else None)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--dist", type=Path, help="build directory")
    source.add_argument("--base", help="https:// origin of the live site")
    parser.add_argument("--origin", default="https://timurmanjosov.com", help="origin the ledger's URLs use")
    args = parser.parse_args(argv)
    read = dist_reader(args.dist) if args.dist else http_reader(args.base)
    try:
        lines = verify(read, args.origin.rstrip("/"))
    except (LedgerError, OSError, KeyError, TypeError, AttributeError) as error:
        print(f"✗ ledger: {error}", file=sys.stderr)
        return 1
    for line in lines:
        print(f"  {line}")
    print(f"✓ ledger: {len(lines)} blocks, chain and head recomputed from the twins")
    return 0


if __name__ == "__main__":
    sys.exit(main())
