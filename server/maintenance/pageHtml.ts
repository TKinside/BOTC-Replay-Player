import fs from 'node:fs'
import type { MaintenanceState } from './store.ts'

const DESC_RE = /<!--BOTC_MAINT_DESC_START-->[\s\S]*?<!--BOTC_MAINT_DESC_END-->/
const ETA_MARKER = '<!--BOTC_MAINT_ETA-->'
const SCRIPT_RE = /<!--BOTC_MAINT_SCRIPT_START-->[\s\S]*?<!--BOTC_MAINT_SCRIPT_END-->/
const STATUS_TEXT_RE = /(<span id="m-status-text">)[\s\S]*?(<\/span>)/

export const FALLBACK_MAINTENANCE_TEMPLATE_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="robots" content="noindex" />
<meta name="theme-color" content="#DFD6C3" />
<title>说书人手札 · 维护中</title>
<style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#DFD6C3;color:#2B241D;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;padding:24px;}
.card{max-width:460px;width:100%;background:#F6F1E5;border:1px solid rgba(43,36,29,.18);border-radius:2px;padding:28px;}
h1{margin:0 0 12px;font-size:24px;font-weight:600;}
.m-desc{margin:0;font-size:14px;line-height:1.7;}
.m-safe{margin:10px 0 0;font-size:13px;color:#5F5448;}
.m-eta{margin:14px 0 0;display:inline-block;padding:5px 10px;border:1px solid rgba(156,122,60,.45);background:rgba(156,122,60,.08);font-size:12px;}
.m-eta.m-eta-overdue{border-color:rgba(142,59,54,.45);background:rgba(142,59,54,.08);color:#8E3B36;}
.m-status{margin:18px 0 0;font-size:12px;color:#5F5448;}
</style>
</head>
<body>
<main class="card">
<h1>网站正在维护</h1>
<p class="m-desc"><!--BOTC_MAINT_DESC_START-->服务器正在升级或重启，稍后会自动恢复访问。<!--BOTC_MAINT_DESC_END--></p>
<p class="m-safe">你的复盘记录保存在本机浏览器中，不会因维护丢失。</p>
<!--BOTC_MAINT_ETA-->
<div class="m-status"><span id="m-status-text">正在检查服务状态 · 上次检查 --:--</span></div>
</main>
<!--BOTC_MAINT_SCRIPT_START--><script>(function(){setInterval(function(){fetch('/api/capabilities',{cache:'no-store'}).then(function(r){return r.ok?r.json():null;}).then(function(d){if(d&&(!d.maintenance||d.maintenance.mode!=='full'||d.maintenance.bypass===true))location.reload();}).catch(function(){});},20000);})();</script><!--BOTC_MAINT_SCRIPT_END-->
</body>
</html>
`

/** Escape user-provided text for safe HTML element content insertion. */
export function escapeMaintenanceHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

/** Load static maintenance HTML template from disk, falling back cleanly if missing. */
export function loadMaintenanceTemplateHtml(templatePath: string): string {
  try {
    const html = fs.readFileSync(templatePath, 'utf8')
    if (html.trim().length > 0) return html
  } catch {
    // Fall back to minimal safe template when running without built deploy asset
  }
  return FALLBACK_MAINTENANCE_TEMPLATE_HTML
}

/** Format an ISO recovery timestamp in `Asia/Shanghai`, detecting overdue maintenance. */
export function formatMaintenanceEtaShanghai(
  iso: string | null,
  nowMs: number = Date.now(),
): { text: string; overdue: boolean } | null {
  if (!iso) return null
  const targetMs = Date.parse(iso)
  if (!Number.isFinite(targetMs)) return null
  if (nowMs > targetMs) {
    return {
      text: '维护时间略有延长，正在抓紧处理',
      overdue: true,
    }
  }
  const formatter = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  return {
    text: `预计恢复时间：${formatter.format(new Date(targetMs))}（北京时间）`,
    overdue: false,
  }
}

export interface RenderFullShutdownPageOptions {
  preview?: boolean
  nowMs?: number
}

/** Render the full-site shutdown maintenance page with escaped admin message and ETA. */
export function renderFullShutdownPageHtml(
  templateHtml: string,
  state: Pick<MaintenanceState, 'message' | 'expectedEndAt'>,
  options?: RenderFullShutdownPageOptions,
): string {
  let html = templateHtml && templateHtml.trim() ? templateHtml : FALLBACK_MAINTENANCE_TEMPLATE_HTML
  const trimmedMessage = (state.message ?? '').trim()
  if (trimmedMessage) {
    const escapedDesc = escapeMaintenanceHtml(trimmedMessage).replace(/\r?\n/g, '<br />')
    html = html.replace(DESC_RE, () => escapedDesc)
  }

  const eta = formatMaintenanceEtaShanghai(state.expectedEndAt, options?.nowMs)
  const etaMarkup = eta
    ? `<p class="m-eta${eta.overdue ? ' m-eta-overdue' : ''}">${escapeMaintenanceHtml(eta.text)}</p>`
    : ''
  html = html.replace(ETA_MARKER, () => etaMarkup)

  if (options?.preview) {
    html = html.replace(SCRIPT_RE, () => '')
    html = html.replace(
      STATUS_TEXT_RE,
      (_match, open: string, close: string) =>
        `${open}预览模式 · 普通访客视图（不会自动刷新）${close}`,
    )
  }

  return html
}
