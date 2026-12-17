"""Local implementation of the storage boundary; persist relative keys only."""

import re
from pathlib import Path
from typing import Protocol


class Storage(Protocol):
    def put(self, key: str, content: bytes) -> None: ...
    def path(self, key: str) -> Path: ...
    def delete(self, key: str) -> None: ...


class LocalStorage:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def path(self, key):
        target = (self.root / key).resolve()
        if not target.is_relative_to(self.root):
            raise ValueError("Chemin de stockage invalide")
        return target

    def put(self, key, content):
        target = self.path(key)
        target.parent.mkdir(parents=True, exist_ok=True)
        # UUID keys plus exclusive creation prevent accidental replacement.
        with target.open("xb") as f:
            f.write(content)

    def delete(self, key):
        self.path(key).unlink(missing_ok=True)


def safe_filename(name: str):
    name = re.split(r"[/\\]", name or "document")[-1]
    name = re.sub(r"[^\w.() -]", "_", name).strip(". ")
    return name[:180] or "document"
