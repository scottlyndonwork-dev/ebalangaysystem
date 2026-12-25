/**
 * An original, simple balangay seen from the side, built from separate planks: the keel, seven
 * strakes (side planks) and the two end posts. Planks are listed in the order they settle.
 */
export interface Plank {
  id: string;
  d: string;
}

const CX = 160;
const STRAKES = 7;
const r = (n: number) => Math.round(n * 10) / 10;

/**
 * Seam j between strakes, 0 = the sheer (top edge), STRAKES = the bottom of the hull. A long,
 * shallow hull whose ends sweep up: lower seams are only a little shorter and lift a little less.
 */
function seam(j: number, steps = 24): [number, number][] {
  const half = 146 - j * 5;
  const y0 = 62 + j * 6;
  const lift = 30 - j * 2.2;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = -1 + (2 * i) / steps;
    return [r(CX + t * half), r(y0 - lift * Math.abs(t) ** 3)];
  });
}

const path = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${x} ${y}`).join(' L')} Z`;

function strake(k: number): Plank {
  const top = seam(k);
  const bottom = seam(k + 1).reverse();
  return { id: `strake-${k}`, d: path([...top, ...bottom]) };
}

const bottom = seam(STRAKES);
const [kx0, ky0] = bottom[0] ?? [0, 0];
const [kx1, ky1] = bottom.at(-1) ?? [0, 0];
const sheer = seam(0);
const [sx0, sy0] = sheer[0] ?? [0, 0];
const [sx1, sy1] = sheer.at(-1) ?? [0, 0];

const keel: Plank = {
  id: 'keel',
  d: path([
    ...bottom,
    [r(kx1 - 26), r(ky1 + 14)],
    [r(CX), r(ky1 + 18)],
    [r(kx0 + 26), r(ky0 + 14)],
  ]),
};
/** End posts rise from the bottom past the sheer, as on the Butuan boats. */
const stern: Plank = {
  id: 'stern',
  d: `M${kx0} ${ky0} Q${r(sx0 - 10)} ${r(sy0 + 8)} ${r(sx0 - 6)} ${r(sy0 - 18)} L${r(sx0 + 2)} ${r(sy0 - 16)} Q${r(sx0 - 2)} ${r(sy0 + 6)} ${r(kx0 + 8)} ${ky0} Z`,
};
const prow: Plank = {
  id: 'prow',
  d: `M${kx1} ${ky1} Q${r(sx1 + 10)} ${r(sy1 + 8)} ${r(sx1 + 6)} ${r(sy1 - 18)} L${r(sx1 - 2)} ${r(sy1 - 16)} Q${r(sx1 + 2)} ${r(sy1 + 6)} ${r(kx1 - 8)} ${ky1} Z`,
};

/** Keel first, strakes from the bottom up, then the posts. */
export const PLANKS: readonly Plank[] = [
  keel,
  ...Array.from({ length: STRAKES }, (_, i) => strake(STRAKES - 1 - i)),
  stern,
  prow,
];
export const PLANK_COUNT = PLANKS.length;

/** Planks in place for a share of the sign-up done, 0..1; the finished boat at 1. */
export const planksFor = (share: number) =>
  Math.max(0, Math.min(PLANK_COUNT, Math.round(share * PLANK_COUNT)));
