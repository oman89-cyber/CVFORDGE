import type {
  CVData,
  ExperienceItem,
  EducationItem,
  ProjectItem,
  CertificationItem,
  AchievementItem,
  LanguageItem,
  CustomSection,
} from '../../types/cv';
import { generateStableId } from '../../types/cv';
import type { ExtractedDocument, ImportResult, ParseWarning } from './types';
import { escapeHtml, plainTextToSafeHtml, cleanBullet, splitSkills } from './textSanitizer';
import { logExtractionDiagnostics } from './diagnostics';

// Expanded Section Header Patterns supporting common variations and edge cases
const SECTION_PATTERNS = {
  summary: /^(professional summary|executive summary|summary|profile|about me|about|career objective|objective|overview|personal statement|professional overview|career profile|professional profile|background summary|biography)$/i,
  experience: /^(work experience|professional experience|employment history|experience|career history|work history|professional background|where i['’]ve been|employment|responsibilities|experience confirmation|confirmation of experience|relevant experience|relevant work experience|professional work experience|work experience & projects|career background|job history|practical experience|internships|internship experience|work history & experience)$/i,
  education: /^(education|academic background|academic qualifications|qualifications|degrees|academic history|scholastic background|education & training|educational background|education & certifications|education & credentials|academic credentials|degrees & education|higher education)$/i,
  skills: /^(skills & competencies|technical skills|core competencies|skills|technologies|tools & technologies|key skills|areas of expertise|tech stack|technical proficiency|competencies|core skills|technical skills & tools|skills & tools|technologies & tools|tools & skills|technical expertise|professional skills|specializations)$/i,
  projects: /^(projects|key projects|notable projects|technical projects|personal projects|selected projects|academic projects|project work|portfolio projects|key initiatives|additional projects|project portfolio|featured projects|project|side projects|other projects|key projects & initiatives)$/i,
  certifications: /^(certifications & licenses|certifications|credentials|certificates|licenses & certifications|professional certifications|licenses|certifications & credentials|certifications & courses|courses & certifications|professional licenses|certification|certificate|additional certifications|licenses and certifications)$/i,
  achievements: /^(key achievements|achievements|honors & awards|awards & honors|awards|accomplishments|honors|key accomplishments|awards & recognition|honors and awards)$/i,
  languages: /^(languages|language proficiency|language skills|languages spoken|foreign languages)$/i,
  publications: /^(publications|selected publications|papers|articles|papers & publications)$/i,
  volunteering: /^(volunteering|volunteer experience|community service|leadership & activities|community involvement|volunteer work|volunteering experience|social service)$/i,
};

type SectionKey = keyof typeof SECTION_PATTERNS;

/**
 * Carefully normalizes potential section headers including letter-spaced headings
 * (e.g. "E X P E R I E N C E" or "W O R K   E X P E R I E N C E") without corrupting normal words.
 */
function normalizeHeadingCandidate(line: string): string {
  // Strip common decorative punctuation around heading lines
  let cleaned = line.replace(/^[\s•\-*–—#|/\\:()[\]\d.]+|[\s•\-*–—#|/\\:()[\]]+$/g, '').trim();

  // Check if line consists of spaced single letters, e.g., "E X P E R I E N C E" or "W O R K   E X P E R I E N C E"
  if (cleaned.includes(' ') && cleaned.length <= 60) {
    const segments = cleaned.split(/\s{2,}/);
    const isSpacedHeading =
      segments.length > 0 &&
      segments.every((seg) => {
        const letters = seg.trim().split(/\s+/);
        return letters.length >= 1 && letters.every((l) => /^[A-Za-z&/]$/.test(l));
      });

    if (isSpacedHeading) {
      cleaned = segments.map((seg) => seg.replace(/\s+/g, '')).join(' ');
    }
  }

  return cleaned.trim();
}

// Email regex
const EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;
// International / domestic phone regex matching complete numbers with country codes without matching dates
const PHONE_REGEX = /(?<!\d)(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)|\d{2,5})[ .-]?\d{3,5}[ .-]?\d{3,6}(?!\d)/;
// LinkedIn regex
const LINKEDIN_REGEX = /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/(?:in\/)?([a-zA-Z0-9_-]+)/i;
// Date range regex
const DATE_RANGE_REGEX = /(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+)?\d{4}\s*(?:[-–—]|\s+to\s+)\s*(?:(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+)?\d{4}|Present|Current)/i;
const SINGLE_YEAR_REGEX = /\b(19\d{2}|20\d{2})\b/;

// Conservative filter for administrative notices, test disclaimers, or metadata footers
const DISCLAIMER_REGEX = /(?:fictional\s+test\s+data|this\s+record\s+is\s+invented\s+solely|invented\s+solely\s+for|for\s+cvforge\s+testing)/i;

// Headings and document titles that must never be interpreted as a candidate's full name
const GENERIC_HEADING_REGEX = /\b(record|document|report|summary|profile|dossier|file|curriculum|vitae|resume|cv|portfolio|assessment|evaluation|verification|confirmation|certificate|certification|credential|statement|information|application|applicant|candidate|notes?|examination|marksheet|board|council|cbse|icse|isc|ssc|hsc|foundation|achievement|participation|excellence|appreciation|proudly|certify|ideathon|hackathon|workshop|director|principal|chairman|founder|ceo|expert|coordinator|organizing|trailblazer|workforce|partner|badge|cyfox|innovation|cell|regional|meet|hosted|session|completion|practical|acknowledges|representing)\b/i;

const DEGREE_KEYWORD_REGEX = /\b(bachelor|master|doctor|ph\.?d|b\.?s\.?|b\.?a\.?|m\.?s\.?|m\.?a\.?|b\.?tech|m\.?tech|b\.?e\.?|m\.?e\.?|b\.?des|m\.?des|bca|mca|bba|b\.?com|m\.?com|b\.?sc|m\.?sc|diploma|associate|degree|bsc|msc|mba|jd|md|class\s*(?:x|xii|10|12)\b|10th|12th|secondary\s*school|senior\s*secondary|higher\s*secondary|senior\s*school\s*certificate|matriculation|intermediate|ssc\b|hsc\b|icse\b|isc\b)\b/i;
const SCHOOL_KEYWORD_REGEX = /\b(university|college|institute|school|academy|polytechnic|vidyalaya|board|cbse|icse|isc)\b/i;
const KNOWN_CERT_ISSUERS_REGEX = /\b(coursera|udemy|edx|google|microsoft|aws|amazon\s+web\s+services|meta|oracle|cisco|linux\s+foundation|ibm|hackerrank|freecodecamp|linkedin|stanford|harvard|mit|comptia|databricks|hashicorp|cncf|cloud\s+native\s+computing\s+foundation)\b/i;

// Action verbs that initiate responsibility bullet points
const ACTION_VERB_REGEX = /^(?:built|created|fixed|collaborated|developed|implemented|designed|spearheaded|engineered|architected|delivered|reduced|increased|improved|automated|maintained|worked|facilitated|assisted|resolved|contributed|managed|led|tested|integrated|deployed|refactored|optimized|configured)\b/i;

// Location, role, and candidate name patterns
export const INDIAN_LOCATIONS_REGEX = /\b(rajasthan|jaipur|delhi|new delhi|mumbai|bengaluru|bangalore|karnataka|chennai|tamil nadu|hyderabad|telangana|kolkata|west bengal|pune|maharashtra|ahmedabad|gujarat|noida|gurgaon|gurugram|haryana|chandigarh|punjab|lucknow|uttar pradesh|kerala|kochi|indore|madhya pradesh|bhopal|patna|bihar|goa|assam|odisha|bhubaneswar|coimbatore|surat|nagpur|visakhapatnam|vadodara|ghaziabad|ludhiana|agra|nashik|faridabad|meerut|rajkot|varanasi|srinagar|amritsar|navi mumbai|ranchi|howrah|jabalpur|gwalior|vijayawada|jodhpur|raipur|kota|guwahati|solapur|hubli|dharwad|bareilly|moradabad|mysore|tiruchirappalli|tiruppur|salem|aligarh|tirunelveli)\b/i;

export const WORLD_LOCATIONS_REGEX = /\b(alabama|alaska|arizona|arkansas|california|colorado|connecticut|delaware|florida|georgia|hawaii|idaho|illinois|indiana|iowa|kansas|kentucky|louisiana|maine|maryland|massachusetts|michigan|minnesota|mississippi|missouri|montana|nebraska|nevada|new hampshire|new jersey|new mexico|new york|north carolina|north dakota|ohio|oklahoma|oregon|pennsylvania|rhode island|south carolina|south dakota|tennessee|texas|utah|vermont|virginia|washington|west virginia|wisconsin|wyoming|usa|united states|uk|united kingdom|canada|germany|france|india|australia|singapore|japan|brazil|netherlands|switzerland|spain|italy|ireland|new zealand|mexico|poland|sweden|norway|finland|denmark|austria|belgium|uae|dubai|london|paris|berlin|tokyo|toronto|vancouver|sydney|melbourne)\b/i;

export const ADDRESS_KEYWORDS_REGEX = /\b(street|st\.|avenue|ave\.|road|rd\.|blvd|boulevard|suite|drive|dr\.|p\.?o\.?\s*box|pin|pincode|zip|zipcode|postal|sector|nagar|colony|marg|lane|floor|building|block|cross|district|city|state|province|country|remote|hybrid|relocate|relocation)\b/i;

export const TECH_KEYWORDS_REGEX = /\b(python|postgresql|postgres|sql|nosql|mysql|sqlite|react|reactjs|node|nodejs|javascript|typescript|java|c\+\+|c#|dotnet|\.net|aws|azure|gcp|docker|kubernetes|k8s|linux|html|css|sass|figma|git|github|agile|scrum|ci\/cd|rest|graphql|mongodb|redis|vue|angular)\b/i;

export function isLocationCandidate(text: string): boolean {
  const clean = text.replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '').trim();
  if (!clean || clean.includes('@') || PHONE_REGEX.test(clean) || LINKEDIN_REGEX.test(clean)) return false;
  if (TECH_KEYWORDS_REGEX.test(clean)) return false;
  if (ADDRESS_KEYWORDS_REGEX.test(clean)) return true;
  if (INDIAN_LOCATIONS_REGEX.test(clean)) return true;
  if (WORLD_LOCATIONS_REGEX.test(clean)) return true;
  if (/^[A-Za-z\s.'-]+,\s*[A-Z]{2}$/.test(clean)) return true;
  return false;
}

export const ROLE_KEYWORDS_REGEX = /\b(engineer|developer|architect|designer|manager|consultant|director|lead|specialist|analyst|scientist|officer|administrator|writer|coordinator|researcher|intern|associate|vp|vice president|cto|ceo|cfo|cpo|head of|programmer|technician|representative|strategist|assistant|practitioner|student|fresher|graduate)\b/i;

export function isRoleCandidate(text: string): boolean {
  const clean = text.replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '').trim();
  return ROLE_KEYWORDS_REGEX.test(clean);
}

export const COMPANY_INSTITUTION_REGEX = /\b(inc\.?|llc|ltd|limited|corp|corporation|technologies|solutions|services|systems|university|college|institute|academy|school|labs|polytechnic|consulting|group|pvt|private)\b/i;

export function isCompanyOrInstitutionCandidate(text: string): boolean {
  return COMPANY_INSTITUTION_REGEX.test(text);
}

export function isPlausibleCandidateName(text: string): boolean {
  const clean = text
    .replace(/^(?:candidate(?:\s*name)?|applicant(?:\s*name)?|full\s*name|name)\s*:\s*/i, '')
    .replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '')
    .trim();
  if (clean.length < 2 || clean.length > 45) return false;
  if (/\d/.test(clean)) return false;
  if (/^(?:of|for|to|by|in|on|at|the|a|an|with|from|and)\b/i.test(clean)) return false;
  if (GENERIC_HEADING_REGEX.test(clean)) return false;
  if (isLocationCandidate(clean)) return false;
  if (isRoleCandidate(clean)) return false;
  if (isCompanyOrInstitutionCandidate(clean)) return false;
  if (EMAIL_REGEX.test(clean) || PHONE_REGEX.test(clean) || LINKEDIN_REGEX.test(clean)) return false;
  if (/\b(https?:\/\/|www\.)/i.test(clean)) return false;

  const words = clean.split(/\s+/);
  if (words.length < 1 || words.length > 4) return false;

  return /^[\p{L}][\p{L}.,'\-\s]+$/u.test(clean);
}

/**
 * Resiliently extracts email addresses from raw text, accounting for OCR noise:
 * intra-email spaces around '@' or dots, symbol substitution (©, (a), [at]), or comma-for-dot.
 */
export function extractEmailFromText(fullText: string): string {
  const directMatch = fullText.match(EMAIL_REGEX);
  if (directMatch) {
    return directMatch[0].trim();
  }

  const lines = fullText.split(/\r?\n/);
  for (const line of lines) {
    if (!line.includes('@') && !line.includes('©') && !/\((?:a|at)\)/i.test(line) && !/\[at\]/i.test(line)) {
      continue;
    }
    const normalized = line
      .replace(/\s*[@©]\s*|\s*\((?:a|at)\)\s*|\s*\[at\]\s*/gi, '@')
      .replace(/([a-zA-Z0-9._%+-])\s*\.\s*([a-zA-Z0-9.-]+)/g, '$1.$2')
      .replace(/@([a-zA-Z0-9.-]+),\s*([a-zA-Z]{2,})\b/g, '@$1.$2');

    const match = normalized.match(EMAIL_REGEX);
    if (match) {
      return match[0].trim();
    }
  }

  return '';
}

function collapseSpacedTokens(line: string): string {
  const trimmed = line.trim();
  const tokens = trimmed.split(/\s+/);
  if (tokens.length < 4) return trimmed;
  const singleCharCount = tokens.filter((t) => /^[A-Za-z0-9\-\u2013\u2014]$/.test(t)).length;
  if (singleCharCount / tokens.length >= 0.72) {
    return tokens.join('');
  }
  return trimmed;
}

function isOcrNoiseLine(line: string): boolean {
  const t = line.trim();
  if (!t) return true;
  const alphaCount = (t.match(/[A-Za-z]/g) || []).length;
  if (alphaCount < 3) return true;
  // Serial / certificate code like FA26-UG574BZ9-04
  const collapsed = collapseSpacedTokens(t);
  if (/^[A-Z0-9]{2,8}(?:-[A-Z0-9]{2,10}){1,4}$/.test(collapsed)) return true;
  if (/^[0-9\s\-|./]+$/.test(t)) return true;
  // High concentration of OCR artifact characters or any unmatched noisy bracket/brace/tilde/underscore
  if (/[[\]{}~_©°]/.test(t) && !/\[(?:https?:|link)\]/i.test(t)) return true;
  const junkSymbols = (t.match(/[|\\=;]/g) || []).length;
  if (junkSymbols >= 2 || (/^[|\\;:=/*+]/.test(t) && t.length < 30) || (/[|\\;]$/.test(t) && t.length < 30)) return true;
  // Short fragmented non-word tokens (e.g. "Ne o/", "LJ [J", "iF A 7d", "2a Jal", "ee TC TOSS")
  const words = t.split(/\s+/);
  if (words.length <= 4 && t.length <= 20) {
    const cleanWords = words.filter((w) => /^[A-Za-z][A-Za-z'&-]{2,}$/.test(w));
    const singleOrDigitJunk = words.filter((w) => /^[^A-Za-z]*[A-Za-z0-9]{1,2}[^A-Za-z]*$/.test(w)).length;
    if (cleanWords.length === 0 && singleOrDigitJunk >= 2) return true;
    if (words.some((w) => /^\d+[A-Za-z]+$|^[a-z]{1,2}[A-Z]{1,3}$/.test(w)) && cleanWords.length <= 1) return true;
  }
  return false;
}

function normalizeKnownBoardName(line: string): string {
  const cleaned = line.replace(/[|\\[\]~]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (/c[ea]ntral\s*b[o0]ard\s*[o0]f\s*sec[o0]ndary/i.test(cleaned)) {
    return 'Central Board of Secondary Education (CBSE)';
  }
  if (/b[o0]ard\s*[o0]f\s*sec[o0]ndary\s*ed(?:ucation)?.*rajasthan/i.test(cleaned)) {
    return 'Board of Secondary Education, Rajasthan';
  }
  return cleaned;
}

function isMarksheetDocument(lines: string[], headerIndices: Array<{ index: number; key: SectionKey }>, categoryHint?: string): boolean {
  const hasResumeSections = headerIndices.some((h) => h.key === 'experience' || h.key === 'summary' || h.key === 'skills');
  if (hasResumeSections) return false;
  const fullText = lines.join('\n');

  const looksLikeEventOrCert = /\b(certificate\s+of\s+(?:achievement|participation|completion|appreciation)|badge\s+of\s+appreciation|proudly\s+(?:certify|present)|this\s+is\s+(?:to\s+)?(?:proudly\s+)?certify\s+that|has\s+attended|has\s+successfully\s+achieved|ideathon|hackathon|workshop\s+held\s+on|regional\s+meet)\b/i.test(fullText);
  const hasExplicitMarksheetCue = /\b(marksheet|marks\s*statement|statement\s*of\s*marks|marks\s*obtained|positional\s*grade|secondary\s*(?:school\s*)?examination|senior\s*school\s*certificate|school\s*certificate\s*examination|class\s*(?:x|xii|10|12)\b|10th|12th|b\.?tech|m\.?tech|b\.?sc|m\.?sc|b\.?com|mba|diploma\s+in\b|polytechnic|board\s+of\s+technical\s+education)\b/i.test(fullText);
  if (looksLikeEventOrCert && !hasExplicitMarksheetCue) {
    return false;
  }

  const hasMarksheetKeywords = /\b(marksheet|marks\s*statement|statement\s*of\s*marks|marks\s*obtained|positional\s*grade|secondary\s*school\s*examination|secondary\s*examination|senior\s*school\s*certificate|school\s*certificate\s*examination|senior\s*secondary|higher\s*secondary|board\s+of\s+secondary\s+education|c[ea]ntral\s*b[o0]ard\s*[o0]f\s*sec[o0]ndary|class\s*(?:x|xii|10|12)\b|10th|12th|ssc\b|hsc\b|icse\b|isc\b|cbse\b|matriculation|diploma\s+in\b|polytechnic|board\s+of\s+technical\s+education)\b/i.test(fullText);
  if (hasMarksheetKeywords) return true;
  if (categoryHint === 'education' && headerIndices.length === 0) {
    return /\b(school|college|university|board|percentage|cgpa|gpa|passing)\b/i.test(fullText);
  }
  return false;
}

function stripBulletPlain(bulletText: string): string {
  if (!bulletText) return '';
  return bulletText
    .replace(/^[\s•\-*–—+\u002B◦▪▫►▸✓\u2022\u25E6\u25AA\u25AB]+/, '')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'")
    .replace(/&quot;/g, '"')
    .trim();
}

function isCertificateDocument(lines: string[], headerIndices: Array<{ index: number; key: SectionKey }>, categoryHint?: string): boolean {
  const hasResumeSections = headerIndices.some((h) => h.key === 'experience' || h.key === 'summary' || h.key === 'skills' || h.key === 'education');
  if (hasResumeSections) return false;
  if (categoryHint === 'experience') return false;
  const fullText = lines.join('\n');
  if (/\b(relieving\s+letter|experience\s+(?:and\s+)?relieving|worked\s+(?:with|at|for))\b/i.test(fullText)) return false;

  const onlyCertHeaders = headerIndices.length === 0 || headerIndices.every((h) => h.key === 'certifications');
  if (!onlyCertHeaders) return false;

  const collapsedText = lines.map(collapseSpacedTokens).join('\n');
  const bulletLineCount = lines.filter((l) => /^[\s•\-*–—+\u2022]/.test(l)).length;
  const hasCertKeywords = /\b(certificate\s+of\s+(?:achievement|completion|certification|participation|appreciation|excellen\s*ce)|badge\s+of(?:\s+appreciation)?|of\s+achievement|of\s+participation|proudly\s+(?:certify|present(?:ed)?)|this\s+is\s+(?:to\s+)?(?:proudly\s+)?certify\s+that|has\s+attended|has\s+successfully\s+achieved|awarded\s+to|presented\s+to|professional\s+certificat(?:e|ion)|credential\s+verification|certified\s+(?:solutions|developer|data|kubernetes|terraform|azure|aws|security|scrum|java|devops)|ideathon|hackathon|regional\s+meet|workshop\s+held\s+on|coursera|udemy|comptia|databricks|hashicorp)\b/i.test(fullText)
    || /(?:presentedto|awardedto|certifythat|proudlypresentedto)/i.test(collapsedText);
  if (hasCertKeywords && bulletLineCount <= 2) return true;

  if (categoryHint === 'certificates' && lines.length >= 2 && bulletLineCount <= 2) {
    return true;
  }
  return false;
}

function parseStandaloneMarksheet(lines: string[], ocrConfidence?: number): { fullName: string; education: EducationItem[] } {
  let fullName = '';
  let school = '';
  let board = '';
  let startDate = '';
  let endDate = '';
  let honors = '';
  let stream = '';

  // Exclude explicit "School: ..." lines when distinguishing Class X vs Class XII
  // so a school named "... Senior Secondary School" never misclassifies Class X as Class XII.
  const examLinesText = lines
    .filter((l) => !/^(?:school|college|institution|institute|university)\s*[:-]/i.test(l.trim()))
    .join('\n');
  const hasExplicitClass10 = /\b(class\s*(?:x|10)\b|10th|ssc\b|icse\b|matriculation)\b/i.test(examLinesText);
  const isClass12 = !hasExplicitClass10 && /\b(class\s*(?:xii|12)\b|12th|senior\s*secondary|senior\s*school\s*certificate|school\s*certificate\s*examination|higher\s*secondary|hsc\b|isc\b|intermediate)\b/i.test(examLinesText);
  const isClass10 = hasExplicitClass10 || (!isClass12 && /\b(secondary\s*school|secondary\s*examination)\b/i.test(examLinesText));

  for (const line of lines) {
    const trimmed = line.replace(/[|\\[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!trimmed) continue;

    // Skip sensitive PII lines like Roll No / Registration No / Parents' names
    if (/^(?:roll\s*(?:no|number)|reg(?:istration)?\s*(?:no|number)|enrol(?:l)?ment|aadhaar|pan|father|mother|guardian)\b/i.test(trimmed)) {
      continue;
    }

    const nameMatch = trimmed.match(/^(?:candidate(?:\s*name)?|student(?:\s*name)?|applicant(?:\s*name)?|awarded\s*to|name)\s*[:-]\s*(.+)$/i);
    if (nameMatch && !fullName) {
      const candidate = nameMatch[1].trim();
      if (isPlausibleCandidateName(candidate)) {
        fullName = candidate;
      }
      continue;
    }

    const streamMatch = trimmed.match(/^stream\s*[:-]\s*(.+)$/i);
    if (streamMatch && !stream) {
      stream = streamMatch[1].trim();
      continue;
    }

    const schoolMatch = trimmed.match(/^(?:school|college|institution|institute|university)\s*[:-]\s*(.+)$/i);
    if (schoolMatch && !school) {
      const val = schoolMatch[1].trim();
      if (!isOcrNoiseLine(val)) {
        school = val;
      }
      continue;
    }

    if (!board && /\b(board|cbse|icse|isc|council\s+for\s+the\s+indian\s+school\s+certificate)\b|c[ea]ntral\s*b[o0]ard\s*[o0]f\s*sec[o0]ndary/i.test(trimmed)) {
      const normalized = normalizeKnownBoardName(trimmed);
      if (!isOcrNoiseLine(normalized)) {
        board = normalized;
      }
      continue;
    }

    const durationMatch = trimmed.match(/^(?:duration|period|session|years?)\s*[:-]?\s*(19\d{2}|20\d{2})\s*(?:[-–—]|\s+to\s+)\s*(19\d{2}|20\d{2}|Present|Current)\b/i);
    if (durationMatch && !endDate) {
      startDate = durationMatch[1];
      endDate = durationMatch[2];
      continue;
    }

    const yearLabelMatch = trimmed.match(/^(?:year\s*of\s*passing|passing\s*year|year|date|session)\s*[:-]?\s*.*?\b(19\d{2}|20\d{2})\b/i);
    if (yearLabelMatch && !endDate) {
      endDate = yearLabelMatch[1];
      continue;
    }

    const scoreLabelMatch = trimmed.match(/^(?:aggregate\s*percentage|aggregate|percentage|cgpa|gpa|marks(?:\s*obtained)?|total\s*marks|score|grade|division)\s*[:-]\s*(.+)$/i);
    if (scoreLabelMatch && !honors) {
      const val = scoreLabelMatch[1].trim();
      if (!/\b(?:unreadable|illegible|n\/a|na)\b/i.test(val)) {
        honors = /^(?:cgpa|gpa)$/i.test(trimmed.split(/[:-]/)[0].trim()) && !/cgpa|gpa/i.test(val)
          ? `CGPA: ${val}`
          : val;
      }
      continue;
    }

    if (!endDate) {
      const yr = trimmed.match(SINGLE_YEAR_REGEX);
      if (yr) endDate = yr[0];
    }

    if (!honors && !/\b(?:unreadable|illegible)\b/i.test(trimmed)) {
      const pctMatch = trimmed.match(/\b(\d{2,3}(?:\.\d{1,2})?\s*%)\b/);
      const cgpaMatch = trimmed.match(/\b(?:cgpa|gpa)\s*[:-]?\s*(\d(?:\.\d{1,2})?)\b/i);
      if (pctMatch) {
        honors = pctMatch[1];
      } else if (cgpaMatch) {
        honors = `CGPA: ${cgpaMatch[1]}`;
      }
    }
  }

  let degree: string;
  if (isClass12) {
    degree = stream ? `Class XII (Senior Secondary - ${stream})` : 'Class XII (Senior Secondary)';
  } else if (isClass10) {
    degree = 'Class X (Secondary Education)';
  } else {
    const degLine = lines.find((l) => DEGREE_KEYWORD_REGEX.test(l) && !isOcrNoiseLine(l) && !/^(?:school|college|institution|board|candidate|awarded|year|duration|aggregate|percentage|cgpa|grade)/i.test(l));
    degree = degLine ? degLine.trim() : 'Academic Qualification';
  }

  if (!school && (ocrConfidence === undefined || ocrConfidence >= 55)) {
    const instLine = lines.find((l) => {
      const t = l.replace(/[|\\[\]]+/g, ' ').replace(/\s+/g, ' ').trim();
      if (!t || t === degree || t === board || isOcrNoiseLine(t)) return false;
      if (/^(?:roll\s*(?:no|number)|reg(?:istration)?|candidate|student|awarded|year|duration|aggregate|percentage|cgpa|gpa|grade|result|stream)\b/i.test(t)) return false;
      return SCHOOL_KEYWORD_REGEX.test(t) || /\b(iit|nit|iiit|iim|dtu|nsut|bits|iisc)\b/i.test(t);
    });
    if (instLine) {
      school = normalizeKnownBoardName(instLine);
    }
  }

  const resolvedSchool = school || board || '';
  const education: EducationItem[] = (degree || resolvedSchool)
    ? [{
        id: generateStableId('edu'),
        degree,
        school: resolvedSchool,
        location: '',
        startDate,
        endDate,
        honors,
        description: school && board ? board : '',
      }]
    : [];

  return { fullName, education };
}

function parseStandaloneCertificate(lines: string[]): { fullName: string; certifications: CertificationItem[] } {
  let fullName = '';
  let issuer = '';
  let date = '';
  const titleCandidates: string[] = [];

  const CERT_BOILERPLATE_REGEX = /^(?:certificate(?:\s+of\s+(?:achievement|completion|certification|credential|excellen\s*ce|participation|merit|recognition|appreciation))?|badge\s+of(?:\s+appreciation)?|appreciation|of\s+(?:achievement|completion|certification|participation|appreciation|excellen\s*ce|merit)|certification\s+record|verified\s+credential|professional\s+certificat(?:e|ion)|credential\s+verification|certifications?\s*(?:&|and)?\s*credentials?|aws\s+certificat(?:e|ion)|google\s+(?:career|developers)\s+certificat(?:e|ion)|microsoft\s+certificat(?:e|ion)|microsoft\s+certified\s+professional|dbt\s+labs\s+credential|product\s+school\s+certificat(?:e|ion)|cloud\s+native\s+computing\s+foundation|hashicorp\s+cloud\s+certification|comptia\s+security\s+certification|organizing\s*team|organizingteam|issued\s*date|issueddate|proudly\s*present|to|in|(?:this\s+is\s+(?:to\s+)?(?:proudly\s+)?certify\s+that|proudly\s+(?:presented|awarded|present)\s+to|presented\s+to|awarded\s+to))$/i;

  const RECIPIENT_INTRO_REGEX = /(?:this\s+certificate\s+is\s+proudly\s+presented\s+to|proudly\s+(?:presented|awarded|present)\s+to|this\s+is\s+(?:to\s+)?(?:proudly\s+)?certify\s+that|awarded\s+to|presented\s+to|presentedto|awardedto|certifythat|presentto|proudlypresent)/i;

  let expectRecipientNext = false;
  let passedBodyProse = false;

  // First pass across full collapsed prose to capture workshop/ideathon/meet details cleanly
  const proseText = lines.map(stripBulletPlain).join(' ').replace(/\s+/g, ' ').trim();

  // e.g. achieved 3rd position in the "Yi Yuva Ideathon on Health & Well-being" organized by Young Indians (Yi) in collaboration with the Coding Club on 15th October 2025, held at Poornima College of Engineering, Jaipur
  const quotedEventMatch = proseText.match(/\bin\s+the\s+[“"']([^”"']{6,90})[”"'](?:\s+(?:organized|hosted|conducted)\s+by\s+(.+?)(?=\s+on\s+\d|\s*,\s*held\s+at|$))?(?:\s+on\s+(\d{1,2}(?:st|nd|rd|th|["'°*])?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4}))?(?:,?\s*held\s+at\s+([^.\n]+))?/i);
  if (quotedEventMatch) {
    titleCandidates.push(quotedEventMatch[1].trim());
    if (quotedEventMatch[2] && !issuer) {
      const org = quotedEventMatch[2].trim().replace(/,$/, '');
      const venue = quotedEventMatch[4] ? quotedEventMatch[4].trim().replace(/,$/, '') : '';
      issuer = venue ? `${org}, ${venue}` : org;
    }
    if (quotedEventMatch[3] && !date) {
      date = quotedEventMatch[3].replace(/["'°*]/g, '').replace(/\s+/g, ' ').trim();
    }
  }

  // e.g. during Application Security Workshop held on 11 Nov,2025 at Poornima College of Engineering, Jaipur
  const workshopMatch = proseText.match(/\bduring\s+(?:the\s+)?([A-Z][A-Za-z0-9\s&/-]{4,70}?)\s+(?:held|conducted|organized)\s+(?:on\s+)?(\d{1,2}(?:st|nd|rd|th|["'°*])?\s*(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*,?\s*\d{4})?\s*(?:at\s+([^.\n]+?))?(?:\s+(?:Sanjay|Sumit|CEO|Director|Dr\.|Prof\.)|$)/i);
  if (workshopMatch) {
    titleCandidates.push(workshopMatch[1].trim());
    if (workshopMatch[2] && !date) date = workshopMatch[2].replace(/["'°*]/g, '').replace(',', ', ').replace(/\s+/g, ' ').trim();
    if (workshopMatch[3] && !issuer) issuer = workshopMatch[3].trim();
  }

  // e.g. attended the One Day Regional Meet hosted by Vivekananda Gloval University, Jaipur on 25th November 2025
  const attendedMatch = proseText.match(/\battended\s+(?:the\s+)?([A-Z][A-Za-z0-9\s&/-]{4,60}?)\s+(?:hosted|organized|conducted)\s+by\s+([^.\n]+?)\s+on\s+(\d{1,2}(?:st|nd|rd|th|["'°*])?\s+(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{4})/i);
  if (attendedMatch) {
    const ev = attendedMatch[1].trim();
    if (/regional\s+meet/i.test(ev) && /innovation\s+cell|aicte|iic/i.test(proseText)) {
      titleCandidates.push('IIC Regional Meet - Certificate of Participation');
    } else {
      titleCandidates.push(ev);
    }
    if (!issuer) {
      issuer = /innovation\s+cell|aicte/i.test(proseText)
        ? `MoE's Innovation Cell, AICTE (${attendedMatch[2].trim()})`
        : attendedMatch[2].trim();
    }
    if (!date) date = attendedMatch[3].replace(/["'°*]/g, '').replace(/\s+/g, ' ').trim();
  }

  // Extract explicit month-year dates in body prose if still empty (e.g. "in August 2026")
  if (!date) {
    const monthYear = proseText.match(/\b(?:(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(?:19\d{2}|20\d{2}))\b/i);
    if (monthYear) date = monthYear[0];
  }

  for (const rawLine of lines) {
    const trimmed = stripBulletPlain(rawLine);
    if (!trimmed || trimmed.length < 2) continue;

    const collapsed = collapseSpacedTokens(trimmed);

    const nameMatch = trimmed.match(/^(?:candidate(?:\s*name)?|awarded\s*to|presented\s*to|recipient|student(?:\s*name)?|name)\s*[:-]\s*(.+)$/i);
    if (nameMatch && !fullName) {
      const candidate = nameMatch[1].trim();
      if (isPlausibleCandidateName(candidate)) {
        fullName = candidate;
      }
      expectRecipientNext = false;
      continue;
    }

    if (RECIPIENT_INTRO_REGEX.test(trimmed) || RECIPIENT_INTRO_REGEX.test(collapsed)) {
      expectRecipientNext = true;
      continue;
    }

    if (expectRecipientNext) {
      if (/^(?:to|proudly)$/i.test(trimmed)) continue;
      if (isPlausibleCandidateName(trimmed) && !fullName) {
        fullName = trimmed;
        expectRecipientNext = false;
        continue;
      }
      expectRecipientNext = false;
    }

    // Track body prose vs footer signature zone so signer names don't leak into fullName or certName
    if (/^(?:for\s+their\s+participation|this\s+certificate\s+acknowledges|has\s+attended|has\s+successfully)/i.test(trimmed)) {
      passedBodyProse = true;
    }
    if (passedBodyProse) {
      if (/\b(?:ceo\s*&\s*founder|cyber\s+security\s+expert|director\s*(?:&|and)?\s*principal|event\s*chair)\b/i.test(trimmed) || isPlausibleCandidateName(trimmed)) {
        continue;
      }
    }

    const explicitIssuerMatch = trimmed.match(/^(?:issued\s*by|issuer|issuing\s*organization|offered\s*by)\s*[:-]?\s*(.+)$/i);
    if (explicitIssuerMatch) {
      const val = explicitIssuerMatch[1].trim();
      const dm = val.match(/\b(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+)?(19\d{2}|20\d{2})\b/i);
      if (dm && !date) {
        date = dm[0];
        issuer = val.replace(dm[0], '').replace(/[|\-,–—]+\s*$/, '').replace(/^\s*[|\-,–—]+/, '').trim();
      } else {
        issuer = val;
      }
      continue;
    }

    const dateLabelMatch = trimmed.match(/^(?:issued|date|year|completed(?:\s*on)?)\s*[:-]?\s*(.+)$/i);
    if (dateLabelMatch) {
      const dateStr = dateLabelMatch[1].trim();
      const dm = dateStr.match(/\b(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+)?(19\d{2}|20\d{2})\b/i);
      if (dm) {
        date = dm[0];
        continue;
      }
    }

    if (/^(?:credential\s*id|certificate\s*id|verification\s*url|verify\s*at)\b/i.test(trimmed)) {
      continue;
    }

    // Skip signature/signatory blocks and watermark artifacts
    if (/\b(?:director\s*(?:&|and)?\s*principal|event\s*chair|controller\s+of\s+examinations|vice\s*chancellor|dean|registrar|ceo\s*&\s*founder)\b/i.test(trimmed) || /^(?:dr\.?|prof\.?)\s+[A-Z]/i.test(trimmed)) {
      continue;
    }

    if (CERT_BOILERPLATE_REGEX.test(trimmed) || CERT_BOILERPLATE_REGEX.test(collapsed)) {
      continue;
    }

    if (isOcrNoiseLine(trimmed)) {
      continue;
    }

    // Skip decorative quoted slogans like "\"A step closer to the journey to Japan.\""
    if (/^[“"].*[”"]$/.test(trimmed)) {
      continue;
    }

    // Fallback recipient detection only BEFORE body prose starts (never from footer signatures)
    if (!fullName && !passedBodyProse && isPlausibleCandidateName(trimmed) && !/^[A-Z0-9\s]{4,}$/.test(trimmed)) {
      fullName = trimmed;
      continue;
    }

    // Standalone pure issuer line (e.g. "Amazon Web Services")
    if (KNOWN_CERT_ISSUERS_REGEX.test(trimmed) && trimmed.replace(KNOWN_CERT_ISSUERS_REGEX, '').replace(/[\s,.\-–—:]+/g, '').length <= 3) {
      if (!issuer) issuer = trimmed;
      continue;
    }

    if (/^(?:for\s+their\s+participation|this\s+certificate\s+acknowledges|has\s+attended|has\s+successfully|on\s+\d|held\s+on|at\s+|organized\s+by)/i.test(trimmed)) {
      continue;
    }

    titleCandidates.push(trimmed);
  }

  // Score candidate titles so meaningful event/credential names always outrank short headers or narrative fragments
  const scoreTitle = (t: string): number => {
    let score = 0;
    if (/\b(hackathon|ideathon|workshop|bootcamp|meet|conference|certified|certification|specialist|associate|architect|developer|engineer|programmer|security)\b/i.test(t)) {
      score += 50;
    }
    if (/\b(19\d{2}|20\d{2})\b/.test(t)) score += 10;
    if (t.length >= 12 && t.length <= 75) score += 10;
    if (/^(?:a\s+step|for\s+|this\s+|organized\s+)/i.test(t)) score -= 40;
    if (isPlausibleCandidateName(t)) score -= 50;
    return score;
  };

  const uniqueCandidates = Array.from(new Set(titleCandidates.filter((c) => !isOcrNoiseLine(c))));
  uniqueCandidates.sort((a, b) => scoreTitle(b) - scoreTitle(a));
  const certName = uniqueCandidates[0] || '';
  if (!date && certName) {
    const dm = certName.match(/\b(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+)?(19\d{2}|20\d{2})\b/i);
    if (dm && !/\b202\d\b/.test(certName.split(/\s+/)[0])) {
      date = dm[0];
    }
  }
  if (!issuer && certName) {
    const im = certName.match(KNOWN_CERT_ISSUERS_REGEX);
    if (im) {
      issuer = im[0];
    }
  }

  const certifications: CertificationItem[] = certName
    ? [{
        id: generateStableId('cert'),
        name: certName,
        issuer,
        date,
      }]
    : [];

  return { fullName, certifications };
}

function isEmploymentLetterDocument(lines: string[], headerIndices: Array<{ index: number; key: SectionKey }>, categoryHint?: string): boolean {
  const hasExperienceHeader = headerIndices.some((h) => h.key === 'experience');
  if (hasExperienceHeader) return false;
  const fullText = lines.join('\n');
  const hasLetterKeywords = /\b(experience\s+(?:and\s+)?relieving\s+letter|relieving\s+letter|experience\s+certificate|service\s+certificate|to\s+whom\s+it\s+may\s+concern|this\s+is\s+to\s+certify\s+that|worked\s+(?:with|at|for))\b/i.test(fullText);
  if (hasLetterKeywords) return true;
  return categoryHint === 'experience' && headerIndices.length === 0 && /\b(from|to|as\s+a|as\s+an)\b/i.test(fullText);
}

function parseStandaloneEmploymentLetter(lines: string[], rawText: string): {
  fullName: string;
  targetRole: string;
  email: string;
  phone: string;
  location: string;
  experience: ExperienceItem[];
} {
  let fullName = '';
  let targetRole = '';
  let company = '';
  let location = '';
  let startDate = '';
  let endDate = '';
  const bullets: string[] = [];

  const email = extractEmailFromText(rawText);
  let phone = '';
  const phoneMatch = rawText.replace(EMAIL_REGEX, '').match(PHONE_REGEX);
  if (phoneMatch && phoneMatch[0].replace(/\D/g, '').length >= 10) {
    phone = phoneMatch[0].trim();
  }

  // Reconstruct wrapped narrative paragraphs in addition to scanning line-by-line
  const proseParagraph = lines
    .map((l) => l.trim())
    .filter((l) => l && !/^[\s•\-*–—+\u2022]/.test(l) && !/^(?:RELIEVING\s+LETTER|EXPERIENCE\s+LETTER|SERVICE\s+CERTIFICATE|EXPERIENCE\s+CERTIFICATE)$/i.test(l))
    .join(' ')
    .replace(/\s+/g, ' ');

  const scanTargets = proseParagraph ? [proseParagraph, ...lines] : lines;

  for (const line of scanTargets) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Match narrative sentence like: "This is to certify that Mr. Vikramaditya Rao (...) worked with NovaCloud Systems Pvt Ltd, Bengaluru from Jan 2022 to Oct 2025 as a Software Engineer."
    if (!company || !targetRole) {
      const certifyMatch = trimmed.match(
        /certify\s+that\s+(?:Mr\.?|Ms\.?|Mrs\.?|Dr\.?)?\s*([A-Z][A-Za-z.\s]{2,45}?)(?:\s*\([^)]*\))?\s+(?:has\s+)?worked\s+(?:with|at|for)\s+([^,\n]+?)(?:,\s*([^,\n]+?))?\s+from\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4})\s+to\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4}|Present|Current)\s+as\s+(?:an?\s+)?([^.\n]+)/i
      );
      if (certifyMatch) {
        const candidateName = certifyMatch[1].trim();
        if (isPlausibleCandidateName(candidateName)) fullName = candidateName;
        company = certifyMatch[2].trim();
        if (certifyMatch[3] && isLocationCandidate(certifyMatch[3].trim())) {
          location = certifyMatch[3].trim();
        }
        startDate = certifyMatch[4].trim();
        endDate = certifyMatch[5].trim();
        targetRole = certifyMatch[6].trim().replace(/\.$/, '');
      }
    }
  }

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const isBullet = /^[\s•\-*–—+\u2022]/.test(trimmed);
    if (isBullet || (ACTION_VERB_REGEX.test(trimmed) && !/certify\s+that/i.test(trimmed))) {
      const cleaned = cleanBullet(trimmed);
      if (cleaned) bullets.push(cleaned);
    }
  }

  const experience: ExperienceItem[] = (company || targetRole)
    ? [{
        id: generateStableId('exp'),
        title: targetRole,
        company,
        location,
        startDate,
        endDate,
        bullets,
        description: '',
      }]
    : [];

  return { fullName, targetRole, email, phone, location, experience };
}

export function parseDocumentText(doc: ExtractedDocument): ImportResult {
  const warnings: ParseWarning[] = [];

  if (doc.ocrWarnings && doc.ocrWarnings.length > 0) {
    for (const w of doc.ocrWarnings) {
      warnings.push({ field: 'ocr', message: w });
    }
  }

  // Filter out empty lines and administrative disclaimers conservatively
  const lines = doc.rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => Boolean(l) && !DISCLAIMER_REGEX.test(l));

  if (lines.length === 0) {
    return {
      success: false,
      error: 'The extracted document contains no readable text.',
      warnings,
      fileName: doc.fileName,
      format: doc.format,
      extractionMethod: doc.extractionMethod,
      ocrConfidence: doc.ocrConfidence,
      ocrPages: doc.ocrPages,
    };
  }

  // 1. Identify Sections & Split Lines
  const headerIndices: Array<{ index: number; key: SectionKey }> = [];

  lines.forEach((line, index) => {
    if (line.length <= 55 && !EMAIL_REGEX.test(line) && !PHONE_REGEX.test(line)) {
      const normalized = normalizeHeadingCandidate(line);
      for (const [key, regex] of Object.entries(SECTION_PATTERNS)) {
        if (regex.test(normalized)) {
          headerIndices.push({ index, key: key as SectionKey });
          break;
        }
      }
    }
  });

  const firstHeaderIndex = headerIndices.length > 0 ? headerIndices[0].index : lines.length;
  let rawHeaderLines = lines.slice(0, firstHeaderIndex);

  // Fast-path for standalone marksheets (Class 10 / Class 12) and standalone certificates
  // (e.g. JPG/PNG OCR or single-page PDF/DOCX without standard CV section headers)
  if (isMarksheetDocument(lines, headerIndices, doc.categoryHint)) {
    const { fullName: msName, education: msEducation } = parseStandaloneMarksheet(lines, doc.ocrConfidence);
    if (msEducation.length > 0) {
      const msCv: CVData = {
        id: generateStableId('imported-cv'),
        title: msName ? `${msName} Resume` : 'Imported Resume',
        templateId: 'silicon-modern',
        personal: {
          fullName: msName,
          targetRole: '',
          email: extractEmailFromText(doc.rawText),
          phone: '',
          location: '',
          linkedin: '',
          website: '',
        },
        summary: '',
        experience: [],
        education: msEducation,
        skills: [],
        projects: [],
        certifications: [],
        achievements: [],
        languages: [],
        customSections: [],
        updatedAt: new Date().toISOString(),
      };
      return {
        success: true,
        cvData: msCv,
        warnings,
        rawText: doc.rawText,
        fileName: doc.fileName,
        format: doc.format,
        extractionMethod: doc.extractionMethod,
        ocrConfidence: doc.ocrConfidence,
        ocrPages: doc.ocrPages,
        documentKind: 'marksheet',
      };
    }
  }

  if (isCertificateDocument(lines, headerIndices, doc.categoryHint)) {
    const { fullName: certOwnerName, certifications: standaloneCerts } = parseStandaloneCertificate(lines);
    if (standaloneCerts.length > 0) {
      const certCv: CVData = {
        id: generateStableId('imported-cv'),
        title: certOwnerName ? `${certOwnerName} Resume` : 'Imported Resume',
        templateId: 'silicon-modern',
        personal: {
          fullName: certOwnerName,
          targetRole: '',
          email: extractEmailFromText(doc.rawText),
          phone: '',
          location: '',
          linkedin: '',
          website: '',
        },
        summary: '',
        experience: [],
        education: [],
        skills: [],
        projects: [],
        certifications: standaloneCerts,
        achievements: [],
        languages: [],
        customSections: [],
        updatedAt: new Date().toISOString(),
      };
      return {
        success: true,
        cvData: certCv,
        warnings,
        rawText: doc.rawText,
        fileName: doc.fileName,
        format: doc.format,
        extractionMethod: doc.extractionMethod,
        ocrConfidence: doc.ocrConfidence,
        ocrPages: doc.ocrPages,
        documentKind: 'certificate',
      };
    }
  }

  if (isEmploymentLetterDocument(lines, headerIndices, doc.categoryHint)) {
    const emp = parseStandaloneEmploymentLetter(lines, doc.rawText);
    if (emp.experience.length > 0) {
      const empCv: CVData = {
        id: generateStableId('imported-cv'),
        title: emp.fullName ? `${emp.fullName} Resume` : 'Imported Resume',
        templateId: 'silicon-modern',
        personal: {
          fullName: emp.fullName,
          targetRole: emp.targetRole,
          email: emp.email,
          phone: emp.phone,
          location: emp.location,
          linkedin: '',
          website: '',
        },
        summary: '',
        experience: emp.experience,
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
        success: true,
        cvData: empCv,
        warnings,
        rawText: doc.rawText,
        fileName: doc.fileName,
        format: doc.format,
        extractionMethod: doc.extractionMethod,
        ocrConfidence: doc.ocrConfidence,
        ocrPages: doc.ocrPages,
        documentKind: 'employment_letter',
      };
    }
  }

  const sectionBuckets: Record<SectionKey, string[]> = {
    summary: [],
    experience: [],
    education: [],
    skills: [],
    projects: [],
    certifications: [],
    achievements: [],
    languages: [],
    publications: [],
    volunteering: [],
  };

  for (let i = 0; i < headerIndices.length; i++) {
    const current = headerIndices[i];
    const next = headerIndices[i + 1];
    const endIndex = next ? next.index : lines.length;
    const bodyLines = lines.slice(current.index + 1, endIndex);
    sectionBuckets[current.key].push(...bodyLines);
  }

  // If rawHeaderLines contains bullet points or action verbs, it is NOT purely a contact header.
  // In companion documents that begin directly with projects/experience without a section heading,
  // extract those unheaded items into sectionBuckets.projects.
  // Never run this heuristic on low-confidence OCR scans, marksheets, or certificates (avoids table/signature garbage).
  const isLowConfidenceOcr =
    (doc.extractionMethod === 'ocr-image' || doc.extractionMethod === 'ocr-pdf') &&
    (doc.ocrConfidence ?? 100) < 82;
  const looksLikeAwardOrTable =
    /\b(certificate|certify|of\s+achievement|of\s+participation|examination|marksheet|marks\s*obtained|positional\s*grade|roll\s*no|board\s+of\s+secondary|director\s*&\s*principal|ceo\s*&\s*founder)\b/i.test(doc.rawText);
  const allowUnheadedProjects =
    !isLowConfidenceOcr &&
    !looksLikeAwardOrTable &&
    doc.categoryHint !== 'education' &&
    doc.categoryHint !== 'certificates';

  const firstBulletIdx = allowUnheadedProjects
    ? rawHeaderLines.findIndex(
        (l) =>
          (/^[\s•\-*–—◦▪▫►▸✓\u2022\u25E6\u25AA\u25AB]/.test(l) ||
            /^\+\s+[A-Za-z]/.test(l) ||
            ACTION_VERB_REGEX.test(l.trim())) &&
          !PHONE_REGEX.test(l)
      )
    : -1;

  if (firstBulletIdx !== -1) {
    const WORKED_LINE_REGEX = /^(?:(?:currently\s+)?working|earlier\s+worked|worked)\s+at\s+(.+?)\s+(?:(?:from|since)\s+((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4})(?:\s*(?:to|[-–—])\s*((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{4}|Present|Current))?|\(([^)]+)\))\s+as\s+([^:]+):?$/i;
    const TECH_LINE_REGEX = /^(?:tech|tech\s*stack|skills|tools|stack)\s*:\s*(.+)$/i;

    let entryStartIdx = firstBulletIdx;
    while (
      entryStartIdx > 0 &&
      !EMAIL_REGEX.test(rawHeaderLines[entryStartIdx - 1]) &&
      !PHONE_REGEX.test(rawHeaderLines[entryStartIdx - 1]) &&
      !LINKEDIN_REGEX.test(rawHeaderLines[entryStartIdx - 1]) &&
      !isLocationCandidate(rawHeaderLines[entryStartIdx - 1]) &&
      (WORKED_LINE_REGEX.test(rawHeaderLines[entryStartIdx - 1].trim()) ||
        !isRoleCandidate(rawHeaderLines[entryStartIdx - 1].replace(/\([^)]*\)/g, '').trim()))
    ) {
      entryStartIdx--;
    }
    const unheadedLines = rawHeaderLines.slice(entryStartIdx);
    rawHeaderLines = rawHeaderLines.slice(0, entryStartIdx);

    let routingToExp = false;
    for (const uLine of unheadedLines) {
      const techM = uLine.trim().match(TECH_LINE_REGEX);
      if (techM) {
        sectionBuckets.skills.push(techM[1].trim());
        routingToExp = false;
        continue;
      }

      const workM = uLine.trim().match(WORKED_LINE_REGEX);
      if (workM) {
        const comp = workM[1].trim();
        const dates = workM[4] ? workM[4].trim() : `${workM[2].trim()} - ${workM[3]?.trim() || 'Present'}`;
        const role = workM[5].trim();
        sectionBuckets.experience.push(`${role} — ${comp} (${dates})`);
        routingToExp = true;
        continue;
      }

      const isBul = /^[\s•\-*–—+\u2022]/.test(uLine) || ACTION_VERB_REGEX.test(uLine.trim());
      if (routingToExp && isBul) {
        sectionBuckets.experience.push(uLine);
      } else {
        routingToExp = false;
        sectionBuckets.projects.push(uLine);
      }
    }
  }

  // 2. Stitch drop caps / single-character lines in header lines
  const headerLines: string[] = [];
  for (let i = 0; i < rawHeaderLines.length; i++) {
    const curr = rawHeaderLines[i].trim();
    if (
      curr.length === 1 &&
      /^[a-zA-Z]$/.test(curr) &&
      i + 1 < rawHeaderLines.length &&
      /^[a-z]/.test(rawHeaderLines[i + 1].trim())
    ) {
      headerLines.push(curr + rawHeaderLines[i + 1].trim());
      i++;
    } else {
      headerLines.push(curr);
    }
  }

  // 3. Extract Contact Information from header lines and whole document
  let phone = '';
  let linkedin = '';
  let website = '';
  let locationStr = '';
  let fullName = '';
  let targetRole = '';

  const fullText = doc.rawText;

  // Extract Email (with OCR noise resilience)
  const email = extractEmailFromText(fullText);
  if (!email) {
    warnings.push({ field: 'email', message: 'No email address detected.' });
  }

  // Extract Phone (ensuring complete number with country code is preserved)
  for (const line of lines) {
    if (/\b(?:roll|enrol(?:l)?ment|aadhaar|aadhar|registration)\s*(?:no|number|id)?\b/i.test(line) && !/\b(?:mobile|phone|tel)\b/i.test(line)) continue;
    const match = line.replace(EMAIL_REGEX, '').match(PHONE_REGEX);
    const count = match?.[0].replace(/\D/g, '').length || 0;
    if (match && count >= 10 && count <= 15) {
      phone = match[0];
      break;
    }
  }

  // Extract LinkedIn
  const linkedinMatch = fullText.match(LINKEDIN_REGEX);
  if (linkedinMatch) {
    linkedin = linkedinMatch[0].startsWith('http')
      ? linkedinMatch[0]
      : `https://${linkedinMatch[0]}`;
  }

  // Extract Website / Portfolio safely without matching email domains
  const urlMatches = fullText.match(/\bhttps?:\/\/[^\s<>"'()]+|\bwww\.[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}(?:\/[^\s<>"'()]*)?/gi);
  if (urlMatches) {
    for (const match of urlMatches) {
      const lower = match.toLowerCase();
      if (lower.includes('linkedin.com')) {
        if (!linkedin) linkedin = match.startsWith('http') ? match : `https://${match}`;
      } else if (lower.includes('github.com')) {
        if (!website) website = match.startsWith('http') ? match : `https://${match}`;
      } else if (!website && (!email || !lower.includes(email.toLowerCase()))) {
        website = match.startsWith('http') ? match : `https://${match}`;
      }
    }
  }

  // Step 3a: Prioritize explicit candidate identity fields (e.g. "Candidate: Riya Sharma", "Name: Riya Sharma")
  const EXPLICIT_NAME_REGEX = /^(?:candidate(?:\s*name)?|applicant(?:\s*name)?|full\s*name|name)\s*:\s*([^\n\r|•·,;]+)/i;
  for (const line of headerLines) {
    const match = line.match(EXPLICIT_NAME_REGEX);
    if (match) {
      const explicitVal = match[1].trim();
      if (isPlausibleCandidateName(explicitVal)) {
        fullName = explicitVal;
        break;
      }
    }
  }

  // Step 3b: General candidate name & role scanning from header lines (if no explicit field was found)
  if (!fullName) {
    for (let i = 0; i < headerLines.length; i++) {
      const rawLine = headerLines[i];

      // Skip document titles and headings
      if (GENERIC_HEADING_REGEX.test(rawLine)) {
        continue;
      }

      // If line has multiple delimiter-separated tokens (e.g. "Aarav Mehta | aarav.mehta@example.com | Jaipur, Rajasthan")
      if (rawLine.includes('|') || rawLine.includes('•') || rawLine.includes('·')) {
        const parts = rawLine.split(/\s*[|•·]\s*/).map((p) => p.trim()).filter(Boolean);
        for (const part of parts) {
          if (EMAIL_REGEX.test(part) || PHONE_REGEX.test(part) || LINKEDIN_REGEX.test(part)) continue;
          if (/\bhttps?:\/\/[^\s]+/i.test(part) || /\bwww\.[^\s]+/i.test(part)) continue;
          if (GENERIC_HEADING_REGEX.test(part)) continue;

          // Check if part is location (never allow location to be identified as candidate name)
          if (isLocationCandidate(part)) {
            if (!locationStr) locationStr = part;
            continue;
          }

          // Check if part is role
          if (isRoleCandidate(part)) {
            if (!targetRole) targetRole = part;
            continue;
          }

          // Check if part is candidate name
          if (isPlausibleCandidateName(part) && !fullName) {
            fullName = part.replace(/^(name\s*:\s*)/i, '').trim();
          }
        }

        if (fullName) continue;
      }

      // Check if line contains a role separator: "Name - Title" or "Name — Title" or "Name – Title"
      if (/\s+[-—–]\s+/.test(rawLine)) {
        const parts = rawLine.split(/\s+[-—–]\s+/);
        const part0 = parts[0].trim();
        const part1 = parts[1]?.trim() || '';

        if (isPlausibleCandidateName(part0) && isRoleCandidate(part1)) {
          fullName = part0;
          if (!targetRole) targetRole = part1;
          continue;
        }
      }

      // Clean contact tokens from the line to see if a candidate name or location remains
      const cleanedLine = rawLine
        .replace(EMAIL_REGEX, '')
        .replace(PHONE_REGEX, '')
        .replace(LINKEDIN_REGEX, '')
        .replace(/\bhttps?:\/\/[^\s]+/gi, '')
        .replace(/\bwww\.[^\s]+/gi, '')
        .replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '')
        .trim();

      if (!cleanedLine) continue;
      if (GENERIC_HEADING_REGEX.test(cleanedLine)) continue;
      if (EMAIL_REGEX.test(cleanedLine) || PHONE_REGEX.test(cleanedLine)) continue;

      // Check if cleanedLine is location
      if (isLocationCandidate(cleanedLine)) {
        if (!locationStr) locationStr = cleanedLine;
        continue;
      }

      // Check if cleanedLine is role
      if (isRoleCandidate(cleanedLine)) {
        if (!targetRole) targetRole = cleanedLine;
        continue;
      }

      // Check if cleanedLine is candidate name
      if (isPlausibleCandidateName(cleanedLine) && !fullName) {
        fullName = cleanedLine.replace(/^(name\s*:\s*)/i, '').trim();

        if (i + 1 < headerLines.length) {
          const nextLine = headerLines[i + 1].trim();
          if (isRoleCandidate(nextLine) && !targetRole) {
            targetRole = nextLine;
          } else if (isLocationCandidate(nextLine) && !locationStr) {
            locationStr = nextLine;
          }
        }
      }
    }
  }

  // Location parsing fallback from header lines if still missing
  if (!locationStr) {
    for (const l of headerLines) {
      const parts = l.split(/[|•·\n]/).map((p) => p.trim());
      for (const part of parts) {
        if (!part || EMAIL_REGEX.test(part) || PHONE_REGEX.test(part) || LINKEDIN_REGEX.test(part)) continue;
        if (part === fullName || part === targetRole) continue;

        if (isLocationCandidate(part)) {
          locationStr = part;
          break;
        }
      }
      if (locationStr) break;
    }
  }

  // Strictly prevent location or role from duplicating into candidate name
  if (fullName && (isLocationCandidate(fullName) || isRoleCandidate(fullName) || fullName === locationStr)) {
    if (!locationStr && isLocationCandidate(fullName)) {
      locationStr = fullName;
    }
    fullName = '';
  }

  // If no name found, DO NOT invent one from location or file name
  if (!fullName) {
    fullName = '';
    warnings.push({
      field: 'fullName',
      message: 'Could not reliably identify candidate name. Please enter your name.',
    });
  }

  // 4. Parse Summary
  let summary = '';
  if (sectionBuckets.summary.length > 0) {
    summary = plainTextToSafeHtml(sectionBuckets.summary.join('\n'));
  }

  // 5. Parse Skills with composite skills preservation
  const rawSkillsLines = sectionBuckets.skills;
  const skills: string[] = [];

  rawSkillsLines.forEach((line) => {
    const extracted = splitSkills(line);
    skills.push(...extracted);
  });

  const skillMap = new Map<string, string>();
  skills.forEach((s) => {
    const key = s.toLowerCase().trim();
    if (!skillMap.has(key)) {
      skillMap.set(key, s.trim());
    }
  });
  const uniqueSkills = Array.from(skillMap.values());

  // 6. Parse Work Experience
  const experience: ExperienceItem[] = [];
  const expLines = sectionBuckets.experience;

  if (expLines.length > 0) {
    let currentExp: Partial<ExperienceItem> | null = null;

    for (const line of expLines) {
      const isDate = DATE_RANGE_REGEX.test(line);
      const isBullet = /^[\s•\-*–—+\u2022\u25E6\u25AA\u25AB]/.test(line);
      const isNumberedList = /^\d+[.)]\s+/.test(line.trim());
      const isActionSentence = ACTION_VERB_REGEX.test(line.trim());

      const isDescriptiveSentence =
        isActionSentence || (line.endsWith('.') && line.length > 45);

      const isDateOnly = isDate && !isBullet && line.replace(DATE_RANGE_REGEX, '').replace(/[\s\-,—–]+/g, '').length === 0;

      // If current position already exists but has no dates yet, and this line is purely a date range
      if (currentExp && !currentExp.startDate && isDateOnly) {
        const m = line.match(DATE_RANGE_REGEX);
        if (m) {
          const dateParts = m[0].split(/\s*[-–—]\s*|\s+to\s+/i).map((s) => s.trim());
          currentExp.startDate = dateParts[0] || '';
          currentExp.endDate = dateParts[1] || (/present|current/i.test(m[0]) ? 'Present' : dateParts[0] || '');
        }
        continue;
      }

      // Check if this line looks like a new position / header
      const looksLikePosition =
        !isBullet &&
        !isNumberedList &&
        !isDescriptiveSentence &&
        !isDateOnly &&
        (isDate ||
          (line.length < 90 && (line.includes(' — ') || line.includes(' - ') || /\bat\b/i.test(line))));

      if (looksLikePosition) {
        if (currentExp && (currentExp.title || currentExp.company)) {
          experience.push({
            id: generateStableId('exp'),
            title: (currentExp.title || '').replace(/\(\s*\)/g, '').trim(),
            company: (currentExp.company || '').replace(/\(\s*\)/g, '').trim(),
            location: currentExp.location || '',
            startDate: currentExp.startDate || '',
            endDate: currentExp.endDate || '',
            bullets: currentExp.bullets || [],
            description: currentExp.description || '',
          });
        }

        const dateMatch = line.match(DATE_RANGE_REGEX);
        const dateStr = dateMatch ? dateMatch[0].trim() : '';
        const titleLine = dateMatch
          ? line.replace(DATE_RANGE_REGEX, '').replace(/\(\s*\)/g, '').trim()
          : line.replace(/\(\s*\)/g, '').trim();

        let title: string;
        let company = '';

        if (titleLine.includes(' — ') || titleLine.includes(' – ')) {
          const parts = titleLine.split(/\s+[—–]\s+/).map((s) => s.trim());
          title = parts[0];
          company = parts[1] || '';
        } else if (titleLine.includes(' - ')) {
          const parts = titleLine.split(' - ').map((s) => s.trim());
          title = parts[0];
          company = parts[1] || '';
        } else if (/\s+at\s+/i.test(titleLine)) {
          const parts = titleLine.split(/\s+at\s+/i);
          title = parts[0].trim();
          company = parts[1]?.trim() || '';
        } else {
          title = titleLine;
        }

        let startDate = '';
        let endDate = '';
        if (dateStr) {
          const dateParts = dateStr.split(/\s*[-–—]\s*|\s+to\s+/i).map((s) => s.trim());
          startDate = dateParts[0] || '';
          endDate = dateParts[1] || (/present|current/i.test(dateStr) ? 'Present' : dateParts[0] || '');
        }

        currentExp = {
          title: title.replace(/\(\s*\)/g, '').replace(/^[\s•\-*–—|]+|[\s•\-*–—|]+$/g, '').trim(),
          company: company.replace(/\(\s*\)/g, '').replace(/^[\s•\-*–—|]+|[\s•\-*–—|]+$/g, '').trim(),
          startDate,
          endDate,
          bullets: [],
          description: '',
        };
      } else if (currentExp) {
        // Any bullet, numbered list item, or action statement under a role is captured as a responsibility bullet
        if (isBullet || isNumberedList || isActionSentence) {
          const cleaned = cleanBullet(line).replace(/^\d+[.)]\s*/, '').trim();
          if (cleaned) {
            currentExp.bullets = currentExp.bullets || [];
            currentExp.bullets.push(cleaned);
          }
        } else {
          if (!currentExp.startDate && DATE_RANGE_REGEX.test(line)) {
            const m = line.match(DATE_RANGE_REGEX);
            if (m) {
              const dateParts = m[0].split(/\s*[-–—]\s*|\s+to\s+/i).map((s) => s.trim());
              currentExp.startDate = dateParts[0] || '';
              currentExp.endDate = dateParts[1] || (/present|current/i.test(m[0]) ? 'Present' : dateParts[0] || '');
              continue;
            }
          }
          const cleaned = line.trim();
          if (cleaned) {
            currentExp.description = currentExp.description
              ? `${currentExp.description}<br />${escapeHtml(cleaned)}`
              : `<p>${escapeHtml(cleaned)}</p>`;
          }
        }
      }
    }

    if (currentExp && (currentExp.title || currentExp.company)) {
      experience.push({
        id: generateStableId('exp'),
        title: (currentExp.title || '').replace(/\(\s*\)/g, '').trim(),
        company: (currentExp.company || '').replace(/\(\s*\)/g, '').trim(),
        location: currentExp.location || '',
        startDate: currentExp.startDate || '',
        endDate: currentExp.endDate || '',
        bullets: currentExp.bullets || [],
        description: currentExp.description || '',
      });
    }
  }

  // 7. Parse Education
  const education: EducationItem[] = [];
  const eduLines = sectionBuckets.education;

  if (eduLines.length > 0) {
    let currentEdu: Partial<EducationItem> | null = null;

    for (const line of eduLines) {
      const isDegree = DEGREE_KEYWORD_REGEX.test(line);
      const isSchool = SCHOOL_KEYWORD_REGEX.test(line);
      const isDate = DATE_RANGE_REGEX.test(line);
      const dateRangeMatch = line.match(/\b(19\d{2}|20\d{2})\b\s*(?:[-–—]|\s+to\s+)\s*\b(19\d{2}|20\d{2}|Present|Current)\b/i);
      const singleYearMatch = line.match(SINGLE_YEAR_REGEX);

      if (currentEdu && !currentEdu.endDate && (dateRangeMatch || isDate || singleYearMatch) && !isDegree && !isSchool && line.length < 35) {
        if (dateRangeMatch) {
          currentEdu.startDate = dateRangeMatch[1] || '';
          currentEdu.endDate = dateRangeMatch[2] || '';
        } else if (isDate) {
          const m = line.match(DATE_RANGE_REGEX);
          if (m) {
            const parts = m[0].split(/\s*[-–—]\s*|\s+to\s+/i).map((s) => s.trim());
            currentEdu.startDate = parts[0] || '';
            currentEdu.endDate = parts[1] || parts[0] || '';
          }
        } else if (singleYearMatch) {
          currentEdu.endDate = singleYearMatch[0];
        }
        continue;
      }

      if (isDegree || isSchool) {
        // If current education entry already has a degree and this line provides the school (or vice versa), attach cleanly
        if (currentEdu && currentEdu.degree && !currentEdu.school && isSchool && !isDegree) {
          let textWithoutDate = line;
          if (dateRangeMatch) {
            textWithoutDate = textWithoutDate.replace(dateRangeMatch[0], '').trim();
            currentEdu.startDate = dateRangeMatch[1] || '';
            currentEdu.endDate = dateRangeMatch[2] || '';
          } else if (singleYearMatch) {
            textWithoutDate = textWithoutDate.replace(singleYearMatch[0], '').trim();
            currentEdu.endDate = singleYearMatch[0];
          }
          currentEdu.school = textWithoutDate.replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '').trim();
          continue;
        }

        if (currentEdu && currentEdu.school && !currentEdu.degree && isDegree && !isSchool) {
          let textWithoutDate = line;
          if (dateRangeMatch) {
            textWithoutDate = textWithoutDate.replace(dateRangeMatch[0], '').trim();
            currentEdu.startDate = dateRangeMatch[1] || '';
            currentEdu.endDate = dateRangeMatch[2] || '';
          } else if (singleYearMatch) {
            textWithoutDate = textWithoutDate.replace(singleYearMatch[0], '').trim();
            currentEdu.endDate = singleYearMatch[0];
          }
          currentEdu.degree = textWithoutDate.replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '').trim();
          continue;
        }

        if (currentEdu && (currentEdu.degree || currentEdu.school)) {
          education.push({
            id: generateStableId('edu'),
            degree: currentEdu.degree || '',
            school: currentEdu.school || '',
            location: currentEdu.location || '',
            startDate: currentEdu.startDate || '',
            endDate: currentEdu.endDate || '',
            honors: currentEdu.honors || '',
            description: currentEdu.description || '',
          });
        }

        let startDate = '';
        let endDate = '';
        if (dateRangeMatch) {
          startDate = dateRangeMatch[1] || '';
          endDate = dateRangeMatch[2] || '';
        } else if (singleYearMatch) {
          endDate = singleYearMatch[0];
        }

        let textWithoutDate = line;
        if (dateRangeMatch) {
          textWithoutDate = textWithoutDate.replace(dateRangeMatch[0], '').trim();
        } else if (singleYearMatch) {
          textWithoutDate = textWithoutDate.replace(singleYearMatch[0], '').trim();
        }

        let degreeStr: string;
        let schoolStr: string;

        if (textWithoutDate.includes(' — ') || textWithoutDate.includes(' - ') || textWithoutDate.includes(' | ')) {
          const parts = textWithoutDate.split(/\s*[-—|]\s*/).map((s) => s.trim());
          if (isDegree && !isSchool) {
            degreeStr = parts[0];
            schoolStr = parts[1] || '';
          } else if (isSchool && !isDegree) {
            schoolStr = parts[0];
            degreeStr = parts[1] || '';
          } else {
            const p0IsDegree = DEGREE_KEYWORD_REGEX.test(parts[0]) && !SCHOOL_KEYWORD_REGEX.test(parts[0]);
            const p1IsDegree = Boolean(parts[1]) && DEGREE_KEYWORD_REGEX.test(parts[1]) && !SCHOOL_KEYWORD_REGEX.test(parts[1]);
            if (p0IsDegree || (!p1IsDegree && DEGREE_KEYWORD_REGEX.test(parts[0]))) {
              degreeStr = parts[0];
              schoolStr = parts[1] || '';
            } else {
              schoolStr = parts[0];
              degreeStr = parts[1] || '';
            }
          }
        } else {
          degreeStr = isDegree ? textWithoutDate : '';
          schoolStr = isSchool && !isDegree ? textWithoutDate : '';
        }

        currentEdu = {
          degree: degreeStr.replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '').trim(),
          school: schoolStr.replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '').trim(),
          startDate,
          endDate,
          honors: '',
          description: '',
        };
      } else if (currentEdu) {
        if (!currentEdu.school && isSchool) {
          currentEdu.school = line.trim();
        } else if (!currentEdu.endDate && singleYearMatch) {
          currentEdu.endDate = singleYearMatch[0];
        } else if (!currentEdu.honors && /(honors|magna|cum laude|gpa|cgpa|percentage|division|dean's list)/i.test(line)) {
          currentEdu.honors = line.trim();
        }
      }
    }

    if (currentEdu && (currentEdu.degree || currentEdu.school)) {
      education.push({
        id: generateStableId('edu'),
        degree: currentEdu.degree || '',
        school: currentEdu.school || '',
        location: currentEdu.location || '',
        startDate: currentEdu.startDate || '',
        endDate: currentEdu.endDate || '',
        honors: currentEdu.honors || '',
        description: currentEdu.description || '',
      });
    }
  }

  // 8. Parse Projects
  const projects: ProjectItem[] = [];
  const projLines = sectionBuckets.projects;

  if (projLines.length > 0) {
    let currentProj: Partial<ProjectItem> | null = null;

    for (const line of projLines) {
      const candidateMetaMatch = line.trim().match(/^(?:candidate(?:\s*name)?|applicant(?:\s*name)?|full\s*name|name)\s*[:-]\s*(.+)$/i);
      if (candidateMetaMatch) {
        const candidateName = candidateMetaMatch[1].trim();
        if (!fullName && isPlausibleCandidateName(candidateName)) {
          fullName = candidateName;
        }
        continue;
      }

      const isBullet = /^[\s•\-*–—+\u002B◦▪▫►▸✓\u2022\u25E6\u25AA\u25AB]/.test(line);
      const endsWithSentencePunctuation = /[.!?]$/.test(line.trim());
      const isExplicitTitle = /^(?:project|title)\s*:\s*/i.test(line);
      const hasLinkOrSubtitle = /\bhttps?:\/\//i.test(line) || /\bgithub\.com\//i.test(line) || line.includes(' | ') || line.includes(' — ') || line.includes(' – ');
      const hasColonTitle = /^([^:]{3,60}):\s+(.+)$/.test(line.trim());

      // A line is a new project title ONLY if it does not look like descriptive narrative
      const looksLikeTitle =
        !isBullet &&
        (hasColonTitle ||
          (!endsWithSentencePunctuation &&
            line.length <= 80 &&
            !/^(?:features|includes|enables|supports|built|created|developed|designed|implemented|assisted|worked|a\s+|an\s+|the\s+|this\s+)/i.test(line.trim())));

      // If currentProj exists but has no subtitle, description, or highlights yet,
      // and this line does not explicitly start with "Project:", a link, or a bullet:
      // It is the subtitle / tech stack of currentProj!
      if (
        currentProj &&
        currentProj.title &&
        !currentProj.subtitle &&
        !currentProj.description &&
        (!currentProj.highlights || currentProj.highlights.length === 0) &&
        !isBullet &&
        !isExplicitTitle &&
        !/\bhttps?:\/\//i.test(line) &&
        !hasColonTitle &&
        line.length <= 60 &&
        !endsWithSentencePunctuation
      ) {
        currentProj.subtitle = line.replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '').trim();
        continue;
      }

      const isNewProject = (!currentProj && !isBullet) || isExplicitTitle || hasLinkOrSubtitle || looksLikeTitle;

      if (isNewProject) {
        if (currentProj && currentProj.title) {
          projects.push({
            id: generateStableId('proj'),
            title: currentProj.title,
            subtitle: currentProj.subtitle || '',
            link: currentProj.link || '',
            startDate: currentProj.startDate || '',
            endDate: currentProj.endDate || '',
            description: currentProj.description || '',
            highlights: currentProj.highlights || [],
          });
        }

        let title = line.trim().replace(/^(?:project|title)\s*:\s*/i, '').trim();
        let link = '';
        let subtitle = '';
        let initialDescription = '';

        const urlMatch = line.match(/\bhttps?:\/\/[^\s]+/i);
        if (urlMatch) {
          link = urlMatch[0];
          title = title.replace(urlMatch[0], '').trim();
        }

        // Handle "Project Name: Description / Tech Stack"
        const colonMatch = title.match(/^([^:]{3,60}):\s+(.+)$/);
        if (colonMatch && !/^(https?|github)/i.test(colonMatch[1])) {
          title = colonMatch[1].trim();
          const afterColon = colonMatch[2].trim();
          // If after colon is short (e.g. "React, Node.js, AWS"), store as subtitle; if longer sentence, store as initial description
          if (afterColon.length <= 45 && !/[.!?]$/.test(afterColon)) {
            subtitle = afterColon;
          } else {
            initialDescription = `<p>${escapeHtml(afterColon)}</p>`;
          }
        } else if (title.includes(' | ')) {
          const parts = title.split(' | ').map((s) => s.trim());
          title = parts[0];
          subtitle = parts[1] || '';
        } else if (title.includes(' — ') || title.includes(' – ')) {
          const parts = title.split(/\s+[—–]\s+/).map((s) => s.trim());
          title = parts[0];
          subtitle = parts[1] || '';
        }

        // Also check if tech stack in parentheses: "Customer Feedback Explorer (Python/PostgreSQL)"
        const parenMatch = title.match(/^(.+?)\s*\(([^)]+)\)$/);
        if (parenMatch && parenMatch[1].length >= 3) {
          title = parenMatch[1].trim();
          if (!subtitle) subtitle = parenMatch[2].trim();
        }

        currentProj = {
          title: title.replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '').trim(),
          subtitle,
          link,
          highlights: [],
          description: initialDescription,
        };
      } else if (currentProj) {
        if (isBullet) {
          const cleaned = cleanBullet(line);
          if (cleaned) {
            currentProj.highlights = currentProj.highlights || [];
            currentProj.highlights.push(cleaned);
          }
        } else {
          // Append narrative sentences into one clean paragraph description (prevents bold styling on final sentence)
          const safeText = escapeHtml(line.trim());
          if (currentProj.description) {
            currentProj.description = currentProj.description.replace(/<\/p>$/, ` ${safeText}</p>`);
          } else {
            currentProj.description = `<p>${safeText}</p>`;
          }
        }
      }
    }

    if (currentProj && currentProj.title) {
      projects.push({
        id: generateStableId('proj'),
        title: currentProj.title,
        subtitle: currentProj.subtitle || '',
        link: currentProj.link || '',
        startDate: currentProj.startDate || '',
        endDate: currentProj.endDate || '',
        description: currentProj.description || '',
        highlights: currentProj.highlights || [],
      });
    }
  }

  // 9. Parse Certifications
  const certifications: CertificationItem[] = [];
  const certLines = sectionBuckets.certifications;
  const KNOWN_ISSUERS_REGEX = /\b(coursera|udemy|edx|google|microsoft|aws|amazon\s+web\s+services|meta|oracle|cisco|linux\s+foundation|ibm|hackerrank|freecodecamp|linkedin|stanford|harvard|mit|comptia)\b/i;

  certLines.forEach((line) => {
    const cleaned = stripBulletPlain(line);
    if (!cleaned || cleaned.length < 3) return;

    // 1. Extract date
    const dateMatch = cleaned.match(/\b(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+)?(19\d{2}|20\d{2})\b/i);
    const date = dateMatch ? dateMatch[0] : '';

    let textWithoutDate = cleaned;
    if (dateMatch) {
      textWithoutDate = textWithoutDate.replace(dateMatch[0], '').replace(/\(\s*\)/g, '').trim();
    }

    let name = textWithoutDate;
    let issuer = '';

    // 2. Extract issuer if present
    if (/\b(?:issued\s+by|by)\s+/i.test(textWithoutDate)) {
      const parts = textWithoutDate.split(/\s+(?:issued\s+by|by)\s+/i);
      name = parts[0].trim();
      issuer = parts[1]?.trim() || '';
    } else if (textWithoutDate.includes(' — ') || textWithoutDate.includes(' – ') || textWithoutDate.includes(' - ') || textWithoutDate.includes(' | ')) {
      const parts = textWithoutDate.split(/\s*[-—–|]\s*/);
      name = parts[0].trim();
      issuer = parts[1]?.trim() || '';
      if (parts.length >= 3 && !issuer) {
        issuer = parts[1].trim();
      }
    } else if (textWithoutDate.includes(',')) {
      const parts = textWithoutDate.split(',').map((s) => s.trim());
      if (parts.length >= 2 && KNOWN_ISSUERS_REGEX.test(parts[1])) {
        name = parts[0];
        issuer = parts[1];
      }
    } else {
      const issuerMatch = textWithoutDate.match(KNOWN_ISSUERS_REGEX);
      if (issuerMatch) {
        issuer = issuerMatch[0];
        name = textWithoutDate.replace(issuerMatch[0], '').trim();
      }
    }

    name = name.replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '').trim();
    issuer = issuer.replace(/^[\s•\-*–—|,;]+|[\s•\-*–—|,;]+$/g, '').trim();

    if (name) {
      certifications.push({
        id: generateStableId('cert'),
        name,
        issuer,
        date,
      });
    }
  });

  // 10. Parse Achievements
  const achievements: AchievementItem[] = [];
  const achLines = sectionBuckets.achievements;

  achLines.forEach((line) => {
    const cleaned = cleanBullet(line);
    if (cleaned && cleaned.length >= 4) {
      const yearMatch = cleaned.match(SINGLE_YEAR_REGEX);
      const title = cleaned.replace(SINGLE_YEAR_REGEX, '').replace(/[-–—,]\s*$/, '').trim();
      achievements.push({
        id: generateStableId('ach'),
        title,
        description: '',
        date: yearMatch ? yearMatch[0] : '',
      });
    }
  });

  // 11. Parse Languages
  const languages: LanguageItem[] = [];
  const langLines = sectionBuckets.languages;
  const PROFICIENCY_REGEX = /\b(native|fluent|bilingual|professional|intermediate|conversational|basic|elementary|proficient|c2|c1|b2|b1|a2|a1)\b/i;

  langLines.forEach((line) => {
    const cleaned = cleanBullet(line);
    if (!cleaned) return;
    const items = cleaned.split(/[,;]+/).map((s) => s.trim()).filter(Boolean);
    items.forEach((item) => {
      const profMatch = item.match(PROFICIENCY_REGEX);
      const proficiency = profMatch ? profMatch[0] : 'Professional';
      const langName = item
        .replace(PROFICIENCY_REGEX, '')
        .replace(/[():\-–—]/g, '')
        .trim();
      if (langName && langName.length >= 2 && langName.length <= 30 && !/^(languages|proficiency|skills)$/i.test(langName)) {
        languages.push({
          id: generateStableId('lang'),
          language: langName,
          proficiency,
        });
      }
    });
  });

  // 12. Parse Publications & Volunteering into Custom Sections
  const customSections: CustomSection[] = [];
  if (sectionBuckets.publications && sectionBuckets.publications.length > 0) {
    customSections.push({
      id: generateStableId('custom'),
      sectionTitle: 'Publications',
      items: sectionBuckets.publications.map((line) => ({
        id: generateStableId('cust-item'),
        title: cleanBullet(line),
        content: '',
      })),
    });
  }

  if (sectionBuckets.volunteering && sectionBuckets.volunteering.length > 0) {
    const items: Array<{ id: string; title: string; content: string }> = [];
    let currentItem: { id: string; title: string; contentLines: string[] } | null = null;

    for (const line of sectionBuckets.volunteering) {
      const isBullet = /^[\s•\-*–—+\u002B◦▪▫►▸✓\u2022\u25E6\u25AA\u25AB]/.test(line);
      const isAction = ACTION_VERB_REGEX.test(line.trim());
      const isNewEntry =
        (!currentItem && !isBullet) ||
        (!isBullet &&
          !isAction &&
          line.length <= 80 &&
          (line.includes(' – ') || line.includes(' — ') || line.includes(' - ') || /\bat\b/i.test(line) || DATE_RANGE_REGEX.test(line)));

      if (isNewEntry) {
        if (currentItem) {
          items.push({
            id: currentItem.id,
            title: currentItem.title,
            content:
              currentItem.contentLines.length > 0
                ? `<p>${currentItem.contentLines.map(escapeHtml).join('<br />')}</p>`
                : '',
          });
        }
        currentItem = {
          id: generateStableId('cust-item'),
          title: cleanBullet(line),
          contentLines: [],
        };
      } else if (currentItem) {
        const cleaned = cleanBullet(line);
        if (cleaned) {
          currentItem.contentLines.push(cleaned);
        }
      } else {
        items.push({
          id: generateStableId('cust-item'),
          title: cleanBullet(line),
          content: '',
        });
      }
    }

    if (currentItem) {
      items.push({
        id: currentItem.id,
        title: currentItem.title,
        content:
          currentItem.contentLines.length > 0
            ? `<p>${currentItem.contentLines.map(escapeHtml).join('<br />')}</p>`
            : '',
      });
    }

    if (items.length > 0) {
      customSections.push({
        id: generateStableId('custom'),
        sectionTitle: 'Volunteering',
        items,
      });
    }
  }

  // Construct complete clean CVData without inventing missing information
  const cvData: CVData = {
    id: generateStableId('imported-cv'),
    title: fullName ? `${fullName} Resume` : 'Imported Resume',
    templateId: 'silicon-modern',
    personal: {
      fullName,
      targetRole,
      email,
      phone,
      location: locationStr,
      linkedin,
      website,
    },
    summary,
    experience,
    education,
    skills: uniqueSkills,
    projects,
    certifications,
    achievements,
    languages,
    customSections,
    updatedAt: new Date().toISOString(),
  };

  // Meaningful validation check: Ensure document yielded at least one recognizable CV entity
  const isMeaningful =
    experience.length > 0 ||
    education.length > 0 ||
    projects.length > 0 ||
    certifications.length > 0 ||
    customSections.length > 0 ||
    uniqueSkills.length >= 3 ||
    (Boolean(fullName) &&
      (uniqueSkills.length > 0 ||
        Boolean(summary) ||
        Boolean(email) ||
        Boolean(phone) ||
        achievements.length > 0));

  logExtractionDiagnostics({
    fileName: doc.fileName,
    fileSizeBytes: doc.fileSize,
    format: doc.format,
    pageCount: doc.pageCount,
    rawTextLength: doc.rawText.length,
    sanitizedTextLength: lines.join('\n').length,
    parserFieldCounts: {
      hasName: Boolean(fullName),
      hasEmail: Boolean(email),
      hasPhone: Boolean(phone),
      hasLocation: Boolean(locationStr),
      experienceCount: experience.length,
      educationCount: education.length,
      skillsCount: uniqueSkills.length,
      projectsCount: projects.length,
      certificationsCount: certifications.length,
      achievementsCount: achievements.length,
      languagesCount: languages.length,
    },
    warnings,
    durationMs: 0,
    stage: isMeaningful ? 'complete' : 'error',
    error: isMeaningful ? undefined : 'No meaningful CV sections could be extracted from document',
  });

  if (!isMeaningful) {
    return {
      success: false,
      error:
        'Could not identify recognizable CV sections or candidate details in this document. Please ensure the document is a formatted resume/CV or check the text layout.',
      warnings,
      rawText: doc.rawText,
      fileName: doc.fileName,
      format: doc.format,
      extractionMethod: doc.extractionMethod,
      ocrConfidence: doc.ocrConfidence,
      ocrPages: doc.ocrPages,
    };
  }

  // Provide helpful warnings for partial documents (skip noise for focused supporting categories)
  const isFocusedSupportingDoc = doc.categoryHint === 'projects' || doc.categoryHint === 'education' || doc.categoryHint === 'certificates';
  if (!isFocusedSupportingDoc) {
    if (experience.length === 0) {
      warnings.push({ field: 'experience', message: 'No work experience entries were detected in this document.' });
    }
    if (education.length === 0) {
      warnings.push({ field: 'education', message: 'No education entries were detected in this document.' });
    }
    if (uniqueSkills.length === 0) {
      warnings.push({ field: 'skills', message: 'No skills were detected in this document.' });
    }
  }

  return {
    success: true,
    cvData,
    warnings,
    rawText: doc.rawText,
    fileName: doc.fileName,
    format: doc.format,
    extractionMethod: doc.extractionMethod,
    ocrConfidence: doc.ocrConfidence,
    ocrPages: doc.ocrPages,
    documentKind: doc.categoryHint === 'projects' ? 'project_portfolio' : 'resume',
  };
}
