'use client';

import React, { useId, useState } from 'react';
import { Input } from 'antd';
import type { InputProps } from 'antd';

type Props = Omit<InputProps, 'size' | 'prefix' | 'placeholder'> & {
  label: string;
  /** Inline validation message(s) shown under the field; also turns the border red. */
  error?: React.ReactNode;
  hint?: React.ReactNode;
  /** Render antd's Input.Password (with the reveal toggle). */
  password?: boolean;
};

/**
 * Text input whose label lives inside the box and floats up on focus or when filled.
 * Styled by `.float-field` in global.css (theme tokens are defined there, so it works anywhere).
 */
const FloatingInput: React.FC<Props> = ({ label, error, hint, password, className, value, disabled, onFocus, onBlur, ...rest }) => {
  const id = useId();
  const [focused, setFocused] = useState(false);
  const filled = value !== undefined && value !== null && String(value).length > 0;
  const Control: React.ComponentType<any> = password ? Input.Password : Input;
  const describedBy = error || hint ? `${id}-msg` : undefined;
  const classes = [
    'float-field',
    focused ? 'is-focused' : '',
    filled ? 'is-filled' : '',
    error ? 'has-error' : '',
    disabled ? 'is-disabled' : '',
    className || '',
  ].filter(Boolean).join(' ');

  return (
    <div className={classes}>
      <Control
        {...rest}
        id={id}
        value={value}
        disabled={disabled}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
        onFocus={(e: React.FocusEvent<HTMLInputElement>) => { setFocused(true); onFocus?.(e); }}
        onBlur={(e: React.FocusEvent<HTMLInputElement>) => { setFocused(false); onBlur?.(e); }}
      />
      <label htmlFor={id} className="float-field-label">{label}</label>
      {error ? (
        <div id={`${id}-msg`} className="float-field-error" role="alert">{error}</div>
      ) : hint ? (
        <div id={`${id}-msg`} className="float-field-hint">{hint}</div>
      ) : null}
    </div>
  );
};

export default FloatingInput;
