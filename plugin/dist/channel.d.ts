import type { IChannel, IAgentBus, GroupChatChannelConfig } from './types';
export declare class GroupChatChannel implements IChannel {
    private readonly config;
    private bus;
    private running;
    private cursor;
    private sessionId;
    private readonly processed;
    constructor(config: GroupChatChannelConfig);
    register(bus: IAgentBus): void;
    start(): Promise<void>;
    stop(): Promise<void>;
    private registerWithPlatform;
    private pollLoop;
    private handleMessage;
    private sendReply;
}
export declare function createChannel(config: GroupChatChannelConfig): IChannel;
