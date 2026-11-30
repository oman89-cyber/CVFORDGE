import type { CVData } from '../../types/cv';

export type ImportFormat = 'pdf' | 'docx' | 'json' | 'txt' | 'jpg' | 'jpeg' | 'png';

export type ExtractionMethod =
  | 'pdf-text'
  | 'ocr-image'
  | 'ocr-pdf'
  | 'mixed-pdf'
  | 'docx'
  | 'txt'
  | 'json';

export interface ExtractedDocument {
  rawText: string;
  format: ImportFormat;
  fileName: string;
  fileSize: number;
  pageCount?: number;
  extractionMethod?: ExtractionMethod;
  ocrConfidence?: number;
  ocrPages?: number[];
  ocrWarnings?: string[];
  categoryHint?: string;
}

export interface ParseWarning {
  field?: string;
  message: string;
}

export type DocumentKind = 'resume' | 'marksheet' | 'certificate' | 'employment_letter' | 'project_portfolio' | 'other';

export interface ImportResult {
  success: boolean;
  cvData?: CVData;
  error?: string;
  warnings: ParseWarning[];
  rawText?: string;
  fileName: string;
  format: ImportFormat;
  extractionMethod?: ExtractionMethod;
  ocrConfidence?: number;
  ocrPages?: number[];
  documentKind?: DocumentKind;
}
