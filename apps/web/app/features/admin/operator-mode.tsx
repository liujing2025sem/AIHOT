import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { readRaw, writeRaw } from '../../lib/local-state';

type Mode = 'focus' | 'expert';
const key = 'aihot.ui.mode';
const ModeContext = createContext<{ mode: Mode; select: (mode: Mode) => void } | null>(null);
export const useOperatorMode = () => useContext(ModeContext)?.mode ?? 'focus';

export function OperatorModeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>('focus');
  useEffect(() => { if (readRaw(key) === 'expert') setMode('expert'); }, []);
  function select(value: Mode) {
    setMode(value);
    writeRaw(key, value);
  }
  return <ModeContext.Provider value={{ mode, select }}>{children}</ModeContext.Provider>;
}

export function OperatorModeSwitch() {
  const { mode, select } = useContext(ModeContext)!;
  return <div className="operator-mode" role="group" aria-label="工作区显示模式">
    {(['focus', 'expert'] as const).map(value =>
      <button key={value} type="button" aria-pressed={mode === value} onClick={() => select(value)}>
        {value === 'focus' ? '专注' : '专家'}<span className="operator-mode-suffix max-sm:sr-only">模式</span>
      </button>)}
  </div>;
}
