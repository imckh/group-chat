import type { MentionItem } from '../types/message';

const MENTION_REGEX = /@\[([^\]]+)\]\((human|agent):([^)]+)\)/g;

export interface ParsedMention {
  raw: string;
  name: string;
  type: 'human' | 'agent';
  id: string;
  start: number;
  end: number;
}

export function parseMentions(content: string): ParsedMention[] {
  const mentions: ParsedMention[] = [];
  let match: RegExpExecArray | null;
  MENTION_REGEX.lastIndex = 0;
  while ((match = MENTION_REGEX.exec(content)) !== null) {
    mentions.push({
      raw: match[0],
      name: match[1],
      type: match[2] as 'human' | 'agent',
      id: match[3],
      start: match.index,
      end: match.index + match[0].length,
    });
  }
  return mentions;
}

export function extractMentionItems(content: string): MentionItem[] {
  return parseMentions(content).map(({ id, name, type }) => ({ id, name, type }));
}

export function isMentionedById(content: string, memberId: string): boolean {
  return parseMentions(content).some((m) => m.id === memberId);
}
