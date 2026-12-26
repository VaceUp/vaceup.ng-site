export const categories = {
  'data-analytics': 'Data Analytics and Business Intelligence',
  'web-development': 'Web and Application Development',
  cybersecurity: 'Cybersecurity',
  'product-design': 'UI/UX and Product Design',
  'graphic-design': 'Graphic Design',
  'ai-automation': 'AI and Workflow Automation',
  'career-development': 'Remote Work and Career Development',
  'interview-templates': 'Interview Preparation and Templates',
  other: 'Other Professional Development Resources',
} as const;

export const accessTypes = { public: 'Free public', student: 'Student exclusive', paid: 'Paid' } as const;
export type LibraryAccess = keyof typeof accessTypes;

export function saveLibraryFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
