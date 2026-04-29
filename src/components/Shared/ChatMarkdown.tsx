import { useMemo } from 'react';
import { marked } from 'marked';

interface ChatMarkdownProps {
  children: string;
}

/**
 * Renders Markdown content in chat bubbles using `marked`.
 * Sanitizes output by stripping dangerous tags after parsing.
 */
export function ChatMarkdown({ children }: ChatMarkdownProps) {
  const html = useMemo(() => {
    if (!children) {
      return '';
    }

    marked.setOptions({
      breaks: true,
      gfm: true,
    });

    const rawHtml = marked.parse(children, { async: false }) as string;

    // Strip script/iframe/object tags for safety
    return rawHtml
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
      .replace(/<object[\s\S]*?<\/object>/gi, '');
  }, [children]);

  return (
    <div
      className="chat-markdown"
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
