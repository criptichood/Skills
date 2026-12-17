'use client';

import React, { useMemo } from 'react';
import { parseAsciiTable } from '@/lib/blog/ascii-table';

interface AsciiTableProps {
    source: string;
}

export const AsciiTable: React.FC<AsciiTableProps> = ({ source }) => {
    const parsed = useMemo(() => parseAsciiTable(source), [source]);

    if (!parsed) return null;

    // Single column: render a checklist card
    if (parsed.header.length === 1) {
        const title = parsed.header[0];
        return (
            <div className="my-8 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                <div className="bg-gradient-to-r from-teal-500 to-teal-600 px-6 py-4">
                    <h4 className="text-base md:text-lg font-bold text-white">{title}</h4>
                </div>
                <ul className="divide-y divide-slate-100">
                    {parsed.rows.map((row, index) => (
                        <li
                            key={index}
                            className="flex items-start gap-3 px-6 py-3.5 transition-colors hover:bg-slate-50"
                        >
                            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-teal-100 text-xs font-bold text-teal-700">
                                {index + 1}
                            </span>
                            <span className="text-sm font-medium text-slate-600 leading-relaxed">
                                {row[0]}
                            </span>
                        </li>
                    ))}
                </ul>
            </div>
        );
    }

    // Two or more columns: render a styled table
    return (
        <div className="my-8 overflow-hidden rounded-2xl border border-slate-200 shadow-sm">
            <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                    <thead>
                        <tr className="bg-gradient-to-r from-teal-500 to-teal-600">
                            {parsed.header.map((cell, i) => (
                                <th
                                    key={i}
                                    className="px-6 py-3.5 text-xs font-semibold uppercase tracking-wider text-white"
                                >
                                    {cell}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                        {parsed.rows.map((row, ri) => (
                            <tr key={ri} className="transition-colors hover:bg-slate-50">
                                {row.map((cell, ci) => (
                                    <td
                                        key={ci}
                                        className={`px-6 py-3.5 text-sm font-medium ${
                                            ci === 0 ? 'font-semibold text-slate-700' : 'text-slate-600'
                                        }`}
                                    >
                                        {cell}
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default AsciiTable;