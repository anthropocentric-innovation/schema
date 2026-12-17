FROM docker.io/library/node:24-alpine AS editor
WORKDIR /build
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html tsconfig.json vite.config.ts ./
COPY src/ src/
RUN npm run build

FROM docker.io/library/python:3.12-slim
LABEL org.opencontainers.image.title="Schema" org.opencontainers.image.licenses="MIT"
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 SCHEMA_CONFIG=/data/config.yaml
WORKDIR /app
COPY backend/requirements.txt backend/
RUN pip install --no-cache-dir -r backend/requirements.txt && install -d -o 10001 -g 10001 /data
COPY backend/main.py backend/backends.py backend/generator.py backend/schema_mcp.py backend/config.yaml.default backend/
COPY backend/generator_prompts/ backend/generator_prompts/
COPY LICENSE ./
COPY --from=editor /build/dist/ dist/
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/v1/models', timeout=4).close()"]
CMD ["uvicorn", "main:app", "--app-dir", "backend", "--host", "0.0.0.0", "--port", "8000"]
