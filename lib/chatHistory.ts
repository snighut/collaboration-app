export interface ChatHistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

const MAX_HISTORY_MESSAGES = 12;

export function isChatHistory(value: unknown): value is ChatHistoryMessage[] {
  return Array.isArray(value) && value.length <= MAX_HISTORY_MESSAGES && value.length % 2 === 0 &&
    value.every((message: unknown, index) => {
      if (!message || typeof message !== 'object' || !('role' in message) || !('content' in message)) return false;
      return message.role === (index % 2 ? 'assistant' : 'user') &&
        typeof message.content === 'string' && Boolean(message.content.trim()) && message.content.length <= 6000;
    });
}

export function prepareChatHistory(
  prompt: string,
  history: readonly ChatHistoryMessage[],
  hasAttachment = false,
) {
  const budget = hasAttachment ? 2500 : 6000;
  const encoder = new TextEncoder();
  let bytes = encoder.encode(prompt).length;
  if (bytes > budget) {
    throw new Error('The question is too large for the available context. Please shorten it.');
  }
  let start = history.length;
  while (start >= 2 && history.length - start < MAX_HISTORY_MESSAGES) {
    const pairBytes = encoder.encode(history[start - 2].content).length +
      encoder.encode(history[start - 1].content).length;
    if (bytes + pairBytes > budget) break;
    bytes += pairBytes;
    start -= 2;
  }
  return { history: history.slice(start), droppedMessages: start };
}
