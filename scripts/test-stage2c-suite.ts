/**
 * CVForge Extraction Engine — Stage 2C Comprehensive Regression Suite
 * Covers all Stage 2C requirements:
 * 1. Candidate Name Detection (Never use location, role, or generic heading; correctly detect Aarav Mehta; handle missing names)
 * 2. Email Extraction Resilience (OCR spaces, dots, symbol confusion @ <-> © / (a))
 * 3. Mixed PDF Page Extraction (Page-by-page sufficiency, page order preservation)
 * 4. Multi-Document Consolidation (Companion DOCX projects, certifications, volunteering preserved)
 * 5. Text Cleanup & Formatting (No empty company (), project title vs description separation, bullet normalization, structured volunteering)
 * 6. Duplicate Location Prevention (Strict separation of fullName vs location)
 * 7. Extraction & Consolidation Diagnostics (Non-PII tracking across stages)
 */

import {
  parseDocumentText,
  isLocationCandidate,
  isRoleCandidate,
  isPlausibleCandidateName,
  extractEmailFromText,
} from '../src/utils/importers/deterministicParser.ts';
import { consolidateImportResults } from '../src/utils/importers/consolidator.ts';
import { cleanBullet } from '../src/utils/importers/textSanitizer.ts';
import { isPageTextSufficient } from '../src/utils/importers/extractors/pdfExtractor.ts';
import type { ExtractedDocument } from '../src/utils/importers/types.ts';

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

async function runStage2CTests() {
  console.log('\n======================================================');
  console.log('🧪 CVForge Extraction Engine — Stage 2C Regression Suite');
  console.log('======================================================\n');

  // ------------------------------------------------------------------------------------------------
  // REQUIREMENT 1: Candidate Name Detection & Location Disambiguation
  // ------------------------------------------------------------------------------------------------
  console.log('Requirement 1: Candidate Name Detection & Location Disambiguation');

  // Test 1.1: Location candidate recognition
  assert(isLocationCandidate('Jaipur, Rajasthan'), 'Location check: "Jaipur, Rajasthan" recognized as location');
  assert(isLocationCandidate('Bengaluru, Karnataka'), 'Location check: "Bengaluru, Karnataka" recognized as location');
  assert(isLocationCandidate('Seattle, WA'), 'Location check: "Seattle, WA" recognized as location');
  assert(isLocationCandidate('New Delhi, India'), 'Location check: "New Delhi, India" recognized as location');
  assert(isLocationCandidate('123 Tech Park, Sector 5'), 'Location check: Address indicator recognized');
  assert(!isLocationCandidate('Aarav Mehta'), 'Location check: "Aarav Mehta" is NOT a location');
  assert(!isLocationCandidate('Riya Sharma'), 'Location check: "Riya Sharma" is NOT a location');

  // Test 1.2: Role candidate recognition
  assert(isRoleCandidate('Software Engineer'), 'Role check: "Software Engineer" recognized as role');
  assert(isRoleCandidate('Full Stack Developer'), 'Role check: "Full Stack Developer" recognized as role');
  assert(isRoleCandidate('Lead Product Designer'), 'Role check: "Lead Product Designer" recognized as role');
  assert(!isRoleCandidate('Aarav Mehta'), 'Role check: "Aarav Mehta" is NOT a role');

  // Test 1.3: Candidate name plausibility
  assert(isPlausibleCandidateName('Aarav Mehta'), 'Name check: "Aarav Mehta" is a plausible candidate name');
  assert(isPlausibleCandidateName('Riya Sharma'), 'Name check: "Riya Sharma" is a plausible candidate name');
  assert(!isPlausibleCandidateName('Jaipur, Rajasthan'), 'Name check: "Jaipur, Rajasthan" is rejected as candidate name');
  assert(!isPlausibleCandidateName('Software Engineer'), 'Name check: "Software Engineer" is rejected as candidate name');
  assert(!isPlausibleCandidateName('Resume / CV'), 'Name check: Generic heading is rejected as candidate name');
  assert(!isPlausibleCandidateName('Northstar Digital Labs'), 'Name check: Company/institution is rejected as candidate name');

  // Test 1.4: Scanned PDF / OCR text with location preceding name or in header
  const sampleOcrTextWithLocation = `
Jaipur, Rajasthan
aarav.mehta @ example.test
+91 98765 43210
Aarav Mehta
Software Engineer

PROFESSIONAL SUMMARY
Experienced full-stack developer with expertise in React and Node.js.

WORK EXPERIENCE
Software Engineer — Northstar Digital Labs (2021 — Present)
• Built real-time analytics dashboard reducing query latency by 40%.
• Collaborated with cross-functional teams to deliver cloud features.

EDUCATION
B.Tech in Computer Science — Rajasthan Technical University — 2017 to 2021

SKILLS
TypeScript, React, Node.js, PostgreSQL, Docker
`;

  const docWithLocationHeader: ExtractedDocument = {
    rawText: sampleOcrTextWithLocation.trim(),
    format: 'pdf',
    fileName: 'scanned_resume_jaipur.pdf',
    fileSize: 45000,
    extractionMethod: 'ocr-pdf',
    ocrConfidence: 91,
    ocrPages: [1],
  };

  const parsedOcrResult = parseDocumentText(docWithLocationHeader);
  assert(parsedOcrResult.success, 'Parser succeeds on OCR document with location in header');
  assert(
    parsedOcrResult.cvData?.personal?.fullName === 'Aarav Mehta',
    `Candidate name is correctly "Aarav Mehta" (was: "${parsedOcrResult.cvData?.personal?.fullName}")`
  );
  assert(
    parsedOcrResult.cvData?.personal?.fullName !== 'Jaipur, Rajasthan',
    'Candidate name is strictly NOT "Jaipur, Rajasthan"'
  );
  assert(
    parsedOcrResult.cvData?.personal?.location === 'Jaipur, Rajasthan',
    `Location is correctly captured as "Jaipur, Rajasthan" (was: "${parsedOcrResult.cvData?.personal?.location}")`
  );

  // Test 1.5: Missing candidate name preserved cleanly without placeholder or location fallback
  const sampleTextWithoutName = `
Jaipur, Rajasthan
aarav.mehta@example.test
+91 98765 43210

WORK EXPERIENCE
Developer — Tech Corp — 2022 to Present
• Developed web applications.

SKILLS
Python, JavaScript, SQL
`;

  const docWithoutName: ExtractedDocument = {
    rawText: sampleTextWithoutName.trim(),
    format: 'pdf',
    fileName: 'resume_without_name.pdf',
    fileSize: 25000,
  };

  const parsedNoNameResult = parseDocumentText(docWithoutName);
  assert(parsedNoNameResult.success, 'Parser succeeds on document without candidate name');
  assert(
    parsedNoNameResult.cvData?.personal?.fullName === '',
    `Missing name is left as empty string without inventing placeholders (was: "${parsedNoNameResult.cvData?.personal?.fullName}")`
  );
  assert(
    parsedNoNameResult.cvData?.personal?.location === 'Jaipur, Rajasthan',
    'Location is preserved in personal.location when name is missing'
  );
  assert(
    parsedNoNameResult.warnings.some((w) => w.field === 'fullName'),
    'Warning emitted when candidate name could not be reliably identified'
  );

  // ------------------------------------------------------------------------------------------------
  // REQUIREMENT 2: Resilient Email Extraction from Scanned PDFs & OCR
  // ------------------------------------------------------------------------------------------------
  console.log('\nRequirement 2: Resilient Email Extraction from Scanned PDFs');

  assert(
    extractEmailFromText('Contact: aarav.mehta@example.test') === 'aarav.mehta@example.test',
    'Email extraction: Standard email recognized'
  );
  assert(
    extractEmailFromText('Email: aarav.mehta @ example.test') === 'aarav.mehta@example.test',
    'Email extraction: Intra-email spaces around @ normalized'
  );
  assert(
    extractEmailFromText('Contact: aarav . mehta @ example . com') === 'aarav.mehta@example.com',
    'Email extraction: Intra-email spaces around dots and @ normalized'
  );
  assert(
    extractEmailFromText('Reach me at aarav.mehta©example.test for inquiries') === 'aarav.mehta@example.test',
    'Email extraction: OCR copyright symbol © substitution recognized'
  );
  assert(
    extractEmailFromText('Email: aarav.mehta(a)example.test') === 'aarav.mehta@example.test',
    'Email extraction: OCR (a) substitution recognized'
  );

  // ------------------------------------------------------------------------------------------------
  // REQUIREMENT 3: Mixed PDF Page Extraction & Sufficiency
  // ------------------------------------------------------------------------------------------------
  console.log('\nRequirement 3: Mixed PDF Page Extraction & Sufficiency');

  // Test 3.1: Sufficient page (selectable text)
  const fullPageItems = [
    { str: 'Aarav Mehta', x: 50, y: 700, width: 100, height: 14 },
    { str: 'Software Engineer', x: 50, y: 680, width: 120, height: 11 },
    { str: 'WORK EXPERIENCE', x: 50, y: 640, width: 150, height: 12 },
    { str: 'Software Engineer at Northstar Digital Labs from 2021 to Present', x: 50, y: 610, width: 350, height: 10 },
    { str: 'Built analytics pipeline processing high volume events daily', x: 50, y: 580, width: 320, height: 10 },
    { str: 'EDUCATION', x: 50, y: 500, width: 100, height: 12 },
    { str: 'Bachelor of Technology in Computer Science', x: 50, y: 470, width: 280, height: 10 },
  ];
  const fullPageText = fullPageItems.map((i) => i.str).join('\n');
  assert(isPageTextSufficient(fullPageItems, fullPageText), 'Page sufficiency: Full page text classified as sufficient (native PDF extraction)');

  // Test 3.2: Sparse header-only page (scanned body on page 2)
  const sparseHeaderItems = [
    { str: 'Aarav Mehta - Page 2', x: 50, y: 750, width: 100, height: 9 },
    { str: 'Confidential Document', x: 350, y: 750, width: 100, height: 9 },
    { str: 'Resume Continuation', x: 200, y: 745, width: 90, height: 9 },
  ];
  const sparseHeaderText = sparseHeaderItems.map((i) => i.str).join('\n');
  assert(!isPageTextSufficient(sparseHeaderItems, sparseHeaderText), 'Page sufficiency: Sparse header-only page correctly classified as insufficient -> triggers OCR');

  // ------------------------------------------------------------------------------------------------
  // REQUIREMENT 4: Multi-Document Consolidation (Companion DOCX Projects, Certifications, Volunteering)
  // ------------------------------------------------------------------------------------------------
  console.log('\nRequirement 4: Multi-Document Consolidation');

  // Primary Document: Selectable PDF / Image
  const primaryDocText = `
Aarav Mehta
Software Engineer
Jaipur, Rajasthan
aarav.mehta@example.test
+91 98765 43210

PROFESSIONAL SUMMARY
Full-stack software engineer with 4+ years building responsive web platforms.

WORK EXPERIENCE
Software Engineer — Northstar Digital Labs (2021 — Present)
• Built scalable REST APIs and microservices.
• Improved frontend loading speeds by 35%.

EDUCATION
B.Tech Computer Science — Rajasthan Technical University — 2017 to 2021

SKILLS
TypeScript, React, Node.js, Express, PostgreSQL
`;

  const primaryResult = parseDocumentText({
    rawText: primaryDocText.trim(),
    format: 'pdf',
    fileName: 'Aarav_Mehta_Primary.pdf',
    fileSize: 52000,
  });

  // Companion Document: DOCX with Projects, Certifications, and Volunteering
  const companionDocText = `
Customer Feedback Explorer
Python, PostgreSQL
Interactive web dashboard analyzing customer sentiment and feedback patterns.
• Implemented NLP classification pipeline with Python and scikit-learn.
• Visualized trend analytics for 50k monthly active users.

CERTIFICATIONS
Introduction to Agile Delivery – Example Learning Academy – 2024

VOLUNTEERING
Volunteer Mentor – Tech Outreach India – 2022 to 2023
Assisted high-school students with basic programming and web development concepts.
`;

  const companionResult = parseDocumentText({
    rawText: companionDocText.trim(),
    format: 'docx',
    fileName: 'Aarav_Mehta_Companion.docx',
    fileSize: 34000,
  });

  assert(primaryResult.success, 'Primary document parsed successfully');
  assert(companionResult.success, 'Companion DOCX parsed successfully');
  assert(companionResult.cvData?.projects?.length === 1, `Companion DOCX projects detected: ${companionResult.cvData?.projects?.length}`);
  assert(companionResult.cvData?.certifications?.length === 1, `Companion DOCX certifications detected: ${companionResult.cvData?.certifications?.length}`);
  assert(companionResult.cvData?.customSections?.length === 1, `Companion DOCX volunteering detected: ${companionResult.cvData?.customSections?.length}`);

  // Consolidate both documents
  const consolidated = consolidateImportResults([primaryResult, companionResult]);
  const cData = consolidated.cvData;

  assert(cData.personal.fullName === 'Aarav Mehta', `Consolidated name preserved: "${cData.personal.fullName}"`);
  assert(cData.personal.location === 'Jaipur, Rajasthan', `Consolidated location preserved: "${cData.personal.location}"`);
  assert(cData.experience.length === 1, `Consolidated experience retained: ${cData.experience.length}`);

  // Verify Project from Companion DOCX was merged
  const foundProject = cData.projects.find((p) => p.title.toLowerCase().includes('customer feedback explorer'));
  assert(Boolean(foundProject), 'Consolidation preserved "Customer Feedback Explorer" project from companion DOCX');
  assert(
    Boolean(foundProject && foundProject.highlights && foundProject.highlights.length > 0),
    'Project highlights from companion DOCX preserved'
  );

  // Verify Certification from Companion DOCX was merged
  const foundCert = cData.certifications.find((c) => c.name.toLowerCase().includes('introduction to agile delivery'));
  assert(Boolean(foundCert), 'Consolidation preserved "Introduction to Agile Delivery" certification from companion DOCX');
  assert(
    Boolean(foundCert && foundCert.issuer.toLowerCase().includes('example learning academy')),
    `Certification issuer extracted: "${foundCert?.issuer}"`
  );

  // Verify Volunteering from Companion DOCX was merged into customSections
  const foundVolunteeringSec = cData.customSections.find((cs) => cs.sectionTitle.toLowerCase().includes('volunteering'));
  assert(Boolean(foundVolunteeringSec), 'Consolidation preserved Volunteering section from companion DOCX');
  assert(
    Boolean(foundVolunteeringSec && foundVolunteeringSec.items.length > 0),
    'Volunteering item preserved with structured content'
  );

  // ------------------------------------------------------------------------------------------------
  // REQUIREMENT 5: Text Cleanup & Formatting
  // ------------------------------------------------------------------------------------------------
  console.log('\nRequirement 5: Text Cleanup & Formatting');

  // Test 5.1: Empty parentheses removal in Company names
  assert(
    primaryResult.cvData?.experience[0].company === 'Northstar Digital Labs',
    `Company name has empty parentheses stripped: "${primaryResult.cvData?.experience[0].company}" (NOT "Northstar Digital Labs ()")`
  );

  // Test 5.2: Project title vs description boundary separation (prevents entire description from bolding)
  const projectWithColonText = `
PROJECTS
Inventory Insights: Built an automated dashboard using React and Node.js to track real-time inventory.
• Integrated barcode scanning API.
`;

  const parsedProjectWithColon = parseDocumentText({
    rawText: projectWithColonText.trim(),
    format: 'txt',
    fileName: 'projects.txt',
    fileSize: 1000,
  });

  const parsedProj = parsedProjectWithColon.cvData?.projects[0];
  assert(
    parsedProj?.title === 'Inventory Insights',
    `Project title is cleanly separated: "${parsedProj?.title}" (NOT the entire descriptive sentence)`
  );
  assert(
    Boolean(parsedProj?.description && parsedProj.description.includes('Built an automated dashboard')),
    'Project description contains the narrative description without bolding the title'
  );

  // Test 5.3: Bullet normalization
  assert(cleanBullet('+ Implemented feature') === 'Implemented feature', 'Bullet clean: "+" stripped');
  assert(cleanBullet('• Refactored API') === 'Refactored API', 'Bullet clean: "•" stripped');
  assert(cleanBullet('✓ Verified unit tests') === 'Verified unit tests', 'Bullet clean: "✓" stripped');
  assert(cleanBullet('▸ Deployed to AWS') === 'Deployed to AWS', 'Bullet clean: "▸" stripped');

  // ------------------------------------------------------------------------------------------------
  // REQUIREMENT 6: Duplicate Location Prevention
  // ------------------------------------------------------------------------------------------------
  console.log('\nRequirement 6: Duplicate Location Prevention');

  assert(
    cData.personal.fullName !== cData.personal.location,
    `Candidate name ("${cData.personal.fullName}") is distinct from location ("${cData.personal.location}")`
  );
  assert(
    !cData.personal.fullName.includes('Rajasthan'),
    'Candidate name does not contain location fragment'
  );

  // ------------------------------------------------------------------------------------------------
  // REQUIREMENT 7: Extraction & Consolidation Diagnostics
  // ------------------------------------------------------------------------------------------------
  console.log('\nRequirement 7: Extraction & Consolidation Diagnostics');
  assert(consolidated.sourceFiles.length === 2, 'Consolidation tracks source file count without PII');
  assert(consolidated.sourceFiles.includes('Aarav_Mehta_Primary.pdf'), 'Source file 1 tracked');
  assert(consolidated.sourceFiles.includes('Aarav_Mehta_Companion.docx'), 'Source file 2 tracked');

  // ------------------------------------------------------------------------------------------------
  // SUMMARY
  // ------------------------------------------------------------------------------------------------
  console.log('\n======================================================');
  console.log(`🏁 Stage 2C Test Results: ${passedTests} / ${totalTests} passed (${Math.round((passedTests / totalTests) * 100)}%)`);
  console.log('======================================================\n');

  if (passedTests !== totalTests) {
    process.exit(1);
  }
}

runStage2CTests().catch((err) => {
  console.error('Fatal error running Stage 2C tests:', err);
  process.exit(1);
});
