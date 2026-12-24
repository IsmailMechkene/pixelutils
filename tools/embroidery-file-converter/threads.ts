/** One thread as the reader found it. The name is text from the file. */
export interface Thread {
  /** Six lower-case hex digits with a leading "#". */
  readonly color: string;
  readonly name: string;
}

function palette(source: string): readonly Thread[] {
  return source.split(",").map((entry) => {
    const [color = "", ...name] = entry.trim().split(" ");
    return { color: `#${color}`, name: name.join(" ") };
  });
}

// These tables are facts about the machines: files store only the position of
// a thread in its maker's table, never the color itself.

/** Brother threads for PEC and PES. The first entry has index 1. */
export const brotherThreads = palette(
  `0e1f7c Prussian Blue, 0a55a3 Blue, 008777 Teal Green,
   4b6baf Cornflower Blue, ed171f Red, d15c00 Reddish Brown, 913697 Magenta,
   e49acb Light Lilac, 915fac Lilac, 9ed67d Mint Green, e8a900 Deep Gold,
   feba35 Orange, ffff00 Yellow, 70bc1f Lime Green, ba9800 Brass,
   a8a8a8 Silver, 7d6f00 Russet Brown, ffffb3 Cream Brown, 4f5556 Pewter,
   000000 Black, 0b3d91 Ultramarine, 770176 Royal Purple, 293133 Dark Gray,
   2a1301 Dark Brown, f64a8a Deep Rose, b27624 Light Brown,
   fcbbc5 Salmon Pink, fe370f Vermilion, f0f0f0 White, 6a1c8a Violet,
   a8ddc4 Seacrest, 2584bb Sky Blue, feb343 Pumpkin, fff36b Cream Yellow,
   d0a660 Khaki, d15400 Clay Brown, 66ba49 Leaf Green, 134a46 Peacock Blue,
   878787 Gray, d8ccc6 Warm Gray, 435607 Dark Olive, fdd9de Flesh Pink,
   f993bc Pink, 003822 Deep Green, b2afd4 Lavender, 686ab0 Wisteria Violet,
   efe3b9 Beige, f73866 Carmine, b54b64 Amber Red, 132b1a Olive Green,
   c70156 Dark Fuchsia, fe9e32 Tangerine, a8deeb Light Blue,
   00673e Emerald Green, 4e2990 Purple, 2f7e20 Moss Green,
   ffcccc Flesh Pink, ffd911 Harvest Gold, 095ba6 Electric Blue,
   f0f970 Lemon Yellow, e3f35b Fresh Green, ff9900 Orange,
   fff08d Cream Yellow, ffc8c8 Applique`,
);

/** Janome threads for JEF and SEW. The first entry has index 1. */
export const janomeThreads = palette(
  `000000 Black, ffffff White, ffff17 Yellow, ff6600 Orange,
   2f5933 Olive Green, 237336 Green, 65c2c8 Sky, ab5a96 Purple, f669a0 Pink,
   ff0000 Red, b1704e Brown, 0b2f84 Blue, e4c35d Gold, 481a05 Dark Brown,
   ac9cc7 Pale Violet, fcf294 Pale Yellow, f999b7 Pale Pink, fab381 Peach,
   c9a480 Beige, 970533 Wine Red, a0b8cc Pale Sky, 7fc21c Yellow Green,
   e5e5e5 Silver Gray, 889b9b Gray, 98d6bd Pale Aqua, b2e1e3 Baby Blue,
   368ba0 Powder Blue, 4f83ab Bright Blue, 386a91 Slate Blue,
   071650 Navy Blue, f999a2 Salmon Pink, f9676b Coral, e3311f Burnt Orange,
   e2a188 Cinnamon, b59474 Umber, e4cf99 Blond, ffcb00 Sunflower,
   e1add4 Orchid Pink, c3007e Peony Purple, 80004b Burgundy,
   540571 Royal Purple, b10525 Cardinal Red, cae0c0 Opal Green,
   899856 Moss Green, 5c941a Meadow Green, 003114 Dark Green,
   5dae94 Aquamarine, 4cbf8f Emerald Green, 007772 Peacock Green,
   595b61 Dark Gray, fffff2 Ivory White, b15818 Hazel, cb8a07 Toast,
   986c80 Salmon, 98692d Cocoa Brown, 4d3419 Sienna, 4c330b Sepia,
   33200a Dark Sepia, 523a97 Violet Blue, 0d217e Blue Ink, 1e77ac Sola Blue,
   b2dd53 Green Dust, f33689 Crimson, de649e Floral Pink, 984161 Wine,
   4c5612 Olive Drab, 4c881f Meadow, e4de79 Mustard, cb8a1a Yellow Ocher,
   cba21c Old Gold, ff9805 Honey Dew, fcb257 Tangerine,
   ffe505 Canary Yellow, f0331f Vermilion, 1a842d Bright Green,
   386cae Ocean Blue, e3c4b4 Beige Gray, e3ac81 Bamboo`,
);

/** Husqvarna threads for HUS. The first entry has index 0. */
export const husqvarnaThreads = palette(
  `000000 Black, 0000e7 Blue, 00c600 Green, ff0000 Red, 840084 Purple,
   ffff00 Yellow, 848484 Grey, 8484e7 Light Blue, 00ff84 Light Green,
   ff7b31 Orange, ff8ca5 Pink, 845200 Brown, ffffff White, 000084 Dark Blue,
   008400 Dark Green, 7b0000 Dark Red, ff6384 Light Red, 522952 Dark Purple,
   ff00ff Light Purple, ffde00 Dark Yellow, ffff9c Light Yellow,
   525252 Dark Grey, d6d6d6 Light Grey, ff5208 Dark Orange,
   ff9c5a Light Orange, ff52b5 Dark Pink, ffc6de Light Pink,
   523100 Dark Brown, b5a584 Light Brown`,
);

function channels(color: string) {
  const value = Number.parseInt(color.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255] as const;
}

/** Weighted RGB distance ("redmean"), closer to how eyes judge colors. */
function distance(first: string, second: string) {
  const [r1, g1, b1] = channels(first);
  const [r2, g2, b2] = channels(second);
  const red = (r1 + r2) / 2;
  return (
    (2 + red / 256) * (r1 - r2) ** 2 +
    4 * (g1 - g2) ** 2 +
    (2 + (255 - red) / 256) * (b1 - b2) ** 2
  );
}

function findNearest(
  color: string,
  threads: readonly Thread[],
  excluded: ReadonlySet<number>,
) {
  let best = -1;
  let bestDistance = Infinity;
  threads.forEach((thread, index) => {
    const next = excluded.has(index) ? Infinity : distance(color, thread.color);
    if (next < bestDistance) {
      best = index;
      bestDistance = next;
    }
  });
  return best;
}

/**
 * Brother positions, counted from 1. Two different colors never share one,
 * because the machine reads a repeated thread as "same color, only stop".
 */
export function matchBrotherThreads(colors: readonly string[]) {
  const matches = new Map<string, number>();
  const taken = new Set<number>();
  for (const color of colors) {
    if (matches.has(color)) continue;
    const free = findNearest(color, brotherThreads, taken);
    const index =
      free < 0 ? findNearest(color, brotherThreads, new Set()) : free;
    matches.set(color, index + 1);
    taken.add(index);
  }
  return colors.map((color) => matches.get(color) ?? 1);
}

/**
 * Janome positions, counted from 1. Neighbours with different colors get
 * different threads. 0 stands for a stop that keeps the thread.
 */
export function matchJanomeThreads(colors: readonly string[]) {
  const matches: number[] = [];
  colors.forEach((color, block) => {
    const previous = matches[block - 1];
    if (block > 0 && color === colors[block - 1]) {
      matches.push(previous === 0 ? (matches[block - 2] ?? 1) : 0);
      return;
    }
    const last = previous === 0 ? matches[block - 2] : previous;
    const nearest = findNearest(color, janomeThreads, new Set()) + 1;
    matches.push(
      nearest === last
        ? findNearest(color, janomeThreads, new Set([nearest - 1])) + 1
        : nearest,
    );
  });
  return matches;
}
