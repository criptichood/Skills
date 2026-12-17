'use client';

import React, { useMemo } from 'react';
import Image from 'next/image';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { AsciiTable } from '@/components/blog/AsciiTable';
import { isAsciiTable } from '@/lib/blog/ascii-table';
import { normalizeGfmTables } from '@/lib/blog/normalize-gfm-tables';
import { normalizeTableDelimiters } from '@/lib/blog/normalize-tables';
import { stripMetaFields, stripDiagramMarkers } from '@/lib/blog/sanitize-content';

/**
 * The article renderer.
 *
 * The interesting part is the order of the four passes, because each one exists
 * to repair something a language model reliably gets wrong.
 *
 *   1. normalizeGfmTables     `| : - - |` is not a table delimiter. remark-gfm
 *                             rejects the row and renders the whole table as a
 *                             paragraph of pipes.
 *   2. stripMetaFields        `**Meta Title:** ...` belongs in the column, not
 *                             at the top of the page.
 *   3. stripDiagramMarkers    `%%NODE_DIAGRAM_0%%` is not text.
 *   4. normalizeTableDelimiters  repairs delimiter rows that survived pass 1,
 *                             and expands tables that arrived as one long line
 *                             with `| |` between the rows.
 *
 * The order matters: 4 runs last because it needs fenced blocks intact, and 1
 * runs first because it is a blunt regex over the whole document.
 *
 * The project this came from also renders `[NODE_DIAGRAM: {...}]` and
 * `[A] --> [B]` as React Flow diagrams. That layer needs @xyflow/react, so it is
 * not shipped here; `references/markdown-rendering.md` has the parser and the
 * trade-off.
 */

interface BlogBodyProps {
    content: string;
    imageUrl?: string | null;
}

/** The text of a paragraph, when it is a single plain string. */
function paragraphText(children: React.ReactNode): string | null {
    if (typeof children === 'string') return children.trim() || null;
    if (Array.isArray(children) && children.length === 1 && typeof children[0] === 'string') {
        return children[0].trim() || null;
    }
    return null;
}

/** The text inside a <pre>, whatever wrapping react-markdown applied. */
function extractCodeText(children: React.ReactNode): string {
    if (typeof children === 'string') return children;
    if (Array.isArray(children)) return children.map(extractCodeText).join('');
    if (React.isValidElement(children)) {
        return extractCodeText((children.props as { children?: React.ReactNode }).children);
    }
    return '';
}

export const BlogBody: React.FC<BlogBodyProps> = ({ content, imageUrl }) => {
    const normalized = useMemo(() => {
        const gfm = normalizeGfmTables(content);
        const sanitized = stripMetaFields(gfm);
        const withoutMarkers = stripDiagramMarkers(sanitized);
        return normalizeTableDelimiters(withoutMarkers);
    }, [content]);

    return (
        <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            components={{
                h2: ({ children }) => (
                    <h2 className="text-2xl font-bold text-[#0a192f] mt-10 mb-4">{children}</h2>
                ),
                h3: ({ children }) => (
                    <h3 className="text-xl font-bold text-[#0a192f] mt-8 mb-3">{children}</h3>
                ),
                h4: ({ children }) => (
                    <h4 className="text-lg font-bold text-[#0a192f] mt-6 mb-2">{children}</h4>
                ),
                p: ({ children }) => {
                    const text = paragraphText(children);
                    // A paragraph that was only a marker is now empty. Rendering
                    // it produces a stray margin.
                    if (text === null && React.Children.count(children) === 1) return null;
                    return (
                        <p className="text-gray-600 font-medium leading-relaxed mb-4">{children}</p>
                    );
                },
                ul: ({ children }) => (
                    <ul className="list-disc pl-6 space-y-1.5 mb-4 text-gray-600 font-medium marker:text-slate-400">
                        {children}
                    </ul>
                ),
                ol: ({ children }) => (
                    <ol className="list-decimal pl-6 space-y-1.5 mb-4 text-gray-600 font-medium marker:text-slate-400">
                        {children}
                    </ol>
                ),
                li: ({ children }) => (
                    <li className="leading-relaxed pl-1 [&>p]:mb-0 [&>p]:inline">{children}</li>
                ),
                strong: ({ children }) => (
                    <strong className="font-bold text-[#0a192f]">{children}</strong>
                ),
                a: ({ href, children }) => (
                    <a
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-teal-600 hover:underline font-medium"
                    >
                        {children}
                    </a>
                ),
                img: ({ src, alt }) => {
                    if (!src || typeof src !== 'string') return null;
                    // The hero image is rendered by the page. A duplicate inside
                    // the body is almost always the model repeating it.
                    if (imageUrl && src === imageUrl) return null;
                    // <span>, not <div>: an <img> lives inside a <p>, and a <div>
                    // inside a <p> is invalid HTML that React will not hydrate.
                    return (
                        <span className="block w-full rounded-2xl overflow-hidden my-8 bg-gray-50">
                            <Image
                                src={src}
                                alt={alt || ''}
                                width={800}
                                height={450}
                                className="w-full h-auto object-cover"
                                unoptimized
                            />
                        </span>
                    );
                },
                code: ({ children }) => (
                    <code className="bg-gray-100 px-2 py-0.5 rounded text-sm font-mono text-[#0a192f]">
                        {children}
                    </code>
                ),
                pre: ({ children }) => {
                    const codeText = extractCodeText(children);

                    // Box-drawing tables are a common model output and they look
                    // broken in a monospace block on a phone. Parse them into a
                    // real table when the shape is unambiguous.
                    if (isAsciiTable(codeText)) {
                        return <AsciiTable source={codeText} />;
                    }

                    return (
                        <pre className="bg-gray-100 rounded-xl p-4 overflow-x-auto mb-4 text-sm font-mono text-[#0a192f]">
                            {children}
                        </pre>
                    );
                },
                table: ({ children }) => (
                    <div className="my-5 overflow-x-auto rounded-2xl border border-slate-200 shadow-sm bg-white">
                        <table className="w-full border-collapse text-left">{children}</table>
                    </div>
                ),
                thead: ({ children }) => (
                    <thead className="bg-gradient-to-r from-teal-600/90 to-emerald-600/90 text-white uppercase tracking-wide">
                        {children}
                    </thead>
                ),
                tbody: ({ children }) => (
                    <tbody className="divide-y divide-slate-100 bg-white">{children}</tbody>
                ),
                tr: ({ children }) => (
                    <tr className="hover:bg-slate-50 transition-colors">{children}</tr>
                ),
                th: ({ children }) => (
                    <th className="p-3.5 text-xs font-bold text-white">{children}</th>
                ),
                td: ({ children }) => (
                    <td className="p-3.5 text-sm font-medium text-slate-600 [&_strong]:font-bold [&_strong]:text-slate-900">
                        {children}
                    </td>
                ),
                blockquote: ({ children }) => (
                    <blockquote className="border-l-4 border-teal-300 pl-4 italic text-gray-500 mb-4">
                        {children}
                    </blockquote>
                ),
                hr: () => <hr className="border-gray-200 my-8" />,
            }}
        >
            {normalized}
        </ReactMarkdown>
    );
};
