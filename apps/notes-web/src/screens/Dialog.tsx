import { useLayoutEffect, useRef, type ReactNode } from "react";

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const d = ref.current!;
    d.showModal();
    d.querySelector<HTMLElement>("[data-focus]")?.focus();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-modal="true"
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="fixed inset-0 m-auto max-h-[88dvh] w-full max-w-[460px] overflow-y-auto border border-ink bg-paper text-sm text-ink shadow-[4px_4px_0_var(--color-ink)] backdrop:bg-black/50 max-md:mb-0 max-md:max-w-none"
    >
      <div className="pb-[env(safe-area-inset-bottom)]">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b border-hair bg-paper pl-4 pr-1">
          <h2 className="truncate font-semibold">{title}</h2>
          <button type="button" aria-label="Close dialog" onClick={close} className="size-11 text-xl">
            ×
          </button>
        </header>
        <div className="dialog-body">{children}</div>
      </div>
    </dialog>
  );
}
