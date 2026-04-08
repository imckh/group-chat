import { forwardRef, useEffect, useImperativeHandle, useState } from 'react';
import type { Member } from '../../../core/types/member';

interface Props {
  items: Member[];
  command: (item: { id: string; label: string }) => void;
}

export interface MentionListHandle {
  onKeyDown: (props: { event: KeyboardEvent }) => boolean;
}

const MentionList = forwardRef<MentionListHandle, Props>(({ items, command }, ref) => {
  const [selectedIndex, setSelectedIndex] = useState(0);

  useEffect(() => setSelectedIndex(0), [items]);

  useImperativeHandle(ref, () => ({
    onKeyDown({ event }) {
      if (event.key === 'ArrowUp') {
        setSelectedIndex((i) => (i + items.length - 1) % items.length);
        return true;
      }
      if (event.key === 'ArrowDown') {
        setSelectedIndex((i) => (i + 1) % items.length);
        return true;
      }
      if (event.key === 'Enter') {
        selectItem(selectedIndex);
        return true;
      }
      return false;
    },
  }));

  function selectItem(index: number) {
    const item = items[index];
    if (item) {
      command({ id: item.id, label: item.name });
    }
  }

  if (items.length === 0) return null;

  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-lg overflow-hidden w-56 z-50">
      {items.map((item, index) => (
        <button
          key={item.id}
          onClick={() => selectItem(index)}
          className={`w-full text-left flex items-center gap-2 px-3 py-2 text-sm transition-colors ${
            index === selectedIndex ? 'bg-blue-50 text-blue-700' : 'text-gray-700 hover:bg-gray-50'
          }`}
        >
          <div className="w-6 h-6 rounded-full bg-gray-200 flex items-center justify-center text-xs font-medium shrink-0">
            {item.name[0]?.toUpperCase()}
          </div>
          <span className="truncate">{item.name}</span>
          {item.type === 'agent' && (
            <span className="ml-auto text-xs text-purple-600 shrink-0">AI</span>
          )}
        </button>
      ))}
    </div>
  );
});

MentionList.displayName = 'MentionList';
export default MentionList;
