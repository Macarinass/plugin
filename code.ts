figma.showUI(__html__, { width: 900, height: 520 });

// ─── OKLCH → sRGB conversion ────────────────────────────────────────────────
// Pipeline: OKLCH → OKLab → LMS (cube-root) → LMS → linear sRGB → sRGB gamma

function oklchToSrgb(
  L: number,
  C: number,
  H: number
): { r: number; g: number; b: number; clipped: boolean } {
  const hRad = H * Math.PI / 180;
  const a = C * Math.cos(hRad);
  const b = C * Math.sin(hRad);

  // OKLab → LMS (cube-root domain)
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;

  // Undo cube root
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  // LMS → linear sRGB
  let rLin = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  let gLin = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  let bLin = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;

  // Detect out-of-gamut (with small tolerance for float imprecision)
  const EPS = 0.002;
  let clipped = false;
  if (
    rLin < -EPS || rLin > 1 + EPS ||
    gLin < -EPS || gLin > 1 + EPS ||
    bLin < -EPS || bLin > 1 + EPS
  ) {
    clipped = true;
  }

  // Clamp to [0, 1]
  rLin = Math.max(0, Math.min(1, rLin));
  gLin = Math.max(0, Math.min(1, gLin));
  bLin = Math.max(0, Math.min(1, bLin));

  // Linear sRGB → sRGB (gamma encode)
  function gamma(c: number): number {
    if (c <= 0.0031308) return 12.92 * c;
    return 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  }

  return { r: gamma(rLin), g: gamma(gLin), b: gamma(bLin), clipped };
}

// ─── Types for messages ─────────────────────────────────────────────────────

interface StyleEntry {
  name: string;
  L: number;
  C: number;
  H: number;
}

// ─── Message handler ────────────────────────────────────────────────────────

figma.ui.onmessage = async (msg: { type: string; styles?: StyleEntry[] }) => {
  if (msg.type === 'close') {
    figma.closePlugin();
    return;
  }

  if (msg.type === 'apply-styles') {
    if (!msg.styles) return;

    const warnings: string[] = [];
    let count = 0;

    // Build a lookup of existing local paint styles by name for update-or-create
    const existing = await figma.getLocalPaintStylesAsync();
    const styleByName: { [name: string]: PaintStyle } = {};
    for (let i = 0; i < existing.length; i++) {
      styleByName[existing[i].name] = existing[i];
    }

    for (let i = 0; i < msg.styles.length; i++) {
      const entry = msg.styles[i];
      const rgb = oklchToSrgb(entry.L, entry.C, entry.H);

      if (rgb.clipped) {
        warnings.push(entry.name + ' clamped to sRGB');
      }

      // Reuse existing style if one with the same name exists; otherwise create new
      let paintStyle = styleByName[entry.name];
      if (!paintStyle) {
        paintStyle = figma.createPaintStyle();
        paintStyle.name = entry.name;
      }

      paintStyle.paints = [
        { type: 'SOLID', color: { r: rgb.r, g: rgb.g, b: rgb.b } }
      ];
      count++;
    }

    figma.ui.postMessage({
      type: 'styles-result',
      success: true,
      count: count,
      warnings: warnings
    });
  }
};
