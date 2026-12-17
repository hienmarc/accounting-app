import json
from datetime import UTC, datetime
from uuid import UUID, uuid4

from .storage import LocalStorage, safe_filename


class ExcelTemplateStore:
    def __init__(self, storage: LocalStorage):
        self.storage = storage
        self.storage.path("excel_templates").mkdir(parents=True, exist_ok=True)

    @staticmethod
    def _canonical_id(template_id):
        try:
            return str(UUID(template_id))
        except (AttributeError, ValueError):
            raise KeyError(template_id) from None

    def _key(self, template_id, extension):
        canonical_id = self._canonical_id(template_id)
        return f"excel_templates/{canonical_id}.{extension}"

    def get(self, template_id):
        canonical_id = self._canonical_id(template_id)
        metadata_path = self.storage.path(self._key(canonical_id, "json"))
        file_path = self.storage.path(self._key(canonical_id, "xlsx"))
        if not metadata_path.is_file() or not file_path.is_file():
            raise KeyError(template_id)
        metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
        if metadata.get("id") != canonical_id:
            raise RuntimeError("Métadonnées de modèle Excel incohérentes.")
        return {
            **metadata,
            "size": file_path.stat().st_size,
            "path": file_path,
        }

    def list(self):
        directory = self.storage.path("excel_templates")
        return sorted(
            (self.get(metadata.stem) for metadata in directory.glob("*.json")),
            key=lambda template: (template["name"].casefold(), template["id"]),
        )

    def add(self, filename, content):
        name = safe_filename(filename)
        if not name.lower().endswith(".xlsx"):
            raise ValueError("Le fichier doit avoir l’extension .xlsx.")
        template_id = str(uuid4())
        metadata = {
            "id": template_id,
            "name": name,
            "created_at": datetime.now(UTC).isoformat(),
        }
        file_key = self._key(template_id, "xlsx")
        self.storage.put(file_key, content)
        try:
            self.storage.put(
                self._key(template_id, "json"),
                json.dumps(metadata, ensure_ascii=False).encode("utf-8"),
            )
        except OSError:
            self.storage.delete(file_key)
            raise
        return self.get(template_id)

    def delete(self, template_id):
        template = self.get(template_id)
        self.storage.delete(self._key(template["id"], "xlsx"))
        self.storage.delete(self._key(template["id"], "json"))
