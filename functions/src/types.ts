/**
 * CVForge Backend Types (Functions)
 * 100% compatible with CVData (src/types/cv.ts)
 */

export interface PersonalInfo {
  fullName: string;
  targetRole: string;
  email: string;
  phone: string;
  location: string;
  linkedin?: string;
  website?: string;
}

export interface ExperienceItem {
  id: string;
  title: string;
  company: string;
  location?: string;
  startDate: string;
  endDate: string;
  bullets: string[];
  description?: string;
}

export interface EducationItem {
  id: string;
  degree: string;
  school: string;
  location?: string;
  startDate?: string;
  endDate: string;
  honors?: string;
  description?: string;
}

export interface ProjectItem {
  id: string;
  title: string;
  subtitle?: string;
  link?: string;
  startDate?: string;
  endDate?: string;
  description: string;
  highlights?: string[];
}

export interface CertificationItem {
  id: string;
  name: string;
  issuer: string;
  date?: string;
  url?: string;
  credentialId?: string; // Optional metadata retained in backend, not forced into visible CV
}

export interface AchievementItem {
  id: string;
  title: string;
  description: string;
  date?: string;
}

export interface LanguageItem {
  id: string;
  language: string;
  proficiency: string;
}

export interface CustomSectionItem {
  id: string;
  title: string;
  content: string;
}

export interface CustomSection {
  id: string;
  sectionTitle: string;
  items: CustomSectionItem[];
}

export interface CVData {
  id: string;
  title: string;
  templateId: string;
  personal: PersonalInfo;
  summary: string;
  experience: ExperienceItem[];
  education: EducationItem[];
  skills: string[];
  projects: ProjectItem[];
  certifications: CertificationItem[];
  achievements: AchievementItem[];
  languages: LanguageItem[];
  customSections: CustomSection[];
  updatedAt: string;
}

export type DocumentType =
  | 'resume'
  | 'marksheet_10th'
  | 'marksheet_12th'
  | 'degree_certificate'
  | 'transcript'
  | 'employment_letter'
  | 'certification'
  | 'project_portfolio'
  | 'other';

export interface FieldEvidence {
  field: string;
  snippet: string;
  pageNumber?: number;
  confidence: number;
}

export interface PassADocumentResult {
  fileName: string;
  documentType: DocumentType;
  confidence: number;
  extractedData: {
    personal?: Partial<PersonalInfo>;
    summary?: string;
    education?: EducationItem[];
    experience?: ExperienceItem[];
    projects?: ProjectItem[];
    certifications?: CertificationItem[];
    achievements?: AchievementItem[];
    skills?: string[];
    languages?: LanguageItem[];
    customSections?: CustomSection[];
  };
  evidence: FieldEvidence[];
  warnings: string[];
}

export interface ReviewWarning {
  field?: string;
  message: string;
  severity: 'info' | 'warning' | 'conflict';
  sourceFile?: string;
  competingValues?: string[];
}

export interface FieldProvenance {
  sourceFile: string;
  snippet?: string;
  pageNumber?: number;
  confidence: number;
}

export interface ProcessedDocumentSummary {
  fileName: string;
  format: string;
  documentType: DocumentType;
  status: 'success' | 'partial' | 'error';
  error?: string;
}

export interface PassBConsolidatedResult {
  cvData: CVData;
  provenance: Record<string, FieldProvenance>;
  warnings: ReviewWarning[];
  extractionMethod: 'gemini-ai' | 'local-fallback';
  modelUsed: string;
  processedDocuments: ProcessedDocumentSummary[];
  passAResults?: PassADocumentResult[];
}

export interface UploadedFilePayload {
  name: string;
  mimeType: string;
  size: number;
  dataBase64?: string; // Optional if sent via JSON
  buffer?: Buffer;     // Present if parsed from multipart
  originalName?: string;      // Original uploaded filename (e.g. 'resume.docx')
  transportMimeType?: string; // Actual transmitted MIME type (e.g. 'text/plain')
  textContent?: string;       // Pre-extracted text content
}
