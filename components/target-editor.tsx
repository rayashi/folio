"use client";

import { useEffect, useRef, useState } from "react";
import { formatTarget } from "@/lib/format";
import type { AllocationInput } from "@/lib/portfolio";
import {
  setTargetPercentage,
  targetGroups,
  type TargetChild,
  type TargetGroup,
} from "@/lib/targets";

export function TargetEditor({
  allocation,
  savedAllocation,
  onChange,
  onSaved,
}: {
  allocation: AllocationInput;
  savedAllocation: AllocationInput;
  onChange: (allocation: AllocationInput) => void;
  onSaved: (allocation: AllocationInput) => void;
}) {
  const groups = targetGroups(allocation);
  const incomplete = groups.filter((group) => !group.full);
  const dirty = JSON.stringify(allocation) !== JSON.stringify(savedAllocation);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function commit(group: TargetGroup, child: TargetChild, targetPercentage: number | null) {
    onChange(
      setTargetPercentage(
        allocation,
        group.indexPath,
        child.index,
        child.kind,
        targetPercentage,
      ),
    );
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/allocation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(allocation),
      });
      const body = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(body.error ?? "Não foi possível salvar as metas.");
      onSaved(allocation);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Falha ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-[46rem] flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="font-serif text-[23px] leading-none text-[#29332d]">Metas</h2>
          <p className={`font-mono text-[10px] ${incomplete.length === 0 ? "text-[#3e5744]" : "text-[#8a4b3c]"}`}>
            {incomplete.length === 0
              ? "Todas as classes fecham em 100%."
              : `${incomplete.length} ${incomplete.length === 1 ? "classe ainda não fecha" : "classes ainda não fecham"} em 100%.`}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {error ? <p className="text-[12px] text-[#8a4b3c]">{error}</p> : null}
          <button
            type="button"
            onClick={() => void save()}
            disabled={!dirty || saving}
            className="inline-flex h-8 items-center rounded-full border border-[#3e5744] px-3 text-[12px] text-[#3e5744] transition-colors hover:bg-[#3e5744] hover:text-[#f7f5ef] disabled:cursor-default disabled:opacity-40"
          >
            {saving ? "Salvando" : "Salvar"}
          </button>
        </div>
      </div>
      {groups.map((group) => (
        <TargetGroupCard
          key={group.indexPath.join(".") || "root"}
          group={group}
          onCommit={commit}
        />
      ))}
    </section>
  );
}

function TargetGroupCard({
  group,
  onCommit,
}: {
  group: TargetGroup;
  onCommit: (group: TargetGroup, child: TargetChild, targetPercentage: number | null) => void;
}) {
  const gap = Math.round((100 - group.total) * 100) / 100;
  return (
    <article
      className="rounded-xl border border-[#dcddd3] bg-[#fbfaf6] px-4 py-3"
      style={{ marginLeft: group.depth * 16 }}
    >
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-sans text-[13px] font-semibold text-[#293b2e]">{group.title}</h3>
        <p className={`shrink-0 font-mono text-[11px] ${group.full ? "text-[#3e5744]" : "text-[#8a4b3c]"}`}>
          {formatTarget(group.total)}
          {group.full ? " · completa" : gap > 0 ? ` · faltam ${formatTarget(gap)}` : ` · excede ${formatTarget(-gap)}`}
        </p>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#e7e4da]">
        <div
          className={group.full ? "h-full bg-[#3e5744]" : "h-full bg-[#8a4b3c]"}
          style={{ width: `${Math.min(Math.max(group.total, 0), 100)}%` }}
        />
      </div>
      <ul className="mt-2">
        {group.children.map((child) => (
          <li
            key={`${child.kind}-${child.index}`}
            className="flex items-center justify-between gap-3 border-b border-[#ece9df] py-1.5 last:border-b-0"
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {child.kind === "class" ? <WalletIcon /> : <span className="w-3.5 text-center text-[11px] text-[#667866]">•</span>}
              <span className={`truncate text-[12px] text-[#293b2e] ${child.kind === "class" ? "font-semibold" : ""}`}>
                {child.label}
              </span>
            </span>
            <TargetField
              label={child.label}
              value={child.targetPercentage}
              onCommit={(targetPercentage) => onCommit(group, child, targetPercentage)}
            />
          </li>
        ))}
      </ul>
    </article>
  );
}

function TargetField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number | null;
  onCommit: (targetPercentage: number | null) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(value == null ? "" : String(value));

  useEffect(() => {
    if (document.activeElement === ref.current) return;
    setText(value == null ? "" : String(value));
  }, [value]);

  function commit(next: string) {
    if (next.trim() === "" || next.endsWith(".")) return;
    const parsed = Number(next);
    if (!Number.isFinite(parsed)) return;
    onCommit(Math.round(parsed * 100) / 100);
  }

  return (
    <label className="flex items-center gap-1">
      <span className="sr-only">Meta de {label}</span>
      <input
        ref={ref}
        inputMode="decimal"
        value={text}
        onChange={(event) => {
          const next = event.target.value.replace(",", ".");
          if (next !== "" && !/^\d*\.?\d*$/.test(next)) return;
          setText(next);
          commit(next);
        }}
        onBlur={() => {
          if (text.trim() === "") onCommit(null);
          else commit(text);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
        className="h-8 w-16 rounded-md border border-[#dcddd3] bg-white px-2 text-right font-mono text-[12px] text-[#293b2e] outline-none focus:border-[#3e5744]"
      />
      <span className="font-mono text-[11px] text-[#74766c]">%</span>
    </label>
  );
}

function WalletIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className="size-3.5 shrink-0 text-[#3e5744]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 8.5V7a2 2 0 0 1 2-2h12a1.5 1.5 0 0 1 1.5 1.5V8" />
      <path d="M3 9h18v8.5A2.5 2.5 0 0 1 18.5 20h-13A2.5 2.5 0 0 1 3 17.5V9Z" />
      <path d="M16 14.5h2.5" />
    </svg>
  );
}
