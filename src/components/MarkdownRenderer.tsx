import { useState, type ReactNode } from 'react';
import { Check, Copy } from 'lucide-react';
import {
  parseMarkdownBlocks,
  tokenizeCodeLine,
  tokenizeInline,
  type HighlightKind,
} from '../utils/markdown';

interface MarkdownRendererProps {
  content: string;
  streaming?: boolean;
}

const TOKEN_CLASSES: Record<HighlightKind, string> = {
  plain: 'text-[#242320] dark:text-[#E8E4DC]',
  keyword: 'text-[#9B3B21] dark:text-[#E59272] font-medium',
  string: 'text-[#2F6A4A] dark:text-[#86C49E]',
  comment: 'text-[#78736A] dark:text-[#7E7970] italic',
  number: 'text-[#8C5A1E] dark:text-[#E2B571]',
  type: 'text-[#315D8A] dark:text-[#8AB4DE]',
  fn: 'text-[#6A4A8C] dark:text-[#C1A3E3]',
};

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  };

  const lines = code.split('\n');

  return (
    <div className="my-4 rounded-xl overflow-hidden border border-[#E4E2DB] dark:border-[#31302D] bg-[#F4F3EF] dark:bg-[#141413]">
      <div className="flex items-center justify-between px-4 py-2 border-b border-[#E4E2DB] dark:border-[#2A2926] bg-[#ECEAE3]/70 dark:bg-[#1C1C1A]">
        <span className="font-mono text-[12px] text-[#5F5B54] dark:text-[#9C978E]">
          {language || 'text'}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          aria-label={copied ? 'Code copied' : 'Copy code'}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] font-medium text-[#5F5B54] dark:text-[#A6A198] hover:text-[#1A1918] dark:hover:text-[#EFECE6] hover:bg-[#E4E2DB]/70 dark:hover:bg-[#2A2927] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <div className="overflow-x-auto p-4">
        <pre className="font-mono text-[13px] leading-[1.65] m-0">
          <code>
            {lines.map((line, lineIdx) => (
              <div key={lineIdx} className="min-h-[1.35em]">
                {line.length === 0
                  ? '\u00A0'
                  : tokenizeCodeLine(line, language).map((span, spanIdx) => (
                      <span key={spanIdx} className={TOKEN_CLASSES[span.kind]}>
                        {span.value}
                      </span>
                    ))}
              </div>
            ))}
          </code>
        </pre>
      </div>
    </div>
  );
}

function renderInline(text: string): ReactNode[] {
  return tokenizeInline(text).map((token, idx) => {
    switch (token.type) {
      case 'code':
        return (
          <code
            key={idx}
            className="font-mono text-[0.875em] px-1.5 py-0.5 rounded-md bg-[#EFECE4] dark:bg-[#2A2927] text-[#1A1918] dark:text-[#EFECE6] border border-[#E4E2DB]/80 dark:border-[#3A3834]"
          >
            {token.value}
          </code>
        );
      case 'bold':
        return (
          <strong key={idx} className="font-semibold text-[#1A1918] dark:text-[#F5F2EC]">
            {token.value}
          </strong>
        );
      case 'italic':
        return (
          <em key={idx} className="italic">
            {token.value}
          </em>
        );
      case 'strike':
        return (
          <del key={idx} className="line-through opacity-75">
            {token.value}
          </del>
        );
      case 'link':
        return (
          <a
            key={idx}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[#A84A2C] dark:text-[#E08A6B] underline underline-offset-2 decoration-[#A84A2C]/40 dark:decoration-[#E08A6B]/40 hover:decoration-current transition-colors"
          >
            {token.label}
          </a>
        );
      default:
        return <span key={idx}>{token.value}</span>;
    }
  });
}

export function MarkdownRenderer({ content, streaming = false }: MarkdownRendererProps) {
  const blocks = parseMarkdownBlocks(content);

  if (blocks.length === 0 && streaming) {
    return (
      <div className="text-[15.5px] leading-[1.7] text-[#5F5B54] dark:text-[#A6A198]">
        <span>Thinking</span>
        <span className="streaming-cursor" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="font-serif text-[16px] leading-[1.72] text-[#22201D] dark:text-[#EAE6DF] space-y-3.5 w-full">
      {blocks.map((block, index) => {
        const isLast = index === blocks.length - 1;
        switch (block.type) {
          case 'heading': {
            const cls =
              block.level === 1
                ? 'font-sans text-[22px] font-semibold tracking-tight text-[#1A1918] dark:text-[#F5F2EC] mt-6 mb-2 max-w-[70ch]'
                : block.level === 2
                  ? 'font-sans text-[19px] font-semibold tracking-tight text-[#1A1918] dark:text-[#F5F2EC] mt-5 mb-2 max-w-[70ch]'
                  : 'font-sans text-[16px] font-semibold text-[#1A1918] dark:text-[#F5F2EC] mt-4 mb-1.5 max-w-[70ch]';
            return (
              <div key={index} className={cls} role="heading" aria-level={block.level}>
                {renderInline(block.text)}
                {streaming && isLast && <span className="streaming-cursor" aria-hidden="true" />}
              </div>
            );
          }
          case 'code':
            return (
              <div key={index} className="font-sans w-full">
                <CodeBlock language={block.language} code={block.code} />
                {streaming && isLast && <span className="streaming-cursor" aria-hidden="true" />}
              </div>
            );
          case 'blockquote':
            return (
              <blockquote
                key={index}
                className="my-3 px-4 py-3 rounded-lg border border-[#E4E2DB] dark:border-[#31302D] bg-[#F4F3EF]/70 dark:bg-[#222220] text-[#4B4741] dark:text-[#CBC6BC] italic max-w-[70ch]"
              >
                {block.lines.map((l, i) => (
                  <p key={i} className={i > 0 ? 'mt-1.5' : ''}>
                    {renderInline(l)}
                  </p>
                ))}
              </blockquote>
            );
          case 'list': {
            const Tag = block.ordered ? 'ol' : 'ul';
            return (
              <Tag
                key={index}
                className={`pl-6 space-y-1.5 max-w-[70ch] ${
                  block.ordered ? 'list-decimal' : 'list-disc'
                } marker:text-[#8A847B] dark:marker:text-[#78736A]`}
              >
                {block.items.map((item, i) => (
                  <li key={i} className="pl-1">
                    {renderInline(item)}
                    {streaming && isLast && i === block.items.length - 1 && (
                      <span className="streaming-cursor" aria-hidden="true" />
                    )}
                  </li>
                ))}
              </Tag>
            );
          }
          case 'table':
            return (
              <div
                key={index}
                className="font-sans my-4 w-full overflow-x-auto rounded-lg border border-[#E4E2DB] dark:border-[#31302D]"
              >
                <table className="w-full text-left border-collapse text-[13.5px]">
                  <thead className="bg-[#F2F1EC] dark:bg-[#242421]">
                    <tr>
                      {block.headers.map((h, i) => (
                        <th
                          key={i}
                          className="px-3.5 py-2.5 font-semibold text-[#1A1918] dark:text-[#F0EDE6] border-b border-[#E4E2DB] dark:border-[#31302D]"
                        >
                          {renderInline(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, ri) => (
                      <tr
                        key={ri}
                        className="border-b last:border-b-0 border-[#E4E2DB]/70 dark:border-[#2C2B28]"
                      >
                        {row.map((cell, ci) => (
                          <td
                            key={ci}
                            className="px-3.5 py-2 text-[#33312D] dark:text-[#DBD6CC] tabular-nums"
                          >
                            {renderInline(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case 'hr':
            return (
              <hr
                key={index}
                className="my-5 border-0 border-t border-[#E4E2DB] dark:border-[#31302D]"
              />
            );
          default:
            return (
              <p key={index} className="whitespace-pre-wrap max-w-[70ch]">
                {renderInline(block.text)}
                {streaming && isLast && <span className="streaming-cursor" aria-hidden="true" />}
              </p>
            );
        }
      })}
    </div>
  );
}
