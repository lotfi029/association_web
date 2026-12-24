import { checkedOf, inputValue } from './dom';

function changeOn(target: HTMLElement): Event {
  const event = new Event('change');
  target.dispatchEvent(event);
  return event;
}

describe('checkedOf', () => {
  function checkbox(checked: boolean): HTMLInputElement {
    const el = document.createElement('input');
    el.type = 'checkbox';
    el.checked = checked;
    return el;
  }

  it('is true for a checked input', () => {
    expect(checkedOf(changeOn(checkbox(true)))).toBe(true);
  });

  it('is false for an unchecked input', () => {
    expect(checkedOf(changeOn(checkbox(false)))).toBe(false);
  });

  it('is false for a target that is not an input', () => {
    expect(checkedOf(changeOn(document.createElement('div')))).toBe(false);
  });
});

describe('inputValue', () => {
  it('is the text of an input', () => {
    const el = document.createElement('input');
    el.value = 'عدس';
    expect(inputValue(changeOn(el))).toBe('عدس');
  });

  it('is empty for a target that is not an input', () => {
    expect(inputValue(changeOn(document.createElement('div')))).toBe('');
  });
});
