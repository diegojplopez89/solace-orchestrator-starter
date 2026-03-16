import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export interface WorkflowState {
  id: string;
  status: "pending" | "running" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
  startedAt?: string;
  completedAt?: string;
  input: Record<string, unknown>;
  output?: Record<string, unknown>;
  error?: string;
  steps: WorkflowStep[];
}

export interface WorkflowStep {
  name: string;
  status: "pending" | "running" | "completed" | "failed";
  startedAt?: string;
  completedAt?: string;
  result?: unknown;
  error?: string;
}

export interface WorkflowStateStore {
  create(id: string, input: Record<string, unknown>): WorkflowState;
  get(id: string): WorkflowState | undefined;
  update(id: string, updates: Partial<WorkflowState>): WorkflowState | undefined;
  addStep(id: string, step: WorkflowStep): WorkflowState | undefined;
  list(): WorkflowState[];
  clear(): void;
}

export class InMemoryWorkflowStore implements WorkflowStateStore {
  protected store = new Map<string, WorkflowState>();

  create(id: string, input: Record<string, unknown>): WorkflowState {
    const state: WorkflowState = {
      id,
      status: "pending",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      input,
      steps: []
    };
    this.store.set(id, state);
    return state;
  }

  get(id: string): WorkflowState | undefined {
    return this.store.get(id);
  }

  update(id: string, updates: Partial<WorkflowState>): WorkflowState | undefined {
    const state = this.store.get(id);
    if (!state) {
      return undefined;
    }

    const updated = {
      ...state,
      ...updates,
      updatedAt: new Date().toISOString()
    };
    this.store.set(id, updated);
    return updated;
  }

  addStep(id: string, step: WorkflowStep): WorkflowState | undefined {
    const state = this.store.get(id);
    if (!state) {
      return undefined;
    }

    state.steps.push(step);
    state.updatedAt = new Date().toISOString();
    this.store.set(id, state);
    return state;
  }

  list(): WorkflowState[] {
    return Array.from(this.store.values());
  }

  clear(): void {
    this.store.clear();
  }

  protected replaceAll(workflows: WorkflowState[]): void {
    this.store.clear();
    for (const workflow of workflows) {
      this.store.set(workflow.id, {
        ...workflow,
        steps: [...workflow.steps]
      });
    }
  }
}

interface PersistedWorkflowPayload {
  version: 1;
  workflows: WorkflowState[];
}

export class FileWorkflowStore extends InMemoryWorkflowStore {
  constructor(private readonly filePath: string) {
    super();
    this.loadFromDisk();
  }

  override create(id: string, input: Record<string, unknown>): WorkflowState {
    const created = super.create(id, input);
    this.persist();
    return created;
  }

  override update(id: string, updates: Partial<WorkflowState>): WorkflowState | undefined {
    const updated = super.update(id, updates);
    if (updated) {
      this.persist();
    }

    return updated;
  }

  override addStep(id: string, step: WorkflowStep): WorkflowState | undefined {
    const updated = super.addStep(id, step);
    if (updated) {
      this.persist();
    }

    return updated;
  }

  override clear(): void {
    super.clear();
    this.persist();
  }

  private loadFromDisk(): void {
    if (!existsSync(this.filePath)) {
      return;
    }

    const raw = readFileSync(this.filePath, "utf8");
    if (!raw.trim()) {
      return;
    }

    const payload = JSON.parse(raw) as PersistedWorkflowPayload;
    if (payload.version !== 1 || !Array.isArray(payload.workflows)) {
      throw new Error(`Invalid workflow persistence payload: ${this.filePath}`);
    }

    super.replaceAll(payload.workflows);
  }

  private persist(): void {
    const directory = dirname(this.filePath);
    mkdirSync(directory, { recursive: true });

    const payload: PersistedWorkflowPayload = {
      version: 1,
      workflows: super.list()
    };

    const tempPath = `${this.filePath}.tmp`;
    writeFileSync(tempPath, JSON.stringify(payload, null, 2));
    renameSync(tempPath, this.filePath);
  }
}
