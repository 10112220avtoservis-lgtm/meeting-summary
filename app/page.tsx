"use client";

import { useEffect, useRef, useState } from "react";
import type { ApiErrorCode, MeetingSummary } from "@/lib/schema.ts";
import { MAX_CHARS } from "@/lib/schema.ts";
import { ERROR_TEXT, EXAMPLE } from "./messages.ts";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; result: MeetingSummary }
  | { kind: "error"; code: ApiErrorCode | "NETWORK" };

const DRAFT_KEY = "meeting-summary:draft";

export default function Home() {
  const [text, setText] = useState("");
  const [hint, setHint] = useState<string | null>(null);
  const [state, setState] = useState<State>({ kind: "idle" });
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const resultRef = useRef<HTMLElement>(null);

  // Keep the draft across reloads so nothing is lost on an error or refresh.
  useEffect(() => {
    const saved = localStorage.getItem(DRAFT_KEY);
    if (saved) setText(saved);
  }, []);
  useEffect(() => {
    localStorage.setItem(DRAFT_KEY, text);
  }, [text]);

  async function run() {
    if (text.trim().length === 0) {
      setHint(ERROR_TEXT.EMPTY_TEXT);
      inputRef.current?.focus();
      return; // no request for empty input
    }
    if (text.length > MAX_CHARS) {
      setHint(ERROR_TEXT.TOO_LONG);
      return;
    }
    setHint(null);
    setCopied(false);
    setState({ kind: "loading" });
    if (window.matchMedia("(max-width: 900px)").matches) {
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    }
    try {
      const res = await fetch("/api/summarize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.error) {
        setState({ kind: "error", code: (data?.error as ApiErrorCode) ?? "MODEL_ERROR" });
        return;
      }
      setState({ kind: "done", result: data as MeetingSummary });
    } catch {
      setState({ kind: "error", code: "NETWORK" });
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") run();
  }

  async function copyResult(result: MeetingSummary) {
    const lines = [
      "Резюме встречи",
      ...result.summary,
      "",
      "Задачи",
      ...(result.tasks.length
        ? result.tasks.map(
            (t) => `• ${t.owner ? `${t.owner} — ` : ""}${t.title}${t.due ? ` (срок: ${t.due})` : ""}`,
          )
        : ["Задачи на встрече не обсуждались."]),
    ];
    await navigator.clipboard.writeText(lines.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const loading = state.kind === "loading";
  const tooLong = text.length > MAX_CHARS;

  return (
    <main className="page">
      <header className="masthead">
        <div className="brand">
          <span className="mark" aria-hidden>
            ◆
          </span>
          Итоги встречи
        </div>
        <p className="lede">
          Вставьте расшифровку разговора и за несколько секунд получите, о чём договорились и кто
          за что отвечает.
        </p>
      </header>

      <div className="grid">
        <section className="card input-card" aria-label="Текст встречи">
          <div className="card-head">
            <label htmlFor="transcript" className="card-title">
              Текст встречи
            </label>
            <button
              type="button"
              className="link"
              onClick={() => {
                setText(EXAMPLE);
                setHint(null);
              }}
              disabled={loading}
            >
              Вставить пример
            </button>
          </div>

          <textarea
            id="transcript"
            ref={inputRef}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (hint) setHint(null);
            }}
            onKeyDown={onKeyDown}
            placeholder={"Маша: Договорились выпустить первую версию в пятницу.\nОлег: Я подготовлю макет…"}
            aria-invalid={Boolean(hint)}
            aria-describedby="transcript-help"
            disabled={loading}
          />

          <div className="input-foot">
            <span id="transcript-help" className={hint ? "hint error" : "hint"} role={hint ? "alert" : undefined}>
              {hint ?? "Подойдёт любая расшифровка: из Zoom, Телемоста или заметок."}
            </span>
            <span className={tooLong ? "count over" : "count"}>
              {text.length.toLocaleString("ru-RU")} / {MAX_CHARS.toLocaleString("ru-RU")}
            </span>
          </div>

          <div className="actions">
            <button type="button" className="primary" onClick={run} disabled={loading}>
              {loading ? (
                <>
                  <span className="spinner" aria-hidden /> Разбираем встречу…
                </>
              ) : (
                "Получить итоги"
              )}
            </button>
            {text && !loading && (
              <button type="button" className="ghost" onClick={() => setText("")}>
                Очистить
              </button>
            )}
            <kbd className="shortcut">⌘/Ctrl + Enter</kbd>
          </div>
        </section>

        <section className="card result-card" ref={resultRef} aria-live="polite" aria-busy={loading}>
          {state.kind === "idle" && <Empty />}
          {state.kind === "loading" && <Skeleton />}
          {state.kind === "error" && (
            <div className="error-box" role="alert">
              <p className="error-title">Не получилось</p>
              <p>{ERROR_TEXT[state.code]}</p>
              <p className="muted small">Ваш текст сохранён, его не нужно вставлять заново.</p>
              <button type="button" className="primary" onClick={run}>
                Повторить
              </button>
            </div>
          )}
          {state.kind === "done" && (
            <Result result={state.result} copied={copied} onCopy={() => copyResult(state.result)} />
          )}
        </section>
      </div>

      <footer className="foot">Текст встречи не хранится на сервере: он нужен только для одного запроса к модели.</footer>
    </main>
  );
}

function Empty() {
  return (
    <div className="empty">
      <div className="empty-art" aria-hidden>
        <span />
        <span />
        <span />
      </div>
      <p className="card-title">Здесь появятся итоги</p>
      <p className="muted">
        Краткое резюме решений и список задач. Ответственных и сроки покажем, только если их
        назвали на встрече.
      </p>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="skeleton" aria-label="Загрузка">
      <div className="sk sk-title" />
      <div className="sk" />
      <div className="sk sk-short" />
      <div className="sk sk-title sk-gap" />
      <div className="sk" />
      <div className="sk" />
    </div>
  );
}

function Result({
  result,
  copied,
  onCopy,
}: {
  result: MeetingSummary;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="result">
      <div className="card-head">
        <h2 className="card-title">Резюме встречи</h2>
        <button type="button" className="link" onClick={onCopy}>
          {copied ? "Скопировано ✓" : "Скопировать"}
        </button>
      </div>
      <div className="summary">
        {result.summary.map((s, i) => (
          <p key={i}>{s}</p>
        ))}
      </div>

      <h2 className="card-title tasks-title">
        Задачи <span className="badge">{result.tasks.length}</span>
      </h2>
      {result.tasks.length === 0 ? (
        <p className="no-tasks">На встрече не обсуждали конкретных задач.</p>
      ) : (
        <ul className="tasks">
          {result.tasks.map((t, i) => (
            <li key={i} className="task">
              <span className="check" aria-hidden />
              <div className="task-body">
                <span className="task-title">{t.title}</span>
                <div className="task-meta">
                  <span className={t.owner ? "chip" : "chip chip-empty"}>
                    {t.owner ?? "Ответственный не назван"}
                  </span>
                  {t.due && <span className="chip chip-due">{formatDue(t.due)}</span>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function formatDue(due: string): string {
  const d = due.trim();
  return /^(до|к|в|на|по|с)\s/i.test(d) ? d : `до ${d}`;
}
