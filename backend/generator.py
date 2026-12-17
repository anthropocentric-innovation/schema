"""Target-specific schema generators, independent of the inference service."""
import json
from collections.abc import AsyncIterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable

from gbnf import GBNF, GrammarParseError

from backends import GeneratorBackend

PROMPTS = Path(__file__).with_name("generator_prompts")


def validate_gbnf(grammar: str) -> None:
    """Parse a grammar with the gbnf package so a bad draft is rejected before it reaches the schema.

    Every failure becomes a ValueError; the generator's retry loop feeds it back to the model.
    """
    try:
        GBNF(grammar)
    except GrammarParseError as exc:
        raise ValueError(str(exc).strip()) from exc
    except KeyError as exc:
        raise ValueError(f"Rule {exc} is not defined in the grammar.") from exc
    except Exception as exc:
        raise ValueError(f"The grammar could not be parsed: {exc}") from exc


def gbnf_artifact(draft: dict[str, Any]) -> None:
    if not isinstance(draft.get("grammar"), str) or not draft["grammar"].strip():
        raise ValueError("Return a non-empty grammar string.")
    validate_gbnf(draft["grammar"])


@dataclass(frozen=True)
class GeneratorDefinition:
    id: str
    name: str
    prompt_file: str
    validate_artifact: Callable[[dict[str, Any]], None]

    def validate(self, draft: Any) -> dict[str, Any]:
        if not isinstance(draft, dict) or not all(isinstance(draft.get(k), str) and draft[k].strip() for k in ("description", "prompt")):
            raise ValueError("Return an object with non-empty description and prompt strings.")
        self.validate_artifact(draft)
        return draft


GENERATORS = {
    definition.id: definition for definition in (
        GeneratorDefinition("gbnf", "GBNF", "gbnf.md", gbnf_artifact),
    )
}


class SchemaGenerator:
    """A target format and prompt; the calling backend is supplied per run."""

    def __init__(self, definition: GeneratorDefinition, attempts: int = 2) -> None:
        self.definition = definition
        self.attempts = attempts

    async def events(self, backend: GeneratorBackend, model: str, intent: str, context: dict[str, Any] | None = None) -> AsyncIterator[dict[str, Any]]:
        """Run the generation, yielding progress events so callers can surface retries.

        Each model call is preceded by an `attempt` event carrying the previous
        validation error (empty on the first attempt); the run ends with a `draft`
        event or, when every attempt failed, an `error` event with the last error.
        """
        prompt = (PROMPTS / self.definition.prompt_file).read_text(encoding="utf-8").strip()
        base = json.dumps({"intent": intent, "context": context or {}}, ensure_ascii=False)
        feedback = ""
        last_error = ""
        for attempt in range(1, self.attempts + 1):
            yield {"type": "attempt", "attempt": attempt, "attempts": self.attempts, "error": last_error}
            try:
                content = await backend.complete(model, [{"role": "system", "content": prompt}, {"role": "user", "content": base + feedback}])
                text = content.strip()
                if text.startswith("```"):
                    lines = text.splitlines()
                    if len(lines) < 3 or lines[-1].strip() != "```":
                        raise ValueError("Incomplete code fence.")
                    text = "\n".join(lines[1:-1])
                yield {"type": "draft", "draft": self.definition.validate(json.loads(text))}
                return
            except (ValueError, TypeError) as exc:
                last_error = str(exc)
                feedback = f"\nYour previous response was invalid: {exc}. Return a corrected JSON object."
        yield {"type": "error", "error": f"Could not generate a valid {self.definition.name} draft.", "detail": last_error}

    async def generate(self, backend: GeneratorBackend, model: str, intent: str, context: dict[str, Any] | None = None) -> dict[str, Any]:
        message = f"Could not generate a valid {self.definition.name} draft."
        async for event in self.events(backend, model, intent, context):
            if event["type"] == "draft":
                return event["draft"]
            if event["type"] == "error":
                message = event["error"]
        raise RuntimeError(message)
