# API changelog

What changed in Hum's API, newest first. Every Hum shows this list at `/api/docs`. A removal or a change is listed here at least 90 days before it happens (`specs/hum-v1.md`, *API and MCP rules* 3).

## Coming

- **Similar past fixes** (`/api/work-orders/{id}/similar-fixes` and its summary): `completed_at` can be null, for a work order an import brought in whose file gave no closing day. It starts with work order import, no sooner than 26 March 2027. (#1489)

## Version 1

The first version: reads of the records an agent's roles may see, proposals and granted direct writes for work orders, assets, locations, requests and meter readings, audit trail exports, QR labels, and the MCP server.
