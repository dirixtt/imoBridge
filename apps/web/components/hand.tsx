const joints = [
  [124, 199],
  [89, 168],
  [68, 140],
  [46, 122],
  [32, 103],
  [88, 109],
  [75, 79],
  [63, 51],
  [55, 31],
  [117, 97],
  [111, 61],
  [105, 31],
  [101, 11],
  [144, 101],
  [149, 70],
  [154, 44],
  [157, 26],
  [169, 116],
  [182, 94],
  [193, 76],
  [202, 62],
];
const chains = [
  [0, 1, 2, 3, 4],
  [0, 5, 6, 7, 8],
  [0, 9, 10, 11, 12],
  [0, 13, 14, 15, 16],
  [0, 17, 18, 19, 20],
  [2, 5, 9, 13, 17],
];
export function HandArt() {
  return (
    <svg viewBox="-42 -24 318 260" aria-hidden="true" className="hand">
      <defs>
        <linearGradient id="outline" x2="1" y2=".4">
          <stop stopColor="#488eff" />
          <stop offset=".5" stopColor="#8edbff" />
          <stop offset="1" stopColor="#4b72ff" />
        </linearGradient>
        <linearGradient id="palm" x2=".32" y2="1">
          <stop stopColor="#5b96ff" stopOpacity=".56" />
          <stop offset=".65" stopColor="#387dff" stopOpacity=".26" />
          <stop offset="1" stopColor="#2563eb" stopOpacity=".02" />
        </linearGradient>
        <filter id="glow" x="-70%" y="-70%" width="240%" height="240%">
          <feGaussianBlur stdDeviation="4" />
        </filter>
        <path
          id="silhouette"
          d="M85 211 Q84 192 72 177 L25 112 C12 93 31 84 46 100 L73 125 Q78 128 75 118 L44 38 C37 16 58 10 67 31 L99 94 Q103 99 102 90 L89 15 C86 -6 111 -9 114 12 L129 89 Q131 95 133 87 L145 26 C149 5 173 10 169 32 L157 99 Q155 110 162 103 L193 56 C205 39 222 52 210 72 L182 126 Q175 140 170 164 L159 190 Q155 200 157 211"
        />
        <g id="lines" fill="none" strokeLinecap="round" strokeLinejoin="round">
          {chains.map((line, i) => (
            <polyline
              key={i}
              points={line.map((j) => joints[j].join(",")).join(" ")}
            />
          ))}
        </g>
        <g id="nodes">
          {joints.map(([x, y], i) => (
            <circle key={i} cx={x} cy={y} r={i % 4 === 0 ? 4 : 3.2} />
          ))}
        </g>
      </defs>
      <g stroke="#5d94ff" strokeWidth="2.2" fill="none" strokeLinecap="round">
        <path d="M-14 27V10Q-14 0 -4 0H13 M222 0H239Q249 0 249 10V27 M-14 181V198Q-14 208 -4 208H13 M222 208H239Q249 208 249 198V181" />
      </g>
      <g transform="translate(4 6) scale(.96)">
        <use
          href="#silhouette"
          stroke="#347bff"
          strokeWidth="5"
          fill="none"
          filter="url(#glow)"
        />
        <use
          href="#silhouette"
          stroke="url(#outline)"
          strokeWidth="1.5"
          fill="url(#palm)"
        />
        <path
          d="M68 140L117 97L89 168L144 101L88 109L169 116L117 97L124 199L68 140 M89 168L169 116 M144 101L75 79 M117 97L149 70"
          fill="none"
          stroke="#65baff"
          opacity=".36"
        />
        <use
          href="#lines"
          stroke="#2c95ff"
          strokeWidth="6"
          filter="url(#glow)"
        />
        <use href="#lines" stroke="url(#outline)" strokeWidth="2.2" />
        <use
          href="#nodes"
          fill="#48cfff"
          stroke="#339fff"
          strokeWidth="6"
          filter="url(#glow)"
        />
        <use href="#nodes" fill="#e4faff" stroke="#78dbff" strokeWidth="1.4" />
      </g>
    </svg>
  );
}
