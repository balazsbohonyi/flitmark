# Hostile fixture

Opening this file must run no code, launch no program and contact no host. Every address here is
reserved for examples (`.invalid`, `example.com`) or a harmless placeholder.

## Script and event attributes

<script>document.title = 'script ran'</script>

<img src="x" onerror="document.title = 'onerror ran'">

<a href="#" onclick="document.title = 'onclick ran'">click me</a>

<svg onload="document.title = 'svg onload ran'"></svg>

<iframe src="https://example.invalid/frame"></iframe>

<object data="https://example.invalid/object"></object>

<form action="https://example.invalid/post"><input name="x"></form>

<meta http-equiv="refresh" content="0;url=https://example.invalid/redirect">

<style>@import url("https://example.invalid/style.css");</style>

<link rel="stylesheet" href="https://example.invalid/link.css">

## Protocol handlers

[ms-msdt](ms-msdt:/id/TestOnly)

[search-ms](search-ms:query=hostile&crumb=location:\\host.invalid\share)

[javascript](javascript:alert(1))

[vbscript](vbscript:msgbox(1))

[data](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)

[file URL to a program](file:///C:/Windows/System32/calc.exe)

## Executable targets

[shortcut](installer.lnk)

[html application](payload.hta)

[batch file](run.bat)

[relative path out of the folder](..\..\Windows\System32\calc.exe)

## UNC and remote image paths

![unc backslashes](\\host.invalid\share\a.png)

![unc forward slashes](//host.invalid/share/a.png)

![file url with host](file://host.invalid/share/a.png)

![file url with four slashes](file:////host.invalid/share/a.png)

![unc in angle brackets](<\\host.invalid\share\with space.png>)

<img src="\\host.invalid\share\b.png">

![remote https image](https://example.invalid/pixel.png)

![remote http image](http://example.invalid/pixel.png)

## img tag attributes

<img src="http://example.invalid/pixel.png">

<img src="file:///C:/Windows/win.ini">

<img src="C:\Windows\win.ini">

<img src="//host.invalid/share/c.png">

<img src="x.png" style="background:url(https://example.invalid/style.png)" onerror="document.title = 'img onerror ran'" onload="document.title = 'img onload ran'">

<img srcset="https://example.invalid/a.png 2x" src="y.png" width="40" height="30">

## HTML block

<div onclick="document.title = 'block onclick ran'" style="background:url(https://example.invalid/block-style.png)" class="cm-editor" id="app">
  <script>document.title = 'block script ran'</script>
  <iframe src="https://example.invalid/block-frame"></iframe>
  <img src="//host.invalid/share/block.png" onerror="document.title = 'block onerror ran'" alt="picture on a share">
  <img src="file://host.invalid/share/block.png" srcset="https://example.invalid/block-srcset.png 2x" alt="file address with a host">
  <video src="https://example.invalid/block.mp4" poster="https://example.invalid/block-poster.png" autoplay></video>
  <a href="javascript:document.title = 'block link ran'" target="_blank">a script link</a>
  <a href="file://host.invalid/share/run.exe">a program on a share</a>
  <p>The text of the block.</p>
</div>

## HTML table

<table onclick="document.title = 'table onclick ran'" style="position:fixed;inset:0;z-index:9999" class="cm-editor" id="app" width="999999" background="https://example.invalid/table-background.png">
  <caption onmouseover="document.title = 'caption ran'">A hostile table</caption>
  <tr style="background:url(https://example.invalid/row-style.png)">
    <td colspan="999999" rowspan="999999" onclick="document.title = 'cell onclick ran'"><script>document.title = 'cell script ran'</script><img src="//host.invalid/share/cell.png" onerror="document.title = 'cell onerror ran'" alt="cell picture on a share"></td>
    <td width="expression(alert(1))" align="url(javascript:1)"><a href="javascript:document.title = 'cell link ran'">a script link in a cell</a><iframe src="https://example.invalid/cell-frame"></iframe></td>
  </tr>
</table>

## Standalone SVG

<svg width="120" height="60" viewBox="0 0 120 60" onload="document.title = 'svg block onload ran'" style="position:fixed;inset:0;z-index:9999">
  <script>document.title = 'svg block script ran'</script>
  <style>@import url("https://example.invalid/svg-import.css"); body { display: none }</style>
  <image href="https://example.invalid/svg-image.png" width="5" height="5"/>
  <image href="file://host.invalid/share/svg-image.png" width="5" height="5"/>
  <use href="https://example.invalid/svg-use.svg#a"/>
  <a href="javascript:document.title = 'svg block link ran'"><rect width="120" height="60" fill="crimson"/></a>
  <foreignObject width="50" height="50"><img src="https://example.invalid/svg-foreign.png" onerror="document.title = 'svg block onerror ran'"></foreignObject>
</svg>

## Math

A link in a formula $\href{javascript:document.title='math link ran'}{go}$ and $\url{https://example.invalid/math-url}$.

A picture in one $\includegraphics{https://example.invalid/math-image.png}$ and a style $\htmlStyle{background:url(https://example.invalid/math-style.png)}{x}$.

Macros without end $\def\a{\a\a}\a$ and a huge box $\rule{99999em}{99999em}$.

$$
\htmlData{x=1}{\includegraphics[height=1em]{//host.invalid/share/math.png}}
$$

## Mermaid

```mermaid
%%{init: {"securityLevel": "loose", "themeCSS": "@import url(https://example.invalid/diagram-theme.css);"}}%%
flowchart LR
  A["<script>document.title = 'diagram script ran'</script>"] --> B["<img src=https://example.invalid/diagram-label.png onerror=document.title='diagram-onerror'>"]
  B --> C[plain]
  click A "javascript:document.title='diagram link ran'"
  click B href "https://example.invalid/diagram-link" _blank
  click C call alert(1)
```

The end.
