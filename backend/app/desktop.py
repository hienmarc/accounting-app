import argparse
import os
import sys
from pathlib import Path

from alembic.config import Config
from sqlalchemy.engine import URL

from alembic import command


def resource_root() -> Path:
    if getattr(sys, "frozen", False):
        return Path(sys._MEIPASS)
    return Path(__file__).resolve().parents[1]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--data-dir", type=Path, required=True)
    args = parser.parse_args()

    data_dir = args.data_dir.expanduser().resolve()
    data_dir.mkdir(parents=True, exist_ok=True)
    database_url = URL.create(
        "sqlite", database=str(data_dir / "accounting.db")
    ).render_as_string(hide_password=False)
    os.environ["DATABASE_URL"] = database_url
    os.environ["STORAGE_DIR"] = str(data_dir)

    config = Config(str(resource_root() / "alembic.ini"))
    config.set_main_option("script_location", str(resource_root() / "alembic"))
    config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
    command.upgrade(config, "head")

    from app.config import Settings
    from app.main import create_app

    settings = Settings(
        _env_file=None,
        database_url=database_url,
        storage_dir=data_dir,
    )
    from uvicorn import run

    run(create_app(settings), host=args.host, port=args.port, log_level="info")


if __name__ == "__main__":
    main()
