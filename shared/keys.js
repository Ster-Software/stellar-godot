// Keys typed on the game's picture in the panel → the names Godot's OS.find_keycode_from_string knows. By the key's
// place on the keyboard (event.code), as games read WASD and the arrows, with the character it types for text fields.
// Pure: the panel uses it, the tests check it.

const NAMED = {
  ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down',
  Space: 'Space', Enter: 'Enter', NumpadEnter: 'Kp Enter', Escape: 'Escape', Tab: 'Tab', Backspace: 'Backspace',
  Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  ShiftLeft: 'Shift', ShiftRight: 'Shift', ControlLeft: 'Ctrl', ControlRight: 'Ctrl', AltLeft: 'Alt', AltRight: 'Alt',
  CapsLock: 'CapsLock', Comma: 'Comma', Period: 'Period', Slash: 'Slash', Backslash: 'Backslash', Minus: 'Minus',
  Equal: 'Equal', Semicolon: 'Semicolon', Quote: 'Apostrophe', Backquote: 'QuoteLeft', BracketLeft: 'BracketLeft',
  BracketRight: 'BracketRight',
};

/** Godot's name for the key of a keyboard event ({ code, key }), or null for one it doesn't get. */
export function godotKey({ code = '', key = '' } = {}) {
  if (NAMED[code]) return NAMED[code];
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1];
  m = /^Digit(\d)$/.exec(code);
  if (m) return m[1];
  m = /^Numpad(\d)$/.exec(code);
  if (m) return `Kp ${m[1]}`;
  if (/^F([1-9]|1[0-2])$/.test(code)) return code;
  if (key.length === 1 && /[a-z0-9]/i.test(key)) return key.toUpperCase();
  return null;
}

/** What the key types (one character), or '' for a key that types nothing. */
export const typedText = ({ key = '' } = {}) => (key.length === 1 ? key : '');
