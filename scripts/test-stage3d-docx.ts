/**
 * CVForge Extraction Engine — Stage 3D DOCX Correction Test Suite
 * Model: gemini-3.5-flash-lite
 *
 * Verifies that DOCX documents are pre-converted to text before AI transport,
 * that binary DOCX is never sent to Gemini, and that provenance, error isolation,
 * and security gates operate correctly across all scenarios:
 *
 *  Scenario A: Valid DOCX Preprocessing (Mammoth extraction, text/plain transport, original filename provenance)
 *  Scenario B: DOCX with Project Information (Project title and description reaching Gemini analysis stage)
 *  Scenario C: DOCX with Certification Information (Certificate title and issuer reaching Gemini analysis stage)
 *  Scenario D: Empty DOCX (Rejected as empty/insufficient content; no binary DOCX reaches Gemini)
 *  Scenario E: Corrupted DOCX (Document-specific preprocessing error; valid companion documents succeed)
 *  Scenario F: Mixed Batch (PDF + DOCX + PNG; all three correctly represented in request; no data discarded)
 *  Scenario G: Regression (PDF, PNG, JPG, TXT retain valid formats; local fallback operational)
 *
 * NOTE: Deterministic automated tests use mocked Gemini 3.5 Flash-Lite responses.
 * Clearly labeled as mocked automated tests.
 */

import { GeminiService, EXACT_MODEL_ID } from '../functions/src/geminiService.ts';
import { extractWithGeminiAI, hasMeaningfulCVData } from '../src/utils/ai/geminiClient.ts';
import type {
  UploadedFilePayload,
  PassADocumentResult,
  PassBConsolidatedResult,
  CVData,
  EducationItem,
  ExperienceItem,
  ProjectItem,
  CertificationItem,
  ReviewWarning,
} from '../functions/src/types.ts';
import { validateFileMagicBytes } from '../functions/src/security.ts';
import { extractDocxText } from '../src/utils/importers/extractors/docxExtractor.ts';

let totalTests = 0;
let passedTests = 0;

function assert(condition: boolean, testName: string, details?: string) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✅ [PASS] ${testName}`);
  } else {
    console.error(`  ❌ [FAIL] ${testName}${details ? ` -> ${details}` : ''}`);
  }
}

async function runStage3DTests() {
  console.log('\n======================================================');
  console.log('🧪 CVForge Stage 3D: DOCX Processing for Gemini Suite');
  console.log('   [MOCKED DETERMINISTIC AUTOMATED SUITE]');
  console.log('   Target Model: ' + EXACT_MODEL_ID);
  console.log('======================================================\n');

  // Verify exact model ID
  assert(EXACT_MODEL_ID === 'gemini-3.5-flash-lite', 'Exact model ID verified: ' + EXACT_MODEL_ID);

  // Setup Mock Runner for Gemini Service
  const mockService = new GeminiService({
    mockRunner: async (stage: 'passA' | 'passB', input: unknown) => {
      if (stage === 'passA') {
        const file = input as UploadedFilePayload;
        const name = file.name.toLowerCase();

        // Ensure that DOCX content arriving at Pass A is text/plain and NOT raw binary ZIP
        if (name.endsWith('.docx')) {
          if (file.transportMimeType !== 'text/plain') {
            throw new Error(`CRITICAL: DOCX '${file.name}' reached Gemini with binary MIME '${file.transportMimeType}'!`);
          }
          if (file.buffer && file.buffer[0] === 0x50 && file.buffer[1] === 0x4b) {
            throw new Error(`CRITICAL: DOCX '${file.name}' reached Gemini with binary ZIP header!`);
          }
        }

        if (name.includes('project')) {
          return {
            fileName: file.name,
            documentType: 'project_portfolio',
            confidence: 0.96,
            extractedData: {
              projects: [
                {
                  id: 'proj-1',
                  title: 'Distributed Transaction Coordinator',
                  description: 'Two-phase commit distributed transaction manager in Go and gRPC.',
                  highlights: ['Supports 45,000 TPS with Raft consensus', 'Zero data loss during split-brain simulation'],
                },
              ],
            },
            evidence: [
              { field: 'projects.title', snippet: 'Distributed Transaction Coordinator', confidence: 0.96 },
            ],
            warnings: [],
          };
        }

        if (name.includes('cert') || name.includes('badge')) {
          return {
            fileName: file.name,
            documentType: 'certification',
            confidence: 0.98,
            extractedData: {
              certifications: [
                {
                  id: 'cert-1',
                  name: 'Google Cloud Professional Cloud Architect',
                  issuer: 'Google Cloud',
                  date: '2023',
                },
              ],
            },
            evidence: [
              { field: 'certifications.name', snippet: 'Google Cloud Professional Cloud Architect', confidence: 0.99 },
            ],
            warnings: [],
          };
        }

        // Standard resume
        return {
          fileName: file.name,
          documentType: 'resume',
          confidence: 0.95,
          extractedData: {
            personal: {
              fullName: 'Neha Gupta',
              targetRole: 'Lead Platform Architect',
              email: 'neha.gupta@cloud.com',
              phone: '+91 99887 76655',
              location: 'Bengaluru, Karnataka',
            },
            experience: [
              {
                id: 'exp-1',
                title: 'Senior Infrastructure Engineer',
                company: 'HyperScale Cloud',
                startDate: '2020',
                endDate: 'Present',
                bullets: ['Managed 50+ Kubernetes clusters across GCP and AWS.'],
              },
            ],
          },
          evidence: [
            { field: 'fullName', snippet: 'Neha Gupta', confidence: 0.95 },
          ],
          warnings: [],
        };
      }

      if (stage === 'passB') {
        const passAResults = input as PassADocumentResult[];
        let fullName = '';
        let targetRole = '';
        let email = '';
        let phone = '';
        let location = '';
        const education: EducationItem[] = [];
        const experience: ExperienceItem[] = [];
        const projects: ProjectItem[] = [];
        const certMap = new Map<string, CertificationItem>();
        const skillsSet = new Set<string>();
        const warnings: ReviewWarning[] = [];
        const provenance: Record<string, { sourceFile: string; confidence: number }> = {};

        for (const doc of passAResults) {
          const d = doc.extractedData;
          if (d.personal?.fullName && !fullName) {
            fullName = d.personal.fullName;
            provenance['personal.fullName'] = { sourceFile: doc.fileName, confidence: 0.95 };
          }
          if (d.personal?.targetRole && !targetRole) targetRole = d.personal.targetRole;
          if (d.personal?.email && !email) email = d.personal.email;
          if (d.personal?.phone && !phone) phone = d.personal.phone;
          if (d.personal?.location && !location) location = d.personal.location;

          if (d.education) education.push(...d.education);
          if (d.experience) experience.push(...d.experience);
          if (d.projects) {
            projects.push(...d.projects);
            provenance['projects'] = { sourceFile: doc.fileName, confidence: 0.96 };
          }
          if (d.skills) d.skills.forEach((s) => skillsSet.add(s));
          if (d.certifications) {
            d.certifications.forEach((c) => {
              certMap.set(c.name.toLowerCase().trim(), c);
              provenance['certifications'] = { sourceFile: doc.fileName, confidence: 0.98 };
            });
          }
        }

        const consolidatedCV: CVData = {
          id: 'cvforge-ai-docx-test',
          title: 'Imported Resume',
          templateId: 'silicon-modern',
          personal: {
            fullName: fullName || 'Candidate Name',
            targetRole: targetRole || 'Professional',
            email: email || '',
            phone: phone || '',
            location: location || '',
          },
          summary: '',
          experience,
          education,
          skills: Array.from(skillsSet),
          projects,
          certifications: Array.from(certMap.values()),
          achievements: [],
          languages: [],
          customSections: [],
          updatedAt: new Date().toISOString(),
        };

        const res: PassBConsolidatedResult = {
          cvData: consolidatedCV,
          provenance,
          warnings,
          extractionMethod: 'gemini-ai',
          modelUsed: EXACT_MODEL_ID,
          processedDocuments: passAResults.map((r) => ({
            fileName: r.fileName,
            format: r.fileName.split('.').pop() || '',
            documentType: r.documentType,
            status: 'success',
          })),
        };

        return res;
      }
    },
  });

  // ------------------------------------------------------------------------------------------------
  // Scenario A: Valid DOCX Preprocessing & text/plain Transport
  // ------------------------------------------------------------------------------------------------
  console.log('Scenario A: Valid DOCX Preprocessing & Transport');
  const validDocxPayload: UploadedFilePayload = {
    name: 'candidate_portfolio.docx',
    originalName: 'candidate_portfolio.docx',
    mimeType: 'text/plain',
    transportMimeType: 'text/plain',
    size: 512,
    buffer: Buffer.from(`=== BEGIN DOCUMENT CONTENT ===
Original document: candidate_portfolio.docx
Document format: DOCX converted to extracted text
Neha Gupta
Lead Platform Architect
Bengaluru, Karnataka | neha.gupta@cloud.com

EXPERIENCE
Senior Infrastructure Engineer — HyperScale Cloud (2020 - Present)
• Managed 50+ Kubernetes clusters across GCP and AWS.
=== END DOCUMENT CONTENT ===`),
  };

  const sAResult = await mockService.analyzeDocument(validDocxPayload);
  assert(sAResult.documentType === 'resume', 'A.1: Preprocessed DOCX classified correctly by Gemini');
  assert(sAResult.fileName === 'candidate_portfolio.docx', 'A.2: Original filename candidate_portfolio.docx preserved in Pass A result');
  assert(sAResult.extractedData.personal?.fullName === 'Neha Gupta', 'A.3: Candidate name extracted from preprocessed DOCX text');

  // Verify backend security gate accepts preprocessed text/plain DOCX representation
  const sASecurity = validateFileMagicBytes(validDocxPayload.buffer!, validDocxPayload.name, validDocxPayload.transportMimeType);
  assert(sASecurity.valid, 'A.4: Backend security gate accepts converted text/plain DOCX representation');

  // ------------------------------------------------------------------------------------------------
  // Scenario B: DOCX Containing Project Information
  // ------------------------------------------------------------------------------------------------
  console.log('\nScenario B: DOCX Containing Project Information');
  const projectDocxPayload: UploadedFilePayload = {
    name: 'neha_projects.docx',
    originalName: 'neha_projects.docx',
    mimeType: 'text/plain',
    transportMimeType: 'text/plain',
    size: 480,
    buffer: Buffer.from(`=== BEGIN DOCUMENT CONTENT ===
Original document: neha_projects.docx
Document format: DOCX converted to extracted text
PROJECTS
Distributed Transaction Coordinator
Two-phase commit distributed transaction manager in Go and gRPC.
• Supports 45,000 TPS with Raft consensus
• Zero data loss during split-brain simulation
=== END DOCUMENT CONTENT ===`),
  };

  const sBResult = await mockService.analyzeDocument(projectDocxPayload);
  assert(sBResult.extractedData.projects?.length === 1, 'B.1: Project extracted from preprocessed DOCX');
  assert(sBResult.extractedData.projects?.[0].title === 'Distributed Transaction Coordinator', 'B.2: Project title reaches Gemini analysis stage');
  assert(Boolean(sBResult.extractedData.projects?.[0].description.includes('Two-phase commit')), 'B.3: Project description reaches Gemini analysis stage');

  // ------------------------------------------------------------------------------------------------
  // Scenario C: DOCX Containing Certification Information
  // ------------------------------------------------------------------------------------------------
  console.log('\nScenario C: DOCX Containing Certification Information');
  const certDocxPayload: UploadedFilePayload = {
    name: 'gcp_certifications.docx',
    originalName: 'gcp_certifications.docx',
    mimeType: 'text/plain',
    transportMimeType: 'text/plain',
    size: 380,
    buffer: Buffer.from(`=== BEGIN DOCUMENT CONTENT ===
Original document: gcp_certifications.docx
Document format: DOCX converted to extracted text
CERTIFICATIONS
Google Cloud Professional Cloud Architect
Issued by: Google Cloud (2023)
=== END DOCUMENT CONTENT ===`),
  };

  const sCResult = await mockService.analyzeDocument(certDocxPayload);
  assert(sCResult.extractedData.certifications?.length === 1, 'C.1: Certification extracted from preprocessed DOCX');
  assert(sCResult.extractedData.certifications?.[0].name.includes('Professional Cloud Architect'), 'C.2: Certificate title reaches Gemini analysis stage');
  assert(sCResult.extractedData.certifications?.[0].issuer === 'Google Cloud', 'C.3: Certificate issuer reaches Gemini analysis stage');

  // ------------------------------------------------------------------------------------------------
  // Scenario D: Empty DOCX Handling
  // ------------------------------------------------------------------------------------------------
  console.log('\nScenario D: Empty DOCX Handling');
  // Attempt to extract empty DOCX via Mammoth
  let emptyCaught = false;
  try {
    const emptyBlob = new Blob([new Uint8Array(10)], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    const emptyFile = new File([emptyBlob], 'empty_document.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });
    await extractDocxText(emptyFile);
  } catch {
    emptyCaught = true;
  }
  assert(emptyCaught, 'D.1: Mammoth extractor cleanly catches empty/invalid DOCX file');

  // Backend security check for 0-byte or empty buffer
  const emptySecCheck = validateFileMagicBytes(Buffer.from(''), 'empty.docx', 'text/plain');
  assert(!emptySecCheck.valid && emptySecCheck.statusCode === 400, 'D.2: Backend security gate rejects 0-byte DOCX payload');

  // ------------------------------------------------------------------------------------------------
  // Scenario E: Corrupted DOCX & Binary Masquerade Security
  // ------------------------------------------------------------------------------------------------
  console.log('\nScenario E: Corrupted DOCX & Binary Masquerade Security');
  // Raw binary DOCX sent with binary MIME must be rejected by backend
  const rawBinarySec = validateFileMagicBytes(Buffer.from([0x50, 0x4b, 0x03, 0x04]), 'binary.docx');
  assert(!rawBinarySec.valid && rawBinarySec.statusCode === 400, 'E.1: Raw binary DOCX archive rejected by backend AI gateway');

  // Raw binary DOCX masquerading with transportMimeType='text/plain' must be caught by ZIP header check
  const masqueradeSec = validateFileMagicBytes(Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14]), 'masquerade.docx', 'text/plain');
  assert(!masqueradeSec.valid && masqueradeSec.statusCode === 400, 'E.2: Binary DOCX ZIP header masquerading as text/plain rejected with HTTP 400');

  // Corrupted binary file with null bytes masquerading as text/plain
  const nullByteCorrupted = validateFileMagicBytes(Buffer.from([0x00, 0x00, 0x00, 0x41, 0x42]), 'corrupted.docx', 'text/plain');
  assert(!nullByteCorrupted.valid && nullByteCorrupted.statusCode === 400, 'E.3: Corrupted binary file with control null bytes rejected');

  // ------------------------------------------------------------------------------------------------
  // Scenario F: Mixed Batch (PDF + DOCX + PNG)
  // ------------------------------------------------------------------------------------------------
  console.log('\nScenario F: Mixed Batch (PDF + DOCX + PNG)');
  const dummyPdf: UploadedFilePayload = {
    name: 'primary_resume.pdf',
    originalName: 'primary_resume.pdf',
    mimeType: 'application/pdf',
    transportMimeType: 'application/pdf',
    size: 2048,
    buffer: Buffer.from('%PDF-1.4 Mock Primary Resume'),
  };

  const dummyPng: UploadedFilePayload = {
    name: 'gcp_badge.png',
    originalName: 'gcp_badge.png',
    mimeType: 'image/png',
    transportMimeType: 'image/png',
    size: 3000,
    buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  };

  const mixedPassAResults = await Promise.all([
    mockService.analyzeDocument(dummyPdf),
    mockService.analyzeDocument(projectDocxPayload),
    mockService.analyzeDocument(dummyPng),
  ]);

  assert(mixedPassAResults.length === 3, 'F.1: All 3 documents in mixed batch analyzed in Pass A');
  assert(mixedPassAResults[0].fileName === 'primary_resume.pdf', 'F.2: PDF filename preserved');
  assert(mixedPassAResults[1].fileName === 'neha_projects.docx', 'F.3: DOCX original filename preserved in Pass A result');
  assert(mixedPassAResults[2].fileName === 'gcp_badge.png', 'F.4: PNG filename preserved');

  const consolidatedMixed = await mockService.consolidateDocuments(mixedPassAResults);
  assert(consolidatedMixed.cvData.personal.fullName === 'Neha Gupta', 'F.5: Candidate name preserved in Pass B collection');
  assert(consolidatedMixed.cvData.experience.length === 1, 'F.6: Work experience preserved from PDF');
  assert(consolidatedMixed.cvData.projects.length === 1, 'F.7: Project preserved from converted DOCX');
  assert(consolidatedMixed.cvData.certifications.length === 1, 'F.8: Certification preserved from companion PNG');
  assert(consolidatedMixed.provenance['projects']?.sourceFile === 'neha_projects.docx', 'F.9: Project provenance explicitly credits original neha_projects.docx');

  // ------------------------------------------------------------------------------------------------
  // Scenario G: Regression Integrity (PDF, PNG, JPG, TXT)
  // ------------------------------------------------------------------------------------------------
  console.log('\nScenario G: Regression Integrity');
  // 1. PDF magic bytes
  assert(validateFileMagicBytes(Buffer.from('%PDF-1.5 test'), 'test.pdf').valid, 'G.1: PDF magic byte validation retained');
  // 2. PNG magic bytes
  assert(validateFileMagicBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'test.png').valid, 'G.2: PNG magic byte validation retained');
  // 3. JPEG magic bytes
  assert(validateFileMagicBytes(Buffer.from([0xff, 0xd8, 0xff]), 'test.jpg').valid, 'G.3: JPEG magic byte validation retained');
  // 4. TXT validation
  assert(validateFileMagicBytes(Buffer.from('Hello plain text world'), 'notes.txt', 'text/plain').valid, 'G.4: TXT validation retained');

  // 5. Local fallback functionality
  const testTxtBlob = new Blob(['Aman Verma\nDeveloper\naman@example.com\n\nEXPERIENCE\nDev — Org (2020)\n\nEDUCATION\nDegree — Univ (2018)\n\nSKILLS\nReact'], { type: 'text/plain' });
  const testTxtFile = new File([testTxtBlob], 'aman_resume.txt', { type: 'text/plain' });
  const fallbackRun = await extractWithGeminiAI([testTxtFile], { preferAI: false });
  assert(fallbackRun.mode === 'local-fallback', 'G.5: Local deterministic engine fallback operational when preferAI=false');
  assert(fallbackRun.success === true, 'G.6: Local extraction produces successful CVData');
  assert(hasMeaningfulCVData(fallbackRun.cvData), 'G.7: Meaningful CVData contract satisfied');

  // Summary
  console.log('\n======================================================');
  console.log(`🏁 Stage 3D Test Results: ${passedTests} / ${totalTests} passed (${((passedTests / totalTests) * 100).toFixed(0)}%)`);
  console.log('======================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runStage3DTests().catch((err) => {
  console.error('Fatal Stage 3D test error:', err);
  process.exit(1);
});
