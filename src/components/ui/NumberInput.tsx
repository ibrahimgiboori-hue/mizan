import React, { useEffect, useRef, useState } from 'react';
import { normalizeNumericText } from '../../utils/numericText';

type NumberInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: number | string | null | undefined;
  /** Receives the cleaned text (Latin digits, one decimal point) as e.target.value. */
  onChange?: (e: { target: { value: string } }) => void;
};

const display = (value: NumberInputProps['value']): string => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) && value !== 0 ? String(value) : '';
  return value;
};

/**
 * A number field that accepts what people actually type: Arabic-Indic or Latin
 * digits, the Arabic decimal separator, an empty field (no stuck "0") and a
 * trailing decimal point while typing. Handlers get e.target.value as before.
 */
export function NumberInput({ value, onChange, onFocus, onBlur, placeholder, className, ...rest }: NumberInputProps) {
  const [text, setText] = useState(() => display(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(display(value));
  }, [value]);

  return (
    <input
      {...rest}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      dir="ltr"
      data-numeric=""
      className={className}
      placeholder={placeholder ?? '0'}
      value={text}
      onFocus={(e) => {
        focused.current = true;
        onFocus?.(e);
      }}
      onBlur={(e) => {
        focused.current = false;
        setText(display(value));
        onBlur?.(e);
      }}
      onChange={(e) => {
        const clean = normalizeNumericText(e.target.value);
        setText(clean);
        onChange?.({ target: { value: clean } });
      }}
    />
  );
}
