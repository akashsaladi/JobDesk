// "Words on my resume": a question for each tool, model and method cv.md names, since
// interviewers ask about what they read there. No AI. The answer points only ask things:
// the reasons are the person's own, and the app can't know them.
import { fromMain } from "./one-page.mjs";

// Things that do the same kind of work. Used to know a tool when it is seen, and to say
// what to compare it with.
const KIN = [
  ["TensorFlow", "PyTorch", "Keras", "JAX"], ["scikit-learn", "XGBoost", "LightGBM", "CatBoost"], ["pandas", "Polars", "PySpark"], ["NumPy", "SciPy"],
  ["Matplotlib", "Seaborn", "Plotly"], ["OpenCV", "Pillow"], ["YOLO", "Faster R-CNN", "SSD"], ["CNN", "Vision Transformer"], ["RNN", "LSTM", "GRU", "Transformers"],
  ["BERT", "RoBERTa", "DistilBERT"], ["GPT", "Llama", "Gemini", "Claude", "Mistral"], ["LangChain", "LlamaIndex", "LangGraph", "Haystack"], ["RAG", "fine-tuning"],
  ["FAISS", "Chroma", "ChromaDB", "Pinecone", "Weaviate", "Qdrant", "Milvus", "pgvector"], ["Hugging Face", "Ollama", "vLLM"], ["spaCy", "NLTK"],
  ["Random Forest", "Decision Tree", "Gradient Boosting", "SVM", "Logistic Regression", "Naive Bayes", "KNN"], ["K-Means", "DBSCAN", "Hierarchical Clustering"],
  ["Flask", "FastAPI", "Django"], ["Express", "Express.js", "NestJS"], ["Spring Boot", "Spring"], ["Node.js", "Deno"], ["React", "Angular", "Vue", "Vue.js", "Svelte"], ["Next.js", "Remix"],
  ["Tailwind CSS", "Tailwind", "Bootstrap"], ["React Native", "Flutter", "Kotlin", "Swift"], ["Streamlit", "Gradio"],
  ["MySQL", "PostgreSQL", "SQLite", "Oracle", "SQL Server"], ["MongoDB", "Cassandra", "DynamoDB", "Firebase", "Firestore"], ["Redis", "Memcached"],
  ["AWS", "Azure", "GCP", "Google Cloud"], ["Docker", "Podman"], ["Kubernetes", "Docker Swarm"], ["Jenkins", "GitHub Actions", "GitLab CI"], ["Git", "SVN"], ["Terraform", "Ansible"],
  ["Kafka", "RabbitMQ"], ["Spark", "Apache Spark", "Hadoop"], ["Airflow", "Prefect"], ["MLflow", "Weights & Biases"], ["Power BI", "Tableau", "Looker"], ["Snowflake", "BigQuery", "Redshift"],
  ["Python", "R", "Julia"], ["Java", "C#", "Go"], ["C++", "C", "Rust"], ["JavaScript", "TypeScript"], ["REST", "GraphQL", "gRPC"], ["Selenium", "Playwright", "Cypress"], ["Postman", "Swagger"],
  ["Arduino", "Raspberry Pi", "ESP32"], ["MATLAB", "Simulink"], ["AutoCAD", "SolidWorks", "CATIA", "Fusion 360"], ["ANSYS", "Abaqus"], ["Verilog", "VHDL", "SystemVerilog"],
  ["Figma", "Adobe XD", "Sketch"], ["Photoshop", "Illustrator", "Canva"], ["Tally", "Zoho Books", "QuickBooks", "SAP"], ["Google Ads", "Meta Ads"], ["Salesforce", "HubSpot", "Zoho CRM"],
];
/** One name for one tool, whatever its case and signs: "C++" and "C#" stay apart. */
export const termKey = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu, "-").replace(/^-|-$/g, "");
const KNOWN = new Map(KIN.flatMap((g) => g.map((t) => [termKey(t), g])));

const SKILLS = /skill|technolog|tech stack|\btools\b|programming languages|proficienc|competenc/i;
const PEOPLE = /soft|interpersonal|personal|spoken|hobb|interest/i;
const NOT_A_TOOL = /^(?:english|hindi|tamil|telugu|kannada|malayalam|marathi|bengali|gujarati|punjabi|urdu|odia|assamese|sanskrit|german|french|spanish|japanese|chinese|arabic|korean|communication.*|team ?work.*|teamwork|leadership.*|problem[- ]solving.*|time management|critical thinking|creativity|adaptability|collaboration|quick learner|hard ?working|public speaking|presentation(?: skills)?|analytical (?:skills|thinking)|decision making|attention to detail|basics?|beginner|intermediate|advanced|expert|proficient|familiar|learning|fluent|native|etc\.?|others?)$/i;

/** The names in a list such as "Python (NumPy, pandas), SQL and Git". */
function names(text) {
  const inside = [];
  const flat = text.replace(/\(([^()]*)\)/g, (_, x) => { inside.push(x); return ","; });
  return [flat, ...inside].flatMap((s) => s.split(/[,;|\u2022\u00b7]|\s(?:and|&)\s(?!biases)/i))
    .map((s) => s.replace(/\*\*|__|`/g, "").replace(/^[\s:.-]+|[\s:.]+$/g, "").trim())
    .filter((s) => s && s.length <= 40 && s.split(/\s+/).length <= 4 && /\p{L}/u.test(s) && !NOT_A_TOOL.test(s) && !/https?:|@|\b(?:19|20)\d\d\b/.test(s));
}

/** The lines of the skills section, each without its label ("Languages:"). */
function skillLines(cv) {
  const out = [];
  let inside = 0;
  for (const line of cv.replace(/<!--[\s\S]*?(?:-->|$)/g, "").split(/\r?\n/)) {
    const head = /^ {0,3}(#{1,6})\s+(.+)$/.exec(line);
    if (head) {
      if (inside && head[1].length > inside) continue; // a small heading inside the section
      inside = SKILLS.test(head[2]) && !PEOPLE.test(head[2]) ? head[1].length : 0;
      continue;
    }
    if (!inside || !line.trim() || /^\s*\|?[\s:|-]+$/.test(line)) continue;
    const text = line.replace(/^\s*(?:[-*+\u2022]|\d+[.)])\s+/, "").replace(/^\s*\||\|\s*$/g, "").replace(/\*\*|__/g, "");
    const label = /^([^:|]{2,40})\s*[:|]\s*(.*)$/.exec(text);
    if (label && PEOPLE.test(label[1])) continue;
    out.push(label ? label[2] : text);
  }
  return out;
}

const STACK = /^(?:tech(?:nolog(?:y|ies))?(?: stack| used)?|stack|tools(?: used)?|built with|made with)\s*[:\u2013-]\s*(.+)$/i;
/** The tools of one project: its tech line, which is a list with a tool in it that is known or in the skills. */
function projectTools(p, skills) {
  const knows = (t) => skills.has(termKey(t)) || KNOWN.has(termKey(t));
  const lines = [...p.context.split(" | "), ...p.bullets].map((s) => STACK.exec(s.replace(/\*\*|__/g, ""))?.[1]).filter(Boolean);
  const plain = p.context.split(" | ").filter((s) => !STACK.test(s)).map(names).filter((list) => list.some(knows)).flat();
  return [...lines.flatMap(names), ...plain];
}

const named = (term, text) => new RegExp(`(?<![\\p{L}\\p{N}+#])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}+#])`, "iu").test(text);

/** The cards, in the order the resume names things. `cv` is the text of cv.md. */
export function resumeCards(cv, most = 40) {
  if (!cv?.trim()) return [];
  const projects = fromMain({}, { cv }).projects;
  const skills = new Map();
  for (const t of skillLines(cv).flatMap(names)) if (!skills.has(termKey(t))) skills.set(termKey(t), t);
  const terms = new Map([...skills].map(([k, t]) => [k, { term: t, where: [] }]));
  for (const p of projects) {
    const tools = projectTools(p, skills);
    for (const t of tools) if (!terms.has(termKey(t))) terms.set(termKey(t), { term: t, where: [] });
    // A name of one or two letters, like R or Go, is only looked for in the tech line.
    for (const [k, x] of terms) if (tools.some((t) => termKey(t) === k) || (x.term.length > 2 && named(x.term, [p.name, p.context, ...p.bullets].join(" ")))) x.where.push(p.name);
  }
  // What was used in a project comes first: that is where the questions go deep.
  return [...terms.values()].sort((a, b) => !!b.where.length - !!a.where.length).slice(0, most).map(({ term, where }) => {
    const kin = (KNOWN.get(termKey(term)) ?? []).filter((t) => termKey(t) !== termKey(term)).slice(0, 3);
    const [first, ...more] = where;
    return {
      id: `me-${termKey(term)}`, topic: "me", level: "medium", term, from: "resume",
      q: first ? `Your resume names ${term}. What is it, why did you use it in ${first}, and what else could you have used?` : `Your resume names ${term}. What is it, where have you used it, and what else could you have used?`,
      points: [
        `What it is: say it in one or two plain sentences, as you would to a friend.`,
        first ? `Why there: what did ${first} need, and what did ${term} give you?${more.length ? ` You also name it in ${more.slice(0, 2).join(" and ")}.` : ""}` : `Where: which course, project or task? If you only read about it, say that.`,
        `What else: name one other way and why you did not take it.${kin.length ? ` Some to compare with: ${kin.join(", ")}.` : ""} "I knew it already" or "the team used it" is a fine reason if it is true.`,
        `One limit: something that was hard with it, or that it does badly.`,
        `If you can't answer this yet, read up on it before the interview, or take it off your resume.`,
      ],
    };
  });
}
