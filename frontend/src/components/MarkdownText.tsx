import { FC, Fragment, ReactNode } from 'react';

interface MarkdownTextProps {
  text: string;
}

const INLINE_TOKEN_RE =
  /(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|(https?:\/\/[^\s<>)]+))/g;

/**
 * Renders inline markdown tokens (bold, italic, inline code, links) safely as React nodes.
 */
function renderInline(line: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let tokenIdx = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  while ((match = INLINE_TOKEN_RE.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <Fragment key={`${keyPrefix}-t-${tokenIdx++}`}>
          {line.slice(lastIndex, match.index)}
        </Fragment>,
      );
    }

    if (match[2] && match[3]) {
      nodes.push(
        <a
          key={`${keyPrefix}-a-${tokenIdx++}`}
          href={match[3]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-indigo-500 dark:text-indigo-400 underline underline-offset-2 hover:opacity-80 break-all"
        >
          {match[2]}
        </a>,
      );
    } else if (match[4]) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${tokenIdx++}`}
          className="px-1 py-0.5 rounded bg-zinc-200/80 dark:bg-zinc-800 text-[11px] font-mono text-violet-700 dark:text-violet-300"
        >
          {match[4]}
        </code>,
      );
    } else if (match[5]) {
      nodes.push(
        <strong
          key={`${keyPrefix}-b-${tokenIdx++}`}
          className="font-semibold text-zinc-900 dark:text-zinc-100"
        >
          {match[5]}
        </strong>,
      );
    } else if (match[6]) {
      nodes.push(
        <em key={`${keyPrefix}-i-${tokenIdx++}`} className="italic">
          {match[6]}
        </em>,
      );
    } else if (match[7]) {
      nodes.push(
        <a
          key={`${keyPrefix}-u-${tokenIdx++}`}
          href={match[7]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-indigo-500 dark:text-indigo-400 underline underline-offset-2 hover:opacity-80 break-all"
        >
          {match[7]}
        </a>,
      );
    }

    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < line.length) {
    nodes.push(
      <Fragment key={`${keyPrefix}-end`}>{line.slice(lastIndex)}</Fragment>,
    );
  }

  return nodes;
}

/**
 * Safely renders Gemini assistant markdown responses (bold, lists, code, headings, links)
 * without using innerHTML.
 */
const MarkdownText: FC<MarkdownTextProps> = ({ text }) => {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing fence
      blocks.push(
        <pre
          key={`code-${i}`}
          className="my-1.5 p-2 rounded-lg bg-zinc-200/70 dark:bg-zinc-900 border border-zinc-300/60 dark:border-zinc-800 overflow-x-auto text-[11px] font-mono leading-snug"
        >
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    // Blank line
    if (!line.trim()) {
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
    if (headingMatch) {
      blocks.push(
        <div
          key={`h-${i}`}
          className="font-semibold text-zinc-900 dark:text-zinc-100 mt-1.5 mb-0.5 text-xs"
        >
          {renderInline(headingMatch[2], `h-${i}`)}
        </div>,
      );
      i += 1;
      continue;
    }

    // Unordered list
    if (/^\s*[-*•]\s+/.test(line)) {
      const items: ReactNode[] = [];
      const startIdx = i;
      while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
        const content = lines[i].replace(/^\s*[-*•]\s+/, '');
        items.push(
          <li key={`ul-${i}`} className="leading-relaxed">
            {renderInline(content, `ul-${i}`)}
          </li>,
        );
        i += 1;
      }
      blocks.push(
        <ul key={`ul-blk-${startIdx}`} className="list-disc pl-4 my-1 space-y-0.5">
          {items}
        </ul>,
      );
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: ReactNode[] = [];
      const startIdx = i;
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        const content = lines[i].replace(/^\s*\d+\.\s+/, '');
        items.push(
          <li key={`ol-${i}`} className="leading-relaxed">
            {renderInline(content, `ol-${i}`)}
          </li>,
        );
        i += 1;
      }
      blocks.push(
        <ol key={`ol-blk-${startIdx}`} className="list-decimal pl-4 my-1 space-y-0.5">
          {items}
        </ol>,
      );
      continue;
    }

    // Regular paragraph (merge consecutive plain lines with <br />)
    const paraLines: string[] = [];
    const startIdx = i;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !lines[i].trim().startsWith('```') &&
      !/^(#{1,3})\s+/.test(lines[i]) &&
      !/^\s*[-*•]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i])
    ) {
      paraLines.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={`p-${startIdx}`} className="my-1 first:mt-0 last:mb-0 leading-relaxed">
        {paraLines.map((pl, idx) => (
          <Fragment key={`pl-${startIdx}-${idx}`}>
            {idx > 0 && <br />}
            {renderInline(pl, `p-${startIdx}-${idx}`)}
          </Fragment>
        ))}
      </p>,
    );
  }

  return <div className="space-y-0.5 break-words">{blocks}</div>;
};

export default MarkdownText;
