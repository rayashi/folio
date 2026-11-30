import logos from "@/data/logos.json";

const AVAILABLE = new Set<string>(logos.codes);

function hueFor(code: string) {
  let hash = 0;
  for (const char of code) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

/**
 * The asset's logo (downloaded by `npm run logos`), or a colored initial when
 * none is available. Decorative: the ticker is always shown next to it.
 */
export function AssetLogo({
  code,
  size = 20,
  className = "",
}: {
  code: string;
  size?: number;
  className?: string;
}) {
  const box = { width: size, height: size };

  if (AVAILABLE.has(code)) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- small local PNGs; next/image adds nothing here
      <img
        src={`/logos/${code}.png`}
        alt=""
        aria-hidden
        loading="lazy"
        width={size}
        height={size}
        className={`shrink-0 rounded-full bg-white object-contain ring-1 ring-black/10 ${className}`}
        style={box}
      />
    );
  }

  return (
    <span
      aria-hidden
      className={`flex shrink-0 items-center justify-center rounded-full font-semibold text-white ${className}`}
      style={{
        ...box,
        fontSize: Math.max(8, Math.round(size * 0.45)),
        backgroundColor: `hsl(${hueFor(code)} 45% 36%)`,
      }}
    >
      {code.slice(0, 1)}
    </span>
  );
}
