/* «Пропозиції» (1.7.0, Дмитрий 13.11): a menu button opens this window; the text goes to the admin.
   No list of one's own proposals and no answer back. Closing with something typed (the cross,
   Esc, outside, «Скасувати») asks the one confirmation window; closed — the text is gone. */
import { useRef, useState } from "react";
import { api, ApiError } from "../api";
import { useConfirm } from "./Confirm";
import { Modal } from "./ui";

const MAX = 3000; // the backend's MAX_LENGTH

export function ProposalDialog({ onClose, onSent }: { onClose: () => void; onSent: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();
  const asking = useRef(false);

  const tryClose = async () => {
    if (busy) return;
    if (!text.trim()) return onClose();
    if (asking.current) return; // Esc twice: one question
    asking.current = true;
    const yes = await confirm({ title: "Закрити без надсилання?", text: "Написане не збережеться.", action: "Закрити" });
    asking.current = false;
    if (yes) onClose();
  };

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.sendProposal(text);
      onSent();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Пропозиція"
      subtitle="Що змінити або додати в програмі. Побачить адміністратор."
      width={560}
      onClose={() => void tryClose()}
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn2" onClick={() => void tryClose()}>
            Скасувати
          </button>
          <button type="button" className="btn1" disabled={!text.trim() || busy} aria-busy={busy} onClick={() => void send()}>
            {busy ? "Надсилаємо…" : "Надіслати"}
          </button>
        </>
      }
    >
      <label className="field" htmlFor="proposal-text">
        Ваша пропозиція
        <textarea
          id="proposal-text"
          className="why"
          style={{ minHeight: 120, maxHeight: 320 }}
          value={text}
          maxLength={MAX}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      {error && (
        <div className="alert err" role="alert" style={{ marginTop: 12 }}>
          <b>!</b>
          <span>{error}</span>
        </div>
      )}
    </Modal>
  );
}
