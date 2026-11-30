import type {
  AllocationInput,
  AssetInput,
  ClassInput,
  PortfolioNode,
} from "@/lib/portfolio";

/** One row of the Metas tree: a class or an asset with its target and current share. */
export type TargetRow = {
  /** Unique within the tree: the index path, with `a<n>` for assets. */
  id: string;
  /** Index path of the class that holds this row. Empty for top-level classes. */
  groupPath: number[];
  index: number;
  kind: "class" | "asset";
  label: string;
  depth: number;
  /** Target as a share of the parent class, 0–100. */
  targetPercentage: number | null;
  /** Target as a share of the whole portfolio, multiplying down the tree. */
  globalTarget: number | null;
  /** Current share of the parent class, 0–100. */
  currentClassShare: number | null;
  /** Sum of the children's targets. Null for assets and empty classes. */
  childrenTotal: number | null;
  childrenFull: boolean;
  children: TargetRow[];
};

export type TargetTree = {
  rows: TargetRow[];
  /** Sum of the top-level targets. */
  total: number;
  full: boolean;
};

const FULL_TOLERANCE = 0.001;

export function isTargetFull(total: number) {
  return Math.abs(total - 100) < FULL_TOLERANCE;
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

/**
 * Targets arranged as a tree, joined with current shares from `nodes` (the
 * portfolio built from the same allocation, so both share one structure).
 */
export function targetTree(allocation: AllocationInput, nodes: PortfolioNode[]): TargetTree {
  const rows = allocation.classes.map((item, index) =>
    classRow(item, [], index, 0, nodes[index], 1),
  );
  const total = round2(rows.reduce((sum, row) => sum + (row.targetPercentage ?? 0), 0));
  return { rows, total, full: isTargetFull(total) };
}

function classRow(
  item: ClassInput,
  groupPath: number[],
  index: number,
  depth: number,
  node: PortfolioNode | undefined,
  parentGlobal: number,
): TargetRow {
  const path = [...groupPath, index];
  const global = (parentGlobal * item.targetPercentage) / 100;
  const children: TargetRow[] = item.classes
    ? item.classes.map((child, i) =>
        classRow(child, path, i, depth + 1, node?.children[i], global),
      )
    : (item.assets ?? []).map((asset, i) =>
        assetRow(asset, path, i, depth + 1, node?.children[i], global),
      );
  const total = round2(children.reduce((sum, row) => sum + (row.targetPercentage ?? 0), 0));
  return {
    id: path.join("."),
    groupPath,
    index,
    kind: "class",
    label: item.name,
    depth,
    targetPercentage: item.targetPercentage,
    globalTarget: round2(global * 100),
    currentClassShare: node?.holdingClassPercentage ?? null,
    childrenTotal: children.length > 0 ? total : null,
    childrenFull: children.length > 0 && isTargetFull(total),
    children,
  };
}

function assetRow(
  asset: AssetInput,
  groupPath: number[],
  index: number,
  depth: number,
  node: PortfolioNode | undefined,
  parentGlobal: number,
): TargetRow {
  return {
    id: `${groupPath.join(".")}.a${index}`,
    groupPath,
    index,
    kind: "asset",
    label: asset.code,
    depth,
    targetPercentage: asset.targetPercentage ?? null,
    globalTarget:
      asset.targetPercentage == null ? null : round2(parentGlobal * asset.targetPercentage),
    currentClassShare: node?.holdingClassPercentage ?? null,
    childrenTotal: null,
    childrenFull: false,
    children: [],
  };
}

/** Rows that have children to expand or collapse. */
export function expandableIds(rows: TargetRow[]): string[] {
  return rows.flatMap((row) =>
    row.children.length > 0 ? [row.id, ...expandableIds(row.children)] : [],
  );
}

/** Groups (the portfolio and each class with children) whose targets don't add up to 100%. */
export function countIncomplete(tree: TargetTree): number {
  const count = (rows: TargetRow[]): number =>
    rows.reduce(
      (sum, row) =>
        sum +
        (row.childrenTotal != null && !row.childrenFull ? 1 : 0) +
        count(row.children),
      0,
    );
  return (tree.full ? 0 : 1) + count(tree.rows);
}

export function setTargetPercentage(
  allocation: AllocationInput,
  indexPath: number[],
  childIndex: number,
  kind: "class" | "asset",
  targetPercentage: number | null,
): AllocationInput {
  return {
    ...allocation,
    classes: updateClasses(allocation.classes, indexPath, childIndex, kind, targetPercentage),
  };
}

function withTarget<T extends { targetPercentage?: number }>(
  item: T,
  targetPercentage: number | null,
  required: boolean,
): T {
  if (targetPercentage == null) {
    if (required) return { ...item, targetPercentage: 0 };
    const next = { ...item };
    delete next.targetPercentage;
    return next;
  }
  return { ...item, targetPercentage };
}

function updateClasses(
  classes: ClassInput[],
  indexPath: number[],
  childIndex: number,
  kind: "class" | "asset",
  targetPercentage: number | null,
): ClassInput[] {
  if (indexPath.length === 0) {
    return classes.map((item, index) =>
      index === childIndex ? withTarget(item, targetPercentage, true) : item,
    );
  }
  const [head, ...rest] = indexPath;
  return classes.map((item, index) => {
    if (index !== head) return item;
    if (rest.length === 0) {
      if (kind === "asset" && item.assets) {
        return {
          ...item,
          assets: item.assets.map((asset, assetIndex) =>
            assetIndex === childIndex ? withTarget(asset, targetPercentage, false) : asset,
          ),
        };
      }
      if (item.classes) {
        return {
          ...item,
          classes: item.classes.map((child, classIndex) =>
            classIndex === childIndex ? withTarget(child, targetPercentage, true) : child,
          ),
        };
      }
      return item;
    }
    if (!item.classes) return item;
    return {
      ...item,
      classes: updateClasses(item.classes, rest, childIndex, kind, targetPercentage),
    };
  });
}

export function renderAllocationSource(allocation: AllocationInput) {
  const lines = [
    'import type { AllocationInput } from "@/lib/portfolio";',
    "",
    "export const assetAllocation = {",
    `  targetPercentage: ${allocation.targetPercentage},`,
    "  classes: [",
  ];
  for (const assetClass of allocation.classes) lines.push(...formatClass(assetClass, 2));
  lines.push("  ],", "} satisfies AllocationInput;", "");
  return lines.join("\n");
}

function formatClass(assetClass: ClassInput, indent: number): string[] {
  const lines = [
    line(indent, "{"),
    line(indent + 1, `name: ${JSON.stringify(assetClass.name)},`),
    line(indent + 1, `targetPercentage: ${assetClass.targetPercentage},`),
  ];
  if (assetClass.classes) {
    lines.push(line(indent + 1, "classes: ["));
    for (const child of assetClass.classes) lines.push(...formatClass(child, indent + 2));
    lines.push(line(indent + 1, "],"));
  } else if (assetClass.assets) {
    lines.push(line(indent + 1, "assets: ["));
    for (const asset of assetClass.assets) lines.push(...formatAsset(asset, indent + 2));
    lines.push(line(indent + 1, "],"));
  }
  lines.push(line(indent, "},"));
  return lines;
}

function formatAsset(asset: AssetInput, indent: number): string[] {
  const lines = [line(indent, "{"), line(indent + 1, `code: ${JSON.stringify(asset.code)},`)];
  if (asset.targetPercentage != null) {
    lines.push(line(indent + 1, `targetPercentage: ${asset.targetPercentage},`));
  }
  if (asset.holdingQuantity != null) {
    lines.push(line(indent + 1, `holdingQuantity: ${asset.holdingQuantity},`));
  }
  if (asset.balance != null) lines.push(line(indent + 1, `balance: ${asset.balance},`));
  if (asset.currency) lines.push(line(indent + 1, `currency: ${JSON.stringify(asset.currency)},`));
  lines.push(line(indent, "},"));
  return lines;
}

function line(indent: number, text: string) {
  return `${"  ".repeat(indent)}${text}`;
}
