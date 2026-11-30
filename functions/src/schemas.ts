/**
 * JSON Schemas for Gemini 3.5 Flash-Lite Structured Outputs
 * Compatible with the official @google/genai SDK responseSchema
 */

export const PASS_A_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    documentType: {
      type: 'string',
      enum: [
        'resume',
        'marksheet_10th',
        'marksheet_12th',
        'degree_certificate',
        'transcript',
        'employment_letter',
        'certification',
        'project_portfolio',
        'other',
      ],
      description: 'The classified type and primary purpose of this document.',
    },
    confidence: {
      type: 'number',
      description: 'Overall classification confidence between 0 and 1.',
    },
    extractedData: {
      type: 'object',
      properties: {
        personal: {
          type: 'object',
          properties: {
            fullName: { type: 'string' },
            targetRole: { type: 'string', description: 'Explicit candidate target role or stated title. Leave blank if unstated.' },
            email: { type: 'string', description: 'Exact verbatim email address as printed in document. NEVER alter .test to .com.' },
            phone: { type: 'string' },
            location: { type: 'string' },
            linkedin: { type: 'string' },
            website: { type: 'string', description: 'Personal homepage/portfolio URL. Must NEVER be an email address or email domain.' },
          },
        },
        summary: { type: 'string' },
        education: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              degree: { type: 'string', description: 'Degree name, or Class X/XII secondary qualification' },
              school: { type: 'string', description: 'School, College, University or Board name' },
              location: { type: 'string' },
              startDate: { type: 'string' },
              endDate: { type: 'string', description: 'Year or Month Year of completion' },
              honors: { type: 'string', description: 'Percentage, CGPA, GPA, or Division' },
              description: { type: 'string' },
            },
            required: ['degree', 'school', 'endDate'],
          },
        },
        experience: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string', description: 'Job Title or Role' },
              company: { type: 'string', description: 'Company or Organization name' },
              location: { type: 'string' },
              startDate: { type: 'string' },
              endDate: { type: 'string' },
              bullets: {
                type: 'array',
                items: { type: 'string' },
                description: 'Accomplishment bullet points starting with strong action verbs',
              },
              description: { type: 'string' },
            },
            required: ['title', 'company', 'startDate', 'endDate', 'bullets'],
          },
        },
        projects: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              subtitle: { type: 'string' },
              link: { type: 'string' },
              startDate: { type: 'string' },
              endDate: { type: 'string' },
              description: { type: 'string' },
              highlights: { type: 'array', items: { type: 'string' } },
            },
            required: ['title', 'description'],
          },
        },
        certifications: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Certification or Credential name' },
              issuer: { type: 'string', description: 'Issuing Organization (e.g. AWS, Microsoft, Coursera)' },
              date: { type: 'string', description: 'Date of issuance or validity' },
              url: { type: 'string' },
              credentialId: { type: 'string', description: 'Optional verification ID' },
            },
            required: ['name', 'issuer'],
          },
        },
        achievements: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              description: { type: 'string' },
              date: { type: 'string' },
            },
            required: ['title', 'description'],
          },
        },
        skills: {
          type: 'array',
          items: { type: 'string' },
        },
        languages: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              language: { type: 'string' },
              proficiency: { type: 'string' },
            },
            required: ['language', 'proficiency'],
          },
        },
      },
    },
    evidence: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          field: { type: 'string' },
          snippet: { type: 'string' },
          pageNumber: { type: 'integer' },
          confidence: { type: 'number' },
        },
        required: ['field', 'snippet', 'confidence'],
      },
    },
    warnings: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: ['documentType', 'confidence', 'extractedData', 'evidence'],
};

export const PASS_B_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    personal: {
      type: 'object',
      properties: {
        fullName: { type: 'string' },
        targetRole: { type: 'string', description: 'Explicit candidate target role or stated title. Leave blank if unstated.' },
        email: { type: 'string' },
        phone: { type: 'string' },
        location: { type: 'string' },
        linkedin: { type: 'string' },
        website: { type: 'string', description: 'Personal homepage/portfolio URL. Must NEVER be an email address or email domain.' },
      },
      required: ['fullName', 'targetRole', 'email', 'phone', 'location'],
    },
    summary: { type: 'string' },
    experience: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          company: { type: 'string' },
          location: { type: 'string' },
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          bullets: { type: 'array', items: { type: 'string' } },
          description: { type: 'string' },
        },
        required: ['id', 'title', 'company', 'startDate', 'endDate', 'bullets'],
      },
    },
    education: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          degree: { type: 'string' },
          school: { type: 'string' },
          location: { type: 'string' },
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          honors: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['id', 'degree', 'school', 'endDate'],
      },
    },
    skills: {
      type: 'array',
      items: { type: 'string' },
    },
    projects: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          subtitle: { type: 'string' },
          link: { type: 'string' },
          startDate: { type: 'string' },
          endDate: { type: 'string' },
          description: { type: 'string' },
          highlights: { type: 'array', items: { type: 'string' } },
        },
        required: ['id', 'title', 'description'],
      },
    },
    certifications: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          issuer: { type: 'string' },
          date: { type: 'string' },
          url: { type: 'string' },
        },
        required: ['id', 'name', 'issuer'],
      },
    },
    achievements: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          description: { type: 'string' },
          date: { type: 'string' },
        },
        required: ['id', 'title', 'description'],
      },
    },
    languages: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          language: { type: 'string' },
          proficiency: { type: 'string' },
        },
        required: ['id', 'language', 'proficiency'],
      },
    },
    provenanceMap: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          fieldPath: { type: 'string' },
          sourceFile: { type: 'string' },
          snippet: { type: 'string' },
          confidence: { type: 'number' },
        },
        required: ['fieldPath', 'sourceFile', 'confidence'],
      },
    },
    warnings: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          field: { type: 'string' },
          message: { type: 'string' },
          severity: { type: 'string', enum: ['info', 'warning', 'conflict'] },
          sourceFile: { type: 'string' },
          competingValues: { type: 'array', items: { type: 'string' } },
        },
        required: ['message', 'severity'],
      },
    },
  },
  required: ['personal', 'summary', 'experience', 'education', 'skills', 'projects', 'certifications', 'achievements', 'languages'],
};
