"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AssetLogo } from "@/components/asset-logo";
import { AssetNameLink } from "@/components/asset-name-link";
import type { FundamentalsLink } from "@/components/fundamentals";
import { formatAmount, formatPercent, formatTarget } from "@/lib/format";
import type { AllocationInput, PortfolioNode } from "@/lib/portfolio";
import { isListedCode } from "@/lib/quotes";
import {
  countIncomplete,
  expandableIds,
  setTargetPercentage,
  targetTree,
  type TargetRow,
} from "@/lib/targets";

const INDENT = 18;

export function TargetEditor({
  allocation,
  savedAllocation,
  nodes,
  onChange,
  onSaved,
  fundamentals,
}: {
  allocation: AllocationInput;
  savedAllocation: AllocationInput;
  /** Portfolio built from `allocation`, for the current share of each row. */
  nodes: PortfolioNode[];
  onChange: (allocation: AllocationInput) => void;
  onSaved: (allocation: AllocationInput) => void;
  fundamentals?: FundamentalsLink;
}) {
  const tree = useMemo(() => targetTree(allocation, nodes), [allocation, nodes]);
  const incomplete = countIncomplete(tree);
  const dirty = JSON.stringify(allocation) !== JSON.stringify(savedAllocation);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function toggle(id: string) {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function commit(row: TargetRow, targetPercentage: number | null) {
    onChange(
      setTargetPercentage(allocation, row.groupPath, row.index, row.kind, targetPercentage),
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
    <section className="flex w-full flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 className="font-serif text-[23px] leading-none text-ink">Metas</h2>
          <p
            className={`font-mono text-[10px] ${incomplete === 0 ? "text-accent" : "text-negative"}`}
          >
            {incomplete === 0
              ? "Todas as classes fecham em 100%."
              : `${incomplete} ${incomplete === 1 ? "grupo ainda não fecha" : "grupos ainda não fecham"} em 100%.`}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {error ? <p className="text-[12px] text-negative">{error}</p> : null}
          <PillButton onClick={() => setCollapsed(new Set())}>Expandir tudo</PillButton>
          <PillButton onClick={() => setCollapsed(new Set(expandableIds(tree.rows)))}>
            Recolher tudo
          </PillButton>
          <PillButton onClick={() => onChange(savedAllocation)} disabled={!dirty || saving}>
            Desfazer
          </PillButton>
          <PillButton onClick={() => void save()} disabled={!dirty || saving} primary>
            {saving ? "Salvando" : "Salvar"}
          </PillButton>
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full min-w-[46rem] table-fixed border-collapse">
          <colgroup>
            <col className="w-[36%]" />
            <col className="w-[15%]" />
            <col className="w-[11%]" />
            <col className="w-[11%]" />
            <col className="w-[11%]" />
            <col className="w-[16%]" />
          </colgroup>
          <thead>
            <tr className="border-b border-line text-[9px] tracking-[0.04em] text-muted">
              <th scope="col" className="py-2.5 pl-3 text-left font-sans font-normal">
                CLASSE / ATIVO
              </th>
              <th scope="col" className="px-2 py-2.5 text-right font-mono font-normal">
                META · NA CLASSE
              </th>
              <th scope="col" className="px-2 py-2.5 text-right font-mono font-normal">
                META · GLOBAL
              </th>
              <th scope="col" className="px-2 py-2.5 text-right font-mono font-normal">
                ATUAL · NA CLASSE
              </th>
              <th scope="col" className="px-2 py-2.5 text-right font-mono font-normal">
                DESVIO
              </th>
              <th scope="col" className="py-2.5 pr-3 pl-2 text-left font-mono font-normal">
                ATUAL × META
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-line bg-surface-alt">
              <th scope="row" className="py-2 pl-3 text-left font-sans font-normal">
                <span className="flex min-w-0 items-center gap-1.5">
                  <WalletIcon />
                  <span className="truncate text-[12px] font-semibold text-ink">
                    Carteira
                  </span>
                  <SumBadge total={tree.total} full={tree.full} />
                </span>
              </th>
              <td colSpan={5} />
            </tr>
            <TreeRows
              rows={tree.rows}
              collapsed={collapsed}
              onToggle={toggle}
              onCommit={commit}
              fundamentals={fundamentals}
            />
          </tbody>
        </table>
      </div>
    </section>
  );
}

function TreeRows({
  rows,
  collapsed,
  onToggle,
  onCommit,
  fundamentals,
}: {
  rows: TargetRow[];
  collapsed: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onCommit: (row: TargetRow, targetPercentage: number | null) => void;
  fundamentals?: FundamentalsLink;
}) {
  return rows.map((row) => {
    const expandable = row.children.length > 0;
    const open = !collapsed.has(row.id);
    return (
      <Fragment key={row.id}>
        <TreeRow
          row={row}
          expandable={expandable}
          open={open}
          onToggle={onToggle}
          onCommit={onCommit}
          fundamentals={fundamentals}
        />
        {expandable && open ? (
          <TreeRows
            rows={row.children}
            collapsed={collapsed}
            onToggle={onToggle}
            onCommit={onCommit}
            fundamentals={fundamentals}
          />
        ) : null}
      </Fragment>
    );
  });
}

function TreeRow({
  row,
  expandable,
  open,
  onToggle,
  onCommit,
  fundamentals,
}: {
  row: TargetRow;
  expandable: boolean;
  open: boolean;
  onToggle: (id: string) => void;
  onCommit: (row: TargetRow, targetPercentage: number | null) => void;
  fundamentals?: FundamentalsLink;
}) {
  const isClass = row.kind === "class";
  const drift =
    row.currentClassShare == null || row.targetPercentage == null
      ? null
      : Math.round((row.currentClassShare - row.targetPercentage) * 100) / 100;

  return (
    <tr
      className={`border-b border-line-soft transition-colors hover:bg-surface-hover ${
        isClass && row.depth === 0 ? "bg-surface-sub" : ""
      }`}
    >
      <th
        scope="row"
        className="py-1.5 pr-2 text-left font-sans font-normal"
        style={{ paddingLeft: 12 + (row.depth + 1) * INDENT }}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {expandable ? (
            <button
              type="button"
              aria-expanded={open}
              aria-label={`${open ? "Recolher" : "Expandir"} ${row.label}`}
              onClick={() => onToggle(row.id)}
              className="-ml-1 flex size-5 shrink-0 items-center justify-center rounded text-soft hover:bg-surface-active"
            >
              <ChevronIcon open={open} />
            </button>
          ) : (
            <span className="size-5 shrink-0" aria-hidden />
          )}
          {isClass ? (
            <WalletIcon />
          ) : isListedCode(row.label) ? (
            <AssetLogo code={row.label} size={16} />
          ) : (
            <span aria-hidden className="w-4 shrink-0 text-center text-[11px] text-soft">
              •
            </span>
          )}
          {isClass ? (
            <span className="truncate text-[12px] font-semibold text-ink">
              {row.label}
            </span>
          ) : (
            <AssetNameLink
              name={row.label}
              fundamentals={fundamentals}
              className="text-[12px] text-ink"
            />
          )}
          {row.childrenTotal != null ? (
            <SumBadge total={row.childrenTotal} full={row.childrenFull} />
          ) : null}
        </span>
      </th>
      <td className="px-2 py-1 text-right">
        <TargetField
          label={row.label}
          value={row.targetPercentage}
          onCommit={(targetPercentage) => onCommit(row, targetPercentage)}
        />
      </td>
      <td className="px-2 py-1.5 text-right font-mono text-[11px] whitespace-nowrap text-soft">
        {row.globalTarget == null ? "—" : formatTarget(row.globalTarget)}
      </td>
      <td className="px-2 py-1.5 text-right font-mono text-[11px] whitespace-nowrap text-ink">
        {row.currentClassShare == null ? "—" : formatPercent(row.currentClassShare)}
      </td>
      <td
        className="px-2 py-1.5 text-right font-mono text-[11px] whitespace-nowrap"
        style={{ color: driftColor(drift) }}
      >
        {drift == null ? "—" : formatDrift(drift)}
      </td>
      <td className="py-1.5 pr-3 pl-2">
        <ShareBar current={row.currentClassShare} target={row.targetPercentage} />
      </td>
    </tr>
  );
}

function driftColor(drift: number | null) {
  if (drift == null || Math.abs(drift) < 1) return "var(--muted)";
  return drift > 0 ? "var(--over)" : "var(--under)";
}

function formatDrift(drift: number) {
  if (Math.abs(drift) < 0.005) return "0,00 pp";
  return `${drift > 0 ? "+" : "−"}${formatAmount(Math.abs(drift))} pp`;
}

/** Current share as a filled bar, with a tick at the target. Both are 0–100. */
function ShareBar({ current, target }: { current: number | null; target: number | null }) {
  const clamp = (value: number) => Math.min(Math.max(value, 0), 100);
  if (current == null && target == null) return null;
  return (
    <div
      role="img"
      aria-label={`Atual ${current == null ? "sem valor" : formatPercent(current)}, meta ${target == null ? "sem valor" : formatPercent(target)}`}
      className="relative h-1.5 w-full rounded-full bg-track"
    >
      {current != null ? (
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-bar"
          style={{ width: `${clamp(current)}%` }}
        />
      ) : null}
      {target != null ? (
        <div
          className="absolute -top-[3px] -bottom-[3px] w-0.5 -translate-x-1/2 rounded-full bg-ink"
          style={{ left: `${clamp(target)}%` }}
        />
      ) : null}
    </div>
  );
}

function SumBadge({ total, full }: { total: number; full: boolean }) {
  const gap = Math.round((100 - total) * 100) / 100;
  return (
    <span
      className={`ml-1 shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] leading-none ${
        full ? "bg-positive-soft text-accent" : "bg-negative-soft text-negative"
      }`}
      title="Soma das metas dos itens deste grupo"
    >
      {full
        ? "100%"
        : gap > 0
          ? `faltam ${formatTarget(gap)}`
          : `excede ${formatTarget(-gap)}`}
    </span>
  );
}

function PillButton({
  children,
  onClick,
  disabled,
  primary,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex h-8 items-center rounded-full border border-accent px-3 text-[12px] transition-colors disabled:cursor-default disabled:opacity-40 ${
        primary
          ? "bg-accent text-accent-fg enabled:hover:bg-accent-hover"
          : "text-accent enabled:hover:bg-accent enabled:hover:text-accent-fg"
      }`}
    >
      {children}
    </button>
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
    <label className="inline-flex items-center gap-1">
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
        className="h-7 w-16 rounded-md border border-line bg-surface px-2 text-right font-mono text-[12px] text-ink outline-none focus:border-accent"
      />
      <span className="font-mono text-[11px] text-muted">%</span>
    </label>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className={`size-3 transition-transform ${open ? "rotate-90" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

function WalletIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden
      className="size-3.5 shrink-0 text-accent"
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
