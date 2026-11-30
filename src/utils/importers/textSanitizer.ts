/**
 * Security and sanitization utilities for imported documents.
 * Ensures no unsanitized HTML or script execution occurs.
 */

export function escapeHtml(str: string): string {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

export function plainTextToSafeHtml(text: string): string {
  if (!text) return '';
  // Split paragraphs on multiple newlines
  const paragraphs = text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);

  if (paragraphs.length === 0) {
    const single = text.trim();
    return single ? `<p>${escapeHtml(single)}</p>` : '';
  }

  return paragraphs
    .map((p) => {
      // Escape each line and join with <br />
      const escaped = p
        .split('\n')
        .map((l) => escapeHtml(l.trim()))
        .filter(Boolean)
        .join('<br />');
      return `<p>${escaped}</p>`;
    })
    .join('');
}

export function cleanBullet(bulletText: string): string {
  if (!bulletText) return '';
  // Remove leading bullet symbols (•, -, *, –, —, +, ◦, etc.) or numeric lists (1., 2.)
  const cleaned = bulletText.replace(/^[\s•\-*–—+\u002B◦▪▫►▸✓\u2022\u25E6\u25AA\u25AB]+/, '').trim();
  return escapeHtml(cleaned);
}

// Known composite skills containing slashes or symbols that must not be split
const COMPOSITE_SKILL_PATTERNS = [
  /\bCI\/CD\b/i,
  /\bTCP\/IP\b/i,
  /\bPL\/SQL\b/i,
  /\bUI\/UX\b/i,
  /\bI\/O\b/i,
  /\bETL\/ELT\b/i,
  /\bR&D\b/i,
  /\bNode\.js\b/i,
  /\bVue\.js\b/i,
  /\bNext\.js\b/i,
  /\bNest\.js\b/i,
  /\bNuxt\.js\b/i,
  /\bASP\.NET\b/i,
  /\.NET\b/i,
  /\bC\+\+\b/i,
  /\bC#\b/i,
  /\bF#\b/i,
];

/**
 * Splits skill lines into individual skills while preserving:
 * 1. Composite skills (CI/CD, TCP/IP, PL/SQL, Node.js, C++, .NET)
 * 2. Multi-word skills (Machine Learning, Project Management)
 * 3. Original letter casing and punctuation
 */
export function splitSkills(line: string): string[] {
  if (!line || !line.trim()) return [];

  // Remove common category prefixes like "Languages:", "Frontend Tools:", "• Tech Stack:"
  const cleaned = line
    .replace(/^[\s•\-*–—\u2022\u25E6\u25AA\u25AB]+/, '')
    .replace(/^[A-Za-z\s/&]+:\s*/, '')
    .trim();

  if (!cleaned) return [];

  // Protect composite skills with placeholders before delimiter splitting
  const preservedMap = new Map<string, string>();
  let tokenized = cleaned;

  COMPOSITE_SKILL_PATTERNS.forEach((pattern, i) => {
    tokenized = tokenized.replace(pattern, (match) => {
      const placeholder = `__COMPOSITE_SKILL_${i}_${preservedMap.size}__`;
      preservedMap.set(placeholder, match);
      return placeholder;
    });
  });

  // Split on comma, semicolon, pipe, bullet symbols, newline, or slash with surrounding whitespace
  const rawTokens = tokenized.split(/[,;•|\u2022\u25E6\u25AA\u25AB\n\r]+|\s+[/]\s+/);

  const results: string[] = [];

  rawTokens.forEach((token) => {
    let t = token.trim();
    if (!t) return;

    // Restore any protected composite skills
    preservedMap.forEach((orig, placeholder) => {
      t = t.replace(placeholder, orig);
    });

    // Remove any leftover leading/trailing bullets or punctuation
    t = t.replace(/^[\s•\-*–—\u2022\u25E6\u25AA\u25AB]+/, '').replace(/[,;]+$/, '').trim();

    if (t.length >= 1 && t.length <= 40 && !/^(skills|technologies|tools)$/i.test(t)) {
      results.push(t);
    }
  });

  return results;
}

export function cleanLines(rawText: string): string[] {
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}
