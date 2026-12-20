# SVG gallery

Standalone SVGs of every kind Flitmark meets. The first two have the shape web clippings have: one long line, a percent width, dark text.

## A chart on one line

<svg width="100%" preserveAspectRatio="xMidYMid meet" viewBox="0 0 1000 420"><text x="0" y="40" font-size="28" font-family="monospace" fill="#333333" style="--saved-inline-fill: #f5dfb9;font-size:28px;font-family:monospace">Coffee by weekday, cups</text> <g transform="translate(0, 80)"><rect x="40" y="180" width="120" height="100" fill="rgb(20, 20, 20)" fill-opacity="0.9"></rect><rect x="220" y="120" width="120" height="160" fill="rgb(100, 100, 100)"></rect><rect x="400" y="60" width="120" height="220" fill="rgb(180, 180, 180)"></rect><rect x="580" y="20" width="120" height="260" fill="currentColor" fill-opacity="0.6"></rect><line x1="20" y1="280" x2="980" y2="280" stroke="#333333" stroke-width="2"></line><text x="100" y="310" text-anchor="middle" font-size="20" font-family="monospace" fill="#333333">Mon</text><text x="280" y="310" text-anchor="middle" font-size="20" font-family="monospace" fill="#333333">Tue</text><text x="460" y="310" text-anchor="middle" font-size="20" font-family="monospace" fill="#333333">Wed</text><text x="640" y="310" text-anchor="middle" font-size="20" font-family="monospace" fill="#333333">Thu</text></g></svg>

Text between the two charts.

## Lines, clip paths and ids

<svg width="100%" viewBox="0 0 1000 360"><defs><clipPath id="clip-0"><rect x="60" y="20" width="420" height="300"></rect></clipPath></defs><text x="60" y="350" font-size="20" font-family="monospace" fill="#333333"><tspan x="60" dy="0">Clipped at the middle</tspan></text><line x1="60" y1="300" x2="960" y2="300" stroke="#cccccc" stroke-dasharray="4 4"></line><path d="M 60 300 C 300 290, 700 250, 940 30" fill="none" stroke="#20aE20" stroke-width="4" clip-path="url(#clip-0)"></path><circle cx="480" cy="268" r="9" fill="rgb(11,78,16,.9)"></circle></svg>

## Over several lines, with a size of its own

<svg
  width="240"
  height="120"
  viewBox="0 0 240 120"
  xmlns="http://www.w3.org/2000/svg">
  <title>Two overlapping boxes</title>
  <style>
    .box { fill: steelblue }
  </style>
  <!-- made by hand -->
  <rect class="box" x="10" y="10" width="120" height="80" />
  <rect x="90" y="40" width="120" height="70" fill="orange" fill-opacity="0.8" />
</svg>

## With dark-mode styles of its own

<svg width="320" height="60" viewBox="0 0 320 60"><style>text { fill: #222 } @media (prefers-color-scheme: dark) { text { fill: #fafafa } }</style><text x="10" y="38" font-size="22" font-family="sans-serif">Readable on its card</text></svg>

## Hostile: a red square with a broken picture in it, and nothing outside it may change

<svg width="120" height="120" viewBox="0 0 120 120" onload="window.svgHit='onload'" style="position:fixed;inset:0;z-index:9999"><script>window.svgHit='script'; document.title='svg hit'</script><style>body, .cm-content { background: magenta !important }</style><image href="https://svg-probe.invalid/a.png" width="5" height="5"/><rect width="120" height="120" fill="crimson" onclick="window.svgHit='click'"/><foreignObject width="50" height="50"><img src="https://svg-probe.invalid/b.png" onerror="window.svgHit='onerror'"></foreignObject></svg>

## These stay source

Not closed:

<svg width="50" height="50"><rect width="50" height="50"/>

Split by a blank line:

<svg width="50" height="50">

<rect width="50" height="50"/></svg>

In a sentence: <svg width="16" height="16"><circle cx="8" cy="8" r="8"/></svg> an icon.

<div>
<svg width="50" height="50"><text x="1" y="20">in a div</text></svg>
</div>

The end.
