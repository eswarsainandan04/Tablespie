import {
  parseHtmlTableToMatrix,
  type ParsedTableMatrix,
  type TableCellSpan,
} from "@/utils/html_to_csv";

export type TableJsonValue = string | { [key: string]: TableJsonValue };
export type TableJsonRecord = Record<string, TableJsonValue>;

export interface TableJsonSection {
  section: string | null;
  rows: TableJsonRecord[] | string[][];
}

export type HtmlTableJsonOutput =
  | TableJsonRecord[]
  | TableJsonSection[]
  | string[][];

function buildUniqueColumnKeys(headers: string[]): string[] {
  const counts = new Map<string, number>();
  return headers.map((raw, idx) => {
    const base = raw.trim() || `column_${idx + 1}`;
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    return seen === 0 ? base : `${base}_${seen + 1}`;
  });
}

function buildColumnKeyPaths(
  headerRows: TableCellSpan[][],
  colCount: number
): string[][] {
  const rawPaths: string[][] = Array.from({ length: colCount }, (_, colIdx) => {
    const stack: string[] = [];
    for (const row of headerRows) {
      const text = (row[colIdx]?.text ?? "").trim();
      if (text && stack[stack.length - 1] !== text) {
        stack.push(text);
      }
    }
    if (stack.length === 0) {
      return [`column_${colIdx + 1}`];
    }
    return stack;
  });

  // Deduplicate identical full paths across columns so distinct columns never overwrite each other.
  const pathCounts = new Map<string, number>();
  return rawPaths.map((segments) => {
    const signature = segments.join("\u0000");
    const seen = pathCounts.get(signature) ?? 0;
    pathCounts.set(signature, seen + 1);
    if (seen === 0) {
      return segments;
    }
    const copy = [...segments];
    copy[copy.length - 1] = `${copy[copy.length - 1]}_${seen + 1}`;
    return copy;
  });
}

function assignNestedValue(
  target: TableJsonRecord,
  path: string[],
  value: string
): void {
  let cursor: TableJsonRecord = target;
  for (let i = 0; i < path.length - 1; i += 1) {
    const segment = path[i];
    const existing = cursor[segment];
    if (typeof existing === "object" && existing !== null) {
      cursor = existing;
    } else if (existing === undefined) {
      const branch: TableJsonRecord = {};
      cursor[segment] = branch;
      cursor = branch;
    } else {
      // Scalar key collides with a parent group key; preserve scalar under _value.
      const branch: TableJsonRecord = { _value: existing };
      cursor[segment] = branch;
      cursor = branch;
    }
  }

  const leaf = path[path.length - 1];
  const existingLeaf = cursor[leaf];
  if (typeof existingLeaf === "object" && existingLeaf !== null) {
    existingLeaf._value = value;
  } else {
    cursor[leaf] = value;
  }
}

function buildComplexJsonOutput(parsed: ParsedTableMatrix): HtmlTableJsonOutput {
  const { cellGrid, headerRowCount, matrix } = parsed;
  const colCount = cellGrid[0]?.length ?? 0;
  if (cellGrid.length === 0 || colCount === 0) {
    return [];
  }

  // Peel off any leading full-width banner header row as an initial section title.
  let initialSection: string | null = null;
  let effectiveHeaderStart = 0;
  while (
    effectiveHeaderStart < headerRowCount &&
    cellGrid[effectiveHeaderStart].some((cell) => !cell.skipped && cell.isSectionRow)
  ) {
    const bannerText =
      cellGrid[effectiveHeaderStart].find((cell) => !cell.skipped)?.text ?? "";
    if (bannerText) {
      initialSection = initialSection
        ? `${initialSection} - ${bannerText}`
        : bannerText;
    }
    effectiveHeaderStart += 1;
  }

  const effectiveHeaderRows = cellGrid.slice(
    effectiveHeaderStart,
    headerRowCount
  );
  const bodyRows = cellGrid.slice(headerRowCount);
  const bodyMatrixRows = matrix.slice(headerRowCount);

  const hasHeaderKeys = effectiveHeaderRows.length > 0;
  const columnPaths = hasHeaderKeys
    ? buildColumnKeyPaths(effectiveHeaderRows, colCount)
    : [];

  const bodyHasSections =
    initialSection !== null ||
    bodyRows.some((row) => row.some((cell) => !cell.skipped && cell.isSectionRow));

  if (!bodyHasSections) {
    if (!hasHeaderKeys) {
      return bodyMatrixRows;
    }
    return bodyMatrixRows.map((rowValues) => {
      const record: TableJsonRecord = {};
      columnPaths.forEach((path, colIdx) => {
        assignNestedValue(record, path, rowValues[colIdx] ?? "");
      });
      return record;
    });
  }

  const sections: TableJsonSection[] = [];
  let currentSection: TableJsonSection | null =
    initialSection !== null ? { section: initialSection, rows: [] } : null;

  bodyRows.forEach((row, idx) => {
    const sectionCell = row.find((cell) => !cell.skipped && cell.isSectionRow);
    if (sectionCell) {
      if (currentSection) {
        sections.push(currentSection);
      }
      currentSection = {
        section: sectionCell.text || null,
        rows: [],
      };
      return;
    }

    if (!currentSection) {
      currentSection = { section: null, rows: [] };
    }

    const rowValues = bodyMatrixRows[idx] ?? [];
    if (!hasHeaderKeys) {
      (currentSection.rows as string[][]).push(rowValues);
    } else {
      const record: TableJsonRecord = {};
      columnPaths.forEach((path, colIdx) => {
        assignNestedValue(record, path, rowValues[colIdx] ?? "");
      });
      (currentSection.rows as TableJsonRecord[]).push(record);
    }
  });

  if (currentSection) {
    sections.push(currentSection);
  }

  return sections;
}

/**
 * Convert an HTML <table> string into structured JSON records, nested/sectioned JSON for rowspan/colspan tables, or a 2D array.
 */
export function htmlToJson(rawHtml: string): HtmlTableJsonOutput {
  const parsed = parseHtmlTableToMatrix(rawHtml);
  if (parsed.matrix.length === 0) {
    return [];
  }

  if (parsed.hasSpans) {
    return buildComplexJsonOutput(parsed);
  }

  if (!parsed.hasExplicitHeader) {
    return parsed.matrix;
  }

  const columnKeys = buildUniqueColumnKeys(parsed.headers);
  return parsed.rows.map((row) => {
    const record: TableJsonRecord = {};
    columnKeys.forEach((key, colIdx) => {
      record[key] = row[colIdx] ?? "";
    });
    return record;
  });
}

/**
 * Convert an HTML <table> string into formatted JSON text.
 */
export function htmlToJsonString(rawHtml: string, indent = 2): string {
  return JSON.stringify(htmlToJson(rawHtml), null, indent);
}
