import os
import unittest
from unittest.mock import AsyncMock, patch

import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

import main


class SchemaToolsTest(unittest.IsolatedAsyncioTestCase):
    async def test_sdk_client_and_openai_use_same_schema(self):
        schema = {"backend": "local", "model": "model-a", "prompt": "Extract contacts",
                  "grammar": 'root ::= "ok"', "description": "Extract a contact"}
        config = {"schemas": {"extract-contact": schema}, "backends": {
            "local": {"url": "http://upstream", "api_key_env": "TEST_MODEL_KEY"}}}
        answer = {"choices": [{"message": {"content": "ok"}}]}
        post = AsyncMock(return_value=httpx.Response(200, json=answer))
        with patch.object(main, "load_config", return_value=config), patch.dict(os.environ, TEST_MODEL_KEY="test"):
            async with main.lifespan(main.app), httpx.AsyncClient(
                transport=httpx.ASGITransport(app=main.app), base_url="http://localhost:8000"
            ) as http:
                with patch.object(main.app.state.upstream_client, "post", post):
                    async with streamable_http_client("http://localhost:8000/mcp", http_client=http) as (rx, tx, _):
                        async with ClientSession(rx, tx) as session:
                            await session.initialize()
                            tools = (await session.list_tools()).tools
                            self.assertEqual([(t.name, t.description) for t in tools], [("extract-contact", "Extract a contact")])
                            result = await session.call_tool("extract-contact", {"input": "Alice"})
                            self.assertFalse(result.isError)
                            self.assertEqual(result.content[0].text, "ok")
                            call = post.await_args
                            self.assertEqual(call.kwargs["json"]["grammar"], schema["grammar"])
                            self.assertEqual(call.kwargs["headers"], {"Authorization": "Bearer test"})
                            response = await http.post("/v1/chat/completions", json={"model": "extract-contact",
                                "messages": [{"role": "user", "content": "Alice"}]})
                            self.assertEqual(response.json(), answer)
                            self.assertEqual(post.await_args, call)
                            self.assertTrue((await session.call_tool("extract-contact", {"input": 5})).isError)
                            config["schemas"]["renamed schema"] = config["schemas"].pop("extract-contact")
                            self.assertTrue((await session.call_tool("extract-contact", {"input": "Alice"})).isError)
                            self.assertEqual(post.await_count, 2)
                            tool, = (await session.list_tools()).tools
                            self.assertEqual(tool.title, "renamed schema")
                            post.return_value = httpx.Response(503)
                            self.assertTrue((await session.call_tool(tool.name, {"input": "Alice"})).isError)
