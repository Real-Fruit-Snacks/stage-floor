import { useEffect, useRef, useState } from "react";
import { copyText } from "../engine/clipboard";
import { ActionLabel } from "./ActionLabel";

export function CopyButton({ text, message = false }: { text: string; message?: boolean }) {
  const [status, setStatus] = useState<0 | 1 | 2>(0);
  const request = useRef(0);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    setStatus(0);
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- a counter, so the latest value is the one to change
      request.current++;
      window.clearTimeout(timer.current);
    };
  }, [text]);

  async function copy() {
    const id = ++request.current;
    window.clearTimeout(timer.current);
    setStatus(0);
    const copied = await copyText(text);
    if (request.current !== id) return;
    setStatus(copied ? 1 : 2);
    timer.current = window.setTimeout(() => setStatus(0), 2200);
  }

  return (
    <button type="button" className={message ? "rfs-btn rfs-btn-outline" : "rfs-btn rfs-btn-sm"}
      style={message ? { padding: "1px 6px", fontSize: 11, minHeight: "var(--studio-control, 24px)" } : undefined}
      title={message ? "Copy full message" : "Copy code"} aria-live="polite" onClick={copy}>
      <ActionLabel labels={["Copy", "Copied", "Copy failed"]} current={status} />
    </button>
  );
}
