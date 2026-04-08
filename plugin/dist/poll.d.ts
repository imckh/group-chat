import type { GroupChatChannelConfig, PollResponse } from './types';
export declare class PollHttpError extends Error {
    readonly statusCode: number;
    constructor(statusCode: number, message: string);
}
export declare function pollOnce(config: GroupChatChannelConfig, sessionId: string, cursor: string): Promise<PollResponse>;
