"""Expose the live schema catalog over stateless MCP Streamable HTTP."""

import hashlib
import os
import re

from mcp import types
from mcp.server import Server
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.server.transport_security import TransportSecuritySettings


INPUT_SCHEMA = {
    "type": "object",
    "properties": {"input": {"type": "string", "description": "User message to process with this schema."}},
    "required": ["input"],
    "additionalProperties": False,
}


def tool_names(schemas):
    # Keep legal IDs verbatim, including any that happen to resemble an alias.
    names = {key: key for key in schemas if re.fullmatch(r"[A-Za-z0-9_.-]{1,128}", key)}
    for key in sorted(set(schemas) - set(names)):
        alias = "schema-" + hashlib.sha256(key.encode()).hexdigest()
        candidate = alias
        suffix = 0
        while candidate in names:
            suffix += 1
            candidate = f"{alias}-{suffix}"
        names[candidate] = key
    return names


def create_manager(load_config, infer):
    server = Server("Schema")

    @server.list_tools()
    async def list_tools():
        schemas = load_config()["schemas"]
        return [types.Tool(name=name, title=key, description=schemas[key].get("description") or key,
                           inputSchema=INPUT_SCHEMA) for name, key in tool_names(schemas).items()]

    @server.call_tool()
    async def call_tool(name, arguments):
        config = load_config()
        key = tool_names(config["schemas"]).get(name)
        if key is None:
            raise ValueError(f"Unknown schema tool: {name}")
        text = await infer(config, key, arguments["input"])
        return [types.TextContent(type="text", text=text)]

    hosts = os.getenv("SCHEMA_MCP_HOSTS", "localhost,localhost:*,127.0.0.1,127.0.0.1:*,[::1],[::1]:*")
    security = TransportSecuritySettings(enable_dns_rebinding_protection=True,
                                         allowed_hosts=hosts.split(","),
                                         allowed_origins=os.getenv("SCHEMA_ORIGINS", "http://localhost:5173").split(","))
    return StreamableHTTPSessionManager(server, stateless=True, json_response=True, security_settings=security)


class MCPTransport:
    async def __call__(self, scope, receive, send):
        await scope["app"].state.mcp_manager.handle_request(scope, receive, send)
