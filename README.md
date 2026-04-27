# swagger-api-mcp

stdio MCP server: loads your **OpenAPI (Swagger) JSON** spec and registers each allowed operation as a tool. Ships the CLI `**swagger-api-mcp`** (`bin` in `package.json` → `server.js`).

## Setup

- **Node.js** LTS 18+
- Clone the repo, then `**npm install`**

## Configuration

**Where values live**


| Context                      | How to set variables                                                     |
| ---------------------------- | ------------------------------------------------------------------------ |
| Local dev                    | Optional `.env` (copy `.env.sample`) in this directory                   |
| Cursor, Claude Desktop, etc. | `env` block on the MCP server entry (usual approach; no `.env` required) |


### `SWAGGER_URL` — JSON spec only

Point at a URL that returns the **raw OpenAPI document as JSON** (`application/json`). The server does **not** read Swagger UI, Scalar, Redoc, or other HTML doc pages.

Verify in a browser or `curl`: you should see JSON with `"openapi"` and `"paths"`, not an HTML page.


| Stack (typical)            | Example                                 |
| -------------------------- | --------------------------------------- |
| NestJS + `@nestjs/swagger` | `http://localhost:3000/api/docs-json`   |
| FastAPI                    | `http://localhost:8000/openapi.json`    |
| Spring / springdoc         | `http://localhost:8080/v3/api-docs`     |
| Hosted                     | `https://api.example.com/api/docs-json` |


Default in code if unset: `http://localhost:3000/api/docs-json`.

### Variables


| Variable          | Purpose                                                                                                                                    |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `SWAGGER_URL`     | JSON spec URL (see above)                                                                                                                  |
| `API_TOKEN`       | `Authorization: Bearer` on normal requests                                                                                                 |
| `API_KEY`         | `X-API-Key` on webhook routes                                                                                                              |
| `ALLOWED_METHODS` | Comma-separated HTTP verbs allowed as tools (case-insensitive). Only matching operations from the spec are registered. Default: `**GET`**. |


`**ALLOWED_METHODS` examples**


| Value                       | Use when                                                                     |
| --------------------------- | ---------------------------------------------------------------------------- |
| `GET`                       | **Recommended default** — read-only tools; lowers risk of accidental writes. |
| `GET,POST`                  | You need POST (creates, actions, etc.).                                      |
| `GET,POST,PUT,PATCH,DELETE` | Full mutating API exposure — only if you trust the agent and backend.        |


Add others (e.g. `HEAD`, `OPTIONS`) only if they exist in your spec and you list them explicitly.

## CLI (`bin`, all OS)

Works the same on Windows, macOS, and Linux.


| Goal               | Command                                                                |
| ------------------ | ---------------------------------------------------------------------- |
| Run from this repo | `npx swagger-api-mcp` or `npm start`                                   |
| Install globally   | In repo root: `npm install -g .` → then `swagger-api-mcp` on your PATH |
| Dev symlink        | In repo root: `npm link` → same                                        |


If `swagger-api-mcp` is not found, add npm’s global bin dir to PATH (Windows: often `%AppData%\npm`; Unix: `npm bin -g`).

## MCP host config (e.g. Cursor)

- **Server key** — The name under `mcpServers` (see JSON below) is **only in your host config**. Pick whatever identifies this API for you (e.g. `trackflow-api`, `my-service-api`). It is **not** read from this package’s `package.json`.
- `**command`** — Must resolve to this server’s executable: usually `**swagger-api-mcp**` after `npm install -g` / `npm link`, or `**node**` with `"args": ["/absolute/path/to/server.js"]` and optional `"cwd"` to this repo.

The host must be able to **reach `SWAGGER_URL` at startup**.

```json
{
  "mcpServers": {
    "<PROJECT_NAME>-api": {
      "command": "swagger-api-mcp",
      "env": {
        "API_TOKEN": "<BEARER_TOKEN>",
        "API_KEY": "<API_KEY>",
        "SWAGGER_URL": "https://your-api.example.com/api/docs-json",
        "ALLOWED_METHODS": "GET"
      },
      "timeout": 120
    }
  }
}
```

## `npm link` from another project

1. In this repo: `npm link`
2. In the consumer repo: `npm link swagger-api-mcp`

For MCP you can keep using the global `**swagger-api-mcp**` command, or `**node**` with `args` pointing at `node_modules/swagger-api-mcp/server.js` and `cwd` set if you rely on a local `.env`.