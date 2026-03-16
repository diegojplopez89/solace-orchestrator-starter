export interface BusMessage {
  topic: string;
  payload: unknown;
  headers?: Record<string, string>;
  timestamp: string;
}

export type MessageHandler = (message: BusMessage) => Promise<void> | void;

export interface MessageBus {
  connect(): Promise<void>;
  subscribe(topic: string, handler: MessageHandler): Promise<void>;
  publish(
    topic: string,
    payload: unknown,
    headers?: Record<string, string>
  ): Promise<void>;
  disconnect(): Promise<void>;
}
