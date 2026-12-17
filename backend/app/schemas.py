from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

from .identifiers import normalize_identifiers


class CompanyInput(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    currency: Literal["CAD", "USD", "EUR"] = "CAD"
    notes: str = Field(default="", max_length=5000)
    icon: Literal[
        "building",
        "briefcase",
        "store",
        "factory",
        "home",
        "car",
        "heart",
        "leaf",
        "coffee",
        "laptop",
        "shopping-bag",
        "landmark",
    ] = "building"

    @field_validator("name")
    @classmethod
    def clean_name(cls, value):
        if not value.strip():
            raise ValueError("Le nom est obligatoire")
        return value.strip()


class AccountInput(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    kind: Literal["checking", "credit_card"]
    identifiers: str = Field(default="", max_length=1000)

    @field_validator("name")
    @classmethod
    def clean_name(cls, value):
        if not value.strip():
            raise ValueError("Le nom est obligatoire")
        return value.strip()

    @model_validator(mode="after")
    def validate_identifiers(self):
        self.identifiers = normalize_identifiers(self.identifiers, self.kind)
        return self


class TransactionUpdate(BaseModel):
    kind: Literal["income", "expense", "transfer"]
    category: str = Field(default="", max_length=120)
    notes: str = Field(default="", max_length=5000)


class TransferPairInput(BaseModel):
    counterpart_id: str = Field(min_length=1, max_length=36)


class CategoryInput(BaseModel):
    name: str = Field(min_length=1, max_length=120)

    @field_validator("name")
    @classmethod
    def clean_category(cls, value):
        value = " ".join(value.split())
        if not value or value.casefold() == "sans catégorie".casefold():
            raise ValueError(
                "Choisissez un nom de catégorie différent de « Sans catégorie »."
            )
        return value


class CategoryRuleInput(BaseModel):
    category_id: str = Field(min_length=1, max_length=36)
    operator: Literal["contains", "startsWith", "endsWith", "like"]
    pattern: str = Field(min_length=1, max_length=240)
    priority: int = Field(default=100, ge=0, le=10000)
    enabled: bool = True

    @field_validator("pattern")
    @classmethod
    def nonempty_pattern(cls, value):
        if not value.strip():
            raise ValueError("Le motif est obligatoire.")
        return value


class RuleTestInput(BaseModel):
    description: str = Field(max_length=2000)
