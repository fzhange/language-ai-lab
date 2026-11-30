"""Bounded, read-only retrieval from the same knowledge root as /notes."""

import os
from pathlib import Path

from langchain_core.tools import tool

_DEFAULT_ROOT = Path(__file__).resolve().parents[4] / "nature-of-language-knowledge-base"


def _root() -> Path:
    return Path(os.environ.get("NOL_ROOT", str(_DEFAULT_ROOT))).expanduser().resolve()


def _allowed(root: Path, path: Path) -> bool:
    return (
        path.is_relative_to(root)
        and path.suffix == ".md"
        and path.name != "AGENTS.md"
        and not any(part.startswith(".") for part in path.relative_to(root).parts)
        and path.is_file()
    )


@tool
def search_knowledge(query: str) -> list[dict[str, str]]:
    """Find language notes by a short word, phrase, or topic. Returns up to 6 paths and snippets."""
    query = query.strip().casefold()
    if not query or len(query) > 200:
        return [{"error": "Use a query of 1–200 characters."}]
    root = _root()
    if not root.is_dir():
        return [{"error": "Language notes are unavailable. Check NOL_ROOT."}]
    matches = []
    for candidate in sorted(root.rglob("*.md")):
        path = candidate.resolve()
        if not _allowed(root, path):
            continue
        with path.open(encoding="utf-8") as source:
            content = source.read(100_000)
        relative = path.relative_to(root).as_posix()
        offset = content.casefold().find(query)
        if query in relative.casefold() or offset >= 0:
            start = max(0, offset - 120)
            matches.append({"path": relative, "snippet": content[start:start + 700]})
        if len(matches) == 6:
            break
    return matches


@tool
def read_knowledge(path: str) -> str:
    """Read a Markdown language note at a relative path returned by search_knowledge. Read-only."""
    root = _root()
    candidate = (root / path).resolve()
    if Path(path).is_absolute() or not _allowed(root, candidate):
        return "Note not found or path is not permitted."
    with candidate.open(encoding="utf-8") as source:
        return source.read(20_000)
