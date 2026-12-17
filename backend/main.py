import errno
import json
import os
from pathlib import Path
from contextlib import asynccontextmanager
from collections.abc import AsyncIterator
from typing import Any

import httpx
import yaml
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from starlette.routing import Route

from backends import LlamaCppBackend
from generator import GENERATORS, SchemaGenerator
from schema_mcp import MCPTransport, create_manager


BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
CONFIG_PATH = os.getenv("SCHEMA_CONFIG", os.path.join(BACKEND_DIR, "config.yaml"))
FRONTEND_DIR = os.path.join(BACKEND_DIR, "..", "dist")

def upstream_limits() -> httpx.Limits:
    max_connections = int(os.getenv("SCHEMA_UPSTREAM_MAX_CONNECTIONS", "200"))
    max_keepalive_connections = int(os.getenv("SCHEMA_UPSTREAM_MAX_KEEPALIVE_CONNECTIONS", "100"))
    if max_connections < 1 or max_keepalive_connections < 0 or max_keepalive_connections > max_connections:
        raise ValueError("Upstream connection limits must be non-negative and keepalive cannot exceed total connections.")
    return httpx.Limits(max_connections=max_connections, max_keepalive_connections=max_keepalive_connections)


@asynccontextmanager
async def lifespan(application: FastAPI):
    path = Path(CONFIG_PATH)
    if not path.exists():
        template = Path(BACKEND_DIR, "config.yaml.default").read_bytes()
        try:
            with path.open("xb") as destination:
                destination.write(template)
        except FileExistsError:
            pass  # Another worker initialized the file first.
    # One pool is safe for concurrent coroutines and avoids a connection per request.
    application.state.upstream_client = httpx.AsyncClient(timeout=None, limits=upstream_limits())
    try:
        manager = create_manager(load_config, lambda config, key, text: run_schema_tool(
            application.state.upstream_client, config, key, text))
        application.state.mcp_manager = manager
        async with manager.run():
            yield
    finally:
        await application.state.upstream_client.aclose()


app = FastAPI(title="Schema", lifespan=lifespan)
app.router.routes.append(Route("/mcp", MCPTransport(), methods=["GET", "POST", "DELETE"]))
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("SCHEMA_ORIGINS", "http://localhost:5173").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    model_config = ConfigDict(extra="allow")

    model: str
    messages: list[dict[str, Any]]
    stream: bool = False
    extra_body: dict[str, Any] = Field(default_factory=dict)


class ConfigDocument(BaseModel):
    config: dict[str, Any]


class ConfigSource(BaseModel):
    yaml: str


def error(status_code: int, message: str, code: str) -> HTTPException:
    return HTTPException(
        status_code=status_code,
        detail={"message": message, "type": "invalid_request_error", "code": code},
    )


def validate_config(config: Any) -> dict[str, Any]:
    if not isinstance(config, dict) or not isinstance(config.get("backends"), dict):
        raise ValueError("Config requires a backends mapping.")
    for category in ("schemas",):
        if not isinstance(config.get(category), dict):
            raise ValueError(f"Config requires a {category} mapping.")
    for backend_id, backend in config["backends"].items():
        if not isinstance(backend_id, str) or not backend_id:
            raise ValueError("Backend IDs must be non-empty strings.")
        if not isinstance(backend, dict) or not isinstance(backend.get("url"), str) or not backend["url"].strip():
            raise ValueError(f"Backend {backend_id} requires a non-empty url.")
        if "api_key_env" in backend and not isinstance(backend["api_key_env"], str):
            raise ValueError(f"Backend {backend_id} api_key_env must be a string.")
        if "default_model" in backend and not isinstance(backend["default_model"], str):
            raise ValueError(f"Backend {backend_id} default_model must be a string.")
    for schema_id, schema in config["schemas"].items():
        if not isinstance(schema_id, str) or not schema_id:
            raise ValueError("Schema IDs must be non-empty strings.")
        if not isinstance(schema, dict):
            raise ValueError(f"Schema {schema_id} must be a mapping.")
        for field in ("backend", "model"):
            if not isinstance(schema.get(field), str) or not schema[field].strip():
                raise ValueError(f"Schema {schema_id} requires a non-empty {field}.")
        for field in ("prompt", "grammar"):
            if not isinstance(schema.get(field, ""), str):
                raise ValueError(f"Schema {schema_id} {field} must be a string.")
        if schema["backend"] not in config["backends"]:
            raise ValueError(f"Schema {schema_id} references an unknown backend.")
        if not isinstance(schema.get("description", ""), str):
            raise ValueError(f"Schema {schema_id} description must be a string.")
        if "reasoning" in schema and schema["reasoning"] not in ("off", "low", "medium", "high"):
            raise ValueError(f"Schema {schema_id} reasoning must be off, low, medium or high.")
        run = schema.get("run")
        if run is not None:
            if not isinstance(run, dict) or not all(isinstance(run.get(key), str) for key in ("input", "output", "model", "signature")):
                raise ValueError(f"Schema {schema_id} run must have string input, output, model and signature.")
            if not isinstance(run.get("ms"), (int, float)) or not isinstance(run.get("tps"), (int, float)):
                raise ValueError(f"Schema {schema_id} run ms and tps must be numbers.")
    return config


def load_config() -> dict[str, Any]:
    with open(CONFIG_PATH, encoding="utf-8") as config_file:
        return validate_config(yaml.safe_load(config_file))


def resolve_request(request: ChatRequest, config: dict[str, Any]) -> tuple[dict[str, Any], dict[str, Any]]:
    schema = config["schemas"].get(request.model)
    if not schema:
        raise error(404, f"Unknown schema model: {request.model}", "model_not_found")
    messages = request.messages
    if not messages or messages[0].get("role") != "system":
        messages = [{"role": "system", "content": schema.get("prompt", "")}, *messages]
    upstream = request.model_dump(
        exclude={"model", "messages", "stream", "extra_body"}, exclude_none=True
    )
    upstream.update({"model": schema["model"], "messages": messages, "stream": request.stream})
    grammar = request.extra_body.get("grammar", schema.get("grammar", ""))
    if grammar is not None and not isinstance(grammar, str):
        raise error(400, "extra_body.grammar must be a GBNF string.", "invalid_grammar")
    if grammar:
        upstream["grammar"] = grammar
    # Reasoning models spend (and loop) in the thinking channel under a grammar; constrained runs default to no thinking unless the schema opts in.
    if "chat_template_kwargs" not in upstream:
        upstream["chat_template_kwargs"] = {"enable_thinking": schema.get("reasoning", "off") != "off"}
    return upstream, config["backends"][schema["backend"]]


def backend_headers(backend: dict[str, Any]) -> dict[str, str]:
    api_key_env = (backend.get("api_key_env") or "").strip()
    if not api_key_env:
        return {}
    api_key = os.environ.get(api_key_env)
    if not api_key:
        raise error(503, f"Backend credential environment variable {api_key_env} is not set.", "backend_credentials_unavailable")
    return {"Authorization": f"Bearer {api_key}"}


async def fetch_backend_models(client: httpx.AsyncClient, url: str, api_key_env: str | None) -> list[dict[str, Any]]:
    response = await client.get(f"{url.rstrip('/')}/models", headers=backend_headers({"api_key_env": api_key_env}))
    response.raise_for_status()
    data = response.json().get("data", [])
    if not isinstance(data, list):
        raise ValueError("Backend returned an invalid models response.")
    return [{"id": item["id"], "status": item.get("status", {}).get("value", "unknown")} for item in data if isinstance(item, dict) and isinstance(item.get("id"), str)]


async def stream_upstream(payload: dict[str, Any], llama_server: str, headers: dict[str, str], client: httpx.AsyncClient) -> AsyncIterator[bytes]:
    try:
        async with client.stream("POST", f"{llama_server.rstrip('/')}/v1/chat/completions", json=payload, headers=headers) as response:
            if response.is_error:
                body = (await response.aread()).decode() or f"Inference server returned {response.status_code}."
                yield f"data: {json.dumps({'error': {'message': body, 'type': 'upstream_error'}})}\n\ndata: [DONE]\n\n".encode()
                return
            async for chunk in response.aiter_raw():
                yield chunk
    except httpx.HTTPError as exc:
        yield f"data: {json.dumps({'error': {'message': f'Unable to reach inference server: {exc}', 'type': 'upstream_error'}})}\n\ndata: [DONE]\n\n".encode()


@app.exception_handler(HTTPException)
async def openai_exception_handler(_, exc: HTTPException) -> JSONResponse:
    detail = exc.detail if isinstance(exc.detail, dict) else {"message": str(exc.detail), "type": "invalid_request_error"}
    return JSONResponse(status_code=exc.status_code, content={"error": detail})


@app.get("/v1/models")
async def list_models() -> dict[str, Any]:
    config = load_config()
    return {"object": "list", "data": [{"id": schema_id, "object": "model", "created": 0, "owned_by": "schema"} for schema_id in config["schemas"]]}


@app.get("/v1/models/{model_id}")
async def get_model(model_id: str) -> dict[str, Any]:
    if model_id not in load_config()["schemas"]:
        raise error(404, f"Unknown schema model: {model_id}", "model_not_found")
    return {"id": model_id, "object": "model", "created": 0, "owned_by": "schema"}


@app.post("/v1/chat/completions")
async def chat_completions(request: ChatRequest, http_request: Request):
    config = load_config()
    payload, backend = resolve_request(request, config)
    headers = backend_headers(backend)
    if request.stream:
        return StreamingResponse(stream_upstream(payload, backend["url"], headers, http_request.app.state.upstream_client), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})
    try:
        response = await post_completion(http_request.app.state.upstream_client, backend, payload, headers)
        if response.is_error:
            return JSONResponse(status_code=response.status_code, content={"error": {"message": response.text or f"Inference server returned {response.status_code}.", "type": "upstream_error"}})
        return JSONResponse(content=response.json())
    except httpx.HTTPError as exc:
        return JSONResponse(status_code=502, content={"error": {"message": f"Unable to reach inference server: {exc}", "type": "upstream_error"}})


async def post_completion(client, backend, payload, headers):
    return await client.post(f"{backend['url'].rstrip('/')}/v1/chat/completions", json=payload, headers=headers)


async def run_schema_tool(client, config, schema_id, text):
    request = ChatRequest(model=schema_id, messages=[{"role": "user", "content": text}])
    payload, backend = resolve_request(request, config)
    response = await post_completion(client, backend, payload, backend_headers(backend))
    if not response.is_success:
        raise ValueError(f"Inference backend returned HTTP {response.status_code}.")
    try:
        content = response.json()["choices"][0]["message"]["content"]
        if isinstance(content, str):
            return content
    except (ValueError, KeyError, TypeError, IndexError):
        pass
    raise ValueError("Inference backend returned no assistant text.")


@app.get("/api/config/editor")
async def configuration_editor() -> ConfigDocument:
    return ConfigDocument(config=load_config())


@app.get("/api/backends/{backend_id}/models")
async def backend_models(backend_id: str) -> dict[str, Any]:
    backend = load_config()["backends"].get(backend_id)
    if not backend:
        raise error(404, f"Unknown backend: {backend_id}", "backend_not_found")
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            models = await fetch_backend_models(client, backend["url"], backend.get("api_key_env"))
        return {"models": models}
    except (httpx.HTTPError, ValueError) as exc:
        raise error(502, f"Unable to list models from {backend_id}: {exc}", "backend_models_unavailable") from exc


class BackendProbe(BaseModel):
    url: str = Field(min_length=1)
    api_key_env: str | None = None


@app.post("/api/backends/probe")
async def probe_backend(probe: BackendProbe) -> dict[str, Any]:
    """Test a connection to an arbitrary backend URL and list its models.

    Uses the URL supplied by the caller rather than saved config, so the editor
    can test a URL the user is still editing (before the debounced autosave).
    """
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            models = await fetch_backend_models(client, probe.url, probe.api_key_env)
        return {"models": models}
    except (httpx.HTTPError, ValueError) as exc:
        raise error(502, f"Unable to reach backend: {exc}", "backend_unreachable") from exc


@app.get("/api/config/source")
async def configuration_source() -> ConfigSource:
    with open(CONFIG_PATH, encoding="utf-8") as config_file:
        return ConfigSource(yaml=config_file.read())


@app.put("/api/config/source")
async def update_configuration_source(source: ConfigSource) -> dict[str, str]:
    try:
        validate_config(yaml.safe_load(source.yaml))
    except (ValueError, yaml.YAMLError) as exc:
        raise error(400, f"Invalid configuration: {exc}", "invalid_config") from exc
    temporary_path = f"{CONFIG_PATH}.tmp"
    try:
        with open(temporary_path, "w", encoding="utf-8") as config_file:
            config_file.write(source.yaml)
        os.replace(temporary_path, CONFIG_PATH)
    except OSError as exc:
        if exc.errno == errno.EBUSY:
            with open(CONFIG_PATH, "w", encoding="utf-8") as config_file:
                config_file.write(source.yaml)
            return {"status": "saved"}
        raise error(500, f"Unable to save configuration: {exc}", "config_write_failed") from exc
    return {"status": "saved"}


class GeneratorBackendSelection(BaseModel):
    url: str = Field(min_length=1)
    model: str = Field(min_length=1)
    api_key_env: str | None = None


class SchemaContext(BaseModel):
    description: str = ""
    prompt: str = ""
    grammar: str = ""


class GenerateRequest(BaseModel):
    message: str = Field(min_length=1)
    schema_id: str | None = None
    current_schema: SchemaContext | None = None
    schema_backend: str = "gbnf"
    generator_backend: GeneratorBackendSelection | None = None


@app.get("/api/schema/generators")
async def list_schema_generators() -> dict[str, Any]:
    return {"schema_backends": [{"id": g.id, "name": g.name} for g in GENERATORS.values()],
            "generator_backends": ["llamacpp"]}


@app.post("/api/schema/generate")
async def generate_schema(request: GenerateRequest, http_request: Request):
    config = load_config()
    schema = config["schemas"].get(request.schema_id) if request.schema_id else None
    if request.schema_id and schema is None:
        raise error(404, "Unknown schema.", "schema_not_found")
    definition = GENERATORS.get(request.schema_backend)
    if not definition:
        raise error(400, "Unknown schema backend; see /api/schema/generators.", "unknown_schema_backend")
    selection = request.generator_backend
    if selection is None:
        if not schema:
            raise error(400, "Select a generator backend and model.", "missing_generator_backend")
        selection = GeneratorBackendSelection(url=config["backends"][schema["backend"]]["url"], model=schema["model"])
    current = request.current_schema or (SchemaContext.model_validate(schema) if schema else None)
    context = {f"current_{key}": value for key, value in current.model_dump().items()} if current else {}
    client = http_request.app.state.upstream_client

    async def events() -> AsyncIterator[bytes]:
        try:
            backend = LlamaCppBackend(selection.url, selection.api_key_env, client)
            async for event in SchemaGenerator(definition).events(backend, selection.model, request.message, context):
                yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"
        except (ValueError, RuntimeError, httpx.HTTPError) as exc:
            yield f"data: {json.dumps({'type': 'error', 'error': str(exc)}, ensure_ascii=False)}\n\n"
        yield "data: [DONE]\n\n"

    return StreamingResponse(events(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


@app.put("/api/config/editor")
async def update_configuration_editor(document: ConfigDocument) -> dict[str, str]:
    try:
        config = validate_config(document.config)
    except ValueError as exc:
        raise error(400, f"Invalid configuration: {exc}", "invalid_config") from exc
    return await update_configuration_source(ConfigSource(yaml=yaml.safe_dump(config, sort_keys=False, allow_unicode=False)))


if os.path.isdir(os.path.join(FRONTEND_DIR, "assets")):
    app.mount("/assets", StaticFiles(directory=os.path.join(FRONTEND_DIR, "assets")), name="assets")

    @app.get("/")
    async def frontend() -> FileResponse:
        return FileResponse(os.path.join(FRONTEND_DIR, "index.html"))

    @app.get("/schemas/{schema_id}", include_in_schema=False)
    @app.get("/backends/{backend_id}", include_in_schema=False)
    async def frontend_record(schema_id: str = "", backend_id: str = "") -> FileResponse:
        return FileResponse(os.path.join(FRONTEND_DIR, "index.html"))
