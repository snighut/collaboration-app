export async function* readChatStream(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let dataLines: string[] = [];
  let finished = false;

  function* consumeLines(flush = false): Generator<string> {
    // Defer a trailing CR because the next chunk may complete a CRLF.
    const trailingCR = !flush && buffer.endsWith('\r') ? '\r' : '';
    const lines = (trailingCR ? buffer.slice(0, -1) : buffer).split(/\r\n|\r|\n/);
    buffer = (lines.pop() ?? '') + trailingCR;
    if (flush) {
      lines.push(buffer, '');
      buffer = '';
    }

    for (const line of lines) {
      if (line === '') {
        if (dataLines.length === 0) continue;
        const content = dataLines.join('\n');
        dataLines = [];
        if (content === '[DONE]') {
          finished = true;
          return;
        }
        yield content;
      } else if (line === 'data' || line.startsWith('data:')) {
        const content = line.slice(5);
        dataLines.push(content.startsWith(' ') ? content.slice(1) : content);
      }
    }
  }

  try {
    while (!finished) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        yield* consumeLines(true);
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      yield* consumeLines();
    }
  } finally {
    try {
      if (finished) await reader.cancel();
    } finally {
      reader.releaseLock();
    }
  }
}
