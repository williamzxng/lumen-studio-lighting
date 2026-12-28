import { useMemo, useState, useRef, type KeyboardEvent } from 'react'
import { Check, Search } from 'lucide-react'
import { languageOptions, loadLanguage, matchLanguages, tr, type Language } from './i18n'

export function LanguagePicker({
  value,
  choose,
}: {
  value: Language
  choose: (value: Language) => void
}) {
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  const list = useRef<HTMLDivElement>(null)
  const options = useMemo(() => languageOptions(value), [value])
  const results = matchLanguages(options, query)

  async function select(code: Language) {
    if (loading) return
    setLoading(true)
    try {
      await loadLanguage(code)
      if (list.current) choose(code)
    } catch {
      setFailed(true)
      setLoading(false)
    }
  }

  function navigate(event: KeyboardEvent<HTMLFormElement>) {
    if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
    const input = event.currentTarget.querySelector('input')!
    const rows = Array.from(list.current!.querySelectorAll('button'))
    if (!rows.length) return
    const index = rows.indexOf(event.target as HTMLButtonElement)
    if (index < 0 && event.key !== 'ArrowDown') return
    event.preventDefault()
    if (event.key === 'Home') rows[0].focus()
    else if (event.key === 'End') rows[rows.length - 1].focus()
    else if (event.key === 'ArrowDown') rows[index + 1]?.focus()
    else (rows[index - 1] ?? input).focus()
  }

  return (
    <form
      className="language-picker"
      onKeyDown={navigate}
      onSubmit={(event) => {
        event.preventDefault()
        if (results.length) void select(results[0].code)
      }}
    >
      <div className="language-filter">
        <Search size={16} aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            if (list.current) list.current.scrollTop = 0
          }}
          aria-label={tr('Search languages or countries')}
          placeholder={tr('Search languages or countries')}
        />
      </div>
      <div ref={list} className="language-list" dir="ltr" aria-busy={loading}>
        {results.map(({ code, label, english }) => (
          <button
            key={code}
            type="button"
            lang={code}
            aria-pressed={value === code}
            onClick={() => void select(code)}
          >
            <span dir="auto">{label}</span>
            <bdi lang="en" aria-hidden={english === label || undefined}>
              {english}
            </bdi>
            {value === code && <Check size={17} aria-hidden="true" />}
          </button>
        ))}
        {!results.length && <p role="status">{tr('No matches')}</p>}
      </div>
      {failed && (
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          {tr('Reload')}
        </button>
      )}
    </form>
  )
}
