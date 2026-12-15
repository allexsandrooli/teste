import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  BrainCircuit,
  ChartNoAxesCombined,
  ClipboardList,
  LogOut,
  RefreshCw,
  ShieldCheck,
  ListTree,
  ChevronDown,
  ChevronRight,
  Sun,
  Moon,
  Plus,
  Search,
  X,
  ArrowLeft,
  ArrowRight,
  Database,
  Trash2,
  Check,
  Undo2,
  Pencil,
  Play
} from "lucide-react";

import { supabase, isSupabaseConfigured } from "./lib/supabase";
type Subject = {
  id: string;
  name: string;
  icon?: string;
  position: number;
};

type Topic = {
  id: string;
  subject_id: string;
  name: string;
  code: string | null;
  position: number;
  parent_topic_id: string | null;
  study_status:
    | "not_started"
    | "studying"
    | "studied"
    | "reviewing"
    | "mastered";
  progress: number;
  updated_at: string;
};

type Card = {
  id: string;
  subject_id: string;
  topic_id: string;
  question: string;
  answer: string;
  explanation: string;
  due_at: string;
  interval_days: number;
  reps: number;
  lapses: number;
  history: any[];
  mastered?: boolean;
  kind?: string | null;
};

type QuestionRecord = {
  id: string;
  subject_id: string;
  topic_id: string | null;
  statement: string;
  answer_key: string | null;
  user_answer: string | null;
  teacher_explanation: string | null;
  student_explanation: string | null;
  ai_analysis: string | null;
  created_at: string;
};

// Chave do Caderno de Teoria: false = escondido e sem proposta de teoria na análise.
// O código e a tabela "theories" continuam intactos; troque para true para religar.
const THEORY_ENABLED = false;

type Rating = "again" | "hard" | "good" | "easy";

const RATING_LABELS: Record<Rating, string> = {
  again: "Errei",
  hard: "Difícil",
  good: "Bom",
  easy: "Fácil"
};

const KIND_LABELS: Record<string, string> = {
  conceito: "Conceito",
  regra: "Regra",
  excecao: "Exceção",
  comparacao: "Comparação",
  pegadinha: "Pegadinha",
  aplicacao: "Aplicação"
};

const DAY_MS = 86400000;

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function endOfToday() {
  return startOfDay(new Date()) + DAY_MS - 1;
}

// Mesmos intervalos de sempre: errei volta em 10 min; difícil, bom e fácil seguem esta conta.
function nextIntervalDays(interval: number, rating: Rating): number {
  if (rating === "again") return 0;

  if (rating === "hard") {
    return Math.max(1, Math.round((interval || 0) * 1.2) || 1);
  }

  if (rating === "good") {
    return interval === 0
      ? 1
      : interval === 1
        ? 3
        : interval === 3
          ? 7
          : Math.round(interval * 2);
  }

  return Math.max(2, Math.round((interval || 1) * 2.5));
}

function intervalLabel(days: number, rating: Rating) {
  if (rating === "again") return "10 min";
  if (days < 30) return days === 1 ? "1 dia" : days + " dias";

  if (days < 365) {
    const months = Math.round(days / 30);
    return months === 1 ? "1 mês" : months + " meses";
  }

  const years = Math.round((days / 365) * 10) / 10;
  return (years === 1 ? "1 ano" : String(years).replace(".", ",") + " anos");
}

function cardStatus(c: Card): {
  label: string;
  tone: "new" | "due" | "wait" | "done";
} {
  if (c.mastered) return { label: "Dominado", tone: "done" };

  const due = new Date(c.due_at).getTime();
  const neverReviewed = !(c.history && c.history.length);

  if (due <= Date.now()) {
    return neverReviewed
      ? { label: "Novo", tone: "new" }
      : { label: "Revisar agora", tone: "due" };
  }

  if (due <= endOfToday()) return { label: "Revisar hoje", tone: "due" };

  const days = Math.round(
    (startOfDay(new Date(due)) - startOfDay(new Date())) / DAY_MS
  );

  return {
    label: days <= 1 ? "Amanhã" : "Em " + days + " dias",
    tone: "wait"
  };
}

function cardStats(list: Card[]) {
  const end = endOfToday();
  let due = 0;
  let soon = 0;
  let mastered = 0;
  let fresh = 0;
  let hard = 0;

  list.forEach(c => {
    if (c.mastered) {
      mastered++;
      return;
    }

    const t = new Date(c.due_at).getTime();

    if (t <= end) due++;
    else if (t <= end + 7 * DAY_MS) soon++;

    if (!(c.history && c.history.length)) fresh++;
    if ((c.lapses || 0) >= 3) hard++;
  });

  return { total: list.length, due, soon, mastered, fresh, hard };
}



type ImportTopicDraft = {
  id: string;
  name: string;
  parentId: string | null;
};

function normalizeCatalogName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function cleanCatalogLine(raw: string): string {
  let line = raw
    .replace(/<[^>]*>/g, " ")
    .replace(/\[([^\]]+)\]\((?:https?:\/\/)?[^)]+\)/gi, "$1")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/www\.\S+/gi, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .trim();

  // Remove contagens comuns copiadas junto aos assuntos do TEC.
  line = line
    .replace(/\s*[-–—|]?\s*\(?\d[\d.,]*\s*(?:quest(?:ão|ões)|questoes|questões)\)?\s*$/i, "")
    .replace(/\s*\(\s*\d+\s*\)\s*$/, "")
    .replace(/\s+\d+\s+quest(?:ão|ões)\s*$/i, "")
    .trim();

  return line;
}

function parseTopicCatalog(
  raw: string,
  fallbackSubjectName: string
): { subjectName: string; topics: ImportTopicDraft[] } {
  const sourceLines = raw.split(/\r?\n/);
  const meaningful = sourceLines
    .map((original, index) => ({ original, index, clean: cleanCatalogLine(original) }))
    .filter(item => {
      const value = item.clean
        .replace(/^[\s•●▪◦\-–—*›]+/, "")
        .replace(/^(?:assuntos?|conte[uú]do program[aá]tico|programa|edital)\s*:?\s*$/i, "");
      return !!value && /[A-Za-zÀ-ÿ]/.test(value);
    });

  let subjectName = fallbackSubjectName.trim();
  if (meaningful.length >= 2) {
    const first = meaningful[0];
    const second = meaningful[1];
    const firstText = first.clean.replace(/^[\s•●▪◦\-–—*›]+/, "").trim();
    const secondHasNumber = /^\s*\d+(?:\.\d+)*\s*[.)\-–—:]?\s+\S/.test(second.original);
    const firstHasNumber = /^\s*\d+(?:\.\d+)*\s*[.)\-–—:]?\s+\S/.test(first.original);
    if (!subjectName && !firstHasNumber && secondHasNumber && firstText.length <= 70) {
      subjectName = firstText;
      meaningful.shift();
    } else if (
      subjectName && !firstHasNumber &&
      normalizeCatalogName(firstText) === normalizeCatalogName(subjectName)
    ) {
      meaningful.shift();
    }
  }

  const result: ImportTopicDraft[] = [];
  const stack: Array<{ id: string; level: number }> = [];
  let previousIndentLevel = 0;

  meaningful.forEach((item, index) => {
    let line = item.clean;
    const original = item.original;
    const numberMatch = original.match(/^\s*(\d+(?:\.\d+)*)\s*[.)\-–—:]?\s*(.*)$/);
    let level = 0;
    let name = line;

    if (numberMatch) {
      const code = numberMatch[1];
      level = Math.max(0, code.split(".").length - 1);
      name = cleanCatalogLine(numberMatch[2] || line.replace(numberMatch[0], ""));
    } else {
      const leading = (original.match(/^\s*/) || [""])[0].length;
      const bulletMatch = original.match(/^\s*[•●▪◦›\-–—*]+\s*/);
      if (leading >= 8) level = Math.min(5, Math.floor(leading / 4));
      else if (bulletMatch && index > 0) level = previousIndentLevel + 1;
      else level = 0;
      name = line.replace(/^\s*[•●▪◦›\-–—*]+\s*/, "").trim();
    }

    name = name
      .replace(/^[|:;,.]+/, "")
      .replace(/[|:;]+$/, "")
      .replace(/\s+/g, " ")
      .trim();

    if (!name || !/[A-Za-zÀ-ÿ]/.test(name)) return;
    if (/^(?:mat[eé]ria|disciplina|assunto|assuntos|subassuntos?)\s*:?\s*$/i.test(name)) return;

    // A hierarquia não pode saltar níveis: um item sem pai válido vira raiz.
    level = Math.min(level, stack.length);
    const parent = level > 0 ? stack[level - 1] : undefined;
    const id = `import-${result.length}`;

    result.push({ id, name, parentId: parent?.id ?? null });
    stack[level] = { id, level };
    stack.length = level + 1;
    previousIndentLevel = level;
  });

  return { subjectName, topics: result };
}

export default function App() {
  const [session, setSession] = useState<any>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [page, setPage] = useState("home");

  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const savedTheme = localStorage.getItem("study-theme");
    return savedTheme === "light" ? "light" : "dark";
  });

  const [newSubjectName, setNewSubjectName] = useState("");
  const [newTopicName, setNewTopicName] = useState("");
  const [newTopicSubjectId, setNewTopicSubjectId] = useState("");
  const [newTopicParentId, setNewTopicParentId] = useState("");

  const [selectedTheoryTopicId, setSelectedTheoryTopicId] = useState<string | null>(null);
  const [expandedTheorySubjects, setExpandedTheorySubjects] = useState<Set<string>>(new Set());
  const [expandedTheoryNodes, setExpandedTheoryNodes] = useState<Set<string>>(new Set());
  const [cadSearch, setCadSearch] = useState("");
  const [cadMenuOpen, setCadMenuOpen] = useState(false);
  const [cadAddOpen, setCadAddOpen] = useState(false);
  const [cadAddTab, setCadAddTab] = useState<"subject" | "topic">("subject");

  const [expandedSubjects, setExpandedSubjects] = useState<Set<string>>(
    new Set()
  );

  // continuam aqui os demais estados que você já tinha...
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [savedQuestions, setSavedQuestions] = useState<QuestionRecord[]>([]);
  const [theories, setTheories] = useState<any[]>([]);
  const [theoryForm, setTheoryForm] = useState({
  subject_id: "",
  topic_id: "",
  title: "",
  content: ""
});

  const [progressDrafts, setProgressDrafts] = useState<
    Record<string, number>
  >({});

  const [selected, setSelected] = useState<Card | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
const [question, setQuestion] = useState({
  subject_id: "",
  topic_id: "",
  statement: "",
  answer_key: "",
  user_answer: "",
  teacher_explanation: "",
  student_explanation: ""
});

const [analysis, setAnalysis] = useState<any>(null);
const [savedQuestionId, setSavedQuestionId] = useState<string | null>(null);

const [fcNode, setFcNode] = useState<{ kind: "subject" | "topic"; id: string } | null>(null);
const [fcSearch, setFcSearch] = useState("");
const [fcMenuOpen, setFcMenuOpen] = useState(false);

const [fcImportOpen, setFcImportOpen] = useState(false);
const [fcImportSubjectName, setFcImportSubjectName] = useState("");
const [fcImportText, setFcImportText] = useState("");
const [fcImportDraft, setFcImportDraft] = useState<ImportTopicDraft[]>([]);
const [fcImportBusy, setFcImportBusy] = useState(false);

const [fcOpenSubject, setFcOpenSubject] = useState<string | null>(null);
const [fcOpenNodes, setFcOpenNodes] = useState<Set<string>>(new Set());
const [fcFilter, setFcFilter] = useState<"all" | "due" | "mastered">("all");
const [fcLimit, setFcLimit] = useState(40);
const [fcOpenCardId, setFcOpenCardId] = useState<string | null>(null);
const [fcConfirmId, setFcConfirmId] = useState<string | null>(null);
const [reviewQueue, setReviewQueue] = useState<string[]>([]);
const [reviewTotal, setReviewTotal] = useState(0);
const [reviewBusy, setReviewBusy] = useState(false);
const [undoInfo, setUndoInfo] = useState<{
  card: Card;
  logId: string | null;
  queueBefore: string[];
} | null>(null);
const [cardDecisions, setCardDecisions] = useState<Record<number, "added" | "discarded">>({});
const [editingSuggestion, setEditingSuggestion] = useState<number | null>(null);
const [savingSuggestion, setSavingSuggestion] = useState(false);

// Geração independente de flashcards a partir de teoria salva ou colada manualmente.
const [theoryCardSource, setTheoryCardSource] = useState<"caderno" | "manual">("caderno");
const [manualTheoryText, setManualTheoryText] = useState("");
const [theoryCardSubjectId, setTheoryCardSubjectId] = useState("");
const [theoryCardTopicId, setTheoryCardTopicId] = useState("");
const [theoryCardResult, setTheoryCardResult] = useState<any>(null);
const [theoryCardDecisions, setTheoryCardDecisions] = useState<Record<number, "added" | "discarded">>({});
const [theoryCardEditing, setTheoryCardEditing] = useState<number | null>(null);
const [generatingTheoryCards, setGeneratingTheoryCards] = useState(false);
const [savingTheoryCards, setSavingTheoryCards] = useState(false);

// Atalhos da revisão: Espaço/Enter mostra a resposta; 1 a 4 escolhem a nota.
useEffect(() => {
  if (page !== "cards" || !selected) return;

  const onKey = (e: KeyboardEvent) => {
    const target = e.target as HTMLElement | null;

    if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;

    if (!revealed && (e.key === " " || e.key === "Enter")) {
      e.preventDefault();
      setRevealed(true);
      return;
    }

    if (revealed && ["1", "2", "3", "4"].includes(e.key)) {
      e.preventDefault();
      addReview((["again", "hard", "good", "easy"] as const)[Number(e.key) - 1]);
    }
  };

  window.addEventListener("keydown", onKey);
  return () => window.removeEventListener("keydown", onKey);
}, [page, selected, revealed, reviewQueue, reviewBusy, cards]);

useEffect(() => {
  if (!supabase) return;

  supabase.auth.getSession().then(({ data }) => {
    setSession(data.session);
  });

  const {
    data: { subscription }
  } = supabase.auth.onAuthStateChange((_event, s) => {
    setSession(s);
  });

  return () => subscription.unsubscribe();
}, []);

useEffect(() => {
  document.documentElement.dataset.theme = theme;
  localStorage.setItem("study-theme", theme);
}, [theme]);

function toggleTheme() {
  setTheme(current => current === "dark" ? "light" : "dark");
}

useEffect(() => {
  if (session) refresh();
}, [session]);

async function addSubject() {
  if (!supabase || !session?.user) return;

  const name = newSubjectName.trim();

  if (!name) {
    setMessage("Digite o nome da matéria.");
    return;
  }

  setBusy(true);
  setMessage("");

  const { error } = await supabase
    .from("subjects")
    .insert({
      user_id: session.user.id,
      name,
      position: subjects.length
    });

  setBusy(false);

  if (error) {
    setMessage("Erro ao cadastrar matéria: " + error.message);
    return;
  }

  setNewSubjectName("");
  setMessage("Matéria cadastrada com sucesso!");

  await refresh();
}
async function addTopic() {
  if (!supabase || !session?.user) return;

  const name = newTopicName.trim();

  if (!newTopicSubjectId) {
    setMessage("Selecione uma matéria.");
    return;
  }

  if (!name) {
    setMessage("Digite o nome do assunto ou tópico.");
    return;
  }

  const parent = newTopicParentId
    ? topics.find(t => t.id === newTopicParentId)
    : null;

  if (newTopicParentId && (!parent || parent.subject_id !== newTopicSubjectId)) {
    setMessage("O tópico escolhido como pai não pertence à matéria selecionada.");
    return;
  }

  const siblings = topics.filter(t =>
    t.subject_id === newTopicSubjectId &&
    t.parent_topic_id === (parent?.id ?? null)
  );

  setBusy(true);
  setMessage("");

  const { error } = await supabase
    .from("topics")
    .insert({
      user_id: session.user.id,
      subject_id: newTopicSubjectId,
      parent_topic_id: parent?.id ?? null,
      name,
      position: siblings.length,
      code: null,
      study_status: "not_started",
      progress: 0,
      updated_at: new Date().toISOString()
    });

  setBusy(false);

  if (error) {
    setMessage("Erro ao cadastrar tópico: " + error.message);
    return;
  }

  setNewTopicName("");
  setNewTopicParentId("");
  setMessage("Assunto ou tópico cadastrado com sucesso!");

  await refresh();
}
async function refresh() {
  if (!supabase || !session?.user) return;

  const userId = session.user.id;

  const [
    subjectsResult,
    topicsResult,
    cardsResult,
    questionsResult,
    theoriesResult
  ] = await Promise.all([
    supabase
      .from("subjects")
      .select("*")
      .eq("user_id", userId)
      .order("position"),

    supabase
      .from("topics")
      .select("*")
      .eq("user_id", userId)
      .order("position"),

    supabase
      .from("cards")
      .select("*")
      .eq("user_id", userId)
      .order("due_at"),

    supabase
      .from("questions")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),

    supabase
      .from("theories")
      .select("*")
      .eq("user_id", userId)
      .order("updated_at", { ascending: false })
  ]);

  if (subjectsResult.error) {
    setMessage("Erro ao carregar matérias: " + subjectsResult.error.message);
    return;
  }

  if (topicsResult.error) {
    setMessage("Erro ao carregar tópicos: " + topicsResult.error.message);
    return;
  }

  if (cardsResult.error) {
    setMessage("Erro ao carregar flashcards: " + cardsResult.error.message);
    return;
  }

  if (questionsResult.error) {
    setMessage("Erro ao carregar questões: " + questionsResult.error.message);
    return;
  }

  if (theoriesResult.error) {
    setMessage("Erro ao carregar teorias: " + theoriesResult.error.message);
    return;
  }

  setSubjects(subjectsResult.data || []);
  setTopics(topicsResult.data || []);
  setCards(cardsResult.data || []);
  setSavedQuestions(questionsResult.data || []);
  setTheories(theoriesResult.data || []);
}
  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) return;

    setBusy(true);
    setMessage("");

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password
    });

    setMessage(error?.message || "Login realizado.");
    setBusy(false);
  }

  async function signUp() {
    if (!supabase) return;

    setBusy(true);

    const { error } = await supabase.auth.signUp({
      email,
      password
    });

    setMessage(
      error?.message ||
        "Conta criada. Confira seu e-mail se a confirmação estiver habilitada."
    );

    setBusy(false);
  }

  async function signOut() {
    await supabase?.auth.signOut();
    setSession(null);
  }

  const due = useMemo(
    () =>
      cards.filter(
        c => !c.mastered && new Date(c.due_at).getTime() <= endOfToday()
      ),
    [cards]
  );

  const topicsForSubject = topics.filter(
    t => t.subject_id === question.subject_id
  );
const hierarchicalTopics = (() => {
  const result: { topic: Topic; level: number }[] = [];

  function addChildren(parentId: string | null, level: number) {
    topicsForSubject
      .filter(t => t.parent_topic_id === parentId)
      .forEach(t => {
        result.push({ topic: t, level });
        addChildren(t.id, level + 1);
      });
  }

  addChildren(null, 0);

  return result;
})();
  function toggleSubject(subjectId: string) {
    setExpandedSubjects(previous => {
      const next = new Set(previous);

      if (next.has(subjectId)) {
        next.delete(subjectId);
      } else {
        next.add(subjectId);
      }

      return next;
    });
  }

  async function updateTopic(
    topicId: string,
    changes: Partial<Pick<Topic, "study_status" | "progress">>
  ) {
    if (!supabase || !session) return;

    const updatedAt = new Date().toISOString();

    const { data, error } = await supabase
      .from("topics")
      .update({
        ...changes,
        updated_at: updatedAt
      })
      .eq("id", topicId)
      .eq("user_id", session.user.id)
      .select()
      .single();

    if (error) {
      setMessage("Erro ao salvar progresso: " + error.message);
      return;
    }

    setTopics(previous =>
      previous.map(topic =>
        topic.id === topicId ? (data as Topic) : topic
      )
    );

    setProgressDrafts(previous => {
      const next = { ...previous };
      delete next[topicId];
      return next;
    });

    setMessage("Progresso atualizado com sucesso.");
  }

  

async function analyze() {
  if (!supabase) return;

  if (!savedQuestionId) {
    setMessage("Salve a questão no Banco de Questões antes de solicitar a análise.");
    return;
  }

  setBusy(true);
  setAnalysis(null);
  setMessage("");

  try {
    let currentTheory: { title: string; content: string } | null = null;

    if (THEORY_ENABLED) {
      const { data: theoryData, error: theoryError } = await supabase
        .from("theories")
        .select("title, content")
        .eq("subject_id", question.subject_id)
        .eq("topic_id", question.topic_id)
        .maybeSingle();

      if (theoryError) throw theoryError;

      currentTheory = theoryData;
    }

    // cartões que você já tem neste assunto: a IA não repete e complementa
    const existingCards = cards
      .filter(c => c.topic_id === question.topic_id)
      .slice(0, 60)
      .map(c => ({ question: c.question, answer: c.answer }));

    console.log("ID DA QUESTÃO ENVIADO:", savedQuestionId);

    const { data, error } = await supabase.functions.invoke(
      "analyze-question",
      {
        body: {
          questionId: savedQuestionId,
          subjectId: question.subject_id,
          topicId: question.topic_id,

          subject: subjects.find(
            s => s.id === question.subject_id
          )?.name,

          topic: topics.find(
            t => t.id === question.topic_id
          )?.name,

          statement: question.statement,
          answerKey: question.answer_key,
          userAnswer: question.user_answer,
          teacherExplanation: question.teacher_explanation,
          studentExplanation: question.student_explanation,
          existingCards,

          currentTheory: currentTheory
            ? `Título: ${currentTheory.title}\n\n${currentTheory.content}`
            : null
        }
      }
    );

    if (error) {
      let detail = error.message;

      if (error instanceof Error && "context" in error) {
        const context = (error as any).context;

        if (context instanceof Response) {
          const responseCopy = context.clone();
          detail = await responseCopy.text();
        }
      }

      throw new Error(detail);
    }

    setAnalysis({
      ...data,
      subjectId: question.subject_id,
      topicId: question.topic_id
    });
    setCardDecisions({});
    setEditingSuggestion(null);

  } catch (e: any) {
    setMessage(
      "Análise não concluída: " +
      (e.message || "verifique a configuração da função e da IA.")
    );
  } finally {
    setBusy(false);
  }
}





async function deleteQuestion(questionId: string) {
  if (!supabase || !session) return;

  const confirmed = window.confirm(
    "Deseja realmente excluir esta questão? Os conhecimentos vinculados a ela também serão excluídos. Essa ação não pode ser desfeita."
  );

  if (!confirmed) return;

  setBusy(true);
  setMessage("");

  try {
    const { error } = await supabase
      .from("questions")
      .delete()
      .eq("id", questionId)
      .eq("user_id", session.user.id);

    if (error) throw error;

    if (savedQuestionId === questionId) {
      setSavedQuestionId(null);
      setAnalysis(null);
    }

    await refresh();

    setMessage("Questão excluída com sucesso!");
  } catch (e: any) {
    setMessage("Erro ao excluir questão: " + e.message);
  } finally {
    setBusy(false);
  }
}

async function saveQuestion() {
  if (!supabase || !session) return;

  if (
    !question.subject_id ||
    !question.topic_id ||
    !question.statement.trim()
  ) {
    setMessage("Preencha a matéria, o assunto e o enunciado.");
    return;
  }

  setBusy(true);
  setMessage("");

  try {
    const { data: existingQuestion, error: searchError } = await supabase
      .from("questions")
      .select("id")
      .eq("user_id", session.user.id)
      .eq("subject_id", question.subject_id)
      .eq("topic_id", question.topic_id)
      .eq("statement", question.statement.trim())
      .limit(1)
      .maybeSingle();

    if (searchError) throw searchError;

    if (existingQuestion) {
      setSavedQuestionId(existingQuestion.id);
      setMessage("Essa questão já está cadastrada. Registro existente reutilizado.");
      await refresh();
      return;
    }

    const { data, error } = await supabase
      .from("questions")
      .insert({
        user_id: session.user.id,
        subject_id: question.subject_id,
        topic_id: question.topic_id,
        statement: question.statement.trim(),
        answer_key: question.answer_key.trim(),
        user_answer: question.user_answer.trim(),
        teacher_explanation: question.teacher_explanation.trim(),
        student_explanation: question.student_explanation.trim()
      })
      .select("id")
      .single();

    if (error) throw error;

    setSavedQuestionId(data.id);
    setMessage("Questão salva no Banco de Questões!");

    await refresh();

  } catch (e: any) {
    setMessage("Erro ao salvar questão: " + e.message);
  } finally {
    setBusy(false);
  }
}



async function saveTheory() {
  if (!supabase || !session) return;

  if (
    !theoryForm.subject_id ||
    !theoryForm.topic_id ||
    !theoryForm.title.trim() ||
    !theoryForm.content.trim()
  ) {
    setMessage("Preencha a matéria, o assunto, o título e o conteúdo.");
    return;
  }

  setBusy(true);
  setMessage("");

  try {
    const { error } = await supabase
      .from("theories")
      .upsert(
        {
          user_id: session.user.id,
          subject_id: theoryForm.subject_id,
          topic_id: theoryForm.topic_id,
          title: theoryForm.title.trim(),
          content: theoryForm.content.trim(),
          updated_at: new Date().toISOString()
        },
        {
          onConflict: "user_id,subject_id,topic_id"
        }
      );

    if (error) throw error;

    setMessage("Teoria salva com sucesso!");
    await refresh();

  } catch (e: any) {
    setMessage("Erro ao salvar teoria: " + e.message);
  } finally {
    setBusy(false);
  }
}

async function approveTheoryProposal() {
  if (!supabase || !session || !analysis?.theoryProposal) return;

  const proposal = analysis.theoryProposal;

  if (proposal.action === "keep") {
    setMessage("A teoria existente foi mantida. Nenhuma alteração necessária.");
    return;
  }

  if (!question.subject_id || !question.topic_id) {
    setMessage("Selecione a matéria e o assunto da questão.");
    return;
  }

  if (!proposal.title?.trim() || !proposal.content?.trim()) {
    setMessage("A proposta da IA está incompleta.");
    return;
  }

  setBusy(true);
  setMessage("");

  try {
    const { error } = await supabase
      .from("theories")
      .upsert(
        {
          user_id: session.user.id,
          subject_id: question.subject_id,
          topic_id: question.topic_id,
          title: proposal.title.trim(),
          content: proposal.content.trim(),
          updated_at: new Date().toISOString()
        },
        {
          onConflict: "user_id,subject_id,topic_id"
        }
      );

    if (error) throw error;

    await refresh();

    setMessage("Proposta aprovada! Caderno de Teoria atualizado.");
  } catch (e: any) {
    setMessage("Erro ao aprovar teoria: " + e.message);
  } finally {
    setBusy(false);
  }
}

  // ---------- Flashcards sugeridos pela IA: decido um por um ----------

  async function insertCards(
    items: any[],
    target?: { subjectId: string; topicId: string }
  ): Promise<boolean> {
    if (!supabase || !session?.user || !items.length) return false;

    const subjectId = target?.subjectId || analysis?.subjectId || question.subject_id;
    const topicId = target?.topicId || analysis?.topicId || question.topic_id;

    if (!subjectId || !topicId) {
      setMessage("Selecione a matéria e o assunto antes de salvar os flashcards.");
      return false;
    }

    const rows = items.map(f => ({
      user_id: session.user.id,
      subject_id: subjectId,
      topic_id: topicId,
      question: f.question || f.q,
      answer: f.answer || f.a,
      explanation: f.explanation || f.ex || "",
      kind: f.kind || null,
      due_at: new Date().toISOString()
    }));

    const { error } = await supabase.from("cards").insert(rows);

    if (error) {
      setMessage(
        "Não foi possível salvar o flashcard: " +
          error.message +
          " (confira se o SQL dos flashcards foi executado no Supabase)."
      );
      return false;
    }

    return true;
  }

  async function addSuggestion(index: number) {
    const card = analysis?.flashcards?.[index];
    if (!card || savingSuggestion) return;

    setSavingSuggestion(true);

    if (await insertCards([card])) {
      setCardDecisions(prev => ({ ...prev, [index]: "added" }));
      if (editingSuggestion === index) setEditingSuggestion(null);
      await refresh();
    }

    setSavingSuggestion(false);
  }

  function discardSuggestion(index: number) {
    setCardDecisions(prev => ({ ...prev, [index]: "discarded" }));
    if (editingSuggestion === index) setEditingSuggestion(null);
  }

  function restoreSuggestion(index: number) {
    setCardDecisions(prev => {
      const next = { ...prev };
      delete next[index];
      return next;
    });
  }

  async function addRemainingSuggestions() {
    const list: any[] = analysis?.flashcards || [];
    const pending = list
      .map((card, index) => ({ card, index }))
      .filter(({ index }) => !cardDecisions[index]);

    if (!pending.length || savingSuggestion) return;

    setSavingSuggestion(true);

    if (await insertCards(pending.map(p => p.card))) {
      setCardDecisions(prev => {
        const next = { ...prev };
        pending.forEach(({ index }) => {
          next[index] = "added";
        });
        return next;
      });

      setEditingSuggestion(null);
      await refresh();
    }

    setSavingSuggestion(false);
  }

  function updateSuggestion(index: number, field: string, value: string) {
    if (!analysis) return;

    setAnalysis({
      ...analysis,
      flashcards: analysis.flashcards.map((f: any, i: number) =>
        i === index ? { ...f, [field]: value } : f
      )
    });
  }


  // ---------- Gerar flashcards diretamente da teoria consolidada ----------

  const theoryCardTopics = (() => {
    const result: { topic: Topic; level: number }[] = [];
    const subjectTopics = topics.filter(t => t.subject_id === theoryCardSubjectId);

    function addChildren(parentId: string | null, level: number) {
      subjectTopics
        .filter(t => t.parent_topic_id === parentId)
        .forEach(t => {
          result.push({ topic: t, level });
          addChildren(t.id, level + 1);
        });
    }

    addChildren(null, 0);
    return result;
  })();

  const selectedTheoryForCards = theories.find(
    t => t.subject_id === theoryCardSubjectId && t.topic_id === theoryCardTopicId
  );

  async function generateTheoryFlashcards() {
    if (!supabase || !theoryCardSubjectId || !theoryCardTopicId) {
      setMessage("Selecione a matéria e o assunto.");
      return;
    }

    const theoryContent = theoryCardSource === "manual"
      ? manualTheoryText.trim()
      : selectedTheoryForCards?.content?.trim() || "";

    if (!theoryContent) {
      setMessage(theoryCardSource === "manual"
        ? "Cole a teoria que deseja transformar em flashcards."
        : "Não há uma teoria salva para este assunto. Primeiro consolide a teoria no Caderno.");
      return;
    }

    setGeneratingTheoryCards(true);
    setTheoryCardResult(null);
    setTheoryCardDecisions({});
    setTheoryCardEditing(null);
    setMessage("");

    try {
      const selectedSubject = subjects.find(s => s.id === theoryCardSubjectId);
      const selectedTopic = topics.find(t => t.id === theoryCardTopicId);
      const existingCards = cards
        .filter(c => c.subject_id === theoryCardSubjectId && c.topic_id === theoryCardTopicId)
        .slice(0, 100)
        .map(c => ({ question: c.question, answer: c.answer }));

      const { data, error } = await supabase.functions.invoke("analyze-question", {
        body: {
          mode: "theory_flashcards",
          subjectId: theoryCardSubjectId,
          topicId: theoryCardTopicId,
          subject: selectedSubject?.name || "",
          topic: selectedTopic?.name || "",
          theoryText: theoryCardSource === "manual" ? theoryContent : undefined,
          existingCards
        }
      });

      if (error) {
        let detail = error.message;
        if (error instanceof Error && "context" in error) {
          const context = (error as any).context;
          if (context instanceof Response) detail = await context.clone().text();
        }
        throw new Error(detail);
      }

      setTheoryCardResult({
        ...data,
        subjectId: theoryCardSubjectId,
        topicId: theoryCardTopicId
      });
      setMessage(
        data.flashcards?.length
          ? `${data.flashcards.length} flashcards preparados para sua revisão. Confira antes de adicionar.`
          : "A teoria não gerou flashcards novos. Os cartões existentes podem já cobrir o conteúdo."
      );
    } catch (e: any) {
      setMessage("Não foi possível gerar flashcards pela teoria: " + (e.message || "erro desconhecido."));
    } finally {
      setGeneratingTheoryCards(false);
    }
  }

  function updateTheoryCard(index: number, field: string, value: string) {
    if (!theoryCardResult) return;
    setTheoryCardResult({
      ...theoryCardResult,
      flashcards: theoryCardResult.flashcards.map((f: any, i: number) =>
        i === index ? { ...f, [field]: value } : f
      )
    });
  }

  async function addTheoryCard(index: number) {
    const card = theoryCardResult?.flashcards?.[index];
    if (!card || savingTheoryCards) return;
    setSavingTheoryCards(true);
    if (await insertCards([card], {
      subjectId: theoryCardResult.subjectId,
      topicId: theoryCardResult.topicId
    })) {
      setTheoryCardDecisions(prev => ({ ...prev, [index]: "added" }));
      if (theoryCardEditing === index) setTheoryCardEditing(null);
      await refresh();
      setMessage("Flashcard salvo. Ele já entrou no seu sistema de revisões.");
    }
    setSavingTheoryCards(false);
  }

  function discardTheoryCard(index: number) {
    setTheoryCardDecisions(prev => ({ ...prev, [index]: "discarded" }));
    if (theoryCardEditing === index) setTheoryCardEditing(null);
  }

  function restoreTheoryCard(index: number) {
    setTheoryCardDecisions(prev => {
      const next = { ...prev };
      delete next[index];
      return next;
    });
  }

  async function addRemainingTheoryCards() {
    const list: any[] = theoryCardResult?.flashcards || [];
    const pending = list
      .map((card, index) => ({ card, index }))
      .filter(({ index }) => !theoryCardDecisions[index]);
    if (!pending.length || savingTheoryCards || !theoryCardResult) return;

    setSavingTheoryCards(true);
    if (await insertCards(pending.map(p => p.card), {
      subjectId: theoryCardResult.subjectId,
      topicId: theoryCardResult.topicId
    })) {
      setTheoryCardDecisions(prev => {
        const next = { ...prev };
        pending.forEach(({ index }) => { next[index] = "added"; });
        return next;
      });
      setTheoryCardEditing(null);
      await refresh();
      setMessage(`${pending.length} flashcards adicionados ao sistema de revisões.`);
    }
    setSavingTheoryCards(false);
  }

  // ---------- Revisão ----------

  function startReview(ids: string[]) {
    if (!ids.length) return;

    const first = cards.find(c => c.id === ids[0]);
    if (!first) return;

    setReviewQueue(ids);
    setReviewTotal(ids.length);
    setSelected(first);
    setRevealed(false);
    setPage("cards");
  }

  function exitReview() {
    setSelected(null);
    setReviewQueue([]);
    setReviewTotal(0);
    setRevealed(false);
  }

  function goToNext(currentId: string) {
    const rest = reviewQueue.filter(id => id !== currentId);
    const next = rest.length ? cards.find(c => c.id === rest[0]) : undefined;

    setReviewQueue(rest);
    setRevealed(false);

    if (next) {
      setSelected(next);
    } else {
      setSelected(null);
      setReviewTotal(0);
      setMessage("Revisão concluída. Bom trabalho!");
    }
  }

  async function addReview(rating: Rating) {
    if (!selected || !supabase || reviewBusy) return;

    setReviewBusy(true);

    const current = selected;
    const now = new Date();
    const days = nextIntervalDays(current.interval_days, rating);

    const dueAt =
      rating === "again"
        ? new Date(now.getTime() + 10 * 60 * 1000)
        : new Date(now.getTime() + days * 86400000);

    const history = [
      ...(current.history || []),
      {
        at: now.toISOString(),
        rating,
        ok: rating !== "again"
      }
    ];

    const { error } = await supabase
      .from("cards")
      .update({
        due_at: dueAt.toISOString(),
        interval_days: days,
        reps: current.reps + (rating === "again" ? 0 : 1),
        lapses: current.lapses + (rating === "again" ? 1 : 0),
        streak: rating === "good" || rating === "easy" ? 1 : 0,
        history,
        updated_at: now.toISOString()
      })
      .eq("id", current.id);

    if (error) {
      setMessage("Não foi possível registrar a revisão: " + error.message);
      setReviewBusy(false);
      return;
    }

    const { data: log } = await supabase
      .from("review_logs")
      .insert({
        user_id: session.user.id,
        card_id: current.id,
        rating
      })
      .select("id")
      .single();

    setUndoInfo({
      card: current,
      logId: log?.id ?? null,
      queueBefore: reviewQueue
    });

    goToNext(current.id);
    setReviewBusy(false);

    await refresh();
  }

  async function undoLastReview() {
    if (!undoInfo || !supabase) return;

    const previous = undoInfo.card;

    const { error } = await supabase
      .from("cards")
      .update({
        due_at: previous.due_at,
        interval_days: previous.interval_days,
        reps: previous.reps,
        lapses: previous.lapses,
        streak: (previous as any).streak ?? 0,
        history: previous.history || [],
        updated_at: new Date().toISOString()
      })
      .eq("id", previous.id);

    if (error) {
      setMessage("Não foi possível desfazer: " + error.message);
      return;
    }

    if (undoInfo.logId) {
      await supabase.from("review_logs").delete().eq("id", undoInfo.logId);
    }

    setReviewQueue(undoInfo.queueBefore);
    setReviewTotal(prev => Math.max(prev, undoInfo.queueBefore.length));
    setSelected(previous);
    setRevealed(false);
    setUndoInfo(null);
    setPage("cards");

    await refresh();
  }

  // ---------- Dominado, excluir e navegação ----------

  async function setCardMastered(card: Card, value: boolean): Promise<boolean> {
    if (!supabase) return false;

    const { error } = await supabase
      .from("cards")
      .update({
        mastered: value,
        mastered_at: value ? new Date().toISOString() : null,
        updated_at: new Date().toISOString()
      })
      .eq("id", card.id);

    if (error) {
      setMessage(
        "Não foi possível atualizar o cartão: " +
          error.message +
          " (confira se o SQL dos flashcards foi executado no Supabase)."
      );
      return false;
    }

    await refresh();
    return true;
  }

  async function masterFromReview() {
    if (!selected) return;

    const card = selected;

    if (await setCardMastered(card, true)) {
      goToNext(card.id);
    }
  }

  async function deleteCard(card: Card) {
    if (!supabase || !session?.user) return;

    const { error } = await supabase
      .from("cards")
      .delete()
      .eq("id", card.id)
      .eq("user_id", session.user.id);

    if (error) {
      setMessage(
        "Não foi possível excluir o cartão: " +
          error.message +
          " (confira as permissões de exclusão no SQL dos flashcards)."
      );
      return;
    }

    setFcConfirmId(null);
    setFcOpenCardId(null);
    setMessage("Cartão excluído.");

    await refresh();
  }

  function selectFcNode(kind: "subject" | "topic", id: string) {
    if (selected) exitReview();

    setFcNode({ kind, id });
    setFcFilter("all");
    setFcLimit(40);
    setFcConfirmId(null);
    setFcOpenCardId(null);
    setFcMenuOpen(false);

    if (kind === "subject") {
      setFcOpenSubject(id);
      return;
    }

    const topic = topics.find(t => t.id === id);
    if (!topic) return;

    setFcOpenSubject(topic.subject_id);

    setFcOpenNodes(prev => {
      const next = new Set(prev);
      let parentId: string | null = topic.parent_topic_id;

      while (parentId) {
        next.add(parentId);
        const pid: string = parentId;
        const parent = topics.find(t => t.id === pid);
        parentId = parent ? parent.parent_topic_id : null;
      }

      return next;
    });
  }


  function prepareFlashcardCatalogImport() {
    const parsed = parseTopicCatalog(fcImportText, fcImportSubjectName);
    if (!fcImportSubjectName.trim() && parsed.subjectName) {
      setFcImportSubjectName(parsed.subjectName);
    }
    if (!parsed.topics.length) {
      setMessage("Não consegui identificar assuntos no texto. Confira a formatação ou cole a lista numerada do TEC.");
      return;
    }
    setFcImportDraft(parsed.topics);
    setMessage(`${parsed.topics.length} itens identificados. Revise os nomes e a hierarquia antes de cadastrar.`);
  }

  function updateImportTopic(id: string, changes: Partial<ImportTopicDraft>) {
    setFcImportDraft(previous =>
      previous.map(item => item.id === id ? { ...item, ...changes } : item)
    );
  }

  function removeImportTopic(id: string) {
    setFcImportDraft(previous => {
      const removed = new Set<string>([id]);
      let changed = true;
      while (changed) {
        changed = false;
        previous.forEach(item => {
          if (item.parentId && removed.has(item.parentId) && !removed.has(item.id)) {
            removed.add(item.id);
            changed = true;
          }
        });
      }
      return previous.filter(item => !removed.has(item.id));
    });
  }

  async function confirmFlashcardCatalogImport() {
    if (!supabase || !session?.user) return;
    const subjectName = fcImportSubjectName.trim();
    if (!subjectName) {
      setMessage("Informe o nome da matéria antes de cadastrar.");
      return;
    }
    if (!fcImportDraft.length) {
      setMessage("Organize o texto e confira a prévia antes de cadastrar.");
      return;
    }

    setFcImportBusy(true);
    setMessage("");

    let insertedTopics = 0;
    let reusedTopics = 0;
    let createdSubject = false;

    try {
      const normalizedSubject = normalizeCatalogName(subjectName);
      let subject = subjects.find(s => normalizeCatalogName(s.name) === normalizedSubject);

      if (!subject) {
        const { data, error } = await supabase
          .from("subjects")
          .insert({
            user_id: session.user.id,
            name: subjectName,
            position: subjects.length
          })
          .select("*")
          .single();

        if (error) throw error;
        subject = data as Subject;
        createdSubject = true;
      }

      const idMap = new Map<string, string>();
      const pending = [...fcImportDraft];
      const insertedRows: any[] = [];
      const existingTopics = topics.filter(t => t.subject_id === subject!.id);

      for (const item of pending) {
        const parentId = item.parentId ? idMap.get(item.parentId) ?? null : null;
        if (item.parentId && !parentId) {
          throw new Error(`Não foi possível localizar o assunto pai de "${item.name}".`);
        }

        const duplicate = existingTopics.find(t =>
          t.parent_topic_id === parentId &&
          normalizeCatalogName(t.name) === normalizeCatalogName(item.name)
        ) || insertedRows.find(t =>
          t.parent_topic_id === parentId &&
          normalizeCatalogName(t.name) === normalizeCatalogName(item.name)
        );

        if (duplicate) {
          idMap.set(item.id, duplicate.id);
          reusedTopics++;
          continue;
        }

        const siblingCount =
          existingTopics.filter(t => t.parent_topic_id === parentId).length +
          insertedRows.filter(t => t.parent_topic_id === parentId).length;

        const { data, error } = await supabase
          .from("topics")
          .insert({
            user_id: session.user.id,
            subject_id: subject.id,
            parent_topic_id: parentId,
            name: item.name.trim(),
            position: siblingCount,
            code: null,
            study_status: "not_started",
            progress: 0,
            updated_at: new Date().toISOString()
          })
          .select("*")
          .single();

        if (error) throw error;
        idMap.set(item.id, data.id);
        insertedRows.push(data);
        insertedTopics++;
      }

      setFcImportOpen(false);
      setFcImportText("");
      setFcImportDraft([]);
      setFcImportSubjectName("");
      setFcNode({ kind: "subject", id: subject.id });
      setFcOpenSubject(subject.id);
      await refresh();

      setMessage(
        `${createdSubject ? "Matéria criada" : "Matéria existente reutilizada"}. ` +
        `${insertedTopics} assunto(s)/subassunto(s) cadastrado(s) e ${reusedTopics} duplicado(s) reaproveitado(s).`
      );
    } catch (error: any) {
      await refresh();
      setMessage(
        `A importação foi interrompida: ${error?.message || "erro desconhecido"}. ` +
        `${insertedTopics} tópico(s) já foram cadastrados; nenhum dado existente foi excluído.`
      );
    } finally {
      setFcImportBusy(false);
    }
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="setup">
        <div className="brand">
          <BrainCircuit /> Memória de Aprovação
        </div>

        <h1>Vamos conectar seu espaço de estudos.</h1>

        <p>
          O projeto já está preparado, mas ainda faltam as
          credenciais gratuitas do Supabase. Configure .env
          seguindo o README para habilitar contas e salvar
          seus dados na nuvem.
        </p>

        <div className="callout">
          <ShieldCheck />
          Nenhuma chave privada deve ser colocada no código
          do navegador.
        </div>
      </main>
    );
  }

  if (!session) {
    return (
      <main className="auth">
        <form className="auth-card" onSubmit={signIn}>
          <div className="brand">
            <BrainCircuit /> Memória de Aprovação
          </div>

          <h1>Seu espaço de estudos</h1>

          <p>
            Entre ou crie sua conta para sincronizar seus cartões.
          </p>

          <label>
            E-mail
            <input
              type="email"
              required
              value={email}
              onChange={e => setEmail(e.target.value)}
            />
          </label>

          <label>
            Senha
            <input
              type="password"
              minLength={6}
              required
              value={password}
              onChange={e => setPassword(e.target.value)}
            />
          </label>

          <button disabled={busy}>Entrar</button>

          <button
            type="button"
            className="secondary"
            onClick={signUp}
            disabled={busy}
          >
            Criar conta
          </button>

          {message && <p className="notice">{message}</p>}
        </form>
      </main>
    );
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <BrainCircuit /> Memória de Aprovação
        </div>

        <small>PREPARAÇÃO PMPB</small>

        <button
          className={page === "home" ? "active" : ""}
          onClick={() => setPage("home")}
        >
          <ChartNoAxesCombined /> Painel
        </button>

        <button
          className={page === "edital" ? "active" : ""}
          onClick={() => setPage("edital")}
        >
          <ListTree /> Edital
        </button>

        <button
          className={page === "cards" ? "active" : ""}
          onClick={() => setPage("cards")}
        >
          <BookOpen /> Flashcards
        </button>

        <button
          className={page === "questions" ? "active" : ""}
          onClick={() => setPage("questions")}
        >
          <BrainCircuit /> Questões + IA
        </button>
        <button
          className={page === "question-bank" ? "active" : ""}
          onClick={() => setPage("question-bank")}
        >
          <Database /> Banco de Questões
        </button>
        {THEORY_ENABLED && (
          <button
            className={page === "theories" ? "active" : ""}
            onClick={() => setPage("theories")}
          >
            <BookOpen /> Caderno de Teoria
          </button>
        )}
        <div className="sidebar-bottom">
          <button onClick={signOut}>
            <LogOut /> Sair
          </button>
        </div>
      </aside>

      <main className="content">
        <header>
          <div>
            <span className="eyebrow">ÁREA DE ESTUDOS</span>

            <h1>
              {page === "home"
                ? "Painel"
                : page === "edital"
                  ? "Edital PMPB"
                  : page === "cards"
                    ? "Flashcards"
                    : page === "questions"
                    ? "Questões + IA"
                    : page === "question-bank"
                      ? "Banco de Questões"
                      : page === "theories"
                       ? "Caderno de Teoria"
                : ""}
            </h1>
          </div>

          <div className="header-actions">
            <button
              type="button"
              className="theme-toggle"
              onClick={toggleTheme}
              aria-label={theme === "dark" ? "Mudar para tema claro" : "Mudar para tema escuro"}
              title={theme === "dark" ? "Tema claro" : "Tema escuro"}
            >
              {theme === "dark" ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
            </button>

            <span className="userchip">{session.user.email}</span>
          </div>
        </header>

        {message && <div className="notice">{message}</div>}

        {page === "home" && (
          <>
            <div className="stats">
              <article>
                <span>Cartões</span>
                <b>{cards.length}</b>
              </article>

              <article>
                <span>Para revisar</span>
                <b>{due.length}</b>
              </article>

              <article>
                <span>Matérias</span>
                <b>{subjects.length}</b>
              </article>

              <article>
                <span>Assuntos</span>
                <b>{topics.length}</b>
              </article>
            </div>

            <section className="panel">
              <h2>Matérias</h2>

              <div className="subject-grid">
                {subjects.map(s => (
                  <div className="subject" key={s.id}>
                    <span>{s.icon || "📘"}</span>
                    <b>{s.name}</b>

                    <small>
                      {cards.filter(c => c.subject_id === s.id).length}
                      {" "}cartões
                    </small>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel">
              <h2>Próximas revisões</h2>

              {due.slice(0, 6).map(c => (
                <div className="rowitem" key={c.id}>
                  <b>{c.question}</b>
                  <span>
                    {new Date(c.due_at).toLocaleDateString("pt-BR")}
                  </span>
                </div>
              ))}

              {!due.length && (
                <p className="muted">Nenhuma revisão pendente.</p>
              )}
            </section>
          </>
        )}

        {page === "edital" && (
          <section className="panel">
            <div className="callout">
              <ListTree />
              Edital verticalizado PMPB 2023 — 11 disciplinas e 131 tópicos.
            </div>

            {subjects.map(subject => {
              const subjectTopics = topics.filter(
                topic => topic.subject_id === subject.id
              );

              const rootTopics = subjectTopics.filter(
                topic => !topic.parent_topic_id
              );

              const isExpanded = expandedSubjects.has(subject.id);

              return (
                <div className="edital-subject" key={subject.id}>
                  <button
                    className="edital-subject-button"
                    onClick={() => toggleSubject(subject.id)}
                  >
                    {isExpanded ? <ChevronDown /> : <ChevronRight />}

                    <span className="edital-subject-name">
                      {subject.position}. {subject.name}
                    </span>

                    <span className="edital-count">
                      {subjectTopics.length} tópicos
                    </span>
                  </button>

                  {isExpanded && (
                    <div className="edital-topics">
                      {rootTopics.map(topic => {
                        const children = subjectTopics.filter(
                          child => child.parent_topic_id === topic.id
                        );

                        return (
                          <div
                            className="edital-topic-group"
                            key={topic.id}
                          >
                            <div className="edital-topic">
                              <div className="edital-topic-info">
                                <span className="edital-code">
                                  {topic.code || "—"}
                                </span>

                                <span>{topic.name}</span>
                              </div>

                              <div className="topic-controls">
                                <select
                                  value={topic.study_status || "not_started"}
                                  onChange={e =>
                                    updateTopic(topic.id, {
                                      study_status: e.target.value as Topic["study_status"]
                                    })
                                  }
                                >
                                  <option value="not_started">
                                    Não iniciado
                                  </option>

                                  <option value="studying">
                                    Estudando
                                  </option>

                                  <option value="studied">
                                    Estudado
                                  </option>

                                  <option value="reviewing">
                                    Revisando
                                  </option>

                                  <option value="mastered">
                                    Dominado
                                  </option>
                                </select>

                                <div className="topic-progress">
                                  <input
                                    type="range"
                                    min="0"
                                    max="100"
                                    value={
                                      progressDrafts[topic.id] ??
                                      topic.progress ??
                                      0
                                    }
                                    onChange={e =>
                                      setProgressDrafts(previous => ({
                                        ...previous,
                                        [topic.id]: Number(e.target.value)
                                      }))
                                    }
                                  />

                                  <span>
                                    {progressDrafts[topic.id] ??
                                      topic.progress ??
                                      0}%
                                  </span>

                                  {progressDrafts[topic.id] !== undefined &&
                                    progressDrafts[topic.id] !== topic.progress && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          updateTopic(topic.id, {
                                            progress: progressDrafts[topic.id]
                                          })
                                        }
                                      >
                                        Salvar
                                      </button>
                                    )}
                                </div>
                              </div>
                            </div>

                            
{children.map(child => (
  <div className="edital-subtopic" key={child.id}>
    <div className="edital-subtopic-info">
      <span className="edital-code">
        {child.code || "—"}
      </span>
      <span>{child.name}</span>
    </div>

    <div className="topic-controls">
      <select
        value={child.study_status || "not_started"}
        onChange={e =>
          updateTopic(child.id, {
            study_status: e.target.value as Topic["study_status"]
          })
        }
      >
        <option value="not_started">Não iniciado</option>
        <option value="studying">Estudando</option>
        <option value="studied">Estudado</option>
        <option value="reviewing">Revisando</option>
        <option value="mastered">Dominado</option>
      </select>

      <div className="topic-progress">
        <input
          type="range"
          min="0"
          max="100"
          step="5"
          value={progressDrafts[child.id] ?? child.progress ?? 0}
          onChange={e =>
            setProgressDrafts(previous => ({
              ...previous,
              [child.id]: Number(e.target.value)
            }))
          }
        />

        <span>
          {progressDrafts[child.id] ?? child.progress ?? 0}%
        </span>

        {progressDrafts[child.id] !== undefined &&
          progressDrafts[child.id] !== (child.progress ?? 0) && (
            <button
              type="button"
              onClick={() =>
                updateTopic(child.id, {
                  progress: progressDrafts[child.id]
                })
              }
            >
              Salvar
            </button>
          )}
      </div>
    </div>
  </div>
))}

                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </section>
        )}

        {page === "cards" && (() => {
          const q = fcSearch.trim().toLowerCase();

          const childrenOf = (subjectId: string, parentId: string | null) =>
            topics.filter(
              t => t.subject_id === subjectId && t.parent_topic_id === parentId
            );

          const descendantIds = (topic: Topic): string[] => [
            topic.id,
            ...childrenOf(topic.subject_id, topic.id).flatMap(descendantIds)
          ];

          const cardsOfTopic = (topic: Topic) => {
            const ids = new Set(descendantIds(topic));
            return cards.filter(c => ids.has(c.topic_id));
          };

          const cardsOfSubject = (subjectId: string) =>
            cards.filter(c => c.subject_id === subjectId);

          const endToday = endOfToday();

          const isDueToday = (c: Card) =>
            !c.mastered && new Date(c.due_at).getTime() <= endToday;

          const topicHasCards = (topic: Topic) => cardsOfTopic(topic).length > 0;

          const branchMatches = (topic: Topic): boolean =>
            topic.name.toLowerCase().includes(q) ||
            childrenOf(topic.subject_id, topic.id).some(branchMatches);

          const allStats = cardStats(cards);

          const visibleSubjects = subjects.filter(s => {
            if (!cardsOfSubject(s.id).length) return false;
            if (!q) return true;
            if (s.name.toLowerCase().includes(q)) return true;
            return childrenOf(s.id, null).some(
              t => topicHasCards(t) && branchMatches(t)
            );
          });

          const flatTopics = (subjectId: string) => {
            const out: { topic: Topic; level: number }[] = [];

            const walk = (parentId: string | null, level: number) => {
              childrenOf(subjectId, parentId).forEach(t => {
                if (!topicHasCards(t)) return;
                out.push({ topic: t, level });
                walk(t.id, level + 1);
              });
            };

            walk(null, 0);
            return out;
          };

          const renderTopic = (topic: Topic, filter: boolean): React.ReactNode => {
            if (!topicHasCards(topic)) return null;

            const kids = childrenOf(topic.subject_id, topic.id).filter(
              k => topicHasCards(k) && (!filter || branchMatches(k))
            );

            const open = q ? true : fcOpenNodes.has(topic.id);
            const st = cardStats(cardsOfTopic(topic));
            const isSel = fcNode?.kind === "topic" && fcNode.id === topic.id;

            return (
              <div className="cad-node" key={topic.id}>
                <div className="cad-line">
                  {kids.length > 0 ? (
                    <button
                      type="button"
                      className="cad-toggle"
                      aria-label={open ? "Recolher subtópicos" : "Mostrar subtópicos"}
                      aria-expanded={open}
                      onClick={() =>
                        setFcOpenNodes(prev => {
                          const next = new Set(prev);
                          if (next.has(topic.id)) next.delete(topic.id);
                          else next.add(topic.id);
                          return next;
                        })
                      }
                    >
                      <ChevronRight
                        className={`cad-chev${open ? " open" : ""}`}
                        size={16}
                      />
                    </button>
                  ) : (
                    <span className="cad-spacer" />
                  )}

                  <button
                    type="button"
                    className={`cad-pick${isSel ? " is-selected" : ""}`}
                    aria-current={isSel ? "true" : undefined}
                    onClick={() => selectFcNode("topic", topic.id)}
                  >
                    <span className="cad-name">{topic.name}</span>

                    {st.due > 0 && (
                      <span
                        className="fc-badge"
                        title={st.due + " para revisar hoje"}
                      >
                        {st.due}
                      </span>
                    )}
                  </button>
                </div>

                {open && kids.length > 0 && (
                  <div className="cad-children">
                    {kids.map(k => renderTopic(k, filter))}
                  </div>
                )}
              </div>
            );
          };

          // nó selecionado (matéria ou assunto) e seus cartões
          const nodeTopic =
            fcNode?.kind === "topic"
              ? topics.find(t => t.id === fcNode.id)
              : undefined;

          const nodeSubject =
            fcNode?.kind === "subject"
              ? subjects.find(s => s.id === fcNode.id)
              : nodeTopic
                ? subjects.find(s => s.id === nodeTopic.subject_id)
                : undefined;

          const nodeValid = !!fcNode && (!!nodeTopic || fcNode.kind === "subject") && !!nodeSubject;

          const nodeCards: Card[] = !nodeValid
            ? cards
            : fcNode!.kind === "subject"
              ? cardsOfSubject(fcNode!.id)
              : nodeTopic
                ? cardsOfTopic(nodeTopic)
                : [];

          const nodeStats = cardStats(nodeCards);
          const nodeDueIds = nodeCards.filter(isDueToday).map(c => c.id);
          const allDueIds = cards.filter(isDueToday).map(c => c.id);

          const nodePath: Topic[] = [];
          let walkTopic: Topic | undefined = nodeTopic;

          while (walkTopic) {
            nodePath.unshift(walkTopic);
            const parentId: string | null = walkTopic.parent_topic_id;
            walkTopic = parentId ? topics.find(t => t.id === parentId) : undefined;
          }

          const listed = nodeCards
            .filter(c =>
              fcFilter === "all"
                ? true
                : fcFilter === "due"
                  ? isDueToday(c)
                  : !!c.mastered
            )
            .sort(
              (a, b) =>
                Number(!!a.mastered) - Number(!!b.mastered) ||
                new Date(a.due_at).getTime() - new Date(b.due_at).getTime()
            );

          const renderCardItem = (c: Card) => {
            const st = cardStatus(c);
            const open = fcOpenCardId === c.id;
            const confirming = fcConfirmId === c.id;
            const topicName = topics.find(t => t.id === c.topic_id)?.name;

            return (
              <article className={`fc-card tone-${st.tone}`} key={c.id}>
                <button
                  type="button"
                  className="fc-card-q"
                  aria-expanded={open}
                  onClick={() => setFcOpenCardId(open ? null : c.id)}
                >
                  <span className="fc-card-text">{c.question}</span>

                  <span className="fc-card-tags">
                    {(c.lapses || 0) >= 3 && !c.mastered && (
                      <span className="fc-pill hard">Difícil</span>
                    )}
                    <span className={`fc-pill ${st.tone}`}>{st.label}</span>
                  </span>
                </button>

                <div className="fc-card-meta">
                  {topicName && nodeValid && fcNode?.kind === "subject" && (
                    <span>{topicName}</span>
                  )}
                  {topicName && nodeValid && fcNode?.kind === "topic" && nodeTopic?.id !== c.topic_id && (
                    <span>{topicName}</span>
                  )}
                  {c.kind && KIND_LABELS[c.kind] && <span>{KIND_LABELS[c.kind]}</span>}
                  <span>Revisado {c.reps || 0}×</span>
                  <span>Errou {c.lapses || 0}×</span>
                  {!c.mastered && (
                    <span>
                      Próxima: {new Date(c.due_at).toLocaleDateString("pt-BR")}
                    </span>
                  )}
                </div>

                {open && (
                  <div className="fc-card-answer">
                    <b>{c.answer}</b>
                    {c.explanation && <p>{c.explanation}</p>}
                  </div>
                )}

                <div className="fc-card-actions">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setCardMastered(c, !c.mastered)}
                  >
                    {c.mastered ? (
                      <>
                        <Undo2 aria-hidden="true" /> Voltar a revisar
                      </>
                    ) : (
                      <>
                        <Check aria-hidden="true" /> Marcar como dominado
                      </>
                    )}
                  </button>

                  {confirming ? (
                    <span className="fc-confirm">
                      Excluir este cartão?
                      <button
                        type="button"
                        className="danger"
                        onClick={() => deleteCard(c)}
                      >
                        Sim, excluir
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setFcConfirmId(null)}
                      >
                        Cancelar
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="secondary icon"
                      aria-label="Excluir cartão"
                      title="Excluir cartão"
                      onClick={() => setFcConfirmId(c.id)}
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  )}
                </div>
              </article>
            );
          };

          const statTile = (label: string, value: number, hot = false) => (
            <div className={`fc-stat${hot && value > 0 ? " hot" : ""}`}>
              <b>{value}</b>
              <span>{label}</span>
            </div>
          );

          const filterTab = (
            id: "all" | "due" | "mastered",
            label: string,
            count: number
          ) => (
            <button
              type="button"
              role="tab"
              aria-selected={fcFilter === id}
              className={fcFilter === id ? "is-on" : ""}
              onClick={() => {
                setFcFilter(id);
                setFcLimit(40);
              }}
            >
              {label} <span>{count}</span>
            </button>
          );

          // ---------- revisão em andamento ----------
          const reviewView = () => {
            if (!selected) return null;

            const position = Math.max(1, reviewTotal - reviewQueue.length + 1);
            const pct = reviewTotal
              ? Math.round(((position - 1) / reviewTotal) * 100)
              : 0;

            const sSubject = subjects.find(s => s.id === selected.subject_id);
            const sTopic = topics.find(t => t.id === selected.topic_id);

            return (
              <div className="fc-review">
                <div className="fc-review-top">
                  <button type="button" className="secondary" onClick={exitReview}>
                    <ArrowLeft aria-hidden="true" /> Sair da revisão
                  </button>

                  <span className="fc-progress-text">
                    Cartão {position} de {reviewTotal || position}
                  </span>

                  {undoInfo && (
                    <button type="button" className="secondary" onClick={undoLastReview}>
                      <Undo2 aria-hidden="true" /> Desfazer
                    </button>
                  )}
                </div>

                <div
                  className="fc-progress"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={pct}
                >
                  <i style={{ width: pct + "%" }} />
                </div>

                <div className="cad-crumb">
                  {sSubject?.name}
                  {sTopic ? " / " + sTopic.name : ""}
                  {selected.kind && KIND_LABELS[selected.kind] && (
                    <span className="fc-kind">{KIND_LABELS[selected.kind]}</span>
                  )}
                </div>

                <div className="study-card fc-study">
                  <p>{selected.question}</p>

                  {revealed && (
                    <div className="answer">
                      <b>{selected.answer}</b>
                      {selected.explanation && <p>{selected.explanation}</p>}
                    </div>
                  )}
                </div>

                {!revealed ? (
                  <button
                    type="button"
                    className="fc-reveal"
                    onClick={() => setRevealed(true)}
                  >
                    Mostrar resposta <kbd>Espaço</kbd>
                  </button>
                ) : (
                  <>
                    <div className="fc-rates">
                      {(["again", "hard", "good", "easy"] as const).map((r, index) => (
                        <button
                          key={r}
                          type="button"
                          className={`fc-rate ${r}`}
                          disabled={reviewBusy}
                          onClick={() => addReview(r)}
                        >
                          <span>{RATING_LABELS[r]}</span>
                          <small>
                            {intervalLabel(nextIntervalDays(selected.interval_days, r), r)}
                          </small>
                          <kbd>{index + 1}</kbd>
                        </button>
                      ))}
                    </div>

                    <div className="fc-review-extra">
                      <button type="button" className="secondary" onClick={masterFromReview}>
                        <Check aria-hidden="true" /> Já dominei este cartão
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          };

          // ---------- tela inicial (Hoje) ----------
          const overview = () => (
            <>
              <div className="fc-hero">
                <div>
                  <span className="fc-eyebrow">Hoje</span>

                  <h2 className="cad-title fc-hero-title">
                    {allStats.due > 0
                      ? allStats.due + (allStats.due === 1 ? " cartão para revisar" : " cartões para revisar")
                      : "Nada para revisar hoje"}
                  </h2>

                  <p className="muted">
                    {cards.length === 0
                      ? "Quando você adicionar flashcards, eles aparecem aqui."
                      : allStats.due > 0
                        ? "Comece pelos vencidos ou escolha uma matéria ou um assunto no menu."
                        : "Seus próximos cartões vencem nos próximos dias. Bom descanso!"}
                  </p>
                </div>

                <div className="fc-hero-actions">
                  <button
                    type="button"
                    onClick={() => startReview(allDueIds)}
                    disabled={!allDueIds.length}
                  >
                    <Play aria-hidden="true" /> Revisar vencidos ({allStats.due})
                  </button>

                  {undoInfo && (
                    <button type="button" className="secondary" onClick={undoLastReview}>
                      <Undo2 aria-hidden="true" /> Desfazer última revisão
                    </button>
                  )}
                </div>
              </div>

              <div className="fc-stats">
                {statTile("A revisar hoje", allStats.due, true)}
                {statTile("Novos", allStats.fresh)}
                {statTile("Próximos 7 dias", allStats.soon)}
                {statTile("Dominados", allStats.mastered)}
                {statTile("Total", allStats.total)}
              </div>

              {allStats.hard > 0 && (
                <p className="fc-hint">
                  {allStats.hard === 1
                    ? "1 cartão está difícil"
                    : allStats.hard + " cartões estão difíceis"}{" "}
                  (4 erros ou mais). Vale reforçar esses assuntos.
                </p>
              )}

              {cards.length === 0 ? (
                <div className="cad-empty">
                  <BookOpen aria-hidden="true" />
                  <h3>Você ainda não tem flashcards</h3>
                  <p>
                    Analise uma questão em Questões + IA e escolha, um por um,
                    quais cartões sugeridos valem a pena adicionar.
                  </p>
                  <button type="button" onClick={() => setPage("questions")}>
                    Ir para Questões + IA
                  </button>
                </div>
              ) : (
                <>
                  <h3 className="fc-section-title">Por matéria e assunto</h3>

                  {subjects
                    .filter(s => cardsOfSubject(s.id).length > 0)
                    .map(s => {
                      const st = cardStats(cardsOfSubject(s.id));
                      const dueIds = cardsOfSubject(s.id).filter(isDueToday).map(c => c.id);

                      return (
                        <section className="fc-subject-card" key={s.id}>
                          <div className="fc-subject-head">
                            <button
                              type="button"
                              className="fc-subject-title"
                              onClick={() => selectFcNode("subject", s.id)}
                            >
                              <BookOpen aria-hidden="true" />
                              <span>{s.name}</span>
                              <small>
                                {st.total} {st.total === 1 ? "cartão" : "cartões"}
                              </small>
                            </button>

                            <button
                              type="button"
                              className="secondary"
                              disabled={!dueIds.length}
                              onClick={() => startReview(dueIds)}
                            >
                              <Play aria-hidden="true" /> Revisar ({st.due})
                            </button>
                          </div>

                          <div className="fc-rows">
                            {flatTopics(s.id).map(({ topic, level }) => {
                              const ts = cardStats(cardsOfTopic(topic));
                              const pct = ts.total ? Math.round((ts.mastered / ts.total) * 100) : 0;

                              return (
                                <button
                                  type="button"
                                  className="fc-row"
                                  key={topic.id}
                                  style={{ paddingLeft: 12 + level * 18 }}
                                  onClick={() => selectFcNode("topic", topic.id)}
                                >
                                  <span className="fc-row-name">{topic.name}</span>

                                  <span className="fc-row-cols">
                                    <span className={ts.due > 0 ? "hot" : ""}>
                                      <b>{ts.due}</b> a revisar
                                    </span>
                                    <span>
                                      <b>{ts.fresh}</b> novos
                                    </span>
                                    <span>
                                      <b>{ts.mastered}</b> dominados
                                    </span>
                                    <span>
                                      <b>{ts.total}</b> no total
                                    </span>
                                  </span>

                                  <span
                                    className="fc-bar"
                                    title={pct + "% dominado"}
                                    aria-hidden="true"
                                  >
                                    <i style={{ width: pct + "%" }} />
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </section>
                      );
                    })}
                </>
              )}
            </>
          );

          // ---------- tela de uma matéria ou de um assunto ----------
          const nodeView = () => (
            <>
              <div className="cad-crumb">
                {nodeSubject?.name}
                {nodePath.length ? " / " + nodePath.map(t => t.name).join(" / ") : ""}
              </div>

              <h2 className="cad-title">
                {nodePath.length ? nodePath[nodePath.length - 1].name : nodeSubject?.name}
              </h2>

              <div className="fc-stats">
                {statTile("A revisar hoje", nodeStats.due, true)}
                {statTile("Próximos 7 dias", nodeStats.soon)}
                {statTile("Dominados", nodeStats.mastered)}
                {statTile("Total", nodeStats.total)}
              </div>

              <div className="fc-node-actions">
                <button
                  type="button"
                  onClick={() => startReview(nodeDueIds)}
                  disabled={!nodeDueIds.length}
                >
                  <Play aria-hidden="true" /> Revisar vencidos deste{" "}
                  {nodeTopic ? "assunto" : "matéria"} ({nodeStats.due})
                </button>

                <button
                  type="button"
                  className="secondary"
                  onClick={() => startReview(allDueIds)}
                  disabled={!allDueIds.length}
                >
                  Revisar todos os vencidos ({allStats.due})
                </button>

                {undoInfo && (
                  <button type="button" className="secondary" onClick={undoLastReview}>
                    <Undo2 aria-hidden="true" /> Desfazer última revisão
                  </button>
                )}
              </div>

              <div className="fc-tabs" role="tablist">
                {filterTab("all", "Todos", nodeStats.total)}
                {filterTab("due", "A revisar", nodeStats.due)}
                {filterTab("mastered", "Dominados", nodeStats.mastered)}
              </div>

              {listed.length === 0 ? (
                <p className="muted fc-none">
                  {fcFilter === "due"
                    ? "Nenhum cartão para revisar hoje neste filtro."
                    : fcFilter === "mastered"
                      ? "Você ainda não marcou nenhum cartão como dominado aqui."
                      : "Nenhum cartão aqui ainda."}
                </p>
              ) : (
                <div className="fc-list">
                  {listed.slice(0, fcLimit).map(renderCardItem)}

                  {listed.length > fcLimit && (
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setFcLimit(n => n + 40)}
                    >
                      Mostrar mais ({listed.length - fcLimit})
                    </button>
                  )}
                </div>
              )}
            </>
          );

          return (
            <section className="cad fc">
              {fcMenuOpen && (
                <div
                  className="cad-backdrop is-open"
                  onClick={() => setFcMenuOpen(false)}
                />
              )}

              <aside className={`cad-menu${fcMenuOpen ? " is-open" : ""}`}>
                <div style={{ padding: "14px 14px 0" }}>
                  <button
                    type="button"
                    className="secondary"
                    style={{ width: "100%", justifyContent: "center" }}
                    onClick={() => {
                      setFcImportOpen(true);
                      setFcMenuOpen(false);
                    }}
                  >
                    <Plus aria-hidden="true" /> Importar matéria do TEC/edital
                  </button>
                </div>
                <div className="cad-search">
                  <Search aria-hidden="true" />
                  <input
                    type="search"
                    value={fcSearch}
                    onChange={e => setFcSearch(e.target.value)}
                    placeholder="Buscar assunto"
                    aria-label="Buscar assunto"
                  />
                </div>

                <div className="cad-tree">
                  <button
                    type="button"
                    className={`cad-pick fc-today${!nodeValid ? " is-selected" : ""}`}
                    onClick={() => {
                      if (selected) exitReview();
                      setFcNode(null);
                      setFcMenuOpen(false);
                    }}
                  >
                    <Play aria-hidden="true" />
                    <span className="cad-name">Hoje</span>
                    {allStats.due > 0 && <span className="fc-badge">{allStats.due}</span>}
                  </button>

                  {visibleSubjects.length === 0 && (
                    <p className="cad-hint">
                      {cards.length === 0
                        ? "Nenhum cartão ainda."
                        : "Nenhum assunto encontrado."}
                    </p>
                  )}

                  {visibleSubjects.map(subject => {
                    const subjectHit = q !== "" && subject.name.toLowerCase().includes(q);
                    const filter = q !== "" && !subjectHit;
                    const expanded = q ? true : fcOpenSubject === subject.id;
                    const st = cardStats(cardsOfSubject(subject.id));
                    const isSel = fcNode?.kind === "subject" && fcNode.id === subject.id;

                    const roots = childrenOf(subject.id, null).filter(
                      t => topicHasCards(t) && (!filter || branchMatches(t))
                    );

                    return (
                      <div className="cad-subject" key={subject.id}>
                        <div className="cad-line">
                          <button
                            type="button"
                            className="cad-toggle"
                            aria-label={expanded ? "Recolher matéria" : "Abrir matéria"}
                            aria-expanded={expanded}
                            onClick={() =>
                              setFcOpenSubject(fcOpenSubject === subject.id ? null : subject.id)
                            }
                          >
                            <ChevronRight
                              className={`cad-chev${expanded ? " open" : ""}`}
                              size={16}
                            />
                          </button>

                          <button
                            type="button"
                            className={`cad-pick fc-subject${isSel ? " is-selected" : ""}`}
                            onClick={() => selectFcNode("subject", subject.id)}
                          >
                            <BookOpen aria-hidden="true" />
                            <span className="cad-name">{subject.name}</span>

                            {st.due > 0 && (
                              <span
                                className="fc-badge"
                                title={st.due + " para revisar hoje"}
                              >
                                {st.due}
                              </span>
                            )}
                          </button>
                        </div>

                        {expanded && roots.length > 0 && (
                          <div className="cad-children">
                            {roots.map(r => renderTopic(r, filter))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </aside>

              {fcImportOpen && (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="fc-import-title"
                  style={{
                    position: "fixed",
                    inset: 0,
                    zIndex: 1000,
                    background: "rgba(0,0,0,.68)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: 16
                  }}
                >
                  <div
                    style={{
                      width: "min(900px, 100%)",
                      maxHeight: "90vh",
                      overflowY: "auto",
                      background: "var(--panel, #172033)",
                      color: "var(--text, #f4f6fb)",
                      border: "1px solid var(--border, rgba(255,255,255,.14))",
                      borderRadius: 16,
                      padding: 22,
                      boxShadow: "0 24px 80px rgba(0,0,0,.4)"
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                      <div>
                        <h2 id="fc-import-title" style={{ margin: 0 }}>Importar matéria e assuntos</h2>
                        <p className="muted" style={{ margin: "6px 0 0" }}>
                          Cole a lista do TEC ou do edital. Os links e as contagens de questões serão ignorados.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="secondary icon"
                        aria-label="Fechar importação"
                        onClick={() => setFcImportOpen(false)}
                      >
                        <X aria-hidden="true" />
                      </button>
                    </div>

                    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 12, marginTop: 18 }}>
                      <label>
                        Nome da matéria
                        <input
                          value={fcImportSubjectName}
                          onChange={e => setFcImportSubjectName(e.target.value)}
                          placeholder="Ex.: Matemática"
                        />
                      </label>

                      <label>
                        Conteúdo copiado do TEC/edital
                        <textarea
                          value={fcImportText}
                          onChange={e => {
                            setFcImportText(e.target.value);
                            setFcImportDraft([]);
                          }}
                          rows={9}
                          placeholder={"Exemplo:\n1. Conjuntos\n1.1. Noções básicas\n1.2. Operações\n2. Números\n2.1. Números naturais"}
                        />
                      </label>

                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <span className="muted">{fcImportText.length.toLocaleString("pt-BR")} caracteres</span>
                        <button type="button" onClick={prepareFlashcardCatalogImport} disabled={!fcImportText.trim()}>
                          <ListTree aria-hidden="true" /> Organizar e visualizar
                        </button>
                      </div>
                    </div>

                    {fcImportDraft.length > 0 && (
                      <div style={{ marginTop: 20 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
                          <h3 style={{ margin: 0 }}>Prévia editável</h3>
                          <span className="muted">{fcImportDraft.length} itens identificados</span>
                        </div>
                        <p className="muted" style={{ marginTop: 6 }}>
                          Ajuste os nomes ou escolha outro assunto pai. Itens removidos também terão seus descendentes removidos da prévia.
                        </p>

                        <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
                          {fcImportDraft.map((item, index) => {
                            const possibleParents = fcImportDraft.slice(0, index);
                            return (
                              <div
                                key={item.id}
                                style={{
                                  display: "grid",
                                  gridTemplateColumns: "minmax(160px, 1.4fr) minmax(150px, 1fr) auto",
                                  gap: 8,
                                  alignItems: "center",
                                  padding: 9,
                                  border: "1px solid var(--border, rgba(255,255,255,.12))",
                                  borderRadius: 10,
                                  marginLeft: Math.min(
                                    24,
                                    item.parentId ? 10 : 0
                                  )
                                }}
                              >
                                <input
                                  aria-label={`Nome do item ${index + 1}`}
                                  value={item.name}
                                  onChange={e => updateImportTopic(item.id, { name: e.target.value })}
                                />
                                <select
                                  aria-label={`Assunto pai de ${item.name}`}
                                  value={item.parentId ?? ""}
                                  onChange={e => updateImportTopic(item.id, { parentId: e.target.value || null })}
                                >
                                  <option value="">Assunto principal</option>
                                  {possibleParents.map(parent => (
                                    <option key={parent.id} value={parent.id}>
                                      {parent.name}
                                    </option>
                                  ))}
                                </select>
                                <button
                                  type="button"
                                  className="secondary icon"
                                  aria-label={`Remover ${item.name} e seus subassuntos`}
                                  title="Remover item e seus subassuntos"
                                  onClick={() => removeImportTopic(item.id)}
                                >
                                  <Trash2 aria-hidden="true" />
                                </button>
                              </div>
                            );
                          })}
                        </div>

                        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap", marginTop: 18 }}>
                          <button
                            type="button"
                            className="secondary"
                            onClick={() => {
                              setFcImportDraft([]);
                              setFcImportText("");
                            }}
                            disabled={fcImportBusy}
                          >
                            Limpar prévia
                          </button>
                          <button
                            type="button"
                            onClick={confirmFlashcardCatalogImport}
                            disabled={fcImportBusy || !fcImportSubjectName.trim() || !fcImportDraft.length || fcImportDraft.some(item => !item.name.trim())}
                          >
                            {fcImportBusy ? "Cadastrando..." : `Confirmar cadastro (${fcImportDraft.length})`}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="cad-main">
                <div className="cad-mobilebar">
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => setFcMenuOpen(true)}
                  >
                    <ListTree aria-hidden="true" /> Matérias e assuntos
                  </button>
                </div>

                {selected ? reviewView() : nodeValid ? nodeView() : overview()}
              </div>
            </section>
          );
        })()}

        {(page === "questions" || page === "question-bank") && (
          <>
            {page === "questions" && <section className="panel">
              <h2>Gerar flashcards pela teoria</h2>
              <p className="muted">
                Gere cartões sem precisar cadastrar ou analisar uma questão. Você pode usar a teoria do Caderno ou colar um texto próprio.
              </p>

              <label>
                Fonte da teoria
                <select
                  value={theoryCardSource}
                  onChange={e => {
                    setTheoryCardSource(e.target.value as "caderno" | "manual");
                    setTheoryCardResult(null);
                    setTheoryCardDecisions({});
                    setMessage("");
                  }}
                >
                  <option value="caderno">Usar teoria do Caderno de Teorias</option>
                  <option value="manual">Colar minha própria teoria</option>
                </select>
              </label>

              {theoryCardSource === "manual" && (
                <label>
                  Cole sua teoria
                  <textarea
                    value={manualTheoryText}
                    onChange={e => {
                      setManualTheoryText(e.target.value);
                      setTheoryCardResult(null);
                      setTheoryCardDecisions({});
                    }}
                    rows={10}
                    maxLength={30000}
                    placeholder="Cole aqui a teoria completa. Pode ser conteúdo de apostila, professor, PDF ou suas próprias anotações..."
                  />
                  <span className="muted">{manualTheoryText.length.toLocaleString("pt-BR")} / 30.000 caracteres</span>
                </label>
              )}

              <label>
                Matéria
                <select
                  value={theoryCardSubjectId}
                  onChange={e => {
                    setTheoryCardSubjectId(e.target.value);
                    setTheoryCardTopicId("");
                    setTheoryCardResult(null);
                    setTheoryCardDecisions({});
                  }}
                >
                  <option value="">Selecione</option>
                  {subjects.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}
                </select>
              </label>

              <label>
                Assunto
                <select
                  value={theoryCardTopicId}
                  onChange={e => {
                    setTheoryCardTopicId(e.target.value);
                    setTheoryCardResult(null);
                    setTheoryCardDecisions({});
                  }}
                  disabled={!theoryCardSubjectId}
                >
                  <option value="">Selecione</option>
                  {theoryCardTopics.map(({ topic, level }) => (
                    <option value={topic.id} key={topic.id}>
                      {"　".repeat(level)}{topic.name}
                    </option>
                  ))}
                </select>
              </label>

              {theoryCardSubjectId && theoryCardTopicId && theoryCardSource === "caderno" && (
                <div className="callout">
                  <BookOpen aria-hidden="true" />
                  {selectedTheoryForCards?.content?.trim()
                    ? <>Teoria encontrada: <b>{selectedTheoryForCards.title || "Teoria sem título"}</b>.</>
                    : "Não existe teoria salva para este assunto. Escolha a opção de colar sua própria teoria ou cadastre uma no Caderno."}
                </div>
              )}

              <div className="question-actions">
                <button
                  type="button"
                  onClick={generateTheoryFlashcards}
                  disabled={generatingTheoryCards || !theoryCardTopicId || (theoryCardSource === "manual" ? !manualTheoryText.trim() : !selectedTheoryForCards?.content?.trim())}
                >
                  <BrainCircuit aria-hidden="true" />
                  {generatingTheoryCards ? "Gerando flashcards..." : "Gerar flashcards pela teoria"}
                </button>
              </div>

              {theoryCardResult && (() => {
                const suggestions: any[] = theoryCardResult.flashcards || [];
                const decided = suggestions.filter((_: any, i: number) => theoryCardDecisions[i]).length;
                const pending = suggestions.length - decided;
                const added = suggestions.filter((_: any, i: number) => theoryCardDecisions[i] === "added").length;
                const discarded = suggestions.filter((_: any, i: number) => theoryCardDecisions[i] === "discarded").length;

                return (
                  <div className="theory-card-results">
                    <div className="fc-sugg-head">
                      <h3>Prévia dos flashcards</h3>
                      {suggestions.length > 0 && <span className="fc-sugg-count">{decided} de {suggestions.length} decididos</span>}
                      {pending > 0 && (
                        <button type="button" className="secondary" disabled={savingTheoryCards} onClick={addRemainingTheoryCards}>
                          <Plus aria-hidden="true" /> Adicionar todos os restantes
                        </button>
                      )}
                    </div>

                    <p className="fc-analysis">{theoryCardResult.analysis}</p>
                    {theoryCardResult.skippedDuplicates > 0 && (
                      <p className="fc-hint">{theoryCardResult.skippedDuplicates} cartões repetidos ou muito semelhantes foram ignorados.</p>
                    )}
                    {!suggestions.length && <p className="muted">Nenhum cartão novo foi sugerido para esta teoria.</p>}

                    {suggestions.map((f: any, i: number) => {
                      const decision = theoryCardDecisions[i];
                      const editing = theoryCardEditing === i;
                      return (
                        <article className={`fc-sugg${decision ? " is-" + decision : ""}`} key={i}>
                          <div className="fc-sugg-tags">
                            <span className="fc-sugg-num">Cartão {i + 1}</span>
                            {f.kind && KIND_LABELS[f.kind] && <span className="fc-pill kind">{KIND_LABELS[f.kind]}</span>}
                            {decision === "added" && <span className="fc-pill done">Adicionado</span>}
                            {decision === "discarded" && <span className="fc-pill wait">Descartado</span>}
                          </div>

                          {editing ? (
                            <div className="fc-edit">
                              <label>Pergunta<textarea rows={2} value={f.question || ""} onChange={e => updateTheoryCard(i, "question", e.target.value)} /></label>
                              <label>Resposta<textarea rows={3} value={f.answer || ""} onChange={e => updateTheoryCard(i, "answer", e.target.value)} /></label>
                              <label>Explicação<textarea rows={2} value={f.explanation || ""} onChange={e => updateTheoryCard(i, "explanation", e.target.value)} /></label>
                            </div>
                          ) : (
                            <>
                              <b className="fc-sugg-q">{f.question}</b>
                              <p className="fc-sugg-a">{f.answer}</p>
                              {f.explanation && <small>{f.explanation}</small>}
                            </>
                          )}
                          {f.reason && !editing && <p className="fc-sugg-reason"><b>Por que vale a pena:</b> {f.reason}</p>}

                          {!decision && (
                            <div className="fc-sugg-actions">
                              <button type="button" disabled={savingTheoryCards || !f.question?.trim() || !f.answer?.trim()} onClick={() => addTheoryCard(i)}><Check aria-hidden="true" /> Adicionar</button>
                              <button type="button" className="secondary" onClick={() => setTheoryCardEditing(editing ? null : i)}><Pencil aria-hidden="true" /> {editing ? "Concluir edição" : "Editar"}</button>
                              <button type="button" className="secondary" onClick={() => discardTheoryCard(i)}><X aria-hidden="true" /> Descartar</button>
                            </div>
                          )}
                          {decision === "discarded" && (
                            <div className="fc-sugg-actions"><button type="button" className="secondary" onClick={() => restoreTheoryCard(i)}><Undo2 aria-hidden="true" /> Voltar atrás</button></div>
                          )}
                        </article>
                      );
                    })}

                    {suggestions.length > 0 && pending === 0 && (
                      <p className="fc-hint">Tudo decidido: {added} cartões adicionados e {discarded} descartados.</p>
                    )}
                  </div>
                );
              })()}
            </section>}

            {page === "questions" && <section className="panel">
              <h2>Enviar questão</h2>

              <label>
                Matéria
                <select
                  value={question.subject_id}
                  onChange={e =>
                    setQuestion({
                      ...question,
                      subject_id: e.target.value,
                      topic_id: ""
                    })
                  }
                >
                  <option value="">Selecione</option>

                  {subjects.map(s => (
                    <option value={s.id} key={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Assunto
                <select
                  value={question.topic_id}
                  onChange={e =>
                    setQuestion({
                      ...question,
                      topic_id: e.target.value
                    })
                  }
                >
                  <option value="">Selecione</option>

                  {hierarchicalTopics.map(({ topic, level }) => (
  <option value={topic.id} key={topic.id}>
    {"　".repeat(level)}{topic.name}
  </option>
))}
                  
                </select>
              </label>

              <label>
                Enunciado
                <textarea
                  rows={5}
                  value={question.statement}
                  onChange={e =>
                    setQuestion({
                      ...question,
                      statement: e.target.value
                    })
                  }
                />
              </label>

              <label>
                Gabarito
                <input
                  value={question.answer_key}
                  onChange={e =>
                    setQuestion({
                      ...question,
                      answer_key: e.target.value
                    })
                  }
                />
              </label>

              <label>
                Sua resposta
                <input
                  value={question.user_answer}
                  onChange={e =>
                    setQuestion({
                      ...question,
                      user_answer: e.target.value
                    })
                  }
                />
              </label>

              <label>
                Explicação do professor
                <textarea
                  value={question.teacher_explanation}
                  onChange={e =>
                    setQuestion({
                      ...question,
                      teacher_explanation: e.target.value
                    })
                  }
                />
              </label>

              <label>
                Comentário de aluno / sua explicação
                <textarea
                  value={question.student_explanation}
                  onChange={e =>
                    setQuestion({
                      ...question,
                      student_explanation: e.target.value
                    })
                  }
                />
              </label>

    <div className="question-actions">
  <button
    type="button"
    onClick={saveQuestion}
    disabled={
      busy ||
      !question.statement.trim() ||
      !question.subject_id ||
      !question.topic_id
    }
  >
    Salvar no Banco de Questões
  </button>

  <button
    type="button"
    onClick={analyze}
    disabled={
      busy ||
      !question.statement.trim() ||
      !question.subject_id ||
      !question.topic_id
    }
  >
    Analisar questão com IA
  </button>
</div>
            </section>}
            {page === "question-bank" && <section className="panel">
  <h2>Banco de Questões</h2>

  <div className="question-bank-toolbar">
    <button type="button" onClick={() => setPage("questions")}>
      <Plus /> Nova questão / Analisar com IA
    </button>
  </div>

  <p className="muted">
    {savedQuestions.length} questões cadastradas.
  </p>

  {savedQuestions.length === 0 ? (
    <p className="muted">
      Nenhuma questão cadastrada ainda.
    </p>
  ) : (
    savedQuestions.map(q => (
      <article
        className="suggestion"
        key={q.id}
        onClick={() => {
  setQuestion({
    subject_id: q.subject_id,
    topic_id: q.topic_id || "",
    statement: q.statement,
    answer_key: q.answer_key || "",
    user_answer: q.user_answer || "",
    teacher_explanation: q.teacher_explanation || "",
    student_explanation: q.student_explanation || ""
  });

  setSavedQuestionId(q.id);

  setAnalysis(null);
  setPage("questions");
  setMessage("Questão carregada para análise.");
}}
        style={{ cursor: "pointer" }}
      >
        <small>
          {subjects.find(s => s.id === q.subject_id)?.name ||
            "Matéria não identificada"}
          {" • "}
          {topics.find(t => t.id === q.topic_id)?.name ||
            "Assunto não identificado"}
        </small>

        <p>{q.statement}</p>
        <button
  type="button"
  onClick={(e) => {
    e.stopPropagation();
    deleteQuestion(q.id);
  }}
  disabled={busy}
>
  Excluir
</button>
        

        {q.answer_key && (
          <p>
            <b>Gabarito:</b> {q.answer_key}
          </p>
        )}

        <small>
          Cadastrada em:{" "}
          {new Date(q.created_at).toLocaleDateString("pt-BR")}
        </small>
      </article>
    ))
  )}
</section>}

            {page === "questions" && analysis && (() => {
              const suggestions: any[] = analysis.flashcards || [];
              const decidedCount = suggestions.filter((_, i) => cardDecisions[i]).length;
              const addedCount = suggestions.filter((_, i) => cardDecisions[i] === "added").length;
              const discardedCount = suggestions.filter((_, i) => cardDecisions[i] === "discarded").length;
              const pendingCount = suggestions.length - decidedCount;

              return (
                <section className="panel">
                  <h2>Análise</h2>
                  <p className="fc-analysis">{analysis.analysis}</p>

                  <div className="fc-sugg-head">
                    <h3>Flashcards sugeridos</h3>

                    {suggestions.length > 0 && (
                      <span className="fc-sugg-count">
                        {decidedCount} de {suggestions.length} decididos
                      </span>
                    )}

                    {pendingCount > 1 && (
                      <button
                        type="button"
                        className="secondary"
                        disabled={savingSuggestion}
                        onClick={addRemainingSuggestions}
                      >
                        <Plus aria-hidden="true" /> Adicionar todos os restantes
                      </button>
                    )}
                  </div>

                  {analysis.skippedDuplicates > 0 && (
                    <p className="fc-hint">
                      {analysis.skippedDuplicates}{" "}
                      {analysis.skippedDuplicates === 1
                        ? "sugestão foi removida por já ser parecida com um cartão que você tem."
                        : "sugestões foram removidas por já serem parecidas com cartões que você tem."}
                    </p>
                  )}

                  {suggestions.length === 0 && (
                    <p className="muted">
                      A IA não encontrou conteúdo novo e confiável para virar flashcard nesta questão.
                    </p>
                  )}

                  {suggestions.map((f: any, i: number) => {
                    const decision = cardDecisions[i];
                    const editing = editingSuggestion === i;

                    return (
                      <article
                        className={`fc-sugg${decision ? " is-" + decision : ""}`}
                        key={i}
                      >
                        <div className="fc-sugg-tags">
                          <span className="fc-sugg-num">Cartão {i + 1}</span>

                          {f.kind && KIND_LABELS[f.kind] && (
                            <span className="fc-pill kind">{KIND_LABELS[f.kind]}</span>
                          )}

                          {f.confidence === "media" && (
                            <span className="fc-pill hard" title="Confira antes de adicionar">
                              Confira
                            </span>
                          )}

                          {decision === "added" && <span className="fc-pill done">Adicionado</span>}
                          {decision === "discarded" && <span className="fc-pill wait">Descartado</span>}
                        </div>

                        {editing ? (
                          <div className="fc-edit">
                            <label>
                              Pergunta
                              <textarea
                                rows={2}
                                value={f.question || ""}
                                onChange={e => updateSuggestion(i, "question", e.target.value)}
                              />
                            </label>

                            <label>
                              Resposta
                              <textarea
                                rows={3}
                                value={f.answer || ""}
                                onChange={e => updateSuggestion(i, "answer", e.target.value)}
                              />
                            </label>

                            <label>
                              Explicação
                              <textarea
                                rows={2}
                                value={f.explanation || ""}
                                onChange={e => updateSuggestion(i, "explanation", e.target.value)}
                              />
                            </label>
                          </div>
                        ) : (
                          <>
                            <b className="fc-sugg-q">{f.question || f.q}</b>
                            <p className="fc-sugg-a">{f.answer || f.a}</p>
                            {(f.explanation || f.ex) && <small>{f.explanation || f.ex}</small>}
                          </>
                        )}

                        {f.reason && !editing && (
                          <p className="fc-sugg-reason">
                            <b>Por que vale a pena:</b> {f.reason}
                          </p>
                        )}

                        {!decision && (
                          <div className="fc-sugg-actions">
                            <button
                              type="button"
                              disabled={savingSuggestion || !(f.question || f.q) || !(f.answer || f.a)}
                              onClick={() => addSuggestion(i)}
                            >
                              <Check aria-hidden="true" /> Adicionar
                            </button>

                            <button
                              type="button"
                              className="secondary"
                              onClick={() => setEditingSuggestion(editing ? null : i)}
                            >
                              <Pencil aria-hidden="true" /> {editing ? "Concluir edição" : "Editar"}
                            </button>

                            <button
                              type="button"
                              className="secondary"
                              onClick={() => discardSuggestion(i)}
                            >
                              <X aria-hidden="true" /> Descartar
                            </button>
                          </div>
                        )}

                        {decision === "discarded" && (
                          <div className="fc-sugg-actions">
                            <button
                              type="button"
                              className="secondary"
                              onClick={() => restoreSuggestion(i)}
                            >
                              <Undo2 aria-hidden="true" /> Voltar atrás
                            </button>
                          </div>
                        )}
                      </article>
                    );
                  })}

                  {suggestions.length > 0 && pendingCount === 0 && (
                    <p className="fc-hint">
                      Tudo decidido: {addedCount}{" "}
                      {addedCount === 1 ? "cartão adicionado" : "cartões adicionados"} e{" "}
                      {discardedCount}{" "}
                      {discardedCount === 1 ? "descartado" : "descartados"}.
                    </p>
                  )}

                  {THEORY_ENABLED && analysis.theoryProposal && (
                    <div className="suggestion">
                      <h3>Proposta de Teoria da IA</h3>

                      <p>
                        <b>Ação:</b>{" "}
                        {analysis.theoryProposal.action === "create"
                          ? "Criar nova teoria"
                          : analysis.theoryProposal.action === "update"
                            ? "Atualizar teoria existente"
                            : "Manter teoria atual"}
                      </p>

                      <p>
                        <b>Justificativa:</b> {analysis.theoryProposal.reason}
                      </p>

                      <h4>{analysis.theoryProposal.title}</h4>

                      <textarea
                        rows={14}
                        value={analysis.theoryProposal.content || ""}
                        onChange={e =>
                          setAnalysis({
                            ...analysis,
                            theoryProposal: {
                              ...analysis.theoryProposal,
                              content: e.target.value
                            }
                          })
                        }
                        disabled={analysis.theoryProposal.action === "keep"}
                      />

                      {analysis.theoryProposal.action !== "keep" ? (
                        <button onClick={approveTheoryProposal} disabled={busy}>
                          Aprovar e salvar teoria
                        </button>
                      ) : (
                        <p className="muted">
                          A teoria existente foi considerada adequada. Nenhuma alteração será feita.
                        </p>
                      )}
                    </div>
                  )}
                </section>
              );
            })()}
          </>
        )}

        
{THEORY_ENABLED && page === "theories" && (() => {
  const q = cadSearch.trim().toLowerCase();

  const childrenOf = (subjectId: string, parentId: string | null) =>
    topics.filter(
      t => t.subject_id === subjectId && t.parent_topic_id === parentId
    );

  const branchMatches = (topic: Topic): boolean =>
    topic.name.toLowerCase().includes(q) ||
    childrenOf(topic.subject_id, topic.id).some(branchMatches);

  const ordered: Topic[] = [];
  const walk = (subjectId: string, parentId: string | null): void => {
    childrenOf(subjectId, parentId).forEach(t => {
      ordered.push(t);
      walk(subjectId, t.id);
    });
  };
  subjects.forEach(s => walk(s.id, null));

  const selectTopic = (id: string) => {
    setSelectedTheoryTopicId(id);
    setCadMenuOpen(false);
  };

  const goTo = (topic: Topic) => {
    setSelectedTheoryTopicId(topic.id);
    setExpandedTheorySubjects(new Set<string>([topic.subject_id]));
    setExpandedTheoryNodes(prev => {
      const next = new Set(prev);
      let parentId: string | null = topic.parent_topic_id;

      while (parentId) {
        next.add(parentId);
        const pid: string = parentId;
        const parent = topics.find(x => x.id === pid);
        parentId = parent ? parent.parent_topic_id : null;
      }

      return next;
    });
  };

  const renderNode = (topic: Topic, filter: boolean): React.ReactNode => {
    const allChildren = childrenOf(topic.subject_id, topic.id);
    const children = filter ? allChildren.filter(branchMatches) : allChildren;
    const isOpen = q ? true : expandedTheoryNodes.has(topic.id);
    const isSelected = topic.id === selectedTheoryTopicId;

    const hasTheory = theories.some(
      t => t.topic_id === topic.id && t.subject_id === topic.subject_id
    );

    return (
      <div className="cad-node" key={topic.id}>
        <div className="cad-line">
          {children.length > 0 ? (
            <button
              type="button"
              className="cad-toggle"
              aria-label={isOpen ? "Recolher subtópicos" : "Mostrar subtópicos"}
              aria-expanded={isOpen}
              onClick={() => {
                setExpandedTheoryNodes(prev => {
                  const next = new Set(prev);

                  if (next.has(topic.id)) {
                    next.delete(topic.id);
                  } else {
                    next.add(topic.id);
                  }

                  return next;
                });
              }}
            >
              <ChevronRight
                className={`cad-chev${isOpen ? " open" : ""}`}
                size={16}
              />
            </button>
          ) : (
            <span className="cad-spacer" />
          )}

          <button
            type="button"
            className={`cad-pick${isSelected ? " is-selected" : ""}`}
            aria-current={isSelected ? "true" : undefined}
            onClick={() => selectTopic(topic.id)}
          >
            <span className="cad-name">{topic.name}</span>
            <span
              className={`cad-dot${hasTheory ? " has-theory" : ""}`}
              role="img"
              aria-label={
                hasTheory ? "Possui teoria" : "Sem teoria cadastrada"
              }
              title={hasTheory ? "Possui teoria" : "Sem teoria cadastrada"}
            />
          </button>
        </div>

        {isOpen && children.length > 0 && (
          <div className="cad-children">
            {children.map(child => renderNode(child, filter))}
          </div>
        )}
      </div>
    );
  };

  const visibleSubjects = subjects.filter(subject => {
    if (!q) return true;
    if (subject.name.toLowerCase().includes(q)) return true;
    return childrenOf(subject.id, null).some(branchMatches);
  });

  return (
    <section className="cad">
      {cadMenuOpen && (
        <div
          className="cad-backdrop is-open"
          onClick={() => setCadMenuOpen(false)}
        />
      )}

      <aside className={`cad-menu${cadMenuOpen ? " is-open" : ""}`}>
        <div className="cad-search">
          <Search aria-hidden="true" />
          <input
            type="search"
            value={cadSearch}
            onChange={e => setCadSearch(e.target.value)}
            placeholder="Buscar assunto"
            aria-label="Buscar assunto"
          />
        </div>

        <div className="cad-tree">
          {visibleSubjects.length === 0 && (
            <p className="cad-hint">
              {subjects.length === 0
                ? "Nenhuma matéria ainda. Use o botão Adicionar."
                : "Nenhum assunto encontrado."}
            </p>
          )}

          {visibleSubjects.map(subject => {
            const subjectHit = q !== "" && subject.name.toLowerCase().includes(q);
            const filter = q !== "" && !subjectHit;
            const allRoots = childrenOf(subject.id, null);
            const roots = filter ? allRoots.filter(branchMatches) : allRoots;
            const expanded = q ? true : expandedTheorySubjects.has(subject.id);

            return (
              <div className="cad-subject" key={subject.id}>
                <button
                  type="button"
                  className="cad-subject-btn"
                  aria-expanded={expanded}
                  onClick={() =>
                    setExpandedTheorySubjects(prev =>
                      prev.has(subject.id)
                        ? new Set<string>()
                        : new Set<string>([subject.id])
                    )
                  }
                >
                  <BookOpen aria-hidden="true" />
                  <span className="cad-name">{subject.name}</span>
                  <ChevronRight
                    className={`cad-chev${expanded ? " open" : ""}`}
                    aria-hidden="true"
                  />
                </button>

                {expanded && (
                  <div className="cad-children">
                    {roots.length === 0 ? (
                      <p className="cad-hint">Sem assuntos ainda.</p>
                    ) : (
                      roots.map(root => renderNode(root, filter))
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="cad-add">
          <button
            type="button"
            className="secondary cad-add-toggle"
            aria-expanded={cadAddOpen}
            onClick={() => setCadAddOpen(open => !open)}
          >
            {cadAddOpen ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {cadAddOpen ? "Fechar" : "Adicionar"}
          </button>

          {cadAddOpen && (
            <div className="cad-add-form">
              <div className="cad-tabs" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={cadAddTab === "subject"}
                  className={cadAddTab === "subject" ? "is-on" : ""}
                  onClick={() => setCadAddTab("subject")}
                >
                  Matéria
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={cadAddTab === "topic"}
                  className={cadAddTab === "topic" ? "is-on" : ""}
                  onClick={() => setCadAddTab("topic")}
                >
                  Assunto
                </button>
              </div>

              {cadAddTab === "subject" ? (
                <>
                  <label>
                    Nome da matéria
                    <input
                      value={newSubjectName}
                      onChange={e => setNewSubjectName(e.target.value)}
                      placeholder="Ex.: Matemática"
                    />
                  </label>

                  <button
                    type="button"
                    className="cad-submit"
                    onClick={addSubject}
                    disabled={busy}
                  >
                    Adicionar matéria
                  </button>
                </>
              ) : (
                <>
                  <label>
                    Matéria
                    <select
                      value={newTopicSubjectId}
                      onChange={e => {
                        setNewTopicSubjectId(e.target.value);
                        setNewTopicParentId("");
                      }}
                    >
                      <option value="">Selecione a matéria</option>
                      {subjects.map(subject => (
                        <option key={subject.id} value={subject.id}>
                          {subject.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label>
                    Assunto pai
                    <select
                      value={newTopicParentId}
                      onChange={e => setNewTopicParentId(e.target.value)}
                      disabled={!newTopicSubjectId}
                    >
                      <option value="">Nenhum (assunto principal)</option>

                      {(() => {
                        const result: { topic: Topic; level: number }[] = [];

                        const list = topics.filter(
                          t => t.subject_id === newTopicSubjectId
                        );

                        function collect(parentId: string | null, level: number) {
                          list
                            .filter(t => t.parent_topic_id === parentId)
                            .forEach(t => {
                              result.push({ topic: t, level });
                              collect(t.id, level + 1);
                            });
                        }

                        collect(null, 0);

                        return result.map(({ topic, level }) => (
                          <option key={topic.id} value={topic.id}>
                            {"— ".repeat(level)}{topic.name}
                          </option>
                        ));
                      })()}
                    </select>
                  </label>

                  <label>
                    Nome do assunto ou tópico
                    <input
                      value={newTopicName}
                      onChange={e => setNewTopicName(e.target.value)}
                      placeholder="Ex.: Conjuntos numéricos"
                      disabled={!newTopicSubjectId}
                    />
                  </label>

                  <button
                    type="button"
                    className="cad-submit"
                    onClick={addTopic}
                    disabled={busy || !newTopicSubjectId}
                  >
                    Adicionar assunto
                  </button>

                  <p className="muted">
                    Sem assunto pai, será criada uma categoria principal.
                    Com assunto pai, será criado um subtópico.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      </aside>

      <div className="cad-main">
        <div className="cad-mobilebar">
          <button
            type="button"
            className="secondary"
            onClick={() => setCadMenuOpen(true)}
          >
            <ListTree aria-hidden="true" /> Assuntos
          </button>
        </div>

        {(() => {
          const selectedTopic = topics.find(
            t => t.id === selectedTheoryTopicId
          );

          if (!selectedTopic) {
            return (
              <div className="cad-empty">
                <BookOpen aria-hidden="true" />
                <h3>Escolha um assunto</h3>
                <p>
                  Abra uma matéria no menu e clique em um assunto
                  para consultar a teoria.
                </p>
              </div>
            );
          }

          const selectedSubject = subjects.find(
            s => s.id === selectedTopic.subject_id
          );

          const theory = theories.find(
            t =>
              t.topic_id === selectedTopic.id &&
              t.subject_id === selectedTopic.subject_id
          );

          const path: Topic[] = [];
          let current: Topic | undefined = selectedTopic;

          while (current) {
            path.unshift(current);

            current = current.parent_topic_id
              ? topics.find(t => t.id === current?.parent_topic_id)
              : undefined;
          }

          const position = ordered.findIndex(t => t.id === selectedTopic.id);
          const prevTopic = position > 0 ? ordered[position - 1] : undefined;
          const nextTopic =
            position >= 0 && position < ordered.length - 1
              ? ordered[position + 1]
              : undefined;

          return (
            <>
              <div className="theory-breadcrumb cad-crumb">
                {selectedSubject?.name}
                {" / "}
                {path.map(t => t.name).join(" / ")}
              </div>

              <h2 className="cad-title">{theory?.title || selectedTopic.name}</h2>

              <div className="cad-reading">
                {theory ? (
                  <div className="theory-body">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {theory.content}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <div className="cad-empty">
                    <h3>Este assunto ainda está vazio</h3>

                    <p>
                      Nenhuma teoria foi cadastrada para este assunto.
                    </p>

                    <p>
                      Para adicionar conteúdo, registre uma questão
                      em Questões + IA, solicite a análise e aprove
                      a teoria sugerida.
                    </p>

                    <button
                      type="button"
                      onClick={() => setPage("questions")}
                    >
                      Ir para Questões + IA
                    </button>
                  </div>
                )}
              </div>

              {(prevTopic || nextTopic) && (
                <nav className="cad-pager" aria-label="Navegar entre assuntos">
                  {prevTopic ? (
                    <button type="button" onClick={() => goTo(prevTopic)}>
                      <ArrowLeft aria-hidden="true" />
                      <span>
                        <small>Anterior</small>
                        {prevTopic.name}
                      </span>
                    </button>
                  ) : (
                    <span />
                  )}

                  {nextTopic && (
                    <button
                      type="button"
                      className="next"
                      onClick={() => goTo(nextTopic)}
                    >
                      <span>
                        <small>Próximo assunto</small>
                        {nextTopic.name}
                      </span>
                      <ArrowRight aria-hidden="true" />
                    </button>
                  )}
                </nav>
              )}
            </>
          );
        })()}
      </div>
    </section>
  );
})()}
        <footer>
          Memória de Aprovação V2
        </footer>
      </main>
    </div>
  );
}
