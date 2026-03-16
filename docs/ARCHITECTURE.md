# Architecture

## Overview

The starter is split into four main concerns:

1. Configuration and bootstrap.
2. A pluggable message bus implementation.
3. An orchestration core with workflow state tracking.
4. A control plane for probes and metrics.

## Component Diagram

```mermaid
flowchart LR
    Producers[Command Producers] -->|COMMAND_TOPIC| Bus[Message Bus]
    Bus --> Router[OrchestratorService]
    Router --> Metrics[HealthAndMetrics]
    Router --> Store[WorkflowStore]
    Router -->|EVENT_TOPIC| Consumers[Event Consumers]
    Control[HTTP Control Plane] --> Router
    Router --> Control
    subgraph Bus Implementations
      Local[LocalBus]
      Solace[SolaceBus]
    end
        subgraph Workflow Store Implementations
            MemoryStore[InMemoryWorkflowStore]
            FileStore[FileWorkflowStore]
        end
    Bus -. implemented by .-> Local
    Bus -. implemented by .-> Solace
        Store -. implemented by .-> MemoryStore
        Store -. implemented by .-> FileStore
```

## Request Flow

```mermaid
sequenceDiagram
    participant Producer
    participant Bus
    participant Orchestrator
    participant WorkflowStore
    participant Metrics
    participant Consumer

    Producer->>Bus: Publish command
    Bus->>Orchestrator: Deliver command
    Orchestrator->>Metrics: recordCommandReceived()
    Orchestrator->>WorkflowStore: create/update workflow state
    Orchestrator->>Bus: Publish event
    Orchestrator->>Metrics: recordEventPublished(), recordLatency()
    Bus->>Consumer: Deliver event
```

## Workflow State Machine

```mermaid
stateDiagram-v2
    [*] --> pending: start-workflow
    pending --> running: workflow.step-completed
    running --> running: workflow.step-completed
    pending --> completed: workflow.completed
    running --> completed: workflow.completed
    pending --> failed: workflow.failed
    running --> failed: workflow.failed
```

## Runtime Surfaces

- Message interface: command and event topics.
- HTTP control plane: `/health`, `/ready`, `/metrics`, `/workflows`, `/workflows/:id`.
- Logs: structured JSON to stdout and stderr.

## Design Notes

- `LocalBus` keeps development and CI fast by avoiding broker startup.
- `SolaceBus` isolates broker details behind the same `MessageBus` contract.
- `WorkflowStateStore` is replaceable. The starter includes in-memory and durable file-backed implementations.
- Health and metrics are internal first-class concerns rather than side effects in a log scraper.