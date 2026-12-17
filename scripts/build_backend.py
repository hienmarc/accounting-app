import importlib.util
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
DESTINATION = ROOT / "frontend" / "backend-dist"
WORK = ROOT / "build" / "pyinstaller"

def add_data(source: Path, destination: str) -> str:
    return f"{source}{os.pathsep}{destination}"


def main() -> None:
    if importlib.util.find_spec("PyInstaller") is None:
        local_python = BACKEND / ".venv" / (
            "Scripts/python.exe" if os.name == "nt" else "bin/python"
        )
        if local_python.is_file() and local_python.resolve() != Path(sys.executable):
            subprocess.run(
                [str(local_python), str(Path(__file__).resolve())], check=True
            )
            return
        raise SystemExit("PyInstaller is missing; install backend[desktop] first.")

    from PyInstaller.__main__ import run

    run(
        [
            "--noconfirm",
            "--clean",
            "--onedir",
            "--name",
            "comptoir-api",
            "--distpath",
            str(DESTINATION),
            "--workpath",
            str(WORK),
            "--specpath",
            str(WORK),
            "--paths",
            str(BACKEND),
            "--collect-all",
            "uvicorn",
            "--add-data",
            add_data(BACKEND / "alembic.ini", "."),
            "--add-data",
            add_data(BACKEND / "alembic", "alembic"),
            "--add-data",
            add_data(BACKEND / "app" / "templates", "app/templates"),
            str(BACKEND / "app" / "desktop.py"),
        ]
    )


if __name__ == "__main__":
    main()
