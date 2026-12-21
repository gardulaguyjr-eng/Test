import { useEffect, useRef, type ReactNode } from 'react';

/** Zugänglicher modaler Dialog (natives <dialog>, Fokus bleibt im Dialog) */
export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => (e.preventDefault(), onClose())} className="m-auto max-h-[90vh] w-[min(40rem,95vw)] overflow-auto rounded-2xl bg-gray-900 p-5 text-gray-100 backdrop:bg-black/70">
      <h2 className="mb-4 text-xl font-semibold">{title}</h2>
      {children}
    </dialog>
  );
}
