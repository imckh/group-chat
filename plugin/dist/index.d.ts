import { createChannel, GroupChatChannel } from './channel';
export { createChannel, GroupChatChannel };
export type { GroupChatChannelConfig, IChannel, IAgentBus, AgentMessage, AgentReply } from './types';
declare const plugin: {
    id: string;
    name: string;
    description: string;
    register(api: any): void;
};
export default plugin;
