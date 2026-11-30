import type { CVData } from '../../types/cv';
import type { ImportFormat } from '../importers/types';

export type ExtractionExecutionMode =
  | 'gemini-ai'
  | 'local-fallback'
  | 'partial-ai'
  | 'total-failure';

export interface FieldProvenanceInfo {
  sourceFile: string;
  snippet?: string;
  pageNumber?: number;
  confidence: number;
}

export interface ExtractionReviewWarning {
  field?: string;
  message: string;
  severity: 'info' | 'warning' | 'conflict';
  sourceFile?: string;
  competingValues?: string[];
}

export interface DocumentProcessingStatus {
  fileName: string;
  format: ImportFormat | string;
  documentType: string;
  status: 'success' | 'partial' | 'error';
  error?: string;
}

export interface AIExtractionResult {
  success: boolean;
  mode: ExtractionExecutionMode;
  modelUsed?: string;
  cvData: CVData;
  provenance: Record<string, FieldProvenanceInfo>;
  warnings: ExtractionReviewWarning[];
  processedDocuments: DocumentProcessingStatus[];
  error?: string;
}
