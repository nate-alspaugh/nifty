import type { ColorSwatch } from "../types";

interface MeshBackdropProps {
  colors: ColorSwatch[];
}

export function MeshBackdrop({ colors }: MeshBackdropProps) {
  const palette = (() => {
    const hexes = colors.map((c) => c.hex).filter(Boolean);
    if (hexes.length === 0) {
      return ["#1E1E24", "#6366F1", "#EC4899", "#38BDF8", "#18181B"];
    }
    const out: string[] = [];
    for (let i = 0; i < 5; i++) {
      out.push(hexes[i % hexes.length]);
    }
    return out;
  })();

  // Multi-point layered radial mesh directly on a single GPU surface:
  // completely velvety and soft with zero WebKit blur-layer tearing or flicker.
  const meshBackground = [
    `radial-gradient(ellipse 80% 75% at 14% 16%, ${palette[0]}E6 0%, ${palette[0]}66 44%, transparent 74%)`,
    `radial-gradient(ellipse 78% 72% at 88% 18%, ${palette[1]}DD 0%, ${palette[1]}59 42%, transparent 74%)`,
    `radial-gradient(ellipse 82% 76% at 20% 88%, ${palette[2]}DD 0%, ${palette[2]}59 44%, transparent 76%)`,
    `radial-gradient(ellipse 76% 74% at 84% 84%, ${palette[3]}D9 0%, ${palette[3]}55 42%, transparent 74%)`,
    `radial-gradient(ellipse 68% 64% at 50% 48%, ${palette[4]}99 0%, ${palette[4]}33 45%, transparent 72%)`,
  ].join(", ");

  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{ backgroundColor: palette[0] }}
    >
      <div
        className="absolute inset-0"
        style={{ backgroundImage: meshBackground }}
      />
      {/* Gentle tonal vignette so both light and dark screenshots pop cleanly */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "radial-gradient(circle at 50% 50%, rgba(0,0,0,0.06) 0%, rgba(0,0,0,0.28) 100%)",
        }}
      />
      <div className="nifty-grain absolute inset-0" />
    </div>
  );
}
