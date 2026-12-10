/**
 * The holiday decorations' small pictures. Every colour comes from the
 * season's --deco-1..4 tokens (design/tokens.css) through the d1..d4 classes
 * in wall-holidays.css; nothing here names a colour itself.
 */
import type { ReactElement } from 'react';
import type { Motif } from './schedule.ts';

const lobe = (cx: number, cy: number, r: number, cls = 'd1') => <circle className={cls} cx={cx} cy={cy} r={r} />;

const SHAPES: Record<Motif | 'sleigh' | 'dog' | 'rainbow', ReactElement> = {
  web: (
    <g className="dweb" fill="none" strokeWidth=".7" strokeLinecap="round">
      <path d="M32 0 0 0M32 0 3 13M32 0 10 25M32 0 21 32M32 0 32 32" />
      <path d="M24 0l-1.6 3.5-1.5 3.2L23 8.6l1.4 1.9 1.2 2.6M15 0l-2 5.5-2.8 5.4 3.2 3.6 2.6 3.4 2 3.8 1.1 4.2M6 0l-2 8-3 7" />
      <path d="M28 0l-.6 1.8-.8 1.5.9 1 .7 1.2.6 1.4" />
    </g>
  ),
  snow: (
    <g className="ds1" strokeWidth="2.2" strokeLinecap="round" fill="none">
      <path d="M16 2v28M3.9 9l24.2 14M3.9 23l24.2-14" />
      <path d="M12.5 4.5 16 7.5l3.5-3M12.5 27.5 16 24.5l3.5 3M4 13.5l4.4 1.3-1 4.4M28 13.5l-4.4 1.3 1 4.4" />
    </g>
  ),
  holly: (
    <g>
      <path className="d2" d="M15 18C11 10 4 9 1 12c3 1 2 4 5 4-2 2 0 4 3 3 0 3 3 4 6-1z" />
      <path className="d2" d="M17 18c4-8 11-9 14-6-3 1-2 4-5 4 2 2 0 4-3 3 0 3-3 4-6-1z" />
      {lobe(13, 19, 3.4, 'd3')}{lobe(19, 19, 3.4, 'd3')}{lobe(16, 14.5, 3.4, 'd3')}
    </g>
  ),
  present: (
    <g>
      <rect className="d3" x="4" y="12" width="24" height="18" rx="2" />
      <rect className="d3" x="2" y="8" width="28" height="6" rx="1.5" />
      <rect className="d4" x="14" y="8" width="4" height="22" />
      <path className="d4" d="M16 8c-3-6-9-6-8-2 0 2 5 2 8 2zm0 0c3-6 9-6 8-2 0 2-5 2-8 2z" />
    </g>
  ),
  bat: <path className="d1" d="M16 12c1-2 2-3 2-3l1 3c3-2 7-2 12 1-3 0-5 2-5 5-2-2-5-2-6 0-1-1-2-2-4-2s-3 1-4 2c-1-2-4-2-6 0 0-3-2-5-5-5 5-3 9-3 12-1l1-3s1 1 2 3z" />,
  pumpkin: (
    <g>
      <ellipse className="d1" cx="10" cy="19" rx="8" ry="10" />
      <ellipse className="d1" cx="22" cy="19" rx="8" ry="10" />
      <ellipse className="d4" cx="16" cy="19" rx="7" ry="10.5" />
      <path className="d2" d="M15 9c0-3 1-6 4-7l1 2c-2 1-3 3-3 5z" />
    </g>
  ),
  ghost: (
    <g>
      <path className="d3" d="M6 30V14a10 10 0 0 1 20 0v16l-3.3-3-3.4 3-3.3-3-3.3 3-3.4-3z" />
      <ellipse className="deye" cx="12.5" cy="14" rx="2" ry="3" /><ellipse className="deye" cx="19.5" cy="14" rx="2" ry="3" />
    </g>
  ),
  cat: (
    <g>
      <path className="deye-fill" d="M4 30V12L7 3l6 6h6l6-6 3 9v18z" />
      <ellipse className="d1" cx="11.5" cy="17" rx="2.6" ry="3.2" /><ellipse className="d1" cx="20.5" cy="17" rx="2.6" ry="3.2" />
      <path className="deye" d="M11 15.5h1v3h-1zM20 15.5h1v3h-1z" />
    </g>
  ),
  star: <path className="d2" d="M16 2l4.1 8.9 9.7 1.1-7.2 6.6 2 9.6L16 23.4 7.4 28.2l2-9.6L2.2 12l9.7-1.1z" />,
  flag: (
    <g>
      {[0, 1, 2, 3, 4, 5, 6].map((i) => <rect key={i} className={i % 2 ? 'd2' : 'd1'} x="1" y={5 + i * 3.1} width="30" height="3.2" />)}
      <rect className="d3" x="1" y="5" width="13" height="12.4" />
      {[0, 1, 2].map((r) => [0, 1, 2].map((c) => <circle key={`${r}${c}`} className="d2" cx={3.5 + c * 4} cy={7.4 + r * 3.8} r=".9" />))}
    </g>
  ),
  rocket: (
    <g>
      <rect className="d1" x="12" y="9" width="8" height="18" rx="1" />
      <rect className="d2" x="12" y="14" width="8" height="3" /><rect className="d3" x="12" y="20" width="8" height="3" />
      <path className="d3" d="M12 9l4-7 4 7z" />
      <path className="ds1" d="M16 27c0 3-2 3-2 5" fill="none" strokeWidth="1.6" strokeLinecap="round" />
    </g>
  ),
  heart: <path className="d1" d="M16 28S3 20 3 11a7 7 0 0 1 13-3.5A7 7 0 0 1 29 11c0 9-13 17-13 17z" />,
  letter: (
    <g>
      <rect className="d3" x="2" y="7" width="28" height="19" rx="2" />
      <path className="ds2" d="M2.5 8 16 18 29.5 8" fill="none" strokeWidth="1.6" />
      <path className="d1" d="M16 23s-5-3-5-6.2a2.6 2.6 0 0 1 5-1.2 2.6 2.6 0 0 1 5 1.2c0 3.2-5 6.2-5 6.2z" />
    </g>
  ),
  shamrock: (
    <g>
      {lobe(16, 9, 6)}{lobe(9.5, 17, 6)}{lobe(22.5, 17, 6)}
      <path className="ds1" d="M16 16c0 6 1 11 4 14" fill="none" strokeWidth="2.4" strokeLinecap="round" />
    </g>
  ),
  clover: (
    <g>
      {lobe(16, 8, 5.4)}{lobe(8, 15.5, 5.4)}{lobe(24, 15.5, 5.4)}{lobe(16, 22, 5.4, 'd2')}
      <path className="ds1" d="M16 16c1 6 3 10 6 14" fill="none" strokeWidth="2.2" strokeLinecap="round" />
    </g>
  ),
  egg: (
    <g>
      <ellipse className="d1" cx="16" cy="17" rx="10.5" ry="13.5" />
      <path className="d2" d="M5.8 15l3.4-3 3.4 3 3.4-3 3.4 3 3.4-3 3.4 3v4l-3.4-3-3.4 3-3.4-3-3.4 3-3.4-3-3.4 3z" />
      {lobe(11, 25, 1.6, 'd3')}{lobe(16, 26.5, 1.6, 'd3')}{lobe(21, 25, 1.6, 'd3')}
    </g>
  ),
  blossom: (
    <g>
      {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} className="d1" cx="16" cy="8.5" rx="5" ry="7" transform={`rotate(${a} 16 16)`} />)}
      {lobe(16, 16, 3.6, 'd3')}
    </g>
  ),
  bunny: (
    <g className="dsil">
      <ellipse cx="13" cy="22" rx="9" ry="7.5" />
      <circle cx="23" cy="15" r="5" />
      <ellipse cx="22" cy="6" rx="1.8" ry="6" transform="rotate(-10 22 6)" />
      <ellipse cx="26" cy="6.5" rx="1.8" ry="6" transform="rotate(14 26 6.5)" />
      <circle cx="4.5" cy="20" r="2.6" />
    </g>
  ),
  leaf: (
    <g>
      <path className="d1" d="M16 2l3 7 6-2-2 7 6 2-7 5 1 5-7-3-7 3 1-5-7-5 6-2-2-7 6 2z" />
      <path className="ds4" d="M16 12v18" fill="none" strokeWidth="1.6" strokeLinecap="round" />
    </g>
  ),
  acorn: (
    <g>
      <ellipse className="d1" cx="16" cy="20" rx="8" ry="10" />
      <path className="d4" d="M6 15c0-6 4-8 10-8s10 2 10 8z" />
      <path className="ds4" d="M16 7c0-2 1-4 3-5" fill="none" strokeWidth="2" strokeLinecap="round" />
    </g>
  ),
  turkey: (
    <g>
      {[-60, -30, 0, 30, 60].map((a, i) => <ellipse key={a} className={['d1', 'd2', 'd3', 'd2', 'd1'][i]} cx="12" cy="6" rx="4" ry="9" transform={`rotate(${a} 12 15)`} />)}
      <ellipse className="d4" cx="15" cy="20" rx="8" ry="7" />
      <circle className="d4" cx="23" cy="13" r="3.6" />
      <path className="d2" d="M26 13l3 1-3 1z" /><path className="d1" d="M24 15c1 2 0 4-1 4" />
      <path className="ds4" d="M13 26v5M18 26v5" fill="none" strokeWidth="1.6" />
    </g>
  ),
  sparkle: <path className="d1" d="M16 2l3 11 11 3-11 3-3 11-3-11-11-3 11-3z" />,
  popper: (
    <g>
      <path className="d1" d="M4 29l7-17 9 9z" />
      <path className="d2" d="M6.5 23l2.5-6 3.5 3.5z" />
      {lobe(22, 6, 1.8, 'd2')}{lobe(27, 12, 1.8, 'd3')}{lobe(17, 3, 1.6, 'd1')}{lobe(28, 4, 1.4, 'd2')}
    </g>
  ),
  confetti: <rect className="d2" x="11" y="6" width="10" height="20" rx="1.5" />,
  sleigh: (
    <g className="dsil">
      <path d="M150 34h44l10-18h7l-11 24h-52z" />
      <path d="M146 46h60c6 0 8-4 8-7" fill="none" strokeWidth="3" strokeLinecap="round" className="dsil-line" />
      <path d="M182 26c0-8 6-12 10-10l-3 10z" />
      {[0, 46, 92].map((x) => (
        <g key={x} transform={`translate(${x} 0)`}>
          <ellipse cx="24" cy="30" rx="13" ry="6" />
          <circle cx="8" cy="22" r="4.5" />
          <path d="M8 18l-4-8m4 8 3-9m-7 1-3-2m6-1 3-3" fill="none" strokeWidth="2" strokeLinecap="round" className="dsil-line" />
          <path d="M14 34l-4 9m8-8 1 9m12-9 4 8m-8-8-2 9" fill="none" strokeWidth="2.4" strokeLinecap="round" className="dsil-line" />
        </g>
      ))}
      <path d="M38 30h104" fill="none" strokeWidth="1.4" className="dsil-line" />
    </g>
  ),
  dog: (
    <g className="dsil">
      <rect x="14" y="13" width="32" height="13" rx="6.5" />
      <circle cx="49" cy="11" r="7" />
      <ellipse cx="56" cy="13.5" rx="5" ry="3.5" />
      <path d="M44 5l-3 9 5-2z" />
      <path className="dsil-line dog-tail" d="M15 17c-4-2-7-6-8-10" fill="none" strokeWidth="3" strokeLinecap="round" />
      <g className="dog-legs-a"><path className="dsil-line" d="M19 24l-2 13M41 24l2 13" fill="none" strokeWidth="3.4" strokeLinecap="round" /></g>
      <g className="dog-legs-b"><path className="dsil-line" d="M25 24l2 13M36 24l-2 13" fill="none" strokeWidth="3.4" strokeLinecap="round" /></g>
    </g>
  ),
  rainbow: (
    <g fill="none" strokeWidth="14">
      <path className="rb1" d="M20 300a380 280 0 0 1 760 0" />
      <path className="rb2" d="M34 300a366 266 0 0 1 732 0" />
      <path className="rb3" d="M48 300a352 252 0 0 1 704 0" />
      <path className="rb4" d="M62 300a338 238 0 0 1 676 0" />
    </g>
  ),
};

const BOX: Partial<Record<keyof typeof SHAPES, string>> = { sleigh: '0 0 216 50', dog: '0 0 64 40', rainbow: '0 0 800 310' };

/** One decoration, sized by its box in CSS. Purely a picture: it never takes a tap itself. */
export function MotifSvg({ motif, className }: { motif: keyof typeof SHAPES; className?: string }) {
  return (
    <svg className={className ? `hol-svg ${className}` : 'hol-svg'} viewBox={BOX[motif] ?? '0 0 32 32'} aria-hidden="true" focusable="false">
      {SHAPES[motif]}
    </svg>
  );
}
