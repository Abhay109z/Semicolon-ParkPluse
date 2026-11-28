import React, { useMemo } from 'react';

interface QrCodeMatrixProps {
  value: string;
  size?: number;
}

/**
 * Deterministic SVG QR-style gate pass matrix with standard 3-corner finder patterns.
 */
export const QrCodeMatrix: React.FC<QrCodeMatrixProps> = ({ value, size = 168 }) => {
  const modules = 21;

  const grid = useMemo(() => {
    const matrix: boolean[][] = Array.from({ length: modules }, () =>
      Array.from({ length: modules }, () => false)
    );

    const drawFinder = (r0: number, c0: number) => {
      for (let r = 0; r < 7; r++) {
        for (let c = 0; c < 7; c++) {
          const isOuter = r === 0 || r === 6 || c === 0 || c === 6;
          const isInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          matrix[r0 + r][c0 + c] = isOuter || isInner;
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, modules - 7);
    drawFinder(modules - 7, 0);

    // Timing patterns
    for (let i = 8; i < modules - 8; i++) {
      matrix[6][i] = i % 2 === 0;
      matrix[i][6] = i % 2 === 0;
    }

    // Deterministic data payload hash
    let seed = 5381;
    for (let i = 0; i < value.length; i++) {
      seed = ((seed << 5) + seed + value.charCodeAt(i)) >>> 0;
    }

    const isReserved = (r: number, c: number) => {
      if (r < 8 && c < 8) return true;
      if (r < 8 && c >= modules - 8) return true;
      if (r >= modules - 8 && c < 8) return true;
      if (r === 6 || c === 6) return true;
      return false;
    };

    for (let r = 0; r < modules; r++) {
      for (let c = 0; c < modules; c++) {
        if (isReserved(r, c)) continue;
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        matrix[r][c] = (seed >>> 24) % 100 < 52;
      }
    }

    return matrix;
  }, [value]);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${modules + 2} ${modules + 2}`}
      role="img"
      aria-label={`Gate Pass QR code for ${value}`}
      className="rounded-lg bg-white border border-neutral-200 p-2"
    >
      <rect width={modules + 2} height={modules + 2} fill="#FFFFFF" />
      {grid.map((row, r) =>
        row.map((cell, c) =>
          cell ? (
            <rect
              key={`${r}-${c}`}
              x={c + 1}
              y={r + 1}
              width={0.96}
              height={0.96}
              rx={0.12}
              fill="#0D0D0D"
            />
          ) : null
        )
      )}
    </svg>
  );
};
