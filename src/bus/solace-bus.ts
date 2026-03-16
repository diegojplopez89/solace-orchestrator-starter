import { SolaceConfig } from "../config";
import { Logger } from "../logger";
import { BusMessage, MessageBus, MessageHandler } from "./message-bus";

type SolaceSessionEvent = {
  sessionEventCode?: unknown;
  infoStr?: string;
  toString?: () => string;
};

type SolaceIncomingMessage = {
  getDestination?: () => { getName?: () => string } | undefined;
  getBinaryAttachment?: () => unknown;
};

type SolaceMessage = {
  setDestination: (destination: unknown) => void;
  setBinaryAttachment: (body: string) => void;
  setDeliveryMode?: (mode: unknown) => void;
};

type SolaceSession = {
  connect: () => void;
  disconnect: () => void;
  dispose?: () => void;
  subscribe: (
    destination: unknown,
    requestConfirmation: boolean,
    correlationKey: string,
    timeoutInMsecs: number
  ) => void;
  send: (message: SolaceMessage) => void;
};

type SolaceModule = {
  SolclientFactory: {
    init: (config: Record<string, unknown>) => void;
    createSession: (
      config: Record<string, unknown>,
      messageCallbackInfo: unknown,
      sessionCallbackInfo: unknown
    ) => SolaceSession;
    createTopicDestination: (topic: string) => unknown;
    createMessage: () => SolaceMessage;
  };
  SolclientFactoryProfiles: {
    version10: unknown;
  };
  MessageRxCBInfo: new (
    callback: (message: SolaceIncomingMessage) => void,
    userObject?: unknown
  ) => unknown;
  SessionEventCBInfo: new (
    callback: (event: SolaceSessionEvent) => void,
    userObject?: unknown
  ) => unknown;
  SessionEventCode: {
    UP_NOTICE: unknown;
    CONNECT_FAILED_ERROR: unknown;
    DOWN_ERROR: unknown;
    DISCONNECTED: unknown;
  };
  MessageDeliveryModeType: {
    DIRECT: unknown;
  };
  LogLevel?: {
    WARN?: unknown;
  };
};

export class SolaceBus implements MessageBus {
  private readonly solace: SolaceModule;
  private readonly handlers = new Map<string, MessageHandler>();
  private session: SolaceSession | undefined;
  private connected = false;

  constructor(
    private readonly config: SolaceConfig,
    private readonly logger: Logger
  ) {
    if (!config.enabled) {
      throw new Error("SolaceBus requires BUS_TYPE=solace or SOLACE_ENABLED=true.");
    }

    try {
      this.solace = require("solclientjs") as SolaceModule;
    } catch {
      throw new Error(
        "Missing dependency: solclientjs. Run `npm install` before starting in Solace mode."
      );
    }
  }

  async connect(): Promise<void> {
    if (this.connected) {
      return;
    }

    const warnLevel = this.solace.LogLevel?.WARN;
    this.solace.SolclientFactory.init({
      profile: this.solace.SolclientFactoryProfiles.version10,
      ...(warnLevel !== undefined ? { logLevel: warnLevel } : {})
    });

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const settle = (action: () => void): void => {
        if (settled) {
          return;
        }
        settled = true;
        action();
      };

      this.session = this.solace.SolclientFactory.createSession(
        {
          url: this.config.url,
          vpnName: this.config.vpn,
          userName: this.config.username,
          password: this.config.password,
          connectRetries: this.config.connectRetries,
          reconnectRetries: this.config.reconnectRetries,
          reconnectRetryWaitInMsecs: this.config.reconnectRetryWaitMs,
          connectTimeoutInMsecs: this.config.connectTimeoutMs
        },
        new this.solace.MessageRxCBInfo((message: SolaceIncomingMessage) => {
          void this.handleMessage(message);
        }),
        new this.solace.SessionEventCBInfo((event: SolaceSessionEvent) => {
          const eventCode = event.sessionEventCode;

          if (eventCode === this.solace.SessionEventCode.UP_NOTICE) {
            this.connected = true;
            this.logger.info("Connected to Solace broker.", {
              url: this.config.url,
              vpn: this.config.vpn
            });
            settle(resolve);
            return;
          }

          if (eventCode === this.solace.SessionEventCode.CONNECT_FAILED_ERROR) {
            const details = event.infoStr ?? "Unknown Solace connection error.";
            settle(() => reject(new Error(details)));
            return;
          }

          if (
            eventCode === this.solace.SessionEventCode.DOWN_ERROR ||
            eventCode === this.solace.SessionEventCode.DISCONNECTED
          ) {
            this.connected = false;
            this.logger.warn("Solace session disconnected.", {
              details: event.infoStr ?? event.toString?.()
            });
          }
        })
      );

      try {
        this.session.connect();
      } catch (error) {
        settle(() => {
          reject(
            error instanceof Error ? error : new Error("Failed to connect Solace session.")
          );
        });
      }
    });
  }

  async subscribe(topic: string, handler: MessageHandler): Promise<void> {
    const session = this.getConnectedSession();
    this.handlers.set(topic, handler);

    try {
      const destination = this.solace.SolclientFactory.createTopicDestination(topic);
      session.subscribe(destination, true, topic, 10_000);
      this.logger.info("Subscribed to Solace topic.", { topic });
    } catch (error) {
      this.handlers.delete(topic);
      throw error instanceof Error
        ? error
        : new Error(`Failed to subscribe to topic: ${topic}`);
    }
  }

  async publish(
    topic: string,
    payload: unknown,
    _headers?: Record<string, string>
  ): Promise<void> {
    const session = this.getConnectedSession();

    const message = this.solace.SolclientFactory.createMessage();
    message.setDestination(this.solace.SolclientFactory.createTopicDestination(topic));
    message.setDeliveryMode?.(this.solace.MessageDeliveryModeType.DIRECT);
    message.setBinaryAttachment(JSON.stringify(payload));

    session.send(message);
  }

  async disconnect(): Promise<void> {
    if (!this.session) {
      return;
    }

    try {
      this.session.disconnect();
      this.session.dispose?.();
    } finally {
      this.handlers.clear();
      this.connected = false;
      this.session = undefined;
    }
  }

  private getConnectedSession(): SolaceSession {
    if (!this.connected || !this.session) {
      throw new Error("Solace session is not connected.");
    }

    return this.session;
  }

  private async handleMessage(message: SolaceIncomingMessage): Promise<void> {
    const topic = message.getDestination?.()?.getName?.();
    if (!topic) {
      return;
    }

    const handler = this.handlers.get(topic);
    if (!handler) {
      return;
    }

    const payload = this.parsePayload(message.getBinaryAttachment?.());

    const busMessage: BusMessage = {
      topic,
      payload,
      timestamp: new Date().toISOString()
    };

    try {
      await handler(busMessage);
    } catch (error) {
      this.logger.error("Unhandled message handler error.", {
        topic,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  private parsePayload(raw: unknown): unknown {
    if (typeof raw === "string") {
      return this.tryJson(raw);
    }

    if (raw instanceof Uint8Array) {
      return this.tryJson(Buffer.from(raw).toString("utf8"));
    }

    if (
      raw !== null &&
      typeof raw === "object" &&
      "toString" in raw &&
      typeof (raw as { toString: () => string }).toString === "function"
    ) {
      return this.tryJson((raw as { toString: () => string }).toString());
    }

    return raw;
  }

  private tryJson(input: string): unknown {
    try {
      return JSON.parse(input);
    } catch {
      return input;
    }
  }
}
