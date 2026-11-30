'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { cn } from '../../lib/utils/cn';

export interface SearchableSelectOption {
  value: string;
  label: string;
  description?: string;
  keywords?: string;
}

interface SearchableSelectProps {
  value: string;
  options: SearchableSelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyMessage?: string;
  className?: string;
  ariaLabel?: string;
}

export function SearchableSelect({
  value,
  options,
  onChange,
  placeholder = 'Select an option',
  searchPlaceholder = 'Search options…',
  emptyMessage = 'No matching options found.',
  className,
  ariaLabel,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0, width: 340 });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const selected = options.find((option) => option.value === value);

  const filteredOptions = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) return options;
    return options.filter((option) =>
      `${option.label} ${option.description || ''} ${option.keywords || ''}`
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(Math.max(rect.width, 340), window.innerWidth - 24);
      const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
      const estimatedHeight = 360;
      const opensAbove = window.innerHeight - rect.bottom < 280 && rect.top > window.innerHeight - rect.bottom;
      setMenuPosition({
        left,
        width,
        top: opensAbove ? Math.max(12, rect.top - estimatedHeight - 8) : rect.bottom + 8,
      });
    };

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };

    updatePosition();
    setQuery('');
    setHighlightedIndex(0);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.requestAnimationFrame(() => searchRef.current?.focus());
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  const selectOption = (nextValue: string) => {
    onChange(nextValue);
    setOpen(false);
  };

  const menu = open && typeof document !== 'undefined' ? createPortal(
    <div
      ref={menuRef}
      className="fixed z-[100] overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/15"
      style={menuPosition}
      role="listbox"
      aria-label={ariaLabel || placeholder}
    >
      <div className="border-b border-slate-100 bg-slate-50/80 p-2.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            ref={searchRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setHighlightedIndex((current) => Math.min(current + 1, filteredOptions.length - 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setHighlightedIndex((current) => Math.max(current - 1, 0));
              } else if (event.key === 'Enter' && filteredOptions[highlightedIndex]) {
                event.preventDefault();
                selectOption(filteredOptions[highlightedIndex].value);
              }
            }}
            placeholder={searchPlaceholder}
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-9 text-sm text-slate-800 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        <p className="mt-1.5 px-1 text-[10px] font-medium uppercase tracking-wide text-slate-400">
          {filteredOptions.length} payroll plan{filteredOptions.length === 1 ? '' : 's'}
        </p>
      </div>

      <div className="max-h-64 overflow-y-auto p-1.5">
        {value && !query && (
          <button
            type="button"
            onClick={() => selectOption('')}
            className="mb-1 flex w-full items-center rounded-lg px-3 py-2 text-left text-xs font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-800"
          >
            Clear selected plan
          </button>
        )}
        {filteredOptions.length ? filteredOptions.map((option, index) => {
          const isSelected = option.value === value;
          const isHighlighted = index === highlightedIndex;
          return (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={isSelected}
              onMouseEnter={() => setHighlightedIndex(index)}
              onClick={() => selectOption(option.value)}
              className={cn(
                'flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors',
                isHighlighted ? 'bg-indigo-50' : 'hover:bg-slate-50',
              )}
            >
              <span className="min-w-0">
                <span className={cn('block truncate text-xs font-semibold', isSelected ? 'text-indigo-700' : 'text-slate-800')}>
                  {option.label}
                </span>
                {option.description && (
                  <span className="mt-0.5 block truncate text-[11px] text-slate-500">{option.description}</span>
                )}
              </span>
              {isSelected && <Check className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />}
            </button>
          );
        }) : (
          <div className="px-4 py-8 text-center">
            <Search className="mx-auto h-5 w-5 text-slate-300" />
            <p className="mt-2 text-xs font-medium text-slate-600">{emptyMessage}</p>
            <p className="mt-1 text-[11px] text-slate-400">Try a plan name or code.</p>
          </div>
        )}
      </div>
    </div>,
    document.body,
  ) : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel || placeholder}
        onClick={() => setOpen((current) => !current)}
        className={cn(
          'flex min-h-10 w-full items-center justify-between gap-2 rounded-lg border bg-white px-3 py-2 text-left text-xs shadow-xs outline-none transition',
          open
            ? 'border-indigo-400 ring-2 ring-indigo-100'
            : 'border-slate-300 hover:border-slate-400 focus-visible:border-indigo-400 focus-visible:ring-2 focus-visible:ring-indigo-100',
          className,
        )}
      >
        <span className="min-w-0">
          <span className={cn('block truncate font-medium', selected ? 'text-slate-800' : 'text-slate-500')}>
            {selected?.label || placeholder}
          </span>
          {selected?.description && (
            <span className="mt-0.5 block truncate text-[10px] text-slate-400">{selected.description}</span>
          )}
        </span>
        <ChevronDown className={cn('h-4 w-4 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} />
      </button>
      {menu}
    </>
  );
}
