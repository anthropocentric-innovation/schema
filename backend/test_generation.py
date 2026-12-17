"""Tests for the independent target-format and inference-service choices."""
import asyncio
import json
import unittest
from unittest.mock import patch

import httpx
from fastapi.testclient import TestClient

from backends import LlamaCppBackend
from generator import GENERATORS, SchemaGenerator
from main import app, backend_headers, validate_config


class FakeBackend:
    def __init__(self, replies):
        self.replies = iter(replies)
        self.messages = []

    async def complete(self, model, messages):
        self.messages.append((model, messages))
        return next(self.replies)


def sse_events(text: str) -> list[dict]:
    return [json.loads(line[len("data: "):]) for line in text.splitlines() if line.startswith("data: ") and line != "data: [DONE]"]


class GeneratorTests(unittest.IsolatedAsyncioTestCase):
    async def test_target_formats_have_distinct_prompts_and_results(self):
        backend = FakeBackend([json.dumps({"description": "d", "prompt": "p", "grammar": 'root ::= "yes"'})])
        result = await SchemaGenerator(GENERATORS["gbnf"]).generate(backend, "generator-model", "intent")
        self.assertEqual(result, {"description": "d", "prompt": "p", "grammar": 'root ::= "yes"'})
        self.assertIn("gbnf", backend.messages[0][1][0]["content"].lower())

    async def test_invalid_result_is_retried_with_feedback(self):
        backend = FakeBackend(['{"description":"d"}', '{"description":"d","prompt":"p","grammar":"root ::= \\"yes\\""}'])
        result = await SchemaGenerator(GENERATORS["gbnf"]).generate(backend, "m", "extract contacts")
        self.assertEqual(result["grammar"], 'root ::= "yes"')
        self.assertIn("previous response was invalid", backend.messages[1][1][1]["content"])

    async def test_unparseable_grammar_is_retried_with_the_parser_error(self):
        backend = FakeBackend([
            json.dumps({"description": "d", "prompt": "p", "grammar": 'root := "yes"'}),
            json.dumps({"description": "d", "prompt": "p", "grammar": 'root ::= "yes"'}),
        ])
        result = await SchemaGenerator(GENERATORS["gbnf"]).generate(backend, "m", "intent")
        self.assertEqual(result["grammar"], 'root ::= "yes"')
        self.assertIn("Failed to parse grammar", backend.messages[1][1][1]["content"])

    async def test_grammar_without_a_root_rule_exhausts_the_attempts(self):
        draft = json.dumps({"description": "d", "prompt": "p", "grammar": 'foo ::= "x"'})
        backend = FakeBackend([draft, draft])
        with self.assertRaises(RuntimeError):
            await SchemaGenerator(GENERATORS["gbnf"]).generate(backend, "m", "intent")
        self.assertIn("not defined", backend.messages[1][1][1]["content"])

    async def test_realistic_grammar_is_accepted(self):
        grammar = 'root ::= value\nvalue ::= "{" ws key ws ":" ws value ws "}"\nkey ::= [a-z]+\nws ::= [ \\t\\n]*'
        backend = FakeBackend([json.dumps({"description": "d", "prompt": "p", "grammar": grammar})])
        result = await SchemaGenerator(GENERATORS["gbnf"]).generate(backend, "m", "intent")
        self.assertEqual(result["grammar"], grammar)

    async def test_adapters_use_their_own_protocols(self):
        requests = []
        def respond(request):
            requests.append(request)
            return httpx.Response(200, json={"choices": [{"message": {"content": "ok"}}]})
        original = httpx.AsyncClient
        def client(**kwargs):
            return original(transport=httpx.MockTransport(respond), **kwargs)
        with patch("backends.httpx.AsyncClient", side_effect=client):
            self.assertEqual(await LlamaCppBackend("http://test").complete("m", [{"role": "user", "content": "hi"}]), "ok")
        self.assertEqual([r.url.path for r in requests], ["/v1/chat/completions"])
        self.assertFalse(json.loads(requests[0].content)["chat_template_kwargs"]["enable_thinking"])

    async def test_shared_upstream_pool_forwards_parallel_requests(self):
        started = 0
        both_started = asyncio.Event()

        async def respond(request):
            nonlocal started
            started += 1
            if started == 2:
                both_started.set()
            await asyncio.wait_for(both_started.wait(), timeout=0.2)
            return httpx.Response(200, json={"ok": True})

        async with httpx.AsyncClient(transport=httpx.MockTransport(respond), limits=httpx.Limits(max_connections=200)) as client:
            async def forward(index):
                return await client.post("http://test/v1/chat/completions", json={"request": index})
            first, second = await asyncio.gather(forward(1), forward(2))
        self.assertEqual(started, 2)
        self.assertEqual(first.json(), {"ok": True})
        self.assertEqual(second.json(), {"ok": True})


class BackendAuthTests(unittest.TestCase):
    def test_optional_backend_api_key_uses_an_environment_variable(self):
        with patch.dict("os.environ", {"LLAMACPP_API_KEY": "secret"}, clear=True):
            self.assertEqual(backend_headers({"api_key_env": "LLAMACPP_API_KEY"}), {"Authorization": "Bearer secret"})
        self.assertEqual(backend_headers({}), {})
        with self.assertRaisesRegex(Exception, "backend_credentials_unavailable"):
            backend_headers({"api_key_env": "LLAMACPP_API_KEY"})

    def test_blank_optional_key_is_valid(self):
        self.assertEqual(validate_config({"backends": {"llamacpp": {"url": "http://test", "api_key_env": ""}}, "schemas": {}})["backends"]["llamacpp"]["api_key_env"], "")

    def test_default_model_is_an_optional_string(self):
        config = {"backends": {"llamacpp": {"url": "http://test", "default_model": "model-a"}}, "schemas": {}}
        self.assertEqual(validate_config(config)["backends"]["llamacpp"]["default_model"], "model-a")
        with self.assertRaises(ValueError):
            validate_config({"backends": {"llamacpp": {"url": "http://test", "default_model": 5}}, "schemas": {}})


class EndpointTests(unittest.TestCase):
    def test_revision_uses_editor_snapshot_through_retries(self):
        current = {"description": "Answer", "prompt": "Reply yes", "grammar": 'root ::= "yes"'}
        fake = FakeBackend(["invalid", json.dumps({**current, "grammar": 'root ::= "yes" | "no"'})])
        with TestClient(app) as client, patch("main.LlamaCppBackend", return_value=fake):
            response = client.post("/api/schema/generate", json={
                "message": "Allow no too", "current_schema": {**current, "run": {"input": "private"}},
                "generator_backend": {"url": "http://generator", "model": "m"},
            })
        self.assertEqual(sse_events(response.text)[-1]["type"], "draft")
        self.assertEqual(len(fake.messages), 2)
        for _, messages in fake.messages:
            payload = json.loads(messages[1]["content"].splitlines()[0])
            self.assertEqual(payload["context"], {f"current_{k}": v for k, v in current.items()})
            self.assertEqual(payload["intent"], "Allow no too")

    def test_explicit_independent_choices_and_discovery(self):
        fake = FakeBackend(['{"description":"d","prompt":"p","grammar":"root ::= \\"yes\\""}'])
        with TestClient(app) as client, patch("main.LlamaCppBackend", return_value=fake) as create:
            self.assertEqual(client.get("/api/schema/generators").json()["generator_backends"], ["llamacpp"])
            response = client.post("/api/schema/generate", json={"message": "contacts", "schema_backend": "gbnf", "generator_backend": {"url": "http://generator", "model": "draft-model"}})
        self.assertEqual(response.status_code, 200)
        events = sse_events(response.text)
        self.assertEqual([event["type"] for event in events], ["attempt", "draft"])
        self.assertEqual(events[1]["draft"]["grammar"], 'root ::= "yes"')
        self.assertEqual(fake.messages[0][0], "draft-model")
        self.assertEqual(create.call_args.args[:2], ("http://generator", None))
        self.assertIsInstance(create.call_args.args[2], httpx.AsyncClient)

    def test_generate_streams_retry_event_before_the_draft(self):
        bad = '{"description":"d","prompt":"p","grammar":"root := \\"yes\\""}'
        good = '{"description":"d","prompt":"p","grammar":"root ::= \\"yes\\""}'
        fake = FakeBackend([bad, good])
        with TestClient(app) as client, patch("main.LlamaCppBackend", return_value=fake):
            response = client.post("/api/schema/generate", json={"message": "contacts", "schema_backend": "gbnf", "generator_backend": {"url": "http://generator", "model": "m"}})
        events = sse_events(response.text)
        self.assertEqual([event["type"] for event in events], ["attempt", "attempt", "draft"])
        self.assertEqual(events[1]["attempt"], 2)
        self.assertIn("Failed to parse grammar", events[1]["error"])

    def test_generate_streams_error_event_when_attempts_exhaust(self):
        bad = '{"description":"d","prompt":"p","grammar":"root := \\"yes\\""}'
        fake = FakeBackend([bad, bad])
        with TestClient(app) as client, patch("main.LlamaCppBackend", return_value=fake):
            response = client.post("/api/schema/generate", json={"message": "contacts", "schema_backend": "gbnf", "generator_backend": {"url": "http://generator", "model": "m"}})
        events = sse_events(response.text)
        self.assertEqual([event["type"] for event in events], ["attempt", "attempt", "error"])
        self.assertEqual(events[2]["error"], "Could not generate a valid GBNF draft.")
        self.assertIn("Failed to parse grammar", events[2]["detail"])


if __name__ == "__main__":
    unittest.main()
