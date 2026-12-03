/**
 * A text field with a list of suggestions behind the arrow on its right: things used before first,
 * then common defaults. The list opens when the empty field is focused, when the field is marked
 * "check", and with the arrow or ↓. ↑↓ move, Enter picks, Esc closes just the list.
 */
import { useMemo, useState } from 'react';
import type { KeyboardEvent, Ref } from 'react';
import { Icon } from './Icon';

interface Props {
  value: string;
  onChange: (v: string) => void;
  suggestions: string[];
  placeholder: string;
  /** The parser was unsure: the list opens on focus, so a better value is one click away. */
  unsure: boolean;
  inputRef?: Ref<HTMLInputElement>;
}

export function SuggestInput({ value, onChange, suggestions, placeholder, unsure, inputRef }: Props) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  // Enter takes a suggestion only after the arrow keys chose it. A list item that merely sits under the
  // resting mouse pointer is highlighted, but Enter then keeps what was typed and saves the card.
  const [chosenByKeys, setChosenByKeys] = useState(false);
  const [typed, setTyped] = useState(false); // filter only by what the user typed, not by a prefilled value

  const items = useMemo(() => {
    const q = typed ? value.trim().toLowerCase() : '';
    const list = q ? suggestions.filter((s) => s.toLowerCase().includes(q) && s.toLowerCase() !== q) : suggestions;
    // Matches at the start of a word first.
    return [...list]
      .sort((a, b) => Number(startsWord(b, q)) - Number(startsWord(a, q)))
      .slice(0, 8);
  }, [suggestions, value, typed]);

  const pick = (s: string) => {
    onChange(s);
    setOpen(false);
    setTyped(false);
    setActive(-1);
    setChosenByKeys(false);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setChosenByKeys(true);
      setActive((a) => Math.min(items.length - 1, a + 1));
    } else if (e.key === 'ArrowUp' && open) {
      e.preventDefault();
      setChosenByKeys(true);
      setActive((a) => Math.max(-1, a - 1));
    } else if (e.key === 'Enter' && open && chosenByKeys && active >= 0 && items[active]) {
      e.preventDefault();
      e.stopPropagation(); // Enter picks here; it does not save the card
      pick(items[active]);
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation();
      setOpen(false);
    }
  };

  const shown = open && items.length > 0;
  return (
    <div className={`suggest ${shown ? 'open' : ''}`}>
      <div className="suggest-input">
        <input
          ref={inputRef}
          value={value}
          placeholder={placeholder}
          role="combobox"
          aria-expanded={shown}
          aria-autocomplete="list"
          onChange={(e) => {
            onChange(e.target.value);
            setTyped(true);
            setOpen(true);
            setActive(-1);
            setChosenByKeys(false);
          }}
          onFocus={() => (!value.trim() || unsure) && setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKey}
        />
        <button
          type="button"
          className="suggest-toggle"
          tabIndex={-1}
          aria-label="Suggestions"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            setTyped(false);
            setOpen((o) => !o);
          }}
        >
          <Icon name="next" className="icon chev" />
        </button>
      </div>
      {shown && (
        <div className="suggest-list" role="listbox">
          {items.map((s, i) => (
            <button
              type="button"
              role="option"
              aria-selected={i === active}
              key={s}
              className={i === active ? 'active' : ''}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => {
                setActive(i);
                setChosenByKeys(false);
              }}
              onClick={() => pick(s)}
            >
              {s}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const startsWord = (s: string, q: string) => !!q && new RegExp(`(?:^|\\s)${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(s);
