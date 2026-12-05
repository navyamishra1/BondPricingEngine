import { useEffect } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Sparkles, X } from "lucide-react";
import { useAppContext } from "../../app/AppContext";
import { CopyButton } from "../../components/Primitives";
import { type AssistantTopicId, explainTopic } from "../../lib/assistantTemplates";
import { useReducedMotion } from "../../lib/useReducedMotion";

const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;

const TOPICS: Array<{ id: AssistantTopicId; label: string }> = [
  { id: "clean_price", label: "What clean price means" },
  { id: "dirty_price", label: "What dirty price means" },
  { id: "accrued_interest", label: "Why accrued interest exists" },
  { id: "duration", label: "What duration measures" },
  { id: "convexity", label: "What convexity measures" },
  { id: "yield_price", label: "How yield changes affect prices" },
  { id: "elasticity_inconclusive", label: "Why elasticity may be inconclusive" },
  { id: "input_rejected", label: "Why input was rejected" },
];

export function AssistantDrawer() {
  const {
    assistantOpen,
    setAssistantOpen,
    assistantTopic,
    openAssistantWithTopic,
    activeBond,
    lastElasticity,
    lastError,
  } = useAppContext();
  const reduced = useReducedMotion();

  useEffect(() => {
    if (!assistantOpen) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") setAssistantOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [assistantOpen, setAssistantOpen]);

  const explanation = explainTopic(assistantTopic, {
    price: activeBond?.response ?? null,
    risk: activeBond?.risk ?? null,
    elasticity: lastElasticity,
    lastError,
  });

  const copyPayload = [
    explanation.title,
    explanation.summary,
    ...explanation.quotedValues,
    ...(explanation.remediation ? [`Fix: ${explanation.remediation}`] : []),
  ].join("\n");

  return (
    <AnimatePresence>
      {assistantOpen && (
        <motion.aside
          aria-label="BondIQ Assistant"
          initial={reduced ? { opacity: 0 } : { opacity: 0, x: 32 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduced ? { opacity: 0 } : { opacity: 0, x: 32 }}
          transition={{ duration: reduced ? 0.01 : 0.24, ease: EASE_OUT_EXPO }}
          className="fixed bottom-0 right-0 top-0 z-40 flex w-full flex-col border-l border-white/15 bg-bg-solid/95 p-5 shadow-2xl backdrop-blur-xl sm:w-[380px]"
        >
          <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-accent" />
                <h2 className="text-[16px] font-semibold text-ink-primary">BondIQ Assistant</h2>
              </div>
              <span className="mt-1.5 inline-block rounded-chip border border-accent/35 bg-accent/10 px-2.5 py-0.5 text-[11px] font-medium text-accent">
                Rule-based explainer
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAssistantOpen(false)}
              aria-label="Close BondIQ Assistant"
              className="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-control border border-white/10 text-ink-muted hover:text-ink-primary"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-4">
            <div className="section-label mb-2">Suggested topics</div>
            <div className="flex flex-wrap gap-1.5">
              {TOPICS.map((t) => {
                const active = t.id === assistantTopic;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => openAssistantWithTopic(t.id)}
                    className={`min-h-[32px] rounded-chip border px-2.5 py-1 text-[12px] transition ${
                      active
                        ? "border-accent bg-accent/15 text-ink-primary"
                        : "border-white/10 bg-white/5 text-ink-muted hover:border-white/25 hover:text-ink-primary"
                    }`}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-5 flex-1 overflow-y-auto space-y-4">
            <div className="glass-panel p-4">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-ink-primary">{explanation.title}</h3>
                <CopyButton value={copyPayload} label="Copy explanation" />
              </div>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-muted">{explanation.summary}</p>
              <div className="mt-3 space-y-1.5 border-t border-white/10 pt-3">
                <div className="section-label">Live backend values & details</div>
                {explanation.quotedValues.map((q, idx) => (
                  <div key={idx} className="font-mono-num text-[12px] text-ink-primary break-all">
                    {q}
                  </div>
                ))}
              </div>
              {explanation.remediation && (
                <div className="mt-3 rounded-control border border-accent/25 bg-accent/10 p-3 text-[12px] text-ink-primary">
                  <strong>Suggested fix:</strong> {explanation.remediation}
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 border-t border-white/10 pt-3 text-[12px] text-ink-muted">
            An LLM-based assistant is not connected.
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
