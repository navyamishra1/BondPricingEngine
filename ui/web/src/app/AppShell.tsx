import React, { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Tooltip from "@radix-ui/react-tooltip";
import { motion } from "framer-motion";
import {
  Activity,
  Calculator,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  MessageSquareText,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { BrandMark } from "../components/BrandMark";
import { loadSidebarCollapsed, saveSidebarCollapsed } from "../lib/session";
import { useReducedMotion } from "../lib/useReducedMotion";
import { useAppContext } from "./AppContext";

const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;

export const NAV_ITEMS = [
  { path: "/", label: "Overview", shortcut: "Alt+1", icon: LayoutDashboard },
  { path: "/workbench", label: "Bond Pricing", shortcut: "Alt+2", icon: Calculator },
  { path: "/risk", label: "Risk & Cash Flows", shortcut: "Alt+3", icon: Activity },
  { path: "/analytics", label: "Analytics", shortcut: "Alt+4", icon: TrendingUp },
] as const;

export function AppShell({
  children,
  assistantDrawer,
}: {
  children: React.ReactNode;
  assistantDrawer: React.ReactNode;
}) {
  const [collapsed, setCollapsed] = useState<boolean>(() => loadSidebarCollapsed());
  const [statusOpen, setStatusOpen] = useState(false);
  const { meta, metaStatus, refetchMeta, assistantOpen, setAssistantOpen } = useAppContext();
  const navigate = useNavigate();
  const location = useLocation();
  const reduced = useReducedMotion();

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      saveSidebarCollapsed(next);
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const tag = (ev.target as HTMLElement | null)?.tagName;
      const inInput = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      const navIdx = ["1", "2", "3", "4"].indexOf(ev.key);
      if (ev.altKey && navIdx !== -1) {
        ev.preventDefault();
        const item = NAV_ITEMS[navIdx];
        if (item) navigate(item.path);
      } else if (!inInput && ev.key === "[") {
        ev.preventDefault();
        toggleCollapsed();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navigate]);

  const statusDot =
    metaStatus === "ONLINE"
      ? "bg-semantic-positive"
      : metaStatus === "CONNECTING"
        ? "bg-semantic-warning"
        : "bg-semantic-danger";

  return (
    <div className="relative flex min-h-screen w-full text-ink-primary">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-control focus:bg-accent focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-bg-primary"
      >
        Skip to content
      </a>

      {/* Desktop Floating Glass Sidebar */}
      <motion.aside
        aria-label="Primary navigation"
        animate={{ width: collapsed ? 76 : 264 }}
        transition={reduced ? { duration: 0.01 } : { type: "spring", stiffness: 260, damping: 30 }}
        className="fixed bottom-4 left-4 top-4 z-30 hidden flex-col justify-between rounded-[20px] border border-white/10 bg-bg-glass p-3.5 shadow-[0_8px_32px_rgba(0,0,0,0.35)] backdrop-blur-xl md:flex"
      >
        <div className="space-y-6">
          <div className="flex items-center justify-between gap-2 px-1 pt-1">
            <BrandMark collapsed={collapsed} />
            <Tooltip.Provider delayDuration={250}>
              <Tooltip.Root>
                <Tooltip.Trigger asChild>
                  <button
                    type="button"
                    onClick={toggleCollapsed}
                    aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-control border border-white/10 bg-white/5 text-ink-muted transition hover:border-accent/40 hover:text-ink-primary"
                  >
                    {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
                  </button>
                </Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content
                    side="right"
                    sideOffset={8}
                    className="z-50 rounded-control border border-white/15 bg-bg-solid px-2.5 py-1.5 text-[12px] text-ink-primary shadow-lg"
                  >
                    Toggle sidebar ([)
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>
            </Tooltip.Provider>
          </div>

          <nav className="space-y-1.5" aria-label="Main routes">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const isActive =
                item.path === "/" ? location.pathname === "/" : location.pathname.startsWith(item.path);
              return (
                <Tooltip.Provider key={item.path} delayDuration={250}>
                  <Tooltip.Root>
                    <Tooltip.Trigger asChild>
                      <NavLink
                        to={item.path}
                        className={`relative flex min-h-[42px] items-center gap-3 rounded-control px-3 py-2 text-[13px] font-medium transition-colors ${
                          isActive ? "text-ink-primary" : "text-ink-muted hover:text-ink-primary"
                        }`}
                      >
                        {isActive && (
                          <motion.span
                            layoutId="sidebar-active-pill"
                            transition={{ duration: reduced ? 0.01 : 0.24, ease: EASE_OUT_EXPO }}
                            className="absolute inset-0 rounded-control border border-accent/40 bg-accent/10"
                          >
                            <span className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-full bg-accent" />
                          </motion.span>
                        )}
                        <Icon className={`relative z-10 h-4 w-4 shrink-0 ${isActive ? "text-accent" : ""}`} />
                        {!collapsed && (
                          <motion.span
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ duration: reduced ? 0.01 : 0.12 }}
                            className="relative z-10 truncate"
                          >
                            {item.label}
                          </motion.span>
                        )}
                      </NavLink>
                    </Tooltip.Trigger>
                    <Tooltip.Portal>
                      <Tooltip.Content
                        side="right"
                        sideOffset={8}
                        className="z-50 rounded-control border border-white/15 bg-bg-solid px-2.5 py-1.5 text-[12px] text-ink-primary shadow-lg"
                      >
                        {item.label} ({item.shortcut})
                      </Tooltip.Content>
                    </Tooltip.Portal>
                  </Tooltip.Root>
                </Tooltip.Provider>
              );
            })}
          </nav>
        </div>

        {/* Engine Status Pill */}
        <div className="space-y-2">
          <Dialog.Root open={statusOpen} onOpenChange={setStatusOpen}>
            <Dialog.Trigger asChild>
              <button
                type="button"
                aria-label={collapsed ? "Engine connection details" : undefined}
                className="flex w-full min-h-[44px] items-center gap-2.5 rounded-control border border-white/10 bg-white/5 px-3 py-2 text-left text-[12px] transition hover:border-accent/40"
              >
                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusDot}`} />
                {!collapsed && (
                  <div className="min-w-0 flex-1">
                    <div className="font-medium text-ink-primary">
                      {metaStatus === "ONLINE"
                        ? "Engine online"
                        : metaStatus === "CONNECTING"
                          ? "Connecting"
                          : "Engine unreachable"}
                    </div>
                    {meta && (
                      <div className="font-mono-num truncate text-[11px] text-ink-muted">
                        v{meta.engine_version} · {meta.git_sha.slice(0, 7)}
                      </div>
                    )}
                  </div>
                )}
              </button>
            </Dialog.Trigger>
            <Dialog.Portal>
              <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm" />
              <Dialog.Content className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-panel border border-white/15 bg-bg-solid p-6 shadow-2xl">
                <Dialog.Title className="text-[16px] font-semibold text-ink-primary">
                  Engine Runtime Metadata
                </Dialog.Title>
                <Dialog.Description className="mt-1 text-[13px] text-ink-muted">
                  Live status reported directly by GET /api/v1/meta.
                </Dialog.Description>
                {meta ? (
                  <dl className="mt-4 space-y-2 text-[13px]">
                    <div className="flex justify-between">
                      <dt className="text-ink-muted">Python version</dt>
                      <dd className="font-mono-num">{meta.python_version}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ink-muted">Supported conventions</dt>
                      <dd className="font-mono-num">{meta.supported_conventions_count}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ink-muted">Decimal precision</dt>
                      <dd className="font-mono-num">{meta.decimal_precision_digits} digits</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-ink-muted">Last verification</dt>
                      <dd className="font-mono-num">
                        {meta.last_verification
                          ? `${meta.last_verification.passed ? "PASSED" : "FAILED"} (${meta.last_verification.summary})`
                          : "Not run in this session"}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="mt-4 text-[13px] text-semantic-danger">
                    Backend adapter unreachable on 127.0.0.1:8000.
                  </p>
                )}
                <div className="mt-5 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={refetchMeta}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-control border border-white/15 px-3 text-[13px] hover:bg-white/5"
                  >
                    <RefreshCw className="h-3.5 w-3.5" /> Retry
                  </button>
                  <Dialog.Close asChild>
                    <button
                      type="button"
                      className="min-h-[38px] rounded-control bg-accent px-4 text-[13px] font-semibold text-bg-primary"
                    >
                      Close
                    </button>
                  </Dialog.Close>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
          {metaStatus === "UNREACHABLE" && !collapsed && (
            <button
              type="button"
              onClick={refetchMeta}
              className="flex w-full min-h-[36px] items-center justify-center gap-1.5 rounded-control border border-semantic-danger/40 bg-semantic-danger/10 text-[12px] text-semantic-danger"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry connection
            </button>
          )}
        </div>
      </motion.aside>

      {/* Main Content Area */}
      <div
        className={`flex min-h-screen min-w-0 max-w-full flex-1 flex-col pb-20 transition-[padding] duration-200 md:pb-8 ${
          collapsed ? "md:pl-[108px]" : "md:pl-[296px]"
        } ${assistantOpen ? "lg:pr-[396px]" : ""}`}
      >
        <header className="flex items-center justify-between gap-4 px-4 pt-5 sm:px-8">
          <div className="flex items-center gap-2 md:hidden">
            <BrandMark collapsed={false} />
          </div>
          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              onClick={() => setAssistantOpen(!assistantOpen)}
              aria-expanded={assistantOpen}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-control border border-white/10 bg-bg-glass px-3.5 py-2 text-[13px] font-medium text-ink-primary backdrop-blur-md transition hover:border-accent/40"
            >
              <MessageSquareText className="h-4 w-4 text-accent" />
              <span>BondIQ Assistant</span>
            </button>
          </div>
        </header>

        <main id="main-content" className="flex-1 px-4 py-6 sm:px-8">
          <motion.div
            key={location.pathname}
            initial={reduced ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: reduced ? 0.01 : 0.2,
              ease: EASE_OUT_EXPO,
            }}
          >
            {children}
          </motion.div>
        </main>
      </div>

      {/* Mobile Bottom Navigation Dock */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t border-white/10 bg-bg-secondary/95 px-2 py-1.5 backdrop-blur-lg md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            item.path === "/" ? location.pathname === "/" : location.pathname.startsWith(item.path);
          return (
            <NavLink
              key={item.path}
              to={item.path}
              aria-label={item.label}
              className={`flex min-h-[44px] min-w-[44px] items-center justify-center rounded-control ${
                isActive ? "bg-accent/15 text-accent" : "text-ink-muted"
              }`}
            >
              <Icon className="h-5 w-5" />
            </NavLink>
          );
        })}
      </nav>

      {assistantDrawer}
    </div>
  );
}
