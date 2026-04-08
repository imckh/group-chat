import { EventEmitter } from 'events';

class TypedEventBus extends EventEmitter {
  private static instance: TypedEventBus;

  private constructor() {
    super();
    this.setMaxListeners(100);
  }

  static getInstance(): TypedEventBus {
    if (!TypedEventBus.instance) {
      TypedEventBus.instance = new TypedEventBus();
    }
    return TypedEventBus.instance;
  }

  emitAgentThinking(roomId: string, agentId: string, agentName: string): void {
    this.emit('agent:thinking', { roomId, agentId, agentName });
  }

  emitAgentReply(roomId: string, messageId: string, agentId: string, content: string): void {
    this.emit('agent:reply', { roomId, messageId, agentId, content });
  }

  emitStreamChunk(
    roomId: string,
    messageId: string,
    agentId: string,
    chunk: string,
    isFirst: boolean
  ): void {
    this.emit('agent:stream_chunk', { roomId, messageId, agentId, chunk, isFirst });
  }

  emitStreamDone(roomId: string, messageId: string, agentId: string, fullContent: string): void {
    this.emit('agent:stream_done', { roomId, messageId, agentId, fullContent });
  }
}

export const eventBus = TypedEventBus.getInstance();
