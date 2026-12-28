import type { KeyboardEvent } from 'react';

// Only the selector column participates. Other row commands (including
// opening CAD, sending a message or submitting a record) are never invoked.
export function tableRowNavigation<T extends string>(
    rows: readonly { id: T }[], index: number, selectedId: T | undefined, select: (id: T) => void,
) {
    return {
        'data-row-select': '',
        tabIndex: selectedId === undefined ? (index === 0 ? 0 : -1) : (rows[index].id === selectedId ? 0 : -1),
        onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
            if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey ||
                event.nativeEvent.isComposing || event.currentTarget.disabled) return;
            const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1 :
                event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : null;
            if (next === null) return;
            event.preventDefault();
            if (!rows[next] || index === next && rows[next].id === selectedId) return;
            const buttons = event.currentTarget.closest('tbody')?.querySelectorAll<HTMLButtonElement>('button[data-row-select]');
            if (!buttons || buttons[index] !== event.currentTarget || !buttons[next] || buttons[next].disabled) return;
            select(rows[next].id);
            buttons[next].focus();
        },
    };
}
