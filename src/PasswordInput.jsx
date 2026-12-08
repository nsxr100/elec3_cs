import React, {useState} from 'react';
import {Eye, EyeOff} from 'lucide-react';

export function PasswordInput({label = 'password', ...props}) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeOff : Eye;
  return <span className="password-input">
    <input {...props} type={visible ? 'text' : 'password'}/>
    <button type="button" className="password-toggle"
      aria-label={`${visible ? 'Hide' : 'Show'} ${label}`}
      aria-pressed={visible}
      onClick={event => {event.preventDefault(); setVisible(value => !value);}}>
      <Icon size={19} aria-hidden="true"/>
    </button>
  </span>;
}
