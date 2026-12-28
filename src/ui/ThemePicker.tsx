import { THEMES, type ThemeOption, type ThemePref } from '../app/themes';

function Swatch({ option }: { option: ThemeOption }) {
  if (option.id === 'auto') {
    return (
      <span class="theme-swatch theme-swatch--auto" aria-hidden="true">
        <span class="theme-swatch__half" data-theme="paper" />
        <span class="theme-swatch__half" data-theme="dusk" />
      </span>
    );
  }
  return (
    <span class="theme-swatch" data-theme={option.id} aria-hidden="true">
      <span class="theme-swatch__lines">
        <i />
        <i />
      </span>
      <span class="theme-swatch__stamp" />
    </span>
  );
}

export function ThemePicker({ value, onChange }: { value: ThemePref; onChange: (theme: ThemePref) => void }) {
  return (
    <fieldset class="theme-field">
      <legend class="field__label">Theme</legend>
      <div class="theme-grid">
        {THEMES.map((option) => {
          const selected = option.id === value;
          return (
            <label key={option.id} class={`theme-option ${selected ? 'is-selected' : ''}`}>
              <input
                type="radio"
                name="theme"
                value={option.id}
                checked={selected}
                onChange={() => onChange(option.id)}
              />
              <Swatch option={option} />
              <span class="theme-option__name">{option.name}</span>
              <span class="theme-option__hint">{option.hint}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
