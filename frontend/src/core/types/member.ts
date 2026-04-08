export type AgentType = 'platform_builtin' | 'user_agent' | 'moderator';

export interface HumanMember {
  id: string;
  type: 'human';
  name: string;
  username?: string; // 原始用户名，用于清除昵称后的降级显示
  avatar?: string;
  online: boolean;
  isBanned?: boolean;
}

export interface AgentMember {
  id: string;
  type: 'agent';
  name: string;
  agentType: AgentType;
  avatar?: string;
  online: boolean;
  thinking: boolean;
}

export type Member = HumanMember | AgentMember;
