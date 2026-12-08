/**
 * Turns an admin table into a CSV file the browser downloads — no server
 * round-trip, because the page already holds every row it would ask for.
 *
 * Exports always take the rows handed to them, which callers set to the
 * *filtered* set rather than the current page: someone who has narrowed a
 * table to "failed payments in October" wants that whole result in the file,
 * not the twenty rows that happen to be on screen.
 */

export interface CsvColumn<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
}

/** Spreadsheets treat a leading =, +, - or @ as the start of a formula, so a
 *  name or note beginning with one would execute on open. Prefixing an
 *  apostrophe neutralises it; Excel and Sheets both strip it on display. */
const FORMULA_PREFIXES = ['=', '+', '-', '@'];

function escapeCell(raw: string | number | null | undefined): string {
  let text = raw === null || raw === undefined ? '' : String(raw);
  // Numbers are exempt: a negative figure legitimately starts with '-', and
  // quoting it as text would stop the spreadsheet summing the column.
  if (typeof raw !== 'number' && text && FORMULA_PREFIXES.includes(text[0])) text = `'${text}`;
  // Quote everything: it's always valid CSV, and it saves deciding per cell
  // whether a comma, quote or newline has crept into a name or a note.
  return `"${text.replace(/"/g, '""')}"`;
}

export function toCsv<T>(columns: readonly CsvColumn<T>[], rows: readonly T[]): string {
  const lines = [columns.map((c) => escapeCell(c.header)).join(',')];
  for (const row of rows) {
    lines.push(columns.map((c) => escapeCell(c.value(row))).join(','));
  }
  // CRLF is what Excel expects; every other tool accepts it too.
  return lines.join('\r\n');
}

/** `students-2026-11-18.csv` — dated so repeated exports don't overwrite each
 *  other in the downloads folder, and so a file found later says when it was taken. */
export function datedFilename(base: string): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${base}-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.csv`;
}

export function downloadCsv<T>(filename: string, columns: readonly CsvColumn<T>[], rows: readonly T[]): void {
  // The BOM is what makes Excel read the file as UTF-8 — without it, a
  // student's name with an accent or a GH₵ sign opens as mojibake.
  const blob = new Blob(['﻿', toCsv(columns, rows)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
