# Solace Orchestrator Starter

A minimal Node.js + TypeScript starter for building an orchestrator service on top of Solace PubSub+.

## What You Get

- Config-driven startup (`.env` / environment variables)
- Pluggable bus abstraction with:
  - `LocalBus` (in-memory) for development
  - `SolaceBus` (via `solclientjs`) for broker-connected mode
- Basic command router with starter commands:
  - `ping` -> `pong`
  - `start-workflow` -> `workflow.accepted`
- Structured JSON logging
- Graceful shutdown on `SIGINT` / `SIGTERM`

## Quick Start

1. Install dependencies:

```bash
npm install
```

2. Create your local env file:

```bash
copy .env.example .env
```

3. Start in development mode:

```bash
npm run dev
```

By default, the app runs with `SOLACE_ENABLED=false` and uses the in-memory bus.

## Run Modes

### Local (default)

- Set `SOLACE_ENABLED=false`
- No broker required
- The app publishes demo `ping` commands every 30 seconds so you can see end-to-end flow

### Solace Broker Mode

Set the following env vars and run `npm run dev` or `npm run build && npm start`:

- `SOLACE_ENABLED=true`
- `SOLACE_URL` (example: `tcp://localhost:55555`)
- `SOLACE_VPN`
- `SOLACE_USERNAME`
- `SOLACE_PASSWORD`
- `ORCH_IN_TOPIC`
- `ORCH_OUT_TOPIC`

## Scripts

- `npm run dev` - run directly from TypeScript
- `npm run typecheck` - TypeScript type check only
- `npm run build` - compile to `dist/`
- `npm start` - run compiled output
- `npm run broker:up` - start local Solace PubSub+ broker via Docker Compose
- `npm run broker:logs` - tail broker logs
- `npm run broker:down` - stop/remove broker container
- `npm run e2e:local` - run end-to-end ping/pong flow on `LocalBus` (no Docker)
- `npm run e2e:solace` - run broker pub/sub round-trip verification against Solace

## Validation & Testing

### Local In-Memory E2E (Recommended for development)

Run a quick ping/pong end-to-end check entirely in-memory—**no Docker required**:

```bash
npm run e2e:local
```

This always works and validates the core orchestrator routing and bus abstraction.

### Docker Broker Setup (Optional for production testing)

To test against a live Solace PubSub+ broker:

1. Start the broker container:

```bash
npm run broker:up
```

2. Verify broker is running:

```bash
docker ps | grep solace-pubsub
npm run broker:logs  # tail logs
```

3. Update `.env` for broker mode (the app auto-loads `.env` with `dotenv`):

```dotenv
SOLACE_ENABLED=true
SOLACE_URL=tcp://localhost:55555
SOLACE_VPN=default
SOLACE_USERNAME=default
SOLACE_PASSWORD=default
ORCH_IN_TOPIC=orchestrator/command
ORCH_OUT_TOPIC=orchestrator/event
```

4. Access the broker admin UI: `http://localhost:8081` (admin/admin)

5. Inspect broker initialization (if tests hang):

```bash
docker logs solace-pubsub --tail 100
```

6. Stop the broker when done:

```bash
npm run broker:down
```

## Example Command Payloads

Publish to `ORCH_IN_TOPIC`:

```json
{
  "type": "ping",
  "payload": {
    "source": "integration-test"
  },
  "correlationId": "abc-123"
}
```

```json
{
  "type": "start-workflow",
  "payload": {
    "workflowId": "wf-001",
    "job": "sync-users"
  },
  "correlationId": "wf-abc"
}
```

Events are published to `ORCH_OUT_TOPIC`.

## Where To Extend

- Add new command types in `src/orchestrator.ts`
- Expand transport behavior in `src/bus/solace-bus.ts`
- Customize validation in `src/config.ts`
