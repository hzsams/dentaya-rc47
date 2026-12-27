"use client";
import { useEffect, useEffectEvent, useRef } from "react";

/** Keep keyboard navigation in the active clinical form and restore its opener. */
export function useRecordDialog(open: boolean, busy: boolean, onClose: () => void) {
    const dialog = useRef<HTMLElement | null>(null);
    const close = useEffectEvent(() => { if (!busy) onClose(); });

    useEffect(() => {
        const panel = dialog.current;
        if (!open || !panel) return;
        const opener = document.activeElement;
        const controls = () => Array.from(panel.querySelectorAll<HTMLElement>(
            'button, input, select, textarea, a[href], [tabindex]'
        )).filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
        const nodes = controls();
        (nodes.find(node => node.matches("input,select,textarea")) ?? nodes[0] ?? panel).focus();
        function onKey(event: KeyboardEvent) {
            if (event.defaultPrevented || event.isComposing || !panel) return;
            if (event.key === "Escape") {
                event.preventDefault();
                close();
            } else if (event.key === "Tab") {
                const targets = controls();
                const index = targets.findIndex(node => node === document.activeElement);
                if (index === -1 || (event.shiftKey ? index === 0 : index === targets.length - 1)) {
                    event.preventDefault();
                    ((event.shiftKey ? targets.at(-1) : targets[0]) ?? panel).focus();
                }
            }
        }
        document.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("keydown", onKey);
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
        };
    }, [open]);

    useEffect(() => {
        if (open && busy) dialog.current?.focus({ preventScroll: true });
    }, [open, busy]);
    return dialog;
}
