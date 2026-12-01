import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizeCVData } from '../src/types/cv.ts';
import { parseDocumentText } from '../src/utils/importers/deterministicParser.ts';
import { consolidateImportResults } from '../src/utils/importers/consolidator.ts';
import { extractWithGeminiAI, hasMeaningfulCVData } from '../src/utils/ai/geminiClient.ts';
import { GeminiService, getAcademicTier } from '../functions/src/geminiService.ts';

const header = 'riya@example.test | +91 98765 43210 | Jaipur, Rajasthan';
const rawText = ['Riya Shah', header, 'SKILLS', 'Python, Git'].join('\n');
const service = new GeminiService();

test('local contact parsing keeps a complete number and isolates the city', () => {
  for (const text of [rawText, rawText.replaceAll(' | ', '')]) {
    const doc = parseDocumentText({ fileName: 'cv.txt', format: 'txt', rawText: text, fileSize: text.length });
    assert.equal(doc.cvData?.personal.email, 'riya@example.test');
    assert.equal(doc.cvData?.personal.phone, '+91 98765 43210');
    assert.equal(doc.cvData?.personal.location, 'Jaipur, Rajasthan');
  }
});

test('importing or reopening a sparse CV never borrows demo data', () => {
  const cv = normalizeCVData({ personal: { fullName: 'Riya Shah' }, summary: '' });
  assert.equal(cv.summary, '');
  assert.equal(cv.personal.phone, '');
  assert.equal(cv.personal.linkedin, undefined);
  assert.deepEqual(cv.experience, []);
  assert.deepEqual(normalizeCVData(JSON.parse(JSON.stringify(cv))), cv);
});

test('source checks remove invented summaries and hard-coded job achievements', () => {
  const doc = service.validateAndNormalizePassA('cv.txt', { documentType: 'resume',
    extractedData: { personal: { email: header, phone: '+91 98765', location: header }, summary: 'Experienced engineering leader.' }
  }, rawText + '\nNorthstar Digital Labs');
  assert.equal(doc.extractedData.personal?.location, 'Jaipur, Rajasthan');
  assert.equal(doc.extractedData.personal?.email, 'riya@example.test');
  assert.equal(doc.extractedData.personal?.phone, '+91 98765 43210');
  assert.equal(doc.extractedData.summary, '');
  assert.deepEqual(doc.extractedData.experience, []);
  const passB = service.validateAndNormalizePassB({ summary: 'Invented summary', personal: { phone: '123' } }, []);
  const final = service.reconcileAndPreserve(passB, [doc]);
  assert.equal(final.cvData.summary, '');
  assert.equal(final.cvData.personal.phone, '+91 98765 43210');
});

test('a verbatim summary survives both normalization stages', () => {
  const summary = 'Student building accessible interfaces.';
  const doc = service.validateAndNormalizePassA('cv.txt', { documentType: 'resume', extractedData: { summary } }, rawText + '\n' + summary);
  assert.equal(service.reconcileAndPreserve(service.validateAndNormalizePassB({}, []), [doc]).cvData.summary, summary);
});

test('standalone certificates can be reviewed without a contact header', () => {
  assert.ok(hasMeaningfulCVData(normalizeCVData({ certifications: [{ name: 'First Aid' }] })));
  assert.equal(hasMeaningfulCVData(normalizeCVData({})), false);
});

test('senior secondary school remains distinct from secondary school', () => {
  assert.equal(getAcademicTier('Senior Secondary School Certificate'), 'senior_secondary_12');
  assert.equal(getAcademicTier('Secondary School Certificate'), 'secondary_10');
});

test('a failed local import does not report success', async () => {
  const result = await extractWithGeminiAI([new File(['broken'], 'bad.json')], { preferAI: false });
  assert.equal(result.success, false);
  assert.equal(result.processedDocuments[0].status, 'error');
});

for (const ext of ['pdf', 'docx']) {
  test(`real ${ext} bytes produce the correct review and editor fields`, async () => {
    const name = `import-contact.${ext}`;
    const bytes = await readFile(new URL(`../tests/fixtures/${name}`, import.meta.url));
    const result = await extractWithGeminiAI([new File([bytes], name)], { preferAI: false });
    assert.equal(result.success, true, result.error);
    const cv = normalizeCVData(result.cvData);
    assert.equal(cv.personal.email, 'riya@example.test');
    assert.equal(cv.personal.phone, '+91 98765 43210');
    assert.equal(cv.personal.location, 'Jaipur, Rajasthan');
    assert.equal(cv.projects[0].title, 'Study Planner');
    assert.match(cv.projects[0].description || '', /revision planner for classmates/);
    assert.ok(cv.skills.includes('Python'));
    assert.equal(cv.summary, '');
  });
}

test('a grade omitted at source review cannot reappear in consolidation', () => {
  const doc = service.validateAndNormalizePassA('marks.pdf', {
    documentType: 'marksheet_12th',
    extractedData: { education: [{ degree: 'Class XII', school: 'Example School', endDate: '2024', honors: '91%' }] },
  }, 'Class XII | Example School | 2024 | Aggregate unreadable');
  const second = service.validateAndNormalizePassB({ education: [{ degree: 'Class XII', school: 'Example School', honors: '91%' }] }, []);
  const result = service.reconcileAndPreserve(second, [doc]);
  assert.equal(result.cvData.education[0].honors, '');
  assert.ok(result.warnings.some(w => w.message.includes('marksheet')));
});

test('a batch shares OCR on demand and reports the unreadable file separately', async () => {
  const png = await readFile(new URL('../tests/fixtures/import-contact.png', import.meta.url));
  const result = await extractWithGeminiAI([
    new File([png], 'sample.png', { type: 'image/png' }),
    new File(['broken'], 'bad.json'),
  ], { preferAI: false });
  assert.deepEqual(result.processedDocuments.map(d => d.status), ['success', 'error'], JSON.stringify(result.processedDocuments));
  assert.equal(result.success, true);
});

test('B.Tech and B.E. degrees are not swapped with university names', () => {
  const doc = parseDocumentText({
    fileName: 'edu.txt',
    format: 'txt',
    fileSize: 200,
    rawText: [
      'Priya Kulkarni',
      'priya@example.test | Pune, India',
      'EDUCATION',
      'B.E. in Information Technology - Pune Institute of Computer Technology | 2015 - 2019',
      'B.Tech in Computer Science - IIT Roorkee | 2016 - 2020',
    ].join('\n'),
  });
  assert.equal(doc.success, true);
  assert.equal(doc.cvData?.education[0].degree, 'B.E. in Information Technology');
  assert.equal(doc.cvData?.education[0].school, 'Pune Institute of Computer Technology');
  assert.equal(doc.cvData?.education[1].degree, 'B.Tech in Computer Science');
  assert.equal(doc.cvData?.education[1].school, 'IIT Roorkee');
});

test('standalone 10th, 12th marksheets and certificates consolidate cleanly with a CV', async () => {
  const cvText = [
    'Rohan Deshmukh',
    'Data Scientist',
    'rohan@example.test | +91 98333 44556 | Hyderabad, India',
    'SKILLS',
    'Python, PyTorch, SQL',
    'EDUCATION',
    'M.Tech in Data Science - IIIT Bangalore | 2018 - 2020',
  ].join('\n');
  const tenthText = [
    'COUNCIL FOR THE INDIAN SCHOOL CERTIFICATE EXAMINATIONS',
    'ICSE Class X Examination (Secondary School)',
    'Candidate Name: Rohan Deshmukh',
    'School: St. Xaviers High School, Nagpur',
    'Year of Passing: 2012',
    'Aggregate Percentage: 95.0%',
  ].join('\n');
  const twelfthText = [
    'INDIAN SCHOOL CERTIFICATE EXAMINATION (ISC)',
    'SENIOR SECONDARY EXAMINATION (CLASS XII - SCIENCE)',
    'Candidate Name: Rohan Deshmukh',
    'School: St. Xaviers Junior College, Nagpur',
    'Year of Passing: 2014',
    'Aggregate Percentage: 93.5%',
  ].join('\n');
  const certText = [
    'GOOGLE DEVELOPERS CERTIFICATION',
    'CERTIFICATE OF CREDENTIAL',
    'Candidate Name: Rohan Deshmukh',
    'TensorFlow Developer Certificate',
    'Issued by Google',
    'Year: 2023',
  ].join('\n');

  const result = await extractWithGeminiAI(
    [
      new File([cvText], 'cv.txt', { type: 'text/plain' }),
      new File([tenthText], '10th.txt', { type: 'text/plain' }),
      new File([twelfthText], '12th.txt', { type: 'text/plain' }),
      new File([certText], 'cert.txt', { type: 'text/plain' }),
    ],
    { preferAI: false, fileCategories: ['resume', 'education', 'education', 'certificates'] }
  );
  assert.equal(result.success, true);
  assert.equal(result.processedDocuments.every(d => d.status === 'success'), true);
  assert.equal(result.cvData.education.length, 3);
  assert.equal(result.cvData.education[1].degree, 'Class X (Secondary Education)');
  assert.equal(result.cvData.education[1].honors, '95.0%');
  assert.equal(result.cvData.education[2].degree, 'Class XII (Senior Secondary)');
  assert.equal(result.cvData.education[2].honors, '93.5%');
  assert.equal(result.cvData.certifications.length, 1);
  assert.equal(result.cvData.certifications[0].name, 'TensorFlow Developer Certificate');
  assert.equal(result.cvData.certifications[0].issuer, 'Google');
  assert.equal(result.cvData.certifications[0].date, '2023');
});

test('hybrid extraction resolves readable files locally and sends only unresolved files to Gemini endpoint', async () => {
  const cvText = [
    'Neha Kapoor',
    'Backend Engineer',
    'neha@example.test | +91 98123 45678 | Pune, India',
    'SKILLS',
    'Go, PostgreSQL, Docker',
    'EDUCATION',
    'B.Tech in Computer Science - COEP Pune | 2017 - 2021',
  ].join('\n');
  const opaqueCert = 'Awarded for completing cloud architecture lab';

  const sentPayloads: string[] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}')) as { files?: Array<{ name: string }> };
    for (const f of body.files || []) sentPayloads.push(f.name);
    return new Response(JSON.stringify({
      success: true,
      data: {
        cvData: {
          id: 'ai-merged',
          title: 'AI Resume',
          templateId: 'silicon-modern',
          personal: { fullName: 'Neha Kapoor', targetRole: '', email: '', phone: '', location: '' },
          summary: '',
          experience: [],
          education: [],
          skills: [],
          projects: [],
          certifications: [{ id: 'c1', name: 'Google Cloud Architect', issuer: 'Google', date: '2024' }],
          achievements: [],
          languages: [],
          customSections: [],
          updatedAt: new Date().toISOString(),
        },
        processedDocuments: [
          { fileName: 'unparsed_cert.txt', format: 'txt', documentType: 'certification', status: 'success' },
        ],
        warnings: [],
      },
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;

  try {
    const result = await extractWithGeminiAI(
      [
        new File([cvText], 'neha_cv.txt', { type: 'text/plain' }),
        new File([opaqueCert], 'unparsed_cert.txt', { type: 'text/plain' }),
      ],
      {
        preferAI: true,
        hybridLocalFirst: true,
        endpointUrl: 'http://127.0.0.1:5001/mock/extract',
        fileCategories: ['resume', 'certificates'],
      }
    );
    assert.equal(result.success, true);
    assert.equal(result.mode, 'partial-ai');
    assert.deepEqual(sentPayloads, ['unparsed_cert.txt']);
    assert.equal(result.cvData.personal.fullName, 'Neha Kapoor');
    assert.equal(result.cvData.education.length, 1);
    assert.equal(result.cvData.certifications.length, 1);
    assert.equal(result.cvData.certifications[0].name, 'Google Cloud Architect');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('no-CV bundle with diploma, relieving letter, marksheets, and project portfolio extracts cleanly', async () => {
  const diplomaText = [
    'STATE BOARD OF TECHNICAL EDUCATION',
    'DIPLOMA IN COMPUTER ENGINEERING',
    'Awarded to: Vikramaditya Rao',
    'Institution: Government Polytechnic Bengaluru',
    'Duration: 2018 - 2021',
    'Grade: First Class with Distinction (86.5%)',
  ].join('\n');
  const empText = [
    'EXPERIENCE AND RELIEVING LETTER',
    'To Whom It May Concern,',
    'This is to certify that Mr. Vikramaditya Rao (vikram.rao@example.com, +91 98450 11223) worked with NovaCloud Systems Pvt Ltd, Bengaluru from Jan 2022 to Oct 2025 as a Software Engineer.',
    '- Designed and maintained REST and GraphQL backend services in Node.js and TypeScript.',
  ].join('\n');
  const projText = [
    'PROJECT PORTFOLIO',
    'Candidate: Vikramaditya Rao',
    'Project: SmartGrid Telemetry Dashboard (React, TypeScript, Node.js)',
    'Built a real-time IoT energy monitoring platform.',
  ].join('\n');

  const result = await extractWithGeminiAI(
    [
      new File([diplomaText], '03_diploma_certificate.txt', { type: 'text/plain' }),
      new File([empText], '04_experience_letter.txt', { type: 'text/plain' }),
      new File([projText], '05_project_portfolio.txt', { type: 'text/plain' }),
    ],
    { preferAI: false, fileCategories: ['education', 'experience', 'projects'] }
  );
  assert.equal(result.success, true);
  assert.equal(result.cvData.personal.fullName, 'Vikramaditya Rao');
  assert.equal(result.cvData.personal.email, 'vikram.rao@example.com');
  assert.equal(result.cvData.personal.phone, '+91 98450 11223');
  assert.equal(result.cvData.experience.length, 1);
  assert.equal(result.cvData.experience[0].company, 'NovaCloud Systems Pvt Ltd');
  assert.equal(result.cvData.education.length, 1);
  assert.equal(result.cvData.education[0].honors, 'First Class with Distinction (86.5%)');
  assert.equal(result.cvData.projects.length, 1);
  assert.equal(result.cvData.projects[0].title, 'SmartGrid Telemetry Dashboard');
  assert.equal(result.cvData.projects[0].subtitle, 'React, TypeScript, Node.js');
});

test('standalone CERTIFICATE banner, Class X with Senior Secondary school name, unheaded university, and wrapped employment letter parse accurately', () => {
  const certParsed = parseDocumentText({
    rawText: [
      'CERTIFICATE',
      'Awarded to: Rhea Chatterjee',
      'Oracle Certified Java SE Programmer',
      'Issued by Oracle | 2024',
      'Dr. R. K. Sharma, Director & Principal',
    ].join('\n'),
    format: 'png',
    fileName: '05_cert.png',
    fileSize: 512,
    extractionMethod: 'ocr-image',
    ocrConfidence: 92,
    categoryHint: 'certificates',
  });
  assert.equal(certParsed.success, true);
  assert.equal(certParsed.documentKind, 'certificate');
  assert.equal(certParsed.cvData?.personal.fullName, 'Rhea Chatterjee');
  assert.equal(certParsed.cvData?.certifications.length, 1);
  assert.equal(certParsed.cvData?.certifications[0].name, 'Oracle Certified Java SE Programmer');
  assert.equal(certParsed.cvData?.certifications[0].issuer, 'Oracle');

  const class10Parsed = parseDocumentText({
    rawText: [
      'RAJASTHAN BOARD SECONDARY EXAMINATION',
      'Class X Examination - 2019',
      'Candidate Name: Kavya Rathore',
      'School: Sophia Senior Secondary School, Ajmer',
      'Year of Passing: 2019',
      'Percentage: 89.5%',
    ].join('\n'),
    format: 'jpg',
    fileName: '01_10th_tilted.jpg',
    fileSize: 512,
    extractionMethod: 'ocr-image',
    ocrConfidence: 88,
    categoryHint: 'education',
  });
  assert.equal(class10Parsed.cvData?.education[0].degree, 'Class X (Secondary Education)');
  assert.equal(class10Parsed.cvData?.education[0].school, 'Sophia Senior Secondary School, Ajmer');

  const unheadedUni = parseDocumentText({
    rawText: [
      'DELHI TECHNOLOGICAL UNIVERSITY',
      'B.Tech in Information Technology',
      'Student: Ishaan Malhotra',
      'Duration: 2017 - 2021',
      'CGPA: 8.9',
    ].join('\n'),
    format: 'pdf',
    fileName: '05_btech.pdf',
    fileSize: 512,
    extractionMethod: 'pdf-text',
    categoryHint: 'education',
  });
  assert.equal(unheadedUni.cvData?.education[0].degree, 'B.Tech in Information Technology');
  assert.equal(unheadedUni.cvData?.education[0].school, 'DELHI TECHNOLOGICAL UNIVERSITY');

  const wrappedLetter = parseDocumentText({
    rawText: [
      'SERVICE CERTIFICATE',
      'This is to certify that Siddharth Nair worked with CloudLedger Tech, Bengaluru from Jun 2023 to Present as a Senior',
      'Analytics Engineer.',
      '- Migrated legacy Excel reporting workflows to dbt, BigQuery, and Python.',
    ].join('\n'),
    format: 'pdf',
    fileName: '05_exp2.pdf',
    fileSize: 512,
    extractionMethod: 'pdf-text',
    categoryHint: 'experience',
  });
  assert.equal(wrappedLetter.cvData?.experience[0].title, 'Senior Analytics Engineer');
  assert.equal(wrappedLetter.cvData?.experience[0].company, 'CloudLedger Tech');
});

test('consolidator ignores fragment AI summary starting with "And verified credentials" and derives grounded skills when non-resume bundle has none', () => {
  const resumeDoc = parseDocumentText({
    rawText: 'Devansh Verma\nFull Stack Developer\nEXPERIENCE\nWeb Intern — PixelCraft Labs (Jun 2024 - Dec 2024)\n- Built React dashboards.\nSKILLS\nReact, TypeScript',
    format: 'png',
    fileName: '01_odd_resume.png',
    fileSize: 400,
    extractionMethod: 'ocr-image',
  });
  const aiCertFragment = {
    success: true,
    fileName: '02_cert.jpg',
    format: 'jpg',
    extractionMethod: 'ai-multimodal' as const,
    documentKind: 'certificate' as const,
    warnings: [],
    cvData: {
      ...resumeDoc.cvData!,
      personal: { fullName: 'Devansh Verma', targetRole: '', email: '', phone: '', location: '', linkedin: '', website: '' },
      summary: '<p>And verified credentials in AWS Academy Cloud Foundations.</p>',
      experience: [],
      education: [],
      skills: [],
      projects: [],
      certifications: [{ id: 'c1', name: 'AWS Academy Cloud Foundations', issuer: 'AWS', date: '2025' }],
    },
  };
  const merged = consolidateImportResults([resumeDoc, aiCertFragment]);
  assert.equal(merged.cvData.summary, '');

  const empOnly = parseDocumentText({
    rawText: 'EXPERIENCE LETTER\nThis is to certify that Siddharth Nair worked with CloudLedger Tech, Bengaluru from Jun 2023 to Present as a Senior Analytics Engineer.\n- Migrated workflows to dbt, BigQuery, and Python.',
    format: 'pdf',
    fileName: '05_exp2.pdf',
    fileSize: 300,
    extractionMethod: 'pdf-text',
    categoryHint: 'experience',
  });
  const eduOnly = parseDocumentText({
    rawText: 'Class XII Marksheet\nCandidate Name: Siddharth Nair\nSchool: Bhavans Vidya Mandir, Kochi\nYear: 2017\nPercentage: 92.8%',
    format: 'png',
    fileName: '02_12th.png',
    fileSize: 300,
    extractionMethod: 'ocr-image',
    categoryHint: 'education',
  });
  const nonResumeMerged = consolidateImportResults([eduOnly, empOnly]);
  assert.ok(nonResumeMerged.cvData.skills.includes('dbt'));
  assert.ok(nonResumeMerged.cvData.skills.includes('BigQuery'));
  assert.ok(nonResumeMerged.cvData.skills.includes('Python'));
  assert.ok(!nonResumeMerged.cvData.summary.includes('>And verified credentials'));
});

test('spaced-letter certificate PDFs, Badge of Appreciation workshops, and noisy OCR certificates never leak serial IDs or Academic Qualification into education', async () => {
  const farAway = parseDocumentText({
    rawText: [
      'F A 2 6 - U G 5 7 4 B Z 9 - 0 4',
      '2 0 2 6',
      'FAR AWAY',
      'T H I S C E R T I F I C A T E I S P R O U D L Y P R E S E N T E D T O',
      'Oman',
      'for their participation as a Round 2 contestant representing team zombie',
      'FAR AWAY 2026 – International Hackathon',
      '"A step closer to the journey to Japan."',
      'O R G A N I Z I N G T E A M',
      'August 2026',
    ].join('\n'),
    format: 'pdf',
    fileName: 'FAR_AWAY_2026_-_Certificate_-_Oman.pdf',
    fileSize: 4096,
    extractionMethod: 'pdf-text',
    categoryHint: 'education',
  });
  assert.equal(farAway.documentKind, 'certificate');
  assert.equal(farAway.cvData?.personal.fullName, 'Oman');
  assert.equal(farAway.cvData?.education.length, 0);
  assert.equal(farAway.cvData?.certifications[0].name, 'FAR AWAY 2026 – International Hackathon');

  const workshopCert = parseDocumentText({
    rawText: [
      'CERTIFICATE',
      'Badge of',
      'Appreciation',
      'OF PARTICIPATION',
      'Proudly Present',
      'To',
      'Oman',
      'This certificate acknowledges active participation and completion of hands-on',
      'practical session during Application Security Workshop held on',
      '11 Nov,2025 at Poornima College of Engineering, Jaipur',
      'Sanjay Gupta',
      'CEO & Founder',
    ].join('\n'),
    format: 'pdf',
    fileName: 'oman_skill_horizon.pdf',
    fileSize: 4096,
    extractionMethod: 'pdf-text',
    categoryHint: 'education',
  });
  assert.equal(workshopCert.documentKind, 'certificate');
  assert.equal(workshopCert.cvData?.personal.fullName, 'Oman');
  assert.equal(workshopCert.cvData?.certifications[0].name, 'Application Security Workshop');
  assert.equal(workshopCert.cvData?.certifications[0].issuer, 'Poornima College of Engineering, Jaipur');

  const noisyIdeathon = parseDocumentText({
    rawText: [
      'iF A 7d',
      '| Seas ;',
      'POORNIMA COLLEGE OF ENGINEERING',
      'OF ACHIEVEMENT',
      'THIS IS TO PROUDLY CERTIFY THAT',
      'Oman',
      'has successfully achieved 3rd position in the “Yi Yuva Ideathon on Health & Well-being” organized by Young Indians (Yi) in collaboration with the Coding Club on 15" October 2025, held at Poornima College of Engineering, Jaipur.',
    ].join('\n'),
    format: 'jpeg',
    fileName: 'yi_ideathon.jpg',
    fileSize: 4096,
    extractionMethod: 'ocr-image',
    ocrConfidence: 67,
    categoryHint: 'education',
  });
  assert.equal(noisyIdeathon.documentKind, 'certificate');
  assert.equal(noisyIdeathon.cvData?.education.length, 0);
  assert.equal(noisyIdeathon.cvData?.certifications[0].name, 'Yi Yuva Ideathon on Health & Well-being');
  assert.ok(noisyIdeathon.cvData?.certifications[0].issuer.includes('Young Indians (Yi)'));
});


