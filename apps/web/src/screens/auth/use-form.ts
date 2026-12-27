import { useState, type FormEvent } from 'react';
import { ApiError, messageOf } from '../../lib/api';

/** Shared behaviour of small server forms: busy state, one message, and messages beside fields. */
export function useForm(submit: (data: Record<string, string>) => Promise<void>) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [fields, setFields] = useState<Record<string, string>>({}), [code, setCode] = useState('');
  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (busy) return;
    const form = e.currentTarget;
    setBusy(true); setError(''); setFields({}); setCode('');
    try { await submit(Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)]))); }
    catch (err) {
      const f = err instanceof ApiError ? err.fields : {};
      setFields(f); setCode(err instanceof ApiError ? err.code : ''); if (!Object.keys(f).length) setError(messageOf(err));
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid=true]')?.focus());
    } finally { setBusy(false); }
  };
  return { busy, error, fields, code, onSubmit };
}
