import { useEditor, EditorContent, ReactRenderer } from '@tiptap/react';
import { useEffect, useRef } from 'react';
import StarterKit from '@tiptap/starter-kit';
import Mention from '@tiptap/extension-mention';
import Placeholder from '@tiptap/extension-placeholder';
import tippy, { type Instance as TippyInstance } from 'tippy.js';
import 'tippy.js/dist/tippy.css';
import type { Member } from '../../../core/types/member';
import MentionList, { type MentionListHandle } from './MentionList';

interface Props {
  members: Member[];
  disabled?: boolean;
  onSubmit: (html: string, text: string) => void;
  onUpdate?: (empty: boolean) => void;
}

export default function TiptapEditor({ members, disabled, onSubmit, onUpdate }: Props) {
  const suggestionActiveRef = useRef(false);
  const membersRef = useRef(members);
  membersRef.current = members;

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ hardBreak: false }),
      Placeholder.configure({
        placeholder: disabled ? '连接断开，无法发送' : '输入消息，@ 提及成员...',
      }),
      Mention.configure({
        HTMLAttributes: { class: 'mention' },
        suggestion: {
          items: ({ query }: { query: string }) => {
            const q = query.toLowerCase();
            return membersRef.current
              .filter((m) => m.name.toLowerCase().includes(q))
              .slice(0, 8);
          },
          render: () => {
            let component: ReactRenderer<MentionListHandle>;
            let tippyInstance: TippyInstance | undefined;

            return {
              onStart: (props) => {
                suggestionActiveRef.current = true;
                component = new ReactRenderer(MentionList, {
                  props,
                  editor: props.editor,
                });
                if (!props.clientRect) return;

                // 创建虚拟锚点元素，避免 tippy('body') 的已知问题
                const el = document.createElement('div');
                tippyInstance = tippy(el, {
                  getReferenceClientRect: props.clientRect as () => DOMRect,
                  appendTo: () => document.body,
                  content: component.element,
                  showOnCreate: true,
                  interactive: true,
                  trigger: 'manual',
                  placement: 'top-start',
                  arrow: false,
                  popperOptions: {
                    strategy: 'fixed',
                    modifiers: [
                      { name: 'flip', options: { fallbackPlacements: ['bottom-start'] } },
                      { name: 'preventOverflow', options: { boundary: 'viewport' } },
                    ],
                  },
                  zIndex: 9999,
                });
              },
              onUpdate: (props) => {
                component.updateProps(props);
                if (!props.clientRect) return;
                tippyInstance?.setProps({ getReferenceClientRect: props.clientRect as () => DOMRect });
              },
              onKeyDown: (props) => {
                if (props.event.key === 'Escape') {
                  tippyInstance?.hide();
                  return true;
                }
                return component.ref?.onKeyDown(props) ?? false;
              },
              onExit: () => {
                suggestionActiveRef.current = false;
                tippyInstance?.destroy();
                component.destroy();
              },
            };
          },
        },
      }),
    ],
    editable: !disabled,
    editorProps: {
      attributes: {
        class: 'outline-none min-h-[40px] max-h-[160px] overflow-y-auto px-3 py-2 text-sm',
      },
      handleKeyDown: (_view, event) => {
        if (event.key === 'Enter' && !event.shiftKey) {
          // mention 下拉框打开时，让 suggestion 的 onKeyDown 处理 Enter（选中成员）
          if (suggestionActiveRef.current) return false;
          const html = editor?.getHTML() ?? '';
          const text = editor?.getText() ?? '';
          if (text.trim()) {
            onSubmit(html, text);
            editor?.commands.clearContent();
          }
          return true;
        }
        return false;
      },
    },
    onUpdate: ({ editor }) => {
      onUpdate?.(editor.isEmpty);
    },
  });

  useEffect(() => {
    if (editor) {
      editor.setEditable(!disabled);
    }
  }, [editor, disabled]);

  return (
    <EditorContent
      editor={editor}
      className={`flex-1 border border-gray-300 rounded-xl focus-within:ring-2 focus-within:ring-blue-500 ${
        disabled ? 'bg-gray-50 opacity-60 cursor-not-allowed' : 'bg-white'
      }`}
    />
  );
}
