import { EventEmitter } from "node:events";
import { BusMessage, MessageBus, MessageHandler } from "./message-bus";

export class LocalBus implements MessageBus {
  private readonly emitter = new EventEmitter();

  async connect(): Promise<void> {
    return;
  }

  async subscribe(topic: string, handler: MessageHandler): Promise<void> {
    this.emitter.on(topic, (payload: unknown, headers?: Record<string, string>) => {
      const message: BusMessage = {
        topic,
        payload,
        headers,
        timestamp: new Date().toISOString()
      };

      void Promise.resolve(handler(message));
    });
  }

  async publish(
    topic: string,
    payload: unknown,
    headers?: Record<string, string>
  ): Promise<void> {
    this.emitter.emit(topic, payload, headers);
  }

  async disconnect(): Promise<void> {
    this.emitter.removeAllListeners();
  }
}
