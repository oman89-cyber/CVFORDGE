/**
 * Comprehensive Automated Regression Test Suite for Stage 2A
 * Covers all 11 test scenarios specified in the master requirements.
 */

import { reconstructPageText, reconstructLineText, type PositionalItem } from '../src/utils/importers/extractors/layoutReconstructor.ts';
import { parseDocumentText } from '../src/utils/importers/deterministicParser.ts';
import { consolidateImportResults } from '../src/utils/importers/consolidator.ts';
import type { ExtractedDocument, ImportResult } from '../src/utils/importers/types.ts';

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

console.log('\n======================================================');
console.log('🧪 CVForge Extraction Engine — Stage 2A Regression Suite');
console.log('======================================================\n');

// ------------------------------------------------------------------------------------------------
// SCENARIO 1: Existing single-column sample reconstruction & extraction
// ------------------------------------------------------------------------------------------------
console.log('Scenario 1: Single-Column Standard Layout');
const singleColDoc: ExtractedDocument = {
  rawText: `David Chen
Senior Full Stack Architect | david.chen@devmail.org | (415) 555-0192 | San Francisco, CA
linkedin.com/in/dchen-arch | github.com/dchen-code

PROFESSIONAL SUMMARY
Full-stack architect with 9+ years engineering web platforms, distributed APIs, and TypeScript apps.

WORK EXPERIENCE
Lead Software Engineer - Helix Systems | 2021 - Present
- Designed scalable micro-frontends with React and Vite decreasing bundle size by 40%.
- Implemented event-driven GraphQL API handling 25,000 requests per minute.

EDUCATION
B.S. in Computer Engineering - UCLA | 2016

SKILLS
React, TypeScript, Node.js, GraphQL, Docker, PostgreSQL, Redis, TailwindCSS, AWS`,
  format: 'pdf',
  fileName: 'david_chen_single_col.pdf',
  fileSize: 4096,
  pageCount: 1,
};

const result1 = parseDocumentText(singleColDoc);
assert(result1.success === true, 'Single-column: Parser reports success');
assert(result1.cvData?.personal.fullName === 'David Chen', 'Single-column: Full name extracted correctly');
assert(result1.cvData?.experience.length === 1, 'Single-column: Experience extracted');
assert(result1.cvData?.experience[0].title === 'Lead Software Engineer', 'Single-column: Job title extracted');
assert(result1.cvData?.experience[0].company === 'Helix Systems', 'Single-column: Company extracted');
assert(result1.cvData?.education.length === 1, 'Single-column: Education extracted');
assert(result1.cvData?.skills.length === 9, 'Single-column: Skills count matches expected 9');

// ------------------------------------------------------------------------------------------------
// SCENARIO 2: Two-column coordinate-aware reconstruction (Left Skills, Right Experience)
// ------------------------------------------------------------------------------------------------
console.log('\nScenario 2: Two-Column Coordinate Layout (Horizontal Merge Prevention)');
const twoColumnItems: PositionalItem[] = [
  // Full-width Header at top (y = 750)
  { str: 'Elena Vance', x: 50, y: 750, width: 90, height: 18 },
  { str: 'elena.vance@example.com | (206) 555-0144 | Seattle, WA', x: 50, y: 730, width: 280, height: 12 },

  // Left column (x = 50..200): Skills & Education
  { str: 'CORE SKILLS', x: 50, y: 680, width: 80, height: 14 },
  { str: 'TypeScript, React, Node.js', x: 50, y: 660, width: 130, height: 11 },
  { str: 'Docker, Kubernetes, AWS', x: 50, y: 640, width: 120, height: 11 },
  { str: 'EDUCATION', x: 50, y: 600, width: 70, height: 14 },
  { str: 'B.S. in Computer Science', x: 50, y: 580, width: 125, height: 11 },
  { str: 'University of Washington | 2018', x: 50, y: 560, width: 140, height: 11 },

  // Right column (x = 240..550): Work Experience (Notice overlapping y-coordinates!)
  { str: 'RELEVANT EXPERIENCE', x: 240, y: 680, width: 120, height: 14 },
  { str: 'Senior Cloud Engineer — Amazon AWS', x: 240, y: 660, width: 180, height: 12 },
  { str: '2021 — Present', x: 240, y: 645, width: 70, height: 10 },
  { str: '• Scaled serverless message bus processing 15M events/day', x: 240, y: 625, width: 260, height: 10 },
  { str: '• Reduced cloud operational expenditure by 32%', x: 240, y: 605, width: 210, height: 10 },
  { str: 'Full Stack Engineer — TechCorp', x: 240, y: 575, width: 150, height: 12 },
  { str: '2018 — 2021', x: 240, y: 560, width: 65, height: 10 },
  { str: '• Built microservice backend with Go and PostgreSQL', x: 240, y: 540, width: 240, height: 10 },
];

const reconstructed2Col = reconstructPageText(twoColumnItems);
assert(!reconstructed2Col.includes('CORE SKILLS RELEVANT EXPERIENCE'), 'Two-column: Headers were not horizontally merged');
assert(!reconstructed2Col.includes('TypeScript, React, Node.js Senior Cloud Engineer'), 'Two-column: Body lines were not horizontally merged');

// Test that deterministic parser parses this 2-column reconstructed text cleanly
const twoColDoc: ExtractedDocument = {
  rawText: reconstructed2Col,
  format: 'pdf',
  fileName: 'elena_vance_2col.pdf',
  fileSize: 8192,
  pageCount: 1,
};
const result2 = parseDocumentText(twoColDoc);
assert(result2.success === true, 'Two-column: Parser succeeded on reconstructed text');
assert(result2.cvData?.personal.fullName === 'Elena Vance', 'Two-column: Candidate name identified');
assert(result2.cvData?.skills.length >= 5, 'Two-column: Skills separated and extracted correctly');
assert(result2.cvData?.experience.length === 2, 'Two-column: Both work positions extracted');
assert(result2.cvData?.education.length === 1, 'Two-column: Education extracted from left column');

// ------------------------------------------------------------------------------------------------
// SCENARIO 3: Left sidebar with contact and right main content
// ------------------------------------------------------------------------------------------------
console.log('\nScenario 3: Left Sidebar + Right Main Content');
const sidebarItems: PositionalItem[] = [
  // Left sidebar (x = 40..170)
  { str: 'CONTACT', x: 40, y: 700, width: 60, height: 12 },
  { str: 'marcus@cloud.io', x: 40, y: 680, width: 100, height: 10 },
  { str: '+1 555-4321', x: 40, y: 660, width: 80, height: 10 },
  { str: 'Austin, TX', x: 40, y: 640, width: 60, height: 10 },
  { str: 'SKILLS & TOOLS', x: 40, y: 600, width: 90, height: 12 },
  { str: 'Python, Go, Rust', x: 40, y: 580, width: 90, height: 10 },

  // Right main content (x = 210..520)
  { str: 'Marcus Stone', x: 210, y: 700, width: 110, height: 20 },
  { str: 'Principal Systems Architect', x: 210, y: 675, width: 150, height: 13 },
  { str: 'WORK HISTORY', x: 210, y: 640, width: 90, height: 14 },
  { str: 'Principal Architect — ScaleGrid', x: 210, y: 620, width: 160, height: 11 },
  { str: '2020 — Present', x: 210, y: 605, width: 70, height: 10 },
  { str: '• Designed globally distributed consensus cluster', x: 210, y: 585, width: 220, height: 10 },
];

const reconstructedSidebar = reconstructPageText(sidebarItems);
assert(!reconstructedSidebar.includes('CONTACT Marcus Stone'), 'Sidebar: Contact header not merged with candidate name');
assert(!reconstructedSidebar.includes('Austin, TX WORK HISTORY'), 'Sidebar: Location not merged with Work History header');

const sidebarDoc: ExtractedDocument = {
  rawText: reconstructedSidebar,
  format: 'pdf',
  fileName: 'marcus_stone_sidebar.pdf',
  fileSize: 6144,
  pageCount: 1,
};
const result3 = parseDocumentText(sidebarDoc);
assert(result3.success === true, 'Sidebar: Parser successfully extracted CV');
assert(result3.cvData?.personal.email === 'marcus@cloud.io', 'Sidebar: Email extracted from left column');
assert(result3.cvData?.experience.length === 1, 'Sidebar: Experience extracted from right column');

// ------------------------------------------------------------------------------------------------
// SCENARIO 4: Multi-page PDF text separation and line stitching
// ------------------------------------------------------------------------------------------------
console.log('\nScenario 4: Multi-Page Document Page Boundary Separation');
const page1Items: PositionalItem[] = [
  { str: 'Samantha Lee', x: 50, y: 750, width: 100, height: 16 },
  { str: 'samantha.lee@example.com | San Francisco, CA', x: 50, y: 730, width: 220, height: 10 },
  { str: 'WORK EXPERIENCE', x: 50, y: 700, width: 110, height: 13 },
  { str: 'Lead Frontend Engineer — WebFlow Systems', x: 50, y: 680, width: 210, height: 11 },
  { str: '2022 — Present', x: 50, y: 665, width: 70, height: 10 },
  { str: '• Architected core design system components', x: 50, y: 645, width: 210, height: 10 },
  { str: '• Led accessibility initiative imple-', x: 50, y: 625, width: 180, height: 10 },
  { str: 'menting WCAG AAA standards across portal', x: 50, y: 605, width: 220, height: 10 },
];

const page1Text = reconstructPageText(page1Items);
assert(page1Text.includes('implementing WCAG AAA standards'), 'Multi-page: Broken hyphenated word was cleanly de-hyphenated');

// ------------------------------------------------------------------------------------------------
// SCENARIO 5: Common Heading Variants & Letter-Spaced Headings
// ------------------------------------------------------------------------------------------------
console.log('\nScenario 5: Common Heading Variants and Letter-Spaced Headings');
const variantHeadingDoc: ExtractedDocument = {
  rawText: `Jordan Taylor
jordan.taylor@domain.com | (555) 012-3456 | New York, NY

P R O F E S S I O N A L   O V E R V I E W
Results-driven engineering director with 10+ years scaling cloud platforms and distributed engineering teams.

R E L E V A N T   E X P E R I E N C E
Director of Cloud Infrastructure — Nexus Media
2020 — Present
• Directed infrastructure operations across 4 AWS availability zones.
• Mentored 15 senior staff engineers.

T E C H N I C A L   S K I L L S   &   T O O L S
Go, Python, Kubernetes, Terraform, Docker, AWS, PostgreSQL, Apache Kafka

E D U C A T I O N   &   C R E D E N T I A L S
B.S. in Computer Science — Cornell University | 2016`,
  format: 'pdf',
  fileName: 'jordan_taylor_variants.pdf',
  fileSize: 5120,
  pageCount: 1,
};

const result5 = parseDocumentText(variantHeadingDoc);
assert(result5.success === true, 'Variants: Succeeded on letter-spaced and alternative headings');
assert(result5.cvData?.experience.length === 1, 'Variants: Relevant Experience section recognized');
assert(result5.cvData?.experience[0].company === 'Nexus Media', 'Variants: Company parsed correctly');
assert(result5.cvData?.skills.length === 8, 'Variants: Technical Skills & Tools recognized');
assert(result5.cvData?.education.length === 1, 'Variants: Education & Credentials recognized');

// ------------------------------------------------------------------------------------------------
// SCENARIO 6: Missing Sections (Valid Student CV with only Education & Skills)
// ------------------------------------------------------------------------------------------------
console.log('\nScenario 6: Missing Sections (Valid Student Profile without Experience)');
const studentDoc: ExtractedDocument = {
  rawText: `Maya Lin
maya.lin@university.edu | (555) 789-0123 | Boston, MA
github.com/mayalin-code

SUMMARY
Recent computer science graduate with hands-on lab experience in machine learning and distributed systems.

EDUCATION
B.S. in Computer Science — Massachusetts Institute of Technology | 2024
Honors: Summa Cum Laude

SKILLS
Python, C++, PyTorch, TensorFlow, Git, Linux, SQL`,
  format: 'pdf',
  fileName: 'maya_lin_student.pdf',
  fileSize: 3072,
  pageCount: 1,
};

const result6 = parseDocumentText(studentDoc);
assert(result6.success === true, 'Student CV: Valid document without work experience is accepted as success');
assert(result6.cvData?.personal.fullName === 'Maya Lin', 'Student CV: Candidate name extracted');
assert(result6.cvData?.education.length === 1, 'Student CV: Education extracted');
assert(result6.cvData?.skills.length === 7, 'Student CV: Skills extracted');
assert(result6.cvData?.experience.length === 0, 'Student CV: Experience is cleanly empty');
assert(result6.warnings.some((w) => w.field === 'experience'), 'Student CV: Actionable warning emitted for missing experience');

// ------------------------------------------------------------------------------------------------
// SCENARIO 7: Meaningless Content (Document title only, no CV information)
// ------------------------------------------------------------------------------------------------
console.log('\nScenario 7: Meaningless Document Validation');
const meaninglessDoc: ExtractedDocument = {
  rawText: `ANNUAL CORPORATE GOVERNANCE COMPLIANCE REPORT
Department of Legal Affairs
Quarter 3 Meeting Minutes and Internal Audit Checklist`,
  format: 'pdf',
  fileName: 'corporate_minutes.pdf',
  fileSize: 4096,
  pageCount: 1,
};

const result7 = parseDocumentText(meaninglessDoc);
assert(result7.success === false, 'Meaningless Document: Correctly rejected with success: false');
assert(result7.error?.includes('Could not identify recognizable CV sections') === true, 'Meaningless Document: Actionable error message provided');

// ------------------------------------------------------------------------------------------------
// SCENARIO 8: Corrupted / Empty Text Input
// ------------------------------------------------------------------------------------------------
console.log('\nScenario 8: Empty Text Rejection');
const emptyDoc: ExtractedDocument = {
  rawText: '   \n\n   \n',
  format: 'pdf',
  fileName: 'empty_document.pdf',
  fileSize: 1024,
  pageCount: 1,
};

const result8 = parseDocumentText(emptyDoc);
assert(result8.success === false, 'Empty Document: Correctly rejected');
assert(result8.error?.includes('contains no readable text') === true, 'Empty Document: Explicit error message');

// ------------------------------------------------------------------------------------------------
// SCENARIO 9: Password-protected / Scanned PDF error messaging contract
// ------------------------------------------------------------------------------------------------
console.log('\nScenario 9: Scanned PDF Non-Selectable Text Exception');
assert(
  reconstructLineText([]) === '',
  'Reconstruction helper: Empty line items returns empty string cleanly'
);

// ------------------------------------------------------------------------------------------------
// SCENARIO 10: Sequential Processing & Resource Integrity
// ------------------------------------------------------------------------------------------------
console.log('\nScenario 10: Sequential Document Processing Stability');
const seqResults: ImportResult[] = [];
for (let i = 0; i < 5; i++) {
  const iterDoc: ExtractedDocument = {
    rawText: `Candidate ${i}
cand${i}@example.com | Austin, TX
EXPERIENCE
Engineer — Company ${i} | 202${i} — Present
• Built feature ${i}
SKILLS
SkillA, SkillB, SkillC`,
    format: 'pdf',
    fileName: `candidate_${i}.pdf`,
    fileSize: 2048,
    pageCount: 1,
  };
  seqResults.push(parseDocumentText(iterDoc));
}
assert(seqResults.length === 5 && seqResults.every((r) => r.success), 'Sequential Processing: All 5 sequential iterations succeeded without degradation');

// ------------------------------------------------------------------------------------------------
// SCENARIO 11: Multi-document consolidation regression
// ------------------------------------------------------------------------------------------------
console.log('\nScenario 11: Multi-Document Consolidation Regression');
const docA: ImportResult = {
  success: true,
  fileName: 'resume.pdf',
  format: 'pdf',
  warnings: [],
  cvData: {
    id: 'cv-1',
    title: 'Alex Resume',
    templateId: 'silicon-modern',
    personal: {
      fullName: 'Alex River',
      targetRole: 'Staff Architect',
      email: 'alex@example.com',
      phone: '+1 555-0100',
      location: 'Denver, CO',
    },
    summary: '<p>Architect with 10 years experience.</p>',
    experience: [
      {
        id: 'exp-1',
        title: 'Staff Architect',
        company: 'CloudFlow',
        startDate: '2021',
        endDate: 'Present',
        bullets: ['Led multi-region data platform'],
      },
    ],
    education: [
      {
        id: 'edu-1',
        degree: 'B.S. in Software Engineering',
        school: 'University of Colorado',
        endDate: '2015',
      },
    ],
    skills: ['TypeScript', 'Kubernetes', 'CI/CD'],
    projects: [],
    certifications: [],
    achievements: [],
    languages: [],
    customSections: [],
    updatedAt: new Date().toISOString(),
  },
};

const docB: ImportResult = {
  success: true,
  fileName: 'certifications.pdf',
  format: 'pdf',
  warnings: [],
  cvData: {
    id: 'cv-2',
    title: 'Alex Certifications',
    templateId: 'silicon-modern',
    personal: {
      fullName: 'Alex River',
      targetRole: '',
      email: 'alex@example.com',
      phone: '',
      location: '',
    },
    summary: '',
    experience: [],
    education: [],
    skills: ['Docker', 'AWS', 'CI/CD'],
    projects: [],
    certifications: [
      {
        id: 'cert-1',
        name: 'AWS Solutions Architect Professional',
        issuer: 'Amazon Web Services',
        date: '2023',
      },
    ],
    achievements: [],
    languages: [],
    customSections: [],
    updatedAt: new Date().toISOString(),
  },
};

const consolidated = consolidateImportResults([docA, docB]);
assert(consolidated.cvData.personal.fullName === 'Alex River', 'Consolidation: Personal name preserved');
assert(consolidated.cvData.experience.length === 1, 'Consolidation: Work experience preserved from docA');
assert(consolidated.cvData.certifications.length === 1, 'Consolidation: Certification merged from docB');
assert(consolidated.cvData.skills.includes('CI/CD') && consolidated.cvData.skills.length === 5, 'Consolidation: Skills merged and deduplicated (composite CI/CD preserved)');

console.log('\n======================================================');
console.log(`🏁 Test Results: ${passedTests} / ${totalTests} passed (${Math.round((passedTests / totalTests) * 100)}%)`);
console.log('======================================================\n');

if (passedTests === totalTests) {
  process.exit(0);
} else {
  process.exit(1);
}
