const emailPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
// Never span newlines or accept a prefix of a longer digit sequence.
const phonePattern = /(?<!\d)(?:\+\d{1,3}[ .-]?)?(?:\(\d{2,4}\)|\d)[\d .()-]{6,}\d(?!\d)/g;

function findPhone(text: string): string {
  for (const match of text.matchAll(phonePattern)) {
    const digits = match[0].replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 15) return match[0].trim();
  }
  return '';
}

export function sourceContacts(
  personal: Record<string, string>, source: string, isResume: boolean
): Record<string, string> {
  const emailInput = String(personal.email || '');
  const phoneInput = String(personal.phone || '');
  const locationInput = String(personal.location || '');
  const header = isResume ? source.split(/\r?\n/).slice(0, 24) : [];
  const emailLines = header.filter(line => emailPattern.test(line));
  const email = emailInput.match(emailPattern)?.[0] || '';
  const backedEmail = source && (!email || !source.toLowerCase().includes(email.toLowerCase()))
    ? (emailLines[0]?.match(emailPattern)?.[0] || source.match(emailPattern)?.[0] || '') : email;
  const relevantLines = header.filter(line => emailLines.includes(line) || /\b(phone|tel|mobile|contact)\b/i.test(line) || /^\s*\+\d/.test(line));
  const phoneFromHeader = relevantLines.map(line => findPhone(line.replace(emailPattern, ''))).find(Boolean);
  const proposedPhone = findPhone(phoneInput) || findPhone(emailInput.replace(emailPattern, ''));
  const digits = (value: string) => value.replace(/\D/g, '');
  const supportedPhone = !source || source.split(/\r?\n/).some(line =>
    [...line.matchAll(phonePattern)].some(match => digits(match[0]) === digits(proposedPhone)));
  const phone = phoneFromHeader || (supportedPhone ? proposedPhone : '');
  const location = locationInput.replace(emailPattern, '').replace(phonePattern, '')
    .replace(/^[\s|•·,;:/-]+|[\s|•·,;:/-]+$/g, '').trim();
  const verifiedLocation = !source || flatten(source).includes(flatten(location));
  return { ...personal, email: backedEmail, phone, location: verifiedLocation ? location : '' };
}

export function flatten(value: string): string {
  return value.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}
