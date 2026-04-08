import type { PlatformMessage, AgentMessage } from './types';
export declare function platformMessageToAgentMessage(msg: PlatformMessage): AgentMessage;
export declare function truncateReply(text: string): string;
