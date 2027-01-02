'use client';

import React from 'react';

function renderInline(text: string, keyPrefix: string): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  // Matches **bold**, *italic*, `code`, or https:// URLs
  const tokenRe = /(\*\*[^*\n]+?\*\*|\*[^*\n]+?\*|`[^`\n]+?`|https:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let partIdx = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    const key = `${keyPrefix}-${partIdx++}`;
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key} className="font-semibold text-gray-950 dark:text-white">
          {renderInline(token.slice(2, -2), `${key}-b`)}
        </strong>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(
        <em key={key} className="italic text-gray-700 dark:text-gray-300">
          {token.slice(1, -1)}
        </em>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code
          key={key}
          className="px-1 py-0.5 rounded bg-black/5 dark:bg-white/10 font-mono text-[12px]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('https://')) {
      nodes.push(
        <a
          key={key}
          href={token}
          target="_blank"
          rel="noopener noreferrer"
          className="underline text-sky-700 dark:text-sky-300 break-all"
        >
          {token}
        </a>,
      );
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

/**
 * Lightweight, safe React Markdown renderer for Chat assistant replies (no dangerouslySetInnerHTML).
 * Also collapses trailing "Retrieved references" URL walls into a compact toggle so answers stay readable.
 */
export const ChatMarkdown: React.FC<{ content: string }> = ({ content }) => {
  if (!content) return null;

  // Split optional trailing retrieved-references footer so long URL lists don't bury the answer
  const refMarkerRe = /\n{1,2}Retrieved references\b[^\n]*:\n([\s\S]+)$/;
  const refMatch = content.match(refMarkerRe);
  const mainContent = refMatch ? content.slice(0, refMatch.index).trimEnd() : content;
  const refLines = refMatch
    ? refMatch[1]
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
    : [];

  const lines = mainContent.split('\n');
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Heading (# / ## / ###)
    const headingMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <p key={`h-${i}`} className="font-semibold text-sm text-gray-950 dark:text-white mt-1.5">
          {renderInline(headingMatch[1], `h-${i}`)}
        </p>,
      );
      i += 1;
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: React.ReactNode[] = [];
      const startIdx = i;
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^\d+\.\s+/, '');
        items.push(
          <li key={`ol-${i}`} className="leading-relaxed">
            {renderInline(itemText, `ol-${i}`)}
          </li>,
        );
        i += 1;
      }
      blocks.push(
        <ol key={`ol-grp-${startIdx}`} className="list-decimal pl-4 space-y-1.5">
          {items}
        </ol>,
      );
      continue;
    }

    // Unordered list (- or *)
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: React.ReactNode[] = [];
      const startIdx = i;
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        const itemText = lines[i].trim().replace(/^[-*•]\s+/, '');
        items.push(
          <li key={`ul-${i}`} className="leading-relaxed">
            {renderInline(itemText, `ul-${i}`)}
          </li>,
        );
        i += 1;
      }
      blocks.push(
        <ul key={`ul-grp-${startIdx}`} className="list-disc pl-4 space-y-1">
          {items}
        </ul>,
      );
      continue;
    }

    // Paragraph (join consecutive plain lines until blank or list/heading)
    const paraLines: string[] = [];
    const startIdx = i;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^#{1,3}\s+/.test(lines[i].trim()) &&
      !/^\d+\.\s+/.test(lines[i].trim()) &&
      !/^[-*•]\s+/.test(lines[i].trim())
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${startIdx}`} className="leading-relaxed whitespace-pre-wrap break-words">
        {renderInline(paraLines.join('\n'), `p-${startIdx}`)}
      </p>,
    );
  }

  return (
    <div className="text-sm space-y-2">
      {blocks}
      {refLines.length > 0 && (
        <details className="pt-1 text-xs text-gray-600 dark:text-gray-300 border-t border-black/10 dark:border-white/10">
          <summary className="cursor-pointer font-medium text-sky-700 dark:text-sky-300 select-none">
            References ({refLines.length})
          </summary>
          <ul className="mt-1.5 space-y-1 pl-3 list-disc">
            {refLines.map((line, idx) => (
              <li key={`ref-${idx}`} className="leading-snug break-words">
                {renderInline(line, `ref-${idx}`)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
};
