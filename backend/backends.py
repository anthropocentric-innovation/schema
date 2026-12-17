"""Adapter for the llama.cpp service that generates a schema, not its target backend."""
import os
from typing import Any, Protocol

import httpx


class GeneratorBackend(Protocol):
    async def complete(self, model: str, messages: list[dict[str, str]]) -> str: ...


class LlamaCppBackend:
    """Calls a llama.cpp server's chat completions endpoint."""

    def __init__(self, url: str, api_key_env: str | None = None, client: httpx.AsyncClient | None = None) -> None:
        self.url = url.rstrip("/")
        self.api_key_env = api_key_env
        self.client = client

    async def complete(self, model: str, messages: list[dict[str, str]]) -> str:
        headers = {}
        if self.api_key_env:
            key = os.environ.get(self.api_key_env)
            if not key:
                raise ValueError(f"Environment variable {self.api_key_env} is not set.")
            headers["Authorization"] = f"Bearer {key}"
        payload: dict[str, Any] = {"model": model, "messages": messages, "stream": False, "max_tokens": 2048, "chat_template_kwargs": {"enable_thinking": False}}
        # Accept either a server root or an API base ending in /v1.
        base = self.url if self.url.endswith("/v1") else f"{self.url}/v1"
        if self.client is not None:
            response = await self.client.post(f"{base}/chat/completions", json=payload, headers=headers)
            response.raise_for_status()
            body = response.json()
        else:
            async with httpx.AsyncClient(timeout=90) as client:
                response = await client.post(f"{base}/chat/completions", json=payload, headers=headers)
                response.raise_for_status()
                body = response.json()
        try:
            content = body["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError) as exc:
            raise RuntimeError("Generator backend returned an invalid completion.") from exc
        if not isinstance(content, str):
            raise RuntimeError("Generator backend returned no text.")
        return content