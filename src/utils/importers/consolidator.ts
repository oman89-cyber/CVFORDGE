import type {
  CVData,
  PersonalInfo,
  ExperienceItem,
  EducationItem,
  ProjectItem,
  CertificationItem,
  AchievementItem,
  LanguageItem,
  CustomSection,
} from '../../types/cv';
import { generateStableId } from '../../types/cv';
import type { ImportResult, ParseWarning } from './types';
import { isLocationCandidate } from './deterministicParser';
import { logConsolidationDiagnostics } from './diagnostics';

export interface ConsolidationResult {
  cvData: CVData;
  warnings: ParseWarning[];
  sourceFiles: string[];
}

function normalizeKey(str: string): string {
  return str.toLowerCase().replace(/\s+/g, ' ').trim();
}

const GENERIC_HEADING_REGEX = /\b(record|document|report|summary|profile|dossier|file|curriculum|vitae|resume|cv|portfolio|assessment|evaluation|verification|confirmation|certificate|certification|credential|statement|information|application|applicant|candidate|notes?|examination|marksheet|board|council|cbse|icse|isc|ssc|hsc|foundation|achievement|participation|excellence|appreciation|proudly|certify|ideathon|hackathon|workshop|director|principal|chairman|founder|ceo|expert|coordinator|organizing)\b/i;
const DISCLAIMER_REGEX = /(?:fictional\s+test\s+data|this\s+record\s+is\s+invented\s+solely|invented\s+solely\s+for|for\s+cvforge\s+testing)/i;
const GROUNDED_SKILL_TERMS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /\bpython\b/i, label: 'Python' },
  { pattern: /\btypescript\b/i, label: 'TypeScript' },
  { pattern: /\bjavascript\b/i, label: 'JavaScript' },
  { pattern: /\breact(?:\.?js)?\b/i, label: 'React' },
  { pattern: /\bnode(?:\.?js)?\b/i, label: 'Node.js' },
  { pattern: /\bpostgresql|postgres\b/i, label: 'PostgreSQL' },
  { pattern: /\b(?:my)?sql\b/i, label: 'SQL' },
  { pattern: /\bbigquery\b/i, label: 'BigQuery' },
  { pattern: /\bdbt\b/i, label: 'dbt' },
  { pattern: /\bduckdb\b/i, label: 'DuckDB' },
  { pattern: /\bstreamlit\b/i, label: 'Streamlit' },
  { pattern: /\bpower\s*bi\b/i, label: 'Power BI' },
  { pattern: /\bplaywright\b/i, label: 'Playwright' },
  { pattern: /\bdocker\b/i, label: 'Docker' },
  { pattern: /\bkubernetes|k8s\b/i, label: 'Kubernetes' },
  { pattern: /\bterraform\b/i, label: 'Terraform' },
  { pattern: /\baws|amazon\s+web\s+services\b/i, label: 'AWS' },
  { pattern: /\bazure\b/i, label: 'Azure' },
  { pattern: /\bgcp|google\s+cloud\b/i, label: 'Google Cloud' },
  { pattern: /\bpytorch\b/i, label: 'PyTorch' },
  { pattern: /\btensorflow\b/i, label: 'TensorFlow' },
  { pattern: /\bgenerative\s+ai\b/i, label: 'Generative AI' },
  { pattern: /\bfigma\b/i, label: 'Figma' },
  { pattern: /\bjava\b/i, label: 'Java' },
  { pattern: /\bprometheus\b/i, label: 'Prometheus' },
  { pattern: /\bredis\b/i, label: 'Redis' },
  { pattern: /\bgo(?:lang)?\b/i, label: 'Go' },
  { pattern: /\bapplication\s+security\b/i, label: 'Application Security' },
  { pattern: /\bcyber\s*security\b/i, label: 'Cybersecurity' },
];

/**
 * Consolidates multiple ImportResult objects into a single cohesive CVData object.
 *
 * Rules:
 * 1. Non-empty personal info fields are preserved. Explicit candidate names are prioritized over generic document headings.
 * 2. When conflicting values occur across documents, the first valid entry is kept and an explicit verification warning is emitted.
 * 3. Skills are merged with case-insensitive deduplication, preserving composite skills and original casing.
 * 4. Work experience, education, projects, certifications, achievements, and languages are merged,
 *    combining complementary entries and preserving all distinct bullet details without silent data loss.
 * 5. Re-running consolidation on any subset of documents produces a fresh, deterministic result.
 */
export function consolidateImportResults(results: ImportResult[]): ConsolidationResult {
  const validResults = results.filter((r) => r.success && r.cvData);
  const sourceFiles = results.map((r) => r.fileName);
  const consolidatedWarnings: ParseWarning[] = [];

  // Carry forward warnings from individual documents, tagged by filename
  results.forEach((r) => {
    if (r.warnings && r.warnings.length > 0) {
      r.warnings.forEach((w) => {
        consolidatedWarnings.push({
          field: w.field,
          message: `[${r.fileName}] ${w.message}`,
        });
      });
    }
    if (!r.success && r.error) {
      consolidatedWarnings.push({
        message: `[${r.fileName}] Extraction failed: ${r.error}`,
      });
    }
  });

  if (validResults.length === 0) {
    const emptyCvData: CVData = {
      id: generateStableId('imported-cv'),
      title: 'Imported Resume',
      templateId: 'silicon-modern',
      personal: {
        fullName: '',
        targetRole: '',
        email: '',
        phone: '',
        location: '',
      },
      summary: '',
      experience: [],
      education: [],
      skills: [],
      projects: [],
      certifications: [],
      achievements: [],
      languages: [],
      customSections: [],
      updatedAt: new Date().toISOString(),
    };

    return {
      cvData: emptyCvData,
      warnings: consolidatedWarnings,
      sourceFiles,
    };
  }

  // If only one document succeeded, preserve its cvData directly with stability
  if (validResults.length === 1) {
    return {
      cvData: validResults[0].cvData!,
      warnings: consolidatedWarnings,
      sourceFiles,
    };
  }

  // --- 1. CONSOLIDATE PERSONAL INFORMATION ---
  const personalFields: Array<keyof PersonalInfo> = [
    'fullName',
    'targetRole',
    'email',
    'phone',
    'location',
    'linkedin',
    'website',
  ];

  const consolidatedPersonal: PersonalInfo = {
    fullName: '',
    targetRole: '',
    email: '',
    phone: '',
    location: '',
    linkedin: '',
    website: '',
  };

  personalFields.forEach((field) => {
    const occurrences: Array<{ val: string; fileName: string }> = [];

    validResults.forEach((r) => {
      const docPersonal = r.cvData?.personal;
      if (!docPersonal) return;

      const rawVal = docPersonal[field];
      if (typeof rawVal === 'string' && rawVal.trim().length > 0) {
        occurrences.push({
          val: rawVal.trim(),
          fileName: r.fileName,
        });
      }
    });

    if (occurrences.length === 0) {
      return;
    }

    // For fullName: prioritize genuine candidate names over generic document titles/headings and locations
    if (field === 'fullName') {
      const genuineNames = occurrences.filter(
        (o) => !GENERIC_HEADING_REGEX.test(o.val) && !/^(?:of|for|to|the|in|on|by)\b/i.test(o.val) && !isLocationCandidate(o.val)
      );
      if (genuineNames.length > 0) {
        consolidatedPersonal.fullName = genuineNames[0].val;

        // If there were other distinct genuine names, warn user
        const otherGenuines = genuineNames.filter(
          (o) => normalizeKey(o.val) !== normalizeKey(genuineNames[0].val)
        );
        if (otherGenuines.length > 0) {
          consolidatedWarnings.push({
            field: 'fullName',
            message: `Conflicting candidate names found: "${genuineNames[0].val}" (${genuineNames[0].fileName}) vs "${otherGenuines[0].val}" (${otherGenuines[0].fileName}). Used "${genuineNames[0].val}".`,
          });
        }
        return;
      }
      return;
    }

    if (occurrences.length === 1) {
      (consolidatedPersonal as unknown as Record<string, unknown>)[field] = occurrences[0].val;
      return;
    }

    // Multiple documents have this field. Check for consistency or conflicts.
    const firstOcc = occurrences[0];
    const isConsistent = occurrences.every((o) => normalizeKey(o.val) === normalizeKey(firstOcc.val));

    (consolidatedPersonal as unknown as Record<string, unknown>)[field] = firstOcc.val;

    if (!isConsistent) {
      const differing = occurrences.find((o) => normalizeKey(o.val) !== normalizeKey(firstOcc.val));
      if (differing) {
        const fieldLabels: Record<string, string> = {
          fullName: 'Full Name',
          targetRole: 'Target Role',
          email: 'Email Address',
          phone: 'Phone Number',
          location: 'Location',
          linkedin: 'LinkedIn URL',
          website: 'Website / Portfolio',
        };

        consolidatedWarnings.push({
          field,
          message: `Conflicting ${fieldLabels[field] || field} found: "${firstOcc.val}" (${firstOcc.fileName}) vs "${differing.val}" (${differing.fileName}). Used "${firstOcc.val}". Please verify in review.`,
        });
      }
    }
  });

  // Preserve photo from first document that has one
  for (const r of validResults) {
    if (r.cvData?.personal?.photo) {
      consolidatedPersonal.photo = r.cvData.personal.photo;
      break;
    }
  }

  // --- 2. CONSOLIDATE PROFESSIONAL SUMMARY ---
  const summaries: Array<{ summary: string; fileName: string }> = [];
  validResults.forEach((r) => {
    const s = r.cvData?.summary;
    if (s && s.trim().length > 0) {
      const cleanText = s.replace(/<[^>]+>/g, '').trim();
      if (cleanText.length > 0 && !DISCLAIMER_REGEX.test(cleanText) && !/^and verified credentials in\b/i.test(cleanText)) {
        summaries.push({ summary: s.trim(), fileName: r.fileName });
      }
    }
  });

  let consolidatedSummary = '';
  if (summaries.length === 1) {
    consolidatedSummary = summaries[0].summary;
  } else if (summaries.length > 1) {
    const firstClean = summaries[0].summary.replace(/<[^>]+>/g, '').trim();
    const allIdentical = summaries.every(
      (s) => normalizeKey(s.summary.replace(/<[^>]+>/g, '')) === normalizeKey(firstClean)
    );

    if (allIdentical) {
      consolidatedSummary = summaries[0].summary;
    } else {
      const paragraphs = summaries.map((s) => {
        const p = s.summary.startsWith('<p>') ? s.summary : `<p>${s.summary}</p>`;
        return p;
      });
      consolidatedSummary = paragraphs.join('');
      consolidatedWarnings.push({
        field: 'summary',
        message: 'Combined professional summaries from multiple documents. Please review and refine the text.',
      });
    }
  }

  // --- 3. CONSOLIDATE SKILLS (Case-insensitive deduplication, preserving composite skills) ---
  const skillMap = new Map<string, string>(); // normalizedKey -> originalCase
  validResults.forEach((r) => {
    const docSkills = r.cvData?.skills || [];
    docSkills.forEach((skill) => {
      const trimmed = skill.trim();
      if (trimmed && !DISCLAIMER_REGEX.test(trimmed)) {
        const norm = normalizeKey(trimmed);
        if (!skillMap.has(norm)) {
          skillMap.set(norm, trimmed);
        }
      }
    });
  });
  const consolidatedSkills = Array.from(skillMap.values());

  // --- 4. CONSOLIDATE WORK EXPERIENCE ---
  const consolidatedExperience: ExperienceItem[] = [];
  const expIndexMap = new Map<string, number>();

  validResults.forEach((r) => {
    const docExp = r.cvData?.experience || [];
    docExp.forEach((exp) => {
      const companyKey = normalizeKey(exp.company);
      const titleKey = normalizeKey(exp.title);
      const matchKey = `${companyKey}:::${titleKey}`;

      // Search for an existing match: exact match or company match with title/date overlap
      let existingIdx = expIndexMap.has(matchKey) ? expIndexMap.get(matchKey)! : -1;
      if (existingIdx === -1 && (companyKey || titleKey)) {
        existingIdx = consolidatedExperience.findIndex((existing) => {
          const exComp = normalizeKey(existing.company);
          const exTitle = normalizeKey(existing.title);
          const sameCompany =
            exComp &&
            companyKey &&
            (exComp === companyKey || exComp.includes(companyKey) || companyKey.includes(exComp));
          const sameTitle =
            exTitle &&
            titleKey &&
            (exTitle === titleKey || exTitle.includes(titleKey) || titleKey.includes(exTitle));
          return sameCompany && (sameTitle || !exTitle || !titleKey || (existing.startDate && exp.startDate && existing.startDate === exp.startDate));
        });
      }

      if (existingIdx !== -1) {
        // Merge with existing position
        const existing = consolidatedExperience[existingIdx];

        // Check for conflicting dates
        if (existing.startDate && exp.startDate && normalizeKey(existing.startDate) !== normalizeKey(exp.startDate)) {
          consolidatedWarnings.push({
            field: 'experience',
            message: `Differing start dates for "${existing.title}" at "${existing.company}": "${existing.startDate}" vs "${exp.startDate}" (${r.fileName}). Kept "${existing.startDate}".`,
          });
        }
        if (existing.endDate && exp.endDate && normalizeKey(existing.endDate) !== normalizeKey(exp.endDate)) {
          consolidatedWarnings.push({
            field: 'experience',
            message: `Differing end dates for "${existing.title}" at "${existing.company}": "${existing.endDate}" vs "${exp.endDate}" (${r.fileName}). Kept "${existing.endDate}".`,
          });
        }

        // Merge bullet points while preserving all distinct details and avoiding genuine duplicates
        const bulletList: string[] = [...existing.bullets];
        const existingNorms = new Set(existing.bullets.map((b) => normalizeKey(b.replace(/[.,;]+$/, ''))));

        (exp.bullets || []).forEach((b) => {
          const cleanB = b.trim();
          if (cleanB && !DISCLAIMER_REGEX.test(cleanB)) {
            const norm = normalizeKey(cleanB.replace(/[.,;]+$/, ''));
            if (!existingNorms.has(norm)) {
              bulletList.push(cleanB);
              existingNorms.add(norm);
            }
          }
        });
        existing.bullets = bulletList;

        // Fill in missing dates or location if existing lacked them
        if (!existing.startDate && exp.startDate) existing.startDate = exp.startDate;
        if (!existing.endDate && exp.endDate) existing.endDate = exp.endDate;
        if (!existing.location && exp.location) existing.location = exp.location;
        if (!existing.description && exp.description) existing.description = exp.description;
      } else {
        const filteredBullets = (exp.bullets || []).filter((b) => !DISCLAIMER_REGEX.test(b));
        const newItem: ExperienceItem = {
          id: generateStableId('exp'),
          title: exp.title || '',
          company: exp.company || '',
          location: exp.location || '',
          startDate: exp.startDate || '',
          endDate: exp.endDate || '',
          bullets: filteredBullets,
          description: exp.description || '',
        };
        const idx = consolidatedExperience.length;
        consolidatedExperience.push(newItem);
        if (companyKey || titleKey) {
          expIndexMap.set(matchKey, idx);
        }
      }
    });
  });

  // --- 5. CONSOLIDATE EDUCATION ---
  const consolidatedEducation: EducationItem[] = [];
  const eduIndexMap = new Map<string, number>();

  validResults.forEach((r) => {
    const docEdu = r.cvData?.education || [];
    docEdu.forEach((edu) => {
      const schoolKey = normalizeKey(edu.school);
      const degreeKey = normalizeKey(edu.degree);
      const matchKey = `${schoolKey}:::${degreeKey}`;

      if ((schoolKey || degreeKey) && eduIndexMap.has(matchKey)) {
        const existingIdx = eduIndexMap.get(matchKey)!;
        const existing = consolidatedEducation[existingIdx];

        if (existing.endDate && edu.endDate && normalizeKey(existing.endDate) !== normalizeKey(edu.endDate)) {
          consolidatedWarnings.push({
            field: 'education',
            message: `Differing graduation dates for "${existing.degree}" at "${existing.school}": "${existing.endDate}" vs "${edu.endDate}" (${r.fileName}). Kept "${existing.endDate}".`,
          });
        }

        if (!existing.endDate && edu.endDate) existing.endDate = edu.endDate;
        if (!existing.startDate && edu.startDate) existing.startDate = edu.startDate;
        if (!existing.honors && edu.honors) existing.honors = edu.honors;
        if (!existing.location && edu.location) existing.location = edu.location;
        if (!existing.description && edu.description) existing.description = edu.description;
      } else {
        const newItem: EducationItem = {
          id: generateStableId('edu'),
          degree: edu.degree || '',
          school: edu.school || '',
          location: edu.location || '',
          startDate: edu.startDate || '',
          endDate: edu.endDate || '',
          honors: edu.honors || '',
          description: edu.description || '',
        };
        const idx = consolidatedEducation.length;
        consolidatedEducation.push(newItem);
        if (schoolKey || degreeKey) {
          eduIndexMap.set(matchKey, idx);
        }
      }
    });
  });

  // --- 6. CONSOLIDATE PROJECTS ---
  const consolidatedProjects: ProjectItem[] = [];
  const projIndexMap = new Map<string, number>();

  validResults.forEach((r) => {
    const docProjects = r.cvData?.projects || [];
    docProjects.forEach((proj) => {
      const titleKey = normalizeKey(proj.title);

      if (titleKey && projIndexMap.has(titleKey)) {
        const existingIdx = projIndexMap.get(titleKey)!;
        const existing = consolidatedProjects[existingIdx];
        if (!existing.subtitle && proj.subtitle) existing.subtitle = proj.subtitle;
        if (!existing.link && proj.link) existing.link = proj.link;
        if (!existing.description && proj.description) existing.description = proj.description;
        if (proj.highlights && proj.highlights.length > 0) {
          const hMap = new Map<string, string>();
          (existing.highlights || []).forEach((h) => hMap.set(normalizeKey(h), h));
          proj.highlights.forEach((h) => {
            const norm = normalizeKey(h);
            if (!hMap.has(norm) && !DISCLAIMER_REGEX.test(h)) hMap.set(norm, h);
          });
          existing.highlights = Array.from(hMap.values());
        }
      } else {
        const newItem: ProjectItem = {
          id: generateStableId('proj'),
          title: proj.title || '',
          subtitle: proj.subtitle || '',
          link: proj.link || '',
          startDate: proj.startDate || '',
          endDate: proj.endDate || '',
          description: proj.description || '',
          highlights: (proj.highlights || []).filter((h) => !DISCLAIMER_REGEX.test(h)),
        };
        const idx = consolidatedProjects.length;
        consolidatedProjects.push(newItem);
        if (titleKey) {
          projIndexMap.set(titleKey, idx);
        }
      }
    });
  });

  // --- 7. CONSOLIDATE CERTIFICATIONS ---
  const consolidatedCertifications: CertificationItem[] = [];
  const certIndexMap = new Map<string, number>();

  validResults.forEach((r) => {
    const docCerts = r.cvData?.certifications || [];
    docCerts.forEach((cert) => {
      const nameKey = normalizeKey(cert.name);

      if (nameKey && certIndexMap.has(nameKey)) {
        const existingIdx = certIndexMap.get(nameKey)!;
        const existing = consolidatedCertifications[existingIdx];
        if (!existing.issuer && cert.issuer) existing.issuer = cert.issuer;
        if (!existing.date && cert.date) existing.date = cert.date;
        if (!existing.url && cert.url) existing.url = cert.url;
      } else {
        const newItem: CertificationItem = {
          id: generateStableId('cert'),
          name: cert.name || '',
          issuer: cert.issuer || '',
          date: cert.date || '',
          url: cert.url || '',
        };
        const idx = consolidatedCertifications.length;
        consolidatedCertifications.push(newItem);
        if (nameKey) {
          certIndexMap.set(nameKey, idx);
        }
      }
    });
  });

  // --- 8. CONSOLIDATE ACHIEVEMENTS ---
  const consolidatedAchievements: AchievementItem[] = [];
  const achMap = new Map<string, number>();

  validResults.forEach((r) => {
    const docAchievements = r.cvData?.achievements || [];
    docAchievements.forEach((ach) => {
      if (DISCLAIMER_REGEX.test(ach.title)) return;
      const titleKey = normalizeKey(ach.title);
      if (titleKey && achMap.has(titleKey)) {
        const existing = consolidatedAchievements[achMap.get(titleKey)!];
        if (!existing.description && ach.description) existing.description = ach.description;
        if (!existing.date && ach.date) existing.date = ach.date;
      } else {
        const newItem: AchievementItem = {
          id: generateStableId('ach'),
          title: ach.title || '',
          description: ach.description || '',
          date: ach.date || '',
        };
        const idx = consolidatedAchievements.length;
        consolidatedAchievements.push(newItem);
        if (titleKey) achMap.set(titleKey, idx);
      }
    });
  });

  // --- 9. CONSOLIDATE LANGUAGES ---
  const consolidatedLanguages: LanguageItem[] = [];
  const langMap = new Map<string, number>();

  validResults.forEach((r) => {
    const docLanguages = r.cvData?.languages || [];
    docLanguages.forEach((l) => {
      const langKey = normalizeKey(l.language);
      if (langKey && langMap.has(langKey)) {
        const existing = consolidatedLanguages[langMap.get(langKey)!];
        if (!existing.proficiency && l.proficiency) existing.proficiency = l.proficiency;
      } else {
        const newItem: LanguageItem = {
          id: generateStableId('lang'),
          language: l.language || '',
          proficiency: l.proficiency || 'Professional',
        };
        const idx = consolidatedLanguages.length;
        consolidatedLanguages.push(newItem);
        if (langKey) langMap.set(langKey, idx);
      }
    });
  });

  // --- 10. CONSOLIDATE CUSTOM SECTIONS ---
  const consolidatedCustomSections: CustomSection[] = [];
  const customMap = new Map<string, number>();

  validResults.forEach((r) => {
    const docCustom = r.cvData?.customSections || [];
    docCustom.forEach((cs) => {
      const secKey = normalizeKey(cs.sectionTitle);
      if (secKey && customMap.has(secKey)) {
        const existingSec = consolidatedCustomSections[customMap.get(secKey)!];
        const existingItemKeys = new Set(existingSec.items.map((it) => normalizeKey(it.title)));
        cs.items.forEach((it) => {
          if (!DISCLAIMER_REGEX.test(it.title) && !existingItemKeys.has(normalizeKey(it.title))) {
            existingSec.items.push({
              id: generateStableId('cust-item'),
              title: it.title,
              content: it.content,
            });
            existingItemKeys.add(normalizeKey(it.title));
          }
        });
      } else {
        const filteredItems = cs.items.filter((it) => !DISCLAIMER_REGEX.test(it.title));
        const newSec: CustomSection = {
          id: generateStableId('custom'),
          sectionTitle: cs.sectionTitle || 'Custom Section',
          items: filteredItems.map((it) => ({
            id: generateStableId('cust-item'),
            title: it.title,
            content: it.content,
          })),
        };
        const idx = consolidatedCustomSections.length;
        consolidatedCustomSections.push(newSec);
        if (secKey) customMap.set(secKey, idx);
      }
    });
  });

  // When no resume document was uploaded (supporting marksheets/certificates/letters only),
  // derive hackathon/ideathon initiatives into projects if empty, extract grounded technical skills if empty,
  // and synthesize a factual summary from verified entries.
  const hasResumeDoc = validResults.some((r) => !r.documentKind || r.documentKind === 'resume');
  if (!hasResumeDoc) {
    if (consolidatedProjects.length === 0) {
      for (const cert of consolidatedCertifications) {
        if (/\b(hackathon|ideathon|competition|challenge)\b/i.test(cert.name)) {
          consolidatedProjects.push({
            id: generateStableId('proj'),
            title: cert.name,
            subtitle: cert.issuer || '',
            link: '',
            startDate: '',
            endDate: cert.date || '',
            description: `<p>Participated in ${cert.name}${cert.issuer ? ` organized by ${cert.issuer}` : ''}${cert.date ? ` (${cert.date})` : ''}.</p>`,
            highlights: [],
          });
        }
      }
    }
    if (consolidatedSkills.length === 0) {
      const corpus = [
        ...consolidatedExperience.flatMap((e) => [e.title, e.description, ...(e.bullets || [])]),
        ...consolidatedProjects.flatMap((p) => [p.title, p.subtitle, p.description, ...(p.highlights || [])]),
        ...consolidatedCertifications.map((c) => c.name),
      ].join(' ');
      const derivedSeen = new Set<string>();
      for (const term of GROUNDED_SKILL_TERMS) {
        if (term.pattern.test(corpus) && !derivedSeen.has(term.label.toLowerCase())) {
          derivedSeen.add(term.label.toLowerCase());
          consolidatedSkills.push(term.label);
        }
      }
    }
    if (!consolidatedSummary.trim() && validResults.length > 1) {
      const parts: string[] = [];
      if (consolidatedExperience.length > 0) {
        const exp = consolidatedExperience[0];
        parts.push(`${exp.title || 'Professional'}${exp.company ? ` with experience at ${exp.company}` : ''}`);
      } else if (consolidatedEducation.length > 0) {
        const latestEdu = consolidatedEducation[consolidatedEducation.length - 1];
        parts.push(`${latestEdu.degree}${latestEdu.school ? ` (${latestEdu.school})` : ''}`);
      }
      if (consolidatedProjects.length > 0) {
        parts.push(`with project and initiative experience including ${consolidatedProjects.map((p) => p.title).slice(0, 3).join(', ')}`);
      }
      const nonProjCerts = consolidatedCertifications.filter(
        (c) => !consolidatedProjects.some((p) => normalizeKey(p.title) === normalizeKey(c.name))
      );
      if (nonProjCerts.length > 0) {
        const certList = nonProjCerts.map((c) => c.name).slice(0, 3).join(', ');
        parts.push(
          parts.length > 0
            ? `and verified credentials in ${certList}`
            : `Candidate holding verified credentials in ${certList}`
        );
      }
      if (parts.length > 0) {
        const text = `${parts.join(' ')}.`;
        consolidatedSummary = `<p>${text.charAt(0).toUpperCase()}${text.slice(1)}</p>`;
      }
    }
  }

  const candidateTitle = consolidatedPersonal.fullName
    ? `${consolidatedPersonal.fullName} CV`
    : 'Combined Resume';

  const templateId = validResults[0].cvData?.templateId || 'silicon-modern';

  const consolidatedCVData: CVData = {
    id: generateStableId('imported-cv'),
    title: candidateTitle,
    templateId,
    personal: consolidatedPersonal,
    summary: consolidatedSummary,
    experience: consolidatedExperience,
    education: consolidatedEducation,
    skills: consolidatedSkills,
    projects: consolidatedProjects,
    certifications: consolidatedCertifications,
    achievements: consolidatedAchievements,
    languages: consolidatedLanguages,
    customSections: consolidatedCustomSections,
    updatedAt: new Date().toISOString(),
  };

  const filteredWarnings = consolidatedWarnings.filter((w) => {
    if (consolidatedPersonal.email && /\] No email address detected\.$/.test(w.message)) return false;
    if (consolidatedPersonal.fullName && /\] Could not reliably identify candidate name\. Please enter your name\.$/.test(w.message)) return false;
    if (consolidatedExperience.length > 0 && /\] No work experience entries were detected in this document\.$/.test(w.message)) return false;
    if (consolidatedEducation.length > 0 && /\] No education entries were detected in this document\.$/.test(w.message)) return false;
    if (consolidatedSkills.length > 0 && /\] No skills were detected in this document\.$/.test(w.message)) return false;
    return true;
  });

  logConsolidationDiagnostics({
    sourceCount: validResults.length,
    sourceFiles,
    consolidatedFieldCounts: {
      hasName: Boolean(consolidatedPersonal.fullName),
      hasEmail: Boolean(consolidatedPersonal.email),
      hasPhone: Boolean(consolidatedPersonal.phone),
      hasLocation: Boolean(consolidatedPersonal.location),
      experienceCount: consolidatedExperience.length,
      educationCount: consolidatedEducation.length,
      skillsCount: consolidatedSkills.length,
      projectsCount: consolidatedProjects.length,
      certificationsCount: consolidatedCertifications.length,
      achievementsCount: consolidatedAchievements.length,
      languagesCount: consolidatedLanguages.length,
      customSectionsCount: consolidatedCustomSections.length,
    },
    warningsCount: filteredWarnings.length,
  });

  return {
    cvData: consolidatedCVData,
    warnings: filteredWarnings,
    sourceFiles,
  };
}
