import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { AllocationInput, AssetInput, ClassInput } from "@/lib/portfolio";
import { renderAllocationSource } from "@/lib/targets";

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    if (!isAllocation(body)) {
      return Response.json({ error: "A alocação enviada é inválida." }, { status: 400 });
    }
    await writeFile(
      path.join(process.cwd(), "app/config.ts"),
      renderAllocationSource(body),
      "utf8",
    );
    return Response.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Falha ao salvar a alocação.";
    return Response.json({ error: message }, { status: 500 });
  }
}

function isAllocation(value: unknown): value is AllocationInput {
  if (!value || typeof value !== "object") return false;
  const allocation = value as AllocationInput;
  return (
    typeof allocation.targetPercentage === "number" &&
    Array.isArray(allocation.classes) &&
    allocation.classes.every(isClass)
  );
}

function isClass(value: unknown): value is ClassInput {
  if (!value || typeof value !== "object") return false;
  const item = value as ClassInput;
  if (typeof item.name !== "string" || typeof item.targetPercentage !== "number") return false;
  if (item.classes != null && (!Array.isArray(item.classes) || !item.classes.every(isClass))) {
    return false;
  }
  if (item.assets != null && (!Array.isArray(item.assets) || !item.assets.every(isAsset))) {
    return false;
  }
  return true;
}

function isAsset(value: unknown): value is AssetInput {
  if (!value || typeof value !== "object") return false;
  const item = value as AssetInput;
  return typeof item.code === "string";
}
