import { useState } from 'react';
import type { SendMessagePayload } from '../../../core/types/wsProtocol';
import type { Member } from '../../../core/types/member';
import { generateId } from '../../../core/utils/crypto';
import TiptapEditor from './TiptapEditor';

interface Props {
  roomId: string;
  members: Member[];
  disabled?: boolean;
  disabledReason?: string;
  onSend: (payload: SendMessagePayload) => void;
}

// 将 Tiptap HTML 中的 mention node 转换为 @[name](type:id) 格式
function htmlToMarkdown(html: string, members: Member[]): string {
  const div = document.createElement('div');
  div.innerHTML = html;
  div.querySelectorAll<HTMLElement>('span[data-type="mention"]').forEach((el) => {
    const id = el.getAttribute('data-id') ?? '';
    const label = el.getAttribute('data-label') ?? el.textContent ?? '';
    const member = members.find((m) => m.id === id);
    const type = member?.type ?? 'human';
    el.replaceWith(`@[${label}](${type}:${id})`);
  });
  return div.textContent ?? '';
}

export default function MessageInput({ roomId, members, disabled, disabledReason, onSend }: Props) {
  const [isEmpty, setIsEmpty] = useState(true);

  function handleSubmit(_html: string, _plainText: string) {
    if (disabled) return;
    const content = htmlToMarkdown(_html, members);
    if (!content.trim()) return;

    // 提取 mentions
    const mentionRegex = /@\[([^\]]+)\]\((human|agent):([^)]+)\)/g;
    const mentions: Array<{ id: string; name: string; type: 'human' | 'agent' }> = [];
    let m: RegExpExecArray | null;
    while ((m = mentionRegex.exec(content)) !== null) {
      mentions.push({ name: m[1], type: m[2] as 'human' | 'agent', id: m[3] });
    }

    onSend({
      type: 'send_message',
      roomId,
      content,
      clientMsgId: generateId(),
      mentions,
    });
  }

  return (
    <div className="border-t border-gray-200 bg-white px-4 py-3">
      {disabled && (
        <p className="text-xs text-amber-600 mb-2 text-center">
          {disabledReason ?? '连接断开，重连后可发送消息'}
        </p>
      )}
      <div className="flex items-end gap-2">
        <TiptapEditor
          members={members}
          disabled={disabled}
          onSubmit={handleSubmit}
          onUpdate={setIsEmpty}
        />
        <button
          onClick={() => {
            // 触发编辑器提交（通过 Enter 键事件模拟）
            // Tiptap handleKeyDown 已处理 Enter，此按钮作为辅助
            document.querySelector<HTMLElement>('.ProseMirror')?.dispatchEvent(
              new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
            );
          }}
          disabled={disabled || isEmpty}
          className="shrink-0 bg-blue-600 text-white rounded-xl px-4 py-2 text-sm font-medium hover:bg-blue-700 disabled:opacity-40 transition-colors"
        >
          发送
        </button>
      </div>
      <p className="text-xs text-gray-400 mt-1.5">Enter 发送 · Shift+Enter 换行 · @ 提及成员</p>
    </div>
  );
}
