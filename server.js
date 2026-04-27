#!/usr/bin/env node
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
// MCP stdio: stdout must be JSON-RPC only. dotenv v17+ logs to stdout unless quiet.
dotenv.config({ path: path.join(__dirname, ".env"), quiet: true });

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import SwaggerClient from "swagger-client";

const allowedMethods = (
  process.env.ALLOWED_METHODS || "GET"
)
  .split(",")
  .map((m) => m.trim().toLowerCase());

console.error("🔒 Allowed HTTP methods:", allowedMethods);

const SWAGGER_URL =
  process.env.SWAGGER_URL || "http://localhost:3000/api/docs-json";

const API_TOKEN = process.env.API_TOKEN;
const API_KEY = process.env.API_KEY;

// When caller passes profileId, also send as header so backend gets it (spec may omit query param)
let currentProfileId;

function isWebhookRequest(req) {
  try {
    const path = typeof req.url === "string" ? new URL(req.url, "http://x").pathname : "";
    return /webhook/i.test(path);
  } catch {
    return false;
  }
}

async function bootstrap() {
  console.error("🔄 Loading OpenAPI spec...");
  console.error(
    API_TOKEN ? "🔐 Auth: API_TOKEN set (Bearer for non-webhook)" : "⚠️ Auth: API_TOKEN not set"
  );
  console.error(
    API_KEY ? "🔐 Auth: API_KEY set (X-API-Key for webhook)" : "⚠️ Auth: API_KEY not set for webhooks"
  );

  const swagger = await SwaggerClient({
    url: SWAGGER_URL,
    requestInterceptor: (req) => {
      req.headers = req.headers || {};
      if (isWebhookRequest(req) && API_KEY) {
        req.headers["X-API-Key"] = API_KEY;
      } else if (API_TOKEN) {
        req.headers.Authorization = `Bearer ${API_TOKEN}`;
      }
      if (currentProfileId !== undefined && currentProfileId !== null) {
        req.headers["X-Profile-Id"] = String(currentProfileId);
      }
      return req;
    },
  });

  const spec = swagger.spec;

  if (!spec?.paths) {
    throw new Error("Invalid OpenAPI spec (no paths found)");
  }

  console.error("✅ Swagger loaded");

  const server = new Server(
    { name: "openapi-auto-mcp", version: "1.0.0" },
    { capabilities: { tools: {} } }
  );

  // Build JSON Schema properties from OpenAPI operation (params + requestBody)
  function buildInputSchema(operation, path, method) {
    const properties = {};
    const required = [];

    const params = operation.parameters || [];
    for (const p of params) {
      const name = p.name;
      const schema = p.schema || { type: "string" };
      const prop = {
        type: schema.type || "string",
        description: [p.description, schema.description].filter(Boolean).join(" ") || undefined,
      };
      if (schema.enum) prop.enum = schema.enum;
      if (schema.format) prop.format = schema.format;
      if (schema.default !== undefined) prop.default = schema.default;
      if (schema.nullable) prop.nullable = true;
      properties[name] = prop;
      if (p.required) required.push(name);
    }

    const reqBody = operation.requestBody;
    if (reqBody?.content) {
      const jsonContent = reqBody.content["application/json"];
      if (jsonContent?.schema) {
        properties.body = {
          type: "object",
          description:
            jsonContent.schema.description ||
            "Request body (JSON)",
        };
        if (jsonContent.schema.properties) {
          properties.body.properties = jsonContent.schema.properties;
        }
        if (reqBody.required) required.push("body");
      }
    }

    const schemaDesc = operation.summary
      ? `${operation.summary}. Endpoint: ${method.toUpperCase()} ${path}`
      : `Arguments for ${method.toUpperCase()} ${path}`;

    return {
      type: "object",
      description: schemaDesc,
      properties,
      ...(required.length ? { required } : {}),
    };
  }

  // Remove undefined/null so API doesn't receive empty query params
  function sanitizeParams(obj) {
    if (obj == null || typeof obj !== "object") return obj;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (v !== undefined && v !== null) out[k] = v;
    }
    return out;
  }

  // Build tool list
  const tools = [];

  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [method, operation] of Object.entries(methods)) {
  
      if (!allowedMethods.includes(method.toLowerCase())) {
        continue; // 🔒 skip disallowed methods
      }
  
      if (!operation.operationId) continue;

      const desc = [operation.summary, operation.description]
        .filter(Boolean)
        .join(". ") || `${method.toUpperCase()} ${path}`;
      const fullDesc = `${desc} (${method.toUpperCase()} ${path})`;

      tools.push({
        name: operation.operationId,
        description: fullDesc,
        inputSchema: buildInputSchema(operation, path, method),
      });
    }
  }

  console.error(`✅ Registered ${tools.length} tools`);

  // ✅ Proper typed handler
  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return { tools };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const { body, ...rawParams } = args || {};
    const parameters = sanitizeParams(rawParams);
    // So backend gets profile context: spec may have profileId (query) and/or X-Profile-Id (header).
    // When caller passes profileId, ensure header is set for operations that declare it, and fallback for those that don't.
    if (parameters.profileId !== undefined && parameters.profileId !== null) {
      parameters["X-Profile-Id"] = String(parameters.profileId);
      currentProfileId = parameters.profileId;
    }

    try {
      const response = await swagger.execute({
        operationId: name,
        parameters,
        requestBody: body,
      });

      const data = response.body;
      let text =
        data === undefined || data === null
          ? "(empty response)"
          : JSON.stringify(data, null, 2);
      if (Array.isArray(data)) {
        const total = data.length;
        const limit = parameters.limit ?? 10;
        const hint =
          total >= limit ? " Use a higher limit or next page to get more." : "";
        text = `Count: ${total}${hint}\n\n` + text;
      } else if (data?.data != null && Array.isArray(data.data)) {
        const total = data.data.length;
        const limit = parameters.limit ?? 10;
        const hint =
          total >= limit ? " Use a higher limit or next page to get more." : "";
        text = `Count: ${total}${hint}\n\n` + text;
      }

      return {
        content: [{ type: "text", text }],
      };
    } catch (err) {
      const status = err.status ?? err.statusCode ?? err.response?.status;
      const errBody = err.response?.body ?? err.body ?? err.data;
      const parts = [
        `API Error: ${err.message}`,
        status != null ? `Status: ${status}` : null,
        errBody != null
          ? `Response: ${typeof errBody === "string" ? errBody : JSON.stringify(errBody, null, 2)}`
          : null,
        `Operation: ${name}`,
        status === 401
          ? "Tip: Check API_TOKEN (Bearer auth)."
          : status === 400
            ? "Tip: Ensure required parameters are provided and valid (e.g. profileId for admin endpoints)."
            : status === 403
              ? "Tip: Token may be valid but not allowed for this operation."
              : null,
      ].filter(Boolean);
      const text = parts.join("\n");
      return {
        content: [{ type: "text", text }],
      };
    } finally {
      currentProfileId = undefined;
    }
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);

  console.error("🚀 MCP server ready");
}

bootstrap().catch((err) => {
  const msg = err?.message || String(err);
  const hint =
    /fetch|ECONNREFUSED|ENOTFOUND|network/i.test(msg)
      ? " (Check SWAGGER_URL is reachable and API_TOKEN if required)"
      : /401|403|Unauthorized/i.test(msg)
        ? " (Check API_TOKEN)"
        : "";
  console.error("Fatal error:", msg + hint);
  console.error(err);
  process.exit(1);
});