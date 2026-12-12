'use client';

import { useMemo, useState } from 'react';
import { getSubdivisions, getPostalInfo, isPostalValid } from '@/lib/geo/subdivisions';

const inputBase =
  'w-full rounded-xl bg-gray-100 px-4 py-3 text-sm outline-none transition focus:ring-2 focus:ring-purple-500';

export function CountryCurrencyBadge({ country, currency }: { country: string; currency: string }) {
  return (
    <div className="flex items-center gap-2">
      <span className="rounded-full bg-purple-100 px-3 py-1 text-xs font-bold text-purple-700">
        {String(country || '').toUpperCase()}
      </span>
      <span className="rounded-full bg-gray-900 px-3 py-1 text-xs font-bold text-white">
        {String(currency || '').toUpperCase()}
      </span>
    </div>
  );
}

export function StateSelect({
  country, value, onChange, label = 'State / Province', required = true,
}: {
  country: string; value: string; onChange: (v: string) => void;
  label?: string; required?: boolean;
}) {
  const options = useMemo(() => getSubdivisions(country), [country]);
  const hasList = options.length > 0;
  const invalid = required && hasList && !value;

  return (
    <label className="block">
      <span className="mb-1 block text-xs font-bold text-gray-600">{label}</span>
      {hasList ? (
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={`${inputBase} ${invalid ? 'ring-2 ring-red-300' : ''}`}
        >
          <option value="">Select {label.toLowerCase()}</option>
          {options.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      ) : (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={label}
          className={inputBase}
        />
      )}
      {invalid && <span className="mt-1 block text-xs font-bold text-red-600">Please select a {label.toLowerCase()}.</span>}
    </label>
  );
}

export function StateMultiSelect({
  country, values, onChange, label = 'States / provinces covered',
}: {
  country: string; values: string[]; onChange: (v: string[]) => void; label?: string;
}) {
  const options = useMemo(() => getSubdivisions(country), [country]);
  const [query, setQuery] = useState('');
  const filtered = options.filter((o) => o.toLowerCase().includes(query.toLowerCase()));

  const toggle = (name: string) => {
    onChange(values.includes(name) ? values.filter((v) => v !== name) : [...values, name]);
  };

  return (
    <div>
      <span className="mb-1 block text-xs font-bold text-gray-600">{label}</span>
      {values.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {values.map((v) => (
            <button
              key={v} type="button" onClick={() => toggle(v)}
              className="group flex items-center gap-1 rounded-full bg-purple-600 px-3 py-1 text-xs font-bold text-white hover:bg-purple-700"
            >
              {v} <span className="opacity-70 group-hover:opacity-100">×</span>
            </button>
          ))}
        </div>
      )}
      {options.length > 0 ? (
        <div className="rounded-xl border border-gray-200 bg-white">
          <input
            value={query} onChange={(e) => setQuery(e.target.value)}
            placeholder="Search states…"
            className="w-full rounded-t-xl border-b border-gray-100 bg-gray-50 px-3 py-2 text-xs outline-none focus:bg-white"
          />
          <div className="max-h-44 overflow-y-auto p-2 [scrollbar-width:thin]">
            {filtered.length === 0 ? (
              <p className="px-2 py-3 text-xs text-gray-400">No match.</p>
            ) : filtered.map((name) => (
              <button
                key={name} type="button" onClick={() => toggle(name)}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-1.5 text-left text-sm transition ${
                  values.includes(name) ? 'bg-purple-50 font-bold text-purple-700' : 'hover:bg-gray-50 text-gray-700'
                }`}
              >
                {name}
                <span className={`h-4 w-4 rounded-md border ${values.includes(name) ? 'border-purple-600 bg-purple-600 text-white' : 'border-gray-300'} flex items-center justify-center text-[10px]`}>
                  {values.includes(name) ? '✓' : ''}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <input
          value={values.join(', ')}
          onChange={(e) => onChange(e.target.value.split(',').map((s) => s.trim()).filter(Boolean))}
          placeholder="Comma-separated states / regions"
          className={inputBase}
        />
      )}
    </div>
  );
}

export function PostalCodeInput({
  country, value, onChange, label = 'Postal / ZIP code',
}: {
  country: string; value: string; onChange: (v: string) => void; label?: string;
}) {
  const info = useMemo(() => getPostalInfo(country), [country]);
  const touched = value.trim().length > 0;
  const valid = isPostalValid(country, value);
  const showError = info.required && touched && !valid;

  return (
    <label className="block">
      <span className="mb-1 block text-xs font-bold text-gray-600">{label}</span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={info.placeholder}
        autoComplete="postal-code"
        className={`${inputBase} ${showError ? 'ring-2 ring-red-300 focus:ring-red-400' : ''}`}
      />
      {info.required && (
        <span className={`mt-1 block text-xs ${showError ? 'font-bold text-red-600' : 'text-gray-400'}`}>
          {showError ? `Invalid for ${String(country).toUpperCase()}. Example: ${info.example}` : `Example: ${info.example}`}
        </span>
      )}
    </label>
  );
}