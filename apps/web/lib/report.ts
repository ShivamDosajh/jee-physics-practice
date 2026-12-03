/** Shape of reports.json, written by the worker (worker/report.py) and rendered by /report. */
export type MistakeKey =
  | "concept_gap"
  | "wrong_formula"
  | "calculation_slip"
  | "sign_or_unit_error"
  | "misread_question"
  | "incomplete"
  | "unknown";

export type ReportCluster = {
  id: string;
  name: string;
  mastery: number | null;
  previous: number | null;
  low_confidence: boolean;
};

export type Report = {
  attempt_id: string;
  set_seq: number;
  kind: "diagnostic" | "tailored";
  headline: {
    score: number;
    max_score: 120;
    correct: number;
    wrong: number;
    skipped: number;
    not_reached: number;
    accuracy_pct: number;
    attempt_rate_pct: number;
    time_used_ms: number;
    status: "submitted" | "timed_out" | "quit" | "expired";
  };
  clusters: ReportCluster[];
  units: {
    id: string;
    name: string;
    cluster_id: string;
    questions: number;
    correct: number;
    test_score: number | null;
    mastery: number | null;
    delta: number | null;
    median_time_ms: number | null;
    reason: string;
  }[];
  strengths: string[];
  gaps: string[];
  not_assessed: string[];
  lenses: {
    accuracy_pct: number;
    speed: { median_ms: number | null; pace_ms: 144000; slow_count: number };
    method: { explained: number; right_pct: number | null };
    temperament: { attempt_rate_pct: number; marks_lost: number; likely_guesses: number };
  };
  mistakes: Record<MistakeKey, number>;
  questions: {
    position: number;
    question_id: string;
    unit_id: string;
    type: "mcq" | "numerical";
    stem: string;
    options: { id: string; text: string }[] | null;
    student_answer: string | null;
    correct_answer: string;
    is_correct: boolean | null;
    marks: number;
    state: "answered" | "skipped" | "not_reached";
    time_ms: number;
    slow: boolean;
    reasoning_text: string | null;
    verdict: string | null;
    mistake_type: string | null;
    note: string | null;
    solution: string;
  }[];
};

export const MISTAKE_LABELS: Record<MistakeKey, string> = {
  concept_gap: "Concept gap",
  wrong_formula: "Wrong formula",
  calculation_slip: "Calculation slip",
  sign_or_unit_error: "Sign or unit error",
  misread_question: "Misread question",
  incomplete: "Incomplete method",
  unknown: "Unknown (no explanation)",
};
