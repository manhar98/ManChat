import { useId } from 'react';
import { useTheme } from '../theme/useTheme.js';
import './ThemeSettings.css';

const options = [['light', 'Light Mode', '☀'], ['dark', 'Dark Mode', '☾'], ['system', 'System Default', '▣']];
export default function ThemeSettings() {
  const { preference, resolved, setTheme } = useTheme();
  const id = useId();
  return (
    <fieldset className="mc-theme-settings">
      <legend>Appearance — Choose theme</legend>
      {options.map(([value, label, symbol]) => (
        <label key={value} className="mc-theme-option">
          <span aria-hidden="true">{symbol}</span>
          <span>{label}</span>
          <input type="radio" name={id} value={value} checked={preference === value} onChange={() => setTheme(value)} />
        </label>
      ))}
      <small role="status">Current appearance: {resolved === 'dark' ? 'Dark' : 'Light'}</small>
    </fieldset>
  );
}
