import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Use the browser's focus trap and restore focus to the invoking control. */
export function TaskDialog({
  label,
  children,
  onClose,
  width = "max-w-sm",
  onKeyDown,
}: {
  label: string;
  children: ReactNode;
  onClose: () => void;
  width?: string;
  onKeyDown?: React.KeyboardEventHandler<HTMLDialogElement>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-modal="true"
      aria-label={label}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      onKeyDown={onKeyDown}
      className={`fixed inset-0 m-auto w-full ${width} max-h-[92dvh] overflow-y-auto border border-ink bg-card text-ink backdrop:bg-black/35 md:shadow-[4px_4px_0_var(--color-ink)] max-md:mt-auto max-md:mb-0 max-md:max-w-none max-md:border-x-0 max-md:border-b-0`}
    >
      <div className="safe-bottom">{children}</div>
    </dialog>
  );
}
