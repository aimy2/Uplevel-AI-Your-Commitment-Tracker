const STORAGE_PREFIX = "uplevel-ai:chat-sessions:";

function createId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function storageKey(userId) {
  return `${STORAGE_PREFIX}${userId}`;
}

export function createChatSession() {
  const now = new Date().toISOString();
  return {
    id: createId(),
    title: "New chat",
    messages: [],
    memorySummary: "",
    messagesSinceSummary: 0,
    createdAt: now,
    updatedAt: now,
  };
}

export function loadChatSessions(userId) {
  let serialized;
  try {
    serialized = window.localStorage.getItem(storageKey(userId));
  } catch (error) {
    throw new Error("Could not access this browser's local chat storage.", { cause: error });
  }
  if (serialized === null) return [];

  let sessions;
  try {
    sessions = JSON.parse(serialized);
  } catch (error) {
    throw new Error("Saved local chat data is unreadable. Delete the browser's chat storage to reset it.", { cause: error });
  }
  if (
    !Array.isArray(sessions)
    || sessions.some((session) =>
      !session
      || typeof session.id !== "string"
      || typeof session.title !== "string"
      || !Array.isArray(session.messages)
      || typeof session.memorySummary !== "string"
      || !Number.isInteger(session.messagesSinceSummary)
      || session.messagesSinceSummary < 0
      || session.messagesSinceSummary > 10
      || typeof session.createdAt !== "string"
      || typeof session.updatedAt !== "string"
      || session.messages.some((message) =>
        !message
        || typeof message.id !== "string"
        || !["user", "assistant"].includes(message.role)
        || typeof message.content !== "string"
        || typeof message.createdAt !== "string"
      )
    )
  ) {
    throw new Error("Saved local chat data has an unsupported format.");
  }
  return sessions;
}

export function saveChatSessions(userId, sessions) {
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(sessions));
  } catch (error) {
    throw new Error("Could not save chats in this browser. Check its local storage space and permissions.", { cause: error });
  }
}
