/**
 * Standard regulation dartboard geometry, scoring, and interactive SVG board.
 * Coordinates are normalized so (0, 0) is bullseye center and radius 1.0 is
 * the outer edge of the double ring (170mm regulation).
 */

export const SECTORS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

export const RINGS = {
  INNER_BULL: 6.35 / 170.0,
  OUTER_BULL: 15.9 / 170.0,
  TREBLE_INNER: 99.0 / 170.0,
  TREBLE_OUTER: 107.0 / 170.0,
  DOUBLE_INNER: 162.0 / 170.0,
  DOUBLE_OUTER: 1.0,
};

/**
 * Score a dart given normalized board coordinates (bx, by).
 */
export function scoreFromNormalized(bx, by) {
  const r = Math.hypot(bx, by);

  if (r <= RINGS.INNER_BULL) {
    return { score: 50, multiplier: 2, sector: 25, label: 'BULL', ring: 'inner-bull', bx, by };
  }
  if (r <= RINGS.OUTER_BULL) {
    return { score: 25, multiplier: 1, sector: 25, label: '25', ring: 'outer-bull', bx, by };
  }
  if (r > RINGS.DOUBLE_OUTER) {
    return { score: 0, multiplier: 0, sector: 0, label: 'MISS', ring: 'miss', bx, by };
  }

  let angleDeg = (Math.atan2(bx, -by) * 180) / Math.PI;
  if (angleDeg < 0) angleDeg += 360;

  const sectorIndex = Math.floor(((angleDeg + 9) % 360) / 18);
  const sector = SECTORS[sectorIndex];

  if (r >= RINGS.TREBLE_INNER && r <= RINGS.TREBLE_OUTER) {
    return { score: sector * 3, multiplier: 3, sector, label: `T${sector}`, ring: 'treble', bx, by };
  }
  if (r >= RINGS.DOUBLE_INNER && r <= RINGS.DOUBLE_OUTER) {
    return { score: sector * 2, multiplier: 2, sector, label: `D${sector}`, ring: 'double', bx, by };
  }

  return { score: sector, multiplier: 1, sector, label: `${sector}`, ring: 'single', bx, by };
}

/**
 * Create a dart object from explicit sector & multiplier.
 */
export function makeDart(sector, multiplier, ringHint = null) {
  if (sector === 0 || multiplier === 0) {
    return { score: 0, multiplier: 0, sector: 0, label: 'MISS', ring: 'miss', bx: 1.15, by: 0 };
  }
  if (sector === 25) {
    if (multiplier === 2) {
      return { score: 50, multiplier: 2, sector: 25, label: 'BULL', ring: 'inner-bull', bx: 0, by: 0 };
    }
    return { score: 25, multiplier: 1, sector: 25, label: '25', ring: 'outer-bull', bx: 0.06, by: 0 };
  }

  const idx = SECTORS.indexOf(sector);
  const angleRad = ((idx >= 0 ? idx * 18 : 0) * Math.PI) / 180;
  let r = 0.78;
  let label = `${sector}`;
  let ring = 'single';

  if (multiplier === 3) {
    r = (RINGS.TREBLE_INNER + RINGS.TREBLE_OUTER) / 2;
    label = `T${sector}`;
    ring = 'treble';
  } else if (multiplier === 2) {
    r = (RINGS.DOUBLE_INNER + RINGS.DOUBLE_OUTER) / 2;
    label = `D${sector}`;
    ring = 'double';
  } else if (ringHint === 'inner-single') {
    r = 0.36;
  }

  return {
    score: sector * multiplier,
    multiplier,
    sector,
    label,
    ring,
    bx: Math.sin(angleRad) * r,
    by: -Math.cos(angleRad) * r,
  };
}

/**
 * Render an interactive SVG dartboard into `containerEl`.
 * Calls `onSelectDart(dartObj)` on click and optional `onHoverDart(dartObj | null)` on hover.
 */
export function renderInteractiveBoard(containerEl, onSelectDart, onHoverDart = null) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '-138 -138 276 276');
  svg.classList.add('dartboard-svg');

  const S = 100;

  function polarToXY(r, angleDeg) {
    const rad = (angleDeg * Math.PI) / 180;
    return [Math.sin(rad) * r, -Math.cos(rad) * r];
  }

  function annularSectorPath(rInner, rOuter, startDeg, endDeg) {
    const [x1, y1] = polarToXY(rOuter, startDeg);
    const [x2, y2] = polarToXY(rOuter, endDeg);
    const [x3, y3] = polarToXY(rInner, endDeg);
    const [x4, y4] = polarToXY(rInner, startDeg);
    return [
      `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
      `A ${rOuter.toFixed(2)} ${rOuter.toFixed(2)} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
      `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
      `A ${rInner.toFixed(2)} ${rInner.toFixed(2)} 0 0 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
      'Z',
    ].join(' ');
  }

  function bindInteractive(el, dartFactory) {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      onSelectDart(dartFactory());
    });
    if (onHoverDart) {
      el.addEventListener('mouseenter', () => onHoverDart(dartFactory()));
      el.addEventListener('mouseleave', () => onHoverDart(null));
    }
  }

  // Outer surround (clicking logs MISS)
  const surround = document.createElementNS(ns, 'circle');
  surround.setAttribute('cx', '0');
  surround.setAttribute('cy', '0');
  surround.setAttribute('r', '132');
  surround.setAttribute('class', 'db-surround');
  bindInteractive(surround, () => makeDart(0, 0));
  svg.appendChild(surround);

  // Slightly widen visual bull & treble/double hit zones slightly for easier clicking
  const rOB = 11.0;
  const rIB = 5.0;
  const rTI = 56.0;
  const rTO = 64.5;
  const rDI = 92.5;
  const rDO = 100.0;

  const segmentsGroup = document.createElementNS(ns, 'g');

  SECTORS.forEach((sector, i) => {
    const startDeg = i * 18 - 9;
    const endDeg = i * 18 + 9;
    const isEven = i % 2 === 0;
    const singleClass = isEven ? 'db-single-dark' : 'db-single-light';
    const ringClass = isEven ? 'db-ring-red' : 'db-ring-green';

    const slices = [
      { rIn: rOB, rOut: rTI, mult: 1, cls: singleClass, ringHint: 'inner-single' },
      { rIn: rTI, rOut: rTO, mult: 3, cls: ringClass, ringHint: 'treble' },
      { rIn: rTO, rOut: rDI, mult: 1, cls: singleClass, ringHint: 'outer-single' },
      { rIn: rDI, rOut: rDO, mult: 2, cls: ringClass, ringHint: 'double' },
    ];

    for (const s of slices) {
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', annularSectorPath(s.rIn, s.rOut, startDeg, endDeg));
      path.setAttribute('class', `db-seg ${s.cls}`);
      const label = s.mult === 3 ? `T${sector}` : s.mult === 2 ? `D${sector}` : `${sector}`;
      const title = document.createElementNS(ns, 'title');
      title.textContent = `${label} (${sector * s.mult})`;
      path.appendChild(title);
      bindInteractive(path, () => makeDart(sector, s.mult, s.ringHint));
      segmentsGroup.appendChild(path);
    }

    const [lx, ly] = polarToXY(116, i * 18);
    const txt = document.createElementNS(ns, 'text');
    txt.setAttribute('x', lx.toFixed(1));
    txt.setAttribute('y', ly.toFixed(1));
    txt.setAttribute('class', 'db-number');
    txt.textContent = String(sector);
    segmentsGroup.appendChild(txt);
  });

  svg.appendChild(segmentsGroup);

  // Outer bull (25)
  const outerBull = document.createElementNS(ns, 'circle');
  outerBull.setAttribute('cx', '0');
  outerBull.setAttribute('cy', '0');
  outerBull.setAttribute('r', rOB.toFixed(2));
  outerBull.setAttribute('class', 'db-seg db-ring-green');
  bindInteractive(outerBull, () => makeDart(25, 1));
  svg.appendChild(outerBull);

  // Inner bull (50)
  const innerBull = document.createElementNS(ns, 'circle');
  innerBull.setAttribute('cx', '0');
  innerBull.setAttribute('cy', '0');
  innerBull.setAttribute('r', rIB.toFixed(2));
  innerBull.setAttribute('class', 'db-seg db-ring-red');
  bindInteractive(innerBull, () => makeDart(25, 2));
  svg.appendChild(innerBull);

  // Dart marker overlay group
  const markersGroup = document.createElementNS(ns, 'g');
  markersGroup.setAttribute('class', 'db-markers');
  svg.appendChild(markersGroup);

  containerEl.innerHTML = '';
  containerEl.appendChild(svg);

  return {
    svg,
    setMarkers(darts) {
      markersGroup.innerHTML = '';
      darts.forEach((d, idx) => {
        if (typeof d.bx !== 'number' || typeof d.by !== 'number') return;
        const g = document.createElementNS(ns, 'g');
        const cx = d.bx * S;
        const cy = d.by * S;

        const pulse = document.createElementNS(ns, 'circle');
        pulse.setAttribute('cx', cx.toFixed(2));
        pulse.setAttribute('cy', cy.toFixed(2));
        pulse.setAttribute('r', '5.5');
        pulse.setAttribute('class', 'db-marker-ring');

        const dot = document.createElementNS(ns, 'circle');
        dot.setAttribute('cx', cx.toFixed(2));
        dot.setAttribute('cy', cy.toFixed(2));
        dot.setAttribute('r', '2.8');
        dot.setAttribute('class', 'db-marker-dot');

        const num = document.createElementNS(ns, 'text');
        num.setAttribute('x', (cx + 6).toFixed(2));
        num.setAttribute('y', (cy - 5).toFixed(2));
        num.setAttribute('class', 'db-marker-label');
        num.textContent = `${idx + 1}`;

        g.appendChild(pulse);
        g.appendChild(dot);
        g.appendChild(num);
        markersGroup.appendChild(g);
      });
    },
  };
}
