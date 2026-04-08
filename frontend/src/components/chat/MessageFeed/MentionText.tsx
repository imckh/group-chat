import { parseMentions } from '../../../core/utils/mentionParser';

interface Props {
  content: string;
  currentUserId?: string;
}

/**
 * 将消息文本中的 @[name](type:id) 标记渲染为高亮 span
 * 当前用户被 @ 时，气泡左侧显示蓝色竖线 accent（在父组件控制）
 */
export default function MentionText({ content }: Props) {
  const mentions = parseMentions(content);
  if (mentions.length === 0) {
    return <span className="whitespace-pre-wrap break-words">{content}</span>;
  }

  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const m of mentions) {
    if (m.start > cursor) {
      parts.push(
        <span key={`text-${cursor}`} className="whitespace-pre-wrap break-words">
          {content.slice(cursor, m.start)}
        </span>,
      );
    }
    parts.push(
      <span
        key={`mention-${m.id}-${m.start}`}
        className={m.type === 'agent' ? 'mention-highlight-agent' : 'mention-highlight-human'}
      >
        @{m.name}
      </span>,
    );
    cursor = m.end;
  }
  if (cursor < content.length) {
    parts.push(
      <span key={`text-end`} className="whitespace-pre-wrap break-words">
        {content.slice(cursor)}
      </span>,
    );
  }
  return <>{parts}</>;
}
