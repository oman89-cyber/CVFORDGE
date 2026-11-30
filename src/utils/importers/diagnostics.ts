import type { ParseWarning } from './types';

export interface ExtractionDiagnosticsData {
  fileName: string;
  fileSizeBytes: number;
  format: string;
  pageCount?: number;
  itemsPerPage?: number[];
  rawTextLength: number;
  sanitizedTextLength?: number;
  parserFieldCounts?: {
    hasName: boolean;
    hasEmail: boolean;
    hasPhone: boolean;
    hasLocation: boolean;
    experienceCount: number;
    educationCount: number;
    skillsCount: number;
    projectsCount: number;
    certificationsCount: number;
    achievementsCount: number;
    languagesCount: number;
  };
  warnings: ParseWarning[];
  durationMs: number;
  stage: 'extraction' | 'parsing' | 'complete' | 'error';
  error?: string;
}

export function logExtractionDiagnostics(data: ExtractionDiagnosticsData): void {
  const isDev = Boolean(typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.DEV);
  if (!isDev) return;

  const sizeKb = (data.fileSizeBytes / 1024).toFixed(1);
  const statusIcon = data.error ? '❌' : '✅';

  console.groupCollapsed(
    `${statusIcon} [CVForge Diagnostics] ${data.fileName} (${data.format.toUpperCase()}, ${sizeKb} KB, ${data.durationMs}ms)`
  );
  console.log('📁 File:', { name: data.fileName, size: `${sizeKb} KB`, format: data.format });
  if (data.pageCount !== undefined) {
    console.log(`📄 Pages: ${data.pageCount}, items per page:`, data.itemsPerPage || []);
  }
  console.log(`📝 Extracted Text: ${data.rawTextLength} chars (sanitized: ${data.sanitizedTextLength ?? data.rawTextLength} chars)`);
  if (data.parserFieldCounts) {
    console.log('📊 Parsed Fields:', data.parserFieldCounts);
  }
  if (data.warnings && data.warnings.length > 0) {
    console.warn(`⚠️ Warnings (${data.warnings.length}):`, data.warnings);
  }
  if (data.error) {
    console.warn(`ℹ️ Stage '${data.stage}' note: ${data.error}`);
  }
  console.groupEnd();
}

export interface ConsolidationDiagnosticsData {
  sourceCount: number;
  sourceFiles: string[];
  consolidatedFieldCounts: {
    hasName: boolean;
    hasEmail: boolean;
    hasPhone: boolean;
    hasLocation: boolean;
    experienceCount: number;
    educationCount: number;
    skillsCount: number;
    projectsCount: number;
    certificationsCount: number;
    achievementsCount: number;
    languagesCount: number;
    customSectionsCount: number;
  };
  warningsCount: number;
}

export function logConsolidationDiagnostics(data: ConsolidationDiagnosticsData): void {
  const isDev = Boolean(typeof import.meta !== 'undefined' && import.meta.env && import.meta.env.DEV);
  if (!isDev) return;

  console.groupCollapsed(
    `🔄 [CVForge Consolidation Diagnostics] Merged ${data.sourceCount} document(s)`
  );
  console.log('📁 Sources:', data.sourceFiles);
  console.log('📊 Consolidated Fields:', data.consolidatedFieldCounts);
  if (data.warningsCount > 0) {
    console.warn(`⚠️ Warnings: ${data.warningsCount}`);
  }
  console.groupEnd();
}
