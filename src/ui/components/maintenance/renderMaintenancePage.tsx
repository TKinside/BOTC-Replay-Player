import { renderToStaticMarkup } from 'react-dom/server'
import { MaintenanceOrrery, MaintenanceStarfield } from './MaintenanceOrrery'

const FAVICON_DATA_URI =
  'data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 32 32%27%3E%3Crect width=%2732%27 height=%2732%27 fill=%27%23DFD6C3%27/%3E%3Ccircle cx=%2716%27 cy=%2716%27 r=%2710%27 fill=%27none%27 stroke=%27%232B241D%27 stroke-width=%271.6%27/%3E%3Ccircle cx=%2716%27 cy=%2716%27 r=%273%27 fill=%27%238E3B36%27/%3E%3C/svg%3E'

const PAGE_STYLES = `
:root {
  --bg-desk: #DFD6C3;
  --bg-panel: #F6F1E5;
  --ink: #2B241D;
  --ink-muted: #5F5448;
  --accent: #8E3B36;
  --brass: #9C7A3C;
  --crystal: #35536B;
  --line: rgba(43, 36, 29, 0.14);
}
* { box-sizing: border-box; }
html, body {
  margin: 0;
  padding: 0;
  width: 100%;
  min-height: 100%;
  overflow-x: hidden;
  background-color: var(--bg-desk);
  color: var(--ink);
  font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
  -webkit-font-smoothing: antialiased;
}
body {
  background-image:
    linear-gradient(to right, rgba(43, 36, 29, 0.045) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(43, 36, 29, 0.045) 1px, transparent 1px);
  background-size: 48px 48px;
}
.m-starfield {
  position: fixed;
  inset: 0;
  width: 100vw;
  height: 100vh;
  pointer-events: none;
  z-index: 0;
}
.m-starfield > svg {
  width: 100%;
  height: 100%;
  display: block;
}
.m-shell {
  position: relative;
  z-index: 1;
  width: 100%;
  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(320px, 45%) minmax(360px, 55%);
  align-items: center;
  padding: 0 clamp(24px, 5vw, 72px);
  gap: clamp(16px, 3vw, 48px);
}
.m-copy {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  max-width: 460px;
  justify-self: end;
  width: 100%;
}
.m-wordmark {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  letter-spacing: 0.14em;
  color: var(--brass);
  margin: 0 0 20px;
}
.m-diamond {
  width: 6px;
  height: 6px;
  background: var(--accent);
  transform: rotate(45deg);
  flex-shrink: 0;
}
.m-title {
  margin: 0;
  font-family: "Noto Serif SC", "Songti SC", "STSong", "SimSun", Georgia, serif;
  font-size: clamp(32px, 3.8vw, 46px);
  font-weight: 600;
  line-height: 1.2;
  letter-spacing: 0.04em;
  color: var(--ink);
}
.m-rule {
  width: 56px;
  height: 1px;
  background: var(--brass);
  opacity: 0.65;
  margin: 20px 0;
}
.m-desc {
  margin: 0;
  font-size: 15px;
  line-height: 1.7;
  color: var(--ink);
}
.m-safe {
  margin: 10px 0 0;
  font-size: 13px;
  line-height: 1.65;
  color: var(--ink-muted);
}
.m-eta {
  margin: 16px 0 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border: 1px solid rgba(156, 122, 60, 0.45);
  border-radius: 2px;
  background: rgba(156, 122, 60, 0.08);
  font-size: 12px;
  line-height: 1.4;
  color: var(--ink);
  font-variant-numeric: tabular-nums;
}
.m-eta.m-eta-overdue {
  border-color: rgba(142, 59, 54, 0.45);
  background: rgba(142, 59, 54, 0.08);
  color: var(--accent);
}
.m-status {
  margin: 24px 0 0;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: 2px;
  background: rgba(246, 241, 229, 0.72);
  font-size: 12px;
  color: var(--ink-muted);
  font-variant-numeric: tabular-nums;
}
.m-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--brass);
  flex-shrink: 0;
}
.m-en {
  margin: 14px 0 0;
  font-size: 12px;
  letter-spacing: 0.02em;
  color: var(--ink-muted);
  opacity: 0.82;
}
.m-stage {
  height: 100vh;
  max-height: 100vh;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 8px 0;
}
.m-stage > svg {
  width: 100%;
  height: 100%;
  max-width: min(860px, 100%);
  max-height: calc(100vh - 16px);
  display: block;
}
@media (max-width: 900px) {
  .m-shell {
    grid-template-columns: 1fr;
    align-items: start;
    padding: 16px 24px 40px;
    gap: 12px;
  }
  .m-stage {
    order: -1;
    height: auto;
    max-height: 54vh;
    width: 100%;
    padding: 0;
  }
  .m-stage > svg {
    width: min(100%, 420px);
    height: auto;
    max-height: 54vh;
  }
  .m-copy {
    justify-self: center;
    max-width: 440px;
  }
  .m-wordmark {
    margin-bottom: 12px;
  }
  .m-rule {
    margin: 16px 0;
  }
  .m-status {
    margin-top: 20px;
  }
}
`

const PROBE_SCRIPT = `(function () {
  var label = document.getElementById('m-status-text');
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function nowLabel() {
    var d = new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }
  function markChecking() {
    if (label) label.textContent = '正在检查服务状态 · 上次检查 ' + nowLabel();
  }
  function fallbackHealth() {
    fetch('/api/health', { cache: 'no-store' })
      .then(function (res) {
        if (res && res.ok) {
          location.reload();
          return;
        }
        markChecking();
      })
      .catch(markChecking);
  }
  function check() {
    fetch('/api/capabilities', { cache: 'no-store', credentials: 'same-origin' })
      .then(function (res) {
        if (!res) { markChecking(); return null; }
        if (res.status === 404) { fallbackHealth(); return null; }
        if (!res.ok) { markChecking(); return null; }
        return res.json();
      })
      .then(function (data) {
        if (!data) return;
        var m = data.maintenance;
        if (m && m.mode === 'full' && m.bypass !== true) {
          markChecking();
          return;
        }
        location.reload();
      })
      .catch(markChecking);
  }
  setTimeout(check, 3000);
  setInterval(check, 20000);
})();`

/** Render the deterministic self-contained `deploy/maintenance.html` fallback page. */
export function renderMaintenancePageHtml(): string {
  const starfieldSvg = renderToStaticMarkup(<MaintenanceStarfield animated />)
  const orrerySvg = renderToStaticMarkup(<MaintenanceOrrery variant="full" animated />)

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<meta name="theme-color" content="#DFD6C3" />
<title>说书人手札 · 维护中</title>
<link rel="icon" type="image/svg+xml" href="${FAVICON_DATA_URI}" />
<style>${PAGE_STYLES}</style>
</head>
<body>
<div class="m-starfield" aria-hidden="true">${starfieldSvg}</div>
<main class="m-shell">
  <section class="m-copy" aria-live="polite">
    <p class="m-wordmark"><span class="m-diamond" aria-hidden="true"></span><span>说书人手札 · Storyteller's Folio</span></p>
    <h1 class="m-title">网站正在维护</h1>
    <div class="m-rule" aria-hidden="true"></div>
    <p class="m-desc"><!--BOTC_MAINT_DESC_START-->服务器正在升级或重启，稍后会自动恢复访问。<!--BOTC_MAINT_DESC_END--></p>
    <p class="m-safe">你的复盘记录保存在本机浏览器中，不会因维护丢失。</p>
    <!--BOTC_MAINT_ETA-->
    <div class="m-status"><span class="m-dot" aria-hidden="true"></span><span id="m-status-text">正在检查服务状态 · 上次检查 --:--</span></div>
    <p class="m-en">Maintenance in progress. This page reloads automatically once service resumes.</p>
  </section>
  <div class="m-stage" aria-hidden="true">${orrerySvg}</div>
</main>
<!--BOTC_MAINT_SCRIPT_START--><script>${PROBE_SCRIPT}</script><!--BOTC_MAINT_SCRIPT_END-->
</body>
</html>
`
}
