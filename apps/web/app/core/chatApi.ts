// Chat interno del taller: canal «taller» y privados ("dm:<idDeLaOtraPersona>").
import { apiFetch, unwrap } from "./ordersApi";

type ApiWrapped<T> = { statusCode: number; data: T; error?: string | null };

export type ChatSummary = {
  me: { id: number; name: string };
  notifyAllTaller: boolean;
  taller: { unread: number; lastBody: string | null; lastAt: string | null };
  people: Array<{ id: number; name: string; unread: number; lastBody: string | null; lastAt: string | null; otherReadUpTo?: string }>;
};

export type ChatMessage = {
  id: string;
  senderId: number;
  senderName: string;
  body: string;
  photo: string | null;
  deleted: boolean;
  createdAt: string;
  /** Solo en privados y en los míos: la otra persona ya lo ha leído. */
  read?: boolean;
};

export async function getChatSummary() {
  return unwrap(await apiFetch<ChatSummary | ApiWrapped<ChatSummary>>("/chat/resumen"));
}

export async function getChatMessages(canal: string, desde?: string) {
  const q = new URLSearchParams({ canal });
  if (desde) q.set("desde", desde);
  return unwrap(await apiFetch<ChatMessage[] | ApiWrapped<ChatMessage[]>>(`/chat/mensajes?${q.toString()}`));
}

export async function sendChatMessage(canal: string, texto: string, foto?: string | null) {
  return unwrap(await apiFetch<{ id: string } | ApiWrapped<{ id: string }>>("/chat/mensajes", {
    method: "POST",
    body: JSON.stringify({ canal, texto, foto: foto ?? null }),
  }));
}

export async function markChatRead(canal: string, hasta: string) {
  await apiFetch("/chat/leido", { method: "POST", body: JSON.stringify({ canal, hasta: Number(hasta) }) });
}

export async function deleteChatMessage(id: string) {
  await apiFetch(`/chat/mensajes/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function setChatPrefs(avisarDeTodo: boolean) {
  await apiFetch("/chat/preferencias", { method: "POST", body: JSON.stringify({ avisarDeTodo }) });
}
