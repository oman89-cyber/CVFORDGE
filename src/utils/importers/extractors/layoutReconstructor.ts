export interface PositionalItem {
  str: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface VisualLine {
  y: number;
  items: PositionalItem[];
}

/**
 * Reconstructs a single visual line into clean text by evaluating item gaps and drop-caps.
 */
export function reconstructLineText(items: PositionalItem[]): string {
  if (items.length === 0) return '';
  // Sort items horizontally
  items.sort((a, b) => a.x - b.x);

  let lineStr = '';
  let lastItem: PositionalItem | null = null;

  for (const item of items) {
    const text = item.str;
    if (!text) continue;

    if (!lastItem) {
      lineStr = text;
      lastItem = item;
      continue;
    }

    const prevEnd = lastItem.x + (lastItem.width > 0 ? lastItem.width : 0);
    const gap = item.x - prevEnd;

    // Check for drop-cap continuation (e.g., initial 'J' followed by 'ohn')
    const isDropCap =
      lastItem.str.length === 1 &&
      /^[a-zA-Z]$/.test(lastItem.str) &&
      /^[a-z]/.test(text) &&
      Math.abs(item.y - lastItem.y) <= 25 &&
      gap >= 0 &&
      gap < 30;

    if (isDropCap || gap <= 1.0) {
      // Connect directly without space for kerning/drop-caps
      lineStr += text;
    } else if (gap > 28) {
      // Large gap: often a title on left and date on right. Separate clearly.
      const needsLeadingSpace = !lineStr.endsWith(' ');
      const needsTrailingSpace = !text.startsWith(' ');
      lineStr += (needsLeadingSpace ? ' ' : '') + '| ' + (needsTrailingSpace ? '' : '') + text;
    } else {
      const needsSpace = !lineStr.endsWith(' ') && !text.startsWith(' ');
      lineStr += (needsSpace ? ' ' : '') + text;
    }

    lastItem = item;
  }

  return lineStr.trim();
}

/**
 * Groups items into visual lines based on vertical Y tolerance.
 */
export function groupItemsIntoLines(items: PositionalItem[], yTolerance = 3.5): VisualLine[] {
  if (items.length === 0) return [];

  // Sort descending by Y (top of page down to bottom)
  const sorted = [...items].sort((a, b) => b.y - a.y);
  const lines: VisualLine[] = [];

  for (const item of sorted) {
    // Find an existing line within yTolerance
    const matchingLine = lines.find((line) => Math.abs(line.y - item.y) <= yTolerance);
    if (matchingLine) {
      matchingLine.items.push(item);
    } else {
      lines.push({ y: item.y, items: [item] });
    }
  }

  // Sort lines top to bottom (Y descending)
  lines.sort((a, b) => b.y - a.y);
  return lines;
}

/**
 * Detects whether a page has a multi-column body layout and reconstructs text in logical reading order.
 * Preserves top full-width headers (name/contact), extracts columns sequentially, and appends footers.
 */
export function reconstructPageText(items: PositionalItem[]): string {
  if (items.length === 0) return '';

  const minX = Math.min(...items.map((it) => it.x));
  const maxX = Math.max(...items.map((it) => it.x + (it.width || 0)));
  const contentWidth = maxX - minX;

  // Single-column fallback if page is narrow or item count is low
  if (contentWidth < 180 || items.length < 4) {
    const lines = groupItemsIntoLines(items);
    return lines.map((l) => reconstructLineText(l.items)).filter(Boolean).join('\n');
  }

  // Look for a vertical gutter separating two distinct columns
  // Test potential column boundary candidate between 20% and 75% of content width
  const gutterSearchMin = minX + contentWidth * 0.2;
  const gutterSearchMax = minX + contentWidth * 0.75;
  const gutterWidthMin = 14; // Minimum 14pt empty vertical channel

  let bestSplitX: number | null = null;
  let bestScore = 0;

  for (let candidateX = gutterSearchMin; candidateX <= gutterSearchMax; candidateX += 8) {
    const gutterLeft = candidateX;
    const gutterRight = candidateX + gutterWidthMin;

    // Check items crossing this gutter
    const crossingItems = items.filter((it) => {
      const itLeft = it.x;
      const itRight = it.x + (it.width > 0 ? it.width : 20);
      return itLeft < gutterRight && itRight > gutterLeft;
    });

    const minY = Math.min(...items.map((it) => it.y));
    const lowestCrossingY = crossingItems.length > 0 ? Math.min(...crossingItems.map((it) => it.y)) : minY;
    // Body items below any header items crossing the gutter
    const bodyItems = items.filter((it) => it.y <= lowestCrossingY + 5);

    const leftItems = bodyItems.filter((it) => it.x + (it.width || 0) <= gutterLeft);
    const rightItems = bodyItems.filter((it) => it.x >= gutterRight);

    const leftLines = groupItemsIntoLines(leftItems);
    const rightLines = groupItemsIntoLines(rightItems);

    if (leftLines.length >= 2 && rightLines.length >= 2) {
      const score = (leftItems.length + rightItems.length) * 10 - crossingItems.length * 5;
      if (score > bestScore) {
        bestSplitX = candidateX + gutterWidthMin / 2;
        bestScore = score;
      }
    }
  }

  // If a multi-column gutter is identified:
  if (bestSplitX !== null) {
    const splitX = bestSplitX;

    const lines = groupItemsIntoLines(items);
    const headerLines: VisualLine[] = [];
    const footerLines: VisualLine[] = [];
    const columnItems: PositionalItem[] = [];

    let multiColumnStarted = false;

    for (const line of lines) {
      const hasLeft = line.items.some((it) => it.x + (it.width || 0) <= splitX);
      const hasRight = line.items.some((it) => it.x >= splitX);
      const crosses = line.items.some((it) => {
        const itLeft = it.x;
        const itRight = it.x + (it.width > 0 ? it.width : 20);
        return itLeft < splitX && itRight > splitX;
      });

      if (!multiColumnStarted) {
        if ((hasLeft && hasRight) || (!crosses && line.items.length >= 2)) {
          multiColumnStarted = true;
          columnItems.push(...line.items);
        } else {
          headerLines.push(line);
        }
      } else {
        // Bottom footer check: single full-width line at very bottom
        if (line.y < Math.min(...items.map((it) => it.y)) + 30 && crosses) {
          footerLines.push(line);
        } else {
          columnItems.push(...line.items);
        }
      }
    }

    const leftColItems = columnItems.filter((it) => it.x + (it.width || 0) <= splitX);
    const rightColItems = columnItems.filter((it) => it.x >= splitX);

    const leftLines = groupItemsIntoLines(leftColItems);
    const rightLines = groupItemsIntoLines(rightColItems);

    const headerText = headerLines.map((l) => reconstructLineText(l.items)).filter(Boolean).join('\n');
    const leftText = leftLines.map((l) => reconstructLineText(l.items)).filter(Boolean).join('\n');
    const rightText = rightLines.map((l) => reconstructLineText(l.items)).filter(Boolean).join('\n');
    const footerText = footerLines.map((l) => reconstructLineText(l.items)).filter(Boolean).join('\n');

    const sections = [headerText, leftText, rightText, footerText].filter((sec) => sec.trim().length > 0);
    return sections.join('\n\n');
  }

  // Standard single-column or uncertain layout: group by visual lines top-to-bottom
  const lines = groupItemsIntoLines(items);
  const rawLineStrings = lines.map((l) => reconstructLineText(l.items));
  const reconstructedLines: string[] = [];

  for (let i = 0; i < rawLineStrings.length; i++) {
    let lineStr = rawLineStrings[i];

    // De-hyphenate words broken at line breaks if next line continues with lowercase
    if (i + 1 < rawLineStrings.length && /[a-zA-Z]-$/.test(lineStr)) {
      const nextLineStr = rawLineStrings[i + 1];
      if (/^[a-z]/.test(nextLineStr)) {
        // Remove hyphen and connect broken prefix with suffix into a single coherent line
        lineStr = lineStr.slice(0, -1) + nextLineStr;
        rawLineStrings[i + 1] = '';
      }
    }

    if (lineStr) {
      reconstructedLines.push(lineStr);
    }
  }

  return reconstructedLines.join('\n');
}
