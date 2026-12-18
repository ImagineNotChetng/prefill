import { useEffect, useRef, type ReactNode } from "react";

/** The shared pixel-bordered dialog used across Drive, Docs and Sheets. */
export function Modal({ children, close, label }: { children: ReactNode; close: () => void; label?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <button type="button" className="close" onClick={close}>
        Close ×
      </button>
      {children}
    </dialog>
  );
}
