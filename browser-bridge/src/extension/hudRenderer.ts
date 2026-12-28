import type {
  FolioEditorTargetTab,
  GuidedHudActiveDraft,
  GuidedHudCommand,
  GuidedHudSyncState,
  HudConnectionMeta,
  HudLayoutMode,
  HudLogPhaseGroup,
  HudMissingInfoItem,
  HudNight1SetupAction,
  HudPassiveChatCard,
  HudSeatStatusFlag,
  HudSyncReviewItem,
} from './hudProtocol'

const STATUS_BADGE_MAP: Record<HudSeatStatusFlag, { label: string; cls: string }> = {
  poisoned: { label: '毒', cls: 'st-poison' },
  drunk: { label: '醉', cls: 'st-drunk' },
  mad: { label: '疯', cls: 'st-mad' },
  dead: { label: '死', cls: 'st-dead' },
}

export const HUD_STYLES = `
:host, .hud-root {
  --bg-desk: #DFD6C3;
  --bg-panel: #F6F1E5;
  --bg-elevated: #FBF8F0;
  --ink: #2B241D;
  --ink-muted: #6C5F51;
  --accent: #8E3B36;
  --accent-hover: #762E2A;
  --crystal: #35536B;
  --brass: #9C7A3C;
  --brass-line: rgba(156, 122, 60, 0.42);
  --ok: #2F6444;
  color: var(--ink);
  font-family: "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
  font-size: 12px;
  line-height: 1.4;
}
.hud-root *, .hud-root *::before, .hud-root *::after {
  box-sizing: border-box;
}
.hud-shell {
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  min-height: 0;
  min-width: 0;
  background: var(--bg-panel);
  color: var(--ink);
  overflow: hidden;
}
.hud-phase-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  height: 36px;
  padding: 0 6px;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--brass-line);
  flex-shrink: 0;
  min-width: 0;
  overflow: hidden;
}
.hud-phase-bar.left-console-bar {
  height: 34px;
  padding: 0 7px;
}
.hud-phase-left {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
  flex: 1 1 auto;
}
.hud-phase-right {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
}
.hud-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--brass);
  flex-shrink: 0;
}
.hud-dot.ok { background: var(--ok); }
.hud-dot.warn { background: var(--accent); }
.hud-phase-badge {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 4px;
  border: 1px solid var(--crystal);
  border-radius: 2px;
  color: var(--crystal);
  background: #EDF2F6;
  flex-shrink: 0;
  white-space: nowrap;
}
.hud-phase-badge.night {
  border-color: var(--accent);
  color: var(--accent);
  background: #F6E9E7;
}
.hud-icon-btn {
  appearance: none;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  background: var(--bg-panel);
  color: var(--ink);
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  padding: 3px 5px;
  cursor: pointer;
  flex-shrink: 0;
}
.hud-icon-btn:hover:not(:disabled) {
  background: #EFE7D4;
  border-color: var(--brass);
}
.hud-icon-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.hud-match-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.hud-mode-seg {
  display: inline-grid;
  grid-template-columns: 1fr 1fr;
  border: 1px solid var(--brass);
  border-radius: 2px;
  background: var(--bg-panel);
  overflow: hidden;
  flex-shrink: 0;
}
.hud-mode-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--ink-muted);
  font-size: 10px;
  font-weight: 700;
  padding: 2px 5px;
  cursor: pointer;
  white-space: nowrap;
}
.hud-mode-btn + .hud-mode-btn {
  border-left: 1px solid var(--brass-line);
}
.hud-mode-btn.active-setup {
  background: #9C7A3C;
  color: #FBF8F0;
}
.hud-mode-btn.active-live {
  background: #35536B;
  color: #FBF8F0;
}
.hud-nav-btn {
  padding: 2px 5px;
  font-size: 10px;
  white-space: nowrap;
  flex-shrink: 0;
}
.hud-fallback-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
  height: 26px;
  padding: 0 7px;
  background: #EFE7D4;
  border-bottom: 1px solid var(--brass-line);
  flex-shrink: 0;
  min-width: 0;
}
.hud-fallback-seg {
  display: inline-grid;
  grid-template-columns: 1fr 1fr;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  overflow: hidden;
  background: var(--bg-elevated);
}
.hud-fallback-seg-btn {
  appearance: none;
  border: none;
  background: transparent;
  color: var(--ink-muted);
  font-size: 10px;
  font-weight: 600;
  padding: 2px 7px;
  cursor: pointer;
  white-space: nowrap;
}
.hud-fallback-seg-btn + .hud-fallback-seg-btn {
  border-left: 1px solid var(--brass-line);
}
.hud-fallback-seg-btn.active {
  background: var(--accent);
  color: #FBF8F0;
}
.hud-script-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  height: 24px;
  padding: 0 7px;
  background: #FBF2DE;
  border-bottom: 1px solid rgba(156, 122, 60, 0.55);
  font-size: 11px;
  color: var(--ink);
  flex-shrink: 0;
}
.hud-script-banner-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.hud-script-save-btn {
  padding: 1px 6px;
  font-size: 10px;
  flex-shrink: 0;
}
.hud-inline-alert {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  padding: 4px 7px;
  background: #F7EAE8;
  border-bottom: 1px solid rgba(142, 59, 54, 0.5);
  flex-shrink: 0;
  min-width: 0;
}
.hud-inline-alert-title {
  font-size: 11px;
  font-weight: 700;
  color: var(--accent);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex: 1 1 auto;
}
.hud-inline-alert-actions {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
}
.hud-main-area {
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.hud-console-pane {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.hud-console-scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  padding: 7px 8px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.hud-commit-footer {
  flex-shrink: 0;
  padding: 6px 8px;
  background: var(--bg-elevated);
  border-top: 1px solid var(--brass-line);
  display: grid;
  grid-template-columns: 1fr auto auto;
  gap: 5px;
}
.hud-pending-section {
  display: flex;
  flex-direction: column;
  background: #F4EDE0;
  border-bottom: 1px solid var(--brass);
  flex-shrink: 0;
  max-height: 36%;
  overflow: hidden;
}
.hud-pending-section-head {
  appearance: none;
  width: 100%;
  border: none;
  border-bottom: 1px solid var(--brass-line);
  background: #F7EAE8;
  color: var(--accent);
  font-size: 11px;
  font-weight: 700;
  padding: 5px 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  flex-shrink: 0;
  text-align: left;
}
.hud-pending-section-head.collapsed {
  border-bottom-color: transparent;
}
.hud-pending-section-body {
  overflow-y: auto;
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.hud-missing-section {
  display: flex;
  flex-direction: column;
  background: #F5EFE2;
  border-bottom: 1px solid var(--brass-line);
  flex-shrink: 0;
  max-height: 32%;
  overflow: hidden;
}
.hud-missing-head {
  appearance: none;
  width: 100%;
  height: 26px;
  border: none;
  border-bottom: 1px solid var(--brass-line);
  background: #EFE7D4;
  color: var(--ink-muted);
  font-size: 11px;
  font-weight: 700;
  padding: 0 8px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
  flex-shrink: 0;
  text-align: left;
}
.hud-missing-head.collapsed {
  border-bottom-color: transparent;
}
.hud-missing-body {
  overflow-y: auto;
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.hud-live-log-pane {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--bg-panel);
  overflow: hidden;
}
.hud-live-log-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  height: 28px;
  padding: 0 7px;
  background: var(--bg-elevated);
  border-bottom: 1px solid var(--brass-line);
  flex-shrink: 0;
}
.hud-live-log-title-wrap {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.hud-live-log-title {
  font-size: 11px;
  font-weight: 700;
  color: var(--ink);
  white-space: nowrap;
}
.hud-outcome-pill {
  font-size: 10px;
  font-weight: 700;
  padding: 1px 5px;
  border-radius: 2px;
  border: 1px solid var(--brass-line);
  background: #F3ECE0;
  color: var(--ink-muted);
  white-space: nowrap;
}
.hud-outcome-pill.good {
  border-color: var(--crystal);
  color: var(--crystal);
  background: #EDF2F6;
}
.hud-outcome-pill.evil {
  border-color: var(--accent);
  color: var(--accent);
  background: #F7EAE8;
}
.hud-undo-strip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding: 3px 8px;
  background: #FBF0D3;
  border-bottom: 1px solid rgba(156, 122, 60, 0.55);
  font-size: 11px;
  color: #6B4A12;
  flex-shrink: 0;
}
.hud-endgame-panel {
  padding: 6px 8px;
  background: #F4ECDC;
  border-bottom: 1px solid var(--brass-line);
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex-shrink: 0;
}
.hud-title-row {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: 5px;
}
.hud-log-scroller {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.hud-composer-bar {
  padding: 5px 7px 6px;
  background: var(--bg-elevated);
  border-top: 1px solid var(--brass-line);
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex-shrink: 0;
}
.hud-quick-tray {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-bottom: 3px;
  border-bottom: 1px dashed var(--brass-line);
}
.hud-seat-quick-insert {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  padding-bottom: 2px;
  scrollbar-width: thin;
}
.hud-quick-seat-chip {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  background: #FFFDF8;
  color: var(--ink);
  font-size: 10px;
  font-weight: 600;
  padding: 2px 5px;
  cursor: pointer;
  white-space: nowrap;
  flex-shrink: 0;
}
.hud-quick-seat-chip:hover {
  border-color: var(--crystal);
  color: var(--crystal);
  background: #EDF2F6;
}
.hud-quick-phrase-chip {
  appearance: none;
  border: 1px solid rgba(53, 83, 107, 0.4);
  border-radius: 2px;
  background: #EDF2F6;
  color: var(--crystal);
  font-size: 10px;
  font-weight: 600;
  padding: 1px 6px;
  cursor: pointer;
  white-space: nowrap;
}
.hud-quick-phrase-chip:hover {
  background: #DDE8F0;
}
.hud-log-composer {
  display: grid;
  grid-template-columns: auto 1fr auto auto;
  gap: 4px;
  align-items: center;
}
.hud-phase-select {
  width: auto;
  max-width: 74px;
  padding: 4px 3px;
  font-size: 11px;
}
.hud-queue {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding-bottom: 5px;
  border-bottom: 1px solid var(--brass-line);
}
.hud-actor-chip {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 6px;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  background: var(--bg-elevated);
  color: var(--ink);
  font-size: 11px;
  cursor: pointer;
  max-width: 100%;
}
.hud-actor-chip:hover {
  background: #EFE7D4;
}
.hud-actor-chip.active {
  border-color: var(--accent);
  background: #F5E6E4;
  color: var(--accent);
  font-weight: 700;
}
.hud-actor-chip.settled {
  opacity: 0.68;
}
.hud-actor-chip.dead {
  text-decoration: line-through;
}
.hud-actor-chip.dashed {
  border-style: dashed;
  color: var(--crystal);
  border-color: var(--crystal);
  background: transparent;
}
.hud-any-seat-picker {
  display: flex;
  align-items: center;
  gap: 4px;
  overflow-x: auto;
  padding: 4px 6px;
  background: #F3ECE0;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  scrollbar-width: thin;
}
.hud-night1-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.hud-night1-pill {
  appearance: none;
  border: 1px solid var(--crystal);
  border-radius: 2px;
  background: #EDF2F6;
  color: var(--crystal);
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  cursor: pointer;
}
.hud-night1-pill.logged {
  border-color: rgba(47, 100, 68, 0.5);
  background: #E9F3EC;
  color: var(--ok);
}
.hud-night1-pill.active {
  background: var(--crystal);
  color: #FBF8F0;
}
.hud-chip-seat {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-weight: 700;
}
.hud-chip-mark {
  font-size: 10px;
  padding: 0 2px;
  border-radius: 2px;
}
.hud-chip-mark.ok { color: var(--ok); font-weight: 700; }
.hud-chip-mark.wait { color: var(--crystal); font-weight: 700; }
.hud-chip-mark.imp { color: var(--accent); font-weight: 700; }
.hud-occ-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--ok);
  display: inline-block;
  flex-shrink: 0;
}
.hud-occ-empty {
  font-size: 9px;
  color: var(--ink-muted);
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  padding: 0 2px;
  background: #F3ECE0;
  flex-shrink: 0;
}
.hud-st-badge {
  font-size: 9px;
  font-weight: 700;
  padding: 0 3px;
  border-radius: 2px;
  line-height: 1.3;
  flex-shrink: 0;
}
.hud-st-badge.st-poison {
  background: #E5F0E3;
  color: #2D6230;
  border: 1px solid rgba(45, 98, 48, 0.35);
}
.hud-st-badge.st-drunk {
  background: #F8ECD6;
  color: #8A5A12;
  border: 1px solid rgba(138, 90, 18, 0.35);
}
.hud-st-badge.st-mad {
  background: #F6E5EB;
  color: #8E3B56;
  border: 1px solid rgba(142, 59, 86, 0.35);
}
.hud-st-badge.st-dead {
  background: #E7E2D9;
  color: #5C544B;
  border: 1px solid rgba(92, 84, 75, 0.35);
}
.hud-card {
  background: var(--bg-elevated);
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  padding: 7px 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.hud-actor-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-bottom: 4px;
  border-bottom: 1px solid var(--brass-line);
}
.hud-actor-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink);
}
.hud-actor-sub {
  font-size: 11px;
  color: var(--accent);
  margin-left: 5px;
  font-weight: 500;
}
.hud-unseated-note {
  font-size: 11px;
  color: var(--ink-muted);
  background: #F3ECE0;
  border: 1px dashed var(--brass-line);
  border-radius: 2px;
  padding: 3px 6px;
}
.hud-section-label {
  font-size: 11px;
  font-weight: 600;
  color: var(--ink-muted);
}
.hud-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}
.hud-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.hud-btn {
  appearance: none;
  border: 1px solid var(--brass);
  border-radius: 2px;
  background: var(--bg-elevated);
  color: var(--ink);
  font-size: 11px;
  font-weight: 600;
  padding: 3px 7px;
  cursor: pointer;
}
.hud-btn:hover:not(:disabled) {
  background: #EFE7D4;
}
.hud-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
.hud-btn.selected {
  border-color: var(--accent);
  background: #F5E6E4;
  color: var(--accent);
}
.hud-btn.crystal {
  border-color: var(--crystal);
  color: var(--crystal);
}
.hud-btn.crystal.selected {
  background: #E7EEF3;
}
.hud-btn.primary {
  background: var(--accent);
  border-color: var(--accent);
  color: #FBF8F0;
  padding: 5px 8px;
  font-size: 11px;
}
.hud-btn.primary:hover:not(:disabled) {
  background: var(--accent-hover);
}
.hud-btn.ghost {
  border-color: var(--brass-line);
  color: var(--ink-muted);
  font-weight: 500;
}
.hud-truth {
  border: 1px solid rgba(53, 83, 107, 0.45);
  background: #EEF3F7;
  border-radius: 2px;
  padding: 5px 7px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.hud-truth.impaired {
  border-color: rgba(142, 59, 54, 0.6);
  background: #F7EAE8;
}
.hud-truth-text {
  font-size: 12px;
  color: var(--ink);
}
.hud-truth-warn {
  font-size: 11px;
  color: var(--accent);
  font-weight: 600;
}
.hud-input, .hud-textarea, .hud-select {
  width: 100%;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  background: #FFFDF8;
  color: var(--ink);
  padding: 4px 6px;
  font-size: 12px;
  font-family: inherit;
  outline: none;
}
.hud-textarea {
  resize: vertical;
  min-height: 42px;
}
.hud-input:focus, .hud-textarea:focus, .hud-select:focus {
  border-color: var(--brass);
}
.hud-transcript {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 108px;
  overflow-y: auto;
  padding: 5px;
  background: #F3ECE0;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
}
.hud-bubble {
  padding: 4px 6px;
  border-radius: 2px;
  border: 1px solid var(--brass-line);
  background: #FBF8F0;
  font-size: 11px;
}
.hud-bubble.st {
  border-color: rgba(53, 83, 107, 0.45);
  background: #EFF4F8;
}
.hud-bubble-meta {
  font-weight: 700;
  color: var(--ink-muted);
  margin-right: 4px;
}
.hud-bubble-note {
  display: inline-block;
  margin-left: 4px;
  font-size: 10px;
  color: var(--ok);
  font-weight: 600;
}
.hud-seats-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
}
.hud-seat-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  background: #FFFDF8;
  color: var(--ink);
  padding: 4px 5px;
  font-size: 11px;
  text-align: left;
  cursor: pointer;
  min-width: 0;
}
.hud-seat-btn-text {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex: 1 1 auto;
}
.hud-seat-btn:hover { background: #EFE7D4; }
.hud-seat-btn.selected {
  border-color: var(--accent);
  background: #F5E6E4;
  color: var(--accent);
  font-weight: 700;
}
.hud-seat-btn.dead { opacity: 0.58; }
.hud-num-row {
  display: grid;
  grid-template-columns: 72px 1fr;
  gap: 6px;
}
.hud-preview {
  padding: 5px 7px;
  border: 1px dashed var(--brass);
  border-radius: 2px;
  background: #F4ECDC;
  font-size: 12px;
  color: var(--ink);
  word-break: break-word;
}
.hud-checkbox {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11px;
  color: var(--ink-muted);
  cursor: pointer;
}
.hud-banner {
  padding: 5px 7px;
  border-radius: 2px;
  border: 1px solid rgba(47, 100, 68, 0.45);
  background: #E9F3EC;
  color: var(--ok);
  font-size: 11px;
}
.hud-banner.error {
  border-color: rgba(142, 59, 54, 0.55);
  background: #F7EAE8;
  color: var(--accent);
}
.hud-empty-wrap {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 8px;
}
.hud-empty {
  padding: 12px 10px;
  text-align: center;
  color: var(--ink-muted);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 7px;
}
.hud-pending-pane {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.hud-review-title {
  font-size: 12px;
  font-weight: 700;
  color: var(--ink);
}
.hud-review-detail {
  font-size: 11px;
  color: var(--ink-muted);
  word-break: break-word;
}
.hud-review-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.hud-log-phase-head {
  appearance: none;
  width: 100%;
  border: none;
  border-bottom: 1px solid var(--brass-line);
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  font-size: 11px;
  font-weight: 700;
  color: var(--crystal);
  padding: 0 0 3px 0;
  cursor: pointer;
  text-align: left;
}
.hud-log-phase-head.night {
  color: var(--accent);
}
.hud-log-phase-head.collapsed {
  border-bottom-color: transparent;
  padding-bottom: 0;
}
.hud-log-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.hud-log-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 5px;
  padding: 4px 6px;
  background: #FFFDF8;
  border: 1px solid rgba(156, 122, 60, 0.3);
  border-radius: 2px;
  transition: background-color 0.25s ease, border-color 0.25s ease;
}
.hud-log-row.hud-log-row-new {
  background: #FBF0D3;
  border-color: #C8942E;
}
.hud-log-text {
  font-size: 12px;
  color: var(--ink);
  word-break: break-word;
  flex: 1 1 auto;
}
.hud-log-row-actions {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  flex-shrink: 0;
}
.hud-log-edit-wrap {
  display: grid;
  grid-template-columns: 1fr auto auto;
  gap: 4px;
  width: 100%;
  align-items: center;
}
.hud-log-mini-btn {
  appearance: none;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  background: transparent;
  color: var(--ink-muted);
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  cursor: pointer;
  flex-shrink: 0;
}
.hud-log-mini-btn:hover {
  border-color: var(--crystal);
  color: var(--crystal);
}
.hud-log-del {
  appearance: none;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  background: transparent;
  color: var(--ink-muted);
  font-size: 10px;
  font-weight: 600;
  padding: 1px 5px;
  cursor: pointer;
  flex-shrink: 0;
}
.hud-log-del:hover {
  border-color: var(--accent);
  color: var(--accent);
}
.hud-log-del.confirm {
  border-color: var(--accent);
  background: var(--accent);
  color: #FBF8F0;
}
.hud-hidden {
  display: none !important;
}
/* Left Dock editorial typography & spacious layout (v0.5.3) */
.hud-root.hud-left-console {
  font-size: 14px;
  line-height: 1.55;
}
.hud-root.hud-left-console .hud-phase-bar.left-console-bar {
  height: 44px;
  padding: 0 14px;
  gap: 8px;
}
.hud-root.hud-left-console .hud-phase-badge {
  font-size: 13.5px;
  padding: 2px 8px;
}
.hud-root.hud-left-console .hud-match-title {
  font-size: 14px;
  color: var(--ink);
}
.hud-root.hud-left-console .hud-icon-btn {
  font-size: 14px;
  padding: 4px 8px;
}
.hud-root.hud-left-console .hud-console-scroll {
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0;
  background: var(--bg-elevated);
}
.hud-root.hud-left-console .hud-queue {
  gap: 7px;
  padding: 10px 14px;
  background: #F3EDE0;
  border-bottom: 1px solid var(--brass-line);
}
.hud-root.hud-left-console .hud-actor-chip {
  font-size: 13.5px;
  padding: 6px 10px;
  gap: 5px;
}
.hud-root.hud-left-console .hud-actor-chip.active {
  background: #8E3B36;
  border-color: #8E3B36;
  color: #FBF8F0;
  font-weight: 700;
}
.hud-root.hud-left-console .hud-actor-chip.active .hud-occ-empty {
  color: rgba(251, 248, 240, 0.78);
}
.hud-root.hud-left-console .hud-actor-chip.active .hud-occ-dot {
  background: #DCEEE1;
}
.hud-root.hud-left-console .hud-actor-chip.active .hud-chip-mark.ok,
.hud-root.hud-left-console .hud-actor-chip.active .hud-chip-mark.wait,
.hud-root.hud-left-console .hud-actor-chip.active .hud-chip-mark.imp {
  color: #FBF8F0;
}
.hud-root.hud-left-console .hud-any-seat-picker {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  overflow-x: hidden;
  overflow-y: auto;
  max-height: 210px;
  padding: 10px 14px;
  background: #EFE7D4;
  border: none;
  border-bottom: 1px solid var(--brass-line);
  border-radius: 0;
}
.hud-root.hud-left-console .hud-any-seat-picker .hud-quick-seat-chip {
  width: 100%;
  justify-content: flex-start;
  font-size: 13.5px;
  padding: 7px 9px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hud-root.hud-left-console .hud-night1-box {
  padding: 9px 14px 0;
}
.hud-root.hud-left-console .hud-night1-pill {
  font-size: 13px;
  padding: 5px 10px;
}
.hud-root.hud-left-console .hud-active-card {
  flex: 1 1 auto;
  border: none;
  border-radius: 0;
  background: transparent;
  padding: 14px 16px 18px;
  gap: 14px;
}
.hud-root.hud-left-console .hud-actor-header {
  padding-bottom: 10px;
  align-items: center;
}
.hud-root.hud-left-console .hud-actor-title-wrap {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.hud-root.hud-left-console .hud-actor-title {
  font-size: 17px;
  font-weight: 700;
  line-height: 1.3;
}
.hud-root.hud-left-console .hud-actor-sub {
  font-size: 13px;
  margin-left: 0;
}
.hud-root.hud-left-console .hud-unseated-note {
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  font-weight: 600;
  color: var(--ink-muted);
  background: #EFE7D4;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  padding: 1px 6px;
  line-height: 1.4;
}
.hud-root.hud-left-console .hud-actions-wrap {
  flex-direction: column;
  flex-wrap: nowrap;
  gap: 6px;
}
.hud-root.hud-left-console .hud-actions-wrap .hud-btn {
  width: 100%;
  text-align: left;
  font-size: 14px;
  padding: 9px 12px;
  line-height: 1.4;
}
.hud-root.hud-left-console .hud-actions-wrap .hud-btn.selected {
  border-left: 3px solid var(--accent);
  background: #F5E6E4;
  color: var(--accent);
  font-weight: 700;
}
.hud-root.hud-left-console .hud-section-label {
  font-size: 13px;
  font-weight: 600;
  color: #5A4D40;
}
.hud-root.hud-left-console .hud-btn {
  font-size: 14px;
  padding: 7px 11px;
}
.hud-root.hud-left-console .hud-input,
.hud-root.hud-left-console .hud-textarea,
.hud-root.hud-left-console .hud-select {
  font-size: 14px;
  padding: 8px 10px;
}
.hud-root.hud-left-console .hud-prompt-compact-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  background: #F4EFE3;
  border: 1px solid var(--brass-line);
  border-radius: 2px;
  min-width: 0;
}
.hud-root.hud-left-console .hud-prompt-compact-bar .hud-btn {
  font-size: 13px;
  padding: 5px 9px;
  flex-shrink: 0;
  white-space: nowrap;
}
.hud-root.hud-left-console .hud-prompt-preview-line {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 13px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hud-root.hud-left-console .hud-prompt-textarea {
  min-height: 68px;
}
.hud-root.hud-left-console .hud-reply-textarea {
  min-height: 60px;
}
.hud-root.hud-left-console .hud-checkbox {
  font-size: 13px;
  color: var(--ink);
}
.hud-root.hud-left-console .hud-reply-hint {
  font-size: 12.5px;
  color: var(--ink-muted);
}
.hud-root.hud-left-console .hud-targets-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.hud-root.hud-left-console .hud-targets-head .hud-btn {
  font-size: 12.5px;
  padding: 3px 9px;
}
.hud-root.hud-left-console .hud-seats-grid {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}
.hud-root.hud-left-console .hud-seat-btn {
  min-height: 38px;
  padding: 7px 10px;
  font-size: 14px;
}
.hud-root.hud-left-console .hud-occ-empty {
  border: none;
  background: transparent;
  color: #9A8D7D;
  font-size: 11.5px;
  padding: 0;
}
.hud-root.hud-left-console .hud-preview {
  font-size: 14px;
  line-height: 1.55;
  padding: 10px 12px;
  border: 1px solid rgba(156, 122, 60, 0.32);
  border-left: 3px solid var(--brass);
  background: #F4ECDC;
}
.hud-root.hud-left-console .hud-truth-text,
.hud-root.hud-left-console .hud-bubble {
  font-size: 13.5px;
}
.hud-root.hud-left-console .hud-truth-warn {
  font-size: 12.5px;
}
.hud-root.hud-left-console .hud-commit-footer {
  padding: 10px 14px;
  gap: 8px;
}
.hud-root.hud-left-console .hud-commit-footer.two-col {
  grid-template-columns: 1fr auto;
}
.hud-root.hud-left-console .hud-commit-footer .hud-btn {
  font-size: 14px;
  padding: 8px 12px;
  min-height: 40px;
}
.hud-prompt-compact-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.hud-prompt-preview-line {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 11px;
  color: var(--ink-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.hud-reply-hint {
  font-size: 11px;
  color: var(--ink-muted);
}
.hud-targets-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
`

export interface GuidedHudRendererOptions {
  root: HTMLElement
  layoutMode?: HudLayoutMode
  onCommand: (command: GuidedHudCommand) => void
  onQuickConnect?: () => void
  onQuickSnapshot?: () => void
  onOpenFolioTab?: (targetTab?: FolioEditorTargetTab) => void
  onOpenGrimoireTab?: () => void
  onToggleLeftDock?: (collapsed: boolean) => void
}

export interface GuidedHudRenderer {
  render(state: GuidedHudSyncState | null, meta?: HudConnectionMeta): void
  destroy(): void
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

function appendStatusBadges(
  container: HTMLElement,
  statuses: readonly HudSeatStatusFlag[] | undefined,
): void {
  if (!statuses || statuses.length === 0) return
  for (const st of statuses) {
    const meta = STATUS_BADGE_MAP[st]
    if (!meta) continue
    container.appendChild(el('span', `hud-st-badge ${meta.cls}`, meta.label))
  }
}

function getFocusedElement(root: HTMLElement): Element | null {
  const rootNode = root.getRootNode()
  if (rootNode instanceof ShadowRoot) {
    return rootNode.activeElement
  }
  return document.activeElement
}

function syncTextInput(
  input: HTMLInputElement | HTMLTextAreaElement,
  nextValue: string,
  forceSync: boolean,
  root: HTMLElement,
): void {
  const isFocused = getFocusedElement(root) === input
  if (forceSync || !isFocused) {
    if (input.value !== nextValue) {
      input.value = nextValue
    }
  }
}

export function createGuidedHudRenderer(
  options: GuidedHudRendererOptions,
): GuidedHudRenderer {
  const {
    root,
    onCommand,
    onQuickConnect,
    onQuickSnapshot,
    onOpenFolioTab,
    onOpenGrimoireTab,
    onToggleLeftDock,
  } = options
  const layoutMode: HudLayoutMode = options.layoutMode ?? 'right_logs'
  const isLeftConsole = layoutMode === 'left_console'
  const isRightLogs = layoutMode === 'right_logs'

  root.classList.add('hud-root')
  root.classList.toggle('hud-left-console', isLeftConsole)
  root.classList.toggle('hud-right-logs', isRightLogs)
  root.replaceChildren()

  const shell = el('div', 'hud-shell')

  // 1. Top header (34px left_console | 36px anti-clipping right_logs)
  const phaseBar = el(
    'div',
    `hud-phase-bar${isLeftConsole ? ' left-console-bar' : ''}`,
  )
  const phaseLeft = el('div', 'hud-phase-left')
  const connDot = el('span', 'hud-dot')
  const phaseBadge = el('span', 'hud-phase-badge', '未连接')
  phaseLeft.append(connDot, phaseBadge)

  const btnAdvancePhase = el('button', 'hud-icon-btn hud-hidden', '+')
  btnAdvancePhase.type = 'button'
  btnAdvancePhase.title = '推进到下一阶段'
  btnAdvancePhase.setAttribute('data-testid', 'hud-advance-phase-btn')
  btnAdvancePhase.addEventListener('click', () => onCommand({ kind: 'advance_phase' }))

  const matchTitleEl = el('span', 'hud-match-title', '说书人手札')

  const modeSeg = el('div', 'hud-mode-seg hud-hidden')
  modeSeg.setAttribute('data-testid', 'hud-mode-seg')
  const btnModeSetup = el('button', 'hud-mode-btn', '底表校准')
  btnModeSetup.type = 'button'
  btnModeSetup.title = '底表校准：魔典改角色/换座直接更新手札底表，不写日志'
  btnModeSetup.addEventListener('click', () =>
    onCommand({ kind: 'set_sync_mode', mode: 'setup_calibration' }),
  )
  const btnModeLive = el('button', 'hud-mode-btn', '变动确认')
  btnModeLive.type = 'button'
  btnModeLive.title = '变动确认：魔典变动进入「待确认」，确认后再写入日志'
  btnModeLive.addEventListener('click', () =>
    onCommand({ kind: 'set_sync_mode', mode: 'live_recording' }),
  )
  modeSeg.append(btnModeSetup, btnModeLive)

  const phaseRight = el('div', 'hud-phase-right')
  let btnNavSwitch: HTMLButtonElement | null = null

  if (isLeftConsole) {
    phaseLeft.append(btnAdvancePhase, matchTitleEl)
    if (onToggleLeftDock) {
      const btnCollapseLeft = el('button', 'hud-icon-btn', '◀')
      btnCollapseLeft.type = 'button'
      btnCollapseLeft.title = '收起左侧发令台'
      btnCollapseLeft.setAttribute('data-testid', 'left-dock-collapse-btn')
      btnCollapseLeft.addEventListener('click', () => onToggleLeftDock(true))
      phaseRight.appendChild(btnCollapseLeft)
    }
  } else {
    // right_logs anti-clipping 36px header (fits cleanly down to 320px width)
    phaseLeft.appendChild(modeSeg)
    if (onQuickSnapshot) {
      const btnRefreshSnap = el('button', 'hud-icon-btn', '↻')
      btnRefreshSnap.type = 'button'
      btnRefreshSnap.title = '同步魔典快照'
      btnRefreshSnap.setAttribute('data-testid', 'hud-sync-snapshot-btn')
      btnRefreshSnap.addEventListener('click', () => onQuickSnapshot())
      phaseRight.appendChild(btnRefreshSnap)
    }
    if (onOpenFolioTab || onOpenGrimoireTab) {
      btnNavSwitch = el('button', 'hud-btn ghost hud-nav-btn', '去手札页 ↗')
      btnNavSwitch.type = 'button'
      btnNavSwitch.setAttribute('data-testid', 'hud-nav-switch-btn')
      phaseRight.appendChild(btnNavSwitch)
    }
  }

  phaseBar.append(phaseLeft, phaseRight)

  // 2. Optional 26px fallback bar (right_logs ONLY, when left dock collapsed or not on grimoire tab)
  const fallbackBar = el('div', 'hud-fallback-bar hud-hidden')
  fallbackBar.setAttribute('data-testid', 'hud-fallback-bar')
  const btnExpandLeftDock = el('button', 'hud-btn crystal hud-nav-btn hud-hidden', '▶ 展开左发令台')
  btnExpandLeftDock.type = 'button'
  btnExpandLeftDock.setAttribute('data-testid', 'hud-expand-left-dock-btn')
  btnExpandLeftDock.addEventListener('click', () => onToggleLeftDock?.(false))

  const fallbackSeg = el('div', 'hud-fallback-seg')
  const btnFallbackConsole = el('button', 'hud-fallback-seg-btn', '发令台')
  btnFallbackConsole.type = 'button'
  btnFallbackConsole.setAttribute('data-testid', 'hud-fallback-console-btn')
  const btnFallbackLogs = el('button', 'hud-fallback-seg-btn active', '实时日志')
  btnFallbackLogs.type = 'button'
  btnFallbackLogs.setAttribute('data-testid', 'hud-fallback-logs-btn')
  fallbackSeg.append(btnFallbackConsole, btnFallbackLogs)
  fallbackBar.append(btnExpandLeftDock, fallbackSeg)

  // 3. Conditional 24px unsaved-script banner (right_logs)
  const scriptBanner = el('div', 'hud-script-banner hud-hidden')
  const scriptBannerText = el('span', 'hud-script-banner-text')
  const btnSaveScript = el('button', 'hud-btn primary hud-script-save-btn', '一键入库')
  btnSaveScript.type = 'button'
  btnSaveScript.setAttribute('data-testid', 'hud-save-script-btn')
  btnSaveScript.addEventListener('click', () =>
    onCommand({ kind: 'save_script_to_library' }),
  )
  scriptBanner.append(scriptBannerText, btnSaveScript)

  // 4. Inline 1-line compact pending alert strip (left_console)
  const inlineAlert = el('div', 'hud-inline-alert hud-hidden')
  inlineAlert.setAttribute('data-testid', 'hud-inline-alert')
  const inlineAlertTitle = el('span', 'hud-inline-alert-title')
  const inlineAlertActions = el('div', 'hud-inline-alert-actions')
  inlineAlert.append(inlineAlertTitle, inlineAlertActions)

  // 5. Disconnected / empty card container
  const emptyWrap = el('div', 'hud-empty-wrap')
  const emptyCard = el('div', 'hud-card hud-empty')
  const emptyText = el('div', undefined, '等待连接说书人手札...')
  const emptyError = el('div', 'hud-banner error hud-hidden')
  const emptyActions = el('div', 'hud-wrap')
  const btnQuickConnect = el('button', 'hud-btn primary', '连接同机魔典')
  btnQuickConnect.type = 'button'
  const btnQuickSnapshot = el('button', 'hud-btn crystal', '同步魔典快照')
  btnQuickSnapshot.type = 'button'
  if (onQuickConnect) {
    btnQuickConnect.addEventListener('click', () => onQuickConnect())
    emptyActions.appendChild(btnQuickConnect)
  }
  if (onQuickSnapshot) {
    btnQuickSnapshot.addEventListener('click', () => onQuickSnapshot())
    emptyActions.appendChild(btnQuickSnapshot)
  }
  emptyCard.append(emptyText, emptyError, emptyActions)
  emptyWrap.appendChild(emptyCard)

  // 6. Main content area
  const mainArea = el('div', 'hud-main-area hud-hidden')

  // 6a. Guided Console pane (used in left_console AND in right_logs fallback mode)
  const consolePane = el('div', 'hud-console-pane hud-hidden')
  const consoleScroll = el('div', 'hud-console-scroll')

  const queueStrip = el('div', 'hud-queue')
  const anySeatPicker = el('div', 'hud-any-seat-picker hud-hidden')
  anySeatPicker.setAttribute('data-testid', 'hud-any-seat-picker')

  const night1Box = el('div', 'hud-night1-box hud-hidden')
  night1Box.style.display = 'flex'
  night1Box.style.flexDirection = 'column'
  night1Box.style.gap = '5px'
  night1Box.setAttribute('data-testid', 'hud-night1-setup')
  const night1PillsRow = el('div', 'hud-night1-row')
  const night1PreviewCard = el('div', 'hud-card hud-hidden')
  night1PreviewCard.setAttribute('data-testid', 'hud-night1-preview')
  night1Box.append(night1PillsRow, night1PreviewCard)

  const noActiveHint = el(
    'div',
    'hud-card hud-empty hud-hidden',
    '请选择上方一位玩家或点「+ 任意座」开始发令。',
  )

  // Active actor card with persistent inputs
  const activeCard = el('div', 'hud-card hud-active-card hud-hidden')

  const actorHeader = el('div', 'hud-actor-header')
  const actorTitleWrap = el('div', 'hud-actor-title-wrap')
  const actorTitle = el('span', 'hud-actor-title')
  const actorSub = el('span', 'hud-actor-sub hud-hidden')
  const unseatedNote = el(
    'span',
    'hud-unseated-note hud-hidden',
    isLeftConsole ? '未入座' : '未入座 · 可直接「仅写入日志」',
  )
  unseatedNote.setAttribute('data-testid', 'hud-unseated-note')
  actorTitleWrap.append(actorTitle, actorSub)
  if (isLeftConsole) {
    actorTitleWrap.appendChild(unseatedNote)
  }
  const btnReset = el('button', 'hud-btn ghost', '重置')
  btnReset.type = 'button'
  btnReset.addEventListener('click', () => onCommand({ kind: 'reset_actor' }))
  actorHeader.append(actorTitleWrap, btnReset)

  const actionsWrap = el('div', 'hud-wrap hud-actions-wrap hud-hidden')

  const truthBox = el('div', 'hud-truth hud-hidden')
  const truthRow = el('div', 'hud-row')
  const truthText = el('div', 'hud-truth-text')
  const btnApplyTruth = el('button', 'hud-btn crystal', '采纳真相')
  btnApplyTruth.type = 'button'
  btnApplyTruth.addEventListener('click', () => onCommand({ kind: 'apply_truth_prefill' }))
  truthRow.append(truthText, btnApplyTruth)
  const truthInterfWrap = el('div', 'hud-wrap')
  truthBox.append(truthRow, truthInterfWrap)

  const promptSection = el('div', 'hud-hidden')
  promptSection.style.display = 'flex'
  promptSection.style.flexDirection = 'column'
  promptSection.style.gap = '6px'
  const promptHeaderRow = el('div', 'hud-row')
  const promptLabel = el('span', 'hud-section-label', '发送给玩家的询问')
  const promptWaitTag = el('span', 'hud-chip-mark wait hud-hidden', '等待回复中')
  promptHeaderRow.append(promptLabel, promptWaitTag)
  const promptCompactBar = el('div', 'hud-prompt-compact-bar')
  const promptPreviewLine = el('span', 'hud-prompt-preview-line')
  const btnPromptEditToggle = el('button', 'hud-btn ghost', '编辑 ▾')
  btnPromptEditToggle.type = 'button'
  btnPromptEditToggle.setAttribute('data-testid', 'hud-prompt-edit-toggle')
  const promptTextarea = el('textarea', 'hud-textarea hud-prompt-textarea')
  promptTextarea.rows = 2
  promptTextarea.addEventListener('input', () => {
    promptPreviewLine.textContent = promptTextarea.value.replace(/\s+/g, ' ').trim()
    onCommand({ kind: 'set_prompt_text', text: promptTextarea.value })
  })
  const promptBtnRow = el('div', 'hud-row')
  const btnSendPrompt = el('button', 'hud-btn crystal', '发送询问')
  btnSendPrompt.type = 'button'
  btnSendPrompt.addEventListener('click', () => onCommand({ kind: 'send_prompt' }))
  if (isLeftConsole) {
    promptCompactBar.append(
      btnSendPrompt,
      promptPreviewLine,
      promptWaitTag,
      btnPromptEditToggle,
    )
    promptSection.append(promptCompactBar, promptTextarea)
  } else {
    promptBtnRow.appendChild(btnSendPrompt)
    promptSection.append(promptHeaderRow, promptTextarea, promptBtnRow)
  }

  const transcriptBox = el('div', 'hud-transcript hud-hidden')

  const slotsContainer = el('div')
  slotsContainer.style.display = 'flex'
  slotsContainer.style.flexDirection = 'column'
  slotsContainer.style.gap = '6px'

  const declineRow = el('div', 'hud-row hud-hidden')
  const btnDecline = el('button', 'hud-btn ghost', '不选 / 未发动')
  btnDecline.type = 'button'
  declineRow.appendChild(btnDecline)

  const targetsSection = el('div', 'hud-hidden')
  targetsSection.style.display = 'flex'
  targetsSection.style.flexDirection = 'column'
  targetsSection.style.gap = '6px'
  const targetsHead = el('div', 'hud-targets-head')
  const targetsLabel = el('span', 'hud-section-label', '选择目标座位')
  targetsHead.appendChild(targetsLabel)
  const targetsGrid = el('div', 'hud-seats-grid')
  targetsSection.append(targetsHead, targetsGrid)

  const roleSection = el('div', 'hud-hidden')
  roleSection.style.display = 'flex'
  roleSection.style.flexDirection = 'column'
  roleSection.style.gap = '4px'
  const roleLabel = el('span', 'hud-section-label', '选择角色')
  const selectedRolesWrap = el('div', 'hud-wrap hud-hidden')
  const roleSelect = el('select', 'hud-select')
  let activeAllowMultiRoles = false
  roleSelect.addEventListener('change', () => {
    if (activeAllowMultiRoles) {
      if (roleSelect.value) {
        onCommand({ kind: 'toggle_role', roleId: roleSelect.value })
        roleSelect.value = ''
      }
      return
    }
    onCommand({ kind: 'set_role', roleId: roleSelect.value })
  })
  roleSection.append(roleLabel, selectedRolesWrap, roleSelect)

  const yesNoSection = el('div', 'hud-hidden')
  yesNoSection.style.display = 'flex'
  yesNoSection.style.flexDirection = 'column'
  yesNoSection.style.gap = '4px'
  const yesNoLabel = el('span', 'hud-section-label', '得知结果')
  const yesNoRow = el('div', 'hud-wrap')
  const btnYes = el('button', 'hud-btn', '是')
  btnYes.type = 'button'
  btnYes.addEventListener('click', () => onCommand({ kind: 'set_yes_no', value: 'yes' }))
  const btnNo = el('button', 'hud-btn', '否')
  btnNo.type = 'button'
  btnNo.addEventListener('click', () => onCommand({ kind: 'set_yes_no', value: 'no' }))
  yesNoRow.append(btnYes, btnNo)
  yesNoSection.append(yesNoLabel, yesNoRow)

  const numberSection = el('div', 'hud-hidden')
  numberSection.style.display = 'flex'
  numberSection.style.flexDirection = 'column'
  numberSection.style.gap = '4px'
  const numberLabel = el('span', 'hud-section-label', '得知数字')
  const numberChipsWrap = el('div', 'hud-wrap')
  const numberChipButtons: HTMLButtonElement[] = []
  for (let n = 0; n <= 7; n++) {
    const val = String(n)
    const chip = el('button', 'hud-btn', val)
    chip.type = 'button'
    chip.addEventListener('click', () => {
      onCommand({ kind: 'set_number', value: val, suffix: numberSuffixInput.value })
    })
    numberChipButtons.push(chip)
    numberChipsWrap.appendChild(chip)
  }
  const numberInputRow = el('div', 'hud-num-row')
  const numberValueInput = el('input', 'hud-input')
  numberValueInput.type = 'text'
  numberValueInput.inputMode = 'numeric'
  numberValueInput.placeholder = '数字'
  const numberSuffixInput = el('input', 'hud-input')
  numberSuffixInput.type = 'text'
  numberSuffixInput.placeholder = '单位（可选）'
  numberValueInput.addEventListener('input', () => {
    onCommand({
      kind: 'set_number',
      value: numberValueInput.value,
      suffix: numberSuffixInput.value,
    })
  })
  numberSuffixInput.addEventListener('input', () => {
    onCommand({
      kind: 'set_number',
      value: numberValueInput.value,
      suffix: numberSuffixInput.value,
    })
  })
  numberInputRow.append(numberValueInput, numberSuffixInput)
  numberSection.append(numberLabel, numberChipsWrap, numberInputRow)

  const alignSection = el('div', 'hud-hidden')
  alignSection.style.display = 'flex'
  alignSection.style.flexDirection = 'column'
  alignSection.style.gap = '4px'
  const alignLabel = el('span', 'hud-section-label', '阵营')
  const alignRow = el('div', 'hud-wrap')
  const btnGood = el('button', 'hud-btn crystal', '善良')
  btnGood.type = 'button'
  btnGood.addEventListener('click', () => onCommand({ kind: 'set_alignment', value: 'good' }))
  const btnEvil = el('button', 'hud-btn', '邪恶')
  btnEvil.type = 'button'
  btnEvil.addEventListener('click', () => onCommand({ kind: 'set_alignment', value: 'evil' }))
  alignRow.append(btnGood, btnEvil)
  alignSection.append(alignLabel, alignRow)

  const choiceSection = el('div', 'hud-hidden')
  choiceSection.style.display = 'flex'
  choiceSection.style.flexDirection = 'column'
  choiceSection.style.gap = '4px'
  const choiceLabel = el('span', 'hud-section-label', '选择结果')
  const choiceWrap = el('div', 'hud-wrap')
  choiceSection.append(choiceLabel, choiceWrap)

  const freeTextSection = el('div', 'hud-hidden')
  freeTextSection.style.display = 'flex'
  freeTextSection.style.flexDirection = 'column'
  freeTextSection.style.gap = '4px'
  const freeTextLabel = el('span', 'hud-section-label', '自由记录内容')
  const freeTextInput = el('textarea', 'hud-textarea')
  freeTextInput.rows = 2
  freeTextInput.placeholder = '输入本轮行动或告知内容...'
  freeTextInput.addEventListener('input', () => {
    onCommand({ kind: 'set_free_text', text: freeTextInput.value })
  })
  freeTextSection.append(freeTextLabel, freeTextInput)

  slotsContainer.append(
    declineRow,
    targetsSection,
    roleSection,
    yesNoSection,
    numberSection,
    alignSection,
    choiceSection,
    freeTextSection,
  )

  const replySection = el('div')
  replySection.style.display = 'flex'
  replySection.style.flexDirection = 'column'
  replySection.style.gap = '4px'
  const replyHeaderRow = el('div', 'hud-row')
  const replyLabel = el('span', 'hud-section-label', '发送给玩家的魔典私聊')
  const replyHint = el('span', 'hud-reply-hint hud-hidden', '仅写入日志')
  const alsoSendLabel = el('label', 'hud-checkbox')
  const alsoSendCheckbox = el('input')
  alsoSendCheckbox.type = 'checkbox'
  alsoSendCheckbox.addEventListener('change', () => {
    onCommand({ kind: 'toggle_also_send_reply', enabled: alsoSendCheckbox.checked })
  })
  const alsoSendTextNode = document.createTextNode('同步发私聊')
  alsoSendLabel.append(alsoSendCheckbox, alsoSendTextNode)
  if (isLeftConsole) {
    replyHeaderRow.append(alsoSendLabel, replyHint)
  } else {
    replyHeaderRow.append(replyLabel, alsoSendLabel)
  }
  const replyTextarea = el('textarea', 'hud-textarea hud-reply-textarea')
  replyTextarea.rows = 2
  replyTextarea.placeholder = '留空则仅写入日志...'
  replyTextarea.addEventListener('input', () => {
    onCommand({ kind: 'set_reply_text', text: replyTextarea.value })
  })
  replySection.append(replyHeaderRow, replyTextarea)

  const previewLabel = el('span', 'hud-section-label', '手札日志预览')
  const previewBox = el('div', 'hud-preview', '（待补充槽位）')
  const feedbackBanner = el('div', 'hud-banner hud-hidden')

  if (isLeftConsole) {
    activeCard.append(
      actorHeader,
      actionsWrap,
      truthBox,
      promptSection,
      transcriptBox,
      slotsContainer,
      replySection,
      previewLabel,
      previewBox,
      feedbackBanner,
    )
  } else {
    activeCard.append(
      actorHeader,
      unseatedNote,
      actionsWrap,
      truthBox,
      promptSection,
      transcriptBox,
      slotsContainer,
      replySection,
      previewLabel,
      previewBox,
      feedbackBanner,
    )
  }

  consoleScroll.append(queueStrip, anySeatPicker, night1Box, noActiveHint, activeCard)

  // Sticky bottom commit footer
  const commitFooter = el('div', 'hud-commit-footer hud-hidden')
  commitFooter.setAttribute('data-testid', 'hud-commit-footer')
  const btnCommitSend = el('button', 'hud-btn primary', '发送私聊并写入日志')
  btnCommitSend.type = 'button'
  btnCommitSend.setAttribute('data-testid', 'hud-commit-send-btn')
  btnCommitSend.addEventListener('click', () => onCommand({ kind: 'commit', sendChat: true }))
  const btnCommitOnly = el('button', 'hud-btn', '仅写入日志')
  btnCommitOnly.type = 'button'
  btnCommitOnly.setAttribute('data-testid', 'hud-commit-only-btn')
  btnCommitOnly.addEventListener('click', () => onCommand({ kind: 'commit', sendChat: false }))
  const btnNext = el('button', 'hud-btn ghost', '下一位')
  btnNext.type = 'button'
  btnNext.setAttribute('data-testid', 'hud-next-unsettled-btn')
  btnNext.addEventListener('click', () => onCommand({ kind: 'next_unsettled' }))
  commitFooter.append(btnCommitSend, btnCommitOnly, btnNext)

  consolePane.append(consoleScroll, commitFooter)

  // 6b. Collapsible `待确认 (N)` section at top of right_logs (syncReviewItems + passiveChatCards ONLY)
  const pendingSection = el('div', 'hud-pending-section hud-hidden')
  pendingSection.setAttribute('data-testid', 'hud-pending-section')
  const pendingSectionHead = el('button', 'hud-pending-section-head')
  pendingSectionHead.type = 'button'
  pendingSectionHead.setAttribute('data-testid', 'hud-pending-toggle-btn')
  const pendingHeadLabel = el('span', undefined, '▾ 待确认 (0)')
  const pendingHeadHint = el('span', 'hud-section-label', '点击收起')
  pendingSectionHead.append(pendingHeadLabel, pendingHeadHint)
  const pendingSectionBody = el('div', 'hud-pending-section-body')
  const reviewListEl = el('div', 'hud-pending-pane')
  const passiveChatListEl = el('div', 'hud-pending-pane')
  pendingSectionBody.append(reviewListEl, passiveChatListEl)
  pendingSection.append(pendingSectionHead, pendingSectionBody)

  // 6b2. Separate compact default-collapsed `夜序未录 (N) ▸` bar right above live log list
  const missingSection = el('div', 'hud-missing-section hud-hidden')
  missingSection.setAttribute('data-testid', 'hud-missing-bar')
  const missingSectionHead = el('button', 'hud-missing-head collapsed')
  missingSectionHead.type = 'button'
  missingSectionHead.setAttribute('data-testid', 'hud-missing-toggle-btn')
  const missingHeadLabel = el('span', undefined, '夜序未录 (0) ▸')
  missingSectionHead.appendChild(missingHeadLabel)
  const missingSectionBody = el('div', 'hud-missing-body hud-hidden')
  const missingInfoListEl = el('div', 'hud-pending-pane')
  missingSectionBody.appendChild(missingInfoListEl)
  missingSection.append(missingSectionHead, missingSectionBody)

  // 6c. Full-height `实时对局日志 (M)` pane (right_logs, decluttered)
  const liveLogPane = el('div', 'hud-live-log-pane hud-hidden')
  liveLogPane.setAttribute('data-testid', 'hud-live-log-pane')

  const liveLogHead = el('div', 'hud-live-log-head')
  const liveLogTitleWrap = el('div', 'hud-live-log-title-wrap')
  const liveLogTitle = el('span', 'hud-live-log-title', '实时对局日志 (0)')
  liveLogTitleWrap.appendChild(liveLogTitle)
  liveLogHead.appendChild(liveLogTitleWrap)

  // 5-second undo strip
  const undoStrip = el('div', 'hud-undo-strip hud-hidden')
  undoStrip.setAttribute('data-testid', 'hud-undo-strip')
  const undoLabel = el('span', undefined, '已写入最新日志')
  const btnUndoLatest = el('button', 'hud-btn primary', '撤回')
  btnUndoLatest.type = 'button'
  btnUndoLatest.setAttribute('data-testid', 'hud-undo-btn')
  undoStrip.append(undoLabel, btnUndoLatest)

  // Chronological log phases scroller
  const logScroller = el('div', 'hud-log-scroller')
  const logsEmptyCard = el(
    'div',
    'hud-card hud-empty hud-hidden',
    '暂无对局日志，在左侧发令或下方补录后将实时显示。',
  )
  const logPhasesListEl = el('div', 'hud-pending-pane')
  logScroller.append(logsEmptyCard, logPhasesListEl)

  // Compact bottom quick-log composer (seats-only `+快插` tray)
  const composerBar = el('div', 'hud-composer-bar')
  const quickTray = el('div', 'hud-quick-tray hud-hidden')
  quickTray.setAttribute('data-testid', 'hud-quick-insert-tray')
  const seatQuickInsertRow = el('div', 'hud-seat-quick-insert')
  seatQuickInsertRow.setAttribute('data-testid', 'hud-seat-quick-insert')
  quickTray.appendChild(seatQuickInsertRow)

  const composerRow = el('div', 'hud-log-composer')
  const logPhaseSelect = el('select', 'hud-select hud-phase-select')
  logPhaseSelect.setAttribute('data-testid', 'hud-log-phase-select')
  const freeLogInput = el('input', 'hud-input')
  freeLogInput.type = 'text'
  freeLogInput.placeholder = '补录自由日志，Enter 写入'
  freeLogInput.setAttribute('data-testid', 'hud-free-log-input')
  const btnQuickTrayToggle = el('button', 'hud-btn ghost', '+快插')
  btnQuickTrayToggle.type = 'button'
  btnQuickTrayToggle.setAttribute('data-testid', 'hud-quick-insert-toggle')
  const btnAddFreeLog = el('button', 'hud-btn primary', '写入')
  btnAddFreeLog.type = 'button'
  btnAddFreeLog.setAttribute('data-testid', 'hud-free-log-submit')

  const submitFreeLog = () => {
    const trimmed = freeLogInput.value.trim()
    if (!trimmed) return
    const targetPhaseId = logPhaseSelect.value || undefined
    onCommand({
      kind: 'add_free_log',
      text: trimmed,
      ...(targetPhaseId ? { phaseId: targetPhaseId } : {}),
    })
    freeLogInput.value = ''
  }
  btnAddFreeLog.addEventListener('click', submitFreeLog)
  freeLogInput.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      submitFreeLog()
    }
  })
  composerRow.append(logPhaseSelect, freeLogInput, btnQuickTrayToggle, btnAddFreeLog)
  composerBar.append(quickTray, composerRow)

  liveLogPane.append(
    liveLogHead,
    undoStrip,
    logScroller,
    composerBar,
  )

  mainArea.append(pendingSection, missingSection, consolePane, liveLogPane)
  shell.append(
    phaseBar,
    fallbackBar,
    scriptBanner,
    inlineAlert,
    emptyWrap,
    mainArea,
  )
  root.appendChild(shell)

  // Internal UI state
  let lastActorActionKey = ''
  let lastRolesSignature = ''
  let lastPhasesSelectSignature = ''
  let currentDeclined = false
  let lastConnectedState: GuidedHudSyncState | null = null
  let lastMeta: HudConnectionMeta | undefined
  let rightFallbackView: 'logs' | 'console' = 'logs'
  let pendingSectionCollapsed = false
  let missingSectionExpanded = false
  let anySeatPickerOpen = false
  let activeNight1Kind: HudNight1SetupAction['kind'] | null = null
  let quickTrayOpen = false
  let promptEditExpanded = false
  let confirmDeleteEventId: string | null = null
  let confirmDeleteTimer: number | null = null
  let editingEventId: string | null = null
  let editingDraftText = ''
  const manualPhaseCollapse = new Map<string, boolean>()
  let hydratedMatchId: string | null = null
  let seenEventIds = new Set<string>()
  let highlightedEventId: string | null = null
  let undoEventId: string | null = null
  let undoTimer: number | null = null

  function clearConfirmDelete(): void {
    confirmDeleteEventId = null
    if (confirmDeleteTimer !== null) {
      window.clearTimeout(confirmDeleteTimer)
      confirmDeleteTimer = null
    }
  }

  function clearUndoState(): void {
    highlightedEventId = null
    undoEventId = null
    if (undoTimer !== null) {
      window.clearTimeout(undoTimer)
      undoTimer = null
    }
    undoStrip.classList.add('hud-hidden')
  }

  function insertMentionIntoFreeLog(mentionText: string): void {
    const val = freeLogInput.value
    const start =
      typeof freeLogInput.selectionStart === 'number'
        ? freeLogInput.selectionStart
        : val.length
    const end =
      typeof freeLogInput.selectionEnd === 'number' ? freeLogInput.selectionEnd : val.length
    const nextVal = `${val.slice(0, start)}${mentionText}${val.slice(end)}`
    freeLogInput.value = nextVal
    freeLogInput.focus()
    const nextCursor = start + mentionText.length
    try {
      freeLogInput.setSelectionRange(nextCursor, nextCursor)
    } catch {
      // Ignore selection errors
    }
  }

  function applyVisibility(): void {
    if (btnNavSwitch) {
      const onFolio = lastMeta?.activeTabKind === 'folio'
      btnNavSwitch.textContent = onFolio ? '回魔典页 ↩' : '去手札页 ↗'
    }

    const isConnected = Boolean(lastConnectedState && lastConnectedState.connected)
    btnAdvancePhase.classList.toggle('hud-hidden', !isConnected || !isLeftConsole)
    modeSeg.classList.toggle('hud-hidden', !isConnected || !isRightLogs)
    emptyWrap.classList.toggle('hud-hidden', isConnected)
    mainArea.classList.toggle('hud-hidden', !isConnected)

    if (!isConnected) {
      fallbackBar.classList.add('hud-hidden')
      scriptBanner.classList.add('hud-hidden')
      inlineAlert.classList.add('hud-hidden')
      return
    }

    const state = lastConnectedState!
    const reviewItems = state.syncReviewItems ?? []
    const chatCards = state.passiveChatCards ?? []
    const missingItems = state.missingNightInfoItems ?? []
    const totalPending = reviewItems.length + chatCards.length

    if (isLeftConsole) {
      fallbackBar.classList.add('hud-hidden')
      scriptBanner.classList.add('hud-hidden')
      inlineAlert.classList.toggle('hud-hidden', reviewItems.length === 0)
      pendingSection.classList.add('hud-hidden')
      missingSection.classList.add('hud-hidden')
      liveLogPane.classList.add('hud-hidden')
      consolePane.classList.remove('hud-hidden')
      commitFooter.classList.toggle('hud-hidden', !state.active)
      return
    }

    // right_logs layout
    inlineAlert.classList.add('hud-hidden')

    const leftCollapsed = Boolean(lastMeta?.leftDockCollapsed)
    const onGrimoire = lastMeta?.activeTabKind === 'grimoire'
    const showFallbackBar =
      leftCollapsed ||
      (lastMeta?.activeTabKind !== undefined && !onGrimoire)

    if (!showFallbackBar) {
      rightFallbackView = 'logs'
    }

    fallbackBar.classList.toggle('hud-hidden', !showFallbackBar)
    btnExpandLeftDock.classList.toggle('hud-hidden', !leftCollapsed || !onToggleLeftDock)
    btnFallbackConsole.classList.toggle('active', rightFallbackView === 'console')
    btnFallbackLogs.classList.toggle('active', rightFallbackView === 'logs')

    const showScriptBanner = Boolean(state.unsavedScriptName)
    scriptBanner.classList.toggle('hud-hidden', !showScriptBanner)
    if (showScriptBanner) {
      scriptBannerText.textContent = `自制剧本「${state.unsavedScriptName}」未入库`
      scriptBannerText.title = `自制剧本「${state.unsavedScriptName}」未入库`
    }

    const showFallbackConsole = showFallbackBar && rightFallbackView === 'console'
    consolePane.classList.toggle('hud-hidden', !showFallbackConsole)
    commitFooter.classList.toggle('hud-hidden', !showFallbackConsole || !state.active)

    // Auto-open top 待确认 block ONLY when real syncReviewItems or passiveChatCards exist
    const showPendingTop = !showFallbackConsole && totalPending > 0
    pendingSection.classList.toggle('hud-hidden', !showPendingTop)
    if (showPendingTop) {
      pendingHeadLabel.textContent = `${pendingSectionCollapsed ? '▸' : '▾'} 待确认 (${totalPending})`
      pendingHeadHint.textContent = pendingSectionCollapsed ? '点击展开' : '点击收起'
      pendingSectionHead.classList.toggle('collapsed', pendingSectionCollapsed)
      pendingSectionBody.classList.toggle('hud-hidden', pendingSectionCollapsed)
    }

    // Separate default-collapsed 1-line 夜序未录 (N) ▸ bar right above live log pane
    const showMissingBar = !showFallbackConsole && missingItems.length > 0
    missingSection.classList.toggle('hud-hidden', !showMissingBar)
    if (showMissingBar) {
      missingHeadLabel.textContent = `夜序未录 (${missingItems.length}) ${missingSectionExpanded ? '▾' : '▸'}`
      missingSectionHead.classList.toggle('collapsed', !missingSectionExpanded)
      missingSectionBody.classList.toggle('hud-hidden', !missingSectionExpanded)
    }

    liveLogPane.classList.toggle('hud-hidden', showFallbackConsole)
    undoStrip.classList.toggle('hud-hidden', !undoEventId)
    quickTray.classList.toggle('hud-hidden', !quickTrayOpen)
    btnQuickTrayToggle.classList.toggle('selected', quickTrayOpen)
  }

  // Wire controls
  btnNavSwitch?.addEventListener('click', () => {
    if (lastMeta?.activeTabKind === 'folio') {
      onOpenGrimoireTab?.()
    } else {
      onOpenFolioTab?.('log')
    }
  })

  btnFallbackConsole.addEventListener('click', () => {
    rightFallbackView = 'console'
    applyVisibility()
  })

  btnFallbackLogs.addEventListener('click', () => {
    rightFallbackView = 'logs'
    applyVisibility()
  })

  pendingSectionHead.addEventListener('click', () => {
    pendingSectionCollapsed = !pendingSectionCollapsed
    applyVisibility()
  })

  missingSectionHead.addEventListener('click', () => {
    missingSectionExpanded = !missingSectionExpanded
    applyVisibility()
  })

  btnQuickTrayToggle.addEventListener('click', () => {
    quickTrayOpen = !quickTrayOpen
    applyVisibility()
  })

  btnUndoLatest.addEventListener('click', () => {
    const targetId = undoEventId
    if (!targetId) return
    clearUndoState()
    onCommand({ kind: 'delete_log', eventId: targetId })
    applyVisibility()
  })

  btnDecline.addEventListener('click', () => {
    onCommand({ kind: 'toggle_declined', declined: !currentDeclined })
  })

  btnPromptEditToggle.addEventListener('click', () => {
    promptEditExpanded = !promptEditExpanded
    promptTextarea.classList.toggle('hud-hidden', !promptEditExpanded)
    btnPromptEditToggle.textContent = promptEditExpanded ? '收起 ▴' : '编辑 ▾'
  })

  // Alt+Enter hotkey inside console pane
  consolePane.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.altKey && e.key === 'Enter' && !e.isComposing) {
      const state = lastConnectedState
      const active = state?.active
      if (!state || !active || !active.canCommit) return
      e.preventDefault()
      const canSendChat =
        active.isSeated !== false &&
        active.alsoSendReply &&
        state.directConnected &&
        active.playerReplyText.trim().length > 0
      onCommand({ kind: 'commit', sendChat: canSendChat })
    }
  })

  function buildReviewCard(item: HudSyncReviewItem): HTMLDivElement {
    const card = el('div', 'hud-card')
    card.appendChild(el('div', 'hud-review-title', item.title))
    if (item.detail) {
      card.appendChild(el('div', 'hud-review-detail', item.detail))
    }
    const actionsRow = el('div', 'hud-review-actions')
    for (const act of item.actions) {
      const cls =
        act.tone === 'primary'
          ? 'hud-btn primary'
          : act.tone === 'secondary'
            ? 'hud-btn crystal'
            : 'hud-btn ghost'
      const btn = el('button', cls, act.label)
      btn.type = 'button'
      btn.addEventListener('click', () =>
        onCommand({ kind: 'resolve_sync_review', itemId: item.id, action: act.id }),
      )
      actionsRow.appendChild(btn)
    }
    card.appendChild(actionsRow)
    return card
  }

  function buildPassiveChatCard(chat: HudPassiveChatCard): HTMLDivElement {
    const card = el('div', 'hud-card')
    const seatPrefix =
      typeof chat.seatNumber === 'number' && chat.seatNumber > 0
        ? `${chat.seatNumber}号 `
        : ''
    const roleSuffix = chat.roleName ? ` · ${chat.roleName}` : ''
    card.appendChild(
      el('div', 'hud-review-title', `${seatPrefix}${chat.playerName}${roleSuffix}`),
    )
    card.appendChild(el('div', 'hud-preview', chat.suggestedText))
    const actionsRow = el('div', 'hud-review-actions')
    const btnCommit = el('button', 'hud-btn primary', '写入日志')
    btnCommit.type = 'button'
    btnCommit.addEventListener('click', () =>
      onCommand({ kind: 'commit_passive_chat', cardId: chat.id }),
    )
    const btnDismiss = el('button', 'hud-btn ghost', '忽略')
    btnDismiss.type = 'button'
    btnDismiss.addEventListener('click', () =>
      onCommand({ kind: 'dismiss_passive_chat', cardId: chat.id }),
    )
    actionsRow.append(btnCommit, btnDismiss)
    card.appendChild(actionsRow)
    return card
  }

  function buildMissingInfoCard(item: HudMissingInfoItem): HTMLDivElement {
    const card = el('div', 'hud-card')
    card.appendChild(
      el(
        'div',
        'hud-review-title',
        `夜序漏录：${item.seatIndex + 1}号 ${item.playerName} · ${item.roleName}`,
      ),
    )
    if (item.truthSummary) {
      card.appendChild(el('div', 'hud-review-detail', item.truthSummary))
    }
    card.appendChild(el('div', 'hud-preview', item.suggestedText))
    const actionsRow = el('div', 'hud-review-actions')
    const btnCommit = el('button', 'hud-btn primary', '一键补录')
    btnCommit.type = 'button'
    btnCommit.addEventListener('click', () =>
      onCommand({ kind: 'commit_missing_info', cardId: item.id }),
    )
    actionsRow.appendChild(btnCommit)
    card.appendChild(actionsRow)
    return card
  }

  function renderInlineAlertStrip(reviewItems: readonly HudSyncReviewItem[]): void {
    const top = reviewItems[0]
    if (!top) return
    inlineAlertTitle.textContent = top.title
    inlineAlertTitle.title = top.detail ? `${top.title}：${top.detail}` : top.title
    inlineAlertActions.replaceChildren()
    for (const act of top.actions) {
      const cls =
        act.tone === 'primary'
          ? 'hud-btn primary'
          : act.tone === 'secondary'
            ? 'hud-btn crystal'
            : 'hud-btn ghost'
      const btn = el('button', cls, act.label)
      btn.type = 'button'
      btn.addEventListener('click', () =>
        onCommand({ kind: 'resolve_sync_review', itemId: top.id, action: act.id }),
      )
      inlineAlertActions.appendChild(btn)
    }
  }

  function renderNight1Setup(state: GuidedHudSyncState): void {
    const actions = state.night1Setup ?? []
    if (actions.length === 0) {
      night1Box.classList.add('hud-hidden')
      activeNight1Kind = null
      return
    }
    night1Box.classList.remove('hud-hidden')
    if (activeNight1Kind && !actions.some((a) => a.kind === activeNight1Kind)) {
      activeNight1Kind = null
    }

    night1PillsRow.replaceChildren()
    for (const action of actions) {
      const isActive = activeNight1Kind === action.kind
      const label = action.alreadyLogged ? `${action.label} ✓` : action.label
      const pill = el(
        'button',
        `hud-night1-pill${action.alreadyLogged ? ' logged' : ''}${isActive ? ' active' : ''}`,
        label,
      )
      pill.type = 'button'
      pill.setAttribute('data-testid', `hud-night1-pill-${action.kind}`)
      pill.addEventListener('click', () => {
        activeNight1Kind = activeNight1Kind === action.kind ? null : action.kind
        renderNight1Setup(state)
      })
      night1PillsRow.appendChild(pill)
    }

    const selected = activeNight1Kind
      ? actions.find((a) => a.kind === activeNight1Kind)
      : undefined
    if (!selected) {
      night1PreviewCard.classList.add('hud-hidden')
      return
    }

    night1PreviewCard.classList.remove('hud-hidden')
    night1PreviewCard.replaceChildren()

    const headRow = el('div', 'hud-row')
    headRow.appendChild(el('span', 'hud-review-title', selected.label))
    const closeBtn = el('button', 'hud-btn ghost', '收起')
    closeBtn.type = 'button'
    closeBtn.addEventListener('click', () => {
      activeNight1Kind = null
      renderNight1Setup(state)
    })
    headRow.appendChild(closeBtn)
    night1PreviewCard.appendChild(headRow)

    if (selected.warning) {
      night1PreviewCard.appendChild(el('div', 'hud-truth-warn', `⚠ ${selected.warning}`))
    }

    if (selected.recipients.length > 0) {
      const recNames = selected.recipients
        .map((r) => `${r.seatIndex + 1}号${r.playerName}${r.isSeated ? '' : '(空)'}`)
        .join('、')
      night1PreviewCard.appendChild(
        el('div', 'hud-review-detail', `发送对象：${recNames}`),
      )
    }

    if (selected.chatText) {
      night1PreviewCard.appendChild(el('div', 'hud-preview', selected.chatText))
    } else if (selected.logPreviewText) {
      night1PreviewCard.appendChild(el('div', 'hud-preview', selected.logPreviewText))
    }

    const hasSeatedRecipient = selected.recipients.some((r) => r.isSeated)
    const canSendChat =
      state.directConnected &&
      selected.chatText.trim().length > 0 &&
      hasSeatedRecipient

    const btnsRow = el('div', 'hud-review-actions')
    if (selected.recipients.length > 0) {
      const btnSendAndLog = el('button', 'hud-btn primary', '发私聊并写入')
      btnSendAndLog.type = 'button'
      btnSendAndLog.disabled = !canSendChat
      btnSendAndLog.setAttribute('data-testid', `hud-night1-send-${selected.kind}`)
      btnSendAndLog.addEventListener('click', () =>
        onCommand({
          kind: 'send_night1_setup',
          setupKind: selected.kind,
          sendChat: true,
        }),
      )
      btnsRow.appendChild(btnSendAndLog)
    }

    const btnLogOnly = el(
      'button',
      canSendChat ? 'hud-btn' : 'hud-btn primary',
      '仅写入日志',
    )
    btnLogOnly.type = 'button'
    btnLogOnly.setAttribute('data-testid', `hud-night1-log-${selected.kind}`)
    btnLogOnly.addEventListener('click', () =>
      onCommand({
        kind: 'send_night1_setup',
        setupKind: selected.kind,
        sendChat: false,
      }),
    )
    btnsRow.appendChild(btnLogOnly)
    night1PreviewCard.appendChild(btnsRow)
  }

  function renderPendingLists(
    reviewItems: readonly HudSyncReviewItem[],
    chatCards: readonly HudPassiveChatCard[],
    missingItems: readonly HudMissingInfoItem[],
  ): void {
    reviewListEl.replaceChildren()
    passiveChatListEl.replaceChildren()
    missingInfoListEl.replaceChildren()

    reviewListEl.classList.toggle('hud-hidden', reviewItems.length === 0)
    passiveChatListEl.classList.toggle('hud-hidden', chatCards.length === 0)
    missingInfoListEl.classList.toggle('hud-hidden', missingItems.length === 0)

    for (const item of reviewItems) {
      reviewListEl.appendChild(buildReviewCard(item))
    }
    for (const chat of chatCards) {
      passiveChatListEl.appendChild(buildPassiveChatCard(chat))
    }
    for (const item of missingItems) {
      missingInfoListEl.appendChild(buildMissingInfoCard(item))
    }
  }

  function renderLiveLogPane(
    state: GuidedHudSyncState,
    phases: readonly HudLogPhaseGroup[],
  ): void {
    const totalLogs =
      typeof state.totalLogCount === 'number'
        ? state.totalLogCount
        : phases.reduce((acc, g) => acc + g.entries.length, 0)

    liveLogTitle.textContent = `实时对局日志 (${totalLogs})`

    const allPhases = state.allPhases ?? []
    const phasesSig = allPhases.map((p) => `${p.id}:${p.label}`).join('|')
    if (phasesSig !== lastPhasesSelectSignature) {
      const prevSelected = logPhaseSelect.value
      lastPhasesSelectSignature = phasesSig
      logPhaseSelect.replaceChildren()
      const currentOpt = el('option', undefined, '当前')
      currentOpt.value = ''
      logPhaseSelect.appendChild(currentOpt)
      for (const p of allPhases) {
        const opt = el('option', undefined, p.label)
        opt.value = p.id
        logPhaseSelect.appendChild(opt)
      }
      if (prevSelected && allPhases.some((p) => p.id === prevSelected)) {
        logPhaseSelect.value = prevSelected
      } else {
        logPhaseSelect.value = ''
      }
    }

    seatQuickInsertRow.replaceChildren()
    for (const seat of state.seats) {
      const chip = el('button', 'hud-quick-seat-chip')
      chip.type = 'button'
      chip.appendChild(document.createTextNode(`${seat.seatIndex + 1} ${seat.name}`))
      appendStatusBadges(chip, seat.statuses)
      chip.addEventListener('click', () => {
        insertMentionIntoFreeLog(`@${seat.seatIndex + 1}号${seat.name} `)
      })
      seatQuickInsertRow.appendChild(chip)
    }

    // Preserve active inline log edit input across renders
    const focused = getFocusedElement(root)
    const isEditingInputFocused =
      editingEventId !== null &&
      focused instanceof HTMLInputElement &&
      focused.dataset.editingEventId === editingEventId
    if (isEditingInputFocused) {
      return
    }

    logPhasesListEl.replaceChildren()
    logsEmptyCard.classList.toggle('hud-hidden', totalLogs > 0)
    logPhasesListEl.classList.toggle('hud-hidden', phases.length === 0)

    const lastPhaseIdx = phases.length - 1
    for (let idx = 0; idx < phases.length; idx++) {
      const group = phases[idx]!
      const isLatestPhase = idx === lastPhaseIdx
      const manual = manualPhaseCollapse.get(group.phaseId)
      const isCollapsed = manual !== undefined ? manual : !isLatestPhase

      const card = el('div', 'hud-card')
      const head = el(
        'button',
        `hud-log-phase-head${group.kind === 'night' ? ' night' : ''}${isCollapsed ? ' collapsed' : ''}`,
      )
      head.type = 'button'
      head.appendChild(
        el(
          'span',
          undefined,
          `${isCollapsed ? '▸' : '▾'} ${group.label} · ${group.entries.length} 条`,
        ),
      )
      head.addEventListener('click', () => {
        manualPhaseCollapse.set(group.phaseId, !isCollapsed)
        if (lastConnectedState) {
          renderLiveLogPane(
            lastConnectedState,
            lastConnectedState.logPhases ?? [],
          )
        }
      })
      card.appendChild(head)

      if (!isCollapsed) {
        if (group.entries.length === 0) {
          card.appendChild(el('div', 'hud-review-detail', '本阶段暂无记录'))
        } else {
          const list = el('div', 'hud-log-list')
          for (const entry of group.entries) {
            const isNew = highlightedEventId !== null && entry.id === highlightedEventId
            const row = el('div', `hud-log-row${isNew ? ' hud-log-row-new' : ''}`)
            if (isNew) {
              row.setAttribute('data-testid', 'hud-log-row-new')
            }

            if (editingEventId === entry.id) {
              const editWrap = el('div', 'hud-log-edit-wrap')
              const editInput = el('input', 'hud-input')
              editInput.type = 'text'
              editInput.value = editingDraftText
              editInput.dataset.editingEventId = entry.id
              editInput.setAttribute('data-testid', 'hud-log-edit-input')
              editInput.addEventListener('input', () => {
                editingDraftText = editInput.value
              })
              const saveEdit = () => {
                const trimmed = editInput.value.trim()
                if (!trimmed) return
                editingEventId = null
                editingDraftText = ''
                onCommand({ kind: 'edit_log', eventId: entry.id, text: trimmed })
              }
              const cancelEdit = () => {
                editingEventId = null
                editingDraftText = ''
                if (lastConnectedState) {
                  renderLiveLogPane(
                    lastConnectedState,
                    lastConnectedState.logPhases ?? [],
                  )
                }
              }
              editInput.addEventListener('keydown', (e: KeyboardEvent) => {
                if (e.key === 'Enter' && !e.isComposing) {
                  e.preventDefault()
                  saveEdit()
                } else if (e.key === 'Escape') {
                  e.preventDefault()
                  cancelEdit()
                }
              })
              const btnSave = el('button', 'hud-btn primary', '保存')
              btnSave.type = 'button'
              btnSave.setAttribute('data-testid', 'hud-log-edit-save')
              btnSave.addEventListener('click', saveEdit)
              const btnCancel = el('button', 'hud-btn ghost', '取消')
              btnCancel.type = 'button'
              btnCancel.addEventListener('click', cancelEdit)
              editWrap.append(editInput, btnSave, btnCancel)
              row.appendChild(editWrap)
              window.requestAnimationFrame(() => editInput.focus())
            } else {
              row.appendChild(el('span', 'hud-log-text', entry.text))

              const rowActions = el('div', 'hud-log-row-actions')
              const editBtn = el('button', 'hud-log-mini-btn', '编辑')
              editBtn.type = 'button'
              editBtn.setAttribute('data-testid', 'hud-log-edit-btn')
              editBtn.addEventListener('click', () => {
                clearConfirmDelete()
                editingEventId = entry.id
                editingDraftText = entry.text
                if (lastConnectedState) {
                  renderLiveLogPane(
                    lastConnectedState,
                    lastConnectedState.logPhases ?? [],
                  )
                }
              })

              const isConfirming = confirmDeleteEventId === entry.id
              const delBtn = el(
                'button',
                `hud-log-del${isConfirming ? ' confirm' : ''}`,
                isConfirming ? '确认删?' : '删除',
              )
              delBtn.type = 'button'
              delBtn.addEventListener('click', () => {
                if (confirmDeleteEventId === entry.id) {
                  clearConfirmDelete()
                  onCommand({ kind: 'delete_log', eventId: entry.id })
                  return
                }
                clearConfirmDelete()
                confirmDeleteEventId = entry.id
                confirmDeleteTimer = window.setTimeout(() => {
                  clearConfirmDelete()
                  if (lastConnectedState) {
                    renderLiveLogPane(
                      lastConnectedState,
                      lastConnectedState.logPhases ?? [],
                    )
                  }
                }, 3000)
                if (lastConnectedState) {
                  renderLiveLogPane(
                    lastConnectedState,
                    lastConnectedState.logPhases ?? [],
                  )
                }
              })
              rowActions.append(editBtn, delBtn)
              row.appendChild(rowActions)
            }

            list.appendChild(row)
          }
          card.appendChild(list)
        }
      }

      logPhasesListEl.appendChild(card)
    }
  }

  function renderActiveDraft(state: GuidedHudSyncState, active: GuidedHudActiveDraft): void {
    const actorActionKey = `${active.playerId}::${active.actionId}`
    const actorChanged = actorActionKey !== lastActorActionKey
    if (actorChanged) {
      promptEditExpanded = false
    }
    lastActorActionKey = actorActionKey
    currentDeclined = active.declined
    const isUnseated = active.isSeated === false

    actorTitle.textContent = `${active.seatIndex + 1}号 ${active.playerName} · ${active.roleName}`
    if (active.trueRoleName && active.trueRoleName !== active.roleName) {
      actorSub.textContent = `实际：${active.trueRoleName}`
      actorSub.classList.remove('hud-hidden')
    } else {
      actorSub.classList.add('hud-hidden')
    }

    unseatedNote.classList.toggle('hud-hidden', !isUnseated)

    if (active.actions.length > 1) {
      actionsWrap.classList.remove('hud-hidden')
      actionsWrap.replaceChildren()
      for (const act of active.actions) {
        const b = el('button', `hud-btn${act.id === active.actionId ? ' selected' : ''}`, act.label)
        b.type = 'button'
        b.addEventListener('click', () => onCommand({ kind: 'select_action', actionId: act.id }))
        actionsWrap.appendChild(b)
      }
    } else {
      actionsWrap.classList.add('hud-hidden')
    }

    const hasTruth = Boolean(active.truthSummary) || Boolean(active.truthInterference?.length)
    truthBox.classList.toggle('hud-hidden', !hasTruth)
    if (hasTruth) {
      const impaired = Boolean(active.truthInterference && active.truthInterference.length > 0)
      truthBox.classList.toggle('impaired', impaired)
      truthText.textContent = active.truthSummary || ''
      btnApplyTruth.textContent = active.truthPrefillLabel || '采纳真相'
      btnApplyTruth.classList.toggle('hud-hidden', !active.truthPrefillLabel)
      truthInterfWrap.replaceChildren()
      for (const warn of active.truthInterference ?? []) {
        truthInterfWrap.appendChild(el('span', 'hud-truth-warn', `⚠ ${warn}`))
      }
    }

    const hasPromptText = active.promptText.trim().length > 0
    const canPromptBeSent =
      active.promptRecipientSeated !== undefined
        ? active.promptRecipientSeated
        : !isUnseated
    const actionNeedsPlayerPrompt =
      hasPromptText &&
      (active.archetype === 'bidirectional_qa' ||
        active.archetype === 'player_choose' ||
        active.archetype === 'custom_template')
    const showPrompt = isLeftConsole
      ? actionNeedsPlayerPrompt && canPromptBeSent
      : hasPromptText &&
        (active.archetype === 'bidirectional_qa' ||
          active.archetype === 'player_choose' ||
          true)
    promptSection.classList.toggle('hud-hidden', !showPrompt)
    if (showPrompt) {
      syncTextInput(promptTextarea, active.promptText, actorChanged, root)
      const compactPrompt = active.promptText.replace(/\s+/g, ' ').trim()
      promptLabel.textContent = active.promptRecipientLabel
        ? `发送给 ${active.promptRecipientLabel} 的询问`
        : '发送给玩家的询问'
      promptPreviewLine.textContent = active.promptRecipientLabel
        ? `→ ${active.promptRecipientLabel} · ${compactPrompt}`
        : compactPrompt
      promptPreviewLine.title = active.promptRecipientLabel
        ? `发送给 ${active.promptRecipientLabel}：${active.promptText}`
        : active.promptText
      promptWaitTag.classList.toggle('hud-hidden', !(active.promptSent && active.waitingForReply))
      btnSendPrompt.textContent = active.promptSent ? '重发询问' : '发送询问'
      btnSendPrompt.disabled = !canPromptBeSent || !state.directConnected || !hasPromptText
      if (isLeftConsole) {
        promptTextarea.classList.toggle('hud-hidden', !promptEditExpanded)
        btnPromptEditToggle.textContent = promptEditExpanded ? '收起 ▴' : '编辑 ▾'
      } else {
        promptTextarea.classList.remove('hud-hidden')
      }
    } else {
      syncTextInput(promptTextarea, active.promptText, actorChanged, root)
    }

    if (active.transcript.length > 0) {
      transcriptBox.classList.remove('hud-hidden')
      transcriptBox.replaceChildren()
      for (const turn of active.transcript) {
        const bubble = el(
          'div',
          `hud-bubble${turn.direction === 'st_to_player' ? ' st' : ''}`,
        )
        const meta = el('span', 'hud-bubble-meta', `${turn.senderName}:`)
        const msg = document.createTextNode(turn.text)
        bubble.append(meta, msg)
        if (turn.parsedNote) {
          bubble.appendChild(el('span', 'hud-bubble-note', `[${turn.parsedNote}]`))
        }
        transcriptBox.appendChild(bubble)
      }
      transcriptBox.scrollTop = transcriptBox.scrollHeight
    } else {
      transcriptBox.classList.add('hud-hidden')
    }

    const canDecline =
      active.expectPlayerCount > 0 ||
      active.archetype === 'player_choose' ||
      active.archetype === 'bidirectional_qa'
    const inlineDeclineInTargets =
      isLeftConsole && active.expectPlayerCount > 0 && canDecline
    if (inlineDeclineInTargets) {
      if (btnDecline.parentElement !== targetsHead) {
        targetsHead.appendChild(btnDecline)
      }
      declineRow.classList.add('hud-hidden')
    } else {
      if (btnDecline.parentElement !== declineRow) {
        declineRow.appendChild(btnDecline)
      }
      declineRow.classList.toggle('hud-hidden', !canDecline)
    }
    btnDecline.classList.toggle('selected', active.declined)
    btnDecline.textContent = active.declined ? '已勾选：不选 / 未发动' : '不选 / 未发动'

    const showTargets = active.expectPlayerCount > 0 && (!active.declined || inlineDeclineInTargets)
    targetsSection.classList.toggle('hud-hidden', !showTargets)
    if (showTargets) {
      targetsGrid.classList.toggle('hud-hidden', active.declined)
      targetsLabel.textContent = active.allowMultiTargets
        ? `选择目标座位（已选 ${active.selectedTargetIds.length} 人）`
        : `选择目标座位（已选 ${active.selectedTargetIds.length}/${active.expectPlayerCount}）`
      const selectedSet = new Set(active.selectedTargetIds)
      targetsGrid.replaceChildren()
      for (const seat of state.seats) {
        const isSel = selectedSet.has(seat.id)
        const seatBtn = el(
          'button',
          `hud-seat-btn${isSel ? ' selected' : ''}${seat.isDead ? ' dead' : ''}`,
        )
        seatBtn.type = 'button'
        seatBtn.title = seat.roleName ? `${seat.name} (${seat.roleName})` : seat.name
        if (seat.isSeated === true) {
          seatBtn.appendChild(el('span', 'hud-occ-dot'))
        }
        seatBtn.appendChild(el('span', 'hud-seat-btn-text', `${seat.seatIndex + 1} ${seat.name}`))
        appendStatusBadges(seatBtn, seat.statuses)
        if (seat.isSeated === false) {
          seatBtn.appendChild(el('span', 'hud-occ-empty', '空'))
        }
        seatBtn.addEventListener('click', () =>
          onCommand({ kind: 'toggle_target', playerId: seat.id }),
        )
        targetsGrid.appendChild(seatBtn)
      }
    }

    const showRole = active.needsRole && !active.declined
    activeAllowMultiRoles = Boolean(active.allowMultiRoles)
    roleSection.classList.toggle('hud-hidden', !showRole)
    if (showRole) {
      const rolesSig =
        (activeAllowMultiRoles ? 'M:' : 'S:') +
        state.roles.map((r) => `${r.id}:${r.name}`).join('|')
      if (rolesSig !== lastRolesSignature) {
        lastRolesSignature = rolesSig
        roleSelect.replaceChildren()
        const emptyOpt = el(
          'option',
          undefined,
          activeAllowMultiRoles ? '— 添加角色 —' : '— 请选择角色 —',
        )
        emptyOpt.value = ''
        roleSelect.appendChild(emptyOpt)
        for (const r of state.roles) {
          const opt = el('option', undefined, r.name)
          opt.value = r.id
          roleSelect.appendChild(opt)
        }
      }
      if (activeAllowMultiRoles) {
        const pickedIds =
          active.selectedRoleIds && active.selectedRoleIds.length > 0
            ? active.selectedRoleIds
            : active.selectedRoleId
              ? [active.selectedRoleId]
              : []
        selectedRolesWrap.classList.toggle('hud-hidden', pickedIds.length === 0)
        selectedRolesWrap.replaceChildren()
        for (const rid of pickedIds) {
          const rObj = state.roles.find((r) => r.id === rid)
          const chip = el('button', 'hud-btn selected', `${rObj?.name ?? rid} ×`)
          chip.type = 'button'
          chip.addEventListener('click', () =>
            onCommand({ kind: 'toggle_role', roleId: rid }),
          )
          selectedRolesWrap.appendChild(chip)
        }
        roleSelect.value = ''
      } else {
        selectedRolesWrap.classList.add('hud-hidden')
        if (getFocusedElement(root) !== roleSelect || actorChanged) {
          roleSelect.value = active.selectedRoleId
        }
      }
    }

    const showYesNo = active.needsYesNo && !active.declined
    yesNoSection.classList.toggle('hud-hidden', !showYesNo)
    if (showYesNo) {
      btnYes.classList.toggle('selected', active.yesNo === 'yes')
      btnNo.classList.toggle('selected', active.yesNo === 'no')
    }

    const showNumber = active.needsNumber && !active.declined
    numberSection.classList.toggle('hud-hidden', !showNumber)
    if (showNumber) {
      for (let i = 0; i < numberChipButtons.length; i++) {
        numberChipButtons[i]!.classList.toggle('selected', active.numberValue === String(i))
      }
      syncTextInput(numberValueInput, active.numberValue, actorChanged, root)
      syncTextInput(numberSuffixInput, active.numberSuffix, actorChanged, root)
    }

    const showAlign = active.needsAlignment && !active.declined
    alignSection.classList.toggle('hud-hidden', !showAlign)
    if (showAlign) {
      btnGood.classList.toggle('selected', active.alignment === 'good')
      btnEvil.classList.toggle('selected', active.alignment === 'evil')
    }

    const showChoices =
      Boolean(active.choiceOptions && active.choiceOptions.length > 0) && !active.declined
    choiceSection.classList.toggle('hud-hidden', !showChoices)
    if (showChoices) {
      choiceWrap.replaceChildren()
      for (const opt of active.choiceOptions ?? []) {
        const b = el(
          'button',
          `hud-btn${active.choiceValue === opt ? ' selected' : ''}`,
          opt,
        )
        b.type = 'button'
        b.addEventListener('click', () => onCommand({ kind: 'set_choice', value: opt }))
        choiceWrap.appendChild(b)
      }
    }

    const hasStructured =
      active.expectPlayerCount > 0 ||
      active.needsRole ||
      active.needsYesNo ||
      active.needsNumber ||
      active.needsAlignment ||
      Boolean(active.choiceOptions && active.choiceOptions.length > 0)
    const showFreeText =
      !active.declined &&
      (active.archetype === 'free_text' ||
        (active.archetype === 'custom_template' && Boolean(active.needsText)) ||
        (!hasStructured &&
          active.archetype !== 'one_way_info' &&
          active.archetype !== 'custom_template'))
    freeTextSection.classList.toggle('hud-hidden', !showFreeText)
    if (showFreeText) {
      syncTextInput(freeTextInput, active.freeText, actorChanged, root)
    }

    const canReplyBeSent =
      active.replyRecipientSeated !== undefined
        ? active.replyRecipientSeated
        : !isUnseated
    alsoSendTextNode.nodeValue = active.replyRecipientLabel
      ? `同步发私聊（→ ${active.replyRecipientLabel}）`
      : '同步发私聊'
    alsoSendCheckbox.checked = active.alsoSendReply
    syncTextInput(replyTextarea, active.playerReplyText, actorChanged, root)
    if (isLeftConsole) {
      replySection.classList.toggle('hud-hidden', !canReplyBeSent)
      replyTextarea.classList.toggle('hud-hidden', !active.alsoSendReply)
      replyHint.classList.toggle('hud-hidden', active.alsoSendReply)
    } else {
      replySection.classList.remove('hud-hidden')
      replyTextarea.classList.remove('hud-hidden')
      replyHint.classList.add('hud-hidden')
    }

    previewBox.textContent = active.logPreviewText || '（待补充行动结果）'

    const showSendCommit = !isLeftConsole || (canReplyBeSent && active.alsoSendReply)
    btnCommitSend.classList.toggle('hud-hidden', !showSendCommit)
    commitFooter.classList.toggle('two-col', !showSendCommit)
    btnCommitSend.disabled =
      !canReplyBeSent || !active.canCommit || !state.directConnected || !active.playerReplyText.trim()
    btnCommitOnly.disabled = !active.canCommit
    btnCommitOnly.textContent = showSendCommit
      ? isLeftConsole
        ? '仅写入'
        : '仅写入日志'
      : '写入日志'
    btnCommitSend.className = `hud-btn${showSendCommit ? '' : ' hud-hidden'}${!canReplyBeSent ? '' : ' primary'}`
    btnCommitOnly.className = !showSendCommit || !canReplyBeSent ? 'hud-btn primary' : 'hud-btn'

    if (active.lastError) {
      feedbackBanner.textContent = active.lastError
      feedbackBanner.classList.remove('hud-hidden')
      feedbackBanner.classList.add('error')
    } else if (active.lastFeedback) {
      feedbackBanner.textContent = active.lastFeedback
      feedbackBanner.classList.remove('hud-hidden', 'error')
    } else {
      feedbackBanner.classList.add('hud-hidden')
    }
  }

  return {
    render(state: GuidedHudSyncState | null, meta?: HudConnectionMeta): void {
      lastMeta = meta

      const isSpectator = Boolean(meta?.grimoireReady && meta?.isSpectator)
      if (isSpectator) {
        lastConnectedState = null
        hydratedMatchId = null
        seenEventIds.clear()
        clearUndoState()
        connDot.className = 'hud-dot warn'
        phaseBadge.textContent = '旁观休眠'
        phaseBadge.className = 'hud-phase-badge'
        matchTitleEl.textContent = '旁观者模式已自动静默'
        emptyText.textContent = '当前魔典处于旁观者视角，发令台已自动休眠。'
        emptyError.classList.add('hud-hidden')
        emptyActions.classList.add('hud-hidden')
        applyVisibility()
        return
      }

      if (!state || !state.connected) {
        lastConnectedState = null
        hydratedMatchId = null
        seenEventIds.clear()
        clearUndoState()
        const isDirectReady = Boolean(meta?.directConnected && meta?.grimoireReady)
        connDot.className = isDirectReady ? 'hud-dot ok' : 'hud-dot'
        phaseBadge.textContent = isDirectReady ? '已直连 · 待建局' : '未连接'
        phaseBadge.className = 'hud-phase-badge'
        matchTitleEl.textContent = '说书人手札 · 发令台'
        emptyActions.classList.remove('hud-hidden')
        if (isDirectReady) {
          emptyText.textContent =
            '已连上魔典与手札。请点击「同步魔典快照」自动建局，或在手札中打开一局对局即可启动发令台。'
        } else if (meta && !meta.grimoireReady) {
          emptyText.textContent = '请打开 botcgrimoire.top 说书人魔典并在手札中开启同机直连。'
        } else {
          emptyText.textContent = '尚未连接说书人手札对局，请点击下方按钮或从手札开启联动。'
        }
        if (meta?.lastError) {
          emptyError.textContent = meta.lastError
          emptyError.classList.remove('hud-hidden')
        } else {
          emptyError.textContent = ''
          emptyError.classList.add('hud-hidden')
        }
        applyVisibility()
        return
      }

      // Detect newly added event after initial hydration for 5s undo strip + amber highlight
      let shouldAutoScrollLogs = false
      const incomingLatestId = state.latestEventId ?? null
      const collectEventIds = (phases: readonly HudLogPhaseGroup[] | undefined) => {
        for (const g of phases ?? []) {
          for (const e of g.entries) {
            seenEventIds.add(e.id)
          }
        }
        if (incomingLatestId) {
          seenEventIds.add(incomingLatestId)
        }
      }
      if (hydratedMatchId !== state.matchId) {
        hydratedMatchId = state.matchId
        seenEventIds = new Set<string>()
        manualPhaseCollapse.clear()
        editingEventId = null
        editingDraftText = ''
        collectEventIds(state.logPhases)
        clearUndoState()
      } else if (incomingLatestId && !seenEventIds.has(incomingLatestId)) {
        collectEventIds(state.logPhases)
        clearUndoState()
        highlightedEventId = incomingLatestId
        undoEventId = incomingLatestId
        shouldAutoScrollLogs = true
        undoTimer = window.setTimeout(() => {
          clearUndoState()
          if (lastConnectedState) {
            renderLiveLogPane(
              lastConnectedState,
              lastConnectedState.logPhases ?? [],
            )
            applyVisibility()
          }
        }, 5000)
      } else {
        collectEventIds(state.logPhases)
        if (!incomingLatestId) {
          clearUndoState()
        }
      }

      lastConnectedState = state
      connDot.className = state.directConnected ? 'hud-dot ok' : 'hud-dot'
      phaseBadge.textContent = state.phaseLabel || '对局中'
      phaseBadge.className = `hud-phase-badge${state.phaseKind === 'night' ? ' night' : ''}`
      matchTitleEl.textContent = state.matchTitle || '说书人手札'

      const currentMode = state.syncMode ?? 'live_recording'
      btnModeSetup.classList.toggle('active-setup', currentMode === 'setup_calibration')
      btnModeLive.classList.toggle('active-live', currentMode === 'live_recording')
      modeSeg.title =
        currentMode === 'setup_calibration'
          ? '底表校准：魔典改角色/换座直接更新手札底表，不写日志'
          : '变动确认：魔典变动进入「待确认」，确认后再写入日志'

      const reviewItems = state.syncReviewItems ?? []
      const chatCards = state.passiveChatCards ?? []
      const missingItems = state.missingNightInfoItems ?? []

      renderInlineAlertStrip(reviewItems)
      applyVisibility()

      // Render console content (used in left_console & right_logs fallback console)
      const renderAnySeatPicker = (st: GuidedHudSyncState) => {
        anySeatPicker.classList.toggle('hud-hidden', !anySeatPickerOpen || st.seats.length === 0)
        if (!anySeatPickerOpen || st.seats.length === 0) return
        anySeatPicker.replaceChildren()
        for (const seat of st.seats) {
          const btn = el('button', 'hud-quick-seat-chip')
          btn.type = 'button'
          if (seat.isSeated === true) {
            btn.appendChild(el('span', 'hud-occ-dot'))
          }
          btn.appendChild(
            document.createTextNode(
              `${seat.seatIndex + 1} ${seat.name}${seat.roleName ? `·${seat.roleName}` : ''}`,
            ),
          )
          appendStatusBadges(btn, seat.statuses)
          if (seat.isSeated === false) {
            btn.appendChild(el('span', 'hud-occ-empty', '空'))
          }
          btn.addEventListener('click', () => {
            anySeatPickerOpen = false
            anySeatPicker.classList.add('hud-hidden')
            onCommand({ kind: 'select_any_seat', playerId: seat.id })
          })
          anySeatPicker.appendChild(btn)
        }
      }

      queueStrip.replaceChildren()
      const activeId = state.active?.playerId ?? ''
      for (const entry of state.queue) {
        const chip = el(
          'button',
          `hud-actor-chip${entry.playerId === activeId ? ' active' : ''}${entry.settled ? ' settled' : ''}${entry.isDead ? ' dead' : ''}`,
        )
        chip.type = 'button'
        if (entry.isSeated === true) {
          chip.appendChild(el('span', 'hud-occ-dot'))
        }
        chip.appendChild(el('span', 'hud-chip-seat', `${entry.seatIndex + 1}`))
        chip.appendChild(
          document.createTextNode(` ${entry.playerName}·${entry.roleName}`),
        )
        appendStatusBadges(chip, entry.statuses)
        if (entry.isSeated === false) {
          chip.appendChild(el('span', 'hud-occ-empty', '空'))
        }
        if (entry.settled) {
          chip.appendChild(el('span', 'hud-chip-mark ok', '✓'))
        } else if (entry.waitingForReply) {
          chip.appendChild(el('span', 'hud-chip-mark wait', '●'))
        }
        if (entry.isImpaired) {
          chip.appendChild(el('span', 'hud-chip-mark imp', '!'))
        }
        chip.addEventListener('click', () =>
          onCommand({ kind: 'select_actor', playerId: entry.playerId }),
        )
        queueStrip.appendChild(chip)
      }

      if (state.seats.length > 0) {
        const anyBtn = el('button', 'hud-actor-chip dashed', '+ 任意座')
        anyBtn.type = 'button'
        anyBtn.setAttribute('data-testid', 'hud-any-seat-toggle')
        anyBtn.addEventListener('click', () => {
          anySeatPickerOpen = !anySeatPickerOpen
          renderAnySeatPicker(state)
        })
        queueStrip.appendChild(anyBtn)
      }

      renderAnySeatPicker(state)
      renderNight1Setup(state)

      if (state.active) {
        noActiveHint.classList.add('hud-hidden')
        activeCard.classList.remove('hud-hidden')
        renderActiveDraft(state, state.active)
      } else {
        noActiveHint.classList.remove('hud-hidden')
        activeCard.classList.add('hud-hidden')
        lastActorActionKey = ''
      }

      if (isRightLogs) {
        renderPendingLists(reviewItems, chatCards, missingItems)
        renderLiveLogPane(
          state,
          state.logPhases ?? [],
        )
        if (shouldAutoScrollLogs) {
          window.requestAnimationFrame(() => {
            logScroller.scrollTop = logScroller.scrollHeight
          })
        }
      }
    },

    destroy(): void {
      clearConfirmDelete()
      clearUndoState()
      root.replaceChildren()
    },
  }
}
