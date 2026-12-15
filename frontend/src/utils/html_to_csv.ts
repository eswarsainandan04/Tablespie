export interface TableCellSpan {
  text: string;
  rowSpan: number;
  colSpan: number;
  isHeader: boolean;
  isSectionRow: boolean;
  skipped: boolean;
}

export interface ParsedTableMatrix {
  headers: string[];
  rows: string[][];
  matrix: string[][];
  hasExplicitHeader: boolean;
  hasSpans: boolean;
  cellGrid: TableCellSpan[][];
  headerRowCount: number;
}

function cleanCellText(raw: string | null | undefined): string {
  return (raw ?? "").replace(/\s+/g, " ").trim();
}

function isRowHeader(tr: Element): boolean {
  if (tr.closest("thead") !== null) {
    return true;
  }
  const cells = Array.from(tr.children).filter(
    (el) => el.tagName === "TH" || el.tagName === "TD"
  );
  return cells.length > 0 && cells.every((el) => el.tagName === "TH");
}

function createEmptyCell(isHeader = false): TableCellSpan {
  return {
    text: "",
    rowSpan: 1,
    colSpan: 1,
    isHeader,
    isSectionRow: false,
    skipped: false,
  };
}

/**
 * Parse an HTML <table> string into a rectangular 2D grid and optional span-aware cell grid.
 * Preserves rowspan/colspan metadata only when the table actually uses row or column spans.
 */
export function parseHtmlTableToMatrix(rawHtml: string): ParsedTableMatrix {
  if (typeof window === "undefined" || !rawHtml.trim()) {
    return {
      headers: [],
      rows: [],
      matrix: [],
      hasExplicitHeader: false,
      hasSpans: false,
      cellGrid: [],
      headerRowCount: 0,
    };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, "text/html");
  const tableEl = doc.querySelector("table");
  if (!tableEl) {
    return {
      headers: [],
      rows: [],
      matrix: [],
      hasExplicitHeader: false,
      hasSpans: false,
      cellGrid: [],
      headerRowCount: 0,
    };
  }

  const trList = Array.from(tableEl.querySelectorAll("tr"));
  if (trList.length === 0) {
    return {
      headers: [],
      rows: [],
      matrix: [],
      hasExplicitHeader: false,
      hasSpans: false,
      cellGrid: [],
      headerRowCount: 0,
    };
  }

  const grid: string[][] = [];
  const cellGrid: TableCellSpan[][] = [];
  const occupied: boolean[][] = [];
  let maxCols = 0;
  let hasSpans = false;

  trList.forEach((tr, rowIdx) => {
    if (!grid[rowIdx]) {
      grid[rowIdx] = [];
      cellGrid[rowIdx] = [];
      occupied[rowIdx] = [];
    }

    let colCursor = 0;
    const cells = Array.from(tr.children).filter(
      (el) => el.tagName === "TH" || el.tagName === "TD"
    );

    for (const cell of cells) {
      while (occupied[rowIdx][colCursor]) {
        colCursor += 1;
      }

      const colspan = Math.max(1, Number(cell.getAttribute("colspan") || 1));
      const rowspan = Math.max(1, Number(cell.getAttribute("rowspan") || 1));
      if (colspan > 1 || rowspan > 1) {
        hasSpans = true;
      }

      const text = cleanCellText(cell.textContent);
      const cellIsHeader =
        cell.tagName === "TH" || cell.closest("thead") !== null;

      for (let r = 0; r < rowspan; r += 1) {
        const targetRow = rowIdx + r;
        if (!grid[targetRow]) {
          grid[targetRow] = [];
          cellGrid[targetRow] = [];
          occupied[targetRow] = [];
        }
        for (let c = 0; c < colspan; c += 1) {
          const targetCol = colCursor + c;
          occupied[targetRow][targetCol] = true;
          grid[targetRow][targetCol] = r === 0 && c === 0 ? text : "";
          cellGrid[targetRow][targetCol] = {
            text,
            rowSpan: r === 0 && c === 0 ? rowspan : 1,
            colSpan: r === 0 && c === 0 ? colspan : 1,
            isHeader: cellIsHeader,
            isSectionRow: false,
            skipped: !(r === 0 && c === 0),
          };
          if (targetCol + 1 > maxCols) {
            maxCols = targetCol + 1;
          }
        }
      }

      colCursor += colspan;
    }
  });

  const normalizedCellGrid: TableCellSpan[][] = cellGrid.map((row) =>
    Array.from(
      { length: maxCols },
      (_, cIdx) => row[cIdx] ?? createEmptyCell(false)
    )
  );

  // Detect contiguous header rows (supports multi-row headers when spans are present).
  let headerRowCount = 0;
  const firstRowHasTh =
    trList[0]?.querySelectorAll("th").length > 0 ||
    trList[0]?.closest("thead") !== null;

  if (hasSpans) {
    let maxHeaderSpanEnd = 0;
    for (let r = 0; r < trList.length; r += 1) {
      const trHeader = isRowHeader(trList[r]) || (r === 0 && firstRowHasTh);
      const rowHasHeaderCell = normalizedCellGrid[r].some(
        (cell) => !cell.skipped && cell.isHeader
      );
      if (trHeader || (r < maxHeaderSpanEnd && rowHasHeaderCell)) {
        headerRowCount = r + 1;
        for (const cell of normalizedCellGrid[r]) {
          if (!cell.skipped && cell.isHeader && r + cell.rowSpan > maxHeaderSpanEnd) {
            maxHeaderSpanEnd = r + cell.rowSpan;
          }
        }
      } else {
        break;
      }
    }

    // Mark full-width merged section/banner rows (single non-skipped cell spanning the full table width).
    if (maxCols > 1) {
      normalizedCellGrid.forEach((row) => {
        const visibleCells = row.filter((cell) => !cell.skipped);
        if (
          visibleCells.length === 1 &&
          visibleCells[0].colSpan >= maxCols &&
          visibleCells[0].text !== ""
        ) {
          visibleCells[0].isSectionRow = true;
        }
      });
    }
  } else if (firstRowHasTh) {
    headerRowCount = 1;
  }

  // Keep simple tables unchanged; for complex tables with spans, forward-fill merged headers/rowspans in matrix for CSV.
  const normalizedMatrix = hasSpans
    ? normalizedCellGrid.map((row) => {
        const isSection = row.some((cell) => !cell.skipped && cell.isSectionRow);
        if (isSection) {
          const firstNonEmpty = row.find((cell) => !cell.skipped)?.text ?? "";
          return Array.from({ length: maxCols }, (_, cIdx) =>
            cIdx === 0 ? firstNonEmpty : ""
          );
        }
        return row.map((cell) => cell.text);
      })
    : grid.map((row) =>
        Array.from({ length: maxCols }, (_, cIdx) => row[cIdx] ?? "")
      );

  if (headerRowCount > 0 && normalizedMatrix.length > 0) {
    return {
      headers: normalizedMatrix[0],
      rows: normalizedMatrix.slice(headerRowCount),
      matrix: normalizedMatrix,
      hasExplicitHeader: true,
      hasSpans,
      cellGrid: normalizedCellGrid,
      headerRowCount,
    };
  }

  const fallbackHeaders = Array.from(
    { length: maxCols },
    (_, idx) => `Column ${idx + 1}`
  );
  return {
    headers: fallbackHeaders,
    rows: normalizedMatrix,
    matrix: normalizedMatrix,
    hasExplicitHeader: false,
    hasSpans,
    cellGrid: normalizedCellGrid,
    headerRowCount: 0,
  };
}

function escapeCsvCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

/**
 * Convert an HTML <table> string into an RFC-4180 CSV string.
 */
export function htmlToCsv(rawHtml: string): string {
  const { matrix } = parseHtmlTableToMatrix(rawHtml);
  if (matrix.length === 0) {
    return "";
  }
  return matrix.map((row) => row.map(escapeCsvCell).join(",")).join("\n");
}

/**
 * Trigger a browser download for CSV or JSON text content.
 */
export function downloadTextFile(
  filename: string,
  content: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
