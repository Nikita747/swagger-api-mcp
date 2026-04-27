# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-04-27

### Added

- Initial public release.
- stdio MCP server that loads an OpenAPI / Swagger **JSON** spec and exposes operations as tools.
- CLI **`swagger-api-mcp`** (`bin` → `server.js`).
- Configuration via environment: `SWAGGER_URL`, `API_TOKEN`, `API_KEY`, `ALLOWED_METHODS`; optional `.env` for local runs.
- `README`, `LICENSE` (ISC), and `.env.sample`.
