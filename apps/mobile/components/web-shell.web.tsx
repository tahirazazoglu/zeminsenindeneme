import { color } from './theme'

export function WebShell() {
  return <>
    <style>{`
      .student-skip {
        position: fixed;
        top: 12px;
        left: 12px;
        z-index: 1000;
        padding: 10px 14px;
        border-radius: 8px;
        background: ${color.forest};
        color: ${color.surface};
        font-family: system-ui, sans-serif;
        font-weight: 700;
        transform: translateY(-160%);
      }
      .student-skip:focus-visible { transform: translateY(0); }
      .student-refresh {
        position: absolute;
        z-index: 3;
        top: 4px;
        left: 16px;
      }
      .student-refresh:not(:focus-visible) {
        width: 1px;
        height: 1px;
        padding: 0;
        border: 0;
        overflow: hidden;
        clip-path: inset(50%);
      }
      .student-refresh:focus-visible {
        min-height: 44px;
        border: 0;
        border-radius: 8px;
        padding: 0 12px;
        background: ${color.forest};
        color: ${color.surface};
        font: 700 14px system-ui, sans-serif;
      }
      .student-pull-indicator {
        position: absolute;
        z-index: 2;
        top: 0;
        left: 50%;
        display: grid;
        width: 34px;
        height: 34px;
        place-items: center;
        border-radius: 50%;
        border: 1px solid ${color.line};
        background: ${color.surface};
        opacity: 0;
        pointer-events: none;
      }
      .student-pull-indicator[data-ready] { background: ${color.accent}; border-color: ${color.action}; }
      .student-pull-indicator[data-ready] > * { transform: rotate(180deg); }
      :where(button, a, [role="button"], [role="tab"], [role="radio"], [role="checkbox"], input, textarea, select):focus-visible {
        outline: 2px solid ${color.accent};
        outline-offset: 2px;
        box-shadow: 0 0 0 4px ${color.forest};
      }
      :where([role="tablist"], [role="radiogroup"]) :focus-visible { outline-offset: -3px; }
    `}</style>
    <a href="#student-content" className="student-skip" onClick={event => {
      const main = Array.from(document.querySelectorAll<HTMLElement>('main,[role="main"]')).find(item =>
        item.getClientRects().length > 0 && !item.closest('[aria-hidden="true"]'))
      if (!main) return
      event.preventDefault()
      if (!main.hasAttribute('tabindex')) main.tabIndex = -1
      main.focus({ preventScroll: true })
    }}>İçeriğe geç</a>
  </>
}
