export interface WorkflowState {
  id: string;
  status: "pending" | "running" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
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

export class WorkflowStore {
  private store = new Map<string, WorkflowState>();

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
}
