from core import uid
from pydantic import BaseModel, Field, model_validator


class Word(BaseModel):
    id: str = Field(default_factory=uid, max_length=128)
    startMs: int = Field(ge=0)
    endMs: int
    speakerId: str | None = None
    revision: int = Field(ge=1, default=1)
    text: str
    withdrawn: bool = False
    context: str = ""

    @model_validator(mode="after")
    def valid(self):
        if self.endMs <= self.startMs:
            raise ValueError("end")
        return self
