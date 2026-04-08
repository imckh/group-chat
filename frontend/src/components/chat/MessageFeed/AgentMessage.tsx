import ReactMarkdown from 'react-markdown';
import type { AgentMessageRecord } from '../../../core/types/message';
import ThinkingIndicator from './ThinkingIndicator';
import StreamingCursor from './StreamingCursor';

const AGENT_TYPE_LABEL: Record<string, string> = {
  platform_builtin: '官方',
  user_agent: '',
  moderator: 'Moderator',
};

const AGENT_TYPE_BG: Record<string, string> = {
  platform_builtin: 'bg-purple-600 text-white',
  user_agent: 'bg-emerald-600 text-white',
  moderator: 'bg-amber-500 text-white',
};

const BUBBLE_BG: Record<string, string> = {
  platform_builtin: 'bg-purple-50 border border-purple-100',
  user_agent: 'bg-emerald-50 border border-emerald-100',
  moderator: 'bg-amber-50 border border-amber-100',
};

interface Props {
  message: AgentMessageRecord;
}

export default function AgentMessage({ message }: Props) {
  const { agentName, agentType, content, status } = message;

  if (agentType === 'moderator') {
    return (
      <div className="flex justify-center my-2">
        <div className={`max-w-xl w-full rounded-xl px-4 py-3 ${BUBBLE_BG[agentType]}`}>
          <div className="flex items-center gap-2 mb-1">
            <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${AGENT_TYPE_BG[agentType]}`}>
              {AGENT_TYPE_LABEL[agentType]}
            </span>
            <span className="font-medium text-sm text-amber-800">{agentName}</span>
          </div>
          <MessageContent status={status} content={content} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex items-start gap-3 max-w-2xl">
      <div className="w-8 h-8 rounded-full bg-gray-200 flex items-center justify-center text-xs font-medium text-gray-600 shrink-0">
        {agentName[0]?.toUpperCase()}
      </div>
      <div className="flex flex-col gap-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-medium text-sm text-gray-800">{agentName}</span>
          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${AGENT_TYPE_BG[agentType]}`}>
            {AGENT_TYPE_LABEL[agentType]}
          </span>
        </div>
        <div className={`rounded-2xl rounded-tl-sm px-4 py-3 ${BUBBLE_BG[agentType]}`}>
          <MessageContent status={status} content={content} />
        </div>
        {status === 'error' && message.error && (
          <p className="text-xs text-red-500">{message.error}</p>
        )}
      </div>
    </div>
  );
}

function MessageContent({ status, content }: { status: string; content: string }) {
  if (status === 'thinking') return <ThinkingIndicator />;

  const agentTypeColor = 'text-gray-800';
  return (
    <div className={`prose prose-sm max-w-none ${agentTypeColor}`}>
      <ReactMarkdown>{content}</ReactMarkdown>
      {status === 'streaming' && <StreamingCursor />}
    </div>
  );
}
