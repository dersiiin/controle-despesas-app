"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

type AttachmentItem = {
  id: string;
  label: string;
  filePath: string;
  createdAt: Date;
};

type TransactionNotesEditorProps = {
  transactionId: string;
  initialNote: string | null;
  initialAttachments: AttachmentItem[];
};

function formatDate(value: Date): string {
  return new Intl.DateTimeFormat("pt-BR").format(value);
}

export function TransactionNotesEditor({
  transactionId,
  initialNote,
  initialAttachments,
}: TransactionNotesEditorProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState(initialNote ?? "");
  const [attachments, setAttachments] = useState(initialAttachments);
  const [attachmentLabel, setAttachmentLabel] = useState("");
  const [attachmentPath, setAttachmentPath] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function saveNote() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/transactions/${transactionId}/note`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          note,
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao salvar observacao.");
      }
      router.refresh();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Falha ao salvar observacao.");
    } finally {
      setLoading(false);
    }
  }

  async function addAttachment() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/transactions/${transactionId}/attachments`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          label: attachmentLabel,
          filePath: attachmentPath,
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        attachment?: {
          id: string;
          label: string;
          filePath: string;
          createdAt: string;
        };
      };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao adicionar anexo.");
      }

      const createdAttachment = data.attachment;
      if (!createdAttachment) {
        throw new Error("Anexo nao retornado pela API.");
      }
      setAttachments((current) => [
        {
          id: createdAttachment.id,
          label: createdAttachment.label,
          filePath: createdAttachment.filePath,
          createdAt: new Date(createdAttachment.createdAt),
        },
        ...current,
      ]);
      setAttachmentLabel("");
      setAttachmentPath("");
      router.refresh();
    } catch (attachmentError) {
      setError(attachmentError instanceof Error ? attachmentError.message : "Falha ao adicionar anexo.");
    } finally {
      setLoading(false);
    }
  }

  async function removeAttachment(attachmentId: string) {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/transactions/${transactionId}/attachments/${attachmentId}`,
        {
          method: "DELETE",
        },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        throw new Error(data.error ?? "Falha ao remover anexo.");
      }

      setAttachments((current) => current.filter((attachment) => attachment.id !== attachmentId));
      router.refresh();
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Falha ao remover anexo.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700"
      >
        {open ? "Fechar obs" : "Obs/Anexos"}
      </button>
      {open ? (
        <div className="mt-2 min-w-[280px] rounded border border-zinc-200 bg-zinc-50 p-2 text-xs">
          <label className="block text-zinc-700">
            Observacao
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={3}
              className="mt-1 w-full rounded border border-zinc-300 bg-white px-2 py-1 text-xs"
              placeholder="Detalhes da compra..."
            />
          </label>
          <button
            type="button"
            onClick={saveNote}
            disabled={loading}
            className="mt-1 rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700 disabled:opacity-60"
          >
            Salvar observacao
          </button>

          <div className="mt-2 border-t border-zinc-200 pt-2">
            <p className="font-medium text-zinc-700">Anexos (referencia local)</p>
            <div className="mt-1 grid gap-1">
              <input
                value={attachmentLabel}
                onChange={(event) => setAttachmentLabel(event.target.value)}
                placeholder="Titulo (ex.: comprovante pix)"
                className="rounded border border-zinc-300 bg-white px-2 py-1 text-xs"
              />
              <input
                value={attachmentPath}
                onChange={(event) => setAttachmentPath(event.target.value)}
                placeholder="Caminho do arquivo (ex.: C:\\\\docs\\\\comp.pdf)"
                className="rounded border border-zinc-300 bg-white px-2 py-1 text-xs"
              />
              <button
                type="button"
                onClick={addAttachment}
                disabled={loading}
                className="rounded border border-zinc-300 px-2 py-1 text-xs text-zinc-700 disabled:opacity-60"
              >
                Adicionar anexo
              </button>
            </div>
            {attachments.length === 0 ? (
              <p className="mt-2 text-zinc-500">Sem anexos.</p>
            ) : (
              <ul className="mt-2 space-y-1">
                {attachments.map((attachment) => (
                  <li key={attachment.id} className="rounded border border-zinc-200 bg-white px-2 py-1">
                    <p className="font-medium text-zinc-700">{attachment.label}</p>
                    <p className="text-zinc-500">{attachment.filePath}</p>
                    <div className="mt-1 flex items-center justify-between gap-2">
                      <p className="text-zinc-500">{formatDate(attachment.createdAt)}</p>
                      <button
                        type="button"
                        onClick={() => removeAttachment(attachment.id)}
                        disabled={loading}
                        className="rounded border border-red-300 px-2 py-0.5 text-[11px] text-red-700 disabled:opacity-60"
                      >
                        Remover
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {error ? <p className="mt-2 text-red-700">{error}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
