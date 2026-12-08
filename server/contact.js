export function normalizePhone(value) {
  if(typeof value!=='string'||value.length>32)throw Object.assign(new Error('Enter a valid phone number with 7–15 digits.'),{status:400});
  const trimmed=value.trim();
  if(!trimmed)return '';
  if(!/^\+?[0-9 ()-]+$/.test(trimmed))throw Object.assign(new Error('Enter a valid phone number with 7–15 digits.'),{status:400});
  const phone=trimmed.replace(/[ ()-]/g,'');
  if(!/^\+?[0-9]{7,15}$/.test(phone))throw Object.assign(new Error('Enter a valid phone number with 7–15 digits.'),{status:400});
  return phone;
}
