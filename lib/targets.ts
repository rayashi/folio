import type { AllocationInput, AssetInput, ClassInput } from "@/lib/portfolio";

export type TargetChild = {
  index: number;
  label: string;
  kind: "class" | "asset";
  targetPercentage: number | null;
};

export type TargetGroup = {
  /** Indexes from the root classes down to this group. Empty for the portfolio. */
  indexPath: number[];
  title: string;
  depth: number;
  total: number;
  full: boolean;
  children: TargetChild[];
};

const FULL_TOLERANCE = 0.001;

export function isTargetFull(total: number) {
  return Math.abs(total - 100) < FULL_TOLERANCE;
}

export function targetGroups(allocation: AllocationInput): TargetGroup[] {
  const groups: TargetGroup[] = [];
  groups.push(
    group(
      [],
      "Carteira",
      0,
      allocation.classes.map((item, index) => ({
        index,
        label: item.name,
        kind: "class",
        targetPercentage: item.targetPercentage,
      })),
    ),
  );
  allocation.classes.forEach((assetClass, index) => {
    collectClass(assetClass, [index], 1, groups);
  });
  return groups;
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

function group(
  indexPath: number[],
  title: string,
  depth: number,
  children: TargetChild[],
): TargetGroup {
  const total = children.reduce((sum, child) => sum + (child.targetPercentage ?? 0), 0);
  return {
    indexPath,
    title,
    depth,
    total: Math.round(total * 100) / 100,
    full: isTargetFull(total),
    children,
  };
}

function collectClass(
  assetClass: ClassInput,
  indexPath: number[],
  depth: number,
  groups: TargetGroup[],
) {
  const children: TargetChild[] = assetClass.classes
    ? assetClass.classes.map((item, index) => ({
        index,
        label: item.name,
        kind: "class" as const,
        targetPercentage: item.targetPercentage,
      }))
    : (assetClass.assets ?? []).map((item, index) => ({
        index,
        label: item.code,
        kind: "asset" as const,
        targetPercentage: item.targetPercentage ?? null,
      }));
  if (children.length === 0) return;
  groups.push(group(indexPath, assetClass.name, depth, children));
  assetClass.classes?.forEach((child, index) => {
    collectClass(child, [...indexPath, index], depth + 1, groups);
  });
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
