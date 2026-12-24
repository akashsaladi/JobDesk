// The jobs someone can pick from, and the words a job's title has for each of them. A search
// keeps a job when its title contains one of the words, so "Software Engineer" also finds
// "SDE" and "Software Developer". Words of two or three letters only match as whole words.
// People can add any other job: that one is looked for as they write it.
export const ROLES: [group: string, roles: Record<string, string[]>][] = [
  ["Software", {
    "Software Engineer": ["Software Engineer", "Software Developer", "Software Development", "SDE", "SWE"],
    "Full Stack Developer": ["Full Stack", "Full-Stack", "Fullstack"],
    "Frontend Developer": ["Frontend", "Front-End", "Front End", "UI Developer", "React Developer"],
    "Backend Developer": ["Backend", "Back-End", "Back End"],
    "Web Developer": ["Web Developer", "Web Development"],
    "Mobile App Developer": ["Android", "iOS", "Mobile Developer", "Mobile Engineer", "Flutter", "React Native"],
    "Java Developer": ["Java Developer", "Java Engineer"],
    "Python Developer": ["Python Developer", "Python Engineer"],
    "DevOps and Cloud Engineer": ["DevOps", "Cloud Engineer", "Site Reliability", "SRE", "Platform Engineer"],
    "QA and Test Engineer": ["QA", "Test Engineer", "SDET", "Quality Assurance", "Automation Tester"],
    "Cybersecurity Analyst": ["Security Analyst", "Security Engineer", "Cybersecurity", "Cyber Security", "SOC Analyst"],
    "Embedded Engineer": ["Embedded", "Firmware"],
    "Game Developer": ["Game Developer", "Game Programmer", "Unity Developer"],
    "Network and System Engineer": ["Network Engineer", "System Engineer", "Systems Engineer", "System Administrator"],
  }],
  ["AI and data", {
    "AI/ML Engineer": ["Machine Learning", "ML Engineer", "AI Engineer", "AI/ML", "Artificial Intelligence", "Deep Learning"],
    "Generative AI Engineer": ["Generative AI", "GenAI", "LLM", "Prompt Engineer"],
    "Data Scientist": ["Data Scientist", "Data Science"],
    "Data Analyst": ["Data Analyst", "Data Analytics"],
    "Data Engineer": ["Data Engineer", "Data Engineering", "ETL"],
    "Computer Vision Engineer": ["Computer Vision", "Perception Engineer"],
    "NLP Engineer": ["NLP", "Natural Language"],
    "AI Researcher": ["Research Engineer", "Research Scientist", "Research Intern", "AI Research"],
    "Business Intelligence Analyst": ["Business Intelligence", "BI Analyst", "BI Developer", "Power BI"],
    "Quantum Computing": ["Quantum"],
  }],
  ["Product and design", {
    "Product Manager": ["Product Manager", "Product Management"],
    "Product Analyst": ["Product Analyst"],
    "UI/UX Designer": ["UX Designer", "UI Designer", "UI/UX", "UX/UI", "Product Designer"],
    "Graphic Designer": ["Graphic Designer", "Visual Designer"],
    "Project Manager": ["Project Manager", "Project Coordinator", "Program Manager"],
    "Technical Writer": ["Technical Writer", "Documentation"],
  }],
  ["Business", {
    "Business Analyst": ["Business Analyst"],
    "Consultant": ["Consultant", "Consulting"],
    "Management Trainee": ["Management Trainee", "Graduate Trainee"],
    "Marketing": ["Marketing", "SEO", "Social Media"],
    "Sales and Business Development": ["Sales", "Business Development", "BDE"],
    "Human Resources": ["Human Resources", "HR", "Recruiter", "Talent Acquisition"],
    "Finance Analyst": ["Financial Analyst", "Finance"],
    "Accountant": ["Accountant", "Accounting"],
    "Operations": ["Operations"],
    "Supply Chain": ["Supply Chain", "Logistics", "Procurement"],
    "Customer Support": ["Customer Support", "Customer Success", "Technical Support"],
    "Content Writer": ["Content Writer", "Copywriter"],
  }],
  ["Core engineering", {
    "Mechanical Engineer": ["Mechanical Engineer", "Mechanical Design"],
    "Electrical Engineer": ["Electrical Engineer"],
    "Electronics and VLSI Engineer": ["VLSI", "Electronics Engineer", "Hardware Engineer", "ASIC", "Design Verification"],
    "Civil Engineer": ["Civil Engineer", "Site Engineer", "Structural Engineer"],
    "Chemical Engineer": ["Chemical Engineer", "Process Engineer"],
  }],
];
export const MOST_ROLES = 12;

const WORDS = new Map(ROLES.flatMap(([, roles]) => Object.entries(roles)));
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export const has = (list: string[], x: string) => list.some((y) => same(x, y));
/** The words a search looks for in a job's title, for these roles. */
export const wordsFor = (roles: string[]) => roles.flatMap((r) => WORDS.get(r) ?? [r]).filter((w, i, all) => all.findIndex((x) => same(x, w)) === i);
/** The words after the roles changed: those of a new role come in, those of one that was taken
 *  out leave, and words the person added themselves stay. */
export function wordsAfter(words: string[], before: string[], after: string[]) {
  const had = wordsFor(before), now = wordsFor(after);
  return [...words.filter((w) => !has(had, w) || has(now, w)), ...now.filter((w) => !has(words, w))];
}
